# Independent HMS Frontend Optimization Audit

Audit date: 29 November 2026  
Audited HEAD: `3b4daad55335d7643707c6a9886f6e3f26aff762`  
Pre-optimization baseline: `c169774e1c651d711f64f60529652d9778594543` (`72fb1dc^`)  
Mode: source/Git review, existing frontend tests, build/typechecks, network-disabled runtime diagnostics. No application remediation.

Paths below are relative to `HMS Software`, unless explicitly marked Pharmacy. Line numbers refer to audited HEAD.

## A. Executive verdict

**FAIL. Production recommendation: NO-GO for the five-phase optimization implementation.**

The library is installed and reference-data services genuinely reuse and deduplicate requests. Both TypeScript checks and the production build pass. However, operational services use `getQueryData -> return cached -> Axios -> setQueryData` instead of freshness-aware queries. This returns invalidated and expired data, defeats billing/admission/pharmacy refreshes, does not deduplicate cold requests, and allows outstanding responses to repopulate cache after logout.

Independent diagnostics against actual service functions, with network access replaced by an in-memory Axios adapter, confirmed:

- Invoice detail, admission detail, admission ledger, stock and pharmacy settlements all returned **invalidated, one-hour-old seeded data**, with **zero adapter calls**.
- Three concurrent stock reads produced **3 adapter calls**. Three concurrent department reads produced **1**.
- An outstanding stock response repopulated the singleton after `queryClient.clear()`.
- A legacy floor snapshot survived `clear()`.
- Loading the public hospital profile followed by the authenticated profile function issued **no authenticated profile request**.
- An observer configured exactly like the exported departments hook remained `pending/fetching` with zero adapter calls.

All 30 existing master assertions executed and printed success. **The master process did not exit normally**; it was interrupted after remaining alive. The tests mostly validate a separate synthetic QueryClient, not application services, React lifecycle, financial mutations or actual user isolation. Their success cannot establish clinical/financial safety or browser navigation speed.

### Scope and evidence controls

Read the complete `optimization.md`, frontend README, relevant service-classification, pharmacy-settlement, daily-IPD-billing and financial-reporting/commission documentation. Historical reports were context, not accepted as current test evidence. No applicable `AGENTS.md` was found in the project/ancestor searches.

Reviewed commits `72fb1dc`, `5ac4422`, `ebde45e`, `a9f9ebd`, `3b4daad`, their changed source, and baseline-to-HEAD differences. The intervening `25ac953` lockfile commit is distinct from the five phases; its lockfile changes are not attributed to application optimization. Backend application source was not changed by the five phases.

Scanned frontend services and component call sites for API calls, query APIs, mutation invalidation, effects, polling, cancellation and legacy caches. Inspected the affected read/write paths and representative backend transaction guards. This is not a claim that every UI interaction or every backend invariant was exercised.

No dependency installation, database mutation, financial transaction, migration, deployment or source/test-file edit occurred. The build output was redirected to an OS temporary directory. This report is the only intentional repository artifact.

## B. Phase-by-phase verification

| Phase | Verdict | Verified implementation and gaps |
|---|---|---|
| 1: Foundation | PARTIAL / INCORRECT lifecycle | React Query **5.108.4** is installed, matching package-lock; manifest is `^5.108.4`, not Pharmacy's 5.107.1. Singleton/provider exist (`frontend/src/queryClient.ts:8`, `main.tsx:10`). Logout/session-expiry clear Query cache (`context/AuthContext.tsx:331`, `:359`), but not legacy snapshots/unmanaged requests. Profile/floors use real `fetchQuery`; profile cache poisoning and floor error caching remain. No reproducible browser baseline was supplied. |
| 2: Reference data | PARTIAL, useful request reduction | Departments, services, wards, staff, admins, panels, shifts and providers use `fetchQuery`; synchronous bridges and mutation patches/invalidations exist. Reference-page state is preseeded, e.g. `SuperAdminDepartmentsView.tsx:66`. Exported query hooks call same-key `fetchQuery` recursively and are unused by these views. Most query functions omit signals. Bed occupancy shares a three-minute reference TTL. |
| 3: Operations | INCORRECT / INCOMPLETE | Dashboard, admissions, patient registry and unfiltered inventory reads gained manual cache shortcuts, not effective stale-time/deduplication behavior (`dashboardService.ts:178`, `admissionService.ts:498`, `patientRegistryService.ts:187`, `inventoryApiService.ts:94`). Patient search functions accept signals but actual callers do not pass them. All role dashboards were not migrated to scoped reactive queries. |
| 4: Finance/polling | INCORRECT, release blocker | Invoice, admission billing, management reports and pharmacy settlements have the same invalidation-blind cache shortcuts. Cash uses a literal `current` identity and a removal timer. Visibility/overlap guards were added, but raw timers remain and some now repeatedly read stale memory instead of refreshing. The claimed pharmacy-release invalidation is absent. |
| 5: Hardening | INCOMPLETE / claims unsupported | Expense/commission/settlement mutations gained selected invalidations, but session isolation, complete dependency coverage and real performance benchmarks were not established. Existing suites execute assertions but several hang after success. Compilation passes; that does not demonstrate end-to-end correctness. |

