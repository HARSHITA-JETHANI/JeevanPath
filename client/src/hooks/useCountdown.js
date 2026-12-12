import { useEffect, useState } from 'react';

/**
 * Seconds left until `expiresAt`, using the SERVER's clock: `serverNow` (from the same API response) tells us
 * how far this device's clock is off, so a wrong phone clock cannot show a wrong countdown.
 */
export function useCountdown(expiresAt, serverNow) {
  const [offsetMs] = useState(() => (serverNow ? new Date(serverNow).getTime() - Date.now() : 0));
  const target = expiresAt ? new Date(expiresAt).getTime() : null;
  const compute = () => (target == null ? null : Math.max(0, Math.ceil((target - (Date.now() + offsetMs)) / 1000)));
  const [secondsLeft, setSecondsLeft] = useState(compute);

  useEffect(() => {
    if (target == null) return undefined;
    setSecondsLeft(compute());
    const id = setInterval(() => setSecondsLeft(compute()), 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, offsetMs]);

  return secondsLeft;
}

export const formatCountdown = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
