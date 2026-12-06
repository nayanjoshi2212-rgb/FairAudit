import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, type Dataset, type Plan, type Report, type ReportRow } from '../api';
import { Async, Badge, Empty, Field, fmtBytes, fmtDate, fmtDay, money, useAction, useAsync, useToast } from '../ui';
import { BillingPanel } from './Billing';
import { PiiPanel } from './PiiPanel';
import { ReportView } from './ReportView';

export function Reports() {
  const s = useAsync(() => api.get<ReportRow[]>('/api/reports'));
  return (
    <div className="stack">
      <div className="row spread"><h1>Your reports</h1><Link className="btn primary" to="/portal/submit">Submit a dataset</Link></div>
      <Async state={s} empty={d => d.length === 0 && 'No published reports yet. Once your analyst publishes an audit it will appear here.'}>{rows => (
        <div className="table-wrap"><table>
          <thead><tr><th>Dataset</th><th>Risk</th><th>Published</th><th></th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.id}><td>{r.datasetName}</td><td><Badge value={r.risk} /></td><td>{fmtDate(r.publishedUtc)}</td><td><Link to={`/portal/reports/${r.id}`}>View report</Link></td></tr>)}</tbody>
        </table></div>
      )}</Async>
    </div>
  );
}

export function ReportPage() {
  const { id } = useParams();
  const s = useAsync(() => api.get<Report>(`/api/reports/${id}`), [id]);
  return <Async state={s}>{r => <ReportView r={r} csvPath={`/api/reports/${r.id}/csv`} />}</Async>;
}

export function Submissions() {
  const s = useAsync(() => api.get<Dataset[]>('/api/datasets'));
  const [open, setOpen] = useState<Dataset | null>(null);
  return (
    <div className="stack"><h1>Submissions</h1>
      <Async state={s} empty={d => d.length === 0 && 'You have not submitted any datasets yet.'}>{rows => (
        <div className="table-wrap"><table>
          <thead><tr><th>Submission ID</th><th>File</th><th>Rows</th><th>Size</th><th>Submitted</th><th>Status</th><th>Privacy</th></tr></thead>
          <tbody>{rows.map(d => <tr key={d.id}><td><code>{d.id.slice(0, 8)}</code></td><td>{d.originalName}{d.isMasked && <> <span className="badge Review">masked copy</span></>}</td><td>{d.rowCount}</td><td>{fmtBytes(d.sizeBytes)}</td><td>{fmtDate(d.createdUtc)}</td>
            <td><Badge value={d.fileDeletedUtc ? 'File deleted' : d.auditCount > 0 ? 'In review' : 'Received'} /></td>
            <td><button className="btn sm" onClick={() => setOpen(d)}>{d.pii?.columns?.some(c => c.confidence === 'High') ? 'Review personal data' : 'Privacy'}</button></td></tr>)}</tbody>
        </table></div>
      )}</Async>
      {open && <PiiPanel dataset={open} onClose={() => setOpen(null)} onChanged={s.reload} />}
    </div>
  );
}

