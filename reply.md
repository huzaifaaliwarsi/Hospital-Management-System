# HMS Step 3 — export standardization status

Date: 06-Dec-2026. Local HMS only. **PARTIAL / production NO-GO.** This is the single consolidated Step 3 report. No production access, migration, financial posting change, or patient/financial record write was made.

## Counts and scope

- Source inventory includes **29 direct `window.print()` calls in 24 frontend feature/component files** after the fixes below. These include thermal or document-window calls that require individual classification.
- `ExportMenu` has two caller sites. The generic Super Admin module caller was removed because that placeholder screen supplied no records. `DataTable` supplies its full locally filtered array and visible columns, except the runtime mock ModulePlaceholder screen where export is disabled.
- An exact total of all supported export actions across PDF/Print/XLSX/CSV is **not yet verified**. Therefore the number fully document-verified is **0**. Passing builds or a button rendering are not counted as document verification.

## Implemented source changes

| Area | Source files | Change |
| --- | --- | --- |
| Shared export | `frontend/src/services/tableExportService.ts` | Structured jsPDF/autoTable, XLSX and isolated Print reused; HTML cell escaping, repeated print headers, safe CSV/XLSX strings, UTF-8 BOM, optional contact fields, configured-profile requirement, supported data-URI PDF logo. |
| Settings | `frontend/src/services/hospitalProfileService.ts` | Exports reject unprimed demo profile; missing hospital name/country from the server no longer inherit the client demo values. |
| Shared callers | `frontend/src/components/tables/ExportMenu.tsx`, `DataTable.tsx` | Removed fabricated preview, fake hash/page count and full-app Print. Real rows/columns only; DataTable exports visible columns from its filtered, unpaged array. |
| Unsupported placeholder | `frontend/src/features/shared/ModulePlaceholderView.tsx`, `features/superAdmin/SuperAdminModuleView.tsx` | Disabled or removed export controls with no authorized real dataset. |
| Hospital Invoices | `frontend/src/features/frontDesk/billing/HospitalInvoicesView.tsx` | PDF/Print/XLSX/CSV use one filtered row mapping, genuine XLSX, numeric money cells, configured HospitalProfile. Existing 80mm Overview actions remain separate. `transactions: true` bypasses the ordinary 200-invoice backend cap. |
| Appointments | `backend/src/modules/frontdesk/appointments.schemas.ts`, `appointments.service.ts`, `frontend/src/services/frontdeskApiService.ts`, `features/frontDesk/appointments/AppointmentsView.tsx`, generated `backend/api/index.js` | Existing authorized GET endpoint accepts read-only `all=true`; export refetches all matching date/department/doctor/status/search rows while screen list keeps its 100-row cap. CSV/XLSX/Print use the same columns. |
| Supplier ledger | `frontend/src/features/inventory/SupplierLedgerView.tsx` | Print uses filtered ledger rows and isolated report document; overall supplier outstanding is labeled separately. |
| This report | `reply.md` | Consolidated current status and pending paths. |

## Action coverage checklist

| Portal and existing action | Status |
| --- | --- |
| Front Desk Hospital Invoices non-Overview PDF/Print/XLSX/CSV | Implemented; document and financial parity verification PENDING |
| Front Desk Appointments Print/XLSX/CSV | Implemented with full read path; document, large-data and scope verification PENDING |
| Inventory Supplier Ledger Print | Implemented; document and ledger reconciliation PENDING |
| Shared DataTable ExportMenu PDF/Print/XLSX | Implemented for supplied real arrays; caller dataset completeness and document verification PENDING |
| Generic Super Admin module and shared placeholder exports | Unsupported controls removed/disabled because they lacked real data |
| OPD/OBS/ER Overview 80mm Print/PDF | Existing specialized path preserved; 7 isolated regression tests passed; live document check PENDING |
| Individual 80mm receipts and invoice slips | Existing path preserved; live document check PENDING |
| Super Admin/Admin dashboard, staff, admin users, patients, services, departments, panels, wards/rooms/beds and inventory overview Print | PENDING |
| Super Admin/Admin financial, cash, payroll and management report PDF/Print/XLSX/CSV | PENDING action-by-action document and reconciliation checks |
| Front Desk payment requests, admission records, ledger, dashboards and other reports | PENDING |
| Admission discharge and report exports | PENDING |
| Inventory stock, purchases, expenses, balance sheet, settlement and other report exports | PENDING |

### Direct Print call sites still requiring classification or correction

