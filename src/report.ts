import type { AuditResult, BudgetCheck, Finding } from "./types.js";

function escape(value: string | null | undefined): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function format(check: BudgetCheck): string {
  if (check.unit === "bytes") return `${(check.actual / 1024).toFixed(1)} KiB`;
  if (check.unit === "ms") return `${check.actual.toFixed(0)} ms`;
  if (check.unit === "score") return check.actual.toFixed(3);
  return check.actual.toFixed(0);
}

function formatLimit(check: BudgetCheck): string {
  if (check.unit === "bytes") return `${(check.limit / 1024).toFixed(1)} KiB`;
  if (check.unit === "ms") return `${check.limit.toFixed(0)} ms`;
  if (check.unit === "score") return check.limit.toFixed(3);
  return check.limit.toFixed(0);
}

function shortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split("/").filter(Boolean);
    return parts.slice(-2).join("/") || parsed.host;
  } catch {
    return url;
  }
}

function severityLabel(finding: Finding): string {
  return finding.severity === "error" ? "Error" : finding.severity === "warn" ? "Warning" : "Info";
}

function metricCard(label: string, value: string, detail: string, good: boolean): string {
  return `<div class="metric ${good ? "good" : "bad"}">
      <div class="metric-label">${escape(label)}</div>
      <div class="metric-value">${escape(value)}</div>
      <div class="metric-detail">${escape(detail)}</div>
    </div>`;
}

function waterfallRows(result: AuditResult): string {
  const resources = result.resources
    .filter((resource) => resource.transferBytes > 0 || resource.status > 0)
    .slice(0, 26);
  const maxEnd = Math.max(1, ...resources.map((resource) => resource.endMs));
  return resources
    .map((resource) => {
      const left = Math.min(98, Math.max(0, (resource.startMs / maxEnd) * 100));
      const width = Math.min(100 - left, Math.max(0.8, ((resource.endMs - resource.startMs) / maxEnd) * 100));
      const type = resource.resourceType || "other";
      return `<tr>
        <td class="res-name" title="${escape(resource.url)}">${escape(shortUrl(resource.url))}</td>
        <td><span class="type ${escape(type)}">${escape(type)}</span></td>
        <td class="waterfall"><div class="track"><span class="bar ${escape(type)}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%"></span></div></td>
        <td class="num">${(resource.transferBytes / 1024).toFixed(1)}</td>
        <td class="num ${resource.status >= 400 || resource.failed ? "fail" : ""}">${resource.failed ? "ERR" : resource.status || "—"}</td>
      </tr>`;
    })
    .join("\n");
}

function checkRows(result: AuditResult): string {
  return result.budget.checks
    .map(
      (check) => `<tr class="${check.passed ? "" : "row-fail"}">
        <td>${escape(check.label)}</td>
        <td class="num">${escape(formatLimit(check))}</td>
        <td class="num">${escape(format(check))}</td>
        <td><span class="status ${check.passed ? "pass" : "fail"}">${check.passed ? "PASS" : "FAIL"}</span></td>
      </tr>`,
    )
    .join("\n");
}

function findingRows(result: AuditResult): string {
  return result.findings
    .map(
      (finding) => `<article class="finding ${escape(finding.severity)}" data-severity="${escape(finding.severity)}">
        <div class="finding-head">
          <span class="badge ${escape(finding.severity)}">${escape(severityLabel(finding))}</span>
          <span class="category">${escape(finding.category)}</span>
        </div>
        <h3>${escape(finding.title)}</h3>
        <p>${escape(finding.detail)}</p>
        ${finding.evidence ? `<code>${escape(finding.evidence)}</code>` : ""}
      </article>`,
    )
    .join("\n");
}

function renderBlockingRows(result: AuditResult): string {
  if (result.renderBlocking.length === 0) {
    return `<tr><td colspan="4" class="muted">No parser-blocking head resources detected.</td></tr>`;
  }
  return result.renderBlocking
    .map(
      (item) => `<tr>
        <td><span class="type ${escape(item.kind)}">${escape(item.kind)}</span></td>
        <td class="res-name" title="${escape(item.url)}">${escape(shortUrl(item.url))}</td>
        <td class="num">${(item.transferBytes / 1024).toFixed(1)} KiB</td>
        <td class="num">${item.durationMs.toFixed(0)} ms</td>
      </tr>`,
    )
    .join("\n");
}

