# HMS optimization remediation ? local review snapshot

Date: 2026-11-29. Original evidence: [optimization-audit.md](optimization-audit.md). Original audit is preserved.

## Verdict

**PARTIAL remediation / Production NO-GO.** Local implementation and automated verification were performed. Work is being closed at the user's explicit request to finish now. This document does not claim all 13 findings are fully resolved or all clinical/financial workflows are regression-free.

No commit, push, PR, deployment, dependency installation, migration, database changes or real financial transaction was performed. Application edits were restricted to HMS frontend. Independent Pharmacy working-tree edits appeared during the session; they were not made or reverted by this work.

## Architecture changes

- `frontend/src/sessionScope.ts`, `queryClient.ts`: user/portal/generation-scoped protected keys; abort controller per session; reset callbacks cancel queries, clear QueryClient and legacy service snapshots.
- `services/apiClient.ts`: session signal combined with caller signal, response-generation checks, 30-second timeout, refresh queue reset and successful-write invalidation.
- `mutationInvalidation.ts`: explicit route-to-domain dependencies, scoped cancellation followed by invalidation. No global cache invalidation on each mutation. Duplicate invalidation statements were removed from core operational services.
- Operational services use freshness-aware `fetchQuery`; shared exported options provide raw functions for observers. Cash uses actual session identity and zero stale time, without unmanaged expiry timers. Ward hierarchy uses five seconds, not three minutes.
- Invoice, admission detail/ledger, bed board, pharmacy requests/settlements and notifications use reactive queries and visibility-aware Query polling. Patient registry, main dashboards and generic reports now consume queries. Report call sites explicitly pass additional filters through `queryScope`.
- Public hospital profile has a separate key/hook. Authenticated profile and floor hooks no longer seed placeholder defaults as fresh data. Floor read errors reject.
- Actual search callers use AbortController and suppress superseded results. Protected portal layout remounts on identity/portal change. Persisted pharmacy release drafts are scoped by user; unidentified legacy pending attempts are blocked pending reconciliation rather than reused or deleted.

## Finding-by-finding re-audit

Paths below are relative to `frontend/src`. PASS means the stated local fix was verified at the indicated level, not production acceptance.