- Super Admin/Admin: `dashboard/SuperAdminDashboard.tsx`; `superAdmin/servicesRates/SuperAdminServicesRatesView.tsx`, `ServiceExportModal.tsx`; `superAdmin/wardsRoomsBeds/WardsRoomsBedsExportModal.tsx`, `SuperAdminWardsRoomsBedsView.tsx` (3 actions); `superAdmin/hospitalOverview/PrintHospitalProfileModal.tsx`; `superAdmin/patientRegistry/PatientExportModal.tsx`, `PatientDossierModal.tsx`; `superAdmin/departments/SuperAdminDepartmentsView.tsx`, `ExportDepartmentDossierModal.tsx`; `superAdmin/corporatePanels/PanelDiscountsView.tsx`; `superAdmin/inventory/SuperAdminInventoryOverview.tsx`; `superAdmin/staffUsers/SuperAdminStaffUsersView.tsx`, `StaffUserDossierModal.tsx`; `superAdmin/adminUsers/SuperAdminAdminUsersView.tsx`.
- Front Desk/shared: `dashboard/FrontDeskDashboard.tsx` (2 actions); `frontDesk/paymentRequests/AdmissionPaymentRequestsView.tsx`; `frontDesk/newAdmission/NewAdmissionView.tsx` (document-window fallback); `frontDesk/admissionRecords/AdmissionPatientRecordsView.tsx`, `AdmissionLedgerModal.tsx` (document-window script); `frontDesk/billing/InvoiceDetailModal.tsx` (document-window script); `shared/DischargedPatientsView.tsx` (2 actions).
- Admission/thermal: `admission/DischargeSlipPrintModal.tsx`; `components/common/ThermalPaymentReceipt.tsx` (2 actions).

## Data, styling and financial verification

- Shared exports use configured HospitalProfile after it loads. Missing name/contact fields are omitted in the updated shared service. URL logos in jsPDF, optional footer/header configuration, and every independent domain export service still need verification or implementation.
- Standard A4 PDF uses jsPDF Helvetica; browser Print uses system fonts. Urdu glyph embedding and identical PDF/Print font coverage are **PENDING**. No claim of Unicode PDF correctness is made.
- XLSX is a real workbook for updated paths, with numeric money fields where mapped. CSV uses UTF-8 BOM, quoted worksheet serialization and formula protection. Binary XLSX and downloaded CSV inspection against actual local records is **PENDING**.
- No financial reconciliation against canonical backend totals, full-filtered export parity check, role-scope test, no-write trace, or long A4 output inspection has been completed for the new paths. These remain blockers.

## Tests actually run

- HMS frontend `npm run lint`: PASS.
- HMS frontend `npm run build`: PASS.
- HMS backend `npm run typecheck` and `npm run build` after appointments API change: PASS.
- Frontend `npm test`: PASS, including 78 Node tests and existing Chrome browser regression. This browser suite checks app behavior, not the new export documents.
- 80mm `overview-summary.test.ts`: 7 PASS (earlier Step 3 pass).
- Prior full backend suite: 604 passed, 32 failed, 29 skipped before this batch; it was not rerun or resolved here.

**Production readiness: NO-GO.** No Step 3 action has completed the required live document-level, financial and permission verification. Remaining portal paths must be corrected and verified before completion.

## OPD / OBS / ER 80mm Sales Summary correction (06-Dec-2026)

**Scope:** Existing Super Admin/Admin OPD, Observation and Emergency Overview summary only. Existing HMS-wide Step 3 export paths remain separate. No posting or historical business records were changed.

### Root causes and corrections

- `frontend/src/services/overviewSalesSummaryService.ts` previously printed backend reconciliation warnings, a long accounting-method paragraph, unallocated advance detail and zero-value rows directly on the thermal slip. The normalized Print/PDF row model is now a compact hospital/title/date header, counts, dynamically billed departments, key financial amounts, and nonzero payment/panel details. Backend `reconciliation.warnings` remain in the read-side response. A nonzero line-net reconciliation difference blocks Print/PDF with an actionable toast in `HospitalInvoicesView.tsx`.
- The Overview date filter previously used each transaction row's posting timestamp, while billed sales were grouped by invoice creation date. For the six Overview instances, the visible cohort now filters by the hospital-local invoice creation date. The summary sends unique IDs from the full filtered invoice array to a new management-authorized, read-only POST `/reports/overview-sales-summary/cohort` route. This supports search, status, payer and outstanding-only selections without silently dropping them. Backend encounter/date rules and management authorization still apply; payer/status/search/outstanding selections are carried by the exact displayed invoice-ID cohort. Associated receipt/refund/remittance activity is limited to the selected invoices and selected posting period, with outstanding as of its end. Unlinked appointment advances are excluded from this invoice-cohort mode. The old GET endpoint is preserved for other callers/tests.
- Before the summary request, the invoice list refetches. If its data changed, the export blocks and asks the user to review the refreshed Overview. The selected IDs are de-duplicated, and an oversized selection blocks rather than truncates. Today and inclusive custom ranges continue to use the configured hospital timezone.
- Backend `HospitalProfile` supplies optional hospital name/logo, configured currency and a recognized configured footer text (`footerText`, `text` or `message`) when present. The presentation omits a missing name or unsupported logo instead of inventing values. Browser Print uses the existing Payment Receipt font stack, 74mm content width, compact spacing and dashed section rules. PDF and Print use the same rows and amounts. The browser print page height is measured after font layout, preventing an extra blank page.

### Changed files for this focused correction

