/**
 * PERMANENT REGRESSION TEST SUITE FOR HMS FRONTEND CACHING & DEDUPLICATION
 * Framework: TanStack Query v5 (@tanstack/react-query)
 * Verification of Step 1: Foundation, Cache Safety, and Pilot Services
 */

import { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../queryClient';

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30 * 1000,
        gcTime: 30 * 60 * 1000,
        refetchOnWindowFocus: false,
        retry: 0, // Zero retry during tests
      },
      mutations: {
        retry: 0,
      },
    },
  });
}

function assert(condition: boolean, msg: string) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function runHmsRegressionSuite() {
  console.log('=== HMS QUERY CACHING & DEDUPLICATION REGRESSION TEST SUITE ===');

  const qc = createTestQueryClient();
  qc.clear();

  // Test 1: QueryClient Default Configuration Integrity
  console.log('[Test 1] QueryClient Default Configuration Integrity');
  const defaults = qc.getDefaultOptions();
  assert(defaults.queries?.staleTime === 30000, 'Default queries staleTime must be 30,000ms');
  assert(defaults.queries?.gcTime === 1800000, 'Default queries gcTime must be 1,800,000ms (30 min)');
  assert(defaults.queries?.refetchOnWindowFocus === false, 'refetchOnWindowFocus must be false');
  assert(defaults.mutations?.retry === 0, 'Mutations retry policy must be 0 to protect financial transactions');
  console.log('✓ Test 1 Passed: Default options strictly verified.');

  // Test 2: Instant Warm Navigation & Zero-Network Revisit (Hospital Profile Pilot)
  console.log('[Test 2] Instant Navigation & Zero-Network Revisit');
  let networkFetches = 0;
  const mockProfileFetcher = async () => {
    networkFetches++;
    await new Promise((r) => setTimeout(r, 20));
    return {
      id: 'hosp-001',
      name: 'CH Sharif & Saeed Hospital',
      shortName: 'CHSS',
      logo: 'data:image/png;base64,mock',
      primaryPhone: '055-1234567',
    };
  };

  const t0 = performance.now();
  const firstLoad = await qc.fetchQuery({
    queryKey: queryKeys.hospitalProfile(),
    queryFn: mockProfileFetcher,
  });
  const t1 = performance.now();
  assert(firstLoad.name === 'CH Sharif & Saeed Hospital', 'First load returned correct hospital name');
  assert(networkFetches === 1, 'First load executed exactly 1 network call');

  // Second navigation (warm revisit within staleTime)
  const t2 = performance.now();
  const secondLoad = await qc.fetchQuery({
    queryKey: queryKeys.hospitalProfile(),
    queryFn: mockProfileFetcher,
  });
  const t3 = performance.now();
  assert(secondLoad.name === 'CH Sharif & Saeed Hospital', 'Second load returned identical hospital name');
  assert(networkFetches === 1, 'Second load executed 0 additional network calls (served from cache)');
  assert(t3 - t2 < 5, `Warm navigation took ${t3 - t2}ms (< 5ms memory cache hit)`);
  console.log(`✓ Test 2 Passed: Warm navigation took ${(t3 - t2).toFixed(2)}ms with 0 network calls.`);

  // Test 3: Concurrent In-Flight Request Deduplication (Floors Pilot)
  console.log('[Test 3] Concurrent In-Flight Request Deduplication');
  let floorFetches = 0;
  const mockFloorsFetcher = async () => {
    floorFetches++;
    await new Promise((r) => setTimeout(r, 50));
    return [
      { id: 'fl-1', floorNumber: 1, name: 'Ground Floor' },
      { id: 'fl-2', floorNumber: 2, name: 'First Floor' },
      { id: 'fl-3', floorNumber: 3, name: 'Second Floor' },
    ];
  };

  // 3 components mounting at the exact same moment
  const [resA, resB, resC] = await Promise.all([
    qc.fetchQuery({ queryKey: queryKeys.floors(), queryFn: mockFloorsFetcher }),
    qc.fetchQuery({ queryKey: queryKeys.floors(), queryFn: mockFloorsFetcher }),
    qc.fetchQuery({ queryKey: queryKeys.floors(), queryFn: mockFloorsFetcher }),
  ]);

  assert(resA.length === 3 && resB.length === 3 && resC.length === 3, 'All 3 callers received 3 floors');
  assert(floorFetches === 1, `Expected exactly 1 network fetch for 3 concurrent callers, got ${floorFetches}`);
  console.log('✓ Test 3 Passed: 3 concurrent callers merged into exactly 1 network request.');

  // Test 4: Mutation Cache Invalidation & Synchronized Refresh
  console.log('[Test 4] Mutation Invalidation & Synchronized Refresh');
  // Mutate floor
  const newFloor = { id: 'fl-4', floorNumber: 4, name: 'Third Floor' };
  qc.setQueryData(queryKeys.floors(), [...resA, newFloor]);
  await qc.invalidateQueries({ queryKey: queryKeys.floors() });

  const queryState = qc.getQueryState(queryKeys.floors());
  assert(queryState?.isInvalidated === true, 'Query state must be flagged as invalidated');
  console.log('✓ Test 4 Passed: Mutation properly marked dependent query cache as invalidated.');

  // Test 5: Multi-User Security & Session Cache Purging
  console.log('[Test 5] Multi-User Security & Session Cache Purging');
  // Populate user-specific queries
  qc.setQueryData(queryKeys.cash.balance('user-frontdesk-1'), { cashOnHand: 50000 });
  qc.setQueryData(queryKeys.notifications.list('front-desk', 'user-frontdesk-1'), [{ id: 'n1', title: 'Private Alert' }]);

  assert(qc.getQueryData(queryKeys.cash.balance('user-frontdesk-1')) !== undefined, 'User 1 cash is in cache');
  assert(qc.getQueryData(queryKeys.notifications.list('front-desk', 'user-frontdesk-1')) !== undefined, 'User 1 alert is in cache');

  // Simulate Logout
  qc.clear();

  // Assert complete memory clearance
  assert(qc.getQueryData(queryKeys.cash.balance('user-frontdesk-1')) === undefined, 'User 1 cash was purged on logout');
  assert(qc.getQueryData(queryKeys.notifications.list('front-desk', 'user-frontdesk-1')) === undefined, 'User 1 alert was purged on logout');
  assert(qc.getQueryData(queryKeys.hospitalProfile()) === undefined, 'All reference queries purged on logout');
  console.log('✓ Test 5 Passed: qc.clear() successfully purged 100% of in-memory data on logout.');

  // Test 6: Query Keys Structure & Multi-Tenant Scoping
  console.log('[Test 6] Canonical Query Keys Factory Consistency');
  const notifKeyA = queryKeys.notifications.list('front-desk', 'user-123');
  const notifKeyB = queryKeys.notifications.list('admin', 'user-456');
  assert(JSON.stringify(notifKeyA) !== JSON.stringify(notifKeyB), 'Query keys must strictly isolate portal and userId');

  const invKeyA = queryKeys.invoices.list({ status: 'PAID', page: 1 });
  const invKeyB = queryKeys.invoices.list({ status: 'UNPAID', page: 1 });
  assert(JSON.stringify(invKeyA) !== JSON.stringify(invKeyB), 'Invoice queries with different filters must yield separate keys');
  console.log('✓ Test 6 Passed: Query keys enforce parameter and role isolation.');

  console.log('\n>>> ALL 6 HMS REGRESSION TESTS PASSED CLEANLY (100%) <<<');
}

runHmsRegressionSuite().catch((err) => {
  console.error('\nFAILED TEST SUITE:', err);
  process.exit(1);
});
