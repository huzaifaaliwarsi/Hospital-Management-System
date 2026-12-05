# HMS Step 1 & 2 - Consolidated Final QA Report

Date: 05-Dec-2026
Scope: OPD / Observation / Emergency Overview Sales Summary, backend financial reconciliation and 80mm Print/PDF.
Environment: local repository and confirmed PostgreSQL `localhost:5432/chss_hms` only.

## 1. Status

**Local targeted QA passed; implementation-related defects corrected. Production approval remains CONDITIONAL / NOT READY for unrestricted historical financial reporting.**

- Relevant backend suite: **105/105 tests passed across 9 files**, including 2 real PostgreSQL tests.
- Frontend summary suite: **5/5 tests passed**.
- Isolated Chrome iframe-print verification: **passed**.
- Backend typecheck/build: **passed**.
- Frontend typecheck/build: **passed again after the final pagination refinement**.
- Prisma validation: **passed**. Migration status: **73 migrations, local schema up to date**.
- No production access/deployment, database reset, schema migration, or modification of historical financial records.
- No Step 3 cleanup or unrelated reporting redesign.

This report supersedes the earlier audit/implementation claims in this file. In particular, the old statement blaming hospital Shift Management configuration for the five Front Desk test failures was incorrect.

## 2. Verified defects and corrections

1. **Hospital midnight conversion:** the previous two-pass resolver returned UTC midnight instead of Karachi midnight. Corrected offset iteration. Local 05-Dec-2026 now starts at `2026-12-04T19:00:00.000Z` and ends at `2026-12-05T18:59:59.999Z`.
2. **Pharmacy leakage:** previously, a single hospital line made all mixed-invoice receipts eligible; Pharmacy also leaked into outstanding/panel totals. The summary now reuses canonical `allocateInvoiceAmount(..., { excludePharmacy: true })` for receipt, refund, panel and balance allocations. Pharmacy-only invoices are excluded.
3. **Panel date scope:** realized remittances were cumulative through the end date but presented as a period figure. Now only allocations received inside the selected period contribute to Panel Realized; cumulative allocations are used separately for end-date balances.
4. **Outstanding:** replaced aggregate total-minus-cash arithmetic with canonical per-invoice `invoiceBalance`, using receipts/remittances through period end. Full refunds, voids, panel patient-share separation and overpayments no longer incorrectly offset unrelated invoices.
5. **Dynamic grouping:** uses canonical `hospitalServiceDepartment`, including compatible invoice/appointment fallback. Outsourced provider identity is returned. Fully discounted billed groups are retained; unbilled configured departments remain absent.
6. **Status/date filters:** custom dates are validated, including missing dates, impossible dates and reversed ranges. VOID no longer silently becomes the all-nonvoid cohort. Receipt-derived financial status is applied consistently to the invoice cohort.
7. **Authorization:** changed only the summary endpoint to existing `authorize('management-reports', 'view')`. General report permission had also admitted Front Desk, Admission and Inventory roles.
8. **Advances:** unlinked appointment receipts are included once in OPD collections and separately labeled. Once linked to an invoice they are not double counted.
9. **Print/PDF:** replaced separate presentation mappings with one normalized row model. Removed truncation of department/provider/account names. Added measured wrapping, dynamic 80mm page height and pagination with ordinary rows kept together.
10. **Filter mismatch protection:** summary actions reject a half-entered custom range, unsupported search/outstanding-only filters, or a selected queue inconsistent with the current Overview, instead of silently printing a different dataset.

## 3. Files changed during this QA task

Paths below are relative to the project root.

### Backend implementation

- `HMS Software/backend/src/modules/reports/overviewSalesSummary.service.ts`: timezone correction; canonical financial allocation/balances; period-correct panel totals; advances; consistent cohort filters; reconciliation notes; read-only repeatable-read transaction.
- `HMS Software/backend/src/modules/reports/frontdeskReports.schemas.ts`: summary-only custom-range validation and REFUNDED financial-status filter.
- `HMS Software/backend/src/modules/reports/reports.routes.ts`: management-only authorization for the summary endpoint.

### Backend tests

- `HMS Software/backend/tests/overviewSalesSummary.test.ts`: new timezone, date-validation, role and actual local HTTP route tests.
- `HMS Software/backend/tests/overviewSalesSummary.database.test.ts`: new opt-in, local-host-gated PostgreSQL reconciliation tests with rollback-only fixtures, plus existing-ledger read-only checks.
- `HMS Software/backend/tests/phase4_frontdesk.test.ts`: controlled test clock within the existing mocked shifts; no runtime shift change.

