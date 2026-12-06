import { useState, type FormEvent } from 'react';
import { api, type AuditRow, type Customer, type Plan, type Subscription, type User } from '../api';
import { Async, Badge, Field, Modal, fmtDate, fmtDay, money, useAction, useAsync, useConfirm, useToast } from '../ui';
import { AuditTable } from './Analyst';

interface Overview {
  customers: number; analysts: number; users: number; datasets: number; audits: number; published: number; failed: number; pendingReview: number;
  openContactRequests: number; openSubscriptionRequests: number; subscriptionsByStatus: Record<string, number>;
  riskDistribution: { risk: string; count: number }[]; analystWorkload: { id: string; displayName: string; isActive: boolean; customers: number; audits: number; drafts: number }[];
}

export function AdminOverview() {
  const s = useAsync(() => api.get<Overview>('/api/admin/overview'));
  return (
    <div className="stack"><h1>Platform overview</h1>
      <Async state={s}>{o => (<>
        <div className="grid g4">
          {([['Customers', o.customers], ['Analysts', o.analysts], ['Datasets', o.datasets], ['Audits', o.audits], ['Awaiting review', o.pendingReview], ['Published', o.published], ['Failed', o.failed], ['Open requests', o.openContactRequests + o.openSubscriptionRequests]] as [string, number][])
            .map(([l, v]) => <div className="card" key={l}><div className="stat">{v}</div><div className="stat-label">{l}</div></div>)}
        </div>
        <div className="card"><h3>Subscriptions by status</h3><div className="row">{Object.entries(o.subscriptionsByStatus).map(([k, v]) => <span key={k}><Badge value={k} /> {v}</span>)}{Object.keys(o.subscriptionsByStatus).length === 0 && <span className="muted">None yet</span>}</div></div>
        <div className="card"><h3>Risk distribution</h3><div className="row">{o.riskDistribution.map(r => <span key={r.risk}><Badge value={r.risk} /> {r.count}</span>)}{o.riskDistribution.length === 0 && <span className="muted">No audits yet</span>}</div></div>
        <h2>Analyst workload</h2>
        <div className="table-wrap"><table><thead><tr><th>Analyst</th><th>Customers</th><th>Audits</th><th>Drafts waiting</th><th>Active</th></tr></thead>
          <tbody>{o.analystWorkload.map(a => <tr key={a.id}><td>{a.displayName}</td><td>{a.customers}</td><td>{a.audits}</td><td>{a.drafts}</td><td>{a.isActive ? 'Yes' : 'No'}</td></tr>)}</tbody></table></div>
      </>)}</Async>
    </div>
  );
}

export function Users() {
  const s = useAsync(() => api.get<User[]>('/api/admin/users'));
  const customers = useAsync(() => api.get<Customer[]>('/api/admin/customers'));
  const [creating, setCreating] = useState(false);
  const [mfaReset, setMfaReset] = useState<User | null>(null);
  const toast = useToast(); const { ask, node } = useConfirm();
  const setActive = (u: User, isActive: boolean) => ask(`${isActive ? 'Activate' : 'Deactivate'} ${u.email}?`, async () => {
    try { await api.put(`/api/admin/users/${u.id}`, { isActive }); toast('User updated.'); s.reload(); } catch (e) { toast((e as Error).message); }
  });
  return (
    <div className="stack">{node}
      <div className="row spread"><h1>Users</h1><button className="btn primary" onClick={() => setCreating(true)}>Create user</button></div>
      <Async state={s}>{rows => (
        <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Customer</th><th>Status</th><th>Last login</th><th></th></tr></thead>
          <tbody>{rows.map(u => <tr key={u.id}><td>{u.displayName}</td><td>{u.email}</td><td>{u.role}</td><td>{u.customerName ?? '—'}</td><td><Badge value={u.isActive ? 'Active' : 'Suspended'} /></td><td>{fmtDate(u.lastLoginUtc)}</td>
            <td><div className="row">
              <button className="btn sm" onClick={() => setActive(u, !u.isActive)}>{u.isActive ? 'Deactivate' : 'Activate'}</button>
              {!u.emailVerified && <button className="btn sm" onClick={async () => { try { await api.post(`/api/admin/users/${u.id}/resend-invite`); toast('Invitation sent.'); } catch (e) { toast((e as Error).message); } }}>Resend invite</button>}
              {u.mfaEnabled && <button className="btn sm danger" onClick={() => setMfaReset(u)}>Reset 2-step</button>}
            </div></td></tr>)}</tbody></table></div>
      )}</Async>
      {mfaReset && <ResetMfa user={mfaReset} onClose={() => setMfaReset(null)} onDone={() => { setMfaReset(null); s.reload(); toast('Two-step verification reset. The user was signed out.'); }} />}
      {creating && <CreateUser customers={customers.data ?? []} onClose={() => setCreating(false)} onDone={invited => { setCreating(false); s.reload(); toast(invited ? 'Invitation emailed. The link expires in 72 hours.' : 'User created. They must change the temporary password on first sign-in.'); }} />}
    </div>
  );
}

