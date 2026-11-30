import * as expenses from '../services/expenseService';
import * as finance from '../services/financeControlService';
import * as admissions from '../services/admissionService';
import * as payroll from '../services/payrollService';
import * as commissions from '../services/commissionService';
import axios, { AxiosError } from 'axios';
import { authApiService } from '../services/authApiService';
import { isForeignSession } from '../sessionScope';
import { getAllPatients, getPatientById, createPatient, updatePatient } from '../services/patientRegistryService';
import { collectPayment, refundPayment, applyDiscount, fetchInvoiceDetail } from '../services/invoiceService';
import { transferAdmissionBed, checkInAdmission } from '../services/admissionService';
import { collectAdmissionPayment } from '../services/admissionBillingService';
import { issuePettyCash, depositMainFund, withdrawMainFund } from '../services/financeControlService';
import { submitSettlement } from '../services/settlementService';
import { paySalarySlip } from '../services/payrollService';
import { payCommissionAccrual } from '../services/commissionService';
import { recordPanelRemittance } from '../services/panelBillingService';
import { createProviderSettlement } from '../services/providerSettlementService';
import { cashBalanceOptions, rawInvoiceListOptions } from '../services/frontdeskApiService';
import { test, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { QueryObserver } from '@tanstack/react-query';
import api from '../services/apiClient';
import { queryClient, queryKeys, scopedKey } from '../queryClient';
import { changeSession, endSession, getSessionScope } from '../sessionScope';
import { fetchInvoices } from '../services/invoiceService';
import { fetchAdmissions } from '../services/admissionService';
import { fetchAdmissionLedger } from '../services/admissionBillingService';
import { inventoryApiService } from '../services/inventoryApiService';
import { fetchPharmacySettlements, releasePharmacySettlement } from '../services/pharmacySettlementService';
import { frontdeskApiService } from '../services/frontdeskApiService';
import { fetchPatients, updatePatientStatus, searchPatientsUnified } from '../services/patientRegistryService';
import { fetchPublicHospitalProfile, fetchHospitalProfile } from '../services/hospitalProfileService';
import { FloorService } from '../services/floorService';
import { fetchDepartmentsOptions } from '../services/departmentService';
import { fetchWardHierarchy } from '../services/wardsRoomsBedsService';

let calls: string[] = [];
let respond: (config: any) => any | Promise<any>;
const originalAdapter = api.defaults.adapter;
beforeEach(() => {
  const memory = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: Object.assign(new EventTarget(), { location: { hostname: 'localhost' } }) });
  changeSession('user-a', 'front-desk', true);
  calls = [];
  queryClient.setDefaultOptions({ queries: { retry: false, gcTime: 60_000 } });
  respond = () => [];
  api.defaults.adapter = async config => {
    calls.push(`${config.method} ${config.url}`);
    const payload = await respond(config);
    return { data: payload?.__envelope || { data: payload }, status: 200, statusText: 'OK', headers: {}, config };
  };
});
afterEach(async () => { await queryClient.cancelQueries(); queryClient.clear(); });
after(() => { api.defaults.adapter = originalAdapter; });

