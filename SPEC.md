# webperf-agent-audit — Engineering Specification

Status: implemented, v0.1.0. This document defines the measurement contract; the
README defines usage.

## 1. Scope

A single-process CLI/library/MCP server that:

- launches a real Chromium-family browser through Playwright;
- measures lab Core Web Vitals and resource behavior through CDP and
  PerformanceObserver;
- evaluates a JSON budget and returns pass/fail;
- emits JSON, a self-contained HTML report, and a Markdown PR table;
- exposes the same audit as MCP tools over stdio JSON-RPC.

Non-goals: field/RUM collection, Lighthouse parity, multi-page crawling,
authentication, hosted storage, Firefox/WebKit support, SSRF protection.

## 2. Browser lifecycle

1. Launch `msedge`, then `chrome`, then bundled Chromium; `WEBPERF_BROWSER`
   overrides the channel order.
2. Create a context at 1280×800, deviceScaleFactor 1, fixed UA.
3. Open a CDP session; enable `Network` and `Performance`.
4. If `cpu > 1`, `Emulation.setCPUThrottlingRate`.
5. If throttled, `Network.emulateNetworkConditions`:
   - `slow4g`: 150 ms RTT, 1.6 Mbps down, 750 kbps up;
   - `fast3g`: 100 ms RTT, 3 Mbps down, 1.5 Mbps up.
6. Install the vitals init script, start JS coverage.
7. Navigate with `waitUntil: "load"` and a configurable timeout.
8. Wait 1,100 ms for late paints and shifts; read vitals.
9. Click the first visible `button` (or a corner if none) to produce a lab
   interaction; wait 400 ms; read vitals again and take the max of numeric
   signals.
10. Collect DOM facts, CDP performance metrics, screenshot, coverage.
11. Close the context/browser before constructing the result.

## 3. Metric definitions

- **LCP**: maximum `startTime` over `largest-contentful-paint` entries; element
  described as `tag#id.class`.
- **CLS**: sum of `layout-shift.value` where `hadRecentInput` is false.
- **INP (lab)**: maximum `duration` over `event` entries whose name is `click`,
  `pointerdown`, or `keydown`, with `durationThreshold: 16`. This is not field
  INP and is labeled as such in all outputs.
- **TBT**: sum over `longtask` entries of `max(0, duration - 50)`.
- **FCP**: first `first-contentful-paint` paint entry.
- **DOMContentLoaded / load**: navigation timing entries.

Observers are registered before navigation with `buffered: true`. Numeric
values are rounded (LCP/TBT/INP to integer ms, CLS to 4 decimals).

## 4. Network contract

`Network.requestWillBeSent` establishes the resource and the document timestamp
origin. `responseReceived` contributes status, MIME, headers, and encoded length.
`loadingFinished`/`loadingFailed` finalize end time and transfer bytes. Data and
blob URLs are skipped.

Resource typing: script/stylesheet/image/font/document by CDP type or MIME.
Third party = host differs from the audited page host.

Cache header is reusable only when present, not `no-store`/`no-cache`, and either
`max-age >= 300` or `immutable`.

## 5. Render-blocking and images

- Head `<link rel~=stylesheet>` with no `disabled` and media absent/`all`.
- Head `<script src>` without `async` or `defer`.
- URLs normalized (hash removed) and matched against network records for
  transfer/duration.
- Images: displayed size, natural size, width/height attribute presence, transfer
  bytes; oversized when transfer > the budget's `max_image_bytes`.

This is a DOM heuristic, explicitly not a full critical-path solver.

## 6. Coverage

Playwright V8 precise coverage (`startJSCoverage` before navigation). For every
entry with source:

- `unused` is the union of all ranges with `count === 0`;
- total is source length;
- percent is unused/total.

Positive ranges are not used to mark coverage because V8 reports an executed
outer wrapper spanning the whole file, which would classify every dead helper as
used. Entries without source are omitted.

## 7. Budget contract

Schema: `name`, `metrics`, `resources`, `rules`. Missing fields fall back to
defaults; non-numeric/negative numbers and non-boolean rules are rejected.

Checks (12 by default):

| id | comparison | unit |
|---|---|---|
| lcp_ms | max | ms |
| cls | max | score |
| inp_ms | max | ms |
| tbt_ms | max | ms |
| total_js_bytes | max | bytes |
| total_css_bytes | max | bytes |
| total_transfer_bytes | max | bytes |
| requests | max | count |
| render_blocking_requests | max | count |
| unused_js_bytes | max | bytes |
| cache_missing_count | max 0 | count |
| oversized_images | max 0 | count |

`cache_missing_count` is omitted when `require_cache_headers` is false.
Evaluation returns `passed`, `checks`, counts, and score
`round(passed/total*100)`. Missing LCP/INP are treated as 0 for gate purposes but
reported as null; a page that never paints should be caught by review, not
silently pass because the value was absent.

## 8. Outputs

- **JSON**: `AuditResult` including URL, vitals, summary, resources, blocking
  chain, images, coverage, CDP metrics, findings, budget, screenshot data URI,
  Markdown.
- **Markdown**: budget table, render-blocking list, lab vitals, conditions.
- **HTML**: self-contained dark report with metric cards, score ring, screenshot,
  budget table, blocking and coverage tables, waterfall, findings filters, and
  diagnostics. All untrusted strings escaped. No external assets.
- **CLI exit code**: 0 when budget passes or `--no-fail`; 1 when it fails;
  2 for usage/config errors.

## 9. MCP contract

Transport: newline-delimited JSON-RPC 2.0 on stdio. Logs go to stderr only.

Methods:

- `initialize` → protocolVersion `2024-11-05`, tools capability, serverInfo.
- `notifications/initialized` → no response.
- `ping` → `{}`.
- `tools/list` → `audit_webperf`, `get_webperf_budget`.
- `tools/call`:
  - `audit_webperf` validates absolute http(s) URL, optional budget object,
    throttle enum, CPU 1..20; runs the audit; returns Markdown content plus
    structured vitals/budget/findings. Errors become `isError: true`.
  - `get_webperf_budget` returns the default budget.
- unknown method → -32601; parse error → -32700; invalid request → -32600.

## 10. Test obligations

Budget: defaults, partial merge, invalid input, clean pass, each failure mode,
cache-rule disable, Markdown rows.

Server: root, MIME, no cache headers, 404, traversal, temporary root.

Report: self-contained, filters, diagnostics, HTML escaping, screenshot.

MCP: handshake, capabilities, tools/list schema, tools/call result and errors,
parse errors, stdout contains only JSON.

Browser: real audit of the demo; asserts requests, LCP, lab INP, coverage,
blocking count, cache misses, budget failure, findings, Markdown, browser version.
Skips only when no Chromium-family browser exists.

CI: Node 24, `npm ci`, build, `npm test`, `npm run mcp:smoke`.

## 11. Performance and limits

- Audit wall time ~9 s on the demo under Slow 4G + 4× CPU.
- TBT varies between runs because long-task attribution depends on scheduling.
- Transfer bytes are encoded, not decompressed.
- Only Chromium/CDP is supported.
- The tool will audit any reachable URL; callers must sandbox it if URLs are
  untrusted (SSRF).
