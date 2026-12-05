import { jsPDF } from 'jspdf';

export type OverviewEncounterType = 'OPD' | 'OBSERVATION' | 'EMERGENCY';
export function overviewDateKey(value: string | Date, timezone = 'Asia/Karachi'): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  let zone = timezone;
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { zone = 'Asia/Karachi'; }
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  return ['year', 'month', 'day'].map(key => parts.find(p => p.type === key)!.value).join('-');
}
export function overviewDateParams(fromDate: string, toDate: string): Pick<OverviewSummaryParams, 'preset' | 'fromDate' | 'toDate'> {
  if (Boolean(fromDate) !== Boolean(toDate)) throw new Error('Select both From and To dates for the sales summary.');
  return fromDate && toDate ? { preset: 'custom', fromDate, toDate } : { preset: 'all' };
}
export type OverviewSummaryParams = {
  preset: 'all' | 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom';
  fromDate?: string;
  toDate?: string;
  encounterType: OverviewEncounterType;
  status?: string;
  payerType?: 'SELF_PAY' | 'PANEL';
};
export interface OverviewSalesSummary {
  hospitalName: string;
  reportTitle: string;
  period: { label: string; from: string; to: string; timezone: string; start: string | null; end: string };
  scope: { encounterType: OverviewEncounterType; status?: string; payerType?: string };
  counts: { invoiceCount: number; uniquePatientCount: number };
  breakdown: Array<{ key: string; label: string; departmentId: string | null; ownership: string | null; providerName: string | null; grossSale: number; discounts: number; netSale: number }>;
  billing: { grossSale: number; discounts: number; netSale: number; voidedInvoiceCount: number };
  refunds: { postedInPeriod: number; count: number; lineAllocation: string };
  collections: { netPosted: number; unallocatedAdvances?: number; byMethod: Array<{ method: string; amount: number }>; byAccount: Array<{ account: string; amount: number }> };
  panel: { receivablesBilled: number; realizedRemittances: number; outstandingAsOfEnd?: number };
  outstandingAsOfEnd: number;
  reconciliation: { lineNetDifference: number; warnings: string[] };
}

const n = (value: any) => Number(value ?? 0);
export async function fetchOverviewSalesSummary(params: OverviewSummaryParams): Promise<OverviewSalesSummary> {
  const { default: apiClient } = await import('./apiClient');
  const response = await apiClient.get<{ data: OverviewSalesSummary }>('/reports/overview-sales-summary', { params });
  const d = response.data.data;
  return {
    ...d,
    counts: { invoiceCount: n(d.counts?.invoiceCount), uniquePatientCount: n(d.counts?.uniquePatientCount) },
    billing: { ...d.billing, grossSale: n(d.billing?.grossSale), discounts: n(d.billing?.discounts), netSale: n(d.billing?.netSale), voidedInvoiceCount: n(d.billing?.voidedInvoiceCount) },
    refunds: { ...d.refunds, postedInPeriod: n(d.refunds?.postedInPeriod), count: n(d.refunds?.count) },
    collections: { unallocatedAdvances: n(d.collections?.unallocatedAdvances), netPosted: n(d.collections?.netPosted), byMethod: (d.collections?.byMethod || []).map((x: any) => ({ ...x, amount: n(x.amount) })), byAccount: (d.collections?.byAccount || []).map((x: any) => ({ ...x, amount: n(x.amount) })) },
    panel: { outstandingAsOfEnd: n(d.panel?.outstandingAsOfEnd), receivablesBilled: n(d.panel?.receivablesBilled), realizedRemittances: n(d.panel?.realizedRemittances) },
    outstandingAsOfEnd: n(d.outstandingAsOfEnd),
    breakdown: (d.breakdown || []).map((x: any) => ({ ...x, grossSale: n(x.grossSale), discounts: n(x.discounts), netSale: n(x.netSale) })),
  };
}

