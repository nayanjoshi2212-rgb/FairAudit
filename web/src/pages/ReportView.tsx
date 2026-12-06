import { api, type MetricRow, type Report } from '../api';
import { Badge, fmtDate, fmtNum, useToast } from '../ui';

const EXPLAIN: Record<string, string> = {
  demographic_parity_difference: 'Gap between the highest and lowest rate of favourable decisions across groups. 0 means equal rates.',
  equal_opportunity_difference: 'Gap in true-positive rates across groups: are qualified people approved equally often?',
  disparate_impact_ratio: 'Lowest group selection rate divided by the highest. 1.0 means equal rates; below 0.80 is the common “four-fifths” warning level.',
  equalized_odds_difference: 'Largest gap across true-positive and false-positive rates between groups.',
};
const THRESH: Record<string, string> = {
  demographic_parity_difference: 'Pass ≤ 0.05 · Review ≤ 0.10 · Fail > 0.10 (absolute gap)',
  equal_opportunity_difference: 'Pass ≤ 0.05 · Review ≤ 0.10 · Fail > 0.10 (absolute gap)',
  disparate_impact_ratio: 'Pass ≥ 0.80 · Review ≥ 0.70 · Fail < 0.70',
  equalized_odds_difference: 'Pass ≤ 0.05 · Review ≤ 0.10 · Fail > 0.10 (absolute gap)',
};

export function ReportView({ r, csvPath }: { r: Report; csvPath?: string }) {
  const toast = useToast();
  const attrs = [...new Set(r.metrics.map(m => m.attribute))];
  const download = () => csvPath && api.download(csvPath, `fairaudit-report-${r.id}.csv`).catch(e => toast(e.message));
  const downloadPdf = () => csvPath && api.download(csvPath.replace(/\/csv$/, '/pdf'), `fairaudit-report-${r.id}.pdf`).catch(e => toast(e.message));
  return (
    <div className="stack">
      <div className="card row spread">
        <div>
          <h1 style={{ margin: 0 }}>{r.datasetName}</h1>
          <div className="muted small">{r.customerName} · Report {r.id.slice(0, 8)} · Audited {fmtDate(r.createdUtc)}{r.publishedUtc && <> · Published {fmtDate(r.publishedUtc)}</>}</div>
          <div className="muted small">Policy {r.policyVersion} · Engine {r.engineVersion} · {r.usedRows} of {r.totalRows} rows used</div>
        </div>
        <div className="row no-print">
          <div><div className="stat-label">Overall risk</div><Badge value={r.risk} /></div>
          {csvPath && <button className="btn primary" onClick={downloadPdf}>Download PDF</button>}
          {csvPath && <button className="btn" onClick={download}>Download CSV</button>}
          <button className="btn" onClick={() => window.print()}>Print</button>
        </div>
      </div>

      {r.caveats.length > 0 && <div className="alert warn"><b>Read before relying on this report</b><ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>{r.caveats.map(c => <li key={c}>{c}</li>)}</ul></div>}

      {attrs.map(a => (
        <section className="card stack" key={a}>
          <h2>Protected attribute: {a}</h2>
          <div className="grid g2">
            {r.metrics.filter(m => m.attribute === a).map((m: MetricRow) => (
              <div className="card flat" key={m.key}>
                <div className="row spread"><b>{m.label}</b><Badge value={m.status} /></div>
                <div className="stat">{fmtNum(m.value)}</div>
                <p className="small muted">{EXPLAIN[m.key]}<br />{THRESH[m.key]}</p>
                {m.note && m.status === 'NotAvailable' && <p className="small">{m.note}</p>}
              </div>
            ))}
          </div>
          <h3>Group comparison</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>Group</th><th>Rows</th><th>Selection rate</th><th>True-positive rate</th><th>False-positive rate</th></tr></thead>
            <tbody>
              {r.groups.filter(g => g.attribute === a).map(g => (
                <tr key={g.group}>
                  <td>{g.group} {g.smallSample && <span className="badge Review" title="Small sample: statistics may be unstable">small sample</span>}</td>
                  <td>{g.count}</td>
                  <td><div className="row"><div className="bar" style={{ width: 120 }}><i style={{ width: `${g.selectionRate * 100}%` }} /></div>{fmtNum(g.selectionRate, 3)}</div></td>
                  <td>{fmtNum(g.truePositiveRate, 3)}</td><td>{fmtNum(g.falsePositiveRate, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      ))}

      <section className="card stack">
        <h2>Recommendations</h2>
        {r.recommendations.map((x, i) => (
          <div key={i} className="card flat">
            <div className="row spread"><b>{x.title}</b><Badge value={x.priority} /></div>
            <p className="small muted">Triggered by: {x.trigger}</p><p style={{ marginBottom: 0 }}>{x.body}</p>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Methodology and limitations</h2>
        <p className="small">Metrics are computed with Fairlearn on the submitted data. Configuration: decision column <code>{r.config.yPred}</code>, outcome column <code>{r.config.yTrue ?? 'not supplied'}</code>, favourable value <code>{r.config.positiveLabel}</code>, protected attributes {r.config.sensitiveAttributes.join(', ')}. Thresholds are project-policy defaults and are not universal definitions of fairness or legal compliance. These results do not prove a model is or is not fair.</p>
      </section>
    </div>
  );
}