test('invalidated invoice reads fetch server data, and warm reads do not', async () => {
  await fetchInvoices(); await fetchInvoices(); assert.equal(calls.length, 1);
  await queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all() });
  respond = () => [{ id: 'new-invoice', invoiceNumber: 'I2' }];
  assert.equal((await fetchInvoices())[0].id, 'new-invoice'); assert.equal(calls.length, 2);
});
test('expired stock and simultaneous cold reads use freshness and deduplication', async () => {
  respond = async () => { await new Promise(r => setTimeout(r, 5)); return [{ id: 'new', currentStock: 7 }]; };
  const reads = await Promise.all(Array.from({ length: 3 }, () => inventoryApiService.getStockItems()));
  assert.equal(calls.length, 1); assert.equal(reads[0][0].currentStock, 7);
  const key = [...queryKeys.inventory.stockItems(), { search: '' }];
  queryClient.setQueryData(key, [{ id: 'old' }], { updatedAt: Date.now() - 60_000 });
  assert.equal((await inventoryApiService.getStockItems())[0].id, 'new'); assert.equal(calls.length, 2);
});
test('invalidated admissions and ledger fetch new server snapshots', async () => {
  respond = c => c.url.endsWith('/ledger') ? { summary: { totalPaid: 10 } } : [];
  await fetchAdmissions(); await fetchAdmissionLedger('a', true);
  await queryClient.invalidateQueries({ queryKey: queryKeys.admissions.all() });
  await queryClient.invalidateQueries({ queryKey: scopedKey(['admission-billing']) });
  respond = c => c.url.endsWith('/ledger') ? { summary: { totalPaid: 25 } } : [{ id: 'new-admission' }];
  assert.equal((await fetchAdmissions())[0].id, 'new-admission');
  assert.equal((await fetchAdmissionLedger('a', true)).summary.totalPaid, 25);
  assert.equal(calls.filter(c => c.includes('/a/ledger')).length, 2);
});
test('logout during a pending actual stock request cannot repopulate caches', async () => {
  let release!: (data: any) => void;
  respond = () => new Promise(resolve => { release = resolve; });
  const pending = inventoryApiService.getStockItems();
  const rejected = assert.rejects(pending);
  await new Promise(r => setTimeout(r, 0));
  endSession(); release([{ id: 'private-old-user' }]);
  await rejected;
  assert.equal(queryClient.getQueryCache().getAll().length, 0);
});
test('cash balances use authenticated identity and never reuse another user snapshot', async () => {
  respond = () => ({ owner: getSessionScope().userId });
  assert.equal((await frontdeskApiService.getCashBalance()).owner, 'user-a');
  changeSession('user-b', 'front-desk');
  assert.equal((await frontdeskApiService.getCashBalance()).owner, 'user-b');
  assert.equal(calls.length, 2);
});
test('empty patient lists are cached and patient writes invalidate them', async () => {
  await fetchPatients(); await fetchPatients(); assert.equal(calls.length, 2);
  await api.post('/patients/encounters', { fullName: 'Synthetic patient' });
  respond = c => c.url === '/patients/encounters' ? [{ id: 'new-patient', fullName: 'Synthetic patient' }] : [];
  assert.equal((await fetchPatients())[0].id, 'new-patient');
});
test('public profile cannot suppress authenticated profile request', async () => {
  respond = c => c.url.startsWith('/public') ? { name: 'Public' } : { name: 'Private', primaryPhone: '555' };
  await fetchPublicHospitalProfile();
  assert.equal((await fetchHospitalProfile()).name, 'Private');
  assert.deepEqual(calls, ['get /public/hospital-profile', 'get /setup/hospital-profile']);
});
test('floor failures reject and do not become successful fresh empty results', async () => {
  respond = () => { throw new Error('network failure'); };
  await assert.rejects(FloorService.fetchFloors(), /network failure/);
  assert.notEqual(queryClient.getQueryState(queryKeys.floors())?.status, 'success');
  respond = () => [];
  assert.deepEqual(await FloorService.fetchFloors(), []); assert.equal(calls.length, 2);
});
test('reference observer resolves without same-key recursive fetchQuery', async () => {
  const observer = new QueryObserver(queryClient, fetchDepartmentsOptions());
  const unsubscribe = observer.subscribe(() => {});
  try { await observer.refetch(); assert.equal(observer.getCurrentResult().status, 'success'); assert.equal(calls.length, 1); }
  finally { unsubscribe(); observer.destroy(); }
});
test('external occupancy and transfer refresh actual bed data and active admission consumers', async () => {
  let status = 'AVAILABLE';
  respond = c => {
    if (c.method === 'post') { status = 'OCCUPIED'; return {}; }
    if (c.url === '/setup/wards-rooms-beds') return { wards: [{ id: 'w', code: 'W', name: 'Ward', beds: [{ id: 'b', bedNumber: '1', status, operationalStatus: 'ACTIVE' }] }] };
    return [];
  };
  assert.equal((await fetchWardHierarchy()).beds[0].occupancyStatus, 'Available');
  status = 'OCCUPIED'; // simulate another workstation; no local mutation/invalidation
  queryClient.setQueryData(queryKeys.wards.hierarchy(), queryClient.getQueryData(queryKeys.wards.hierarchy()), { updatedAt: Date.now() - 6000 });
  assert.equal((await fetchWardHierarchy()).beds[0].occupancyStatus, 'Occupied');
  status = 'AVAILABLE';
  await fetchWardHierarchy({ forceFresh: true });
  await transferAdmissionBed('a', { targetBedId: 'b', reason: 'fixture' });
  assert.equal((await fetchWardHierarchy()).beds[0].occupancyStatus, 'Occupied');
});

