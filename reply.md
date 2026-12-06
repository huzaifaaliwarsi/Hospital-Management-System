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
