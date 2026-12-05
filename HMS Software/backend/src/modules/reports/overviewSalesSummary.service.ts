import { Decimal } from '@prisma/client/runtime/library';
import { prisma } from '@/db/client';
import { hospitalClock, DEFAULT_HOSPITAL_TIMEZONE, addCalendarDays } from '@/shared/hospitalClock';
import { signedReceiptWhere } from '@/shared/departmentCollections';
import type { OverviewSalesSummaryQuery } from './frontdeskReports.schemas';

const zero = () => new Decimal(0);

function localParts(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute'), second: get('second') };
}

function localDateStartUtc(date: string, timezone: string) {
  const [year, month, day] = date.split('-').map(Number);
  const naive = Date.UTC(year!, month! - 1, day!);
  let result = new Date(naive);
  for (let i = 0; i < 2; i += 1) {
    const p = localParts(result, timezone);
    const represented = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    result = new Date(naive - (represented - naive));
  }
  return result;
}

function resolveHospitalRange(query: OverviewSalesSummaryQuery, timezone: string) {
  const now = new Date();
  const today = hospitalClock(now, timezone).date;
  let from = today;
  let to = today;
  if (query.preset === 'custom' && query.fromDate && query.toDate) {
    from = query.fromDate;
    to = query.toDate;
  } else if (query.preset === 'yesterday') {
    from = to = addCalendarDays(today, -1);
  } else if (query.preset === 'this_week') {
    const d = localDateStartUtc(today, timezone);
    const day = new Intl.DateTimeFormat('en-US', { timeZone: timezone, weekday: 'short' }).format(d);
    const offset = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(day);
    from = addCalendarDays(today, -(offset === 0 ? 6 : offset - 1));
  } else if (query.preset === 'this_month') {
    from = `${today.slice(0, 7)}-01`;
  }
  const start = localDateStartUtc(from, timezone);
  const end = new Date(localDateStartUtc(addCalendarDays(to, 1), timezone).getTime() - 1);
  return { start, end, from, to, label: from === to ? from : `${from} to ${to}` };
}

function encounterWhere(encounterType: OverviewSalesSummaryQuery['encounterType']) {
  return encounterType === 'OPD'
    ? { OR: [{ encounterType: 'OPD' as const }, { sourceType: 'APPOINTMENT' as const, encounterType: null }] }
    : { encounterType };
}

function asNumber(value: Decimal | null | undefined) { return Number(value ?? 0); }