test('cancelled unified searches reject instead of returning a successful empty snapshot', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(searchPatientsUnified('alice', 'ALL', undefined, controller.signal));
  assert.equal(calls.length, 0);
});
test('pharmacy release invalidates actual settlement, financial report and balance queries', async () => {
  await fetchPharmacySettlements();
  queryClient.setQueryData(queryKeys.cash.balance('user-a'), { balance: 10 });
  queryClient.setQueryData(queryKeys.reports.financial('income', {}), { total: 10 });
  respond = c => c.method === 'get' ? [] : { id: 's', status: 'SETTLED' };
  await releasePharmacySettlement('s', { idempotencyKey: 'test-only', releasedAmount: 1, paymentMethod: 'BANK' });
  assert.equal(queryClient.getQueryState(queryKeys.cash.balance('user-a'))?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(queryKeys.reports.financial('income', {}))?.isInvalidated, true);
  await fetchPharmacySettlements();
  assert.equal(calls.filter(c => c.startsWith('get ')).length, 2);
});

const patientForm = (name: string, payerType = 'Corporate / Panel'): any => ({
  fullName: name, fatherGuardianName: '', guardianRelation: '', dateOfBirth: '', age: 20,
  ageIsEstimated: true, gender: 'Male', cnic: '', passportNumber: '', primaryPhone: '03001234567',
  alternatePhone: '', email: '', addressLine1: '', addressLine2: '', city: '', province: '', country: '',
  bloodGroup: 'Unknown', payerType, panelId: 'panel', panelName: 'Panel', panelMemberId: '',
  emergencyContactName: '', emergencyContactRelation: '', emergencyContactPhone: '', status: 'ACTIVE',
});
test('registry loads every panel page, edits/status beyond row 200, and returns authoritative creation', async () => {
  const rows = Array.from({ length: 205 }, (_, i) => ({ id: `p${i}`, fullName: `Patient ${i}`, mrNumber: `MR${i}`, status: 'ACTIVE', corporatePanelId: 'panel' }));
  respond = c => {
    if (c.url === '/patients/check-duplicate') return { severity: 'NONE' };
    if (c.method === 'patch') { const row = rows.find(r => c.url.endsWith(r.id))!; Object.assign(row, JSON.parse(c.data)); return row; }
    if (c.method === 'post') { const row = { ...JSON.parse(c.data), id: 'new', mrNumber: 'MRNEW' }; rows.push(row); return row; }
    if (c.url === '/patients/encounters') return [];
    const page = Number(c.params?.page || 1);
    return { __envelope: { data: rows.slice((page - 1) * 200, page * 200), meta: { pagination: { totalPages: Math.ceil(rows.length / 200) } } } };
  };
  assert.equal((await fetchPatients()).length, 205);
  assert.equal(getPatientById('p204')?.fullName, 'Patient 204');
  const edited = await updatePatient('p204', patientForm('Edited'), null);
  assert.equal(edited.success, true); assert.equal(edited.patient?.fullName, 'Edited');
  const status = await updatePatientStatus('p204', 'INACTIVE', null);
  assert.equal(status.patient?.status, 'INACTIVE');
  const created = await createPatient(patientForm('Created'), null);
  assert.equal(created.patient?.id, 'new'); assert.equal(getPatientById('new')?.fullName, 'Created');
  assert.equal((await fetchPatients()).length, 206);
  assert.equal(getAllPatients().filter(r => r.id === 'new').length, 1);
});
test('successful self-pay create survives list failure and never reports undefined patient', async () => {
  respond = c => c.url === '/patients/check-duplicate' ? { severity: 'NONE' } : c.method === 'post' ? { id: 'self', mrNumber: 'SELF', fullName: 'New self' } : Promise.reject(new Error('list offline'));
  const result = await createPatient(patientForm('New self', 'Self Pay'), null);
  assert.equal(result.success, true); assert.equal(result.patient?.id, 'self');
  assert.equal(getPatientById('self')?.fullName, 'New self');
});
test('logout during duplicate validation cannot send a later patient POST', async () => {
  let finish!: (data: any) => void;
  respond = () => new Promise(resolve => { finish = resolve; });
  const result = createPatient(patientForm('Canceled'), null);
  const rejected = assert.rejects(result);
  await new Promise(r => setTimeout(r, 0)); endSession(); finish({ severity: 'NONE' });
  await rejected; assert.equal(calls.some(c => c.startsWith('post ')), false);
});
test('real login retires old queries and legacy snapshots; foreign storage events are distinguished from token refresh', async () => {
  respond = c => c.url === '/auth/login' ? { accessToken: 'test-token', user: { id: 'new-user', role: 'FRONT_DESK_BILLING' } } : [{ id: 'old' }];
  await FloorService.fetchFloors(); queryClient.setQueryData(queryKeys.patients.all(), [{ id: 'private' }]);
  await authApiService.login('fixture', 'fixture');
  assert.equal(getSessionScope().userId, 'new-user');
  assert.equal(queryClient.getQueryCache().getAll().length, 0);
  assert.equal(FloorService.getCachedFloors().length, 0);
  assert.equal(isForeignSession(null, 'new-user'), true);
  assert.equal(isForeignSession(JSON.stringify({ userId: 'other' }), 'new-user'), true);
  assert.equal(isForeignSession(JSON.stringify({ userId: 'new-user', token: 'renewed', loginTime: 'same' }), 'new-user', 'same'), false);
  assert.equal(isForeignSession(JSON.stringify({ userId: 'new-user', loginTime: 'new' }), 'new-user', 'old'), true);
});
function unauthorized(config: any) {
  return new AxiosError('unauthorized', 'ERR_BAD_REQUEST', config, undefined, { config, data: {}, status: 401, statusText: 'Unauthorized', headers: {} });
}
test('concurrent 401s refresh once, preserve same-user cache, and replay once', async () => {
  localStorage.setItem('css_hospital_active_session', JSON.stringify({ userId: 'user-a', token: 'old' }));
  const generation = getSessionScope().generation;
  queryClient.setQueryData(queryKeys.cash.balance('user-a'), { marker: 'keep' });
  respond = async c => {
    if (c.url === '/auth/refresh') { await new Promise(r => setTimeout(r, 10)); return { accessToken: 'new' }; }
    if (!c._retry) throw unauthorized(c);
    return { ok: true };
  };
  const res = await Promise.all([api.get('/one'), api.get('/two')]);
  assert.equal(res[0].data.data.ok, true);
  assert.equal(calls.filter(c => c === 'post /auth/refresh').length, 1);
  assert.equal(getSessionScope().generation, generation);
  assert.deepEqual(queryClient.getQueryData(queryKeys.cash.balance('user-a')), { marker: 'keep' });
});
test('refresh failure expires session, clears legacy/protected state and settles all waiters', async () => {
  respond = () => [{ id: 'floor' }]; await FloorService.fetchFloors();
  respond = async c => { if (c.url === '/auth/refresh') { await new Promise(r => setTimeout(r, 5)); throw unauthorized(c); } throw unauthorized(c); };
  const results = await Promise.allSettled([api.get('/one'), api.get('/two')]);
  assert.ok(results.every(r => r.status === 'rejected'));
  assert.equal(getSessionScope().userId, 'anonymous');
  assert.equal(FloorService.getCachedFloors().length, 0);
  assert.equal(queryClient.getQueryCache().getAll().length, 0);
});
test('pending refresh from retired portal cannot overwrite a new login token', async () => {
  let finish!: (data: any) => void;
  respond = c => { if (c.url === '/auth/refresh') return new Promise(r => { finish = r; }); throw unauthorized(c); };
  const pending = api.get('/private'); const rejected = assert.rejects(pending);
  await new Promise(r => setTimeout(r, 0));
  changeSession('user-b', 'inventory'); localStorage.setItem('css_hospital_active_session', JSON.stringify({ userId: 'user-b', token: 'b-token' }));
  finish({ accessToken: 'late-a-token' }); await rejected;
  assert.equal(JSON.parse(localStorage.getItem('css_hospital_active_session')!).token, 'b-token');
});

