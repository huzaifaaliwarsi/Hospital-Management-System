import { jsPDF } from 'jspdf';
import apiClient from './apiClient';

export type OverviewEncounterType = 'OPD' | 'OBSERVATION' | 'EMERGENCY';
export type OverviewSummaryParams = {
  preset: 'today' | 'yesterday' | 'this_week' | 'this_month' | 'custom';
  fromDate?: string;
  toDate?: string;
  encounterType: OverviewEncounterType;
  status?: string;
  payerType?: 'SELF_PAY' | 'PANEL';
};
export interface OverviewSalesSummary {
  hospitalName: string;
  reportTitle: string;
  period: { label: string; from: string; to: string; timezone: string; start: string; end: string };
  scope: { encounterType: OverviewEncounterType };
  counts: { invoiceCount: number; uniquePatientCount: number };
  breakdown: Array<{ key: string; label: string; departmentId: string | null; ownership: string | null; providerName: string | null; grossSale: number; discounts: number; netSale: number }>;
  billing: { grossSale: number; discounts: number; netSale: number; voidedInvoiceCount: number };
  refunds: { postedInPeriod: number; count: number; lineAllocation: string };
  collections: { netPosted: number; byMethod: Array<{ method: string; amount: number }>; byAccount: Array<{ account: string; amount: number }> };
  panel: { receivablesBilled: number; realizedRemittances: number };
  outstandingAsOfEnd: number;
  reconciliation: { lineNetDifference: number; warnings: string[] };
}

const n = (value: any) => Number(value ?? 0);
export async function fetchOverviewSalesSummary(params: OverviewSummaryParams): Promise<OverviewSalesSummary> {
  const response = await apiClient.get<{ data: OverviewSalesSummary }>('/reports/overview-sales-summary', { params });
  const d = response.data.data;
  return {
    ...d,
    counts: { invoiceCount: n(d.counts?.invoiceCount), uniquePatientCount: n(d.counts?.uniquePatientCount) },
    billing: { ...d.billing, grossSale: n(d.billing?.grossSale), discounts: n(d.billing?.discounts), netSale: n(d.billing?.netSale), voidedInvoiceCount: n(d.billing?.voidedInvoiceCount) },
    refunds: { ...d.refunds, postedInPeriod: n(d.refunds?.postedInPeriod), count: n(d.refunds?.count) },
    collections: { netPosted: n(d.collections?.netPosted), byMethod: (d.collections?.byMethod || []).map((x: any) => ({ ...x, amount: n(x.amount) })), byAccount: (d.collections?.byAccount || []).map((x: any) => ({ ...x, amount: n(x.amount) })) },
    panel: { receivablesBilled: n(d.panel?.receivablesBilled), realizedRemittances: n(d.panel?.realizedRemittances) },
    outstandingAsOfEnd: n(d.outstandingAsOfEnd),
    breakdown: (d.breakdown || []).map((x: any) => ({ ...x, grossSale: n(x.grossSale), discounts: n(x.discounts), netSale: n(x.netSale) })),
  };
}

export function money(value: number) { return `PKR ${Number(value || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
function esc(value: unknown) { return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'); }
function shortMethod(value: string) { return value === 'ONLINE' ? 'Online' : value.charAt(0) + value.slice(1).toLowerCase(); }

export function thermalSalesSummaryHtml(data: OverviewSalesSummary) {
  const groups = data.breakdown.map((row) => `<tr><td>${esc(row.label)}${row.providerName ? ` <small>(${esc(row.providerName)})</small>` : ''}</td><td class="amount">${money(row.netSale)}</td></tr>`).join('');
  const methods = data.collections.byMethod.map((row) => `<tr><td>${esc(shortMethod(row.method))}</td><td class="amount">${money(row.amount)}</td></tr>`).join('');
  const accounts = data.collections.byAccount.map((row) => `<tr><td>Account: ${esc(row.account)}</td><td class="amount">${money(row.amount)}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(data.reportTitle)}</title><style>@page{size:80mm auto;margin:0}*{box-sizing:border-box}html,body{width:76mm;margin:0 auto;background:#fff;color:#000;font:10px "Courier New",monospace}body{padding:3mm 2mm 4mm}.center{text-align:center}.title{font-weight:700;font-size:13px;margin:2mm 0}.muted{font-size:9px}.rule{border-top:1px dashed #000;margin:2mm 0}table{width:100%;border-collapse:collapse}td{padding:1mm 0;vertical-align:top}td.amount{text-align:right;white-space:nowrap;padding-left:2mm}small{font-size:8px}.label{font-weight:700}.total td{font-weight:700;font-size:11px;padding-top:1.5mm}.footer{text-align:center;margin-top:4mm;font-size:8px}@media print{.no-print{display:none}}</style></head><body><div class="center label">${esc(data.hospitalName)}</div><div class="center title">${esc(data.reportTitle)}</div><div class="center muted">${esc(data.period.label)} · ${esc(data.period.timezone)}</div><div class="rule"></div><table><tr><td>Encounters / Invoices</td><td class="amount">${data.counts.invoiceCount}</td></tr><tr><td>Unique Patients</td><td class="amount">${data.counts.uniquePatientCount}</td></tr></table><div class="rule"></div><div class="label">SERVICE / DEPARTMENT</div><table>${groups || '<tr><td>No billed services</td><td class="amount">PKR 0.00</td></tr>'}</table><div class="rule"></div><table><tr><td>Gross Billed</td><td class="amount">${money(data.billing.grossSale)}</td></tr><tr><td>Discounts</td><td class="amount">${money(data.billing.discounts)}</td></tr><tr class="total"><td>Net Billed</td><td class="amount">${money(data.billing.netSale)}</td></tr><tr><td>Refunds Posted</td><td class="amount">${money(data.refunds.postedInPeriod)}</td></tr><tr class="total"><td>Net Collections</td><td class="amount">${money(data.collections.netPosted)}</td></tr><tr><td>Outstanding @ End</td><td class="amount">${money(data.outstandingAsOfEnd)}</td></tr></table><div class="rule"></div><div class="label">PAYMENT METHODS</div><table>${methods || '<tr><td>No collections</td><td class="amount">PKR 0.00</td></tr>'}${accounts}</table><div class="rule"></div><table><tr><td>Panel Receivables Billed</td><td class="amount">${money(data.panel.receivablesBilled)}</td></tr><tr><td>Panel Realized</td><td class="amount">${money(data.panel.realizedRemittances)}</td></tr></table><div class="footer">Hospital Billing Summary<br>Generated ${new Date().toLocaleString('en-PK', { timeZone: data.period.timezone })}</div></body></html>`;
}

