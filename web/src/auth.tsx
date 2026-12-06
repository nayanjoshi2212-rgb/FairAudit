import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, hasToken, setToken, type User } from './api';

export type LoginResult = { user: User } | { mfaTicket: string };

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  completeMfa: (ticket: string, code: string, isRecovery: boolean) => Promise<User>;
  /** Adopt a fresh token (after password change) and reload the profile. */
  adoptToken: (token: string) => Promise<void>;
  refresh: () => Promise<void>;
  logout: () => void;
}
const Ctx = createContext<AuthState>(null!);
export const useAuth = () => useContext(Ctx);

export const homeFor = (u: User) => (u.role === 'SuperAdmin' ? '/admin' : u.role === 'Analyst' ? '/analyst' : '/portal');

interface Session { token: string; user: User }

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(hasToken());

  useEffect(() => {
    if (!hasToken()) return;
    api.get<User>('/api/auth/me').then(setUser).catch(() => setToken(null)).finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    const h = () => setUser(null);
    window.addEventListener('fa-unauthorized', h);
    return () => window.removeEventListener('fa-unauthorized', h);
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<LoginResult> => {
    const r = await api.post<Partial<Session> & { mfaRequired?: boolean; ticket?: string }>('/api/auth/login', { email, password });
    if (r.mfaRequired && r.ticket) return { mfaTicket: r.ticket };
    setToken(r.token!); setUser(r.user!);
    return { user: r.user! };
  }, []);

  const completeMfa = useCallback(async (ticket: string, code: string, isRecovery: boolean) => {
    const r = await api.post<Session>('/api/auth/mfa/verify', isRecovery ? { ticket, recoveryCode: code } : { ticket, code });
    setToken(r.token); setUser(r.user);
    return r.user;
  }, []);

  const refresh = useCallback(async () => { setUser(await api.get<User>('/api/auth/me')); }, []);
  const adoptToken = useCallback(async (token: string) => { setToken(token); setUser(await api.get<User>('/api/auth/me')); }, []);
  const logout = useCallback(() => { setToken(null); setUser(null); }, []);

  return <Ctx.Provider value={{ user, loading, login, completeMfa, adoptToken, refresh, logout }}>{children}</Ctx.Provider>;
}