- Backend: `src/modules/reports/overviewSalesSummary.service.ts`, `frontdeskReports.schemas.ts`, `reports.routes.ts`, `dashboard.controller.ts`, `tests/overviewSalesSummary.test.ts`, `tests/overviewSalesSummary.database.test.ts`, generated `api/index.js`.
- Frontend: `src/features/frontDesk/billing/HospitalInvoicesView.tsx`, `src/services/overviewSalesSummaryService.ts`, `src/__tests__/overview-summary.fixture.ts`, `overview-summary.test.ts`, `overview-summary.browser-fixture.ts`, `run-overview-summary-browser.mjs`.
- Evidence: `frontend/tmp/pdfs/thermal-summary-compact-pdf.pdf`, `thermal-summary-compact-print.pdf`, `thermal-summary-compact-print.png` (isolated synthetic test fixture only; no patient data).

### Verification actually completed

- Backend overview route/range/authorization tests: 15 passed. POST cohort validation and management-role gate included.
- Local PostgreSQL **read-only** test: OPD/OBS/ER canonical department and method sums reconciled; selected-ID cohort invoice counts matched existing selected non-VOID hospital invoices (local eligible counts: OPD 2, OBS 3, ER 0 at verification time); invoice/receipt/shift/remittance record counts unchanged. The rollback-fixture test was intentionally skipped.
- Thermal frontend tests: 9 passed, including zero departments, long 80-department pagination, matching Print/PDF amounts, concise zero suppression, escaping and date-key behavior.
- Chrome isolated print test: passed (app sidebar/navigation excluded; rows/amounts matched; 74mm content width about 279.7px; one-page print PDF assertion). Generated browser PDF and jsPDF fixture PDF each had one page at 80mm width after the page-height fix. Visual screenshot reviewed.
- Existing backend thermal receipt tests: 6 passed. Backend/frontend typechecks and builds passed.

### Limits and readiness

The local database test was a read-only selection and did not exercise an authenticated browser session with all combinations of search, status, payer and outstanding-only filters. The PDF uses jsPDF Courier while browser Print uses the Payment Receipt font stack; exact glyph-by-glyph font parity, especially Urdu PDF embedding, is not certified. The jsPDF binary was checked for 80mm page bounds, content commands and one-page output, but Chrome PDF-viewer screenshot was blank, so a direct visual review of that PDF remains pending. The local profile had no configured footer; an isolated fixture verified optional footer parity in Print/PDF. The optional configured logo was absent from the visual fixture. Historical as-of reconstruction limits remain in backend warnings and are intentionally absent from the thermal slip. **Do not treat this as unconditional production financial sign-off.**

**Current handoff status:** Work was stopped at the user's request. The final backend and frontend builds both exited successfully (code 0); the frontend build reported existing bundle-size/dynamic-import warnings. The generated TypeScript build cache was restored, leaving the source changes, this report and three synthetic document-evidence files in the working tree. No deployment was performed. Authenticated browser filter-combination checks, direct jsPDF visual inspection and Urdu/font parity remain pending; Step 3 system-wide export completion also remains pending.

## Super Admin management PDF/Print targeted pass

- **Changed pages:** Hospital Services & Rates and Hospital Departments. Their direct toolbar and export-modal PDF/Print actions now pass the complete filtered in-memory list (before table pagination) into one A4 landscape report model per page. The old direct `window.print()` calls on those actions are removed. Columns and filter labels are shared by each page's PDF and isolated Print output.
- **Changed source:** `frontend/src/services/superAdminManagementDocumentService.ts` (new), `frontend/src/services/tableExportService.ts` (management-only A4 header option), `frontend/src/features/superAdmin/servicesRates/SuperAdminServicesRatesView.tsx`, `ServiceExportModal.tsx`, `frontend/src/features/superAdmin/departments/SuperAdminDepartmentsView.tsx`, `ExportDepartmentDossierModal.tsx`. Only configured HospitalProfile identity is used in the new output; missing optional values are omitted. The PDF header includes the configured address. Existing thermal receipts and backend/business logic were untouched.
- **Verification:** Frontend `npm run lint` and `npm run build` both passed after the final header adjustment (the build retained its existing bundle/dynamic-import warnings). Source inspection confirms these two pages' Print actions use isolated report windows, repeated print table headers, and filtered arrays rather than visible page slices. An isolated Chrome browser fixture attempt produced PDFs, but its report-only DOM assertion failed, so those files are **not accepted as verified previews**. Browser PDF/Print preview against an authenticated Super Admin session, visual pagination and live record parity remain **PENDING**. Other Super Admin management `window.print()` callers (staff, wards/rooms/beds, panels, admin users, inventory, patient/profile dossiers) are **PENDING** in this targeted pass. This pass is **not production-ready** and does not close the wider Step 3 export inventory.

### Thermal print size follow-up

At the user's request, the sales summary browser Print page now matches the existing HMS Payment Receipt paper geometry: 80mm paper, zero page margin, and a centered 76mm body with 1mm side padding (74mm usable content). The measured print page height remains dynamic. The PDF remains 80mm wide. The nine focused summary tests passed again; the Chrome iframe print check passed with application UI excluded, matching values, approximately 279.7px usable width, and a one-page browser PDF. Fresh synthetic PDF/PNG evidence was copied to the three `thermal-summary-compact-*` files above. This follow-up changes only the summary print layout; the Payment Receipt component is unchanged.