function CreateUser({ customers, onClose, onDone }: { customers: Customer[]; onClose: () => void; onDone: (invited: boolean) => void }) {
  const [f, setF] = useState({ email: '', displayName: '', role: 'Analyst', password: '', customerId: '' });
  const { busy, error, run } = useAction();
  const set = (k: string) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }));
  const submit = async (e: FormEvent) => { e.preventDefault(); if ((await run(() => api.post('/api/admin/users', { ...f, password: f.password || null, customerId: f.role === 'Customer' ? f.customerId : null }))) !== undefined) onDone(!f.password); };
  return (
    <Modal title="Create user" onClose={onClose}><form className="stack" onSubmit={submit}>
      {error && <div className="alert error" role="alert">{error}</div>}
      <Field label="Display name"><input required value={f.displayName} onChange={set('displayName')} /></Field>
      <Field label="Email"><input required type="email" value={f.email} onChange={set('email')} /></Field>
      <Field label="Role"><select value={f.role} onChange={set('role')}><option>Analyst</option><option>Customer</option><option>SuperAdmin</option></select></Field>
      {f.role === 'Customer' && <Field label="Customer"><select required value={f.customerId} onChange={set('customerId')}><option value="">Select…</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>}
      <Field label="Temporary password (optional)" hint="Leave blank to email an invitation link (recommended): the user sets their own password and verifies their email. Or enter a temporary password (10+ characters, letters and digits) and share it securely."><input type="text" autoComplete="off" value={f.password} onChange={set('password')} /></Field>
      <button className="btn primary" disabled={busy}>{busy ? 'Creating…' : f.password ? 'Create user' : 'Create and email invitation'}</button>
    </form></Modal>
  );
}

function ResetMfa({ user, onClose, onDone }: { user: User; onClose: () => void; onDone: () => void }) {
  const [pw, setPw] = useState('');
  const { busy, error, run } = useAction();
  const submit = async (e: FormEvent) => { e.preventDefault(); if ((await run(() => api.post(`/api/admin/users/${user.id}/reset-mfa`, { adminPassword: pw }))) !== undefined) onDone(); };
  return (
    <Modal title={`Reset two-step verification — ${user.email}`} onClose={onClose}><form className="stack" onSubmit={submit}>
      <p>This removes their authenticator and recovery codes and signs them out. Confirm your own password to continue.</p>
      {error && <div className="alert error" role="alert">{error}</div>}
      <Field label="Your password"><input type="password" required autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} /></Field>
      <button className="btn danger" disabled={busy}>Reset two-step verification</button>
    </form></Modal>
  );
}

