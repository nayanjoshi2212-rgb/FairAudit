import QRCode from 'qrcode';
import { useEffect, useState, type FormEvent } from 'react';
import { api, type NotificationItem } from '../api';
import { useAuth } from '../auth';
import { Async, Badge, Empty, Field, fmtDate, useAction, useAsync, useToast } from '../ui';

export function Account() {
  const { user, adoptToken, logout } = useAuth();
  const toast = useToast();
  if (!user) return null;
  return (
    <div className="stack">
      <h1>Account &amp; security</h1>
      {user.mustChangePassword && <div className="alert warn" role="alert"><b>Action needed:</b> you are using a temporary password. Choose your own below.</div>}
      <div className="card stack">
        <h2>Profile</h2>
        <div>{user.displayName} · {user.email}</div>
        <div className="row">Email: {user.emailVerified ? <Badge value="Active" /> : <Badge value="Pending" />}<span className="muted small">{user.emailVerified ? 'verified' : 'not verified'}</span>
          {!user.emailVerified && <button className="btn sm" onClick={async () => { try { await api.post('/api/auth/send-verification'); toast('Verification email sent.'); } catch (e) { toast((e as Error).message); } }}>Send verification email</button>}</div>
      </div>
      <ChangePassword onDone={async token => { await adoptToken(token); toast('Password changed. Other sessions were signed out.'); }} />
      <Mfa enabled={!!user.mfaEnabled} />
      <div className="card stack">
        <h2>Sessions</h2>
        <p className="muted">Sign out of every device, including this one.</p>
        <div><button className="btn danger" onClick={async () => { await api.post('/api/auth/logout-all'); logout(); }}>Sign out everywhere</button></div>
      </div>
    </div>
  );
}

function ChangePassword({ onDone }: { onDone: (token: string) => Promise<void> }) {
  const [cur, setCur] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const { busy, error, run, setError } = useAction();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw !== pw2) { setError('The new passwords do not match.'); return; }
    const r = await run(() => api.post<{ token: string }>('/api/auth/change-password', { currentPassword: cur, newPassword: pw }));
    if (r) { await onDone(r.token); setCur(''); setPw(''); setPw2(''); }
  };
  return (
    <form className="card stack" onSubmit={submit} style={{ maxWidth: 560 }}>
      <h2>Change password</h2>
      {error && <div className="alert error" role="alert">{error}</div>}
      <Field label="Current password"><input type="password" required autoComplete="current-password" value={cur} onChange={e => setCur(e.target.value)} /></Field>
      <Field label="New password" hint="At least 10 characters, with letters and digits."><input type="password" required minLength={10} autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
      <Field label="Confirm new password"><input type="password" required minLength={10} autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} /></Field>
      <div><button className="btn primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button></div>
    </form>
  );
}

