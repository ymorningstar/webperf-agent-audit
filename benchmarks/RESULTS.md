# Measured audit results

The fixture is the fictional Atlas & Sand storefront in `examples/atlas-travel`.
It is intentionally unoptimized so every measured signal has something real to
report. Numbers below come from the shipped release path: Playwright + Edge,
CDP network/CPU emulation, PerformanceObserver, V8 coverage, and SQLite-free
JSON output.

## Environment

| Item | Value |
|---|---|
| OS | Windows 11 (10.0.26300) |
| CPUs | 12 logical |
| Browser | Edge 159.0.4402.55, headless |
| Node | 24.11.0 |
| Viewport | 1280 × 800 |
| Network | CDP Slow 4G: 150 ms RTT, 1.6 Mbps down, 750 kbps up |
| CPU | CDP 4× throttling |
| Demo server | 60 ms artificial asset delay, no Cache-Control |
| Budget | `perf-budget.json` (2.5 s LCP, 0.1 CLS, 200 ms lab INP, 300 ms TBT) |

## Final run

| Signal | Value |
|---|---:|
| LCP | 5,992 ms (hero image) |
| CLS | 0.041 |
| INP, synthetic click | 272 ms |
| TBT | 966 ms |
| FCP | 5,472 ms |
| DOMContentLoaded | 4,921 ms |
| Load | 6,081 ms |
| Requests | 9 |
| Transfer | 1,199,165 B |
| JavaScript | 288,224 B |
| CSS | 13,020 B |
| Images | 890,225 B |
| Render-blocking head resources | 3 (2 CSS, 1 sync JS) |
| Unused JavaScript | 280,302 B of 288,224 B (97%) |
| Static assets without reusable cache header | 7 |
| Oversized images | 1 (hero, 437 KiB) |
| Budget score | 42 / 100 (5 of 12 checks pass) |
| Audit wall time | 9.2 s |

Raw JSON: [`results.json`](results.json).

## Run-to-run variance

Two consecutive runs with identical settings:

| Run | LCP | CLS | INP | TBT | Unused JS |
|---|---:|---:|---:|---:|---:|
| A | 5,992 ms | 0.041 | 272 ms | 966 ms | 280,302 B |
| B | 5,956 ms | 0.041 | 272 ms | 592 ms | 280,302 B |

LCP, CLS, INP, and coverage are stable here; TBT moved by ~380 ms because
long-task attribution depends on how the 420 ms demo task and the 288 KiB parse
interleave under CPU throttling. That is recorded as a limitation, not smoothed
away.

## Why each failure exists in the fixture

| Failure | Cause in the demo |
|---|---|
| LCP 5,992 ms | 437 KiB hero JPEG, 60 ms delay, 1.6 Mbps network, CSS + JS blocking paint |
| Lab INP 272 ms | `#plan-trip` click handler runs a real 240 ms busy loop |
| TBT 966 ms | 420 ms boot task plus parsing/executing the oversized bundle at 4× CPU |
| 3 blocking resources | Two head stylesheets and one sync head script |
| 97% unused JS | 1,800 generated pure helper functions are never called |
| 7 missing cache headers | The static server deliberately sends no `Cache-Control` |
| Oversized image | Hero is above the 200,000 B per-image budget |

## What is not measured

- Field data (CrUX/RUM). This is a single lab session.
- Real INP. The tool reports a synthetic click latency and labels it.
- Safari/Firefox behavior.
- Uncompressed bundle sizes. Transfer bytes are CDP encoded lengths; unused JS
  is V8 source coverage.
- Server-side timing or database latency.

## Reproduce

```bash
npm run build
npm run serve:demo
npm run audit:demo
```