export function Customers() {
  const s = useAsync(() => api.get<Customer[]>('/api/admin/customers'));
  const users = useAsync(() => api.get<User[]>('/api/admin/users'));
  const [creating, setCreating] = useState(false);
  const toast = useToast(); const { ask, node } = useConfirm();
  const analysts = (users.data ?? []).filter(u => u.role === 'Analyst' && u.isActive);
  const assign = async (c: Customer, analystId: string) => {
    try { await api.put(`/api/admin/customers/${c.id}`, { analystId: analystId || null, isActive: c.isActive }); toast('Analyst assignment updated. Access changes immediately.'); s.reload(); } catch (e) { toast((e as Error).message); }
  };
  const toggle = (c: Customer) => ask(`${c.isActive ? 'Suspend' : 'Activate'} ${c.name}? ${c.isActive ? 'Their users will be signed out immediately.' : ''}`, async () => {
    try { await api.put(`/api/admin/customers/${c.id}`, { isActive: !c.isActive, analystId: c.analystId ?? null }); s.reload(); } catch (e) { toast((e as Error).message); }
  });
  return (
    <div className="stack">{node}
      <div className="row spread"><h1>Customers</h1><button className="btn primary" onClick={() => setCreating(true)}>Create customer</button></div>
      <Async state={s} empty={d => d.length === 0 && 'No customers yet. Create one to get started.'}>{rows => (
        <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Assigned analyst</th><th>Subscription</th><th>Status</th><th></th></tr></thead>
          <tbody>{rows.map(c => <tr key={c.id}><td>{c.name}</td>
            <td><select aria-label={`Analyst for ${c.name}`} value={c.analystId ?? ''} onChange={e => assign(c, e.target.value)}><option value="">Unassigned</option>{analysts.map(a => <option key={a.id} value={a.id}>{a.displayName}</option>)}</select></td>
            <td>{c.subscription ? <>{c.subscription.plan} <Badge value={c.subscription.status} /></> : <span className="muted">None</span>}</td>
            <td><Badge value={c.isActive ? 'Active' : 'Suspended'} /></td><td><button className="btn sm" onClick={() => toggle(c)}>{c.isActive ? 'Suspend' : 'Activate'}</button></td></tr>)}</tbody></table></div>
      )}</Async>
      {creating && <CreateCustomer analysts={analysts} onClose={() => setCreating(false)} onDone={() => { setCreating(false); s.reload(); }} />}
    </div>
  );
}

function CreateCustomer({ analysts, onClose, onDone }: { analysts: User[]; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(''); const [analystId, setAnalystId] = useState('');
  const { busy, error, run } = useAction();
  const submit = async (e: FormEvent) => { e.preventDefault(); if ((await run(() => api.post('/api/admin/customers', { name, analystId: analystId || null }))) !== undefined) onDone(); };
  return (
    <Modal title="Create customer" onClose={onClose}><form className="stack" onSubmit={submit}>
      {error && <div className="alert error" role="alert">{error}</div>}
      <Field label="Organization name"><input required value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Assigned analyst"><select value={analystId} onChange={e => setAnalystId(e.target.value)}><option value="">Assign later</option>{analysts.map(a => <option key={a.id} value={a.id}>{a.displayName}</option>)}</select></Field>
      <button className="btn primary" disabled={busy}>Create customer</button>
    </form></Modal>
  );
}

const blankPlan = { id: '', name: '', description: '', monthlyPrice: 0, yearlyPrice: 0, currency: 'INR', isPriceConfirmed: false, maxSubmissions: 10, maxUploadMb: 10, storageMb: 500, reportAccess: '', supportLevel: '', features: [] as string[], isActive: true, sortOrder: 5 };

export function Plans() {
  const s = useAsync(() => api.get<Plan[]>('/api/admin/plans'));
  const [editing, setEditing] = useState<Plan | null>(null);
  return (
    <div className="stack"><div className="row spread"><h1>Subscription plans</h1><button className="btn primary" onClick={() => setEditing(blankPlan)}>New plan</button></div>
      <div className="alert info">Prices are proposed sample values until marked “price confirmed”. Confirmed status is stored with each plan.</div>
      <Async state={s}>{rows => (
        <div className="table-wrap"><table><thead><tr><th>Plan</th><th>Monthly</th><th>Submissions</th><th>Upload</th><th>Storage</th><th>Pricing</th><th>Status</th><th></th></tr></thead>
          <tbody>{rows.map(p => <tr key={p.id}><td><b>{p.name}</b></td><td>{money(p.monthlyPrice, p.currency)}</td><td>{p.maxSubmissions}</td><td>{p.maxUploadMb} MB</td><td>{p.storageMb} MB</td>
            <td>{p.isPriceConfirmed ? 'Confirmed' : 'Proposed'}</td><td><Badge value={p.isActive ? 'Active' : 'Cancelled'} /></td><td><button className="btn sm" onClick={() => setEditing(p)}>Edit</button></td></tr>)}</tbody></table></div>
      )}</Async>
      {editing && <PlanForm plan={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); s.reload(); }} />}
    </div>
  );
}

