import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError } from './api';

export const Logo = () => (
  <svg viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="8" fill="#39B3AA" /><rect x="8" y="10" width="6" height="14" rx="1.5" fill="#fff" />
    <rect x="18" y="15" width="6" height="9" rx="1.5" fill="#fff" opacity=".75" /><path d="M6 10h20" stroke="#fff" strokeWidth="1.6" strokeDasharray="2.5 2.5" />
  </svg>
);

export const Badge = ({ value }: { value: string | null | undefined }) => <span className={`badge ${value ?? ''}`}>{value === 'NotAvailable' ? 'Not available' : (value ?? '—')}</span>;

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return <div className="state" role="status"><div className="spinner" />{label}</div>;
}
export const Empty = ({ children }: { children: ReactNode }) => <div className="state">{children}</div>;
export const ErrorBox = ({ error, onRetry }: { error: unknown; onRetry?: () => void }) => (
  <div className="alert error" role="alert">
    {error instanceof Error ? error.message : 'Something went wrong.'}
    {onRetry && <> <button className="btn sm" onClick={onRetry}>Retry</button></>}
  </div>
);

/** Loads data with loading / error / reload handling. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn); fnRef.current = fn;
  useEffect(() => {
    let live = true;
    setLoading(true); setError(null);
    fnRef.current().then(d => { if (live) setData(d); }).catch(e => { if (live) setError(e); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, loading, reload: useCallback(() => setTick(t => t + 1), []) };
}

export function Async<T>({ state, children, empty }: { state: ReturnType<typeof useAsync<T>>; children: (d: T) => ReactNode; empty?: (d: T) => boolean | ReactNode }) {
  if (state.loading && !state.data) return <Spinner />;
  if (state.error) return <ErrorBox error={state.error} onRetry={state.reload} />;
  if (!state.data) return null;
  if (empty) { const e = empty(state.data); if (e) return <Empty>{typeof e === 'boolean' ? 'Nothing here yet.' : e}</Empty>; }
  return <>{children(state.data)}</>;
}

// ---- toasts
const ToastCtx = createContext<(msg: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string }[]>([]);
  const push = useCallback((msg: string) => {
    const id = Date.now() + Math.random();
    setItems(i => [...i, { id, msg }]);
    setTimeout(() => setItems(i => i.filter(x => x.id !== id)), 4000);
  }, []);
  return <ToastCtx.Provider value={push}>{children}<div className="toasts" aria-live="polite">{items.map(t => <div key={t.id} className="toast">{t.msg}</div>)}</div></ToastCtx.Provider>;
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="row spread"><h2>{title}</h2><button className="btn sm" onClick={onClose} aria-label="Close">✕</button></div>
        {children}
      </div>
    </div>
  );
}

/** Confirmation for destructive / sensitive actions. */
export function useConfirm() {
  const [state, setState] = useState<{ msg: string; run: () => void } | null>(null);
  const ask = (msg: string, run: () => void) => setState({ msg, run });
  const node = state && (
    <Modal title="Please confirm" onClose={() => setState(null)}>
      <p>{state.msg}</p>
      <div className="row"><button className="btn danger" onClick={() => { const r = state.run; setState(null); r(); }}>Confirm</button><button className="btn" onClick={() => setState(null)}>Cancel</button></div>
    </Modal>
  );
  return { ask, node };
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  // The hint sits outside the <label> so it does not become part of the control's accessible name.
  return <div><label className="field"><span>{label}</span>{children}</label>{hint && <div className="hint">{hint}</div>}</div>;
}

/** Runs an async action, surfacing errors inline. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true); setError(null);
    try { return await fn(); }
    catch (e) { setError(e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  };
  return { busy, error, run, setError };
}

export const fmtDate = (s?: string | null) => (s ? new Date(s).toLocaleString() : '—');
export const fmtDay = (s?: string | null) => (s ? new Date(s).toLocaleDateString() : '—');
export const fmtNum = (n: number | null | undefined, d = 4) => (n === null || n === undefined ? '—' : n.toFixed(d).replace(/0+$/, '').replace(/\.$/, ''));
export const fmtBytes = (n: number) => (n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export const money = (n: number, cur: string) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n);
