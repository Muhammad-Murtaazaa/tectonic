// Report rendering: console summary table + self-contained HTML.
// The honest condition label from the report header is printed first in
// every rendering — deterministic-agent numbers must never read as model
// metrics.
import type { EvalReport, SuiteResult } from './types';

const fmt = (v: number | null | undefined): string =>
  v === null || v === undefined ? 'n/a' : Number.isInteger(v) ? String(v) : v.toFixed(4);

export function summaryTable(report: EvalReport): string {
  const lines: string[] = [];
  lines.push(report.header.title);
  lines.push(`Condition: ${report.header.condition}`);
  lines.push(
    `Suite: ${report.header.suite}  Seed: ${report.header.seed}  Generated: ${report.header.generatedAt}`,
  );
  lines.push(
    `Datasets: ${Object.entries(report.header.datasetCounts).map(([k, v]) => `${k}=${v}`).join(' ')}`,
  );
  if (report.missing.length) {
    lines.push('', 'MISSING (affected cases counted as failures, never faked):');
    for (const m of report.missing) lines.push(`  - ${m.what} — ${m.effect}`);
  }
  for (const s of Object.values(report.suites) as SuiteResult[]) {
    lines.push('', `${s.suite}: ${s.passed}/${s.cases} cases passed`);
    const rows: [string, string, string][] = [['metric', 'value', 'target']];
    for (const [metric, value] of Object.entries(s.metrics)) {
      rows.push([metric, fmt(value), report.header.targets[metric] ?? '']);
    }
    rows.push(['latency p50 (ms)', fmt(s.latency.p50Ms), '']);
    rows.push(['latency p95 (ms)', fmt(s.latency.p95Ms), 'builder/change p95 <= 8000, onboard <= 3000 (model targets, docs/09)']);
    rows.push(['latency calls', String(s.latency.calls), '']);
    const widths = [0, 1, 2].map((i) => Math.max(...rows.map((r) => r[i].length)));
    for (const r of rows) {
      lines.push(`  ${r[0].padEnd(widths[0])}  ${r[1].padStart(widths[1])}  ${r[2]}`);
    }
    if (s.failures.length) {
      lines.push(`  failures: ${s.failures.length} (first 10; full list in eval-report.json)`);
      for (const f of s.failures.slice(0, 10)) lines.push(`    ${f.id}: ${f.reason}`);
    }
  }
  lines.push('', `Overall: ${report.overall.pass ? 'PASS' : 'FAIL'}`);
  for (const r of report.overall.reasons) lines.push(`  - ${r}`);
  return lines.join('\n');
}

const esc = (s: unknown): string =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function reportHtml(report: EvalReport): string {
  const suiteSections = (Object.values(report.suites) as SuiteResult[]).map((s) => {
    const metricRows = Object.entries(s.metrics)
      .map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(fmt(v))}</td><td>${esc(report.header.targets[k] ?? '')}</td></tr>`)
      .join('');
    const failureRows = s.failures.slice(0, 100)
      .map((f) => `<tr><td>${esc(f.id)}</td><td>${esc(f.reason)}${f.detail ? `<br><small>${esc(f.detail)}</small>` : ''}</td></tr>`)
      .join('');
    return `<section>
      <h2>${esc(s.suite)} — ${s.passed}/${s.cases} cases passed</h2>
      <table><thead><tr><th>Metric</th><th>Value</th><th>Target</th></tr></thead>
      <tbody>${metricRows}
      <tr><td>latency p50 (ms)</td><td>${esc(fmt(s.latency.p50Ms))}</td><td></td></tr>
      <tr><td>latency p95 (ms)</td><td>${esc(fmt(s.latency.p95Ms))}</td><td>model targets docs/09</td></tr>
      <tr><td>latency calls</td><td>${s.latency.calls}</td><td></td></tr>
      </tbody></table>
      ${s.failures.length ? `<h3>Failures (${s.failures.length}${s.failures.length > 100 ? ', first 100 shown; full list in eval-report.json' : ''})</h3>
      <table><thead><tr><th>Case</th><th>Reason</th></tr></thead><tbody>${failureRows}</tbody></table>` : '<p>No failures.</p>'}
    </section>`;
  }).join('\n');

  const missing = report.missing.length
    ? `<section><h2>Missing functions (counted as failures, never faked)</h2><ul>${
        report.missing.map((m) => `<li><strong>${esc(m.what)}</strong> — ${esc(m.effect)}<br><small>tried: ${esc(m.tried.join('; '))}</small></li>`).join('')
      }</ul></section>`
    : '';

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${esc(report.header.title)}</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 2rem auto; max-width: 960px; padding: 0 1rem; line-height: 1.45; }
  table { border-collapse: collapse; width: 100%; margin: 0.5rem 0 1.5rem; }
  th, td { border: 1px solid currentColor; padding: 0.35rem 0.6rem; text-align: left; vertical-align: top; }
  .condition { border: 2px solid currentColor; padding: 0.75rem 1rem; }
  small { opacity: 0.75; }
</style></head><body>
<h1>${esc(report.header.title)}</h1>
<p class="condition"><strong>Condition:</strong> ${esc(report.header.condition)}</p>
<p>Suite: ${esc(report.header.suite)} · Seed: ${esc(report.header.seed)} · Generated: ${esc(report.header.generatedAt)}</p>
<p>Datasets: ${esc(Object.entries(report.header.datasetCounts).map(([k, v]) => `${k}=${v}`).join(' · '))}</p>
<p><strong>Overall: ${report.overall.pass ? 'PASS' : 'FAIL'}</strong></p>
${report.overall.reasons.length ? `<ul>${report.overall.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : ''}
${missing}
${suiteSections}
</body></html>
`;
}