function PlanForm({ plan, onClose, onDone }: { plan: Plan; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ ...plan, features: plan.features.join('\n') });
  const { busy, error, run } = useAction();
  const num = (k: string) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: Number(e.target.value) }));
  const txt = (k: string) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const call = plan.id ? () => api.put(`/api/admin/plans/${plan.id}`, f) : () => api.post('/api/admin/plans', f);
    if ((await run(call)) !== undefined) onDone();
  };
  return (
    <Modal title={plan.id ? `Edit ${plan.name}` : 'New plan'} onClose={onClose}><form className="stack" onSubmit={submit}>
      {error && <div className="alert error" role="alert">{error}</div>}
      <Field label="Name"><input required value={f.name} onChange={txt('name')} /></Field>
      <Field label="Description"><input value={f.description} onChange={txt('description')} /></Field>
      <div className="grid g3"><Field label="Monthly price"><input type="number" min={0} value={f.monthlyPrice} onChange={num('monthlyPrice')} /></Field>
        <Field label="Yearly price"><input type="number" min={0} value={f.yearlyPrice} onChange={num('yearlyPrice')} /></Field>
        <Field label="Currency"><input maxLength={3} value={f.currency} onChange={txt('currency')} /></Field></div>
      <div className="grid g3"><Field label="Submissions"><input type="number" min={0} value={f.maxSubmissions} onChange={num('maxSubmissions')} /></Field>
        <Field label="Max upload (MB, 1–25)"><input type="number" min={1} max={25} value={f.maxUploadMb} onChange={num('maxUploadMb')} /></Field>
        <Field label="Storage (MB)"><input type="number" min={0} value={f.storageMb} onChange={num('storageMb')} /></Field></div>
      <Field label="Report access"><input value={f.reportAccess} onChange={txt('reportAccess')} /></Field>
      <Field label="Support level"><input value={f.supportLevel} onChange={txt('supportLevel')} /></Field>
      <Field label="Features (one per line)"><textarea value={f.features} onChange={txt('features')} /></Field>
      <div className="row"><label className="check"><input type="checkbox" checked={f.isActive} onChange={e => setF(s => ({ ...s, isActive: e.target.checked }))} />Enabled (shown publicly)</label>
        <label className="check"><input type="checkbox" checked={f.isPriceConfirmed} onChange={e => setF(s => ({ ...s, isPriceConfirmed: e.target.checked }))} />Price confirmed</label></div>
      <button className="btn primary" disabled={busy}>Save plan</button>
    </form></Modal>
  );
}

