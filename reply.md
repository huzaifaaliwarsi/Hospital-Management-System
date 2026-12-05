# HMS OPD / OBS / ER Sales Summary Thermal Reporting

## Step 1 & Step 2 — Read-Only Audit Report

**Status: COMPLETE. Implementation: NOT STARTED, as instructed.**

No application code, Prisma schema, migration, database, local data, or production VPS was changed. Only this report file was created/updated.

## 1. Current Overview Sources

- `HMS Software/frontend/src/features/superAdmin/SuperAdminModuleView.tsx` renders `opd_overview`, `observation_overview`, and `emergency_overview` through the shared `HospitalInvoicesView` with filters `OPD`, `OBS`, and `ER`.
- `HMS Software/frontend/src/features/frontDesk/billing/HospitalInvoicesView.tsx` owns the shared invoice/queue table, filters, refresh, CSV/Excel export, browser print, and invoice detail modal.
- `HMS Software/frontend/src/App.tsx` routes Super Admin/Admin dashboards and modules.
- `HMS Software/frontend/src/features/dashboard/SuperAdminDashboard.tsx` supports Today, Yesterday, This Week, This Month, Custom Range.
- `HMS Software/frontend/src/features/dashboard/AdminDashboard.tsx` uses the same dashboard API with fewer date controls.

The requested summary must be an Overview-only action/component. It must not be added to Front Desk Hospital Invoices or other portals.

## 2. Canonical Data Sources

### Encounters, lines and departments

- Prisma `HospitalInvoice`: `sourceType`, `encounterType`, `createdAt`, `status`, `subtotal`, `discountTotal`, `total`, `paidTotal`, `patientShare`, `panelReceivable`.
- OPD = `encounterType=OPD` or appointment-flow OPD invoice; Observation = `OBSERVATION`; Emergency = `EMERGENCY`. Admission/IPD is `sourceType=ADMISSION` and out of scope.
- `InvoiceLineItem` is authoritative for billed service lines: `rateSnapshot`, `quantity`, `lineGross`, `discountAmount`, `lineNet`, `patientShare`, `panelReceivable`, `billingSource`, `serviceRateId`.
- `ServiceRate` classification: `name`, `code`, `category`, `departmentId`, `serviceStream`, `billingSource`, `providerType`.
- `Department` classification: `id`, `name`, `code`, `fulfillmentOwnership`, `outsourcedProviderId`, `pharmacyRelated`.
- Outsourced identity is the linked `OutsourcedProvider`, not a hardcoded category.
- Existing source files: `backend/prisma/schema.prisma`, `backend/src/modules/frontdesk/invoices.service.ts`, `backend/src/modules/reports/frontdeskReports.service.ts`, `frontend/src/services/invoiceService.ts`.

### Payments, refunds, panels

- Prisma `PaymentReceipt`: `amount`, `collectedAt`, `method`, `paymentAccount`, `isReversed`, `originalReceiptId`, `hospitalInvoiceId`.
- Methods are `CASH`, `CARD`, `BANK`, `ONLINE`.
- Negative receipts are refunds. Positive `isReversed` receipts are voided and must not count as collections.
- Reuse `backend/src/shared/departmentCollections.ts` (`allocateCollection`, `signedReceiptWhere`) and `backend/src/shared/invoiceAsOf.ts` (`invoiceAsOf`, `receiptsThrough`, `remittancesThrough`).
- Panel receivable is `HospitalInvoice.panelReceivable`/line `panelReceivable`; panel realization is `PanelRemittanceAllocation`. These must not be merged with patient cash.
- Existing refund/void calculations are in `backend/src/modules/reports/frontdeskReports.service.ts`.

### Hospital identity/timezone

- Prisma `HospitalProfile`: `name`, `timezone`, `printHeaderConfig`, `printFooterConfig`, `currencyCode`.
- Default timezone is `Asia/Karachi`.
- Backend setup source: `backend/src/modules/setup/setup.service.ts`; frontend profile/thermal source: `frontend/src/services/hospitalProfileService.ts` and `components/common/ThermalPaymentReceipt.tsx`.