### Frontend

- `HMS Software/frontend/src/services/overviewSalesSummaryService.ts`: shared receipt rows, normalized additional figures, wrapped 80mm HTML/PDF, standalone PDF generation for tests, isolated iframe print.
- `HMS Software/frontend/src/features/frontDesk/billing/HospitalInvoicesView.tsx`: summary-only guardrails for unsupported/mismatched filters.
- `HMS Software/frontend/src/__tests__/overview-summary.fixture.ts`: synthetic receipt datasets.
- `HMS Software/frontend/src/__tests__/overview-summary.test.ts`: amount parity/multiplicity, 80mm page bounds, empty/long datasets, escaping and Overview integration checks.
- `HMS Software/frontend/src/__tests__/overview-summary.browser-fixture.ts`: isolated iframe print and browser layout assertions.
- `HMS Software/frontend/src/__tests__/run-overview-summary-browser.mjs`: local headless Chrome harness, with external connections blocked.

### Generated / documentation

- `HMS Software/backend/api/index.js` and `backend/tsconfig.tsbuildinfo`: regenerated by the existing backend build.
- Frontend `dist`: regenerated by the existing build.
- `HMS Software/frontend/tmp/pdfs/`: local QA PDF/HTML/PNG evidence, not additional reports.
- `reply.md`: this single consolidated report.

Existing unrelated working-tree changes were preserved. No patient-weight field or table column was changed in this QA task; the preceding removal of the extra Weight table column remains intact.

## 4. Accounting rules actually verified

Endpoint: `GET /api/v1/reports/overview-sales-summary`.

- Supported encounter types: OPD, OBSERVATION, EMERGENCY; legacy appointment invoices with null encounter type also map to OPD.
- Hospital identity/timezone: `HospitalProfile`, default timezone `Asia/Karachi`.
- Gross billed = sum of relevant non-Pharmacy `InvoiceLineItem.lineGross` on non-VOID invoices created in the billing period.
- Discounts = sum of corresponding `discountAmount`.
- Net billed = sum of corresponding `lineNet`.
- Refunds = absolute negative hospital-attributed receipt amounts posted in the period.
- Net patient collections = valid signed hospital-attributed receipts posted in the period, plus eligible uninvoiced OPD booking advances.
- Positive reversed receipts are ignored; negative refund receipts remain counted according to the existing canonical rules.
- Payment methods are generated from actual receipt methods. Named accounts are subordinate detail, explicitly labeled as already included in method totals.
- Panel receivables billed = hospital-attributed panel receivable on invoices created in the period.
- Panel realized = hospital-attributed remittance allocations received in the period, independently of invoice creation date.
- Outstanding = sum of canonical per-invoice patient and panel due using receipts/remittances through the selected end date. Panel outstanding is also separately returned.
- Monetary aggregation/allocation uses Prisma Decimal and canonical cent rounding; conversion to JSON numbers occurs only at the response boundary.
- Collections are not forced to equal billed sales. Refunds are not arbitrarily deducted from department billing groups.

### Identity and grouping

- Invoice count means non-void hospital invoices created in the billing period, not receipt rows and not deduplicated encounters.
- Unique patient count means distinct stored panel/self-pay identities. Multiple invoices linked to the same identity count once.
- Separate self-pay records for the same human are not heuristically merged; this limitation is exposed in reconciliation notes.
- Service department takes priority. Canonical fallback avoids assigning an internal service to an incompatible outsourced header.
- Each line contributes to exactly one department; provider name is descriptive metadata, not a second financial total.
- No hardcoded department/service/payment-account categories are introduced.

### Pharmacy exclusion

- Pure Pharmacy invoices, receipts and refunds are excluded.
- Mixed-invoice hospital shares use the existing cent-rounded allocation, retaining Pharmacy's share outside hospital totals.
- Panel allocations and outstanding use the same stream exclusion.
- No Pharmacy ERP revenue, cash ledger, bridge settlement or Admission/IPD reporting table is queried by this summary.
- Mixed invoice refunds have no service-line attribution. Their hospital share is a canonical allocation, not proof of which service was refunded; a warning is returned and printed.

## 5. Real PostgreSQL reconciliation results

The test constructs canonical invoice lines, signed receipts and panel remittance allocations inside one transaction. All fixtures are scoped to newly created IDs; existing business records are not updated. The transaction is deliberately rolled back and absence of fixture invoices/users is verified afterward.

