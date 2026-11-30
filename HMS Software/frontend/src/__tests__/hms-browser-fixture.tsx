import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../queryClient';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { GenericReportView } from '../components/reports/GenericReportView';
import { PanelPatientSearchSection } from '../components/common/PanelPatientSearchSection';
import { fetchStaffPayrollCommission } from '../services/managementReportsService';
import api from '../services/apiClient';
import { PatientRegistryView } from '../features/superAdmin/patientRegistry/PatientRegistryView';
import { ToastProvider } from '../context/ToastContext';
import { queryKeys } from '../queryClient';
import { StockOverviewView } from '../features/inventory/StockOverviewView';
import { HospitalInvoicesView } from '../features/frontDesk/billing/HospitalInvoicesView';
import { ActiveAdmissionsView } from '../features/admission/ActiveAdmissionsView';
import { inventoryApiService } from '../services/inventoryApiService';
import { dischargeAdmission } from '../services/admissionService';
import { RouterProvider } from '../context/RouterContext';
import { SuperAdminDashboard } from '../features/dashboard/SuperAdminDashboard';
import { AdminDashboard } from '../features/dashboard/AdminDashboard';
import { AdmissionDashboard } from '../features/dashboard/AdmissionDashboard';
import { FrontDeskDashboard } from '../features/dashboard/FrontDeskDashboard';
import { InventoryDashboard } from '../features/dashboard/InventoryDashboard';

