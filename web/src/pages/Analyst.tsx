import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type AuditRow, type Dataset, type Report } from '../api';
import { Async, Badge, Field, Modal, fmtBytes, fmtDate, useAction, useAsync, useConfirm, useToast } from '../ui';
import { ReportView } from './ReportView';
import { UploadForm } from './Customer';
import { PiiPanel } from './PiiPanel';

export function Queue() {
  const audits = useAsync(() => api.get<AuditRow[]>('/api/audits'));
  const datasets = useAsync(() => api.get<Dataset[]>('/api/datasets'));
  return (
    <div className="stack"><h1>Work queue</h1>
      <Async state={datasets}>{ds => (
        <Async state={audits}>{au => {
          const waiting = ds.filter(d => d.auditCount === 0);
          const drafts = au.filter(a => a.status === 'Draft');
          const failed = au.filter(a => a.status === 'Failed');
          return (<>
            <div className="grid g4">
              <div className="card"><div className="stat">{waiting.length}</div><div className="stat-label">New datasets awaiting audit</div></div>
              <div className="card"><div className="stat">{drafts.length}</div><div className="stat-label">Drafts to review &amp; publish</div></div>
              <div className="card"><div className="stat">{failed.length}</div><div className="stat-label">Failed runs</div></div>
              <div className="card"><div className="stat">{au.filter(a => a.status === 'Published').length}</div><div className="stat-label">Published reports</div></div>
            </div>
            <h2>Awaiting audit</h2>
            {waiting.length === 0 ? <div className="state">Nothing waiting. New customer submissions will appear here.</div> : <DatasetTable rows={waiting} />}
            <h2>Drafts to review</h2>
            {drafts.length === 0 ? <div className="state">No drafts.</div> : <AuditTable rows={drafts} />}
          </>);
        }}</Async>
      )}</Async>
    </div>
  );
}

function DatasetTable({ rows, onRun, onChanged }: { rows: Dataset[]; onRun?: (d: Dataset) => void; onChanged?: () => void }) {
  const [running, setRunning] = useState<Dataset | null>(null);
  const [privacy, setPrivacy] = useState<Dataset | null>(null);
  return (<>
    <div className="table-wrap"><table>
      <thead><tr><th>Customer</th><th>File</th><th>Rows</th><th>Size</th><th>Submitted</th><th>Audits</th><th></th></tr></thead>
      <tbody>{rows.map(d => <tr key={d.id}><td>{d.customerName}</td><td>{d.originalName}{d.isMasked && <> <span className="badge Review">masked copy</span></>}{d.pii?.columns?.some(c => c.confidence === 'High') && <> <span className="badge Fail" title="Likely personal identifiers detected">PII?</span></>}</td><td>{d.rowCount}</td><td>{fmtBytes(d.sizeBytes)}</td><td>{fmtDate(d.createdUtc)}</td><td>{d.auditCount}</td>
        <td><div className="row"><button className="btn sm primary" disabled={!!d.fileDeletedUtc} onClick={() => (onRun ? onRun(d) : setRunning(d))}>Run audit</button><button className="btn sm" onClick={() => setPrivacy(d)}>Privacy</button></div></td></tr>)}</tbody>
    </table></div>
    {running && <RunAudit dataset={running} onClose={() => setRunning(null)} />}
    {privacy && <PiiPanel dataset={privacy} onClose={() => setPrivacy(null)} onChanged={() => onChanged?.()} />}
  </>);
}