### Actual cache configuration and coverage

`frontend/src/queryClient.ts:8`: query `staleTime=30s`, `gcTime=30m`, focus refetch false, reconnect true, retry 1; mutation retry 0. No persistence plugin was found. Default query/mutation options do not govern ordinary Axios promises just because their results are put into Query cache.

| Read family | Actual mechanism / freshness |
|---|---|
| Hospital profile / floors | `fetchQuery`, 10m / 15m; only these low-level reference fetchers forward Query's signal (`hospitalProfileService.ts:69`, `floorService.ts:28`). |
| Departments / services | `fetchQuery`, 15m / 10m (`departmentService.ts:164`, `serviceRatesService.ts:141`). Service filter objects are included in keys. Equivalent implicit/explicit default filters can still produce distinct keys. |
| Wards / staff / admins | `fetchQuery`, 3m / 10m / 10m (`wardsRoomsBedsService.ts:231`, `staffUserService.ts:254`, `adminUserService.ts:67`). |
| Panels / shifts / providers | `fetchQuery`, 15m (`panelService.ts:100`, `shiftService.ts:162`, `outsourcedProviderService.ts:129`). |
| Executive dashboard / admissions / patients / stock / suppliers | Manual cache shortcuts; comments claiming 30/60-second freshness are not enforced. |
| Invoices / admission statements, records and ledgers / management and front-desk billing reports / pharmacy settlements / eligible receivers | Manual cache shortcuts; no query function registered by these reads, no active subscription, no freshness check. |
| Current cash balance | Manual cache under `['cash','balance','current','today']`; `setTimeout(removeQueries,15000)`. Historical balance calls are direct. |
| Other operational services | Direct Axios remains: appointments, alternate invoice/admission APIs, notifications, payment requests, pharmacy requests, payroll/commission/expenses, financial control, panel billing, provider settlements, attendance/devices, admission/front-desk/inventory reports and several setup lookups. Direct fetching is not inherently wrong; freshness-critical requests must not simply be removed. |

File-wide inspection found 10 service files using `fetchQuery` and 11 with manual cache shortcuts. Individual files can also contain uncached methods. For example `frontdeskApiService.getInvoices()` remains direct (`:353`) while `invoiceService.fetchInvoices()` caches; `admissionApiService.ts:30` remains a second direct admission path.

Only `useHospitalProfile` was found consumed outside service definitions among the newly exported query hooks. There is no production `useMutation` migration. Most views still read promises into local state; cache invalidation does not itself update that local state.

### Pharmacy comparison

Rechecked Pharmacy `frontend/src/queryClient.ts:7`, `main.tsx:16`, `pages/PosPage.tsx:158`, `:432`, and `context/AuthContext.tsx:51`, plus installed dependency metadata. Pharmacy uses React Query **5.107.1**, root provider, 60s default freshness/30m retention, actual page `useQuery` observers, and server-returned stock patches followed by dependent invalidation. Its logout cancels queries and clears Query/UI stores. Pharmacy also has direct-call and invalidation limitations; it is not treated as an infallible specification.

HMS copied the singleton/key structure but mostly did not copy Pharmacy's reactive query consumption for operational data.

## C. Findings

### F01 — Critical: operational/financial cache reads ignore invalidation and freshness

**Files:** `frontend/src/services/invoiceService.ts:290,301`; `admissionService.ts:498,513`; `admissionBillingService.ts:192,458,473`; `dashboardService.ts:178`; `patientRegistryService.ts:187`; `inventoryApiService.ts:38,94`; `managementReportsService.ts:25`; `frontdeskBillingReportService.ts:93`; `pharmacySettlementService.ts:82`; `settlementService.ts:69`.

**Problem:** `getQueryData()` returns stored data regardless of age or `isInvalidated`. `invalidateQueries()` marks these entries stale but does not remove them. These manual reads neither register a query function nor subscribe a QueryObserver. The next read returns the same invalidated data.

