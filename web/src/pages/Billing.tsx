import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api, type AdminPayment, type BillingInfo, type Plan } from '../api';
import { Async, Badge, Empty, fmtDate, fmtDay, money, useAction, useAsync, useConfirm, useToast } from '../ui';

const price = (p: Plan, interval: string) => (interval === 'Yearly' ? p.yearlyPrice : p.monthlyPrice);

/** Customer: pay online, auto-renew, invoices. Renders nothing while payments are switched off. */
export function BillingPanel({ onChanged }: { onChanged: () => void }) {
  const b = useAsync(() => api.get<BillingInfo>('/api/me/billing'));
  const plans = useAsync(() => api.get<Plan[]>('/api/public/plans'));
  const toast = useToast();
  const { ask, node } = useConfirm();
  const [interval, setInterval] = useState('Monthly');
  const [planId, setPlanId] = useState('');
  const { busy, error, run } = useAction();

  return (
    <Async state={b}>{d => {
      if (!d.enabled) return null;
      const paid = d.subscription?.paid ?? false;
      const pay = async () => {
        const r = await run(() => api.post<{ url: string }>('/api/me/billing/checkout', { planId, interval }));
        if (r) window.location.assign(r.url);
      };
      const stopRenew = () => ask('Turn off auto-renew? Your current paid period keeps running, but it will not renew afterwards.', async () => {
        const r = await run(() => api.post('/api/me/billing/auto-renew', { enabled: false }));
        if (r !== undefined) { toast('Auto-renew is off.'); b.reload(); onChanged(); }
      });
      return (<>
        {node}
        <div className="card stack">
          <h2>Pay online</h2>
          {d.simulated && <div className="alert info">Test mode: no real money is taken. You will see a simulated payment page.</div>}
          {paid && d.subscription?.autoRenew && (
            <div className="row spread"><span>Auto-renew is <b>on</b> ({d.subscription.interval?.toLowerCase()}).</span><button className="btn sm" disabled={busy} onClick={stopRenew}>Turn off auto-renew</button></div>
          )}
          {paid && !d.subscription?.autoRenew && <div className="alert warn">Auto-renew is off. Choose a plan below to subscribe again.</div>}
          {error && <div className="alert error" role="alert">{error}</div>}
          <div className="row">
            <label className="field"><span>Billing</span>
              <select value={interval} onChange={e => setInterval(e.target.value)}><option>Monthly</option><option>Yearly</option></select></label>
          </div>
          <div className="grid g3">
            {plans.data?.filter(p => price(p, interval) > 0).map(p => (
              <label key={p.id} className="card" style={{ cursor: 'pointer', outline: planId === p.id ? '2px solid var(--brand, #1f9e94)' : undefined }}>
                <div className="row spread"><b>{p.name}</b><input type="radio" name="plan" aria-label={`Choose ${p.name}`} checked={planId === p.id} onChange={() => setPlanId(p.id)} /></div>
                <div className="stat">{money(price(p, interval), p.currency)}</div>
                <div className="small muted">per {interval === 'Yearly' ? 'year' : 'month'}{d.gstPercent > 0 && ` + ${d.gstPercent}% GST`}</div>
                <div className="small muted">{p.maxSubmissions} submissions · {p.maxUploadMb} MB upload</div>
              </label>
            ))}
          </div>
          <p className="small muted">Your plan renews automatically each {interval === 'Yearly' ? 'year' : 'month'}. You can turn auto-renew off at any time; the period you paid for keeps running. If a payment fails, your subscription is suspended and new submissions pause until the payment is resolved or an administrator reactivates it.</p>
          <div><button className="btn primary" disabled={busy || !planId} onClick={pay}>{busy ? 'Opening payment…' : 'Pay & subscribe'}</button></div>
        </div>

        <h2>Invoices</h2>
        {d.invoices.length === 0 ? <Empty>No invoices yet.</Empty> : (
          <div className="table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Plan</th><th>Total</th><th></th></tr></thead>
            <tbody>{d.invoices.map(i => <tr key={i.id}><td>{i.number}</td><td>{fmtDay(i.issuedUtc)}</td><td>{i.planName} ({i.interval.toLowerCase()})</td><td>{money(i.total, i.currency)}</td>
              <td><button className="btn sm" onClick={() => api.download(`/api/me/billing/invoices/${i.id}/pdf`, `invoice-${i.number}.pdf`).catch(e => toast((e as Error).message))}>Download PDF</button></td></tr>)}</tbody></table></div>
        )}
        {d.payments.length > 0 && (<>
          <h2>Payments</h2>
          <div className="table-wrap"><table><thead><tr><th>Date</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>{d.payments.map(p => <tr key={p.id}><td>{fmtDate(p.createdUtc)}</td><td>{money(p.amount, p.currency)}</td><td><Badge value={p.status} />{p.failureReason && <span className="small muted"> {p.failureReason}</span>}</td></tr>)}</tbody></table></div>
        </>)}
      </>);
    }}</Async>
  );
}

interface SimInfo { id: string; plan: string; interval: string; amount: number; currency: string; status: string }

/** Development only: stands in for the gateway's hosted payment page. */
export function SimulatedCheckout() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const s = useAsync(() => api.get<SimInfo>(`/api/me/billing/simulate/${id}`), [id]);
  const { busy, error, run } = useAction();
  const go = async (outcome: 'success' | 'failure') => {
    const r = await run(() => api.post(`/api/me/billing/simulate/${id}`, { outcome }));
    if (r !== undefined) { toast(outcome === 'success' ? 'Payment successful.' : 'Payment failed.'); nav('/portal/subscription'); }
  };
  return (
    <div className="stack"><h1>Test payment</h1>
      <Async state={s}>{d => (
        <div className="card stack" style={{ maxWidth: 520 }}>
          <div className="alert info">This is a simulated payment page for development. No real money is taken.</div>
          {error && <div className="alert error" role="alert">{error}</div>}
          <div><b>{d.plan}</b> ({d.interval.toLowerCase()})</div>
          <div className="stat">{money(d.amount, d.currency)}</div>
          <div className="row">
            <button className="btn primary" disabled={busy} onClick={() => go('success')}>Pay successfully</button>
            <button className="btn danger" disabled={busy} onClick={() => go('failure')}>Simulate failed payment</button>
          </div>
        </div>
      )}</Async>
    </div>
  );
}

/** Super Admin: every payment and its invoice. Read only. */
export function AdminPayments() {
  const s = useAsync(() => api.get<AdminPayment[]>('/api/admin/billing/payments'));
  const toast = useToast();
  return (
    <div className="stack"><h1>Payments</h1>
      <Async state={s} empty={r => r.length === 0 && <Empty>No payments yet.</Empty>}>{rows => (
        <div className="table-wrap"><table><thead><tr><th>Date</th><th>Customer</th><th>Plan</th><th>Amount</th><th>Status</th><th>Invoice</th></tr></thead>
          <tbody>{rows.map(p => <tr key={p.id}><td>{fmtDate(p.createdUtc)}</td><td>{p.customerName}</td><td>{p.planName}</td><td>{money(p.amount, p.currency)}</td>
            <td><Badge value={p.status} />{p.failureReason && <div className="small muted">{p.failureReason}</div>}</td>
            <td>{p.invoiceId ? <button className="btn sm" onClick={() => api.download(`/api/admin/billing/invoices/${p.invoiceId}/pdf`, `invoice-${p.invoiceNumber}.pdf`).catch(e => toast((e as Error).message))}>{p.invoiceNumber}</button> : '—'}</td></tr>)}</tbody></table></div>
      )}</Async>
    </div>
  );
}