test('real invoice mutation refreshes active invoice and cash observers once, preserving unrelated stock', async () => {
  let paid = 0;
  respond = c => { if (c.method === 'post') { paid = 50; return { receipt: {}, invoice: {} }; } return c.url === '/cash/balance-sheet' ? { total: paid } : [{ id: 'i', paidTotal: paid }]; };
  const invoice = new QueryObserver(queryClient, rawInvoiceListOptions());
  const cash = new QueryObserver(queryClient, cashBalanceOptions());
  const stopInvoice = invoice.subscribe(() => {}); const stopCash = cash.subscribe(() => {});
  try {
    await Promise.all([invoice.refetch(), cash.refetch()]); calls = [];
    queryClient.setQueryData(queryKeys.inventory.stockItems(), [{ id: 'unrelated' }]);
    await collectPayment('i', { amount: 50, paymentMethod: 'CASH', requestKey: 'fixture' });
    assert.equal(invoice.getCurrentResult().data?.[0].paidTotal, 50);
    assert.equal(cash.getCurrentResult().data?.total, 50);
    assert.equal(calls.filter(c => c === 'get /invoices').length, 1);
    assert.equal(calls.filter(c => c === 'get /cash/balance-sheet').length, 1);
    assert.equal(queryClient.getQueryState(queryKeys.inventory.stockItems())?.isInvalidated, false);
  } finally { stopInvoice(); stopCash(); invoice.destroy(); cash.destroy(); }
});
const financialWrites: Array<[string, () => Promise<unknown>]> = [
  ['refund', () => refundPayment('i', { amount: 1, refundMethod: 'CASH', reason: 'fixture', requestKey: 'fixture' })],
  ['discount', () => applyDiscount('i', { amount: 1, reason: 'fixture' } as any)],
  ['admission payment', () => collectAdmissionPayment('a', { amount: 1, paymentMethod: 'CASH' })],
  ['custody', () => issuePettyCash({ portalUserId: 'u', amount: 1, issueType: 'TOP_UP', note: 'fixture' })],
  ['main fund deposit', () => depositMainFund({ amount: 1, note: 'fixture' } as any)],
  ['main fund withdrawal', () => withdrawMainFund({ amount: 1, note: 'fixture' } as any)],
  ['settlement', () => submitSettlement({ physicalCash: 1, handoverAmount: 1 })],
  ['supplier payment', () => inventoryApiService.paySupplier('s', { amount: 1, paymentMethod: 'PETTY_CASH' })],
  ['salary', () => paySalarySlip('s', { amount: 1, method: 'CASH', requestKey: 'fixture' })],
  ['commission', () => payCommissionAccrual('c', { amount: 1, method: 'CASH', requestKey: 'fixture' } as any)],
  ['panel remittance', () => recordPanelRemittance('p', { amount: 1, paymentMethod: 'CASH' } as any)],
  ['provider settlement', () => createProviderSettlement({ outsourcedProviderId: 'p', settlementAmount: 1, status: 'PAID', requestKey: 'fixture' } as any)],
];
for (const [name, write] of financialWrites) test(`${name}: actual service invalidates balances and financial reports`, async () => {
  respond = () => ({ id: 'fixture', allocations: [], summary: {}, period: {}, settlement: {} });
  queryClient.setQueryData(queryKeys.cash.balance('user-a'), { old: true });
  queryClient.setQueryData(queryKeys.reports.financial('summary', {}), { old: true });
  await write();
  assert.equal(queryClient.getQueryState(queryKeys.cash.balance('user-a'))?.isInvalidated, true);
  assert.equal(queryClient.getQueryState(queryKeys.reports.financial('summary', {}))?.isInvalidated, true);
});