**Impact:** Invoice payments/refunds can succeed while displayed balances/history remain unchanged; admissions/status/clearances and stock can remain stale; report refresh can return old totals. Entries can survive until default inactive GC (30 minutes) or explicit removal, not the claimed 10–60 seconds. Local component snapshots can persist beyond cache GC.

The invoice poll (`HospitalInvoicesView.tsx:165`), admission poll (`AdmissionDetailModal.tsx:163`) and pharmacy-settlement poll (`PharmacySettlementsView.tsx:62`) invalidate then call these services, so their refresh logic is ineffective once populated. Fewer network requests here represent lost synchronization, not a safe optimization.

**Origin:** Introduced in phases 3–5; baseline service functions issued fresh GETs.  
**Minimal fix:** Use freshness-aware `fetchQuery`/shared query options with real query functions and appropriate TTLs; use observed queries for displayed state or explicit post-mutation reloads that genuinely fetch. Preserve necessary live refreshes.

### F02 — High: logout does not isolate unmanaged requests or legacy snapshots

**Files:** `frontend/src/context/AuthContext.tsx:331,359,371`; `services/inventoryApiService.ts:99,103`; `dashboardService.ts:143,280,288`; `patientRegistryService.ts:185,218`; `departmentService.ts:161,201`; `floorService.ts:23,54`; corresponding staff/admin/panel/ward fallback arrays.

**Problem:** `queryClient.clear()` cannot cancel raw Axios operations outside Query's fetch lifecycle. Their continuations call `setQueryData` after clear. Most operational keys omit actual user/session scope. Legacy arrays and `cachedDashboard` are not reset; synchronous getters fall back to them after clearing. Reference query functions that do not consume AbortSignal can also finish and mutate fallback arrays after cancellation.

**Evidence:** Network-disabled actual-service probe: start stock read, wait for adapter entry, clear QueryClient, resolve prior request; old data reappeared under the shared stock key. Fetching floors then clearing left one old floor in its synchronous getter.

**Impact:** Previous-session data can be served in a subsequent session; retained patient/staff/dashboard snapshots contradict the claimed complete memory purge. No live unauthorized-user exposure was performed or claimed.

**Origin:** Legacy snapshot retention existed before optimization. Late-response repopulation of the new singleton is introduced by phases 3–5; preseeded warm pages increase reliance on retained snapshots.

**Minimal fix:** Cancel tracked requests, guard all state/cache writes by session generation, clear all protected legacy snapshots and scope protected keys by actual identity/authorization context. Do not treat invalidation as a security purge. Handle logout, expiry and account changes consistently.

### F03 — High: cash balance is not user-keyed and is not invalidated by cash-changing transactions

**Files:** `frontend/src/services/frontdeskApiService.ts:401`; `invoiceService.ts:338,351`; `admissionBillingService.ts:248`; `settlementService.ts:92`; `queryClient.ts:97,169`; `features/frontDesk/settlement/MyAccountSettlementView.tsx:82`.

**Problem:** The caller passes literal `'current'` to the key factory, not the logged-in user ID. Cash-changing mutations do not invalidate this balance. The optional user-keyed invalidation helper is not wired to these calls and would not match `current`. A 15-second removal timer is not an observer refresh, is not session-bound and is not cleaned up on logout.

**Impact:** Opening/reloading settlement shortly after collection/refund/handover can use the previous balance; the UI stores it until another explicit load. An old-session timer can remove a new-session entry. Late responses have F02's exposure risk.

**Origin:** Phase 4 introduced the cache/timer; phase 5 failed to invalidate it on settlement.  
**Minimal fix:** Use actual user-scoped query options, fresh reads for settlement confirmation and invalidation on every relevant cash change; replace the unmanaged removal timer with Query freshness.

### F04 — High: patient registration/edit/status refresh returns the pre-mutation list

**Files:** `frontend/src/services/patientRegistryService.ts:187,484,519,562`.

**Problem:** These mutations still call `fetchPatients()` afterward, without invalidating/updating its newly added cache. A populated nonempty list immediately returns the old records. Create can return `success: true` with an undefined patient because the new ID is absent.

**Impact:** Newly registered patients do not appear, edited identity/status stays old, and follow-up workflow data can be missing. Empty-result lists instead refetch every time because the shortcut checks `length > 0`.

**Origin:** Phase 3 introduced the regression into previously fresh post-write reads.  
**Minimal fix:** Invalidate and genuinely refresh the patient registry/detail dependencies or patch authoritative server results; treat a cached empty list as valid data.