For each of OPD, OBSERVATION and EMERGENCY, the controlled dataset reconciled to:

| Figure | Expected | Actual |
|---|---:|---:|
| Gross billed | 465.00 | 465.00 |
| Discounts | 55.00 | 55.00 |
| Net billed | 410.00 | 410.00 |
| Net patient collections | 220.00 | 220.00 |
| Refunds posted | 120.00 | 120.00 |
| Cash, net | 170.00 | 170.00 |
| Online, net | 50.00 | 50.00 |
| Panel realized in period | 20.00 | 20.00 |
| Panel outstanding at end | 30.00 | 30.00 |
| Total outstanding at end | 260.00 | 260.00 |
| Billed invoice count | 4 | 4 |
| Unique stored patient identities | 1 | 1 |

Also passed:

- Partial/unpaid invoice; split Cash/Online with named wallet.
- Positive reversed payment exclusion.
- Partial refund; full refund; void invoice/refund.
- Mixed hospital/Pharmacy invoice and Pharmacy-only invoice/refund.
- Two separately configured outsourced departments/providers; unbilled department omitted.
- Fully discounted service line.
- Cross-day collection from an earlier invoice.
- Next-day refund and next-day panel remittance excluded from the current day and included on the next day.
- Exact Karachi midnight boundary; Today equals the equivalent custom range.
- PANEL-only and VOID-only cohorts; empty range.
- Uninvoiced advance of 35 raises collections from 220 to 255; linking it to an invoice preserves 255 and reduces uninvoiced advances to zero.
- Decimal-cent receipts of 0.01 and 0.02 reconcile exactly to 0.03.
- Existing local OPD/OBS/ER reports were also executed without fixture scoping; department/method totals reconcile to their respective report totals.

These are real database-backed canonical ledger fixtures, not a claim that every production registration/payment workflow was exercised end-to-end.

## 6. Five Front Desk failures: verified cause and resolution

Baseline rerun: `phase4_frontdesk.test.ts` had **21 passed / 5 failed**; queue-token tests had **9 passed**.

All five failed with: no applicable active master shift at approximately 19:15 Asia/Karachi.

The test file mocks Prisma and defines only:
- Morning 08:00-16:25.
- Evening 16:25-19:00.

It nevertheless used the real current clock. Therefore its results depended on the time the tests were run. This did **not** establish a problem with the hospital's real Shift Management records.

Fix: fake only Date inside the test lifecycle, pin to `2026-12-05T05:00:00Z` (10:00 Karachi), and restore real timers after each test.

Final result: **26/26 Front Desk tests passed**, **9/9 token tests passed**. Actual master shifts, token counters and runtime shift rules were untouched.

## 7. Print/PDF and access verification

- Print and PDF consume `salesSummaryRows` from the same normalized response.
- Tests compare every formatted amount and its occurrence count in HTML and PDF, not merely the presence of one matching total.
- Empty, normal and 80-department stress datasets passed.
- PDF width: **80mm**. Long dataset: **6 pages**, each at most **280mm** high.
- PDF text-position bounds were checked across every page.
- Department/provider/account labels wrap instead of being truncated. Ordinary rows stay together across PDF pages.
- Chrome iframe test verified print invocation, matching monetary values, absence of application sidebar/navigation, and **272.125px** content width (approximately 72mm inside 80mm paper).
- Downloaded PDF and Chrome-generated print PDF were rendered using Poppler and visually inspected. No clipping/amount overlap was found in the inspected normal receipt; the long fixture was also rendered for pagination inspection.
- Source inspection found exactly three `overviewEncounterType` instances, all in `SuperAdminModuleView`. `App.tsx` shares this module only between Admin and Super Admin portals.
- Ordinary Front Desk instances do not enable the special summary prop.
- Actual local HTTP endpoint tests: unauthenticated 401; Front Desk/Admission/Inventory/Pharmacy Super Admin 403; Admin and Super Admin 200; invalid custom range 400.
- Table pagination is not sent to the report API; report queries are not limited to the displayed 15 rows.
- Hospital-wide management scope is retained; no new organization/department access model is introduced.

Physical printer drivers and Firefox/Edge print behavior have not been certified. Chrome automation is not a physical-printer test.

## 8. Executed commands and results

From `HMS Software/backend`:

```powershell
$env:HMS_LOCAL_REPORT_QA='1'
npx.cmd vitest run tests/overviewSalesSummary.test.ts tests/overviewSalesSummary.database.test.ts tests/phase4_frontdesk.test.ts tests/queueTokenSystem.test.ts tests/departmentPayables.test.ts tests/collectionReportRefund.test.ts tests/frontdeskBillingRefund.test.ts tests/financialIsolation.test.ts tests/refundAuthoritativeCalculation.test.ts
npm.cmd run typecheck
npm.cmd run build
npx.cmd prisma validate
npx.cmd prisma migrate status
```

Results: **105/105 passed**, typecheck/build passed, Prisma valid, 73 migrations up to date. No migrations were executed.

Per-file test totals: overview unit/HTTP 14; overview database 2; Front Desk 26; queue 9; department payables 16; collection-refund 3; Front Desk billing-refund 5; financial isolation 19; authoritative refund 11.

From `HMS Software/frontend`:

```powershell
npx.cmd tsx --test src/__tests__/overview-summary.test.ts
node src/__tests__/run-overview-summary-browser.mjs
npm.cmd run lint
npm.cmd run build
```

Results: **5/5 summary tests passed**, isolated Chrome checks passed. Final typecheck and production build both passed after the last pagination refinement.

Other checks:
- `git diff --check`: passed (line-ending advisories only).
- Poppler `pdfinfo` / `pdftoppm`: generated and inspected local PDF evidence.
- Initial sandbox Node execution failed with `uv_os_get_passwd ENOMEM`; isolated browser execution also timed out at `Runtime.enable`. Approved outside-sandbox reruns passed. These were tooling failures, not hidden test passes.
- Non-blocking build warnings: large Vite bundle; dynamic API-client import also exists as static imports elsewhere.
- Poppler reported a missing Symbol display font for jsPDF's unused default font set; rendered receipt text remained legible.
- No claim is made that the entire repository-wide test suite was run.

## 9. Read-only safety and database impact

- Public report generation runs inside a PostgreSQL **REPEATABLE READ, READ ONLY** transaction.
- Injected fixture readers expose only required read methods and fail on attempted mutations.
- Existing-ledger verification also monitored Prisma model operations; no business-record write was observed.
- Invoice, receipt, shift and panel-remittance counts were identical before and after existing-ledger reports.
- Test inserts/fixture-only updates occur only in the opt-in rollback transaction. No cleanup deletion of historical records is used.
- Database test execution refuses a non-loopback host or a database other than `chss_hms`.
- No Prisma/schema changes or migrations were required.
- No VPS connection, production deployment or restart of the user's running local application was performed in this QA task. Build success does not imply an already-running process has loaded the rebuilt code.

## 10. Remaining limitations and production readiness

**Do not treat this as unconditional production financial sign-off.**

1. **Historical as-of reconstruction:** payment/remittance dates are respected, but invoices/lines and positive-reversal flags are mutable current snapshots. A later void, service edit or reversal cannot be accurately reconstructed for a prior end date from this summary alone. This limitation is returned and printed. Strict historical accounting certification remains blocked pending a separately approved historical-ledger policy/implementation.
2. **Mixed Pharmacy refund attribution:** canonical weighted allocation excludes the Pharmacy share, but receipts do not identify refunded service lines. Finance must approve this allocation policy; do not describe it as exact service-level attribution.
3. **Legacy line/total mismatches:** returned as reconciliation warnings; historical amounts are not silently repaired or redistributed.
4. **Patient counting:** separate self-pay identities cannot be proven to represent separate people. Counts are explicitly labeled as patient identities.
5. **Scale:** existing local data and fixtures were tested; production-volume performance was not benchmarked. The report reads historical invoices through the period end and their receipt/remittance history.
6. **Physical output:** check actual 80mm paper, margins, driver settings and supported browsers before rollout.
7. **Deployment:** separately review and approve backend/frontend release, environment timezone, database permissions for read-only transactions and rollback plan. Restart/reload the intended local application for manual acceptance if it is still running an older build.

No unresolved targeted-test failure remains. Production VPS remains untouched.

### Final frontend rerun

Completed successfully: `npm.cmd run lint` (`tsc --noEmit`) and `npm.cmd run build` passed. Vite transformed 2913 modules and completed the final build in 22.60 seconds. Only the non-blocking bundle/import warnings listed above remain. All six pages of the final long PDF were rendered and visually inspected after the row-pagination fix; labels and amounts remain within page bounds.
