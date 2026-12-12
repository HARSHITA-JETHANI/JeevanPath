import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';

// One shared Socket.IO connection (same origin; Vite proxies /socket.io in development). The httpOnly session
// cookie is sent automatically, so drivers/hospital staff join their rooms on connect. Sockets only announce
// "something changed" - pages then reload the real data through the REST API.
let socket = null;

export function getSocket() {
  socket ??= io({ path: '/socket.io', withCredentials: true, transports: ['websocket', 'polling'] });
  return socket;
}

/** Reconnect after login/logout so the server re-reads the session cookie and puts us in the right room. */
export function reconnectSocket() {
  const s = getSocket();
  s.disconnect();
  s.connect();
}

/**
 * Calls onEvent(payload) for each named event while mounted. `onConnect` also runs on every (re)connect,
 * which is when a page should resubscribe and reload (it may have missed events while disconnected).
 */
export function useSocketEvents(events, onEvent, onConnect) {
  const handlerRef = useRef(onEvent);
  const connectRef = useRef(onConnect);
  handlerRef.current = onEvent;
  connectRef.current = onConnect;
  const key = events.join('|');

  useEffect(() => {
    const s = getSocket();
    const listeners = key.split('|').map((name) => {
      const listener = (payload) => handlerRef.current?.(name, payload);
      s.on(name, listener);
      return [name, listener];
    });
    const handleConnect = () => connectRef.current?.(s);
    s.on('connect', handleConnect);
    if (s.connected) handleConnect();
    return () => {
      listeners.forEach(([name, listener]) => s.off(name, listener));
      s.off('connect', handleConnect);
    };
  }, [key]);
}