export function Datasets() {
  const s = useAsync(() => api.get<Dataset[]>('/api/datasets'));
  const customers = [...new Map((s.data ?? []).map(d => [d.customerId, d.customerName])).entries()];
  const [customerId, setCustomerId] = useState('');
  return (
    <div className="stack"><h1>Datasets</h1>
      <Async state={s} empty={d => d.length === 0 && 'No datasets yet for your assigned customers.'}>{rows => <DatasetTable rows={rows} onChanged={s.reload} />}</Async>
      {customers.length > 0 && (
        <div className="stack"><h2>Submit on behalf of a customer</h2>
          <Field label="Customer"><select value={customerId} onChange={e => setCustomerId(e.target.value)}><option value="">Select…</option>{customers.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></Field>
          {customerId && <UploadForm customerId={customerId} onDone={s.reload} />}
        </div>
      )}
    </div>
  );
}

function RunAudit({ dataset, onClose }: { dataset: Dataset; onClose: () => void }) {
  const nav = useNavigate();
  const [yPred, setYPred] = useState(''); const [yTrue, setYTrue] = useState(''); const [positive, setPositive] = useState('1');
  const [attrs, setAttrs] = useState<string[]>([]);
  const { busy, error, run } = useAction();
  const toggle = (c: string) => setAttrs(a => (a.includes(c) ? a.filter(x => x !== c) : [...a, c]));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const r = await run(() => api.post<{ id: string }>('/api/audits', { datasetId: dataset.id, yPred, yTrue: yTrue || null, positiveLabel: positive, sensitiveAttributes: attrs }));
    if (r) nav(`/analyst/audits/${r.id}`);
  };
  return (
    <Modal title={`Run audit — ${dataset.originalName}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {error && <div className="alert error" role="alert">{error}</div>}
        <Field label="Decision column (model output)"><select required value={yPred} onChange={e => setYPred(e.target.value)}><option value="">Select…</option>{dataset.columns.map(c => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Real-outcome column (optional)" hint="Needed for Equal Opportunity and Equalized Odds. Without it those metrics are reported as Not available."><select value={yTrue} onChange={e => setYTrue(e.target.value)}><option value="">None</option>{dataset.columns.map(c => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Favourable outcome value" hint="The value in the outcome columns that counts as favourable, e.g. 1 or approved."><input required value={positive} onChange={e => setPositive(e.target.value)} /></Field>
        <div><b>Protected attributes</b><div className="checks" style={{ marginTop: 6 }}>{dataset.columns.filter(c => c !== yPred && c !== yTrue).map(c => <label key={c} className="check"><input type="checkbox" checked={attrs.includes(c)} onChange={() => toggle(c)} />{c}</label>)}</div></div>
        <button className="btn primary" disabled={busy || !yPred || attrs.length === 0}>{busy ? 'Analysing…' : 'Run audit'}</button>
      </form>
    </Modal>
  );
}

export function AuditTable({ rows }: { rows: AuditRow[] }) {
  return (
    <div className="table-wrap"><table>
      <thead><tr><th>Customer</th><th>Dataset</th><th>Status</th><th>Risk</th><th>Run</th><th></th></tr></thead>
      <tbody>{rows.map(a => <tr key={a.id}><td>{a.customerName}</td><td>{a.datasetName}</td><td><Badge value={a.status} /></td><td><Badge value={a.risk} /></td><td>{fmtDate(a.createdUtc)}</td><td><Link to={`/${window.location.pathname.split('/')[1]}/audits/${a.id}`}>Open</Link></td></tr>)}</tbody>
    </table></div>
  );
}

export function Audits() {
  const s = useAsync(() => api.get<AuditRow[]>('/api/audits'));
  return <div className="stack"><h1>Audits</h1><Async state={s} empty={d => d.length === 0 && 'No audits yet.'}>{rows => <AuditTable rows={rows} />}</Async></div>;
}

export function AuditDetail() {
  const { id } = useParams();
  const s = useAsync(() => api.get<Report>(`/api/audits/${id}`), [id]);
  const toast = useToast();
  const { busy, error, run } = useAction();
  const { ask, node } = useConfirm();
  const [notes, setNotes] = useState<string | null>(null);
  return (
    <Async state={s}>{r => {
      const publish = () => ask('Publish this report? The customer will be able to view and download it.', async () => {
        if ((await run(() => api.post(`/api/audits/${r.id}/publish`))) !== undefined) { toast('Report published.'); s.reload(); }
      });
      const saveNotes = async () => { if ((await run(() => api.put(`/api/audits/${r.id}/notes`, { notes: notes ?? r.analystNotes ?? '' }))) !== undefined) toast('Notes saved.'); };
      return (
        <div className="stack">
          {node}
          {error && <div className="alert error" role="alert">{error}</div>}
          {r.status === 'Failed' ? (
            <div className="alert error"><b>This audit failed.</b> {r.failureReason}</div>
          ) : (<>
            <div className="card row spread no-print">
              <div><b>Status:</b> <Badge value={r.status} />{r.status === 'Draft' && <span className="muted small"> — visible to staff only until published</span>}</div>
              {r.status === 'Draft' && <button className="btn primary" disabled={busy} onClick={publish}>Publish report</button>}
            </div>
            <ReportView r={r} csvPath={r.status === 'Published' ? `/api/reports/${r.id}/csv` : undefined} />
            <div className="card stack no-print">
              <h2>Internal analyst notes</h2><p className="small muted">Never shown to customers.</p>
              <textarea value={notes ?? r.analystNotes ?? ''} onChange={e => setNotes(e.target.value)} maxLength={4000} aria-label="Internal analyst notes" />
              <div><button className="btn" disabled={busy} onClick={saveNotes}>Save notes</button></div>
            </div>
          </>)}
        </div>
      );
    }}</Async>
  );
}
