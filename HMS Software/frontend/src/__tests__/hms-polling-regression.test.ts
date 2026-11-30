import { test, after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
// Query core chooses browser timer behavior at module initialization.
const host = Object.assign(new EventTarget(), { location: { hostname: 'localhost' } });
Object.defineProperty(globalThis, 'window', { configurable: true, value: host });
let visible = true;
Object.defineProperty(globalThis, 'document', { configurable: true, value: { get visibilityState() { return visible ? 'visible' : 'hidden'; } } });
const { QueryObserver, focusManager } = await import('@tanstack/react-query');
const { queryClient } = await import('../queryClient');
const { notificationQueryOptions } = await import('../services/notificationService');
const { fetchInvoicesOptions } = await import('../services/invoiceService');
const { changeSession } = await import('../sessionScope');
const { default: api } = await import('../services/apiClient');
const original = api.defaults.adapter;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
let count = 0;
let handle: (config: any) => Promise<any>;
beforeEach(() => {
  visible = true; focusManager.setFocused(undefined);
  changeSession('poll-user', 'front-desk', true);
  queryClient.setDefaultOptions({ queries: { retry: false, gcTime: 60_000 } });
  queryClient.mount(); count = 0;
  handle = async () => [];
  api.defaults.adapter = async config => { count++; return { config, data: { data: await handle(config) }, headers: {}, status: 200, statusText: 'OK' }; };
});
afterEach(async () => { await queryClient.cancelQueries(); queryClient.clear(); queryClient.unmount(); });
after(() => { api.defaults.adapter = original; });
test('production notification query pauses hidden, refreshes on visibility return, cleans up on unmount', async () => {
  const options = notificationQueryOptions('front-desk', 'poll-user');
  assert.equal(options.refetchInterval, 5000);
  const observer = new QueryObserver(queryClient, { ...options, refetchInterval: 20 });
  const stop = observer.subscribe(() => {});
  try {
    await observer.refetch();
    visible = false; host.dispatchEvent(new Event('visibilitychange'));
    const hiddenStart = count; await sleep(70); assert.equal(count, hiddenStart);
    visible = true; host.dispatchEvent(new Event('visibilitychange'));
    await sleep(10); assert.ok(count > hiddenStart);
    stop(); observer.destroy(); const stopped = count; await sleep(60); assert.equal(count, stopped);
  } finally { stop(); observer.destroy(); }
});
test('slow notification reads never overlap and a failed read recovers on the next poll', async () => {
  let active = 0, maximum = 0, fail = true;
  handle = async () => { active++; maximum = Math.max(maximum, active); await sleep(35); active--; if (fail) { fail = false; throw new Error('timeout fixture'); } return [{ id: 'recovered', createdAt: new Date().toISOString() }]; };
  const observer = new QueryObserver(queryClient, { ...notificationQueryOptions('front-desk', 'poll-user'), refetchInterval: 15 });
  const stop = observer.subscribe(() => {});
  try { await sleep(140); assert.equal(maximum, 1); assert.equal(observer.getCurrentResult().data?.[0].id, 'recovered'); }
  finally { stop(); observer.destroy(); }
});
test('changed invoice filters cancel the old request; reversed responses cannot replace current rows', async () => {
  const pending = new Map<string, { finish: (rows: any[]) => void; signal: AbortSignal }>();
  handle = c => new Promise(resolve => pending.set(c.params.search, { finish: resolve, signal: c.signal }));
  const observer = new QueryObserver(queryClient, fetchInvoicesOptions({ search: 'old' }));
  const stop = observer.subscribe(() => {});
  try {
    await sleep(0); observer.setOptions(fetchInvoicesOptions({ search: 'new' })); await sleep(0);
    assert.equal(pending.get('old')?.signal.aborted, true);
    pending.get('new')!.finish([{ id: 'new', invoiceNumber: 'NEW' }]); await sleep(0);
    pending.get('old')!.finish([{ id: 'old', invoiceNumber: 'OLD' }]); await sleep(0);
    assert.equal(observer.getCurrentResult().data?.[0].id, 'new');
  } finally { stop(); observer.destroy(); }
});