## 3. Existing Reports and Gaps

Routes in `backend/src/modules/reports/reports.routes.ts` include:

- `GET /reports/frontdesk-billing`
- `GET /reports/frontdesk/encounters`
- `GET /reports/frontdesk/invoices`
- `GET /reports/frontdesk/collections`
- `GET /reports/frontdesk/outstanding`
- `GET /reports/frontdesk/discounts`
- `GET /reports/frontdesk/refunds-voids`
- `GET /reports/frontdesk/department-revenue`

They use `authorize('reports', 'view')`.

`backend/src/modules/reports/frontdeskBilling.service.ts` already calculates payment methods/accounts, refunds, invoice counts, gross, discounts, net and outstanding, but its `byCategory` is hardcoded encounter-level categories (OPD, Observation, Emergency, Admission, Custom). It is not the required dynamic line/department breakdown.

`dashboard.service.ts` has another aggregation and a separate `pharmacySummary`; it must not be reused blindly for the new hospital-only summary.

## 4. Date and Financial Policy

### Verified timezone risk

`backend/src/modules/reports/dashboard.service.ts` exports `resolveDateRange`, but uses JavaScript `Date` plus `setHours(0/23,...)`, following the backend process timezone. It does not consistently read `HospitalProfile.timezone`. `shared/hospitalClock.ts` has an Asia/Karachi default, but the current resolver does not apply it to every report boundary.

The new API must convert selected hospital-local dates to UTC instants using configured timezone, defaulting to Asia/Karachi.

### Recommended date bases

1. **Sales/billing:** invoices created in selected local period; exclude VOID; use frozen line snapshots.
2. **Collections:** valid receipts collected in selected local period, including negative refunds; exclude reversed positive receipts.
3. **Refunds:** negative refunds posted in selected period, regardless of invoice creation date.
4. **Outstanding:** balance as of selected period end, including earlier invoices and panel balances/remittances.

Do not claim `Gross - Refund = Cash + Card + Online + Panel`. Billing, collections, refunds and receivables are separate reconciliations.

Primary count should be unique invoices/encounters in the selected billing period. Optionally return separate `uniquePatientCount` based on stable patient IDs; never label invoice count as patient count.

## 5. Dynamic Breakdown Rules

No fixed rows for Consultation, Lab, Ultrasound, X-Ray, ECG, or other examples.

Recommended algorithm:

- Query selected encounter-type invoices and their lines in the invoice-created range.
- Group each line exactly once by `ServiceRate.departmentId` and Department name/code.
- If service department is absent, use invoice department; if both are absent, use auditable `Unclassified / legacy`.
- Preserve `fulfillmentOwnership` and provider name, e.g. `Laboratory (Outsourced: Provider)`.
- Display only groups with actual relevant billing.
- Do not total by both category and department.

Per group:

- Gross Sale = sum `lineGross`.
- Discount = sum `discountAmount`.
- Net Sale = sum `lineNet`.

Compare line sums to invoice totals and return reconciliation warnings for differences.

Current refunds are invoice/payment-level, not service-line-level. Safe policy: show refunds separately as `unallocated invoice-level`; never subtract one invoice refund from every department group.

## 6. Pharmacy Rule

OPD/Observation/Emergency summaries must exclude Pharmacy ERP revenue.

Verified separation:

- `ServiceRate.billingSource` includes `PHARMACY`.
- Executive dashboard has separate `pharmacySummary`.
- Pharmacy bridge/reports are separate modules.

Exclude Pharmacy billing-source lines and Pharmacy ERP/bridge settlement amounts from Hospital Gross/Net and payment totals. If legacy invoices contain mixed lines, include only non-Pharmacy hospital lines. Admission/IPD may later show separate Hospital and Pharmacy sections, but is not part of this batch.

## 7. Recommended API

Route: `GET /reports/overview-sales-summary`.