test('logout immediately cancels the old request and cannot clear a newer login', async () => {
  let finish!: (value: unknown) => void;
  localStorage.setItem('css_hospital_active_session', JSON.stringify({ token: 'old', userId: 'user-a' }));
  respond = c => { assert.equal(c.headers.Authorization, 'Bearer old'); return new Promise(resolve => { finish = resolve; }); };
  const pending = authApiService.logout();
  assert.equal(getSessionScope().userId, 'anonymous');
  assert.equal(localStorage.getItem('css_hospital_active_session'), null);
  changeSession('new', 'admin', true);
  localStorage.setItem('css_hospital_active_session', JSON.stringify({ token: 'new', userId: 'new' }));
  finish({}); await pending;
  assert.equal(getSessionScope().userId, 'new');
  assert.equal(JSON.parse(localStorage.getItem('css_hospital_active_session')!).token, 'new');
  assert.equal(calls.includes('post /auth/refresh'), false);
});

test('a renewed token rejected by the backend retires protected data without another refresh loop', async () => {
  queryClient.setQueryData(queryKeys.patients.all(), [{ id: 'private' }]);
  respond = c => { if (c.url === '/auth/refresh') return { accessToken: 'revoked' }; throw unauthorized(c); };
  await assert.rejects(api.get('/private'));
  assert.equal(getSessionScope().userId, 'anonymous');
  assert.equal(queryClient.getQueryCache().getAll().length, 0);
  assert.equal(calls.filter(c => c === 'post /auth/refresh').length, 1);
});