### F05 — High: mutation dependency coverage is incomplete independently of F01

**Evidence/dependencies missing:**

| Mutation path | Missing dependent refresh |
|---|---|
| `pharmacySettlementService.ts:93` release | No Query invalidation at all, despite documentation claiming settlements/dashboard/reports invalidation. Post-release `load()` rereads the cached list. |
| `admissionService.ts:591,639,659,678,700,721,762,851` | Planned updates, services, medication mode, pharmacy requests/authorizations, resume and day-close omit relevant admission/detail/ledger/report dependencies. |
| `admissionService.ts:629` transfer | Invalidates detail/wards, but not cached admission lists/dashboard/financial effects. |
| `admissionBillingService.ts:214,239,262,491` | Resync has no cache invalidation; per-admission invalidation does not match `['admission-billing','records']`; discounts/final bill omit report invalidation; cash missing. |
| `invoiceService.ts:317,328,410`; `frontdeskApiService.ts:369,385` | Line/discount/weight and alternate invoice creation/payment paths omit portions of detail/report/patient/admission/cash dependencies. |
| `paymentRequestService.ts:82`; `panelBillingService.ts:218` | Admission collections and panel remittances do not invalidate newly cached invoice/admission/report balances. |
| `inventoryApiService.ts:85,188,218,237` | Supplier payment, department return, adjustment and inventory expenses omit affected executive/financial report refreshes. |
| `financeControlService.ts`, `payrollService.ts`, `providerSettlementService.ts` | Existing cash-review/reversal, payroll and provider-payment mutations remain disconnected from newly cached financial reports/dashboard. |

**Impact:** Fixing F01 alone will still permit stale dependent values within configured freshness windows. Merely invalidating unused keys such as `['expenses']` or cash-settlement keys does not refresh direct/local-state consumers.

**Origin:** Mutations mostly pre-existed; caching their dependent reads without completing the mutation graph introduced these cache-coherency gaps in phases 3–5.  
**Minimal fix:** Implement the dependency matrix across all actual write entry points and audit key-prefix matching. Include financial summaries and clinical lists affected by each write; avoid indiscriminate global invalidation.

### F06 — High: public/default hospital profile suppresses authenticated settings fetch

**Files:** `frontend/src/services/hospitalProfileService.ts:90,99,111`; `features/auth/CentralHospitalLoginScreen.tsx:62`.

**Problem:** `useHospitalProfile()` seeds defaults/fallback as fresh `initialData` for ten minutes. Public login-profile loading also writes a partial public profile into the exact authenticated profile key. Post-login priming then sees a fresh entry and skips `/setup/hospital-profile`.

**Evidence:** Actual-service diagnostic called public fetch then authenticated fetch; only the public endpoint reached the synthetic adapter.

**Impact:** Private operational/billing settings and complete print identity/contact fields can remain default or previous-session values. This is a cache-shape/freshness bug, not proof that the public endpoint exposes private fields.

**Origin:** Phase 1.  
**Minimal fix:** Separate public and authenticated keys/data shapes; do not mark placeholder defaults as fresh authenticated data. Force correct post-login hydration.

### F07 — High: live bed availability is cached like reference data

**Files:** `frontend/src/services/wardsRoomsBedsService.ts:231,278`; `features/admission/BedBoardView.tsx:52`; `CheckInAdmissionModal.tsx:35`.

**Problem:** Occupancy is embedded in the hierarchy with a three-minute TTL. Bed board/check-in call it without `forceFresh`. Another workstation's assignment does not invalidate this browser's cache.

**Impact:** Bed choices/census can be outdated on revisit. Backend availability checks reduce double-allocation risk but cannot make the displayed board correct. The plan itself is inconsistent: its hierarchy table says three minutes while its safety rules require 0–5 seconds for live beds.

**Origin:** Phase 2 changed a fresh read to cached occupancy.  
**Minimal fix:** Give live occupancy a short/fresh operational policy and revalidate selection/confirmation; preserve backend atomic validation.

### F08 — Medium: operational deduplication and cancellation are not implemented

**Files:** F01 services; `frontend/src/services/departmentService.ts:166`, `staffUserService.ts:256`; `patientRegistryService.ts:263,293,318`; `components/common/PanelPatientSearchSection.tsx:43,68`; `components/layout/GlobalSearchModal.tsx:96`; `features/frontDesk/newAdmission/NewAdmissionView.tsx:344`.

**Problem:** Simultaneous cache misses in manual wrappers independently issue Axios requests. Most reference query functions ignore signals. Patient searches accept optional signals, but callers do not create/pass controllers; debounce only cancels a pending timer, not a started request. Some search paths swallow errors to empty arrays.