export const overviewSalesSummaryService = {
  async getReport(query: OverviewSalesSummaryQuery) {
    const profile = await prisma.hospitalProfile.findFirst({ select: { name: true, timezone: true } });
    const timezone = profile?.timezone || DEFAULT_HOSPITAL_TIMEZONE;
    const range = resolveHospitalRange(query, timezone);
    const invoiceWhere = {
      ...encounterWhere(query.encounterType),
      createdAt: { gte: range.start, lte: range.end },
      ...(query.status && query.status !== 'VOID' ? { status: query.status } : { status: { not: 'VOID' as const } }),
      ...(query.payerType === 'PANEL' ? { panelPatientId: { not: null } } : query.payerType === 'SELF_PAY' ? { panelPatientId: null } : {}),
    };
    const asOfWhere = { ...encounterWhere(query.encounterType), createdAt: { lte: range.end }, status: { not: 'VOID' as const }, ...(query.payerType === 'PANEL' ? { panelPatientId: { not: null } } : query.payerType === 'SELF_PAY' ? { panelPatientId: null } : {}) };

    const [invoices, asOfInvoices, receipts, asOfReceipts, remittances] = await Promise.all([
      prisma.hospitalInvoice.findMany({
        where: invoiceWhere,
        select: {
          id: true, status: true, panelPatientId: true, selfPayEncounterId: true, panelReceivable: true, total: true,
          lines: { select: { id: true, billingSource: true, lineGross: true, discountAmount: true, lineNet: true, serviceRate: { select: { departmentId: true, name: true, department: { select: { id: true, name: true, code: true, fulfillmentOwnership: true, outsourcedProvider: { select: { name: true } } } } } } } },
        },
      }),
      prisma.hospitalInvoice.findMany({ where: asOfWhere, select: { total: true, panelReceivable: true } }),
      prisma.paymentReceipt.findMany({
        where: { ...signedReceiptWhere, collectedAt: { gte: range.start, lte: range.end }, hospitalInvoice: { ...encounterWhere(query.encounterType), ...(query.payerType === 'PANEL' ? { panelPatientId: { not: null } } : query.payerType === 'SELF_PAY' ? { panelPatientId: null } : {}) } },
        select: { amount: true, method: true, paymentAccount: true, isReversed: true, hospitalInvoice: { select: { status: true, lines: { select: { billingSource: true, lineNet: true } } } } },
      }),
      prisma.paymentReceipt.findMany({
        where: { ...signedReceiptWhere, collectedAt: { lte: range.end }, hospitalInvoice: { ...encounterWhere(query.encounterType), ...(query.payerType === 'PANEL' ? { panelPatientId: { not: null } } : query.payerType === 'SELF_PAY' ? { panelPatientId: null } : {}) } },
        select: { amount: true, isReversed: true, hospitalInvoice: { select: { lines: { select: { billingSource: true } } } } },
      }),
      prisma.panelRemittanceAllocation.findMany({
        where: { panelRemittance: { receivedAt: { lte: range.end } }, hospitalInvoice: asOfWhere },
        select: { allocatedAmount: true, panelRemittance: { select: { receivedAt: true } } },
      }),
    ]);

    const groups = new Map<string, { key: string; label: string; departmentId: string | null; ownership: string | null; providerName: string | null; grossSale: Decimal; discounts: Decimal; netSale: Decimal }>();
    let gross = zero(), discounts = zero(), net = zero();
    const patientIds = new Set<string>();
    const warnings: string[] = [];
    for (const invoice of invoices) {
      if (invoice.panelPatientId) patientIds.add(`panel:${invoice.panelPatientId}`);
      else if (invoice.selfPayEncounterId) patientIds.add(`selfpay:${invoice.selfPayEncounterId}`);
      for (const line of invoice.lines) {
        if (line.billingSource === 'PHARMACY') continue;
        const department = line.serviceRate?.department;
        const key = department?.id ?? `legacy:${line.serviceRate?.departmentId ?? 'unclassified'}`;
        const row = groups.get(key) ?? { key, label: department?.name ?? 'Unclassified / legacy', departmentId: department?.id ?? null, ownership: department?.fulfillmentOwnership ?? null, providerName: department?.outsourcedProvider?.name ?? null, grossSale: zero(), discounts: zero(), netSale: zero() };
        row.grossSale = row.grossSale.plus(line.lineGross); row.discounts = row.discounts.plus(line.discountAmount); row.netSale = row.netSale.plus(line.lineNet); groups.set(key, row);
        gross = gross.plus(line.lineGross); discounts = discounts.plus(line.discountAmount); net = net.plus(line.lineNet);
      }
    }
    for (const invoice of invoices) {
      if (invoice.lines.some((line) => line.billingSource === 'PHARMACY') && invoice.lines.some((line) => line.billingSource !== 'PHARMACY')) warnings.push(`Invoice ${invoice.id} contains Pharmacy and hospital lines; Pharmacy lines were excluded.`);
    }

    const byMethod: Record<string, Decimal> = {}; const byAccount = new Map<string, Decimal>(); let refunds = zero(), collections = zero();
    for (const receipt of receipts) {
      const hasHospitalLine = receipt.hospitalInvoice?.lines.some((line) => line.billingSource !== 'PHARMACY') ?? true;
      if (!hasHospitalLine) continue;
      const amount = receipt.amount;
      const signed = receipt.isReversed && amount.gte(0) ? zero() : amount;
      if (amount.lt(0)) refunds = refunds.plus(amount.abs());
      if (!receipt.isReversed || amount.lt(0)) collections = collections.plus(signed);
      byMethod[receipt.method] = (byMethod[receipt.method] ?? zero()).plus(signed);
      if (receipt.method !== 'CASH') { const key = receipt.paymentAccount ?? 'Legacy / account not recorded'; byAccount.set(key, (byAccount.get(key) ?? zero()).plus(signed)); }
    }

    const panelReceivables = asOfInvoices.reduce((sum, invoice) => sum.plus(invoice.panelReceivable), zero());
    const realizedRemittances = remittances.reduce((sum, row) => sum.plus(row.allocatedAmount), zero());
    const asOfCollected = asOfReceipts.reduce((sum, receipt) => {
      const hasHospitalLine = receipt.hospitalInvoice?.lines.some((line) => line.billingSource !== 'PHARMACY') ?? true;
      if (!hasHospitalLine || (receipt.isReversed && receipt.amount.gte(0))) return sum;
      return sum.plus(receipt.amount);
    }, zero());
    const outstanding = asOfInvoices.reduce((sum, invoice) => sum.plus(invoice.total), zero()).minus(asOfCollected).minus(realizedRemittances);
    const uniquePatientCount = patientIds.size;
    return {
      hospitalName: profile?.name ?? 'CH Sharif & Saeed Hospital',
      reportTitle: `${query.encounterType === 'OBSERVATION' ? 'OBS' : query.encounterType === 'EMERGENCY' ? 'ER' : 'OPD'} SALES SUMMARY`,
      period: { label: range.label, from: range.from, to: range.to, timezone, start: range.start.toISOString(), end: range.end.toISOString() },
      scope: { encounterType: query.encounterType },
      counts: { invoiceCount: invoices.length, uniquePatientCount },
      breakdown: [...groups.values()].filter((row) => row.netSale.gt(0)).map((row) => ({ ...row, grossSale: asNumber(row.grossSale), discounts: asNumber(row.discounts), netSale: asNumber(row.netSale) })),
      billing: { grossSale: asNumber(gross), discounts: asNumber(discounts), netSale: asNumber(net), voidedInvoiceCount: 0 },
      refunds: { postedInPeriod: asNumber(refunds), count: receipts.filter((r) => r.amount.lt(0)).length, lineAllocation: 'UNALLOCATED_INVOICE_LEVEL' as const },
      collections: { netPosted: asNumber(collections), byMethod: Object.entries(byMethod).map(([method, amount]) => ({ method, amount: asNumber(amount) })), byAccount: [...byAccount.entries()].map(([account, amount]) => ({ account, amount: asNumber(amount) })) },
      panel: { receivablesBilled: asNumber(panelReceivables), realizedRemittances: asNumber(realizedRemittances) },
      outstandingAsOfEnd: Math.max(0, asNumber(outstanding)),
      reconciliation: { lineNetDifference: asNumber(net.minus(invoices.reduce((sum, invoice) => sum.plus(invoice.total), zero()))), warnings: [...warnings, ...(net.minus(invoices.reduce((sum, invoice) => sum.plus(invoice.total), zero())).abs().gt(0.01) ? ['Non-Pharmacy service-line net differs from invoice total; excluded Pharmacy or legacy lines may explain the difference.'] : [])] },
    };
  },
};
