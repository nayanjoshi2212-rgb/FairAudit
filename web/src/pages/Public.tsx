import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { api, type Plan } from '../api';
import { useAuth, homeFor } from '../auth';
import { Async, Badge, Field, Logo, money, useAction, useAsync } from '../ui';

export function PublicLayout() {
  const { user } = useAuth();
  return (
    <>
      <header className="topbar">
        <div className="container">
          <Link to="/" className="brand"><Logo />FairAudit</Link>
          <nav aria-label="Main">
            <NavLink to="/#features">Features</NavLink>
            <NavLink to="/#demo">Demo</NavLink>
            <NavLink to="/pricing">Pricing</NavLink>
            <NavLink to="/contact">Contact</NavLink>
            {user ? <Link className="btn primary" to={homeFor(user)}>Open workspace</Link> : <Link className="btn" to="/login">Sign in</Link>}
          </nav>
        </div>
      </header>
      <Outlet />
      <footer className="footer">
        <div className="container row spread">
          <span>© {new Date().getFullYear()} FairAudit. Statistical indicators only — not legal advice or certification.</span>
          <span className="row"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><Link to="/contact">Contact</Link></span>
        </div>
      </footer>
    </>
  );
}

const METRICS = [
  { n: 'Demographic Parity Difference', d: 'Gap between the highest and lowest favourable-decision rates across groups.', t: 'Pass ≤ 0.05 · Review ≤ 0.10 · Fail > 0.10' },
  { n: 'Equal Opportunity Difference', d: 'Gap in true-positive rates: are qualified people in each group approved equally often?', t: 'Pass ≤ 0.05 · Review ≤ 0.10 · Fail > 0.10' },
  { n: 'Disparate Impact Ratio', d: 'Lowest group selection rate divided by the highest (the “four-fifths” idea).', t: 'Pass ≥ 0.80 · Review ≥ 0.70 · Fail < 0.70' },
  { n: 'Equalized Odds Difference', d: 'Worst-case gap across both true-positive and false-positive rates.', t: 'Pass ≤ 0.05 · Review ≤ 0.10 · Fail > 0.10' },
];

export function Home() {
  return (
    <main>
      <section className="hero"><div className="container stack">
        <span className="badge Active">AI fairness auditing, done by analysts</span>
        <h1>Know whether your decisions treat every group fairly.</h1>
        <p className="lead">Submit a dataset of model decisions. A dedicated analyst runs a Fairlearn-based audit across four fairness metrics, reviews the results, and publishes a clear report with practical recommendations.</p>
        <div className="row">
          <Link className="btn primary lg" to="/contact?kind=GetStarted">Get started</Link>
          <a className="btn lg" href="#demo">Try the demo</a>
          <Link className="btn lg" to="/contact?kind=Contact">Contact sales</Link>
        </div>
      </div></section>

      <section className="section" id="features"><div className="container stack">
        <h2>Four metrics, transparent thresholds</h2>
        <div className="grid g2">{METRICS.map(m => <div className="card" key={m.n}><h3>{m.n}</h3><p>{m.d}</p><p className="small muted">{m.t}</p></div>)}</div>
        <p className="muted small">Thresholds are project-policy defaults, not universal definitions of fairness or legal compliance. Undefined metrics are never counted as passes.</p>
      </div></section>

      <section className="section alt"><div className="container stack">
        <h2>How it works</h2>
        <div className="grid g4">
          {['Submit a CSV of model decisions (and real outcomes, if you have them).', 'Your assigned analyst validates the data and configures the audit.', 'The engine computes metrics and group statistics; rules classify risk.', 'The analyst reviews and publishes your report with recommendations.'].map((t, i) =>
            <div className="step" key={i}><div className="n">{i + 1}</div><p>{t}</p></div>)}
        </div>
      </div></section>

      <Demo />

      <section className="section alt"><div className="container grid g3">
        <div className="card"><h3>Private by design</h3><p>Uploads go to private storage, are never web-served, and are only available to the owning customer’s assigned analyst. Reports are visible only to their owner once published.</p></div>
        <div className="card"><h3>Role-based access</h3><p>Customers, analysts and administrators have separate permissions enforced on the server for every request.</p></div>
        <div className="card"><h3>Honest limits</h3><p>Passing these metrics does not prove a model is fair. Every report lists its assumptions, thresholds and caveats.</p></div>
      </div></section>

      <section className="section"><div className="container stack" style={{ maxWidth: 760 }}>
        <h2>FAQ</h2>
        {[
          ['What data do I need?', 'A CSV with a decision column (model output), at least one protected attribute column, and optionally a real-outcome column for Equal Opportunity and Equalized Odds.'],
          ['Do you remove personal data?', 'Remove direct identifiers (names, emails, phone numbers, government IDs) before uploading. Protected attributes needed for the audit must remain. Pseudonymization is not a guarantee of anonymity.'],
          ['Is this legal certification?', 'No. Results are statistical indicators under documented policy thresholds, not legal advice or a compliance certificate.'],
          ['How is billing handled?', 'Subscriptions are currently managed manually by our team. Online payment is not available yet.'],
        ].map(([q, a]) => <details className="faq" key={q}><summary>{q}</summary><p>{a}</p></details>)}
      </div></section>
    </main>
  );
}