| ID | Root cause | Changed files / implementation | Verification and result | Remaining limitation |
|---|---|---|---|---|
| F01 | `getQueryData` short-circuited invalidated/expired reads and skipped deduplication. | `services/{invoiceService,admissionService,admissionBillingService,dashboardService,patientRegistryService,inventoryApiService,managementReportsService,frontdeskBillingReportService,pharmacySettlementService,settlementService}.ts`: `fetchQuery`, shared options, declared freshness. | **PASS for audited shortcuts**: actual-service invoice invalidation, stock expiry/concurrency, admission/ledger re-fetch tests pass. Static scan leaves synchronous legacy getters, not unsafe asynchronous read shortcuts. | Ledger test proves a second request but does not assert every normalized financial field. No real backend consistency benchmark. |
| F02 | Pending raw requests and module snapshots survived clear; keys lacked identity. | `sessionScope.ts`, `queryClient.ts`, `services/apiClient.ts`, `context/AuthContext.tsx`, `App.tsx`, legacy-cache services, pharmacy settlement view. Abort/generation checks, resets, scoped keys, portal remount and cross-tab storage listener. | **PARTIAL**: actual pending stock request rejects after logout and cannot restore cache; user A/B cash test passes. | Login/refresh failure/portal switch/cross-tab paths not browser-tested. Persisted legacy pharmacy attempts require reconciliation. |
| F03 | Cash key used `current`; timer removed data independently of consumers; mutations omitted balances. | `services/frontdeskApiService.ts`, `mutationInvalidation.ts`, `services/settlementService.ts`, Front Desk/inventory settlement views and AdminOnwardSettlementModal. Identity key, fresh reads and fresh balance comparison before confirmation. | **PARTIAL**: actual cash service reads return different user snapshots; pharmacy release invalidates balance. | Confirmation UI and every custody/payment/refund path need isolated end-to-end tests. |
| F04 | Patient writes re-read still-fresh lists; empty arrays bypassed cache. | `patientRegistryService.ts`, `mutationInvalidation.ts`, `PatientRegistryView.tsx`: cached empty lists, patient-route invalidation and reactive registry. | **PARTIAL**: actual patient-list read and API write invalidation test passes. | Full createPatient/updatePatient/status service flows are not covered. Existing 200-row panel fetch remains; newly created records outside that window can still be absent from getPatientById. This is unresolved. |
| F05 | Missing cross-domain dependencies and duplicated refresh calls. | `mutationInvalidation.ts`, `apiClient.ts`; operational services have redundant invalidations removed. Routes include encounters, admissions, invoices, cash, inventory, pharmacy, panel remittances, payroll/commission/provider settlements and attendance. | **PARTIAL**: actual pharmacy release invalidates settlement/report/balance; routes inspected against service writes. | Complete endpoint-to-active-consumer matrix and all financial mutation assertions are unfinished. Some reference mutations retain their own invalidation and may duplicate domain refresh. |
| F06 | Public and private profiles shared a key; defaults were fresh initialData. | `hospitalProfileService.ts`, both login screens: public options/key/hook, no authenticated default initialData. | **PASS**: public read followed by authenticated read makes both endpoint requests and returns private data. | Print/PDF logo/layout behavior not browser-tested. |
| F07 | Live occupancy inherited long reference freshness. | `wardsRoomsBedsService.ts`, BedBoardView, CheckInAdmissionModal, AdmissionDashboard: five-second operational reads/polling and immediate check-in query refresh. Backend code unchanged. | **PARTIAL**: forced refresh requests server again; static policy review. | Test currently verifies request count, not changed occupancy fields or an actual two-workstation allocation conflict. |
| F08 | No in-flight sharing and callers omitted cancellation or stale-response guards. | Operational query options, `apiClient.ts`, PanelPatientSearchSection, GlobalSearchModal, NewAdmissionView, PanelVerificationPanel, `pharmacyApiService.ts`. | **PARTIAL**: three cold stock reads produce one adapter request; pre-aborted unified search rejects without adapter calls. | Full out-of-order search UI tests absent. Some aggregate dashboard/report child requests still do not receive observer AbortSignal; session abort and Axios timeout apply, but superseded transport can continue. |
| F09 | Hooks invoked same-key fetchQuery inside their own queryFn. | Reference services: department, service rates, wards, staff, admin users, panels, shifts and outsourced providers share raw options with wrappers/hooks. | **PASS**: actual department QueryObserver completes successfully with one request; static review of the other shared factories. | Every exported hook has not been mounted in a React browser harness. |
| F10 | Nonreactive local snapshots and mount loaders defeated warm caching/invalidation. | Dashboard views, active/planned admissions, detail, bed board, invoice list, patient registry, pharmacy views, GenericReportView and filter props. | **PARTIAL**: compilation/build plus source review; actual services demonstrate warm cache hits. | Remaining legacy consumers, every filter/Apply/Reset transition, pagination and print/export paths need browser checks. No measured warm-navigation timing. |
| F11 | Synthetic tests substituted intended logic and leaked QueryClient timers; npm test omitted suites. | Existing suites clear clients in finally, failure uses process.exitCode; package.json runs master plus actual-service and utility suites; new `__tests__/hms-services-regression.test.ts`. | **PARTIAL**: master 30 + 12 actual-service + 6 utility cases pass, process exits 0 without forced termination. | Several required adversarial cases remain missing; legacy synthetic benchmark/claims are not accepted as application evidence. |
| F12 | Failed floors returned fallback arrays as successful fresh responses. | `floorService.ts`: reject errors and remove initialData. | **PASS**: failed request rejects, no success cache state; next successful read executes and resolves. | Browser error presentation not separately tested. |
| F13 | Shared polling locks dropped changed scopes; requests lacked timeout. | Query polling in Header, invoices, pharmacy requests/settlements, admission detail/ledger; session-aware Axios timeout. Keys include filters and scope; consumed signal cancels superseded observers. | **PARTIAL**: static review, build and service tests. | Actual hidden-tab polling, in-flight filter changes, timeout recovery and observer race tests have not been completed. |