**Evidence:** Three simultaneous actual stock reads produced three adapter calls versus one for departments.

**Impact:** Redundant downloads remain, old searches can overwrite newer results, and unmount/logout does not stop transport work. Request ordering races existed before; the promised cancellation fix was not completed.

**Origin:** Operational deduplication remains missing; search race was pre-existing; manual cache writes add F02's new race.  
**Minimal fix:** Share query functions/options, forward signals to every relevant Axios call, and guard result writes by search/session identity.

### F09 — Medium: exported reference hooks recursively fetch their own query

**Files:** `frontend/src/services/departmentService.ts:177`; `serviceRatesService.ts:162`; `wardsRoomsBedsService.ts:283`; `staffUserService.ts:276`; `adminUserService.ts:79`; `panelService.ts:112`; `shiftService.ts:174`; `outsourcedProviderService.ts:140`.

**Problem:** The hook's query function calls a service that calls `fetchQuery` with the same key. The inner call can join the outer in-flight promise that is waiting for it.

**Evidence:** QueryObserver with the exact departments-hook options stayed pending/fetching after 150ms with zero adapter calls, despite an immediately resolving synthetic adapter.

**Impact:** A consumer of these hooks can hang on initial fetch/refetch. Search found no current view consumers of these exported hooks, so this is a confirmed latent defect, not a claim that current reference screens already hang.

**Origin:** Phase 2.  
**Minimal fix:** Extract one raw Axios query function and use it independently from both the hook and imperative `fetchQuery` wrapper.

### F10 — Medium: warm navigation/reactive coverage is materially incomplete

**Files:** `frontend/src/features/dashboard/FrontDeskDashboard.tsx:163`, `InventoryDashboard.tsx:51`, `SuperAdminDashboard.tsx:168`, `AdminDashboard.tsx:51`; `features/admission/BedBoardView.tsx:34`; `AdmissionDetailModal.tsx:141`; `components/reports/GenericReportView.tsx:131`; `context/AuthContext.tsx:225`.

**Problem:** Operational pages still initialize/loading-reset local state and run imperative effects. Front desk still calls direct appointments/invoices/cash plus cached admissions. Inventory still combines stock with direct summary/purchases/departments. Ten startup prime calls remain; reference calls can now deduplicate, but manual patient priming cannot. Reactive domain hooks and uniformly keyed role dashboards were not adopted.

**Impact:** A memory hit does not prove a rendered warm view avoids a spinner/frame or updates after invalidation. Global unkeyed `cachedDashboard` still supplies initial data independently of the selected preset. No measured <16ms acceptance result exists.

**Origin:** Mostly pre-existing behavior left incomplete, with new service caching layered underneath.  
**Minimal fix:** Migrate the affected high-traffic reads to working observed query options and distinguish initial loading from background fetch. Preserve required endpoint requests; measure before tuning.

### F11 — Medium: regression suites overstate scope and leave the process alive

**Files:** `frontend/src/__tests__/hms-query-caching.test.ts:12`; `hms-step3-caching.test.ts:11`; `hms-step4-caching.test.ts:64`; `hms-step5-final-audit.test.ts:11,45,122,131`; `hms-master-regression-suite.test.ts:13`; `frontend/package.json:12`.

**Problem:** Tests construct separate clients and manually seed/invalidate data. Production service functions, AuthProvider, polling components, actual mutation cascades and exports are not exercised. Configuration checks inspect duplicated test configuration. Tests 1–24 even use a different query retry policy. Test 26's simulated clinical-discharge cascade includes report/invoice invalidation absent from the real function. Test 24 tests real user IDs although production cash uses `current`.

The master prints success without clearing all suite clients. The first, third-phase and fifth-phase suites retain entries with 30-minute GC timers; test 30 inserts a new entry after test 29 clears. Package `npm test` runs only tests 1–12.

**Impact:** Passing assertions mask the exact application regressions above. CI/task cancellation after the success banner is reproducible.

**Origin:** Tests added across phases 1–5.  
**Minimal fix:** Add service/lifecycle integration coverage in a future approved task, clean clients in finally blocks, and wire the package test command to the complete suite. Do not force-exit to conceal unfinished work.

### F12 — Medium: floor request failures become fresh cached success

**Files:** `frontend/src/services/floorService.ts:28,44,98`.

**Problem:** The raw query function catches errors and returns `cachedFloors`. Query treats that as successful data and can suppress another fetch for 15 minutes. The unused hook additionally passes an empty fallback as fresh initial data.

