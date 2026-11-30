// Session identity is not an authorization decision; the backend remains authoritative.
export interface SessionScope { userId: string; portal: string; generation: number }
function restoredScope(): SessionScope {
  try {
    const saved = JSON.parse(localStorage.getItem('css_hospital_active_session') || 'null');
    return { userId: saved?.userId || saved?.user?.id || 'anonymous', portal: saved?.selectedPortal || saved?.portal || 'public', generation: 0 };
  } catch { return { userId: 'anonymous', portal: 'public', generation: 0 }; }
}
let scope = restoredScope();
let controller = new AbortController();
const resets = new Set<() => void>();
export const getSessionScope = () => scope;
export const getSessionSignal = () => controller.signal;
export function onSessionReset(reset: () => void) { resets.add(reset); return () => { resets.delete(reset); }; }
export function changeSession(userId = 'anonymous', portal = 'public', force = false) {
  if (!force && scope.userId === userId && scope.portal === portal) return;
  controller.abort();
  scope = { userId, portal, generation: scope.generation + 1 };
  controller = new AbortController();
  resets.forEach(reset => reset());
}
export const endSession = () => changeSession('anonymous', 'public', true);
export function scopedKey<T extends readonly unknown[]>(parts: T) {
  return ['session', scope.userId, scope.portal, scope.generation, ...parts] as const;
}

/** A storage event must retire this tab without deleting another tab's new session. */
export function isForeignSession(value: string | null, userId: string, loginTime?: string): boolean {
  try {
    const saved = value ? JSON.parse(value) : null;
    if (!saved || (saved.userId || saved.user?.id) !== userId) return true;
    return Boolean(loginTime && saved.loginTime && loginTime !== saved.loginTime);
  } catch { return true; }
}
