// In-process timers for the driver's 2-minute answer window. No job queue: the deadline itself is stored in
// MongoDB (currentRequest.expiresAt) and is what accept() checks. A timer only makes expiry happen promptly;
// after a restart, dispatchService.recoverDispatch() rebuilds them from the database.

const timers = new Map(); // emergencyId (string) -> Timeout

/** Calls onExpire() at `expiresAt` (or immediately if already past). Replaces any timer for this emergency. */
export function armTimer(emergencyId, expiresAt, onExpire) {
  clearTimer(emergencyId);
  const delay = Math.max(0, new Date(expiresAt).getTime() - Date.now());
  const timer = setTimeout(() => {
    timers.delete(String(emergencyId));
    onExpire();
  }, delay);
  timer.unref?.(); // never keeps the process (or a test run) alive
  timers.set(String(emergencyId), timer);
}

export function clearTimer(emergencyId) {
  const key = String(emergencyId);
  const timer = timers.get(key);
  if (timer) clearTimeout(timer);
  timers.delete(key);
}

export function clearAllTimers() {
  for (const timer of timers.values()) clearTimeout(timer);
  timers.clear();
}

export const hasTimer = (emergencyId) => timers.has(String(emergencyId));