**Impact:** A failed/unauthorized/offline load may silently retain an empty or old floor list. Previously the fallback existed, but the next direct call retried; caching the fallback extends the failure.

**Origin:** Fallback pre-existed; prolonged fresh-success behavior introduced in phase 1.  
**Minimal fix:** Throw transport/authorization failures; let the query retain previous data with an error state. Do not seed empty placeholders as freshly fetched data.

### F13 — Medium: new polling locks can discard changed-scope loads; transport has no deadline

**Files:** `frontend/src/features/frontDesk/billing/HospitalInvoicesView.tsx:165`; `components/layout/Header.tsx:95,156`; `services/apiClient.ts:15`.

**Problem:** A shared in-flight boolean drops a new load rather than scheduling the newest requested scope. If invoice filters/portal change during an old request, the old response can still write state and the new load may wait until the next timer. No shared Axios timeout is configured; a stalled request can retain these locks. Other polls' initial/manual requests are outside their background-only locks.

**Impact:** Temporary wrong-scope notification/list rendering, delayed refresh and potentially stuck polling. Current network timing was not reproduced in a browser, so scope-race impact is code-supported, not live-observed.

**Origin:** Locks added in phase 4; lack of general timeout and several response-ordering weaknesses pre-existed.  
**Minimal fix:** Cancel/version superseded requests, schedule the newest scope after completion, and give critical reads a bounded failure policy.

## D. Performance evidence

### Method

Source baseline comparison used `git diff c169774 3b4daad` without checkout/worktree changes. Existing tests ran using installed dependencies. Additional ephemeral diagnostics were passed through stdin to `node --import tsx --input-type=module`; they imported actual services, replaced Axios's adapter with synthetic responses or a throwing network-disabled adapter, and cleared the client afterward. No tests were added to disk. These diagnostics establish service behavior, not production network or rendering benchmarks.

| Measurement | Observed result | Meaning / limit |
|---|---|---|
| Actual department service, 3 concurrent cold readers | 1 adapter call | Real service-level deduplication works. Baseline direct service had no shared request promise. |
| Actual stock service, 3 concurrent cold readers | 3 adapter calls | Operational deduplication claim is false. |
| 5 invalidated, hour-old actual-service reads | Old result returned in all 5; 0 adapter calls | Incorrect cache hits, not valid speed improvement. |
| Late stock response after client clear | Cache repopulated | Session lifecycle race reproduced in isolation. |
| Floor fetch then clear | Getter retained 1 floor | Query GC/clear does not bound legacy storage. |
| Public then authenticated profile | Only public profile URL requested | Authenticated fetch suppressed by shared fresh key. |
| Exact departments-hook observer options | Pending/fetching, 0 adapter calls after 150ms | Recursive-hook defect reproduced. |
| Master test body | 183.53ms; synthetic warm query hit 0.07ms; 50 lookup average 0.0067ms | Node cache operations, not network or React render timing. |
| Production build | 24.28s reported by Vite; 2,908 modules | Compiler measurement only; no equivalent baseline run. |
| Main production JS chunk | 5,526.24 kB; gzip 1,465.02 kB | Build warns about >500kB chunks. No new bundle-regression claim without baseline measurement. |

### Browser/local environment limits

Local TCP endpoints on 3000/4000/4100/5180 accepted connections. HMS frontend HEAD returned HTTP 200 during one availability check; a later curl attempt returned status 000. Backend `/api/v1/health` returned 200. This verifies some local availability, not an isolated benchmark environment.

Chrome/Edge binaries exist, but no browser automation connector or installed project Playwright/Puppeteer tooling was found, and no isolated benchmark accounts/data were supplied. Dependencies were not installed, existing authenticated browser profiles were not accessed, and no financial or clinical records were created for testing. Therefore authenticated browser benchmarking was unavailable in this audit session.

The following requested measurements remain **unverified**, both baseline and optimized:

1. Cold authenticated login/dashboard request counts and response latency.
2. Dashboard -> Patients -> Dashboard rendered warm navigation.
3. Repeated Departments/Services page rendering and request counts.
4. Admission detail open/reopen latency.
5. Invoice/billing navigation.
6. Inventory/stock page navigation.
7. Same/different-filter report rendering.
8. Actual 60-second foreground request counts.
9. Actual hidden-tab request counts and resume timing.
10. Real logout/login as different users, heap retention and React render cost.

No before/after browser percentages or timings are asserted. The optimization document's estimated baseline and microbenchmarks do not substantiate its >99% warm-navigation, 100% safe request elimination or zero-leak claims.

