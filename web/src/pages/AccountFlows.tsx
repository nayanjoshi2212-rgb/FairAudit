import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { homeFor, useAuth } from '../auth';
import { Field, Logo, useAction } from '../ui';

function Card({ title, children, onSubmit }: { title: string; children: ReactNode; onSubmit?: (e: FormEvent) => void }) {
  return (
    <div className="auth-wrap">
      <form className="card auth-card stack" onSubmit={onSubmit ?? (e => e.preventDefault())}>
        <Link to="/" className="brand"><Logo />FairAudit</Link>
        <h1>{title}</h1>
        {children}
      </form>
    </div>
  );
}

export function Login() {
  const { login, completeMfa } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [ticket, setTicket] = useState<string | null>(null);
  const [code, setCode] = useState(''); const [recovery, setRecovery] = useState(false);
  const { busy, error, run } = useAction();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ticket) {
      const r = await run(() => login(email, password));
      if (!r) return;
      if ('mfaTicket' in r) { setTicket(r.mfaTicket); setPassword(''); return; }
      nav(r.user.mustChangePassword ? `${homeFor(r.user)}/account` : homeFor(r.user));
    } else {
      const u = await run(() => completeMfa(ticket, code, recovery));
      if (u) nav(u.mustChangePassword ? `${homeFor(u)}/account` : homeFor(u));
    }
  };

  return (
    <Card title={ticket ? 'Two-step verification' : 'Sign in'} onSubmit={submit}>
      {error && <div className="alert error" role="alert">{error}</div>}
      {!ticket ? (<>
        <Field label="Email"><input type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <Field label="Password"><input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
        <button className="btn primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="small"><Link to="/forgot-password">Forgot your password?</Link></p>
        <p className="small muted">Accounts are created by invitation. Need access? <Link to="/contact?kind=GetStarted">Request it</Link>.</p>
      </>) : (<>
        <p className="muted">{recovery ? 'Enter one of your saved recovery codes. Each works once.' : 'Enter the 6-digit code from your authenticator app.'}</p>
        <Field label={recovery ? 'Recovery code' : 'Authentication code'}>
          <input required autoFocus autoComplete="one-time-code" inputMode={recovery ? 'text' : 'numeric'} value={code} onChange={e => setCode(e.target.value)} />
        </Field>
        <button className="btn primary" disabled={busy}>{busy ? 'Verifying…' : 'Verify'}</button>
        <button type="button" className="btn" onClick={() => { setRecovery(r => !r); setCode(''); }}>{recovery ? 'Use authenticator code' : 'Use a recovery code'}</button>
        <button type="button" className="btn" onClick={() => { setTicket(null); setCode(''); }}>Back</button>
      </>)}
    </Card>
  );
}

export function ForgotPassword() {
  const [email, setEmail] = useState(''); const [sent, setSent] = useState(false);
  const { busy, error, run } = useAction();
  const submit = async (e: FormEvent) => { e.preventDefault(); if ((await run(() => api.post('/api/auth/forgot-password', { email }))) !== undefined) setSent(true); };
  return (
    <Card title="Reset your password" onSubmit={submit}>
      {error && <div className="alert error" role="alert">{error}</div>}
      {sent ? <div className="alert ok" role="status">If an account exists for that address, a reset link has been sent. It expires in 60 minutes.</div> : (<>
        <p className="muted">Enter your account email and we’ll send a reset link.</p>
        <Field label="Email"><input type="email" required autoComplete="username" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
      </>)}
      <p className="small"><Link to="/login">Back to sign in</Link></p>
    </Card>
  );
}

/** Shared by reset-password and accept-invite: set a new password from an emailed one-time link. */
function SetPassword({ title, endpoint, doneText }: { title: string; endpoint: string; doneText: string }) {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [done, setDone] = useState(false);
  const { busy, error, run, setError } = useAction();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) { setError('The passwords do not match.'); return; }
    if ((await run(() => api.post(endpoint, { token, newPassword: pw }))) !== undefined) setDone(true);
  };
  if (!token) return <Card title={title}><div className="alert error">This link is missing its token. Open the link from your email again.</div></Card>;
  return (
    <Card title={title} onSubmit={submit}>
      {error && <div className="alert error" role="alert">{error}</div>}
      {done ? <><div className="alert ok" role="status">{doneText}</div><Link className="btn primary" to="/login">Sign in</Link></> : (<>
        <Field label="New password" hint="At least 10 characters, with letters and digits."><input type="password" required minLength={10} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
        <Field label="Confirm new password"><input type="password" required minLength={10} autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} /></Field>
        <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button>
      </>)}
    </Card>
  );
}
export const ResetPassword = () => <SetPassword title="Choose a new password" endpoint="/api/auth/reset-password" doneText="Your password has been reset and other sessions were signed out. If you use two-step verification you will still be asked for a code." />;
export const AcceptInvite = () => <SetPassword title="Welcome to FairAudit" endpoint="/api/auth/accept-invite" doneText="Your password is set and your email is verified." />;

export function VerifyEmail() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [state, setState] = useState<'working' | 'ok' | 'bad'>('working');
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return; started.current = true; // tokens are single-use: send once even under StrictMode
    api.post('/api/auth/verify-email', { token }).then(() => setState('ok')).catch(() => setState('bad'));
  }, [token]);
  return (
    <Card title="Verify your email">
      {state === 'working' && <p className="muted" role="status">Verifying…</p>}
      {state === 'ok' && <div className="alert ok" role="status">Your email address is verified.</div>}
      {state === 'bad' && <div className="alert error" role="alert">This verification link is invalid or has expired. Sign in and request a new one from your Account page.</div>}
      <Link className="btn" to="/login">Continue</Link>
    </Card>
  );
}
