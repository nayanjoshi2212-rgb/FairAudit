/* Verbatim application logic from the user's HTML prototype (index.html). */
/* Wrapped in one function so it can be started from a React useEffect. */
/* Not rewritten — every view, action handler and render() call is unchanged. */

export function mountFairAudit() {
/* ============ constants ============ */
const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#39B3AA"/><rect x="8" y="10" width="6" height="14" rx="1.5" fill="#fff"/><rect x="18" y="15" width="6" height="9" rx="1.5" fill="#fff" opacity=".75"/><path d="M6 10h20" stroke="#fff" stroke-width="1.6" stroke-dasharray="2.5 2.5"/></svg>';

const ICONS = {
  home:'<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.4 3.5 5.2"/>',
  archive:'<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
  upload:'<path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  file:'<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  logout:'<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l-5-5 5-5M5 12h11"/>',
  moon:'<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
  download:'<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  people:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>',
  alert:'<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>'
};
const ico = n => `<span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg></span>`;

const METRIC_ORDER = ['dpd','eod','dir','eo'];
const METRICS = {
  dpd:{name:'Demographic parity difference', kind:'diff', needsTruth:false, fn:'demographic_parity_difference()', plain:'Gap in the rate of positive decisions between groups.'},
  eod:{name:'Equal opportunity difference', kind:'diff', needsTruth:true, fn:'MetricFrame(true_positive_rate).difference()', plain:'Gap in how often truly qualified people get a positive decision.'},
  dir:{name:'Disparate impact ratio', kind:'ratio', needsTruth:false, fn:'demographic_parity_ratio()', plain:'Lowest group\u2019s positive rate divided by the highest group\u2019s.'},
  eo:{name:'Equalized odds difference', kind:'diff', needsTruth:true, fn:'equalized_odds_difference()', plain:'Largest gap in true-positive or false-positive rates between groups.'}
};

const DOMAINS = {
  Lending:{noun:'applicants', verb:'approves', outcome:'approved', qualified:'who went on to repay'},
  Hiring:{noun:'candidates', verb:'shortlists', outcome:'shortlisted', qualified:'who were qualified for the role'},
  Healthcare:{noun:'patients', verb:'prioritizes', outcome:'prioritized', qualified:'who needed urgent care'}
};

const BASE = {
  gender:{label:'Gender', groups:[
    {g:'Male', share:6912/12480, sel:.64, tpr:.82, fpr:.21},
    {g:'Female', share:5568/12480, sel:.46, tpr:.73, fpr:.07}]},
  age_group:{label:'Age group', groups:[
    {g:'18\u201325', share:2184/12480, sel:.41, tpr:.70, fpr:.09},
    {g:'26\u201340', share:5106/12480, sel:.62, tpr:.83, fpr:.18},
    {g:'41\u201360', share:3870/12480, sel:.66, tpr:.85, fpr:.22},
    {g:'60+', share:1320/12480, sel:.49, tpr:.74, fpr:.12}]}
};

const SAMPLE = {
  name:'loan_approvals_sep2026.csv', rows:12480, sizeKB:418,
  cols:['applicant_id','gender','age_group','income_band','credit_history','employment_type','zip_region','loan_amount','actual_repaid','model_decision'],
  types:['text','categorical','categorical','categorical','categorical','categorical','categorical','numeric','binary','binary'],
  preview:[
    ['A-100231','Female','26\u201340','Middle','Good','Salaried','West','350000','1','0'],
    ['A-100232','Male','41\u201360','High','Good','Self-employed','North','1200000','1','1'],
    ['A-100233','Female','18\u201325','Low','Limited','Salaried','East','150000','1','0'],
    ['A-100234','Male','26\u201340','Middle','Fair','Salaried','West','500000','0','1'],
    ['A-100235','Female','60+','Middle','Good','Retired','South','275000','1','1'],
    ['A-100236','Male','18\u201325','Low','Limited','Contract','East','120000','0','0']
  ]
};

const RUN_STEPS = [
  ['Audit request sent','Your dataset and settings are sent to the .NET Web API.'],
  ['Dataset validated','Columns, missing values and group sizes are checked.'],
  ['Fairness metrics computed','The Python service runs Fairlearn across each group.'],
  ['Results saved','Metrics and report content are stored in SQL Server.'],
  ['Report and recommendations ready','Rules turn the metrics into findings and next steps.']
];

/* ============ state ============ */
const state = {
  route:'login', user:null, authMode:'signin', loginRole:'admin', navOpen:false,
  dataset:null, cfg:null, pendingAudit:null, runStep:0,
  currentAuditId:null, reportAttr:null,
  thresholds:{gap:0.10, ratio:0.80},
  hf:{q:'', domain:'all', risk:'all'},
  selected:new Set(),
  users:[
    {name:'Harshad Baldaniya', email:'harshad@fairaudit.demo', role:'admin', active:true, last:'2026-09-15'},
    {name:'Nayan Joshi', email:'nayan@fairaudit.demo', role:'analyst', active:true, last:'2026-09-14'},
    {name:'Ans Dudhat', email:'ans@fairaudit.demo', role:'analyst', active:true, last:'2026-09-12'},
    {name:'Priya Mehta', email:'priya.compliance@fairaudit.demo', role:'analyst', active:true, last:'2026-09-09'},
    {name:'Rahul Shah', email:'rahul@fairaudit.demo', role:'analyst', active:false, last:'2026-07-30'}
  ],
  audits:[
    {id:'a1', name:'Loan approval model v3, Q3 review', dataset:'loan_approvals_2026_q3.csv', domain:'Lending', rows:12480, factor:1.0, model:'loan-approval', analyst:'Harshad Baldaniya', date:'2026-09-14', retention:'3 years'},
    {id:'a2', name:'Resume screening model', dataset:'candidate_shortlist.csv', domain:'Hiring', rows:8240, factor:0.55, model:'resume', analyst:'Nayan Joshi', date:'2026-09-11', retention:'3 years'},
    {id:'a3', name:'ICU triage priority scores', dataset:'triage_scores_ward4.csv', domain:'Healthcare', rows:5310, factor:0.3, model:'triage', analyst:'Ans Dudhat', date:'2026-09-08', retention:'Keep'},
    {id:'a4', name:'Credit limit model v2', dataset:'credit_limits_aug.csv', domain:'Lending', rows:15020, factor:0.8, model:'credit-limit', analyst:'Harshad Baldaniya', date:'2026-09-02', retention:'3 years'},
    {id:'a5', name:'Campus hiring shortlist', dataset:'campus_drive_2026.csv', domain:'Hiring', rows:2960, factor:0.2, model:'campus', analyst:'Nayan Joshi', date:'2026-08-28', retention:'1 year'},
    {id:'a6', name:'Loan approval model v2, Q2 review', dataset:'loan_approvals_2026_q2.csv', domain:'Lending', rows:11870, factor:1.25, model:'loan-approval', analyst:'Harshad Baldaniya', date:'2026-08-21', retention:'3 years'},
    {id:'a7', name:'Appointment no-show predictor', dataset:'clinic_appointments.csv', domain:'Healthcare', rows:9400, factor:0.45, model:'noshow', analyst:'Ans Dudhat', date:'2026-08-17', retention:'1 year'},
    {id:'a8', name:'Interview scoring rubric', dataset:'interview_scores.csv', domain:'Hiring', rows:1840, factor:0.7, model:'interview', analyst:'Priya Mehta', date:'2026-08-10', retention:'3 years'}
  ].map(a => ({attrs:['gender','age_group'], metrics:[...METRIC_ORDER], archived:false, deleted:false, demo:false, ...a}))
};

/* ============ helpers ============ */
const root = document.getElementById('root');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct = v => (v*100).toFixed(1).replace(/\.0$/,'') + '%';
const fmt = v => Number(v).toFixed(2);
const pp = v => Math.round(v*100);
const r2 = v => Math.round(v*100)/100;
const num = n => Number(n).toLocaleString('en-IN');
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const fdate = iso => { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return `${d} ${MONTHS[m-1]} ${y}`; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const initials = n => n.split(/\s+/).filter(Boolean).map(p => p[0]).slice(0,2).join('').toUpperCase();
const liveAudits = () => state.audits.filter(a => !a.deleted);
const getAudit = id => state.audits.find(a => a.id === id && !a.deleted);
const glabel = (attr, g) => attr === 'gender' ? g.toLowerCase() : g;
const gp = (attr, g, noun) => attr === 'gender' ? `${g.toLowerCase()} ${noun}` : `${noun} aged ${g}`;

function groupsFor(a, attr){
  const base = BASE[attr].groups, f = a.factor;
  const mean = k => base.reduce((s, g) => s + g[k], 0) / base.length;
  const m = {sel:mean('sel'), tpr:mean('tpr'), fpr:mean('fpr')};
  const cl = v => Math.max(0.01, Math.min(0.99, v));
  return base.map(g => ({
    g:g.g, share:g.share, count:Math.max(1, Math.round(g.share * a.rows)),
    sel:cl(m.sel + (g.sel - m.sel) * f), tpr:cl(m.tpr + (g.tpr - m.tpr) * f), fpr:cl(m.fpr + (g.fpr - m.fpr) * f)
  }));
}
function metricsFor(gs){
  const span = k => Math.max(...gs.map(g => g[k])) - Math.min(...gs.map(g => g[k]));
  const sels = gs.map(g => g.sel);
  return {dpd:r2(span('sel')), eod:r2(span('tpr')), dir:r2(Math.min(...sels)/Math.max(...sels)), eo:r2(Math.max(span('tpr'), span('fpr'))), fprGap:r2(span('fpr'))};
}
function status(k, v){
  const t = state.thresholds, e = 1e-9;
  if (METRICS[k].kind === 'ratio') return v >= t.ratio + 0.10 - e ? 'pass' : v >= t.ratio - e ? 'warn' : 'fail';
  return v <= t.gap/2 + e ? 'pass' : v <= t.gap + e ? 'warn' : 'fail';
}
const STATUS_LABEL = {pass:'Pass', warn:'Review', fail:'Fail'};
const pill = s => `<span class="pill ${s}">${STATUS_LABEL[s] || s}</span>`;
function auditChecks(a){
  const out = [];
  a.attrs.forEach(attr => { const m = metricsFor(groupsFor(a, attr)); a.metrics.forEach(k => out.push(status(k, m[k]))); });
  return out;
}
function auditRisk(a){
  const c = auditChecks(a);
  return c.includes('fail') ? 'High' : c.includes('warn') ? 'Medium' : 'Low';
}
const RISK_CLASS = {High:'fail', Medium:'warn', Low:'pass'};
const riskPill = r => `<span class="pill ${RISK_CLASS[r]}">${r} risk</span>`;
function prevAudit(a){
  const list = liveAudits().filter(x => x.model === a.model && x.id !== a.id && x.date < a.date);
  list.sort((x, y) => y.date.localeCompare(x.date));
  return list[0] || null;
}

/* ============ rule-based report logic ============ */
function summaryFor(a, attr, gs, m){
  const d = DOMAINS[a.domain], L = BASE[attr].label.toLowerCase(), t = state.thresholds;
  const s = [...gs].sort((x, y) => y.sel - x.sel), hi = s[0], lo = s[s.length-1];
  let txt = `For ${L}, the model ${d.verb} ${pct(hi.sel)} of ${gp(attr, hi.g, d.noun)} but only ${pct(lo.sel)} of ${gp(attr, lo.g, d.noun)}.`;
  if (a.metrics.includes('dir')) txt += ` That is ${pp(m.dir)}% of the higher rate, ${m.dir < t.ratio ? 'below' : 'within'} the ${pp(t.ratio)}% guideline.`;
  if (a.metrics.includes('eod')) txt += ` Among ${d.noun} ${d.qualified}, positive decisions differ by ${pp(m.eod)} percentage points between groups.`;
  if (a.metrics.includes('eo')) txt += status('eo', m.eo) === 'pass' ? ' Error rates are similar across groups.' : ' Mistakes are not spread evenly: some groups are wrongly accepted or wrongly rejected more often than others.';
  return txt;
}
function findingsFor(a, attr, gs, m){
  const t = state.thresholds, out = [];
  a.metrics.forEach(k => {
    const s = status(k, m[k]);
    if (s === 'pass') return;
    const lim = METRICS[k].kind === 'ratio'
      ? (s === 'fail' ? `below the ${fmt(t.ratio)} limit` : `close to the ${fmt(t.ratio)} limit`)
      : (s === 'fail' ? `above the ${fmt(t.gap)} limit` : `close to the ${fmt(t.gap)} limit`);
    out.push({s, text:`${METRICS[k].name} is ${fmt(m[k])}, ${lim}.`});
  });
  if (!out.length) out.push({s:'pass', text:'All selected metrics are within limits for this attribute.'});
  gs.filter(g => g.share < 0.12).forEach(g => out.push({s:'info', text:`The ${glabel(attr, g.g)} group has ${num(g.count)} records (${pct(g.share)}), so its estimates are less certain.`}));
  return out;
}
function recommendationsFor(a){
  const d = DOMAINS[a.domain], t = state.thresholds, recs = [], dpdFail = [];
  let anyFail = false;
  const has = k => a.metrics.includes(k);
  a.attrs.forEach(attr => {
    const gs = groupsFor(a, attr), m = metricsFor(gs), L = BASE[attr].label.toLowerCase();
    const st = k => status(k, m[k]);
    if (a.metrics.some(k => st(k) === 'fail')) anyFail = true;
    const bySel = [...gs].sort((x, y) => x.sel - y.sel), lo = bySel[0], hi = bySel[bySel.length-1];
    if (has('dir') && st('dir') !== 'pass'){
      const f = st('dir') === 'fail';
      recs.push({priority:f ? 'High' : 'Medium',
        title:`Investigate why ${gp(attr, lo.g, d.noun)} are ${d.outcome} less often`,
        body:`They receive a positive decision at ${pp(m.dir)}% of the rate of ${gp(attr, hi.g, d.noun)}. Check which input features drive negative decisions for this group and whether any act as a proxy for ${L}, such as region or income band.`,
        rule:`Disparate impact ratio (${L}) = ${fmt(m.dir)} < ${fmt(f ? t.ratio : t.ratio + 0.1)}`});
    }
    if (has('dpd') && st('dpd') === 'fail') dpdFail.push(L);
    if (has('eod') && st('eod') !== 'pass'){
      const f = st('eod') === 'fail';
      const lowT = [...gs].sort((x, y) => x.tpr - y.tpr)[0];
      recs.push({priority:f ? 'High' : 'Medium',
        title:`Check outcome labels for ${gp(attr, lowT.g, d.noun)}`,
        body:`Among ${d.noun} ${d.qualified}, those in the ${glabel(attr, lowT.g)} group get a positive decision ${pp(m.eod)} points less often than the best-served group. Confirm that historical outcomes were recorded the same way for every group before retraining.`,
        rule:`Equal opportunity difference (${L}) = ${fmt(m.eod)} > ${fmt(f ? t.gap : t.gap/2)}`});
    }
    if (has('eo') && st('eo') === 'fail' && m.fprGap > m.eod){
      recs.push({priority:'Medium',
        title:`Compare false-positive rates across ${L} groups`,
        body:`False-positive rates differ by ${pp(m.fprGap)} points between groups, so errors fall unevenly. The model team can evaluate a post-processing method such as Fairlearn\u2019s ThresholdOptimizer offline, then re-audit the new outputs.`,
        rule:`Equalized odds difference (${L}) = ${fmt(m.eo)} > ${fmt(t.gap)}`});
    }
    gs.filter(g => g.share < 0.12).forEach(g => recs.push({priority:'Low',
      title:`Collect more records for ${gp(attr, g.g, d.noun)}`,
      body:`Only ${num(g.count)} rows (${pct(g.share)}) belong to this group, so its rates are less certain. More records will make future audits more reliable.`,
      rule:`Group share (${glabel(attr, g.g)}) = ${pct(g.share)} < 12%`}));
  });
  if (dpdFail.length) recs.push({priority:'High',
    title:'Rebalance the training data before the next model version',
    body:`Positive decision rates differ by more than ${fmt(t.gap)} for ${dpdFail.join(' and ')}. Reweight or resample the training records so each group is fairly represented, then run this audit again on the new model\u2019s output.`,
    rule:`Demographic parity difference > ${fmt(t.gap)} (${dpdFail.join(', ')})`});
  if (anyFail) recs.push({priority:'Low',
    title:'Record this audit in the model risk file',
    body:'Share this report with the compliance team and schedule a follow-up audit after changes are made, so progress can be compared in audit history.',
    rule:'At least one metric exceeds its limit'});
  else if (!recs.some(r => r.priority !== 'Low')) recs.push({priority:'Low',
    title:'Keep auditing on a regular schedule',
    body:'All selected metrics are within limits. Re-run the audit whenever the model or its input data changes.',
    rule:'All selected metrics within limits'});
  const order = {High:0, Medium:1, Low:2};
  return recs.sort((x, y) => order[x.priority] - order[y.priority]);
}

/* ============ charts ============ */
function band(k, v, prev){
  const t = state.thresholds, W = 560, x0 = 14, x1 = 546;
  let lo, hi, zones, ticks;
  if (METRICS[k].kind === 'ratio'){
    lo = 0.5; hi = 1.0;
    const p = Math.min(1, t.ratio + 0.1);
    zones = [[lo, t.ratio, 'fail'], [t.ratio, p, 'warn'], [p, hi, 'pass']];
    ticks = [...new Set([lo, t.ratio, p, hi])];
  } else {
    lo = 0; hi = 0.30;
    zones = [[0, t.gap/2, 'pass'], [t.gap/2, t.gap, 'warn'], [t.gap, hi, 'fail']];
    ticks = [0, t.gap/2, t.gap, hi];
  }
  const X = val => x0 + (Math.max(lo, Math.min(hi, val)) - lo) / (hi - lo) * (x1 - x0);
  const z = zones.filter(([a, b]) => b > a).map(([a, b, s]) =>
    `<rect x="${X(a)}" y="20" width="${Math.max(0, X(b) - X(a))}" height="10" style="fill:var(--${s}-bg)"/>`).join('');
  const tk = ticks.map(tv => `<text x="${X(tv)}" y="46" text-anchor="middle" style="fill:var(--muted);font-size:11px">${fmt(tv)}</text>`).join('');
  const pv = prev == null ? '' : `<circle cx="${X(prev)}" cy="25" r="5.5" style="fill:var(--surface);stroke:var(--muted);stroke-width:1.5;stroke-dasharray:2 2"/>`;
  const s = status(k, v);
  return `<svg viewBox="0 0 ${W} 50" role="img" aria-label="${METRICS[k].name} ${fmt(v)} on a scale from ${fmt(lo)} to ${fmt(hi)}">
    <rect x="${x0}" y="20" width="${x1-x0}" height="10" rx="2" style="fill:var(--ice)"/>${z}${pv}
    <line x1="${X(v)}" x2="${X(v)}" y1="11" y2="39" style="stroke:var(--${s});stroke-width:2.5"/>
    <circle cx="${X(v)}" cy="25" r="6.5" style="fill:var(--${s});stroke:var(--surface);stroke-width:2"/>
    ${tk}</svg>`;
}
const COLORS = ['var(--c1)','var(--c2)','var(--c3)','var(--c4)'];
function groupChart(gs, showTruth){
  const ms = [['sel','Positive decision rate']].concat(showTruth ? [['tpr','True positive rate'],['fpr','False positive rate']] : []);
  const W = 620, H = 250, pl = 40, pr = 8, pt = 18, pb = 40, ph = H - pt - pb, pw = W - pl - pr;
  const slot = pw / ms.length, n = gs.length, gap = 5;
  const bw = Math.min(40, (Math.min(slot, 200) - 36 - gap*(n-1)) / n);
  const Y = v => pt + ph - v * ph;
  let out = '';
  [0, .25, .5, .75, 1].forEach(v => {
    out += `<line x1="${pl}" x2="${W-pr}" y1="${Y(v)}" y2="${Y(v)}" style="stroke:var(--line)"/>`;
    out += `<text x="${pl-8}" y="${Y(v)+4}" text-anchor="end" style="fill:var(--muted);font-size:11px">${v*100}%</text>`;
  });
  ms.forEach(([k, label], i) => {
    const cx = pl + slot*i + slot/2, total = n*bw + (n-1)*gap, sx = cx - total/2;
    gs.forEach((g, j) => {
      const x = sx + j*(bw + gap), y = Y(g[k]);
      out += `<rect x="${x}" y="${y}" width="${bw}" height="${pt + ph - y}" rx="2" style="fill:${COLORS[j]}"><title>${esc(g.g)}: ${pct(g[k])}</title></rect>`;
      out += `<text x="${x + bw/2}" y="${y - 5}" text-anchor="middle" style="fill:var(--ink);font-size:10.5px;font-weight:600">${Math.round(g[k]*100)}</text>`;
    });
    out += `<text x="${cx}" y="${H - 14}" text-anchor="middle" style="fill:var(--ink);font-size:12px;font-weight:600">${label}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Group comparison of decision and error rates">${out}</svg>`;
}
const groupLegend = gs => `<div class="legend">${gs.map((g, j) => `<span><i style="background:${COLORS[j]}"></i>${esc(g.g)}</span>`).join('')}</div>`;

/* ============ shell ============ */
function navItem(route, label, icon, also = []){
  const on = state.route === route || also.includes(state.route);
  return `<button class="nav-item ${on ? 'active' : ''}" data-action="go" data-to="${route}" ${on ? 'aria-current="page"' : ''}>${ico(icon)}<span>${label}</span></button>`;
}
function shell(v){
  const u = state.user, admin = u.role === 'admin';
  return `<div class="app">
  <aside class="side ${state.navOpen ? 'open' : ''}" aria-label="Main navigation">
    <div class="brand">${LOGO}<div><strong>FairAudit</strong><small>Bias detection and fairness auditing</small></div></div>
    <nav>
      <p class="navhead">Workspace</p>
      ${navItem('dashboard','Dashboard','home')}
      ${navItem('upload','New audit','plus',['configure','running'])}
      ${navItem('history','Audit history','clock',['report'])}
      ${admin ? `<p class="navhead">Administration</p>${navItem('users','Users and access','users')}${navItem('records','Report records','archive')}` : ''}
    </nav>
    <div class="side-foot">
      <div class="avatar">${initials(u.name)}</div>
      <div class="who"><strong>${esc(u.name)}</strong><span>${u.role}</span></div>
      <button class="icon-btn" data-action="logout" title="Sign out" aria-label="Sign out">${ico('logout')}</button>
    </div>
  </aside>
  <div class="scrim ${state.navOpen ? 'show' : ''}" data-action="menu"></div>
  <div class="main">
    <header class="top">
      <button class="icon-btn menu-btn" data-action="menu" aria-label="Open menu">${ico('menu')}</button>
      <div class="top-title"><h1>${v.title}</h1>${v.sub ? `<p>${v.sub}</p>` : ''}</div>
      <div class="top-actions">${v.actions || ''}<button class="icon-btn" data-action="theme" title="Switch light or dark theme" aria-label="Switch theme">${ico('moon')}</button></div>
    </header>
    <main class="content">${v.body}</main>
  </div></div>`;
}
function stepper(cur){
  const steps = ['Upload data','Configure audit','Run analysis','View report'];
  return `<ol class="stepper">${steps.map((s, i) => `<li class="${i < cur ? 'done' : i === cur ? 'cur' : ''}" ${i === cur ? 'aria-current="step"' : ''}><span class="n">${i < cur ? ico('check') : i + 1}</span><span class="t">${s}</span></li>`).join('')}</ol>`;
}

/* ============ views ============ */
function viewAuth(){
  const reg = state.authMode === 'register';
  return `<div class="auth">
  <section class="auth-art">
    <div class="brand">${LOGO}<div><strong>FairAudit</strong><small>AI-based bias detection and fairness auditing</small></div></div>
    <div class="auth-copy">
      <h2>Measure how fairly your automated decisions treat people.</h2>
      <p>Upload decision data, choose the groups to compare, and get a plain-language fairness report with recommended fixes.</p>
      <figure class="auth-demo">
        <figcaption>Loan approvals by gender, from a sample audit</figcaption>
        <div class="ad-row"><span>Male</span><div class="ad-track"><i style="width:64%"></i></div><b>64%</b></div>
        <div class="ad-row"><span>Female</span><div class="ad-track"><i style="width:46%;background:#EE9C4A"></i></div><b>46%</b></div>
        <div class="ad-result"><span>Disparate impact ratio</span><strong>0.72</strong><em class="pill fail">Below the 0.80 limit</em></div>
      </figure>
    </div>
    <p class="auth-foot">Audits for lending, hiring and healthcare decisions, powered by Fairlearn.</p>
  </section>
  <section class="auth-form-wrap">
    <form class="auth-form" data-submit="auth" novalidate>
      <h1>${reg ? 'Create your account' : 'Sign in'}</h1>
      <p class="muted">${reg ? 'Set up an analyst account to start auditing datasets.' : 'Sign in to run audits and review fairness reports.'}</p>
      ${reg ? `<label class="field"><span>Full name</span><input name="name" autocomplete="name"></label>` : ''}
      <label class="field"><span>Work email</span><input name="email" type="email" autocomplete="email" value="${reg ? '' : (state.loginRole === 'admin' ? 'harshad@fairaudit.demo' : 'nayan@fairaudit.demo')}"></label>
      <label class="field"><span>Password</span><input name="password" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" value="${reg ? '' : 'demo-pass'}"><small>${reg ? 'At least 6 characters.' : 'Demo accounts are filled in for you.'}</small></label>
      ${reg ? `<p class="note">New accounts start with the Analyst role. An admin can change it later.</p>` : `
      <fieldset class="seg"><legend>Sign in as</legend><div class="seg-row">
        <button type="button" class="${state.loginRole === 'analyst' ? 'on' : ''}" data-action="login-role" data-role="analyst" aria-pressed="${state.loginRole === 'analyst'}">Analyst</button>
        <button type="button" class="${state.loginRole === 'admin' ? 'on' : ''}" data-action="login-role" data-role="admin" aria-pressed="${state.loginRole === 'admin'}">Admin</button>
      </div></fieldset>`}
      <p class="form-error" id="auth-error" role="alert"></p>
      <button class="btn btn-primary btn-block" type="submit">${reg ? 'Create account' : 'Sign in'}</button>
      <p class="switch">${reg ? 'Already have an account?' : 'New to FairAudit?'} <button type="button" class="link" data-action="auth-mode">${reg ? 'Sign in' : 'Create an account'}</button></p>
    </form>
  </section></div>`;
}

function viewDashboard(){
  const audits = liveAudits(), latest = audits[0];
  const high = audits.filter(a => auditRisk(a) === 'High').length;
  const openRecs = audits.reduce((s, a) => s + recommendationsFor(a).filter(r => r.priority !== 'Low').length, 0);
  const datasets = new Set(audits.map(a => a.dataset)).size;
  const h = new Date().getHours();
  const hello = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';

  let latestHtml = `<p class="muted">No audits yet. Upload a dataset to run your first audit.</p>`;
  if (latest){
    const rows = [];
    latest.attrs.forEach(attr => {
      const m = metricsFor(groupsFor(latest, attr));
      [['dir','Disparate impact'],['dpd','Parity gap']].filter(([k]) => latest.metrics.includes(k)).forEach(([k, lbl]) => rows.push(`
      <div class="latest-row"><div><b>${BASE[attr].label}</b><small>${lbl}</small></div>
        <div class="band">${band(k, m[k])}</div><div class="val">${fmt(m[k])}<small>${STATUS_LABEL[status(k, m[k])]}</small></div></div>`));
    });
    latestHtml = `<div class="panel-head"><div><h2>${esc(latest.name)}</h2><p>${esc(latest.dataset)}, ${num(latest.rows)} records, ${fdate(latest.date)}</p></div>${riskPill(auditRisk(latest))}</div>
      ${rows.join('')}
      <div class="foot-actions"><button class="btn btn-ghost" data-action="open-audit" data-id="${latest.id}">Open full report</button></div>`;
  }

  const domainHtml = Object.keys(DOMAINS).map(dm => {
    const list = audits.filter(a => a.domain === dm), c = {High:0, Medium:0, Low:0};
    list.forEach(a => c[auditRisk(a)]++);
    const tot = list.length || 1;
    return `<div class="domain-row"><div class="lbl"><b>${dm}</b><span class="muted">${c.High} high, ${c.Medium} medium, ${c.Low} low</span></div>
      <div class="stack-bar" role="img" aria-label="${dm}: ${c.High} high, ${c.Medium} medium, ${c.Low} low risk">
        <i style="width:${c.High/tot*100}%;background:var(--fail)"></i><i style="width:${c.Medium/tot*100}%;background:var(--warn)"></i><i style="width:${c.Low/tot*100}%;background:var(--pass)"></i></div></div>`;
  }).join('');

  const recent = audits.slice(0, 5).map(a => `<tr>
    <td><button class="link strong" data-action="open-audit" data-id="${a.id}">${esc(a.name)}</button><div class="sub">${esc(a.dataset)}</div></td>
    <td>${a.domain}</td><td>${riskPill(auditRisk(a))}</td><td class="nowrap">${fdate(a.date)}</td>
    <td class="right"><button class="btn btn-sm btn-ghost" data-action="open-audit" data-id="${a.id}">View</button></td></tr>`).join('');

  return {
    title:'Dashboard',
    sub:`${hello}, ${esc(state.user.name.split(' ')[0])}. Here is where your audited models stand.`,
    actions:`<button class="btn btn-primary" data-action="go" data-to="upload">${ico('plus')}<span class="label">Start new audit</span></button>`,
    body:`<div class="stack">
      <div class="strip">
        <div><strong>${audits.length}</strong><span>Audits run</span></div>
        <div><strong>${datasets}</strong><span>Datasets audited</span></div>
        <div class="alert"><strong>${high}</strong><span>High-risk audits</span></div>
        <div><strong>${openRecs}</strong><span>Open recommendations</span></div>
      </div>
      <div class="grid-2">
        <section class="panel"><p class="muted" style="font-size:13px;margin-bottom:6px">Latest audit</p>${latestHtml}</section>
        <section class="panel"><div class="panel-head"><div><h2>Bias risk by domain</h2><p>How many audits landed at each risk level</p></div></div>
          ${domainHtml}
          <div class="legend" style="margin-top:18px"><span><i style="background:var(--fail)"></i>High</span><span><i style="background:var(--warn)"></i>Medium</span><span><i style="background:var(--pass)"></i>Low</span></div>
        </section>
      </div>
      <section class="panel"><div class="panel-head"><div><h2>Recent audits</h2></div><button class="btn btn-sm btn-ghost" data-action="go" data-to="history">See all audits</button></div>
        <div class="tablewrap"><table class="table"><thead><tr><th>Audit</th><th>Domain</th><th>Risk</th><th>Run on</th><th></th></tr></thead><tbody>${recent || '<tr><td colspan="5" class="empty">No audits yet. Start one from New audit.</td></tr>'}</tbody></table></div>
      </section></div>`
  };
}

function viewUpload(){
  const d = state.dataset;
  let summary = '';
  if (d){
    const head = d.cols.map(c => `<th>${esc(c)}</th>`).join('');
    const rows = d.preview.map(r => `<tr>${d.cols.map((c, i) => `<td>${esc(r[i] ?? '')}</td>`).join('')}</tr>`).join('');
    const size = d.sizeKB >= 1024 ? (d.sizeKB/1024).toFixed(1) + ' MB' : Math.max(1, Math.round(d.sizeKB)) + ' KB';
    summary = `<section class="panel" style="margin-top:20px">
      <div class="ds-head">
        <div class="fileic">${ico('file')}</div>
        <div><h2>${esc(d.name)}</h2><p class="muted" style="font-size:13.5px">${d.sample ? 'Sample dataset' : 'Uploaded from your device'}</p></div>
        <div class="ds-facts"><div><b>${num(d.rows)}</b>records</div><div><b>${d.cols.length}</b>columns</div><div><b>${size}</b>file size</div></div>
      </div>
      <div class="opts">
        <label class="field" style="margin:0"><span>Decision domain</span>
          <select data-change="domain">${Object.keys(DOMAINS).map(k => `<option ${d.domain === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
          <small>Used to word the report for your context.</small></label>
        <div><span style="display:block;font-size:13.5px;font-weight:600;margin-bottom:6px">What does this file contain?</span>
          <div class="radios">
            <label class="radio-card"><input type="radio" name="dtype" value="model" data-change="dtype" ${d.type === 'model' ? 'checked' : ''}><span>Model output with actual outcomes<small>Enables all four fairness metrics</small></span></label>
            <label class="radio-card"><input type="radio" name="dtype" value="decisions" data-change="dtype" ${d.type === 'decisions' ? 'checked' : ''}><span>Decisions only<small>Parity and impact metrics only</small></span></label>
          </div></div>
      </div>
      <h3 style="margin-bottom:10px">Preview</h3>
      <div class="tablewrap" style="border:1px solid var(--line);border-radius:8px"><table class="table preview"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>
      <h3 style="margin:20px 0 0">Detected columns</h3>
      <div class="cols">${d.cols.map((c, i) => `<span class="col-chip">${esc(c)}<em>${d.types[i]}</em></span>`).join('')}</div>
      <div class="foot-actions"><button class="btn btn-ghost" data-action="clear-dataset">Remove file</button><button class="btn btn-primary" data-action="go" data-to="configure">Continue to configuration</button></div>
    </section>`;
  }
  return {
    title:'New audit',
    sub:'Upload the decisions you want to check for bias.',
    body:`${stepper(0)}
    <div class="grid-2">
      <section class="panel">
        <h2>Upload decision data</h2>
        <p class="muted" style="font-size:14px;margin-top:4px">A CSV file with one row per decision.</p>
        <label class="drop" id="drop">
          <input type="file" id="file" accept=".csv,text/csv" hidden>
          <span class="big">${ico('upload')}</span>
          <strong>Drop a CSV file here or browse</strong>
          <span>Up to 50 MB. The first row must contain column names.</span>
        </label>
        <div class="or">or</div>
        <button class="btn btn-ghost btn-block" data-action="use-sample">Use the sample lending dataset</button>
        <p class="hint">This version audits tabular data only. Images, audio and free text aren\u2019t supported yet.</p>
      </section>
      <aside class="panel">
        <h2>What your file needs</h2>
        <ul class="req">
          <li>${ico('target')}<div><b>A decision column</b><span class="d">The model\u2019s output, such as approved = 1 or 0.</span></div></li>
          <li>${ico('check')}<div><b>An actual outcome column</b><span class="d">What really happened. Needed for equal opportunity and equalized odds.</span></div></li>
          <li>${ico('people')}<div><b>Sensitive attributes</b><span class="d">Columns such as gender or age group, with a value for every row.</span></div></li>
          <li>${ico('alert')}<div><b>Complete group labels</b><span class="d">Missing or wrong group values make the audit less reliable.</span></div></li>
        </ul>
      </aside>
    </div>${summary}`
  };
}

function viewConfigure(){
  const d = state.dataset, c = state.cfg, truth = d.type === 'model', t = state.thresholds;
  const opt = sel => d.cols.map((col, i) => `<option value="${esc(col)}" ${sel === col ? 'selected' : ''}>${esc(col)}${d.types[i] === 'binary' ? ' (0/1)' : ''}</option>`).join('');
  const metricsHtml = METRIC_ORDER.map(k => {
    const M = METRICS[k], dis = M.needsTruth && !truth;
    return `<label class="metric-opt ${dis ? 'disabled' : ''}"><input type="checkbox" data-change="metric" value="${k}" ${c.metrics.includes(k) ? 'checked' : ''} ${dis ? 'disabled' : ''}>
      <div><b>${M.name}</b><span>${M.plain}${dis ? ' Needs an actual outcome column.' : ''}</span><code>${M.fn}</code></div></label>`;
  }).join('');
  const attrsHtml = c.candidates.length
    ? c.candidates.map(a => `<label class="chip"><input type="checkbox" data-change="attr" value="${esc(a)}" ${c.attrs.includes(a) ? 'checked' : ''}>${esc(a)}</label>`).join('')
    : `<p class="muted">No group columns were found. Check that columns such as gender contain text values like Male or Female.</p>`;
  return {
    title:'Configure audit',
    sub:`${esc(d.name)}, ${num(d.rows)} records`,
    body:`${stepper(1)}
    <div class="cfg-grid">
      <section class="panel">
        <div class="cfg-section">
          <h3>Audit name</h3><p>Shown in reports and audit history.</p>
          <input class="input" data-input="audit-name" value="${esc(c.name)}" aria-label="Audit name">
        </div>
        <div class="cfg-section">
          <h3>Outcome columns</h3><p>Tell the analysis which columns hold the decision and what really happened.</p>
          <div class="row3">
            <label class="field" style="margin:0"><span>Decision column</span><select data-change="ypred">${opt(c.yPred)}</select></label>
            ${truth ? `<label class="field" style="margin:0"><span>Actual outcome column</span><select data-change="ytrue">${opt(c.yTrue)}</select></label>` : `<div class="note" style="margin:0;align-self:end">Decision-only files have no actual outcome column.</div>`}
            <label class="field" style="margin:0"><span>Positive value</span><input data-input="positive" value="${esc(c.positive)}"></label>
          </div>
        </div>
        <div class="cfg-section">
          <h3>Sensitive attributes</h3><p>Groups within each selected column are compared with each other.</p>
          <div class="chips">${attrsHtml}</div>
        </div>
        <div class="cfg-section">
          <h3>Fairness metrics</h3><p>Each metric compares the best- and worst-treated groups.</p>
          <div class="metric-opts">${metricsHtml}</div>
        </div>
        <div class="cfg-section">
          <h3>Rule thresholds</h3><p>Used to mark results as pass, review or fail, and to trigger recommendations.</p>
          <div class="row2">
            <label class="field" style="margin:0"><span>Maximum acceptable gap</span><input type="number" min="0.02" max="0.3" step="0.01" value="${fmt(t.gap)}" data-change="gap"><small>Gaps above this fail. Half of it or less passes.</small></label>
            <label class="field" style="margin:0"><span>Minimum acceptable ratio</span><input type="number" min="0.5" max="0.9" step="0.01" value="${fmt(t.ratio)}" data-change="ratio"><small>0.80 follows the four-fifths guideline.</small></label>
          </div>
        </div>
      </section>
      <aside class="panel sticky">
        <h2>Audit summary</h2>
        <ul class="summary-list">
          <li><span>Dataset</span><b>${esc(d.name)}</b></li>
          <li><span>Domain</span><b>${d.domain}</b></li>
          <li><span>Decision</span><b>${esc(c.yPred)}</b></li>
          <li><span>Actual outcome</span><b>${truth ? esc(c.yTrue) : 'None'}</b></li>
          <li><span>Attributes</span><b>${c.attrs.length ? c.attrs.map(esc).join(', ') : 'None selected'}</b></li>
          <li><span>Metrics</span><b>${c.metrics.length} of 4</b></li>
        </ul>
        ${c.error ? `<div class="err-box" role="alert">${c.error}</div>` : ''}
        <button class="btn btn-primary btn-block" data-action="run-audit">Run audit</button>
        <button class="btn btn-ghost btn-block" style="margin-top:8px" data-action="go" data-to="upload">Back to upload</button>
      </aside>
    </div>`
  };
}

function viewRunning(){
  const n = state.runStep, total = RUN_STEPS.length, p = state.pendingAudit;
  return {
    title:'Running audit',
    sub: esc(p.name),
    body:`${stepper(2)}
    <section class="panel run">
      <h2>Analyzing ${esc(p.dataset)}</h2>
      <p class="muted" style="margin-top:4px">This usually takes under a minute for a dataset of this size.</p>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${n}"><i style="width:${n/total*100}%"></i></div>
      <ol class="run-list">${RUN_STEPS.map(([h, s], i) => `<li class="${i < n ? 'done' : i === n ? 'active' : 'wait'}"><span class="run-dot">${i < n ? ico('check') : i + 1}</span><div><b>${h}</b><span>${s}</span></div></li>`).join('')}</ol>
      <div class="foot-actions"><button class="btn btn-ghost" data-action="cancel-run">Cancel audit</button></div>
    </section>`
  };
}

function viewReport(){
  const a = getAudit(state.currentAuditId);
  const attr = a.attrs.includes(state.reportAttr) ? state.reportAttr : a.attrs[0];
  const gs = groupsFor(a, attr), m = metricsFor(gs), d = DOMAINS[a.domain];
  const prev = prevAudit(a), pm = prev && prev.attrs.includes(attr) ? metricsFor(groupsFor(prev, attr)) : null;
  const risk = auditRisk(a), checks = auditChecks(a);
  const cnt = s => checks.filter(x => x === s).length;
  const recs = recommendationsFor(a);
  const findings = findingsFor(a, attr, gs, m);
  const truth = a.metrics.some(k => METRICS[k].needsTruth);

  const matrix = `<div class="tablewrap matrix"><table class="table"><thead><tr><th>Attribute</th>${a.metrics.map(k => `<th>${METRICS[k].name}</th>`).join('')}</tr></thead><tbody>
    ${a.attrs.map(at => { const mm = metricsFor(groupsFor(a, at)); return `<tr><td><b>${BASE[at].label}</b></td>${a.metrics.map(k => `<td class="nowrap"><b>${fmt(mm[k])}</b>${pill(status(k, mm[k]))}</td>`).join('')}</tr>`; }).join('')}
  </tbody></table></div>`;

  const bands = a.metrics.map(k => {
    let prevTxt = '';
    if (pm){
      const same = m[k] === pm[k];
      const better = METRICS[k].kind === 'ratio' ? m[k] > pm[k] : m[k] < pm[k];
      prevTxt = `<div class="prev">Previous audit: ${fmt(pm[k])}, ${same ? 'no change' : better ? 'improved' : 'worse'}</div>`;
    }
    return `<div class="band-row">
      <div><b>${METRICS[k].name}</b><span class="desc">${METRICS[k].plain}</span>${prevTxt}</div>
      <div class="v">${fmt(m[k])}<small>${pill(status(k, m[k]))}</small></div>
      <div class="band">${band(k, m[k], pm ? pm[k] : null)}</div></div>`;
  }).join('');

  const table = `<div class="tablewrap"><table class="table"><thead><tr><th>Group</th><th class="right">Records</th><th class="right">Share</th><th class="right">Positive decision rate</th>${truth ? '<th class="right">True positive rate</th><th class="right">False positive rate</th>' : ''}</tr></thead><tbody>
    ${gs.map((g, j) => `<tr><td><span class="legend"><span><i style="background:${COLORS[j]}"></i><b style="color:var(--ink)">${esc(g.g)}</b></span></span></td><td class="right">${num(g.count)}</td><td class="right">${pct(g.share)}</td><td class="right">${pct(g.sel)}</td>${truth ? `<td class="right">${pct(g.tpr)}</td><td class="right">${pct(g.fpr)}</td>` : ''}</tr>`).join('')}
  </tbody></table></div>`;

  const code = `from fairlearn.metrics import (
    MetricFrame, true_positive_rate,
    demographic_parity_difference, demographic_parity_ratio,
    equalized_odds_difference,
)

sf = df["${attr}"]
y_true, y_pred = df["actual_outcome"], df["decision"]

dpd = demographic_parity_difference(y_true, y_pred, sensitive_features=sf)
di_ratio = demographic_parity_ratio(y_true, y_pred, sensitive_features=sf)
eod = MetricFrame(metrics=true_positive_rate, y_true=y_true,
                  y_pred=y_pred, sensitive_features=sf).difference()
eo = equalized_odds_difference(y_true, y_pred, sensitive_features=sf)`;

  return {
    title:'Fairness report',
    sub:esc(a.name),
    actions:`<button class="btn btn-ghost" data-action="go" data-to="history"><span class="label">Back to history</span></button><button class="btn btn-primary" data-action="print">${ico('download')}<span class="label">Download PDF</span></button>`,
    body:`<div class="stack">
      ${a.demo ? `<div class="banner">${ico('alert')}<div><b>Demo results.</b> Your file was uploaded and configured, but this prototype isn\u2019t connected to the Python analysis service yet, so sample group results are shown.</div></div>` : ''}
      <section class="panel">
        <div class="report-head">
          <div>
            <h2>${esc(a.name)}</h2>
            <dl class="meta">
              <div><dt>Dataset</dt><dd>${esc(a.dataset)}</dd></div>
              <div><dt>Domain</dt><dd>${a.domain}</dd></div>
              <div><dt>Records</dt><dd>${num(a.rows)}</dd></div>
              <div><dt>Analyst</dt><dd>${esc(a.analyst)}</dd></div>
              <div><dt>Run on</dt><dd>${fdate(a.date)}</dd></div>
              ${prev ? `<div><dt>Compared with</dt><dd><button class="link" data-action="open-audit" data-id="${prev.id}">${esc(prev.name)}</button></dd></div>` : ''}
            </dl>
          </div>
          <div class="verdict ${risk}"><span>Overall bias risk</span><strong>${risk}</strong><small>${cnt('fail')} failed, ${cnt('warn')} to review and ${cnt('pass')} passed, out of ${checks.length} checks</small></div>
        </div>
        ${matrix}
      </section>

      <div class="tabs" role="tablist" aria-label="Sensitive attribute">
        ${a.attrs.map(at => `<button role="tab" aria-selected="${at === attr}" data-action="report-attr" data-attr="${at}">${BASE[at].label}</button>`).join('')}
      </div>

      <div class="grid-2">
        <section class="panel">
          <h2 style="margin-bottom:12px">What we found</h2>
          <p class="plain">${summaryFor(a, attr, gs, m)}</p>
          <ul class="findings">${findings.map(f => `<li>${f.s === 'info' ? '<span class="pill info">Data</span>' : pill(f.s)}<span>${f.text}</span></li>`).join('')}</ul>
        </section>
        <section class="panel">
          <div class="panel-head"><div><h2>Group comparison</h2><p>Rates for each ${BASE[attr].label.toLowerCase()} group, in percent</p></div></div>
          <div class="chart">${groupChart(gs, truth)}</div>
          <div style="margin-top:10px">${groupLegend(gs)}</div>
        </section>
      </div>

      <section class="panel">
        <div class="panel-head"><div><h2>Fairness metrics</h2><p>The solid marker is this audit${pm ? ' and the dashed circle is the previous audit' : ''}. Green is within limits, amber needs review, red exceeds the limit.</p></div></div>
        ${bands}
      </section>

      <section class="panel">
        <div class="panel-head"><div><h2>Group details</h2><p>A positive decision means the person was ${d.outcome}.</p></div></div>
        ${table}
      </section>

      <section class="panel">
        <div class="panel-head"><div><h2>Recommendations</h2><p>Generated from threshold rules and ordered by priority. Covers every attribute in this audit.</p></div></div>
        <ul class="recs">${recs.map(r => `<li><div class="prio ${r.priority}">${r.priority} priority</div><div><h4>${r.title}</h4><p>${r.body}</p><span class="rule">Rule: ${esc(r.rule)}</span></div></li>`).join('')}</ul>
      </section>

      <details class="tech">
        <summary>Technical details for data teams</summary>
        <div class="pipeline"><span>Web app</span>to<span>.NET Web API</span>to<span>Python + Fairlearn</span>to<span>.NET Web API</span>to<span>SQL Server</span></div>
        <pre>${esc(code)}</pre>
      </details>
    </div>`
  };
}

function historyRows(){
  const {q, domain, risk} = state.hf, ql = q.trim().toLowerCase();
  const list = liveAudits().filter(a =>
    (!ql || `${a.name} ${a.dataset} ${a.analyst}`.toLowerCase().includes(ql)) &&
    (domain === 'all' || a.domain === domain) &&
    (risk === 'all' || auditRisk(a) === risk));
  if (!list.length) return `<tr><td colspan="7" class="empty">No audits match these filters. Clear the search or pick another domain.</td></tr>`;
  return list.map(a => `<tr>
    <td><button class="link strong" data-action="open-audit" data-id="${a.id}">${esc(a.name)}</button><div class="sub">${esc(a.dataset)}</div></td>
    <td>${a.domain}</td>
    <td>${a.attrs.map(x => BASE[x].label).join(', ')}</td>
    <td class="nowrap">${riskPill(auditRisk(a))}${a.archived ? ' <span class="pill neutral">Archived</span>' : ''}</td>
    <td class="nowrap">${esc(a.analyst)}</td>
    <td class="nowrap">${fdate(a.date)}</td>
    <td class="right nowrap"><button class="btn btn-sm btn-ghost" data-action="open-audit" data-id="${a.id}">View</button> <button class="btn btn-sm btn-ghost" data-action="download" data-id="${a.id}">Download</button></td></tr>`).join('');
}
function viewHistory(){
  const f = state.hf;
  return {
    title:'Audit history',
    sub:'Every audit is stored so results can be compared over time.',
    actions:`<button class="btn btn-primary" data-action="go" data-to="upload">${ico('plus')}<span class="label">Start new audit</span></button>`,
    body:`<section class="panel">
      <div class="toolbar">
        <input class="input" type="search" placeholder="Search by audit, dataset or analyst" value="${esc(f.q)}" data-input="search" aria-label="Search audits">
        <select class="input" data-change="filter-domain" aria-label="Domain"><option value="all">All domains</option>${Object.keys(DOMAINS).map(k => `<option ${f.domain === k ? 'selected' : ''}>${k}</option>`).join('')}</select>
        <select class="input" data-change="filter-risk" aria-label="Risk level"><option value="all">All risk levels</option>${['High','Medium','Low'].map(k => `<option value="${k}" ${f.risk === k ? 'selected' : ''}>${k} risk</option>`).join('')}</select>
      </div>
      <div class="tablewrap"><table class="table"><thead><tr><th>Audit</th><th>Domain</th><th>Attributes</th><th>Risk</th><th>Analyst</th><th>Run on</th><th></th></tr></thead><tbody id="history-body">${historyRows()}</tbody></table></div>
    </section>`
  };
}

function viewUsers(){
  const me = state.user.email;
  const count = n => liveAudits().filter(a => a.analyst === n).length;
  const rows = state.users.map((u, i) => `<tr>
    <td><div style="display:flex;gap:10px;align-items:center"><div class="avatar" style="width:30px;height:30px;font-size:12px">${initials(u.name)}</div><div><b>${esc(u.name)}</b><div class="sub">${esc(u.email)}</div></div></div></td>
    <td><select data-change="role" data-i="${i}" aria-label="Role for ${esc(u.name)}" ${u.email === me ? 'disabled title="You can\u2019t change your own role"' : ''}><option value="analyst" ${u.role === 'analyst' ? 'selected' : ''}>Analyst</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option></select></td>
    <td>${u.active ? '<span class="pill pass">Active</span>' : '<span class="pill neutral">Suspended</span>'}</td>
    <td class="right">${count(u.name)}</td>
    <td class="nowrap">${fdate(u.last)}</td>
    <td class="right">${u.email === me ? '<span class="muted" style="font-size:13px">You</span>' : `<button class="btn btn-sm btn-ghost" data-action="toggle-user" data-i="${i}">${u.active ? 'Suspend' : 'Reactivate'}</button>`}</td></tr>`).join('');
  const active = state.users.filter(u => u.active).length, admins = state.users.filter(u => u.role === 'admin').length;
  return {
    title:'Users and access',
    sub:`${state.users.length} users, ${active} active, ${admins} admin${admins === 1 ? '' : 's'}`,
    actions:`<button class="btn btn-primary" data-action="invite">${ico('plus')}<span class="label">Invite user</span></button>`,
    body:`<section class="panel"><div class="tablewrap"><table class="table"><thead><tr><th>User</th><th>Role</th><th>Status</th><th class="right">Audits</th><th>Last active</th><th></th></tr></thead><tbody>${rows}</tbody></table></div></section>`
  };
}

function viewRecords(){
  const list = liveAudits(), sel = state.selected;
  const size = a => a.rows / 12480 * 420;
  const total = list.reduce((s, a) => s + size(a), 0);
  const allOn = list.length > 0 && list.every(a => sel.has(a.id));
  const rows = list.map(a => `<tr>
    <td><input type="checkbox" data-change="rec-check" value="${a.id}" ${sel.has(a.id) ? 'checked' : ''} aria-label="Select ${esc(a.name)}"></td>
    <td><b>${esc(a.name)}</b><div class="sub">${esc(a.dataset)}</div></td>
    <td class="nowrap">${esc(a.analyst)}</td>
    <td class="nowrap">${fdate(a.date)}</td>
    <td class="right nowrap">${Math.round(size(a))} KB</td>
    <td><select data-change="retention" data-id="${a.id}" aria-label="Retention for ${esc(a.name)}">${['1 year','3 years','Keep'].map(r => `<option ${a.retention === r ? 'selected' : ''}>${r}</option>`).join('')}</select></td>
    <td>${a.archived ? '<span class="pill neutral">Archived</span>' : '<span class="pill pass">Active</span>'}</td></tr>`).join('');
  return {
    title:'Report records',
    sub:`${list.length} stored reports, ${(total/1024).toFixed(1)} MB in SQL Server`,
    body:`<section class="panel">
      <div class="toolbar">
        <span class="muted" style="font-size:14px">${sel.size ? `${sel.size} selected` : 'Select reports to archive or delete'}</span>
        <span class="spacer"></span>
        <button class="btn btn-sm btn-ghost" data-action="rec-archive" ${sel.size ? '' : 'disabled'}>Archive or restore</button>
        <button class="btn btn-sm btn-danger" data-action="rec-delete" ${sel.size ? '' : 'disabled'}>Delete</button>
      </div>
      <div class="tablewrap"><table class="table"><thead><tr><th><input type="checkbox" data-change="rec-all" ${allOn ? 'checked' : ''} aria-label="Select all reports"></th><th>Report</th><th>Owner</th><th>Created</th><th class="right">Size</th><th>Retention</th><th>Status</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="empty">No stored reports. Completed audits appear here.</td></tr>'}</tbody></table></div>
    </section>`
  };
}

const VIEWS = {dashboard:viewDashboard, upload:viewUpload, configure:viewConfigure, running:viewRunning, report:viewReport, history:viewHistory, users:viewUsers, records:viewRecords};

/* ============ render & navigation ============ */
function render(){
  if (!state.user) state.route = 'login';
  if (state.route === 'login'){ root.innerHTML = viewAuth(); return; }
  if (state.route === 'configure' && !state.dataset) state.route = 'upload';
  if (state.route === 'running' && !state.pendingAudit) state.route = 'upload';
  if (state.route === 'report' && !getAudit(state.currentAuditId)) state.route = 'history';
  if ((state.route === 'users' || state.route === 'records') && state.user.role !== 'admin') state.route = 'dashboard';
  root.innerHTML = shell(VIEWS[state.route]());
}
function go(route){ state.route = route; state.navOpen = false; render(); window.scrollTo(0, 0); }
function toast(msg, kind = ''){
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3600);
}
function modal(html){
  const m = document.getElementById('modal');
  m.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  m.hidden = false;
  const f = m.querySelector('input,button'); if (f) f.focus();
}
function closeModal(){ const m = document.getElementById('modal'); m.hidden = true; m.innerHTML = ''; }
function openAudit(id){ const a = getAudit(id); if (!a) return; state.currentAuditId = id; state.reportAttr = a.attrs[0]; go('report'); }

/* ============ data loading ============ */
function parseLine(line){
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++){
    const ch = line[i];
    if (q){ if (ch === '"'){ if (line[i+1] === '"'){ cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ','){ out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map(s => s.trim());
}
function parseCSV(text){
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim() !== '');
  return {cols: lines.length ? parseLine(lines[0]) : [], rows: lines.slice(1, 301).map(parseLine), total: Math.max(0, lines.length - 1)};
}
function inferTypes(p){
  return p.cols.map((c, i) => {
    const vals = p.rows.map(r => r[i]).filter(v => v !== undefined && v !== '');
    if (!vals.length) return 'text';
    const uniq = [...new Set(vals.map(v => v.toLowerCase()))];
    if (uniq.every(v => ['0','1','yes','no','true','false'].includes(v))) return 'binary';
    if (vals.every(v => !isNaN(Number(v)))) return 'numeric';
    return uniq.length <= 12 ? 'categorical' : 'text';
  });
}
function initCfg(){
  const d = state.dataset;
  const bin = d.cols.filter((c, i) => d.types[i] === 'binary');
  const cats = d.cols.filter((c, i) => d.types[i] === 'categorical');
  let cand = cats.filter(c => /gender|sex|age|race|ethnic|religion|caste|marital|disab|national/i.test(c));
  if (!cand.length) cand = cats;
  state.cfg = {
    name: d.sample ? 'Loan approval model v4, September review' : d.name.replace(/\.csv$/i, '').replace(/[_-]+/g, ' ') + ' audit',
    yPred: d.sample ? 'model_decision' : (bin[bin.length-1] || d.cols[d.cols.length-1]),
    yTrue: d.sample ? 'actual_repaid' : (bin.length > 1 ? bin[bin.length-2] : (d.cols[d.cols.length-2] || d.cols[0])),
    positive:'1', candidates:cand, attrs:cand.slice(0, 2), metrics:[...METRIC_ORDER], error:''
  };
  if (d.type === 'decisions') state.cfg.metrics = state.cfg.metrics.filter(k => !METRICS[k].needsTruth);
}
function useSample(){
  state.dataset = {...SAMPLE, preview:SAMPLE.preview.map(r => [...r]), sample:true, domain:'Lending', type:'model'};
  initCfg(); render(); toast('Sample dataset loaded');
}
function handleFile(file){
  if (!file) return;
  if (!/\.csv$/i.test(file.name)){ toast('Only CSV files are supported. Export your data as .csv and try again.', 'fail'); return; }
  if (file.size > 50 * 1024 * 1024){ toast('This file is larger than 50 MB. Upload a smaller extract.', 'fail'); return; }
  const reader = new FileReader();
  reader.onload = () => {
    const p = parseCSV(String(reader.result));
    if (p.cols.length < 2 || !p.total){ toast('No data rows found. Check that the first row holds column names.', 'fail'); return; }
    state.dataset = {name:file.name, rows:p.total, cols:p.cols, types:inferTypes(p), preview:p.rows.slice(0, 6), sizeKB:file.size/1024, sample:false, domain:'Lending', type:'model'};
    initCfg(); render(); toast(`${file.name} loaded`);
  };
  reader.onerror = () => toast('The file couldn\u2019t be read. Try again.', 'fail');
  reader.readAsText(file);
}

/* ============ audit run ============ */
let runToken = 0;
function runAudit(){
  const d = state.dataset, c = state.cfg;
  let err = '';
  if (!c.name.trim()) err = 'Give this audit a name.';
  else if (!c.attrs.length) err = 'Select at least one sensitive attribute.';
  else if (!c.metrics.length) err = 'Select at least one fairness metric.';
  else if (d.type === 'model' && c.yTrue === c.yPred) err = 'The decision and actual outcome must be different columns.';
  else if (c.attrs.includes(c.yPred)) err = 'The decision column can\u2019t also be a sensitive attribute.';
  c.error = err;
  if (err){ render(); return; }
  const attrs = c.attrs.filter(x => BASE[x]);
  state.pendingAudit = {
    id:'a' + Date.now(), name:c.name.trim(), dataset:d.name, domain:d.domain, rows:d.rows,
    attrs: attrs.length ? attrs : ['gender','age_group'],
    metrics: METRIC_ORDER.filter(k => c.metrics.includes(k)),
    factor: d.sample ? 0.85 : 0.9, model: d.sample ? 'loan-approval' : 'custom-' + Date.now(),
    analyst: state.user.name, date: today(), retention:'3 years',
    archived:false, deleted:false, demo: !d.sample
  };
  state.runStep = 0;
  go('running');
  const tok = ++runToken;
  const tick = () => {
    if (tok !== runToken || state.route !== 'running') return;
    state.runStep++;
    render();
    if (state.runStep < RUN_STEPS.length) setTimeout(tick, 700);
    else setTimeout(() => {
      if (tok !== runToken || state.route !== 'running') return;
      const audit = state.pendingAudit;
      state.audits.unshift(audit);
      state.pendingAudit = null;
      openAudit(audit.id);
      toast('Audit complete. Report saved to history.');
    }, 600);
  };
  setTimeout(tick, 600);
}

/* ============ events ============ */
const actions = {
  go: el => go(el.dataset.to),
  menu: () => { state.navOpen = !state.navOpen; render(); },
  theme: () => {
    const r = document.documentElement;
    const dark = r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    r.dataset.theme = dark ? 'light' : 'dark';
  },
  'auth-mode': () => { state.authMode = state.authMode === 'signin' ? 'register' : 'signin'; render(); },
  'login-role': el => {
    state.loginRole = el.dataset.role;
    el.parentElement.querySelectorAll('button').forEach(b => { const on = b === el; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    const email = root.querySelector('input[name="email"]');
    if (email && /@fairaudit\.demo$/.test(email.value)) email.value = state.loginRole === 'admin' ? 'harshad@fairaudit.demo' : 'nayan@fairaudit.demo';
    const err = root.querySelector('#auth-error'); if (err) err.textContent = '';
  },
  logout: () => { runToken++; state.user = null; state.dataset = null; state.cfg = null; state.pendingAudit = null; state.selected.clear(); state.authMode = 'signin'; go('login'); },
  'use-sample': useSample,
  'clear-dataset': () => { state.dataset = null; state.cfg = null; render(); },
  'run-audit': runAudit,
  'cancel-run': () => { runToken++; state.pendingAudit = null; go('configure'); toast('Audit cancelled. Nothing was saved.'); },
  'open-audit': el => openAudit(el.dataset.id),
  'report-attr': el => { state.reportAttr = el.dataset.attr; render(); },
  print: () => { toast('Choose \u201cSave as PDF\u201d in the print dialog.'); setTimeout(() => { try { window.print(); } catch (e) {} }, 200); },
  download: el => { openAudit(el.dataset.id); actions.print(); },
  'toggle-user': el => {
    const u = state.users[+el.dataset.i];
    u.active = !u.active; render();
    toast(`${u.name} ${u.active ? 'reactivated' : 'suspended'}`);
  },
  invite: () => modal(`<h2>Invite user</h2><p>They\u2019ll receive an email to set their password.</p>
    <form data-submit="invite" novalidate>
      <label class="field"><span>Full name</span><input name="name"></label>
      <label class="field"><span>Work email</span><input name="email" type="email"></label>
      <label class="field"><span>Role</span><select name="role"><option value="analyst">Analyst</option><option value="admin">Admin</option></select></label>
      <p class="form-error" id="invite-error" role="alert"></p>
      <div class="foot-actions" style="margin-top:4px"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button><button type="submit" class="btn btn-primary">Send invite</button></div>
    </form>`),
  'close-modal': closeModal,
  'rec-archive': () => {
    let n = 0;
    state.audits.forEach(a => { if (state.selected.has(a.id)){ a.archived = !a.archived; n++; } });
    state.selected.clear(); render(); toast(`${n} report${n === 1 ? '' : 's'} updated`);
  },
  'rec-delete': () => {
    const n = state.selected.size, s = n === 1 ? '' : 's';
    modal(`<h2>Delete ${n} report${s}?</h2><p>This removes the report${s} and linked recommendations from audit history. This can\u2019t be undone.</p>
      <div class="foot-actions"><button class="btn btn-ghost" data-action="close-modal">Cancel</button><button class="btn btn-danger" data-action="confirm-delete">Delete report${s}</button></div>`);
  },
  'confirm-delete': () => {
    const n = state.selected.size;
    state.audits.forEach(a => { if (state.selected.has(a.id)) a.deleted = true; });
    state.selected.clear(); closeModal(); render(); toast(`${n} report${n === 1 ? '' : 's'} deleted`);
  }
};
const changes = {
  domain: t => { state.dataset.domain = t.value; },
  dtype: t => {
    state.dataset.type = t.value;
    if (state.cfg) state.cfg.metrics = t.value === 'decisions' ? state.cfg.metrics.filter(k => !METRICS[k].needsTruth) : [...METRIC_ORDER];
    render();
  },
  ypred: t => { state.cfg.yPred = t.value; render(); },
  ytrue: t => { state.cfg.yTrue = t.value; render(); },
  attr: t => { const s = state.cfg.attrs; if (t.checked) s.push(t.value); else s.splice(s.indexOf(t.value), 1); state.cfg.error = ''; render(); },
  metric: t => { const s = state.cfg.metrics; if (t.checked) s.push(t.value); else s.splice(s.indexOf(t.value), 1); state.cfg.error = ''; render(); },
  gap: t => { const v = parseFloat(t.value); if (v >= 0.02 && v <= 0.3) state.thresholds.gap = r2(v); else toast('Enter a gap between 0.02 and 0.30.', 'fail'); render(); },
  ratio: t => { const v = parseFloat(t.value); if (v >= 0.5 && v <= 0.9) state.thresholds.ratio = r2(v); else toast('Enter a ratio between 0.50 and 0.90.', 'fail'); render(); },
  'filter-domain': t => { state.hf.domain = t.value; document.getElementById('history-body').innerHTML = historyRows(); },
  'filter-risk': t => { state.hf.risk = t.value; document.getElementById('history-body').innerHTML = historyRows(); },
  role: t => { const u = state.users[+t.dataset.i]; u.role = t.value; render(); toast(`${u.name} is now ${t.value === 'admin' ? 'an admin' : 'an analyst'}`); },
  retention: t => { const a = getAudit(t.dataset.id); if (a){ a.retention = t.value; toast(`Retention set to ${t.value}`); } },
  'rec-check': t => { if (t.checked) state.selected.add(t.value); else state.selected.delete(t.value); render(); },
  'rec-all': t => { liveAudits().forEach(a => { if (t.checked) state.selected.add(a.id); else state.selected.delete(a.id); }); render(); }
};
const inputs = {
  'audit-name': t => { state.cfg.name = t.value; },
  positive: t => { state.cfg.positive = t.value; },
  search: t => { state.hf.q = t.value; document.getElementById('history-body').innerHTML = historyRows(); }
};
const submits = {
  auth: form => {
    const fd = new FormData(form), reg = state.authMode === 'register';
    const name = String(fd.get('name') || '').trim();
    const email = String(fd.get('email') || '').trim().toLowerCase();
    const pw = String(fd.get('password') || '');
    const errEl = form.querySelector('#auth-error');
    const fail = m => { errEl.textContent = m; };
    if (reg && !name) return fail('Enter your full name.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return fail('Enter a valid email address.');
    if (pw.length < 6) return fail('Password must be at least 6 characters.');
    const found = state.users.find(u => u.email === email);
    if (reg){
      if (found) return fail('An account with this email already exists. Sign in instead.');
      const u = {name, email, role:'analyst', active:true, last:today()};
      state.users.push(u); state.user = {...u};
      go('dashboard'); toast('Account created. Welcome to FairAudit.');
      return;
    }
    if (!found) return fail('No account uses this email. Create an account first.');
    if (!found.active) return fail('This account is suspended. Contact an admin.');
    if (state.loginRole === 'admin' && found.role !== 'admin') return fail('This account doesn\u2019t have admin access. Sign in as Analyst.');
    state.user = {...found, role: state.loginRole};
    go('dashboard'); toast(`Signed in as ${state.loginRole}`);
  },
  invite: form => {
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim(), email = String(fd.get('email') || '').trim().toLowerCase();
    const err = form.querySelector('#invite-error');
    if (!name){ err.textContent = 'Enter the user\u2019s name.'; return; }
    if (!/^\S+@\S+\.\S+$/.test(email)){ err.textContent = 'Enter a valid email address.'; return; }
    if (state.users.some(u => u.email === email)){ err.textContent = 'This email already has an account.'; return; }
    state.users.push({name, email, role:String(fd.get('role')), active:true, last:today()});
    closeModal(); render(); toast(`Invite sent to ${email}`);
  }
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn){ e.preventDefault(); fn(el, e); }
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'file'){ handleFile(t.files[0]); t.value = ''; return; }
  const fn = changes[t.dataset.change];
  if (fn) fn(t);
});
document.addEventListener('input', e => { const fn = inputs[e.target.dataset.input]; if (fn) fn(e.target); });
document.addEventListener('submit', e => { const fn = submits[e.target.dataset.submit]; if (fn){ e.preventDefault(); fn(e.target); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !document.getElementById('modal').hidden) closeModal(); });
document.getElementById('modal').addEventListener('click', e => { if (e.target.id === 'modal') closeModal(); });
['dragenter','dragover'].forEach(ev => document.addEventListener(ev, e => {
  const d = e.target.closest && e.target.closest('#drop');
  if (d){ e.preventDefault(); d.classList.add('over'); }
}));
document.addEventListener('dragleave', e => { const d = e.target.closest && e.target.closest('#drop'); if (d) d.classList.remove('over'); });
document.addEventListener('drop', e => {
  const d = e.target.closest && e.target.closest('#drop');
  if (d){ e.preventDefault(); d.classList.remove('over'); handleFile(e.dataTransfer.files[0]); }
});

render();
}
