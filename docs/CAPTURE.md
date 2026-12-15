# Reproducing `docs/demo.gif`

The GIF is 14 screenshots of the generated HTML report, captured with Playwright.
Nothing is drawn or mocked.

```bash
# 1. Build and start the intentionally slow demo
npm run build
npm run serve:demo

# 2. In another terminal: audit it and write the report
node dist/bin/cli.js audit http://127.0.0.1:4173 \
  --budget perf-budget.json --throttle slow4g --cpu 4 \
  --html reports/atlas.html --no-fail

# 3. Capture the report UI
node scripts/capture_report.mjs reports/atlas.html reports/gif-frames

# 4. Compile the frames (requires Pillow: pip install pillow)
python scripts/compile_gif.py \
  --dir reports/gif-frames \
  --out docs/demo.gif \
  --caption "Atlas & Sand audit: budget gate, waterfall, unused JS, filterable findings"
```

The report embeds the audited page's screenshot as a JPEG data URI, so the GIF
contains both the audit evidence and the report UI. Re-run the audit whenever the
report layout changes; a stale demo is a docs bug.

On macOS/Linux, point the font paths in `compile_gif.py` at an installed bold and
regular sans font, or let it fall back to Pillow's bundled default.