export function Subscriptions() {
  const s = useAsync(() => api.get<Subscription[]>('/api/admin/subscriptions'));
  const customers = useAsync(() => api.get<Customer[]>('/api/admin/customers'));
  const plans = useAsync(() => api.get<Plan[]>('/api/admin/plans'));
  const [assigning, setAssigning] = useState(false);
  const [history, setHistory] = useState<{ sub: Subscription; items: { id: string; action: string; detail: string; createdUtc: string }[] } | null>(null);
  const toast = useToast(); const { ask, node } = useConfirm();
  const act = (sub: Subscription, action: string, days?: number) => ask(`${action[0].toUpperCase() + action.slice(1)} the subscription for ${sub.customerName}?`, async () => {
    try { await api.post(`/api/admin/subscriptions/${sub.id}/action`, { action, days }); toast('Subscription updated.'); s.reload(); } catch (e) { toast((e as Error).message); }
  });
  const showHistory = async (sub: Subscription) => setHistory({ sub, items: await api.get(`/api/admin/subscriptions/${sub.id}/history`) });
  const expiring = (s.data ?? []).filter(x => ['Expiring', 'Expired'].includes(x.status));
  return (
    <div className="stack">{node}
      <div className="row spread"><h1>Customer subscriptions</h1><button className="btn primary" onClick={() => setAssigning(true)}>Assign plan</button></div>
      <div className="alert info">Subscriptions are managed manually. No payment is processed or recorded.</div>
      {expiring.length > 0 && <div className="alert warn"><b>Needs attention:</b> {expiring.map(e => `${e.customerName} (${e.status}, ${fmtDay(e.expiryUtc)})`).join(' · ')}</div>}
      <Async state={s} empty={d => d.length === 0 && 'No subscriptions assigned yet.'}>{rows => (
        <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Plan</th><th>Status</th><th>Period</th><th>Usage</th><th>Actions</th></tr></thead>
          <tbody>{rows.map(x => <tr key={x.id}><td>{x.customerName}</td><td>{x.planName}</td><td><Badge value={x.status} /></td><td>{fmtDay(x.startUtc)} → {fmtDay(x.expiryUtc)}</td>
            <td>{x.usedSubmissions}/{x.maxSubmissions} <span className="muted small">({x.remainingSubmissions} left)</span></td>
            <td><div className="row">
              {x.storedStatus !== 'Cancelled' && <><button className="btn sm" onClick={() => act(x, 'renew', 30)}>Renew 30d</button>
                {x.storedStatus === 'Suspended' ? <button className="btn sm" onClick={() => act(x, 'activate')}>Activate</button> : <button className="btn sm" onClick={() => act(x, 'suspend')}>Suspend</button>}
                <button className="btn sm danger" onClick={() => act(x, 'cancel')}>Cancel</button></>}
              <button className="btn sm" onClick={() => showHistory(x)}>History</button></div></td></tr>)}</tbody></table></div>
      )}</Async>
      {assigning && <AssignPlan customers={customers.data ?? []} plans={plans.data ?? []} onClose={() => setAssigning(false)} onDone={() => { setAssigning(false); s.reload(); customers.reload(); }} />}
      {history && <Modal title={`History — ${history.sub.customerName}`} onClose={() => setHistory(null)}>
        <div className="table-wrap"><table><thead><tr><th>When</th><th>Action</th><th>Detail</th></tr></thead><tbody>{history.items.map(h => <tr key={h.id}><td>{fmtDate(h.createdUtc)}</td><td>{h.action}</td><td>{h.detail}</td></tr>)}</tbody></table></div></Modal>}
    </div>
  );
}

function AssignPlan({ customers, plans, onClose, onDone }: { customers: Customer[]; plans: Plan[]; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ customerId: '', planId: '', status: 'Active', start: '', expiry: '' });
  const { busy, error, run } = useAction();
  const set = (k: string) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = { customerId: f.customerId, planId: f.planId, status: f.status, startUtc: f.start ? new Date(f.start).toISOString() : null, expiryUtc: f.expiry ? new Date(f.expiry).toISOString() : null };
    if ((await run(() => api.post('/api/admin/subscriptions', body))) !== undefined) onDone();
  };
  return (
    <Modal title="Assign plan" onClose={onClose}><form className="stack" onSubmit={submit}>
      {error && <div className="alert error" role="alert">{error}</div>}
      <Field label="Customer"><select required value={f.customerId} onChange={set('customerId')}><option value="">Select…</option>{customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Plan"><select required value={f.planId} onChange={set('planId')}><option value="">Select…</option>{plans.filter(p => p.isActive).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
      <Field label="Initial status"><select value={f.status} onChange={set('status')}><option>Active</option><option>Trial</option><option>Pending</option></select></Field>
      <div className="grid g2"><Field label="Start (optional)"><input type="date" value={f.start} onChange={set('start')} /></Field><Field label="Expiry (default 30 days / 14 for trial)"><input type="date" value={f.expiry} onChange={set('expiry')} /></Field></div>
      <button className="btn primary" disabled={busy}>Assign</button>
    </form></Modal>
  );
}