/** Interactive demo: SYNTHETIC numbers only, computed in the browser with the same policy thresholds. */
function Demo() {
  const [rateB, setRateB] = useState(52);
  const rateA = 70;
  const gap = Math.abs(rateA - rateB) / 100;
  const ratio = Math.min(rateA, rateB) / Math.max(rateA, rateB);
  const dpd = gap <= 0.05 ? 'Pass' : gap <= 0.1 ? 'Review' : 'Fail';
  const dir = ratio >= 0.8 ? 'Pass' : ratio >= 0.7 ? 'Review' : 'Fail';
  return (
    <section className="section" id="demo"><div className="container stack">
      <div className="row"><h2 style={{ margin: 0 }}>Interactive demo</h2><span className="demo-tag">SYNTHETIC EXAMPLE DATA</span></div>
      <p className="muted">Two made-up groups of 500 applicants. Move the slider to change Group B’s approval rate and watch the metrics and their classification change. No real data is used or sent anywhere.</p>
      <div className="card stack">
        <label className="field"><span>Group B approval rate: {rateB}%</span><input type="range" min={20} max={80} value={rateB} onChange={e => setRateB(+e.target.value)} aria-label="Group B approval rate" /></label>
        <div className="grid g2">
          {[['Group A', rateA], ['Group B', rateB]].map(([g, r]) => (
            <div key={g}><div className="row spread"><b>{g}</b><span>{r}% approved</span></div><div className="bar" aria-hidden><i style={{ width: `${r}%` }} /></div></div>
          ))}
        </div>
        <div className="grid g2">
          <div className="card flat"><div className="stat-label">Demographic parity difference</div><div className="stat">{gap.toFixed(2)}</div><Badge value={dpd} /></div>
          <div className="card flat"><div className="stat-label">Disparate impact ratio</div><div className="stat">{ratio.toFixed(2)}</div><Badge value={dir} /></div>
        </div>
        <p className="small muted">Example only. A real audit also covers equal opportunity and equalized odds when real outcomes are supplied, and carries sample-size warnings.</p>
      </div>
    </div></section>
  );
}