export function printThermalSalesSummary(data: OverviewSalesSummary) {
  const existing = document.getElementById('thermal-sales-summary-print'); existing?.remove();
  const iframe = document.createElement('iframe'); iframe.id = 'thermal-sales-summary-print'; Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' }); document.body.appendChild(iframe);
  const doc = iframe.contentDocument; if (!doc) return;
  doc.open(); doc.write(thermalSalesSummaryHtml(data)); doc.close();
  setTimeout(() => { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); }, 200);
}

export function downloadThermalSalesSummaryPdf(data: OverviewSalesSummary) {
  const lineCount = Math.max(22, 14 + data.breakdown.length * 2 + data.collections.byMethod.length + data.collections.byAccount.length);
  const pdf = new jsPDF({ unit: 'mm', format: [80, lineCount * 4.2] });
  const left = 4; const right = 76; let y = 7;
  const line = (label: string, value?: string, bold = false) => { pdf.setFont('courier', bold ? 'bold' : 'normal'); pdf.setFontSize(bold ? 9 : 8); pdf.text(label, left, y); if (value) pdf.text(value, right, y, { align: 'right' }); y += 4.2; };
  pdf.setFont('courier', 'bold'); pdf.setFontSize(9); pdf.text(data.hospitalName.slice(0, 38), 40, y, { align: 'center' }); y += 4.5; pdf.setFontSize(10); pdf.text(data.reportTitle, 40, y, { align: 'center' }); y += 4.2; pdf.setFont('courier', 'normal'); pdf.setFontSize(7); pdf.text(`${data.period.label} · ${data.period.timezone}`, 40, y, { align: 'center' }); y += 5; pdf.line(left, y, right, y); y += 4;
  line('Encounters / Invoices', String(data.counts.invoiceCount)); line('Unique Patients', String(data.counts.uniquePatientCount)); y += 1; line('SERVICE / DEPARTMENT', undefined, true);
  for (const row of data.breakdown) line(row.label.slice(0, 30), money(row.netSale)); if (!data.breakdown.length) line('No billed services', money(0)); y += 1; line('Gross Billed', money(data.billing.grossSale)); line('Discounts', money(data.billing.discounts)); line('Net Billed', money(data.billing.netSale), true); line('Refunds Posted', money(data.refunds.postedInPeriod)); line('Net Collections', money(data.collections.netPosted), true); line('Outstanding @ End', money(data.outstandingAsOfEnd)); y += 1; line('PAYMENT METHODS', undefined, true); for (const row of data.collections.byMethod) line(shortMethod(row.method), money(row.amount)); for (const row of data.collections.byAccount) line(`Account: ${row.account}`.slice(0, 30), money(row.amount)); y += 1; line('Panel Receivables Billed', money(data.panel.receivablesBilled)); line('Panel Realized', money(data.panel.realizedRemittances)); y += 3; pdf.setFontSize(7); pdf.text('Hospital Billing Summary', 40, y, { align: 'center' }); pdf.save(`${data.reportTitle.replace(/[^A-Z0-9]+/gi, '_')}_${data.period.from}.pdf`);
}