test('unified search rejects retired-session responses even without a caller abort', async () => {
  const finishes: Array<(value: any) => void> = [];
  respond = () => new Promise(resolve => finishes.push(resolve));
  const search = searchPatientsUnified('old', 'ALL');
  const rejection = assert.rejects(search);
  endSession(); finishes.forEach(resolve => resolve([{ id: 'old', mrNumber: 'old' }]));
  await rejection;
});

test('reversed actual search responses reject canceled input and preserve the latest patient identity', async () => {
  const pending = new Map<string, (value: any) => void>();
  respond = c => new Promise(resolve => pending.set(c.params.search, resolve));
  const previous = new AbortController();
  const old = searchPatientsUnified('old', 'PANEL', undefined, previous.signal);
  const rejection = assert.rejects(old);
  previous.abort();
  const latest = searchPatientsUnified('new', 'PANEL');
  pending.get('new')!([{ id: 'new', mrNumber: 'NEW', fullName: 'Latest' }]);
  assert.equal((await latest)[0].id, 'new');
  pending.get('old')!([{ id: 'old', mrNumber: 'OLD' }]); await rejection;
});

test('report observer refresh bypasses the direct-service cache and forwards cancellation', async () => {
  const { fetchStaffPayrollCommission } = await import('../services/managementReportsService');
  let amount = 1;
  respond = c => { assert.ok(c.signal); assert.equal(c.params.signal, undefined); return { period: { label: 'fixture' }, rows: [{ salaryPaid: amount }] }; };
  assert.equal((await fetchStaffPayrollCommission({})).rows[0].salaryPaid, 1);
  amount = 2;
  const controller = new AbortController();
  assert.equal((await fetchStaffPayrollCommission({}, controller.signal)).rows[0].salaryPaid, 2);
  amount = 3;
  assert.equal((await fetchStaffPayrollCommission({}, controller.signal)).rows[0].salaryPaid, 3);
});


test('all reference hook option factories resolve their real raw query functions', async () => {
  const factories = [
    (await import('../services/serviceRatesService')).fetchServicesOptions,
    (await import('../services/staffUserService')).fetchStaffUsersOptions,
    (await import('../services/adminUserService')).fetchAdminUsersOptions,
    (await import('../services/panelService')).fetchCorporatePanelsOptions,
    (await import('../services/shiftService')).fetchShiftsOptions,
    (await import('../services/outsourcedProviderService')).fetchOutsourcedProvidersOptions,
  ];
  respond = () => [];
  for (const factory of factories) {
    const observer = new QueryObserver(queryClient, factory() as any);
    const stop = observer.subscribe(() => {});
    try { const result = await observer.refetch(); assert.equal(result.status, 'success'); assert.ok(Array.isArray(result.data)); }
    finally { stop(); observer.destroy(); }
  }
  assert.equal(calls.length, factories.length);
});

test('front-desk and inventory balance consumers deduplicate the same fresh authoritative read', async () => {
  respond = async () => { await new Promise(resolve => setTimeout(resolve, 5)); return { total: 42 }; };
  const balances = await Promise.all([frontdeskApiService.getCashBalance(), inventoryApiService.getCashBalance()]);
  assert.equal(calls.length, 1); assert.equal(balances[0].total, 42); assert.equal(balances[1].total, 42);
});


test('portal-user status mutation refreshes its real active reference observer only once', async () => {
  const { AdminUserService, fetchAdminUsersOptions } = await import('../services/adminUserService');
  let status = 'ACTIVE';
  respond = c => { if (c.method === 'post') status = 'SUSPENDED'; const user = { id: 'admin', fullName: 'Fixture', username: 'fixture', role: 'ADMIN', status }; return c.method === 'get' ? [user] : user; };
  const observer = new QueryObserver(queryClient, fetchAdminUsersOptions()); const stop = observer.subscribe(() => {});
  try {
    await observer.refetch(); calls = [];
    await AdminUserService.changeStatus('admin', 'SUSPENDED', { id: 'actor' } as any);
    assert.equal(observer.getCurrentResult().data?.[0].status, 'SUSPENDED');
    assert.equal(calls.filter(c => c === 'get /portal-users').length, 1);
  } finally { stop(); observer.destroy(); }
});