Authorization: existing `authorize('reports', 'view')`.

Query:

```text
preset=today|yesterday|this_week|this_month|custom
fromDate=YYYY-MM-DD       # required for custom
toDate=YYYY-MM-DD         # required for custom
encounterType=OPD|OBSERVATION|EMERGENCY
status=UNPAID|PARTIALLY_PAID|PAID   # optional
payerType=SELF_PAY|PANEL           # optional
```

Response should include:

- period label, hospital timezone, UTC start/end and accounting policy;
- scope encounter type;
- invoice/encounter count and separately unique patients;
- gross sale, discounts, net sale, void count;
- refunds posted in period and refund allocation policy;
- net collections by payment method and named account;
- outstanding/panel receivable as of period end;
- dynamic department breakdown with gross/discount/net and outsourced metadata;
- line-to-invoice reconciliation difference and warnings.

Reuse Decimal arithmetic and existing as-of/allocation helpers. Existing models are sufficient; no Prisma migration is expected.

## 8. Thermal PDF/Print Feasibility

`frontend/src/components/common/ThermalPaymentReceipt.tsx` already provides reusable 80mm `@page` sizing, compact monospace styling, dynamic lines, hospital profile header, and isolated hidden-iframe printing. Reuse its patterns, not its receipt DTO.

Existing jsPDF utilities are mainly A4/table exports. A dedicated 80mm PDF renderer must be verified; browser dashboard `window.print()` is not acceptable.

Recommended future files:

- `frontend/src/services/overviewSalesSummaryService.ts`
- `frontend/src/components/reports/ThermalSalesSummary.tsx`
- `frontend/src/components/reports/thermalSalesSummaryHtml.ts`
- `frontend/src/components/reports/thermalSalesSummaryPrint.ts`
- `frontend/src/services/thermalSalesSummaryPdfService.ts`
- targeted changes to `HospitalInvoicesView.tsx` through an Overview-only prop/action.

Print and PDF must consume the same normalized API response and dynamic breakdown. Long rows must grow vertically/multi-page without clipping. Zero data must still show hospital name, title, period, zero totals, “No billed services”, and zero payment rows.

## 9. Verification Plan

Backend scenarios:

1. Consultation-only OPD.
2. OPD consultation plus outsourced laboratory.
3. Multiple Observation invoices.
4. Multiple Emergency invoices.
5. Empty configured department omitted.
6. Partial payment.
7. Split Cash/Online with named account.
8. Partial refund.
9. Full refund/void.
10. Panel invoice with outstanding balance.
11. Cross-day payment.
12. Today/custom range around Karachi midnight.
13. Duplicate patient with multiple encounters.
14. Pharmacy exclusion.
15. Role authorization.

Frontend/print scenarios:

- Correct OPD/OBS/ER scope sent from each Overview.
- Super Admin/Admin action only on the three Overview pages.
- Existing table/filters/CSV/Excel/navigation unchanged.
- Long dynamic breakdown, zero-data output, matching PDF/Print values.
- Configured hospital name/timezone/date header.

## 10. Risks and Required Decisions

1. Approve separate invoice-date sales versus receipt-date collections/refunds.
2. Approve invoice-level unallocated refund presentation.
3. Confirm mixed hospital/Pharmacy lines policy.
4. Define whether Panel/Insurance means billed receivable or realized remittance.
5. Make HospitalProfile.timezone authoritative for the new API.
6. Approve invoice/encounter count only, or both it and unique patients.
7. Confirm browser-safe 80mm PDF strategy.
8. Keep IPD/Admission, Front Desk Hospital Invoice thermal summary, and HMS-wide print cleanup out of scope.

## 11. Implementation Readiness

**Ready for implementation after the accounting decisions above are approved.** Existing models and frozen line/payment fields are sufficient. Expected implementation is a new encounter-scoped backend summary service, timezone-correct range resolver, Overview-only action/component, and shared 80mm HTML/PDF/iframe-print renderer.

Production VPS and production database were not accessed.

