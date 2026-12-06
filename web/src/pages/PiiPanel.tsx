import { useState, type FormEvent } from 'react';
import { api, type Dataset } from '../api';
import { Badge, Modal, fmtDate, useAction, useConfirm, useToast } from '../ui';

const TYPE_LABEL: Record<string, string> = {
  Email: 'Email address', Phone: 'Phone number', UsSsn: 'US SSN pattern', Pan: 'PAN pattern', Aadhaar: 'Aadhaar pattern (checksum valid)',
  CreditCard: 'Card number (Luhn valid)', IpAddress: 'IP address', HeaderHint: 'Column name suggests personal data',
};

/** Shows heuristic PII findings and lets the owner create a masked COPY. The original file is never modified. */
export function PiiPanel({ dataset, onClose, onChanged }: { dataset: Dataset; onClose: () => void; onChanged: () => void }) {
  const cols = dataset.pii?.columns ?? [];
  const [selected, setSelected] = useState<Record<string, string>>(() => Object.fromEntries(cols.filter(c => c.confidence === 'High').map(c => [c.column, 'redact'])));
  const { busy, error, run } = useAction();
  const toast = useToast();
  const { ask, node } = useConfirm();
  const toggle = (c: string) => setSelected(s => { const n = { ...s }; if (n[c]) delete n[c]; else n[c] = 'redact'; return n; });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const columns = Object.entries(selected).map(([column, mode]) => ({ column, mode }));
    const r = await run(() => api.post(`/api/datasets/${dataset.id}/mask`, { columns }));
    if (r) { toast('Masked copy created. Your original file is unchanged.'); onChanged(); onClose(); }
  };
  const deleteFile = () => ask('Delete the stored file for this dataset? Published reports and audit results are kept, but the dataset can no longer be audited. This cannot be undone.', async () => {
    try { await api.delete(`/api/datasets/${dataset.id}/file`); toast('File deleted.'); onChanged(); onClose(); } catch (e) { toast((e as Error).message); }
  });

  return (
    <Modal title={`Privacy — ${dataset.originalName}`} onClose={onClose}>
      {node}
      <div className="stack">
        {dataset.fileDeletedUtc && <div className="alert warn">The file was deleted on {fmtDate(dataset.fileDeletedUtc)}.</div>}
        {dataset.isMasked && dataset.expiresUtc && !dataset.fileDeletedUtc && <div className="alert info">This is a masked copy. It is deleted automatically on {fmtDate(dataset.expiresUtc)} (retention policy).</div>}
        <div className="alert info small">{dataset.pii?.notice ?? 'Heuristic detection only.'} {dataset.pii?.sampled && `Only the first ${dataset.pii.rowsScanned} rows were scanned.`}</div>
        {cols.length === 0 ? <p>No likely personal identifiers were detected. This does <b>not</b> guarantee the file contains none.</p> : (
          <form className="stack" onSubmit={submit}>
            <div className="table-wrap"><table>
              <thead><tr><th>Mask</th><th>Column</th><th>Looks like</th><th>Confidence</th><th>Action</th></tr></thead>
              <tbody>{cols.map(c => (
                <tr key={c.column}>
                  <td><input type="checkbox" aria-label={`Mask ${c.column}`} checked={!!selected[c.column]} onChange={() => toggle(c.column)} disabled={!!dataset.fileDeletedUtc} /></td>
                  <td><b>{c.column}</b></td><td>{TYPE_LABEL[c.type] ?? c.type}{c.matches > 0 && <span className="muted small"> ({Math.round(c.matchRatio * 100)}% of values)</span>}</td>
                  <td><Badge value={c.confidence === 'High' ? 'Fail' : c.confidence === 'Medium' ? 'Review' : 'NotAvailable'} /> <span className="small muted">{c.confidence === 'High' ? 'high' : 'uncertain'}</span></td>
                  <td><select aria-label={`Mode for ${c.column}`} value={selected[c.column] ?? 'redact'} disabled={!selected[c.column]} onChange={e => setSelected(s => ({ ...s, [c.column]: e.target.value }))}>
                    <option value="redact">Redact</option><option value="hash">Pseudonymize (hash)</option><option value="drop">Remove column</option></select></td>
                </tr>))}</tbody>
            </table></div>
            <div className="alert warn small">
              <b>Effect on the audit:</b> only the columns you tick are changed. Protected attributes needed for fairness analysis (for example gender or age) are never touched unless you tick them,
              and masking or removing one means it can no longer be audited. Hashing keeps groups distinguishable but not readable, and is pseudonymization — not a guarantee of anonymity.
            </div>
            {error && <div className="alert error" role="alert">{error}</div>}
            <button className="btn primary" disabled={busy || Object.keys(selected).length === 0 || !!dataset.fileDeletedUtc}>{busy ? 'Creating…' : 'Create masked copy'}</button>
          </form>
        )}
        {!dataset.fileDeletedUtc && <div><button className="btn danger" onClick={deleteFile}>Delete stored file</button></div>}
      </div>
    </Modal>
  );
}
