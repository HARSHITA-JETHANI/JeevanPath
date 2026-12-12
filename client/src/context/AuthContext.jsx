import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as authApi from '../api/auth.js';
import { reconnectSocket } from '../realtime/socket.js';

// Holds the logged-in staff profile: { user, ambulance, hospital } or null.
// The session itself lives in an httpOnly cookie that JavaScript cannot read, so on page load we ask
// the server (/api/auth/me) whether we are logged in.
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [profile, setProfile] = useState(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    authApi
      .fetchMe()
      .then((data) => active && setProfile(data))
      .catch(() => active && setProfile(null))
      .finally(() => active && setChecking(false));
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await authApi.login(email, password);
    setProfile(data);
    reconnectSocket(); // join the driver/hospital room with the new session cookie
    return data;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setProfile(null);
      reconnectSocket(); // leave the staff room
    }
  }, []);

  const value = useMemo(() => ({ profile, checking, login, logout }), [profile, checking, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