test('targeted registry search reaches an older self-pay patient and refreshes after edit', async () => {
  const { selfPayRegistrySearchOptions } = await import('../services/patientRegistryService');
  let name = 'Older patient';
  respond = c => c.url === '/patients/encounters' && c.params?.search === 'OLD-MR'
    ? [{ id: 'older', mrNumber: 'OLD-MR', fullName: name }] : [];
  await fetchPatients(); assert.equal(getPatientById('older'), undefined);
  const options = selfPayRegistrySearchOptions('OLD-MR');
  assert.equal((await queryClient.fetchQuery(options))[0].fullName, name);
  assert.equal(getPatientById('older')?.id, 'older');
  name = 'Edited older patient'; await api.patch('/patients/encounters/older', {});
  assert.equal((await queryClient.fetchQuery(options))[0].fullName, name);
  assert.deepEqual(getAllPatients(), []); // Search never replaces the full registry snapshot.
});

test('patient identity writes invalidate ledgers and bed changes invalidate occupancy reports', async () => {
  const ledger = scopedKey(['admission-billing', 'ledger', 'a']);
  const report = queryKeys.reports.financial('census-beds', {});
  queryClient.setQueryData(ledger, { patientName: 'old' });
  await api.patch('/patients/panel/p', {});
  assert.equal(queryClient.getQueryState(ledger)?.isInvalidated, true);
  queryClient.setQueryData(report, { available: 1 });
  await api.patch('/setup/wards-rooms-beds/beds/b', {});
  assert.equal(queryClient.getQueryState(report)?.isInvalidated, true);
});


test('patient lookup follows newer search details, then the next authoritative list refresh', async () => {
  const { selfPayRegistrySearchOptions } = await import('../services/patientRegistryService');
  let name = 'Original';
  respond = c => c.url === '/patients/encounters' ? [{ id: 'p', mrNumber: 'MR-P', fullName: name }] : [];
  await fetchPatients(); assert.equal(getPatientById('p')?.fullName, 'Original');
  name = 'Search update'; await queryClient.fetchQuery(selfPayRegistrySearchOptions('MR-P'));
  assert.equal(getPatientById('p')?.fullName, name);
  name = 'List update'; await queryClient.invalidateQueries({ queryKey: queryKeys.patients.all() }); await fetchPatients();
  assert.equal(getPatientById('p')?.fullName, name);
});


