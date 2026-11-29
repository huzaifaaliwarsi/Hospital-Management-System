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
  changeSession('user-a', 'front-desk', true);
  calls = [];
  queryClient.setDefaultOptions({ queries: { retry: false, gcTime: 0 } });
  respond = () => [];
  api.defaults.adapter = async config => {
    calls.push(`${config.method} ${config.url}`);
    const payload = await respond(config);
    return { data: { data: payload }, status: 200, statusText: 'OK', headers: {}, config };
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
  respond = c => c.url.endsWith('/ledger') ? { summary: { marker: 1 } } : [];
  await fetchAdmissions(); await fetchAdmissionLedger('a', true);
  await queryClient.invalidateQueries({ queryKey: queryKeys.admissions.all() });
  await queryClient.invalidateQueries({ queryKey: scopedKey(['admission-billing']) });
  respond = c => c.url.endsWith('/ledger') ? { summary: { marker: 2 } } : [{ id: 'new-admission' }];
  assert.equal((await fetchAdmissions())[0].id, 'new-admission');
  await fetchAdmissionLedger('a', true);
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
test('ward availability force-refresh sees external occupancy changes', async () => {
  respond = () => ({ wards: [], rooms: [], beds: [] });
  await fetchWardHierarchy(); await fetchWardHierarchy(); assert.equal(calls.length, 1);
  await fetchWardHierarchy({ forceFresh: true }); assert.equal(calls.length, 2);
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
