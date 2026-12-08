import { createContext, useState, useCallback, ReactNode, useEffect } from 'react';
import { apiFetch, getSessionId, setSessionId, clearSessionId } from '../lib/api';

interface AuthContextType {
  userId: number | null;
  workspaceId: number | null;
  workspaceType: 'personal' | 'business' | null;
  availableWorkspaces: number[];
  email?: string;
  sessionId?: string;
  isAuthenticated: boolean;
  isInitializing: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, timezone?: string) => Promise<void>;
  logout: () => Promise<void>;
  switchWorkspace: (workspaceId: number) => Promise<void>;
  refreshSession: () => Promise<void>;
  error: string | null;
}

export const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [userId, setUserId] = useState<number | null>(null);
  const [workspaceId, setWorkspaceId] = useState<number | null>(null);
  const [workspaceType, setWorkspaceType] = useState<'personal' | 'business' | null>(null);
  const [availableWorkspaces, setAvailableWorkspaces] = useState<number[]>([]);
  const [email, setEmail] = useState<string>();
  const [sessionId, setSessionIdState] = useState<string>();
  const [error, setError] = useState<string | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);

  const refreshSession = useCallback(async () => {
    const existingSessionId = getSessionId();
    if (!existingSessionId) return;

    try {
      const res = await apiFetch('/api/auth/session');
      if (res.ok) {
        const data = await res.json();
        setUserId(data.data.userId);
        setWorkspaceId(data.data.workspaceId);
        setWorkspaceType(data.data.workspaceType ?? null);
        if (data.data.workspaceId != null) {
          sessionStorage.setItem('workspaceId', String(data.data.workspaceId));
        }
        setAvailableWorkspaces(data.data.availableWorkspaces || []);
        setSessionIdState(data.data.sessionId || existingSessionId);
      } else {
        clearSessionId();
      }
    } catch (err) {
      console.error('Failed to refresh session', err);
    }
  }, []);

  // Restore session on app load (page refresh / reopened browser)
  useEffect(() => {
    const restoreSession = async () => {
      await refreshSession();
      setIsInitializing(false);
    };

    restoreSession();
  }, [refreshSession]);

  // Keep sessionStorage.workspaceId in sync with context state. Several
  // pages (Invoices, Bills, Banking, FinancialReports, TaxManagement, Import)
  // read the active workspace from sessionStorage directly, so this must
  // always reflect the current `workspaceId`, not just be set by the
  // switcher component.
  useEffect(() => {
    if (workspaceId !== null) {
      sessionStorage.setItem('workspaceId', String(workspaceId));
    } else {
      sessionStorage.removeItem('workspaceId');
    }
  }, [workspaceId]);

  const login = useCallback(async (email: string, password: string) => {
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error?.message || 'Login failed');
      }

      const data = await res.json();
      const newSessionId = data.data.sessionId || crypto.randomUUID();

      setUserId(data.data.userId);
      setWorkspaceId(data.data.workspaceId);
      setWorkspaceType(data.data.workspaceType ?? null);
      if (data.data.workspaceId != null) {
        sessionStorage.setItem('workspaceId', String(data.data.workspaceId));
      }
      setAvailableWorkspaces(data.data.availableWorkspaces || []);
      setEmail(email);
      setSessionIdState(newSessionId);
      setError(null);

      // Store session for subsequent authenticated requests
      setSessionId(newSessionId);
      localStorage.setItem(`workspace_${data.data.userId}`, data.data.workspaceId);
    } catch (err) {
      setError((err as Error).message);
      throw err;
    }
  }, []);

  const register = useCallback(async (email: string, password: string, timezone?: string) => {
    try {
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ email, password, timezone }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error?.message || 'Registration failed');
      }

      const data = await res.json();
      const newSessionId = data.data.sessionId || crypto.randomUUID();

      setUserId(data.data.userId);
      setWorkspaceId(data.data.workspaceId);
      setWorkspaceType(data.data.workspaceType ?? null);
      if (data.data.workspaceId != null) {
        sessionStorage.setItem('workspaceId', String(data.data.workspaceId));
      }
      setAvailableWorkspaces(data.data.availableWorkspaces || []);
      setEmail(email);
      setSessionIdState(newSessionId);
      setError(null);

      setSessionId(newSessionId);
      localStorage.setItem(`workspace_${data.data.userId}`, data.data.workspaceId);
    } catch (err) {
      setError((err as Error).message);
      throw err;
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      console.error(err);
    } finally {
      clearSessionId();
      sessionStorage.removeItem('workspaceId');
      setUserId(null);
      setWorkspaceId(null);
      setWorkspaceType(null);
      setAvailableWorkspaces([]);
      setEmail(undefined);
      setSessionIdState(undefined);
      setError(null);
    }
  }, []);

  const switchWorkspace = useCallback(async (newWorkspaceId: number) => {
    try {
      const res = await apiFetch(`/api/workspaces/${newWorkspaceId}/switch`, {
        method: 'POST',
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error?.message || 'Failed to switch workspace');
      }

      const data = await res.json();
      sessionStorage.setItem('workspaceId', String(newWorkspaceId));
      setWorkspaceId(newWorkspaceId);
      setWorkspaceType(data.data?.workspaceType ?? null);
      if (userId) {
        localStorage.setItem(`workspace_${userId}`, String(newWorkspaceId));
      }
    } catch (err) {
      setError((err as Error).message);
      throw err;
    }
  }, [userId]);

  return (
    <AuthContext.Provider
      value={{
        userId,
        workspaceId,
        workspaceType,
        availableWorkspaces,
        email,
        sessionId,
        isAuthenticated: !!userId,
        isInitializing,
        login,
        register,
        logout,
        switchWorkspace,
        refreshSession,
        error,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
