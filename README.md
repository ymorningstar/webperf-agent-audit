# webperf-agent-audit

**A performance budget gate that measures in a real browser before your users do.** Playwright drives Chromium, CDP collects the network and runtime evidence, and a single command turns LCP, CLS, lab INP, unused JavaScript, render-blocking CSS, and cache headers into a pass/fail your CI and your AI agent can act on.

![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
[![CI](https://github.com/ymorningstar/webperf-agent-audit/actions/workflows/ci.yml/badge.svg)](https://github.com/ymorningstar/webperf-agent-audit/actions/workflows/ci.yml)
![Node 22+](https://img.shields.io/badge/node-22%2B-339933.svg)
![Chromium CDP](https://img.shields.io/badge/browser-Chromium%20CDP-success.svg)
![MCP](https://img.shields.io/badge/MCP-stdio%20server-brightgreen.svg)
![Local-first](https://img.shields.io/badge/local--first-no%20hosted%20account-success.svg)

![Live Demo](docs/demo.gif)

*Captured from the real HTML report: a 42/100 budget, the render-blocking chain, 97% unused JavaScript, and filterable findings. The report itself is generated from the audit JSON; nothing in this GIF is a mock.*

---

## The gate, not the score

Lighthouse is good at telling you a page scored 63. It is less good at answering the question CI actually needs: **did this change make LCP worse, and by how much, against the budget we agreed on?**

This tool is deliberately narrow:

- one URL in, one budget object, one exit code;
- real Chromium via Playwright, not a synthetic parser or a mocked network;
- the same JSON drives a human HTML report, a Markdown PR table, and an MCP tool;
- no account, no uploaded URL, no hosted dashboard.

The included demo is a fictional Egyptian travel studio, **Atlas & Sand**. Its landing page is intentionally slow: a 437 KiB hero image, a 288 KiB bundle that is 97% unused, three parser-blocking head resources, no cache headers, a 420 ms boot task, a 240 ms click handler, and a promo banner inserted after first paint. It exists so every metric below has a genuine failure to detect.

---

## What is measured, and how

| Signal | Collection method | Notes |
|---|---|---|
| **LCP** | `PerformanceObserver('largest-contentful-paint', {buffered:true})` via an init script | Real paint timing and LCP element selector |
| **CLS** | `layout-shift` entries without recent input, summed | Lab session, not a field session |
| **INP (lab)** | `event` entries for `click`/`pointerdown`/`keydown`, then one synthetic button click | Maximum event duration; explicitly **not** field INP |
| **TBT** | `longtask` entries, sum of `(duration - 50 ms)` | Main-thread blocking proxy |
| **Render-blocking** | DOM scan of head `<link rel=stylesheet>` without media and sync head `<script src>`, matched to network records | Flags the chain, not a full critical-path solver |
| **JS / CSS / image transfer** | CDP `Network.responseReceived` + `loadingFinished` `encodedDataLength` | Encoded transfer bytes, not decompressed size |
| **Unused JavaScript** | Playwright `page.coverage.startJSCoverage()` (V8 precise coverage), union of zero-count ranges | Source-based; cross-origin scripts without source are not counted |
| **Cache health** | Response `Cache-Control`: missing, `no-store`, `no-cache`, or `max-age < 300` on static assets | Configurable as a budget rule |
| **Images** | `<img>` natural vs displayed size, width/height attributes, transfer bytes | Oversized and unsized images are flagged |
| **Network waterfall** | CDP request/response/loadingFinished timestamps relative to the document request | First 26 resources in the report |
| **Conditions** | CDP `Network.emulateNetworkConditions` and `Emulation.setCPUThrottlingRate` | Recorded in every report |

The vital observers are installed **before** navigation, with `buffered: true`, and vitals are read both before and after the synthetic interaction. That avoids the common mistake of reading CLS before the late layout shift lands.

```mermaid
flowchart LR
    cli["CLI · MCP · library"] --> audit["audit(url, budget)"]
    audit --> browser["Playwright Chromium"]
    browser --> cdp["CDP session<br/>Network · Performance · CPU"]
    browser --> init["PerformanceObserver init script<br/>LCP · CLS · event · longtask"]
    browser --> dom["DOM facts<br/>blocking head · images"]
    browser --> cov["V8 JS coverage"]
    cdp --> waterfall["waterfall + transfer bytes + cache headers"]
    init --> vitals["vitals"]
    dom --> chain["render-blocking chain"]
    cov --> unused["unused JavaScript"]
    vitals --> budget["budget evaluator"]
    waterfall --> budget
    chain --> budget
    unused --> budget
    budget --> json["JSON + Markdown"]
    budget --> html["self-contained HTML report"]
    budget --> mcp["MCP tools/call"]
```

### Project layout

```text
webperf-agent-audit/
├── src/
│   ├── audit.ts       Playwright + CDP measurement and findings
│   ├── budget.ts      schema validation, gate evaluation, Markdown export
│   ├── report.ts      self-contained HTML report + filter UI
│   ├── server.ts      static demo server (deliberately non-caching)
│   ├── mcp.ts         stdio JSON-RPC MCP server
│   └── bin/cli.ts     audit / serve / mcp / init / compare
├── examples/atlas-travel/  intentionally unoptimized demo page
├── scripts/           reproducible bundle, image, and MCP client scripts
├── tests/             18 tests, including a real browser audit
├── benchmarks/        measured result JSON + methodology
└── docs/demo.gif      real report capture, 14 frames
```

---

## Windows download

**[Download webperf-agent-audit v0.2.0](https://github.com/ymorningstar/webperf-agent-audit/releases/latest)** — portable ZIP with embedded Node and Edge/CDP support. Double-click `WebPerfAudit.cmd`, paste a URL, and the HTML report opens in your browser.

## Quickstart

Requires Node 22+ and a Chromium-family browser (Edge or Chrome). On Linux CI, Chrome is usually already installed; otherwise run `npx playwright-core install chromium`.

```bash
git clone https://github.com/ymorningstar/webperf-agent-audit.git
cd webperf-agent-audit
npm ci
npm run build
```

Start the demo in one terminal:

```bash
npm run serve:demo
# serving .../examples/atlas-travel at http://127.0.0.1:4173 (60 ms asset delay)
```

Audit it in another:

```bash
node dist/bin/cli.js audit http://127.0.0.1:4173 \
  --budget perf-budget.json --throttle slow4g --cpu 4 \
  --html reports/atlas.html
```

One real run of that command printed (add `--no-fail` if you want the shell to continue):

```console
$ node dist/bin/cli.js audit http://127.0.0.1:4173 --budget perf-budget.json --throttle slow4g --cpu 4 --no-fail --no-screenshot
Budget: FAIL (5/12, score 42/100)
LCP 5956 ms · CLS 0.041 · INP 272 ms · TBT 592 ms
Requests 9 · transfer 1171 KiB · render-blocking 3 · unused JS 274 KiB
[ERROR] LCP over budget
[ERROR] INP (lab interaction) over budget
[WARN] Total blocking time over budget
[WARN] Render-blocking requests over budget
[WARN] Unused JavaScript over budget
[WARN] Missing cache headers over budget
```

The process exits **1** on a failed budget (unless `--no-fail`), which is the CI gate. Open `reports/atlas.html` for the report shown in the GIF.

Audit any URL the machine can reach — local dev server, staging, or production:

```bash
node dist/bin/cli.js audit https://staging.example.com/checkout \
  --budget perf-budget.json --html reports/checkout.html --throttle fast3g
```

---

## Budgets

A budget is JSON. Missing fields fall back to the built-in defaults; negative or non-numeric limits are rejected before a browser launches.

```json
{
  "name": "checkout budget",
  "metrics": {
    "lcp_ms": 2500,
    "cls": 0.1,
    "inp_ms": 200,
    "tbt_ms": 300
  },
  "resources": {
    "total_js_bytes": 350000,
    "total_css_bytes": 100000,
    "total_transfer_bytes": 1200000,
    "requests": 45,
    "render_blocking_requests": 2,
    "unused_js_bytes": 180000
  },
  "rules": {
    "require_cache_headers": true,
    "max_image_bytes": 200000
  }
}
```

| Field | Meaning | Default |
|---|---|---:|
| `metrics.lcp_ms` | Largest Contentful Paint ceiling | 2500 |
| `metrics.cls` | Cumulative Layout Shift ceiling | 0.1 |
| `metrics.inp_ms` | Lab interaction latency ceiling | 200 |
| `metrics.tbt_ms` | Total blocking time ceiling | 300 |
| `resources.total_js_bytes` | Encoded JS transfer | 350,000 |
| `resources.total_css_bytes` | Encoded CSS transfer | 100,000 |
| `resources.total_transfer_bytes` | All resources | 1,200,000 |
| `resources.requests` | Request count | 45 |
| `resources.render_blocking_requests` | Parser-blocking head resources | 2 |
| `resources.unused_js_bytes` | V8 unused source bytes | 180,000 |
| `rules.require_cache_headers` | Require reusable Cache-Control on static assets | true |
| `rules.max_image_bytes` | Per-image transfer ceiling | 200,000 |

`webperf init` writes this object; `webperf init --force` replaces an existing file.

---

## CLI reference

| Command | What it does |
|---|---|
| `audit <url>` | Run the browser audit and gate it |
| `serve` | Serve the demo (`--root`, `--port`, `--delay`) |
| `mcp` | Start the stdio MCP server |
| `init` | Write a default `perf-budget.json` |
| `compare <a.json> <b.json>` | Delta table between two saved audit results |

`audit` flags: `--budget`, `--throttle none\|fast3g\|slow4g`, `--cpu 1..20`, `--timeout`, `--browser msedge\|chrome`, `--html`, `--json`, `--markdown`, `--no-screenshot`, `--no-fail`.

Output modes compose: `--json` gives the full machine-readable result, `--html` writes the self-contained report, and `--markdown` prints the PR table.

---

## MCP server

`webperf mcp` speaks newline-delimited JSON-RPC 2.0 on stdio — the transport MCP clients use for local servers. The implementation is dependency-free beyond the audit itself, so the handshake is small enough to inspect.

Tools:

| Tool | Arguments | Returns |
|---|---|---|
| `audit_webperf` | `url`, optional `budget`, `throttle`, `cpu` | Markdown PR report + structured vitals, budget checks, findings, waterfall |
| `get_webperf_budget` | none | Default budget object |

Register it with an MCP client by pointing the command at the built CLI:

```json
{
  "mcpServers": {
    "webperf": {
      "command": "node",
      "args": ["/absolute/path/to/webperf-agent-audit/dist/bin/cli.js", "mcp"]
    }
  }
}
```

Verify the real process without any MCP client installed:

```bash
npm run mcp:smoke
# initialize ok: 2024-11-05
# tools/list ok: audit_webperf, get_webperf_budget
# tools/call ok: lcp budget 2500 ms
```

An agent can therefore ask "audit staging and tell me which budget check failed" and get the same result the CI gate uses. Tool calls return `isError: true` for bad URLs and browser failures rather than crashing the server.

---

## CI gate

```yaml
name: web performance
on: pull_request
jobs:
  budget:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v4
        with: { node-version: 24, cache: npm }
      - run: npm ci && npm run build
      - run: npm run serve:demo & sleep 2
      - run: node dist/bin/cli.js audit http://127.0.0.1:4173 --budget perf-budget.json --html reports/webperf.html
      - uses: actions/upload-artifact@v4
        if: always()
        with: { name: webperf-report, path: reports/webperf.html }
```

The audit exits non-zero on a failed check, so the job fails without an extra assertion. Attach `result.markdown` (or `--markdown`) to a PR comment if you want the table inline.

---

## Measured results

Environment: Windows 11, 12 logical CPUs, Edge 159.0.4402.55 headless, Node 24.11, 1280×800 viewport, Slow 4G network (150 ms RTT, 1.6 Mbps down), 4× CPU throttling. Run:

```bash
npm run serve:demo
npm run audit:demo
```

| Signal | Measured | Budget | Result |
|---|---:|---:|---|
| LCP | 5,992 ms | 2,500 ms | fail |
| CLS | 0.041 | 0.100 | pass |
| INP (synthetic click) | 272 ms | 200 ms | fail |
| TBT | 966 ms | 300 ms | fail |
| JavaScript transfer | 288,224 B (281.5 KiB) | 350,000 B | pass |
| CSS transfer | 13,020 B | 100,000 B | pass |
| All transfer | 1,199,165 B | 1,200,000 B | pass |
| Requests | 9 | 45 | pass |
| Render-blocking head resources | 3 | 2 | fail |
| Unused JavaScript | 280,302 B (273.7 KiB, 97% of app.js) | 180,000 B | fail |
| Static assets without cache headers | 7 | 0 | fail |
| Oversized images | 1 (437 KiB hero) | 0 | fail |

**Budget score: 42/100. Audit wall time: 9.2 s.**

Raw result: [`benchmarks/results.json`](benchmarks/results.json). Method and variance notes: [`benchmarks/RESULTS.md`](benchmarks/RESULTS.md).

### Why these numbers matter more than a score

- The **LCP element is the hero image**, so the report names the thing to fix. Compressing the 437 KiB JPEG below 200 KiB and adding dimensions is a concrete action, not "improve performance".
- The **288 KiB JavaScript is 97% unused** during the audit; the coverage table lists offsets by script, so the next step is deleting or code-splitting the generated helpers, not guessing.
- **Three head resources block first paint**, and none has a cache header. The report lists the chain and the missing headers separately.
- The **INP is 272 ms because the demo's click handler runs a real 240 ms loop**; it is a lab interaction, not field data, and is labeled that way in every surface.

---

## Limitations, honestly

- **Lab, not field.** LCP/CLS come from one throttled headless session. Real users have different devices, caches, and interactions. INP is one synthetic click; CrUX field INP is not measured.
- **TBT is not INP.** It is a main-thread blocking proxy and is reported separately.
- **Chromium only.** The collector needs CDP; Firefox and WebKit are not supported. Safari behavior is not represented.
- **Encoded bytes.** Transfer sizes are CDP encoded lengths, influenced by compression and connection reuse. They are not uncompressed bundle sizes (unused JS is source-based).
- **Render-blocking detection is a DOM heuristic.** It catches parser-blocking head stylesheets and sync scripts; it does not model every `@import`, preload, or critical-CSS inlining strategy.
- **Cross-origin coverage is limited.** V8 coverage needs script source; scripts without source are skipped rather than estimated.
- **Headless variance.** Fonts, GPU rasterization, and timing jitter move numbers a few percent between runs. Compare like-for-like and keep the same throttle settings.
- **No authentication or URL allowlist.** The tool will audit any URL the machine can reach, including internal addresses. Run it in a sandboxed CI runner if agents can supply arbitrary URLs; that is an SSRF boundary, not a bug in the report.
- **The demo is deliberately bad.** Atlas & Sand is fictional and its page is a fixture. The report's failures are real measurements of an intentionally unoptimized page, not a claim about a real business.

---

## Testing

```bash
npm run build
npm test          # 18 tests
npm run mcp:smoke # real child process, stdio JSON-RPC
```

Coverage includes budget defaults and validation, pass/fail evaluation, Markdown rows, HTML escaping and filters, static server MIME/traversal/404 behavior, MCP handshake/tools list/tools call/error paths, and one real browser audit of the demo page that asserts LCP, INP, coverage, blocking resources, cache findings, and budget failure. Browser tests skip with an explicit reason when no Chromium-family browser is installed; CI runs them on Chrome.

## Troubleshooting

**`no Chromium-family browser could be launched`** — install Edge/Chrome, or run `npx playwright-core install chromium`; set `WEBPERF_BROWSER=chrome` to force a channel.

**LCP is null** — the page never painted content, or it navigated during the audit. Check the URL and navigation timeout.

**INP is null** — the page had no button and the synthetic click produced no event entry. That is reported as no lab interaction, not zero latency.

**All cache checks fail** — the server is sending no `Cache-Control`; that is exactly what the demo server does on purpose.

**Numbers jump between runs** — headless timing is noisy. Re-run with the same throttle/CPU settings; use `compare` for deltas.

**MCP client sees no output** — MCP logs go to stderr and JSON-RPC to stdout. Run `npm run mcp:smoke` to confirm the process itself works.

## License

MIT © 2026 Youssif Abdelfattah.