## Test evidence

All commands ran from `HMS Software/frontend` using installed dependencies. npm test adapters replace HTTP with synthetic responses; no test contacts clinical or financial backend endpoints.

| Command | Actual result |
|---|---|
| `npx --no-install tsc --noEmit --skipLibCheck` | Exit **0**, normal completion |
| `npm run lint` | Exit **0**, normal completion; this script is TypeScript checking, not ESLint. |
| `npm test` | Exit **0**, normal termination. 30 legacy synthetic cases plus 12 actual-service tests plus 6 existing patient utility tests. Final test runner reports 18/18, zero canceled/skipped/failed. |
| `npm run build` | Exit **0**, Vite 6.4.3, 2910 modules; 50.52 seconds in this run. Existing large-chunk warning remains. |
| `git diff --check -- .` | Initial check found whitespace-only issues in extracted service wrappers; those lines were trimmed. Final check: exit **0**. |

Expected floor-network-error output is part of a passing negative test. Earlier checks during editing found a legacy assertion expecting unscoped query-key index 0 and invalid const assertions; these were corrected. No failed run is represented as a passing run.

## Performance evidence and limits

Measured with actual service functions and a synthetic Axios adapter: three simultaneous cold stock reads produce **one** adapter request; two consecutive fresh invoice reads produce **one** request; invalidation produces a second server read; empty patient-list repeat reads reuse the initial two endpoint requests. These counts are regression evidence, not production network measurements.

The production build main bundle is 5,524.81 kB / gzip 1,466.60 kB. Build elapsed time is machine/workload dependent and is not a before/after benchmark. No authenticated browser, real API timing, 60-second idle/hidden-tab trace, React render profile or heap-retention comparison was performed. No speedup percentage is claimed.

## Remaining review priorities

1. Complete F04 registration/update coverage and bounded-list result handling.
2. Finish the mutation-to-consumer matrix; exercise real invoice payments/refunds, admission ledgers, inventory movements, panel remittances and payroll/provider/cash settlements with isolated fixtures.
3. Complete pending login/refresh/portal/cross-tab and out-of-order polling/search tests; propagate cancellation through remaining aggregate child reads.
4. Verify report filters/Apply/Reset, warm navigation, prints/PDF/Excel and authenticated clinical/pharmacy workflows in an isolated browser/backend environment.
5. Review all local changes before accepting deployment readiness. **NO-GO** remains until outstanding verification and correctness gaps are closed.

## Changed-file inventory

The following paths are the exact HMS local changes at handoff. Group explanations above describe behavior; no original audit content was erased.