function Mfa({ enabled }: { enabled: boolean }) {
  const [step, setStep] = useState<'idle' | 'enroll' | 'codes' | 'disable' | 'regen'>('idle');
  const [password, setPassword] = useState(''); const [code, setCode] = useState('');
  const [setup, setSetup] = useState<{ secret: string; otpAuthUri: string } | null>(null);
  const [qr, setQr] = useState(''); const [codes, setCodes] = useState<string[]>([]);
  const { busy, error, run, setError } = useAction();
  const toast = useToast();

  useEffect(() => { if (setup) QRCode.toDataURL(setup.otpAuthUri, { margin: 1, width: 192 }).then(setQr).catch(() => setQr('')); }, [setup]);
  const reset = () => { setStep('idle'); setPassword(''); setCode(''); setSetup(null); setQr(''); setError(null); };

  const begin = async (e: FormEvent) => { e.preventDefault(); const r = await run(() => api.post<{ secret: string; otpAuthUri: string }>('/api/auth/mfa/setup', { password })); if (r) { setSetup(r); setPassword(''); } };
  const enable = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run(() => api.post<{ recoveryCodes: string[] }>('/api/auth/mfa/enable', { code }));
    if (r) { setCodes(r.recoveryCodes); setStep('codes'); setSetup(null); setCode(''); /* enabling signs out other sessions; sign this one in again */ }
  };
  const disable = async (e: FormEvent) => { e.preventDefault(); if ((await run(() => api.post('/api/auth/mfa/disable', { password, code }))) !== undefined) { toast('Two-step verification disabled. Please sign in again.'); window.location.assign('/login'); } };
  const regen = async (e: FormEvent) => { e.preventDefault(); const r = await run(() => api.post<{ recoveryCodes: string[] }>('/api/auth/mfa/recovery-codes', { password, code })); if (r) { setCodes(r.recoveryCodes); setStep('codes'); setPassword(''); setCode(''); } };

  return (
    <div className="card stack" style={{ maxWidth: 560 }}>
      <div className="row spread"><h2 style={{ margin: 0 }}>Two-step verification</h2><Badge value={enabled ? 'Active' : 'Pending'} /></div>
      {error && <div className="alert error" role="alert">{error}</div>}

      {step === 'codes' && (<>
        <div className="alert ok" role="status">Two-step verification is on. Because enabling it signs out other sessions, <a href="/login">sign in again</a> to continue.</div>
        <h3>Save your recovery codes</h3>
        <p className="small muted">Each code works once if you lose your authenticator. They are shown only now.</p>
        <pre className="card flat" style={{ margin: 0, columns: 2 }} aria-label="Recovery codes">{codes.join('\n')}</pre>
        <div className="row"><button className="btn" onClick={() => navigator.clipboard?.writeText(codes.join('\n'))}>Copy</button><button className="btn" onClick={() => window.print()}>Print</button></div>
      </>)}

      {step === 'idle' && !enabled && (<>
        <p className="muted">Add a second step at sign-in using an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…).</p>
        <div><button className="btn primary" onClick={() => setStep('enroll')}>Set up</button></div>
      </>)}
      {step === 'idle' && enabled && (<div className="row">
        <button className="btn" onClick={() => setStep('regen')}>New recovery codes</button>
        <button className="btn danger" onClick={() => setStep('disable')}>Turn off</button></div>)}

      {step === 'enroll' && !setup && (
        <form className="stack" onSubmit={begin}>
          <Field label="Confirm your password"><input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
          <div className="row"><button className="btn primary" disabled={busy}>Continue</button><button type="button" className="btn" onClick={reset}>Cancel</button></div>
        </form>)}
      {step === 'enroll' && setup && (
        <form className="stack" onSubmit={enable}>
          <p>1. Scan this QR code with your authenticator app.</p>
          {qr && <img src={qr} width={192} height={192} alt="QR code for your authenticator app" />}
          <p className="small muted">Can’t scan? Enter this key manually: <code>{setup.secret}</code></p>
          <Field label="2. Enter the 6-digit code it shows"><input required inputMode="numeric" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} /></Field>
          <div className="row"><button className="btn primary" disabled={busy}>Turn on</button><button type="button" className="btn" onClick={reset}>Cancel</button></div>
        </form>)}

      {(step === 'disable' || step === 'regen') && (
        <form className="stack" onSubmit={step === 'disable' ? disable : regen}>
          <p className="muted">{step === 'disable' ? 'Turning this off makes your account less secure.' : 'Generating new codes invalidates the old ones.'} Confirm with your password and a current code (or a recovery code).</p>
          <Field label="Password"><input type="password" required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></Field>
          <Field label="Authenticator or recovery code"><input required autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} /></Field>
          <div className="row"><button className={`btn ${step === 'disable' ? 'danger' : 'primary'}`} disabled={busy}>{step === 'disable' ? 'Turn off' : 'Generate'}</button><button type="button" className="btn" onClick={reset}>Cancel</button></div>
        </form>)}
    </div>
  );
}

export function Notifications() {
  const s = useAsync(() => api.get<{ unread: number; items: NotificationItem[] }>('/api/notifications'));
  const markAll = async () => { await api.post('/api/notifications/read-all'); s.reload(); };
  return (
    <div className="stack">
      <div className="row spread"><h1>Notifications</h1><button className="btn" onClick={markAll}>Mark all read</button></div>
      <Async state={s} empty={d => d.items.length === 0 && 'No notifications yet.'}>{d => (
        <div className="stack">{d.items.map(n => (
          <div key={n.id} className="card flat" style={n.read ? { opacity: .7 } : { borderColor: 'var(--brand)' }}>
            <div className="row spread"><b>{n.subject}</b><span className="muted small">{fmtDate(n.createdUtc)}</span></div>
            <p style={{ margin: '4px 0 0' }}>{n.body}</p>
            {!n.read && <button className="btn sm" style={{ marginTop: 8 }} onClick={async () => { await api.post(`/api/notifications/${n.id}/read`); s.reload(); }}>Mark read</button>}
          </div>))}
        </div>
      )}</Async>
      {s.data === null && !s.loading && !s.error && <Empty>Nothing here.</Empty>}
    </div>
  );
}