const extraMutations: Array<[string, string[], () => Promise<unknown>]> = [
  ['expense create', ['expenses', 'cash', 'reports'], () => expenses.createExpense({ expenseDate: '2026-11-29', category: 'OTHER', amount: 1, paymentMethod: 'CASH', paidTo: 'fixture' } as any)],
  ['expense edit', ['expenses', 'cash', 'reports'], () => expenses.updateExpense('e', { expenseDate: '2026-11-29', category: 'OTHER', amount: 1, paymentMethod: 'CASH', paidTo: 'fixture' } as any)],
  ['expense void', ['expenses', 'cash', 'reports'], () => expenses.voidExpense('e', 'fixture')],
  ...(['ACCEPT', 'PARTIALLY_ACCEPT', 'RETURN', 'REJECT'] as const).map(action => [`settlement ${action}`, ['cash', 'reports', 'admission-billing'], () => finance.reviewSettlement('s', action, 'fixture')] as [string, string[], () => Promise<unknown>]),
  ['settlement reverse', ['cash', 'reports', 'invoices'], () => finance.reverseSettlement('s', 'fixture')],
  ['admission clearance', ['admissions', 'admission-billing', 'pharmacy-bridge'], () => admissions.grantAdmissionClearance('a', { clearanceType: 'BILLING' } as any)],
  ['admission discharge', ['admissions', 'admission-billing', 'cash', 'reports'], () => admissions.dischargeAdmission('a')],
  ['admission resume', ['admissions', 'admission-billing', 'reports'], () => admissions.resumeAdmissionActive('a')],
  ['admission advance request', ['admissions', 'admission-billing', 'cash'], () => admissions.requestAdmissionPayment('a', { requestType: 'ADVANCE', requestedAmount: 1 })],
  ['admission medicine authorization', ['admissions', 'pharmacy-bridge', 'reports'], () => admissions.authorizeHighCostMedicine('a', 'r', { attendantConfirmed: true })],
  ['admission medicine rejection', ['admissions', 'pharmacy-bridge'], () => admissions.rejectHighCostMedicine('a', 'r', 'fixture')],
  ['salary adjustment', ['payroll', 'cash', 'reports'], () => payroll.adjustSalarySlip('s', 1, 'fixture')],
  ['commission adjustment', ['commission', 'cash', 'reports'], () => commissions.adjustCommission('c', 1, 'fixture')],
  ['payroll approval', ['payroll', 'cash', 'reports'], () => payroll.approvePayrollRun('r')],
  ['commission approval', ['commission', 'cash', 'reports'], () => commissions.approveCommissionRun('r')],
  ['stock purchase', ['inventory', 'cash', 'reports'], () => inventoryApiService.createPurchase({ supplierId: 's', paymentMethod: 'CREDIT', lines: [{ stockItemId: 'i', quantity: 1, rate: 1 }] })],
  ['stock issue', ['inventory', 'reports'], () => inventoryApiService.issueToDepartment({ departmentId: 'd', lines: [{ stockItemId: 'i', quantity: 1 }] })],
  ['stock department return', ['inventory', 'reports'], () => inventoryApiService.receiveDepartmentReturn({ departmentRequisitionId: 'r', lines: [{ departmentRequisitionLineId: 'l', quantity: 1, condition: 'USABLE' }] })],
  ['stock supplier return', ['inventory', 'cash', 'reports'], () => inventoryApiService.returnToSupplier({ supplierId: 's', purchaseOrderId: 'p', reason: 'fixture', refundMethod: 'CASH_REFUND', lines: [{ stockItemId: 'i', quantity: 1, rate: 1 }] })],
  ['stock adjustment', ['inventory', 'reports'], () => inventoryApiService.createAdjustment({ stockItemId: 'i', type: 'COUNT_CORRECTION', direction: 'INCREASE', quantity: 1, reason: 'fixture' })],
  ['stock expense', ['inventory', 'expenses', 'cash', 'reports'], () => inventoryApiService.createInventoryExpense({ category: 'fixture', amount: 1, paymentMethod: 'CASH' })],
];
for (const [name, domains, mutate] of extraMutations) test(`${name}: real service invalidates all declared consumers`, async () => {
  respond = () => ({ id: 'fixture', lines: [], amount: 1, expenseDate: '2026-11-29', createdAt: '2026-11-29T00:00:00Z' });
  for (const domain of domains) queryClient.setQueryData(scopedKey([domain, 'fixture']), { old: true });
  queryClient.setQueryData(queryKeys.hospitalProfile(), { unchanged: true });
  await mutate();
  for (const domain of domains) assert.equal(queryClient.getQueryState(scopedKey([domain, 'fixture']))?.isInvalidated, true, domain);
  assert.equal(queryClient.getQueryState(queryKeys.hospitalProfile())?.isInvalidated, false);
});

test('failed financial write preserves cache and does not retry the transaction', async () => {
  const key = queryKeys.cash.balance('user-a'); queryClient.setQueryData(key, { amount: 10 });
  respond = config => { throw new AxiosError('Forbidden', 'ERR_BAD_REQUEST', config, undefined, { config, data: {}, status: 403, statusText: 'Forbidden', headers: {} }); };
  await assert.rejects(finance.reverseSettlement('s', 'fixture'));
  assert.equal(calls.length, 1); assert.equal(queryClient.getQueryState(key)?.isInvalidated, false);
  assert.deepEqual(queryClient.getQueryData(key), { amount: 10 });
});

test('financial preview POST does not invalidate posted balances or reports', async () => {
  respond = () => ({ lines: [], totalAmount: 0 });
  const key = queryKeys.cash.balance('user-a'); queryClient.setQueryData(key, { amount: 10 });
  await commissions.previewCommissionRun({} as any);
  assert.equal(queryClient.getQueryState(key)?.isInvalidated, false);
});