interface ContactReq { id: string; name: string; email: string; organization: string; kind: string; message: string; handled: boolean; createdUtc: string }
interface SubReq { id: string; customerName: string; kind: string; message: string; status: string; createdUtc: string }

export function Requests() {
  const contacts = useAsync(() => api.get<ContactReq[]>('/api/admin/contact-requests'));
  const subs = useAsync(() => api.get<SubReq[]>('/api/admin/subscription-requests'));
  const toast = useToast();
  const handle = async (id: string) => { try { await api.post(`/api/admin/contact-requests/${id}/handled`); contacts.reload(); } catch (e) { toast((e as Error).message); } };
  const resolve = async (id: string, status: string) => { try { await api.post(`/api/admin/subscription-requests/${id}/resolve`, { status }); subs.reload(); } catch (e) { toast((e as Error).message); } };
  return (
    <div className="stack"><h1>Requests</h1>
      <h2>Subscription upgrade / renewal requests</h2>
      <Async state={subs} empty={d => d.length === 0 && 'No subscription requests.'}>{rows => (
        <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Type</th><th>Message</th><th>Status</th><th>Sent</th><th></th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.id}><td>{r.customerName}</td><td>{r.kind}</td><td>{r.message || '—'}</td><td><Badge value={r.status} /></td><td>{fmtDate(r.createdUtc)}</td>
            <td>{r.status === 'Open' && <div className="row"><button className="btn sm" onClick={() => resolve(r.id, 'Resolved')}>Resolve</button><button className="btn sm danger" onClick={() => resolve(r.id, 'Rejected')}>Reject</button></div>}</td></tr>)}</tbody></table></div>
      )}</Async>
      <h2>Website contact / access requests</h2>
      <Async state={contacts} empty={d => d.length === 0 && 'No contact requests yet.'}>{rows => (
        <div className="table-wrap"><table><thead><tr><th>From</th><th>Type</th><th>Message</th><th>Received</th><th></th></tr></thead>
          <tbody>{rows.map(c => <tr key={c.id}><td><b>{c.name}</b><br /><span className="muted small">{c.email}{c.organization && ` · ${c.organization}`}</span></td><td>{c.kind}</td><td style={{ maxWidth: 360 }}>{c.message}</td><td>{fmtDate(c.createdUtc)}</td>
            <td>{c.handled ? <Badge value="Resolved" /> : <button className="btn sm" onClick={() => handle(c.id)}>Mark handled</button>}</td></tr>)}</tbody></table></div>
      )}</Async>
    </div>
  );
}

export function AdminAudits() {
  const s = useAsync(() => api.get<AuditRow[]>('/api/audits'));
  return <div className="stack"><h1>All audits</h1><Async state={s} empty={d => d.length === 0 && 'No audits yet.'}>{rows => <AuditTable rows={rows} />}</Async></div>;
}

export function AuditLog() {
  const [page, setPage] = useState(1);
  const s = useAsync(() => api.get<{ total: number; items: { id: string; userEmail: string; action: string; entity: string; entityId: string; detail: string; createdUtc: string }[] }>(`/api/admin/audit-logs?page=${page}&pageSize=50`), [page]);
  return (
    <div className="stack"><h1>Audit log</h1>
      <Async state={s} empty={d => d.items.length === 0 && 'No activity recorded yet.'}>{d => (<>
        <div className="table-wrap"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Entity</th><th>Detail</th></tr></thead>
          <tbody>{d.items.map(l => <tr key={l.id}><td>{fmtDate(l.createdUtc)}</td><td>{l.userEmail || '—'}</td><td>{l.action}</td><td>{l.entity} <span className="muted small">{l.entityId.slice(0, 8)}</span></td><td>{l.detail}</td></tr>)}</tbody></table></div>
        <div className="row"><button className="btn sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button><span className="muted small">Page {page} of {Math.max(1, Math.ceil(d.total / 50))}</span>
          <button className="btn sm" disabled={page * 50 >= d.total} onClick={() => setPage(p => p + 1)}>Next</button></div>
      </>)}</Async>
    </div>
  );
}