### Request audit: necessary vs redundant

- **Necessary:** Current clinical status, occupied beds, payment/refund state, cash custody, Pharmacy fulfillment and notifications need bounded freshness; polling/events cannot be removed solely to lower counts.
- **Genuinely reducible:** Same-key concurrent reference reads; repeated fresh reference visits; overlapping identical operational misses; equivalent service filter defaults; repeated startup/page patient loads.
- **Still direct:** Alternate invoice/admission paths and report/filter services can duplicate endpoint work, but differing parameters/response shapes are not automatically duplicate requests.
- **Polling:** Header remains a guarded 5s timer; invoice list a 6s timer; pharmacy settlements a guarded 6s timer; admission detail and pharmacy requests 5s timers. Cleanup/visibility guards exist. Raw timers were not replaced with managed Query polling as specified.
- **Baseline nuance:** Invoice/admission/pharmacy-request background visibility guards already existed. New hidden-tab improvement is mainly Header and pharmacy settlements. Global “all prior polls ran while hidden” is inaccurate.
- **StrictMode:** Enabled in baseline and optimized `main.tsx`. Effect setup repeats in development. Reference `fetchQuery` can share requests; raw operational requests still can duplicate. This must not be counted as a production regression without a production-mode trace.
- **Waterfalls:** Staff pagination is an intentional sequential page loop (`staffUserService.ts:259`). Many view datasets already use `Promise.all`; not every multi-request load is a waterfall.
- **Request storms/loops:** No currently active infinite-refetch loop was demonstrated. Repeated prefix invalidation does not currently create storms for unobserved manual-cache entries; it instead fails to refresh them. F09 is a latent hang if those hooks are used.

## E. Independent test verification

Environment: Windows PowerShell, Node **v24.14.0**, installed React Query **5.108.4**, Vite **6.4.3**. No packages installed.

| Command from frontend | Result / exit code |
|---|---|
| `npx --no-install tsc --noEmit --skipLibCheck` | PASS, exit **0**, no diagnostics. |
| `npm run lint` (`tsc --noEmit`) | PASS, exit **0**. Project tsconfig already enables skipLibCheck. |
| `npm run build -- --outDir "$env:TEMP/hms-optimization-audit-build" --emptyOutDir false` | PASS, exit **0**, 24.28s, large-chunk warning. Used the requested build script; temporary output avoids modifying existing dist. |
| `npm test`, initial sandbox attempt | Exit **1** before tests: Node/tsx `uv_os_get_passwd ENOMEM`. Environment failure, not an assertion failure. |
| Master suite, initial sandbox attempt | Same pre-test environment failure, exit **1**. |
| `npm test`, approved outside-sandbox rerun | All **12** assertions printed pass; process remained alive; auditor interrupted it, exit **1**. Not a clean normal completion. |
| `npx --no-install tsx src/__tests__/hms-step3-caching.test.ts` | All **6** assertions printed pass; remained alive; interrupted, exit **1**. |
| `npx --no-install tsx src/__tests__/hms-step4-caching.test.ts` | **6/6**, normal exit **0**. |
| `npx --no-install tsx src/__tests__/hms-step5-final-audit.test.ts` | All **6** assertions printed pass; remained alive; interrupted, exit **1**. |
| `npx --no-install tsx src/__tests__/hms-master-regression-suite.test.ts` | All **30** assertions executed/printed pass; 183.53ms body; remained alive across subsequent audit work; interrupted, exit **1**. |
| `npx --no-install tsx --test src/utils/patientSearchDetails.test.ts` | **6 passed, 0 failed, 0 cancelled**, normal exit **0**; runner duration 490.348ms. |
| Network-disabled stdin service diagnostics | All diagnostic commands normal exit **0**; observations recorded in D. These are probes, not additional passing regression-suite claims. |

The five caching suite files and patient utility tests were inspected before execution; they do not write to the operational database. Backend financial/database suites were not run: no isolated database was provisioned, and their historical results are not evidence for this audit.

### Canceled-task discrepancy

Reproduced the relevant behavior: assertions and the success banner finish quickly, while the process remains alive. Explicit 30-minute GC timers survive because the clients are not cleaned up. Installed `@tanstack/query-core/src/removable.ts:28` schedules these timers. Step 4 clears its client at the end and exited normally; the others did not.

This explains how a task can be canceled/killed after logging “30/30.” It does **not** establish the precise reason for every historical Antigravity cancellation, whose original execution trace was not available here. A printed banner is not proof of clean exit or complete application correctness.