function coverageRows(result: AuditResult): string {
  if (result.coverage.entries.length === 0) {
    return `<tr><td colspan="4" class="muted">Coverage data was not available for these scripts.</td></tr>`;
  }
  return result.coverage.entries
    .slice(0, 8)
    .map(
      (entry) => `<tr>
        <td class="res-name" title="${escape(entry.url)}">${escape(shortUrl(entry.url))}</td>
        <td class="num">${(entry.totalBytes / 1024).toFixed(1)} KiB</td>
        <td class="num">${(entry.unusedBytes / 1024).toFixed(1)} KiB</td>
        <td><div class="unused"><span style="width:${Math.min(100, entry.unusedPercent).toFixed(1)}%"></span></div><em>${entry.unusedPercent.toFixed(0)}%</em></td>
      </tr>`,
    )
    .join("\n");
}

export function renderReport(result: AuditResult): string {
  const checksById = new Map(result.budget.checks.map((check) => [check.id, check]));
  const lcp = checksById.get("lcp_ms");
  const cls = checksById.get("cls");
  const inp = checksById.get("inp_ms");
  const tbt = checksById.get("tbt_ms");
  const screenshot = result.screenshotDataUri
    ? `<img class="page-shot" src="${result.screenshotDataUri}" alt="Screenshot of the audited page">`
    : `<div class="page-shot missing">No screenshot captured</div>`;
  const verdict = result.budget.passed
    ? `<span class="verdict pass">Budget met</span>`
    : `<span class="verdict fail">Budget failed</span>`;
  const failed = result.budget.totalCount - result.budget.passedCount;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Web performance report — ${escape(result.finalUrl)}</title>
<style>
:root {
  color-scheme: light;
  --bg: #0d1418; --panel: #111b21; --panel-2: #16232b; --line: #24343d;
  --ink: #e7efee; --muted: #8fa3a6; --teal: #5eead4; --teal-soft: #103c38;
  --amber: #f2c46d; --red: #ff8b80; --blue: #8fc7ff; --paper: #f4efe4;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink);
  font: 14.5px/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 1180px; margin: 0 auto; padding: 30px 26px 64px; }
a { color: var(--teal); }
.eyebrow { margin: 0; color: var(--muted); font-size: 11px; letter-spacing: .16em; text-transform: uppercase; }
header { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; flex-wrap: wrap; padding-bottom: 22px; border-bottom: 1px solid var(--line); }
h1 { margin: 6px 0 4px; font-size: clamp(25px, 3.4vw, 38px); font-weight: 550; letter-spacing: -.03em; }
.url { color: var(--muted); word-break: break-all; max-width: 70ch; }
.header-right { display: flex; align-items: center; gap: 18px; }
.score-ring { --score: ${result.budget.score}; width: 92px; height: 92px; border-radius: 50%;
  display: grid; place-items: center; background: conic-gradient(var(--teal) calc(var(--score) * 1%), #1d2b32 0);
  position: relative; flex: 0 0 auto; }
.score-ring::before { content: ""; position: absolute; inset: 6px; border-radius: 50%; background: var(--panel); }
.score-inner { position: relative; text-align: center; }
.score-inner b { display: block; font-size: 25px; line-height: 1; }
.score-inner span { color: var(--muted); font-size: 10px; letter-spacing: .1em; }
.verdict { display: inline-block; margin-bottom: 4px; padding: 4px 10px; border-radius: 99px; font-size: 11.5px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; }
.verdict.pass { color: var(--teal); background: var(--teal-soft); }
.verdict.fail { color: var(--red); background: #3b1d1b; }
.hero { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(320px, .8fr); gap: 22px; margin-top: 24px; }
.shot-wrap { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 12px; }
.page-shot { width: 100%; border-radius: 7px; display: block; border: 1px solid #2b3a42; }
.page-shot.missing { min-height: 180px; display: grid; place-items: center; color: var(--muted); }
.metrics { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.metric { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 15px 16px; min-height: 106px; }
.metric.good { border-color: #23564e; }
.metric.bad { border-color: #5c302b; }
.metric-label { color: var(--muted); font-size: 11px; letter-spacing: .11em; text-transform: uppercase; }
.metric-value { font-size: 30px; font-weight: 600; letter-spacing: -.03em; margin-top: 3px; }
.metric.good .metric-value { color: var(--teal); }
.metric.bad .metric-value { color: var(--red); }
.metric-detail { color: var(--muted); font-size: 11.5px; margin-top: 2px; }
.conditions { display: flex; gap: 7px; flex-wrap: wrap; margin-top: 12px; }
.chip { border: 1px solid var(--line); border-radius: 99px; padding: 5px 10px; color: var(--muted); font-size: 11.5px; }
section { margin-top: 26px; }
h2 { font-size: 13px; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); margin: 0 0 10px; }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
table { width: 100%; border-collapse: collapse; font-size: 12.8px; }
th { text-align: left; color: var(--muted); font-weight: 500; padding: 10px 12px; border-bottom: 1px solid var(--line); background: var(--panel-2); }
td { padding: 9px 12px; border-bottom: 1px solid #1c2a31; vertical-align: middle; }
tr:last-child td { border-bottom: none; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.fail, .row-fail td { color: var(--red); }
.status { font-size: 10.5px; font-weight: 750; letter-spacing: .08em; padding: 3px 7px; border-radius: 4px; }
.status.pass { color: var(--teal); background: var(--teal-soft); }
.status.fail { color: var(--red); background: #3b1d1b; }
.res-name { max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #c7d6d3; }
.type { font-size: 10px; text-transform: uppercase; letter-spacing: .05em; padding: 2px 6px; border-radius: 3px; background: #22323a; color: var(--muted); }
.type.script { color: var(--amber); } .type.stylesheet { color: var(--blue); }
.type.document { color: var(--teal); } .type.image { color: #f0a6d0; }
.waterfall { width: 42%; }
.track { position: relative; height: 9px; background: #0c151a; border-radius: 5px; overflow: hidden; }
.bar { position: absolute; top: 0; bottom: 0; border-radius: 5px; background: var(--blue); }
.bar.script { background: var(--amber); } .bar.stylesheet { background: var(--blue); }
.bar.document { background: var(--teal); } .bar.image { background: #d690b9; }
.unused { display: inline-block; width: 130px; height: 7px; background: #0c151a; border-radius: 4px; overflow: hidden; vertical-align: middle; }
.unused span { display: block; height: 100%; background: var(--amber); }
.unused + em { color: var(--muted); font-style: normal; margin-left: 7px; font-size: 11.5px; }
.filters { display: flex; gap: 8px; margin: 0 0 12px; flex-wrap: wrap; }
.filters button { border: 1px solid var(--line); background: transparent; color: var(--muted); padding: 7px 12px; border-radius: 99px; font: inherit; font-size: 12px; cursor: pointer; }
.filters button.active { border-color: var(--teal); color: var(--teal); background: var(--teal-soft); }
.findings { display: grid; grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 12px; }
.finding { background: var(--panel); border: 1px solid var(--line); border-left-width: 3px; border-radius: 10px; padding: 14px 16px; }
.finding.error { border-left-color: var(--red); }
.finding.warn { border-left-color: var(--amber); }
.finding.info { border-left-color: #4d6f86; }
.finding-head { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
.badge { font-size: 9.5px; font-weight: 750; letter-spacing: .08em; text-transform: uppercase; padding: 2px 7px; border-radius: 3px; }
.badge.error { background: #3b1d1b; color: var(--red); }
.badge.warn { background: #3a2f17; color: var(--amber); }
.badge.info { background: #1c2e39; color: #9fc7dd; }
.category { color: var(--muted); font-size: 10.5px; letter-spacing: .07em; text-transform: uppercase; }
.finding h3 { margin: 0 0 4px; font-size: 15px; font-weight: 600; }
.finding p { margin: 0; color: #b9c8c6; font-size: 12.8px; }
.finding code { display: block; margin-top: 8px; color: var(--muted); font-size: 11px; overflow-wrap: anywhere; }
.muted { color: var(--muted); }
.split { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
footer { margin-top: 30px; padding-top: 16px; border-top: 1px solid var(--line); color: var(--muted); font-size: 11.5px; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
@media (max-width: 860px) { .hero, .split { grid-template-columns: 1fr; } .score-ring { width: 76px; height: 76px; } }
</style>
</head>
<body><main>
<header>
  <div>
    <p class="eyebrow">webperf-agent-audit · lab report</p>
    <h1>${escape(result.budgetName)}</h1>
    <div class="url">${escape(result.finalUrl)}</div>
  </div>
  <div class="header-right">
    <div>
      ${verdict}
      <div class="eyebrow">${result.budget.passedCount}/${result.budget.totalCount} checks · ${failed} failing</div>
    </div>
    <div class="score-ring"><div class="score-inner"><b>${result.budget.score}</b><span>/ 100</span></div></div>
  </div>
</header>

<div class="hero">
  <div>
    <div class="metrics">
      ${metricCard("LCP", lcp ? format(lcp) : "—", lcp ? `budget ${formatLimit(lcp)}` : "not observed", lcp?.passed ?? true)}
      ${metricCard("CLS", cls ? cls.actual.toFixed(3) : "—", cls ? `budget ${formatLimit(cls)}` : "not observed", cls?.passed ?? true)}
      ${metricCard("INP (lab)", inp ? format(inp) : "—", inp ? `budget ${formatLimit(inp)} · synthetic click` : "no interaction", inp?.passed ?? true)}
      ${metricCard("TBT", tbt ? format(tbt) : "—", tbt ? `budget ${formatLimit(tbt)}` : "not observed", tbt?.passed ?? true)}
    </div>
    <div class="conditions">
      <span class="chip">${escape(result.throttle)} network</span>
      <span class="chip">CPU ${result.cpuThrottle}×</span>
      <span class="chip">Chromium ${escape(result.browserVersion)}</span>
      <span class="chip">${result.summary.requests} requests · ${(result.summary.totalTransferBytes / 1024).toFixed(0)} KiB</span>
      <span class="chip">${result.durationMs} ms audit</span>
    </div>
  </div>
  <div class="shot-wrap">${screenshot}</div>
</div>

<section>
  <h2>Budget gate</h2>
  <div class="panel"><table>
    <thead><tr><th>Check</th><th class="num">Budget</th><th class="num">Measured</th><th>Result</th></tr></thead>
    <tbody>${checkRows(result)}</tbody>
  </table></div>
</section>

<div class="split">
  <section>
    <h2>Render-blocking chain</h2>
    <div class="panel"><table>
      <thead><tr><th>Kind</th><th>Resource</th><th class="num">Transfer</th><th class="num">Duration</th></tr></thead>
      <tbody>${renderBlockingRows(result)}</tbody>
    </table></div>
  </section>
  <section>
    <h2>Unused JavaScript</h2>
    <div class="panel"><table>
      <thead><tr><th>Script</th><th class="num">Total</th><th class="num">Unused</th><th>Share</th></tr></thead>
      <tbody>${coverageRows(result)}</tbody>
    </table></div>
  </section>
</div>

<section>
  <h2>Network waterfall <span class="muted">· first ${Math.min(26, result.resources.length)} resources</span></h2>
  <div class="panel"><table>
    <thead><tr><th>Resource</th><th>Type</th><th class="waterfall">Timeline</th><th class="num">KiB</th><th class="num">Status</th></tr></thead>
    <tbody>${waterfallRows(result)}</tbody>
  </table></div>
</section>

<section>
  <h2>Findings</h2>
  <div class="filters" id="filters">
    <button class="active" data-filter="all" type="button">All ${result.findings.length}</button>
    <button data-filter="error" type="button">Errors ${result.findings.filter((item) => item.severity === "error").length}</button>
    <button data-filter="warn" type="button">Warnings ${result.findings.filter((item) => item.severity === "warn").length}</button>
    <button data-filter="info" type="button">Info ${result.findings.filter((item) => item.severity === "info").length}</button>
  </div>
  <div class="findings" id="findings">${findingRows(result)}</div>
</section>

<section>
  <h2>Diagnostics</h2>
  <div class="panel"><table>
    <thead><tr><th>Signal</th><th class="num">Value</th></tr></thead>
    <tbody>
      <tr><td>JavaScript transfer</td><td class="num">${(result.summary.jsBytes / 1024).toFixed(1)} KiB</td></tr>
      <tr><td>Unused JavaScript</td><td class="num">${(result.coverage.unusedBytes / 1024).toFixed(1)} KiB</td></tr>
      <tr><td>CSS transfer</td><td class="num">${(result.summary.cssBytes / 1024).toFixed(1)} KiB</td></tr>
      <tr><td>Third-party requests</td><td class="num">${result.summary.thirdPartyRequests}</td></tr>
      <tr><td>Missing cache headers</td><td class="num">${result.summary.cacheMissingCount}</td></tr>
      <tr><td>JS heap used (CDP)</td><td class="num">${((result.cdpMetrics.JSHeapUsedSize ?? 0) / 1024 / 1024).toFixed(2)} MiB</td></tr>
    </tbody>
  </table></div>
</section>

<footer>
  <span>Measured ${escape(result.startedAt)} · ${escape(result.url)}</span>
  <span>Lab conditions, not field data. INP is one synthetic click.</span>
</footer>
</main>
<script>
(function () {
  var buttons = Array.prototype.slice.call(document.querySelectorAll('#filters button'));
  var cards = Array.prototype.slice.call(document.querySelectorAll('#findings .finding'));
  buttons.forEach(function (button) {
    button.addEventListener('click', function () {
      buttons.forEach(function (other) { other.classList.remove('active'); });
      button.classList.add('active');
      var filter = button.getAttribute('data-filter');
      cards.forEach(function (card) {
        card.style.display = filter === 'all' || card.getAttribute('data-severity') === filter ? '' : 'none';
      });
    });
  });
})();
</script>
</body></html>`;
}