export function PlanCards({ plans, action }: { plans: Plan[]; action?: (p: Plan) => ReactNode }) {
  const [yearly, setYearly] = useState(false);
  return (
    <div className="stack">
      <div className="row"><label className="check"><input type="checkbox" checked={yearly} onChange={e => setYearly(e.target.checked)} />Show yearly pricing</label></div>
      <div className="grid g3">
        {plans.map((p, i) => (
          <div key={p.id} className={`card plan ${i === 1 ? 'featured' : ''}`}>
            <h3>{p.name}</h3><p className="muted">{p.description}</p>
            <div className="price">{money(yearly ? p.yearlyPrice : p.monthlyPrice, p.currency)}<span className="muted small"> / {yearly ? 'year' : 'month'}</span></div>
            {!p.isPriceConfirmed && <span className="demo-tag">Proposed pricing — not final</span>}
            <ul>{p.features.map(f => <li key={f}>{f}</li>)}</ul>
            <p className="small muted">{p.maxSubmissions} submissions · {p.maxUploadMb} MB max upload · {p.storageMb} MB storage<br />{p.reportAccess} · {p.supportLevel}</p>
            {action ? action(p) : <Link className={`btn ${i === 1 ? 'primary' : ''}`} to={`/contact?kind=GetStarted&plan=${encodeURIComponent(p.name)}`}>Get started</Link>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Pricing() {
  const state = useAsync(() => api.get<Plan[]>('/api/public/plans'));
  return (
    <main className="section"><div className="container stack">
      <h1>Pricing</h1>
      <div className="alert info">Prices shown are <b>proposed sample pricing</b> and are not a confirmed offer. Subscriptions are arranged with our team; no online payment is taken.</div>
      <Async state={state} empty={d => d.length === 0 && 'No plans are available right now.'}>{plans => (
        <>
          <PlanCards plans={plans} />
          <h2>Compare plans</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>Feature</th>{plans.map(p => <th key={p.id}>{p.name}</th>)}</tr></thead>
            <tbody>
              {([['Submissions per period', (p: Plan) => p.maxSubmissions], ['Max upload size', (p: Plan) => `${p.maxUploadMb} MB`], ['Storage', (p: Plan) => `${p.storageMb} MB`], ['Report access', (p: Plan) => p.reportAccess], ['Support', (p: Plan) => p.supportLevel]] as [string, (p: Plan) => string | number][])
                .map(([l, f]) => <tr key={l}><td><b>{l}</b></td>{plans.map(p => <td key={p.id}>{f(p)}</td>)}</tr>)}
            </tbody>
          </table></div>
        </>
      )}</Async>
    </div></main>
  );
}

export function Contact() {
  const q = new URLSearchParams(window.location.search);
  const [done, setDone] = useState(false);
  const { busy, error, run } = useAction();
  const [f, setF] = useState({ name: '', email: '', organization: '', kind: q.get('kind') ?? 'Contact', message: q.get('plan') ? `I'm interested in the ${q.get('plan')} plan.` : '' });
  const set = (k: string) => (e: { target: { value: string } }) => setF(s => ({ ...s, [k]: e.target.value }));
  const submit = async (e: FormEvent) => { e.preventDefault(); if (await run(() => api.post('/api/public/contact', f)) !== undefined) setDone(true); };
  return (
    <main className="section"><div className="container" style={{ maxWidth: 640 }}>
      <h1>Talk to us</h1>
      <p className="muted">Request access, a demo, or sales information. A member of our team will review your request.</p>
      {done ? <div className="alert ok" role="status">Thanks — your request has been received. We’ll be in touch.</div> : (
        <form className="card stack" onSubmit={submit}>
          {error && <div className="alert error" role="alert">{error}</div>}
          <Field label="Name"><input required value={f.name} onChange={set('name')} maxLength={200} autoComplete="name" /></Field>
          <Field label="Work email"><input required type="email" value={f.email} onChange={set('email')} autoComplete="email" /></Field>
          <Field label="Organization"><input value={f.organization} onChange={set('organization')} maxLength={200} autoComplete="organization" /></Field>
          <Field label="I’d like to"><select value={f.kind} onChange={set('kind')}><option value="GetStarted">Get started</option><option value="Demo">Book a demo</option><option value="Contact">Contact sales</option></select></Field>
          <Field label="Message"><textarea required value={f.message} onChange={set('message')} maxLength={4000} /></Field>
          <button className="btn primary" disabled={busy}>{busy ? 'Sending…' : 'Send request'}</button>
        </form>
      )}
    </div></main>
  );
}

export const Legal = ({ title }: { title: string }) => (
  <main className="section"><div className="container" style={{ maxWidth: 760 }}>
    <h1>{title}</h1>
    <div className="alert warn">Draft text — pending legal review before production use.</div>
    {title === 'Privacy policy' ? (
      <><p>FairAudit processes datasets that customers choose to submit for fairness auditing. Uploaded files are stored privately and are accessible only to the owning customer’s assigned analyst and platform administrators. Please remove direct identifiers (names, email addresses, phone numbers, government IDs) before uploading; protected attributes needed for the audit should remain.</p>
        <p>Pseudonymization reduces risk but does not guarantee anonymity. Retention and deletion rules are agreed per customer. Sensitive actions are recorded in an audit log that does not contain dataset contents.</p></>
    ) : (
      <><p>FairAudit reports are statistical indicators computed under documented project-policy thresholds. They are not legal advice, certification, or proof that a model is or is not fair. Customers are responsible for having the right to submit the data they upload.</p>
        <p>Subscriptions are currently managed manually. No online payment is processed in this version.</p></>
    )}
  </div></main>
);