### Test quality and missing coverage

Assertions are real executable assertions, not merely source-string searches. However, they mainly prove TanStack's cache/key mechanics against handcrafted data. They do not import the production billing/admission/inventory services or invoke the real auth lifecycle. Several tests assert manually written cascades instead of testing the implementation.

Missing coverage: invalidated/expired service reads; concurrent raw-service misses; late response after logout; legacy fallback reset; actual cash key identity; public/private profile hydration; patient create/update refresh; all mutation dependency paths; stale bed availability; hidden/focus polling; cancellation and reversed response order; pending-hook recursion; failure recovery; print/PDF/Excel payload freshness; multi-user browser scenarios and real rendering measurements. No test was added during this audit.

## F. Security and data integrity

### What remains server-authoritative

The reviewed backend write paths still perform authoritative validation, and their source was unchanged by these frontend commits:

- `backend/src/modules/frontdesk/invoices.service.ts:605`: payment transaction/advisory lock, request-key replay validation including actor, paid/void checks and current remaining-balance validation. Refunds at `:815` validate remaining refundable amounts.
- `backend/src/modules/admission/admission.service.ts:883`: checks current admission/bed state and conditionally claims an AVAILABLE/ACTIVE bed inside a transaction; transfer path has its own compare-and-set at `:1033`.
- `backend/src/modules/cash/cash.controller.ts:20`: obtains actual actor from authenticated `req.user.sub`; settlement service locks/recomputes current custody and variance (`settlement.service.ts:51,116`).
- `backend/src/modules/pharmacy-bridge/settlementRelease.ts:16`: idempotency requirement, transactional locks, replay checks and current actor's available cash validation.

Thus stale frontend data does not establish that these backend checks can be bypassed or that a double payment/bed assignment occurred. No real write was executed. Representative source checks do not certify every transaction invariant under concurrency.

### Remaining safety failures

Stale UI can mislead staff about balances, admission status, medication fulfillment, patient identity and bed availability even when the server rejects an invalid action. Old invoice/report payloads can also reach print/export code. Keeping financial arithmetic unchanged is insufficient when its inputs are obsolete.

Cash/eligible receivers are actor-dependent but keys do not encode actual actor. Most protected caches rely solely on clearing; F02 proves that boundary is incomplete. Portal switching invalidates only notifications/dashboard, preserves other data, and does not reset global dashboard snapshots. Notifications themselves still use local state/direct API rather than their defined scoped Query keys. No new server authorization bypass was established.

Memory retention is not bounded solely by `gcTime`: module arrays, global dashboard/profile snapshots and component state can outlive Query entries. No browser heap or long-shift leak measurement was performed.

Printing/PDF/Excel implementation files were not changed by the five commits, but upstream profile/invoice/report freshness regressed. End-to-end print fidelity and financial equality of exported documents remain unverified.

## G. Prioritized minimal remediation plan

1. **Block release; fix F01 first.** Replace invalidation-blind operational shortcuts with real query functions/freshness semantics. Verify payment/refund, admission status/ledger, stock and Pharmacy polling actually fetch updated state.
2. **Close session boundaries (F02/F03).** Actual identity keys, tracked cancellation/session guards, protected legacy-cache reset and cash mutation refresh.
3. **Complete mutation dependencies (F04/F05).** Patient lifecycle, all billing entry points, admission operations, cash/settlements, inventory, payroll/provider/panel effects.
4. **Correct profile and live-bed policies (F06/F07).** Distinguish public/default data from authenticated settings; keep occupancy current.
5. **Repair hook composition and failure/cancellation handling (F08/F09/F12/F13).** Raw query functions shared safely; signals and response-order protection; no cached success for failed floor reads.
6. **Complete only the needed reactive view work (F10).** Preserve navigation/UI behavior while using cache-aware loading states and current query data.
7. **Make verification meaningful (F11).** Tests against actual services/auth/polls; deterministic cleanup; then isolated browser comparisons under equivalent baseline/optimized conditions. Verify exports and all clinical/financial workflows before sign-off.

No UI redesign, permission change, financial formula change, new product feature or unrelated optimization is recommended.

## H. Production readiness

**NO-GO.**

Required release gates: resolve the clinical/financial stale-read and session-isolation blockers; verify complete mutation propagation; obtain clean normal test exits; and demonstrate authenticated workflow, polling, shared-workstation and print/export correctness in an isolated environment. Measure performance only after correct refresh behavior is restored—request reductions caused by frozen data do not count.

Audit complete. No remediation or implementation has been started.
