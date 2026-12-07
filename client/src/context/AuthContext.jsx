import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  authApi,
  clearStoredSession,
  getStoredSession,
  saveStoredSession,
  setUnauthorizedHandler,
} from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const navigate = useNavigate();

  const initial = getStoredSession();
  const isInitiallyExpired = Boolean(initial.token && initial.expiresAt && Date.now() >= initial.expiresAt);

  if (isInitiallyExpired) {
    clearStoredSession();
  }

  const [token, setToken] = useState(() => (isInitiallyExpired ? null : initial.token));
  const [expiresAt, setExpiresAt] = useState(() => (isInitiallyExpired ? null : initial.expiresAt));
  const [user, setUser] = useState(() => (isInitiallyExpired ? null : initial.user));
  const [loading, setLoading] = useState(() => Boolean(!isInitiallyExpired && initial.token));
  const [sessionRemainingSeconds, setSessionRemainingSeconds] = useState(() => {
    if (isInitiallyExpired || !initial.expiresAt) return 0;
    return Math.max(0, Math.ceil((initial.expiresAt - Date.now()) / 1000));
  });

  const handleSessionExpired = useCallback(
    (expired = true) => {
      clearStoredSession();
      setToken(null);
      setExpiresAt(null);
      setUser(null);
      setSessionRemainingSeconds(0);
      navigate(expired ? '/login?expired=1' : '/login', { replace: true });
    },
    [navigate]
  );

  useEffect(() => {
    setUnauthorizedHandler(handleSessionExpired);
    return () => setUnauthorizedHandler(null);
  }, [handleSessionExpired]);

  // Verify existing session on startup
  useEffect(() => {
    let active = true;
    async function verifyExistingSession() {
      if (!token) {
        setLoading(false);
        return;
      }
      if (expiresAt && Date.now() >= expiresAt) {
        handleSessionExpired(true);
        setLoading(false);
        return;
      }
      try {
        const res = await authApi.me();
        if (!active) return;
        setUser(res.user);
        if (res.expiresAt) {
          setExpiresAt(res.expiresAt);
          saveStoredSession({ token, expiresAt: res.expiresAt, user: res.user });
        } else {
          saveStoredSession({ user: res.user });
        }
      } catch {
        // 401 handled via unauthorizedHandler
      } finally {
        if (active) setLoading(false);
      }
    }
    verifyExistingSession();
    return () => {
      active = false;
    };
  }, [token]);

  // Live 1-second session countdown + auto-redirect when 10-minute JWT expires
  useEffect(() => {
    if (!token || !expiresAt) {
      setSessionRemainingSeconds(0);
      return;
    }

    const updateRemaining = () => {
      const remainingMs = expiresAt - Date.now();
      if (remainingMs <= 0) {
        handleSessionExpired(true);
        return false;
      }
      setSessionRemainingSeconds(Math.ceil(remainingMs / 1000));
      return true;
    };

    if (!updateRemaining()) return;

    const intervalId = setInterval(updateRemaining, 1000);
    return () => clearInterval(intervalId);
  }, [token, expiresAt, handleSessionExpired]);

  const applyAuthSuccess = useCallback((data) => {
    saveStoredSession({
      token: data.token,
      expiresAt: data.expiresAt,
      user: data.user,
    });
    setToken(data.token);
    setExpiresAt(data.expiresAt);
    setUser(data.user);
    if (data.expiresAt) {
      setSessionRemainingSeconds(Math.max(0, Math.ceil((data.expiresAt - Date.now()) / 1000)));
    }
  }, []);

  const login = useCallback(
    async (email, password) => {
      const data = await authApi.login({ email, password });
      applyAuthSuccess(data);
      return data;
    },
    [applyAuthSuccess]
  );

  const register = useCallback(
    async (name, email, password) => {
      const data = await authApi.register({ name, email, password });
      applyAuthSuccess(data);
      return data;
    },
    [applyAuthSuccess]
  );

  const logout = useCallback(() => {
    clearStoredSession();
    setToken(null);
    setExpiresAt(null);
    setUser(null);
    setSessionRemainingSeconds(0);
    navigate('/login', { replace: true });
  }, [navigate]);

  const refreshUser = useCallback(async () => {
    const res = await authApi.me();
    setUser(res.user);
    saveStoredSession({ user: res.user });
    return res.user;
  }, []);

  const updatePinStatus = useCallback((pinStatus) => {
    setUser((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, ...pinStatus };
      saveStoredSession({ user: updated });
      return updated;
    });
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        expiresAt,
        sessionRemainingSeconds,
        loading,
        isAuthenticated: Boolean(token && user),
        login,
        register,
        logout,
        refreshUser,
        updatePinStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
