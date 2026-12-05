# HMS OPD / OBS / ER Sales Summary Thermal Reporting

## Step 1 & Step 2 — Read-Only Audit Report

**Status: IMPLEMENTED LOCALLY. Production deployment: NOT PERFORMED.**

The requested Step 1 and Step 2 implementation was completed in the local repository. No production VPS/database was accessed. No Prisma migration or historical financial data change was made.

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


## 12. Local Implementation Completed

### Changed files

Backend:
- `HMS Software/backend/src/modules/reports/overviewSalesSummary.service.ts` — new timezone-aware OPD/OBS/ER financial aggregation.
- `HMS Software/backend/src/modules/reports/frontdeskReports.schemas.ts` — new validated query schema.
- `HMS Software/backend/src/modules/reports/reports.routes.ts` — registered `GET /api/v1/reports/overview-sales-summary`.
- `HMS Software/backend/src/modules/reports/dashboard.controller.ts` — endpoint controller.

Frontend:
- `HMS Software/frontend/src/services/overviewSalesSummaryService.ts` — normalized API client, canonical 80mm HTML, isolated print, and compact jsPDF download.
- `HMS Software/frontend/src/features/frontDesk/billing/HospitalInvoicesView.tsx` — Overview-only summary action; ordinary Front Desk invoice pages retain their existing table print/PDF actions.
- `HMS Software/frontend/src/features/superAdmin/SuperAdminModuleView.tsx` — enables summary actions only for OPD, Observation, and Emergency Overview instances.

### Implemented accounting behavior

- Sales use invoices created in the selected hospital-local period.
- VOID invoices are excluded from billed sales; a requested VOID status does not reintroduce void sales.
- Collections/refunds use signed valid PaymentReceipt rows posted in the selected period.
- Positive reversed receipts are excluded; negative refund receipts remain visible as refunds.
- Outstanding uses invoices and valid receipts/remittances through the selected period end.
- Gross, discount, and net are summed from non-Pharmacy InvoiceLineItem snapshots.
- Net collections are signed receipt totals; they are not forced to equal net billed.
- Panel receivables billed and realized panel remittances are returned separately.
- Decimal arithmetic is used throughout the backend aggregation.
- Reconciliation warnings are returned when non-Pharmacy line net differs from invoice total, including possible mixed Pharmacy/legacy lines.

### Dynamic grouping and Pharmacy

Each non-Pharmacy service line is grouped once by ServiceRate's canonical Department. Invoice Department is used only when service department is unavailable; otherwise the response uses an auditable Unclassified / legacy bucket. Department ownership and outsourced provider names are returned. Zero-activity departments are omitted.

Pharmacy billing-source lines are excluded from OPD/OBS/ER hospital sales, collections eligibility, dynamic groups, and panel/outstanding calculations. Admission/IPD reporting remains out of scope.

### Print and PDF

Overview pages now show Summary PDF and Summary Print actions. The Summary Print action uses an isolated hidden iframe with 80mm print CSS; it does not print the dashboard/sidebar/table. Summary PDF uses the same normalized backend response and generates a variable-height 80mm jsPDF document. Both include hospital name, report title, period/timezone, encounter count, unique patients, dynamic groups, gross, discounts, net billed, refunds, net collections, payment methods/accounts, panel figures, outstanding, and footer.

Existing Front Desk Hospital Invoices pages without `overviewEncounterType` are unchanged.

### Filters and scope

The action sends the active Overview encounter type, selected status, payer filter, and custom From/To date when both dates are selected. Without a custom range it requests the current hospital-local Today period. The API itself validates encounter type as OPD, OBSERVATION, or EMERGENCY and remains protected by the existing `reports:view` authorization middleware.

### Verification results

Passed:
- Backend TypeScript typecheck.
- Frontend TypeScript check (`npm run lint`).
- Backend production build.
- Frontend production build.
- Prisma validate.
- Prisma migrate status: local database schema up to date.
- New route smoke check: unauthenticated request returned expected 401, confirming route registration and authorization.
- Local backend restarted from the fresh build on port 4000.

Focused legacy test command:
- `queueTokenSystem.test.ts`: 9/9 passed.
- `phase4_frontdesk.test.ts`: 21/26 passed.
- Combined: 30/35 passed.
- Five failures are existing appointment/walk-in tests caused by the local master Shift configuration having no applicable active shift at 19:01 Asia/Karachi; they fail before the new sales-summary aggregation is exercised. No new summary-specific automated fixture was added yet.

### Remaining issues

1. The full requested financial scenario matrix still needs database-backed fixtures for partial refunds, split payments, panel remittances, mixed Pharmacy lines, and cross-day receipts.
2. The local test database's active shift coverage must be configured for the five pre-existing frontdesk tests; no test data was changed by this implementation.
3. PDF and print use the same normalized response and values, but a physical 80mm printer and browser-specific PDF rendering still require manual verification.
4. The current Overview date controls use blank dates as “Today” for summary actions; an explicit all-time summary was not introduced.
5. Refunds remain intentionally unallocated to departments because current refund records have no service-line identity.
6. Existing Overview list/table date filtering is not redesigned; the summary's accounting scope is explicitly server-defined.

### Production readiness

**Not ready for production deployment yet.** Before VPS rollout, run the complete scenario matrix against a production-like backup/staging copy, verify real HospitalProfile timezone and permissions, confirm Finance approval of invoice-date versus receipt-date policy, test an 80mm printer/PDF in supported browsers, review Pharmacy exclusion with Finance, and resolve the five pre-existing shift-coverage test failures. No production deployment was performed.

## Small UI correction: remove extra Weight table column (2026-12-05)

Status: COMPLETE for the requested frontend rendering change.

- Changed only `HMS Software/frontend/src/features/frontDesk/billing/HospitalInvoicesView.tsx` and this report for this task. Existing unrelated working-tree changes were preserved.
- Removed the Weight header and each invoice row's weight cell from the shared Hospital Invoices & Ledger Registry table. Shared Overview instances inherit this change.
- Changed the empty-state span from 15 to 14. Static verification confirms 14 header columns, 14 row cells and 14 effective footer columns. The existing footer already spans 14 columns and needs no change; monetary totals now align with their headers.
- Existing automatic table widths and horizontal/vertical overflow handling remain intact. No browser visual or responsive-device inspection was performed.
- Registration, patient profile, invoice details, other medical weight fields, exports, filters, billing calculations, payment/refund flows and token logic were not changed. No backend, database, migration or production VPS action was performed for this correction.
- Verification from `HMS Software/frontend`: `npm.cmd run lint` (`tsc --noEmit`) PASSED, exit 0; `npm.cmd run build` PASSED, exit 0 (2913 modules transformed). Vite reported a non-blocking large-chunk warning.
- Static table check also confirmed no Weight label or patientWeight reference remains in the rendered table. Existing export weight data remains unchanged.