export function money(value: number) { return `PKR ${Number(value || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function esc(value: unknown) { return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'); }
function shortMethod(value: string) { return value === 'ONLINE' ? 'Online' : value.charAt(0) + value.slice(1).toLowerCase(); }


export type SummaryRow = { label: string; value?: string; heading?: boolean };
/** Single normalized receipt model: no independent PDF/print financial calculations. */
export function salesSummaryRows(d: OverviewSalesSummary): SummaryRow[] {
  const rows: SummaryRow[] = [
    { label: d.hospitalName, heading: true }, { label: d.reportTitle, heading: true },
    { label: d.period.label + ' - ' + d.period.timezone },
    { label: 'Status: ' + (d.scope.status || 'ALL') + ' / Payer: ' + (d.scope.payerType || 'ALL') },
    { label: 'Invoices', value: String(d.counts.invoiceCount) },
    { label: 'Unique Patient Identities', value: String(d.counts.uniquePatientCount) },
    { label: 'SERVICE / DEPARTMENT (NET)', heading: true },
    ...d.breakdown.map(r => ({ label: r.label + (r.providerName ? ' (' + r.providerName + ')' : ''), value: money(r.netSale) })),
  ];
  if (!d.breakdown.length) rows.push({ label: 'No billed services', value: money(0) });
  rows.push(
    { label: 'Gross Billed', value: money(d.billing.grossSale) },
    { label: 'Discounts', value: money(d.billing.discounts) },
    { label: 'Net Billed', value: money(d.billing.netSale), heading: true },
    { label: 'Refunds Posted (unallocated)', value: money(d.refunds.postedInPeriod) },
    { label: 'Net Patient Collections', value: money(d.collections.netPosted), heading: true },
    { label: 'Uninvoiced Advances (included)', value: money(d.collections.unallocatedAdvances || 0) },
    { label: 'Selected Invoices Outstanding', value: money(d.outstandingAsOfEnd) },
    { label: 'PAYMENT METHODS (NET)', heading: true },
    ...d.collections.byMethod.map(r => ({ label: shortMethod(r.method), value: money(r.amount) })),
  );
  if (!d.collections.byMethod.length) rows.push({ label: 'No collections', value: money(0) });
  if (d.collections.byAccount.length) rows.push({ label: 'ACCOUNT DETAIL (included above)', heading: true }, ...d.collections.byAccount.map(r => ({ label: r.account, value: money(r.amount) })));
  rows.push(
    { label: 'Panel Receivables Billed', value: money(d.panel.receivablesBilled) },
    { label: 'Panel Realized in Period', value: money(d.panel.realizedRemittances) },
    { label: 'Selected Invoices Panel Due', value: money(d.panel.outstandingAsOfEnd || 0) },
    { label: 'Sales and outstanding: invoices created in selected period; balances at period end. Collections/refunds and panel realization: posting date, including payments for earlier invoices.' },
    { label: 'RECONCILIATION NOTES', heading: true }, ...d.reconciliation.warnings.map(label => ({ label })),
    { label: 'Hospital Billing Summary', heading: true },
  );
  return rows;
}
function layoutRows(data: OverviewSalesSummary) {
  const pdf = new jsPDF({ unit: 'mm', format: [80, 280] });
  const rows = salesSummaryRows(data).map(row => {
    pdf.setFont('courier', row.heading ? 'bold' : 'normal'); pdf.setFontSize(8);
    const amountWidth = row.value ? Math.min(40, pdf.getTextWidth(row.value) + 2) : 0;
    const lines = pdf.splitTextToSize(row.label, 72 - amountWidth) as string[];
    return { ...row, lines, height: Math.max(1, lines.length) * 3.5 + 1.5 };
  });
  return { rows, height: Math.min(280, Math.max(80, 12 + rows.reduce((s,r) => s + r.height, 0))) };
}
export function thermalSalesSummaryHtml(data: OverviewSalesSummary) {
  const { height } = layoutRows(data);
  const rows = salesSummaryRows(data).map(row => '<tr' + (row.heading ? ' class="heading"' : '') + '><td' + (row.value === undefined ? ' colspan="2"' : '') + '>' + esc(row.label) + '</td>' + (row.value === undefined ? '' : '<td class="amount">' + esc(row.value) + '</td>') + '</tr>').join('');
  return '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(data.reportTitle) + '</title><style>'
    + '@page{size:80mm ' + height + 'mm;margin:4mm}*{box-sizing:border-box}html,body{width:72mm;margin:0;background:white;color:black;font:8pt "Courier New",monospace}table{width:100%;border-collapse:collapse;table-layout:auto}tr{break-inside:avoid}td{padding:0.75mm 0;vertical-align:top;overflow-wrap:anywhere}td.amount{text-align:right;white-space:nowrap;padding-left:2mm}.heading{font-weight:bold;border-top:1px dashed black}.heading td{padding-top:1.5mm}'
    + '</style></head><body><table>' + rows + '</table></body></html>';
}
export function printThermalSalesSummary(data: OverviewSalesSummary) {
  document.getElementById('thermal-sales-summary-print')?.remove();
  const iframe = document.createElement('iframe'); iframe.id = 'thermal-sales-summary-print';
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' });
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument; if (!doc) { iframe.remove(); return; }
  doc.open(); doc.write(thermalSalesSummaryHtml(data)); doc.close();
  setTimeout(async () => {
    await doc.fonts?.ready;
    if (!iframe.isConnected) return;
    iframe.contentWindow?.focus(); iframe.contentWindow?.print();
  }, 200);
}
export function createThermalSalesSummaryPdf(data: OverviewSalesSummary) {
  const { rows, height } = layoutRows(data);
  const pdf = new jsPDF({ unit: 'mm', format: [80, height] });
  let y = 7;
  for (const row of rows) {
    // Keep ordinary department labels with their amount across page boundaries.
    if (row.height <= height - 12 && y + row.height > height - 5) { pdf.addPage([80, height]); y = 7; }
    pdf.setFont('courier', row.heading ? 'bold' : 'normal'); pdf.setFontSize(8);
    for (let i = 0; i < row.lines.length; i++) {
      if (y > height - 5) { pdf.addPage([80, height]); y = 7; }
      pdf.text(row.lines[i], 4, y);
      if (i === 0 && row.value !== undefined) pdf.text(row.value, 76, y, { align: 'right' });
      y += 3.5;
    }
    y += 1.5;
  }
  return pdf;
}
export function downloadThermalSalesSummaryPdf(data: OverviewSalesSummary) {
  createThermalSalesSummaryPdf(data).save(data.reportTitle.replace(/[^A-Z0-9]+/gi, '_') + '_' + (data.period.from || 'overall') + '.pdf');
}