export function UploadForm({ customerId, onDone }: { customerId?: string; onDone?: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<{ id: string; rowCount: number } | null>(null);
  const { busy, error, run } = useAction();
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (!file) return;
    const fd = new FormData(); fd.append('file', file); if (customerId) fd.append('customerId', customerId);
    const r = await run(() => api.upload<{ id: string; rowCount: number }>('/api/datasets', fd));
    if (r) { setResult(r); setFile(null); onDone?.(); }
  };
  return (
    <form className="card stack" onSubmit={submit} style={{ maxWidth: 560 }}>
      {error && <div className="alert error" role="alert">{error}</div>}
      {result && <div className="alert ok" role="status">Submitted. Submission ID <b>{result.id}</b> ({result.rowCount} rows). Your analyst has been assigned.</div>}
      <Field label="CSV file" hint="UTF-8 CSV with a header row and at least 20 rows. Remove names, emails, phone numbers and ID numbers first; keep the protected attribute columns needed for the audit.">
        <input type="file" accept=".csv,text/csv" required onChange={e => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <button className="btn primary" disabled={busy || !file}>{busy ? 'Uploading…' : 'Submit dataset'}</button>
    </form>
  );
}

export const Submit = () => <div className="stack"><h1>Submit a dataset</h1><UploadForm /></div>;

interface SubResp {
  subscription: null | {
    id: string; plan: Plan; status: string; startUtc: string; expiryUtc: string; usedSubmissions: number; maxSubmissions: number;
    remainingSubmissions: number; usedStorageBytes: number; storageLimitBytes: number;
  };
  requests: { id: string; kind: string; message: string; status: string; createdUtc: string }[];
  supportContact?: string | null;
}

export function SubscriptionPage() {
  const s = useAsync(() => api.get<SubResp>('/api/me/subscription'));
  const plans = useAsync(() => api.get<Plan[]>('/api/public/plans'));
  const toast = useToast();
  const [kind, setKind] = useState('Renewal'); const [planId, setPlanId] = useState(''); const [message, setMessage] = useState('');
  const { busy, error, run } = useAction();
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run(() => api.post('/api/me/subscription-requests', { kind, requestedPlanId: planId || null, message }));
    if (r !== undefined) { toast('Request sent to the administrator.'); setMessage(''); s.reload(); }
  };
  return (
    <div className="stack"><h1>Subscription</h1>
      <Async state={s}>{d => {
        const sub = d.subscription;
        const pct = (a: number, b: number) => (b ? Math.min(100, (a / b) * 100) : 0);
        return (<>
          {!sub ? <div className="alert warn">No subscription is assigned to your organization yet. Contact the administrator.</div> : (
            <div className="card stack">
              <div className="row spread"><h2 style={{ margin: 0 }}>{sub.plan.name}</h2><Badge value={sub.status} /></div>
              <div className="muted small">{fmtDay(sub.startUtc)} → {fmtDay(sub.expiryUtc)}</div>
              <div className="grid g2">
                <div><div className="row spread"><span>Submissions used</span><b>{sub.usedSubmissions} / {sub.maxSubmissions}</b></div><div className="bar"><i style={{ width: `${pct(sub.usedSubmissions, sub.maxSubmissions)}%` }} /></div><div className="small muted">{sub.remainingSubmissions} remaining</div></div>
                <div><div className="row spread"><span>Storage</span><b>{fmtBytes(sub.usedStorageBytes)} / {fmtBytes(sub.storageLimitBytes)}</b></div><div className="bar"><i style={{ width: `${pct(sub.usedStorageBytes, sub.storageLimitBytes)}%` }} /></div></div>
              </div>
              <ul>{sub.plan.features.map(f => <li key={f}>{f}</li>)}</ul>
              <p className="small muted">Max upload {sub.plan.maxUploadMb} MB · {sub.plan.reportAccess} · {sub.plan.supportLevel}</p>
              {['Expired', 'Suspended', 'Cancelled', 'Pending'].includes(sub.status) && <div className="alert warn">New submissions are paused while the subscription is {sub.status}. Your published reports remain available.</div>}
            </div>
          )}
          <BillingPanel onChanged={s.reload} />
          <form className="card stack" onSubmit={send} style={{ maxWidth: 560 }}>
            <h2>Request an upgrade or renewal</h2>
            <div className="alert info">Contact the administrator to upgrade or renew your subscription. Submitting this form sends them a request; no payment is taken here.</div>
            {error && <div className="alert error" role="alert">{error}</div>}
            <Field label="Request type"><select value={kind} onChange={e => setKind(e.target.value)}><option>Renewal</option><option>Upgrade</option></select></Field>
            {kind === 'Upgrade' && <Field label="Preferred plan"><select value={planId} onChange={e => setPlanId(e.target.value)}><option value="">No preference</option>{plans.data?.map(p => <option key={p.id} value={p.id}>{p.name} ({money(p.monthlyPrice, p.currency)}/mo, proposed)</option>)}</select></Field>}
            <Field label="Message (optional)"><textarea value={message} maxLength={2000} onChange={e => setMessage(e.target.value)} /></Field>
            <button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
          </form>
          <h2>Your requests</h2>
          {d.requests.length === 0 ? <Empty>No requests yet.</Empty> : (
            <div className="table-wrap"><table><thead><tr><th>Type</th><th>Message</th><th>Status</th><th>Sent</th></tr></thead>
              <tbody>{d.requests.map(r => <tr key={r.id}><td>{r.kind}</td><td>{r.message || '—'}</td><td><Badge value={r.status} /></td><td>{fmtDate(r.createdUtc)}</td></tr>)}</tbody></table></div>
          )}
          {d.supportContact && <p className="muted small">Your assigned analyst: {d.supportContact}</p>}
        </>);
      }}</Async>
    </div>
  );
}