let renderError: unknown;
window.addEventListener('error', event => { renderError = event.error || event.message; });
const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
const check = (ok: unknown, message: string) => { if (!ok) throw new Error(message); };
async function until(predicate: () => boolean, label: string) {
  for (let i = 0; i < 100; i++) { if (renderError) throw renderError; if (predicate()) return; await wait(20); }
  throw new Error(`Timed out: ${label}`);
}
let requests: string[] = [], amount = 1;
let auth: ReturnType<typeof useAuth>;
let oldSearch: (() => void) | undefined;
let operationalMode = false, stockName = 'Fixture stock', admissionActive = true;
let registryMode = false, failRegistrySearch = false, registryName = 'Older remote patient';
api.defaults.adapter = async config => {
  requests.push(`${config.method} ${config.url}`);
  let data: any = [];
  if (config.url === '/auth/login') data = { accessToken: 'fixture', user: { id: 'fixture-user', username: 'fixture', email: 'fixture@example.invalid', role: 'FRONT_DESK_BILLING' } };
  else if (config.url?.includes('hospital-profile')) data = { hospitalName: 'Fixture Hospital' };
  else if (config.url?.includes('wards-rooms-beds')) data = [];
  else if (config.url?.includes('staff-payroll-commission')) data = { period: { label: 'Fixture' }, rows: [{ id: 'row', salaryPaid: amount, label: config.params.departmentId || 'all' }] };
  else if (config.url === '/patients/panel' && config.params?.search) {
    const search = config.params.search;
    if (search === 'old') await new Promise<void>(resolve => { oldSearch = resolve; });
    data = [{ id: search, mrNumber: search.toUpperCase(), fullName: `${search} patient` }];
  }
  if (registryMode && config.url === '/patients/encounters') {
    if (config.params?.search) {
      if (failRegistrySearch) throw new Error('Registry search unavailable');
      data = config.params.search === 'OLD-MR' ? [{ id: 'older', mrNumber: 'OLD-MR', fullName: registryName }] : [];
    } else data = Array.from({ length: 25 }, (_, i) => ({ id: `recent-${i}`, mrNumber: `REC-${i}`, fullName: `Recent patient ${i}` }));
  }
  if (operationalMode && config.method === 'get') {
    if (config.url === '/inventory/items') data = [{ id: 'item', code: 'FIX-STOCK', name: stockName, unit: 'Pcs', currentStock: 8, reorderLevel: 1, isActive: true, isLowStock: false }];
    if (config.url === '/invoices') data = [{ id: 'invoice', invoiceNumber: 'FIX-INVOICE', status: 'ISSUED', total: 100, paidTotal: 0, createdAt: new Date().toISOString(), encounterType: 'OPD', selfPayEncounter: { id: 'enc', fullName: 'Billing fixture', mrNumber: 'MR-BILL' } }];
    if (config.url === '/admissions') data = admissionActive ? [{ id: 'admission', admissionNumber: 'FIX-ADM', status: 'ACTIVE', selfPayEncounter: { id: 'enc', fullName: 'Clinical fixture', mrNumber: 'MR-ADM' }, admittedAt: new Date().toISOString() }] : [];
  }
  return { config, data: { data }, status: 200, statusText: 'OK', headers: {} };
};
function AuthProbe() { auth = useAuth(); return <span id="auth-user">{auth.currentUser?.id || 'anonymous'}</span>; }
function Reports() {
  const [departmentId, setDepartment] = useState('');
  return <GenericReportView title="Fixture report" subtitle="" filenamePrefix="fixture" icon={() => null}
    columns={[{ header: 'Label', cell: (row: any) => row.label }, { header: 'Paid', cell: (row: any) => String(row.salaryPaid) }]}
    rowKey={(row: any) => row.id} queryScope={{ departmentId }} onResetExtraFilters={() => setDepartment('')}
    extraFilters={<input id="department" value={departmentId} onChange={e => setDepartment(e.target.value)} />}
    fetchReport={({ signal }) => fetchStaffPayrollCommission({ departmentId }, signal)} />;
}
function input(selector: string, value: string) {
  const element = document.querySelector(selector) as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
}
function button(label: string) {
  const found = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === label);
  check(found, `Missing ${label} button`); found!.click();
}
(window as any).runFixture = async () => {
  const results: string[] = [];
  const root = createRoot(document.getElementById('root')!);
  const render = (child: React.ReactNode) => root.render(<QueryClientProvider client={queryClient}><AuthProvider><RouterProvider><ToastProvider><AuthProbe />{child}</ToastProvider></RouterProvider></AuthProvider></QueryClientProvider>);
  try {
    render(null); await until(() => Boolean(auth), 'AuthProvider ready'); await wait();
    check((await auth.login('front-desk', 'fixture', 'fixture')).success, 'Initial fixture login');
    await until(() => auth.currentUser?.id === 'fixture-user', 'initial login'); await wait();
    requests = []; render(<Reports />);
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('all')), 'initial report');
    const initial = requests.filter(r => r.includes('staff-payroll-commission')).length;
    amount = 2; button('Filter');
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('2')), 'same-filter fresh report');
    check(requests.filter(r => r.includes('staff-payroll-commission')).length === initial + 1, 'Apply must issue exactly one fresh read');
    input('#department', 'changed'); await wait(); amount = 3; button('Filter');
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('changed')), 'changed scope');
    button('Reset');
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('all')), 'reset filters');
    amount = 4; button('Reset');
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('4')), 'same-scope reset freshness');
    results.push('React report Apply/Reset, fresh values and filter scope');
    render(<PanelPatientSearchSection selectedPatient={null} onSelectPatient={() => {}} onClearPatient={() => {}} mode="PANEL" />);
    await wait(); input('input', 'old'); await until(() => Boolean(oldSearch), 'old search pending');
    input('input', 'new'); await until(() => document.body.textContent!.includes('new patient'), 'new search results');
    oldSearch!(); await wait(50);
    check(!document.body.textContent!.includes('old patient'), 'Old search replaced new patient');
    results.push('React patient search cancels old input and rejects reversed responses');
    const reportReads = requests.filter(r => r.includes('staff-payroll-commission')).length;
    render(<Reports />);
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('4')), 'warm report remount');
    check(requests.filter(r => r.includes('staff-payroll-commission')).length === reportReads, 'Warm navigation repeated a fresh report request');
    results.push('Warm React report remount reuses valid data with zero additional report requests');
    registryMode = true;
    await queryClient.invalidateQueries({ queryKey: queryKeys.patients.all() });
    render(<PatientRegistryView currentUser={auth.currentUser} />);
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('Recent patient 0')), 'Registry initial rows');
    (document.querySelector('button[title="Next Page"]') as HTMLButtonElement).click();
    await until(() => document.body.textContent!.includes('Page 2 of 3'), 'Registry second page');
    await queryClient.invalidateQueries({ queryKey: queryKeys.patients.all() }); await wait();
    check(document.body.textContent!.includes('Page 2 of 3'), 'Background refresh reset page');
    input('input[placeholder^="Search by MR"]', 'OLD-MR');
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('Older remote patient')), 'older self-pay visible in real Registry');
    check(document.body.textContent!.includes('Page 1 of 1'), 'Search did not reset pagination');
    registryName = 'Updated remote patient'; await api.patch('/patients/encounters/older', { fullName: registryName });
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes(registryName)), 'Registry active mutation refresh');
    results.push('Real PatientRegistry server search retrieves older patient, resets page, and updates after mutation');
    failRegistrySearch = true;
    await queryClient.invalidateQueries({ queryKey: queryKeys.patients.list({ selfPaySearch: 'OLD-MR' }) });
    await until(() => document.body.textContent!.includes('Registry search unavailable'), 'Registry search failure');
    failRegistrySearch = false; button('Retry');
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes(registryName)), 'Registry search Retry recovers');
    input('input[placeholder^="Search by MR"]', '');
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('Recent patient 0')), 'Registry clear restores page one');
    const sizeSelect = [...document.querySelectorAll('select')].find(select => [...select.options].some(option => option.value === '100'))!;
    sizeSelect.value = '25'; sizeSelect.dispatchEvent(new Event('change', { bubbles: true })); await wait();
    input('input[placeholder^="Search by MR"]', 'OLD-MR');
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes(registryName)), 'Registry search with selected page size');
    input('input[placeholder^="Search by MR"]', '');
    await until(() => document.querySelectorAll('tbody tr').length === 25, 'Registry preserves rows-per-page across filters');
    const registryReads = requests.filter(r => r === 'get /patients/encounters').length;
    render(null); await wait(); render(<PatientRegistryView currentUser={auth.currentUser} />);
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('Recent patient 0')), 'Registry warm remount');
    check(requests.filter(r => r === 'get /patients/encounters').length === registryReads, 'Warm registry made redundant request');
    results.push('Real PatientRegistry preserves page on refresh, clears filters, recovers errors and reuses warm data');
    render(null); await wait(); registryMode = false;
    operationalMode = true;
    render(<StockOverviewView />);
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes(stockName)), 'stock view');
    stockName = 'Changed stock'; await inventoryApiService.updateStockItem('item', { name: stockName });
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes(stockName)), 'active stock observer updates');
    const stockReads = requests.filter(r => r === 'get /inventory/items').length;
    render(null); await wait(); render(<StockOverviewView />);
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes(stockName)), 'stock warm view');
    check(requests.filter(r => r === 'get /inventory/items').length === stockReads, 'Warm stock view duplicated request');
    results.push('Real StockOverview receives mutation updates and reuses warm data');
    render(<ActiveAdmissionsView title="Fixture admissions" subtitle="" />);
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('Clinical fixture')), 'active admissions view');
    admissionActive = false; await dischargeAdmission('admission');
    await until(() => !document.querySelector('tbody')?.textContent?.includes('Clinical fixture'), 'discharged record removed from active view');
    results.push('Real ActiveAdmissions removes discharged patient after actual service invalidation');
    render(<HospitalInvoicesView />);
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('FIX-INVOICE')), 'hospital invoice view');
    const invoiceReads = requests.filter(r => r === 'get /invoices').length;
    render(null); await wait(); render(<HospitalInvoicesView />);
    await until(() => Boolean(document.querySelector('tbody')?.textContent?.includes('FIX-INVOICE')), 'warm invoice view');
    check(requests.filter(r => r === 'get /invoices').length === invoiceReads, 'Warm invoice view duplicated request');
    results.push('Real HospitalInvoices renders and reuses warm invoice data');
    const dashboardCases: Array<[string, React.ReactNode]> = [
      ['Super Admin', <SuperAdminDashboard />], ['Admin', <AdminDashboard />],
      ['Admission', <AdmissionDashboard />], ['Front Desk', <FrontDeskDashboard />], ['Inventory', <InventoryDashboard />],
    ];
    for (const [name, component] of dashboardCases) {
      render(component); await wait(60);
      await until(() => queryClient.isFetching() === 0 && Boolean(document.querySelector('h1,h2')), `${name} dashboard resolves`);
      check(!document.body.textContent!.includes('Loading live Front Desk operations'), `${name} dashboard still loading`);
      const start = requests.length;
      render(null); await wait(); render(component); await wait(60);
      await until(() => queryClient.isFetching() === 0, `${name} warm dashboard resolves`);
      const repeated = requests.slice(start).filter(request => request !== 'get /cash/balance-sheet');
      check(repeated.length === 0, `${name} warm dashboard duplicated: ${repeated.join(', ')}`);
      results.push(`${name} dashboard renders and warm remount avoids redundant reads (cash stays authoritative)`);
    }
    render(null); await wait(); operationalMode = false;
    const login = await auth.login('front-desk', 'fixture', 'fixture'); check(login.success, 'Fixture login failed');
    await until(() => auth.currentUser?.id === 'fixture-user', 'authenticated component'); await wait();
    const foreign = JSON.stringify({ userId: 'different-user', token: 'different-token', loginTime: 'new' });
    localStorage.setItem('css_hospital_active_session', foreign);
    window.dispatchEvent(new StorageEvent('storage', { key: 'css_hospital_active_session', newValue: foreign }));
    await until(() => !auth.currentUser, 'foreign session retirement');
    check(localStorage.getItem('css_hospital_active_session') === foreign, 'Retiring tab deleted newer session');
    results.push('AuthProvider cross-tab user switch clears UI without deleting new session');
    await auth.login('front-desk', 'fixture', 'fixture'); await until(() => !!auth.currentUser, 'second login'); await wait();
    window.dispatchEvent(new StorageEvent('storage', { key: null, newValue: null }));
    await until(() => !auth.currentUser, 'cross-tab storage clear');
    results.push('AuthProvider handles cross-tab storage.clear logout');
    return results;
  } catch (error) { throw new Error(String(error) + '\nDOM: ' + document.body.innerText + '\nRequests: ' + requests.join(', ')); } finally { root.unmount(); await queryClient.cancelQueries(); queryClient.clear(); }
};
