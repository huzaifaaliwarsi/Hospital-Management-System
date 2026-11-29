import { queryClient } from './queryClient';
import { scopedKey } from './sessionScope';

// Domain dependencies apply to every successful write through apiClient, including
// legacy callers. No global invalidation and no retries of financial writes.
const dependencies: Array<[RegExp, string[][]]> = [
  [/^\/devices\/biometric\/reprocess$/, [['attendance'], ['payroll'], ['reports'], ['dashboard']]],
  [/^\/setup\/departments(?:\/|$)/, [['staff'], ['reports'], ['dashboard']]],
  [/^\/setup\/services-rates(?:\/|$)/, [['reports'], ['dashboard']]],
  [/^\/setup\/shifts(?:\/|$)/, [['staff'], ['payroll'], ['dashboard']]],
  [/^\/setup\/outsourced-providers(?:\/|$)/, [['provider-settlements'], ['reports'], ['dashboard']]],
  [/^\/setup\/high-cost-medicine-policy$/, [['admissions'], ['pharmacy-bridge']]],
  [/^\/attendance(?:\/|$)/, [['attendance'], ['payroll'], ['reports'], ['dashboard']]],
  [/^\/portal-users(?:\/|$)/, [['staff'], ['setup', 'admin-users']]],
  [/^\/staff(?:\/|$)/, [['staff'], ['payroll'], ['reports'], ['dashboard']]],
  [/^\/setup\/corporate-panels(?:\/|$)/, [['panels'], ['patients'], ['panel-billing'], ['reports'], ['dashboard']]],
  [/^\/appointments(?:\/|$)/, [['appointments'], ['patients'], ['invoices'], ['cash'], ['reports'], ['dashboard']]],
  [/^\/notifications(?:\/|$)/, [['notifications']]],
  [/^\/patients(?:\/|$)/, [['patients'], ['admissions'], ['admission-billing'], ['invoices'], ['reports'], ['dashboard']]],
  [/^\/(?:admissions|admission-billing|admission-payment-requests|encounters)(?:\/|$)/, [['admissions'], ['admission-billing'], ['setup', 'wards'], ['patients'], ['invoices'], ['cash'], ['reports'], ['dashboard'], ['pharmacy-bridge']]],
  [/^\/invoices(?:\/|$)/, [['invoices'], ['admission-billing'], ['admissions'], ['cash'], ['reports'], ['dashboard'], ['panel-billing']]],
  [/^\/(?:cash|payments|refunds|expenses)(?:\/|$)/, [['cash'], ['expenses'], ['reports'], ['dashboard'], ['invoices'], ['admission-billing']]],
  [/^\/(?:pharmacy|pharmacy-bridge|pharmacy-settlements)(?:\/|$)/, [['pharmacy-bridge'], ['admissions'], ['admission-billing'], ['invoices'], ['cash'], ['reports'], ['dashboard']]],
  [/^\/inventory(?:\/|$)/, [['inventory'], ['expenses'], ['cash'], ['reports'], ['dashboard']]],
  [/^\/panel-billing(?:\/|$)/, [['panel-billing'], ['panels'], ['invoices'], ['admission-billing'], ['cash'], ['reports'], ['dashboard']]],
  [/^\/(?:payroll|commission)(?:\/|$)/, [['payroll'], ['commission'], ['cash'], ['reports'], ['dashboard']]],
  [/^\/setup\/provider-settlements(?:\/|$)/, [['outsourced-providers'], ['provider-settlements'], ['cash'], ['reports'], ['dashboard']]],
  [/^\/setup\/(?:wards-rooms-beds|wards|rooms|beds)(?:\/|$)/, [['setup', 'wards'], ['admissions'], ['reports'], ['dashboard']]],
];
export async function invalidateAfterMutation(method?: string, url = ''): Promise<void> {
  if (!['post', 'put', 'patch', 'delete'].includes((method || '').toLowerCase())) return;
  const path = url.split('?')[0].replace(/^.*\/api\/v1/, '');
  if (/\/(?:preview|search|verify)$/.test(path)) return;
  const targets = new Map<string, string[]>();
  for (const [route, domains] of dependencies) if (route.test(path)) {
    for (const domain of domains) targets.set(JSON.stringify(domain), domain);
  }
  const keys = [...targets.values()].map(domain => scopedKey(domain));
  await Promise.all(keys.map(queryKey => queryClient.cancelQueries({ queryKey })));
  await Promise.all(keys.map(queryKey => queryClient.invalidateQueries({ queryKey, refetchType: 'none' })));
  await queryClient.refetchQueries({
    type: 'active',
    predicate: query => keys.some(key => key.every((part, index) => query.queryKey[index] === part)),
  });
}