- `frontend/package.json`
- `frontend/src/App.tsx`
- `frontend/src/__tests__/hms-master-regression-suite.test.ts`
- `frontend/src/__tests__/hms-query-caching.test.ts`
- `frontend/src/__tests__/hms-services-regression.test.ts`
- `frontend/src/__tests__/hms-step3-caching.test.ts`
- `frontend/src/__tests__/hms-step4-caching.test.ts`
- `frontend/src/__tests__/hms-step5-final-audit.test.ts`
- `frontend/src/components/common/PanelPatientSearchSection.tsx`
- `frontend/src/components/layout/GlobalSearchModal.tsx`
- `frontend/src/components/layout/Header.tsx`
- `frontend/src/components/reports/GenericReportView.tsx`
- `frontend/src/context/AuthContext.tsx`
- `frontend/src/features/admission/ActiveAdmissionsView.tsx`
- `frontend/src/features/admission/AdmissionDetailModal.tsx`
- `frontend/src/features/admission/AdmissionExtraReports.tsx`
- `frontend/src/features/admission/AdmissionSimpleReports.tsx`
- `frontend/src/features/admission/BedBoardView.tsx`
- `frontend/src/features/admission/CheckInAdmissionModal.tsx`
- `frontend/src/features/admission/PharmacyRequestsView.tsx`
- `frontend/src/features/admission/PlannedAdmissionsView.tsx`
- `frontend/src/features/auth/CentralHospitalLoginScreen.tsx`
- `frontend/src/features/auth/LoginScreen.tsx`
- `frontend/src/features/dashboard/AdminDashboard.tsx`
- `frontend/src/features/dashboard/AdmissionDashboard.tsx`
- `frontend/src/features/dashboard/FrontDeskDashboard.tsx`
- `frontend/src/features/dashboard/InventoryDashboard.tsx`
- `frontend/src/features/dashboard/SuperAdminDashboard.tsx`
- `frontend/src/features/frontDesk/billing/HospitalInvoicesView.tsx`
- `frontend/src/features/frontDesk/newAdmission/NewAdmissionView.tsx`
- `frontend/src/features/frontDesk/panelBilling/PanelVerificationPanel.tsx`
- `frontend/src/features/frontDesk/reports/FrontDeskExtraReports.tsx`
- `frontend/src/features/frontDesk/settlement/MyAccountSettlementView.tsx`
- `frontend/src/features/inventory/cashExpenses/MyAccountSettlementView.tsx`
- `frontend/src/features/inventory/reports/InventoryReportsView.tsx`
- `frontend/src/features/superAdmin/expenses/ExpenseManagementView.tsx`
- `frontend/src/features/superAdmin/financeControl/AdminOnwardSettlementModal.tsx`
- `frontend/src/features/superAdmin/financeControl/FinanceControlAccountSettlementsView.tsx`
- `frontend/src/features/superAdmin/financeControl/MainCashFundView.tsx`
- `frontend/src/features/superAdmin/patientRegistry/PatientRegistryView.tsx`
- `frontend/src/features/superAdmin/pharmacySettlements/PharmacySettlementsView.tsx`
- `frontend/src/features/superAdmin/reports/ManagementReports.tsx`
- `frontend/src/mutationInvalidation.ts`
- `frontend/src/queryClient.ts`
- `frontend/src/services/adminUserService.ts`
- `frontend/src/services/admissionBillingService.ts`
- `frontend/src/services/admissionService.ts`
- `frontend/src/services/apiClient.ts`
- `frontend/src/services/commissionService.ts`
- `frontend/src/services/dashboardService.ts`
- `frontend/src/services/departmentService.ts`
- `frontend/src/services/expenseService.ts`
- `frontend/src/services/floorService.ts`
- `frontend/src/services/frontdeskApiService.ts`
- `frontend/src/services/frontdeskBillingReportService.ts`
- `frontend/src/services/frontdeskReportsService.ts`
- `frontend/src/services/hospitalProfileService.ts`
- `frontend/src/services/inventoryApiService.ts`
- `frontend/src/services/invoiceService.ts`
- `frontend/src/services/managementReportsService.ts`
- `frontend/src/services/notificationService.ts`
- `frontend/src/services/outsourcedProviderService.ts`
- `frontend/src/services/panelService.ts`
- `frontend/src/services/patientRegistryService.ts`
- `frontend/src/services/paymentRequestService.ts`
- `frontend/src/services/pharmacyApiService.ts`
- `frontend/src/services/pharmacySettlementService.ts`
- `frontend/src/services/serviceRatesService.ts`
- `frontend/src/services/settlementService.ts`
- `frontend/src/services/shiftService.ts`
- `frontend/src/services/staffUserService.ts`
- `frontend/src/services/wardsRoomsBedsService.ts`
- `frontend/src/sessionScope.ts`
