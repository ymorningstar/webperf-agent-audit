import { evaluateBudget, toMarkdown } from "../src/budget.js";
import { DEFAULT_BUDGET } from "../src/budget.js";
import type { AuditResult, BudgetCheck, CoverageSummary, ImageInfo, ResourceSummary, Vitals } from "../src/types.js";

export const baseVitals: Vitals = {
  lcpMs: 1900,
  lcpElement: "img.hero",
  cls: 0.04,
  inpMs: 120,
  tbtMs: 90,
  fcpMs: 1200,
  domContentLoadedMs: 1700,
  loadMs: 2100,
};

export const baseSummary: ResourceSummary = {
  requests: 12,
  failedRequests: 0,
  totalTransferBytes: 500_000,
  jsBytes: 120_000,
  cssBytes: 20_000,
  imageBytes: 300_000,
  fontBytes: 0,
  htmlBytes: 8_000,
  thirdPartyRequests: 0,
  thirdPartyBytes: 0,
  cacheMissingCount: 0,
};

export const baseCoverage: CoverageSummary = {
  totalBytes: 120_000,
  unusedBytes: 40_000,
  entries: [{ url: "http://example.test/app.js", totalBytes: 120_000, unusedBytes: 40_000, unusedPercent: 33.3 }],
};

export const baseImages: ImageInfo[] = [
  {
    src: "http://example.test/hero.jpg",
    displayedWidth: 640,
    displayedHeight: 400,
    naturalWidth: 1280,
    naturalHeight: 800,
    hasDimensions: true,
    transferBytes: 120_000,
    oversized: false,
  },
];

export function makeResult(overrides: Partial<AuditResult> = {}): AuditResult {
  const vitals = overrides.vitals ?? baseVitals;
  const summary = overrides.summary ?? baseSummary;
  const coverage = overrides.coverage ?? baseCoverage;
  const images = overrides.images ?? baseImages;
  const renderBlocking = overrides.renderBlocking ?? [
    { url: "http://example.test/app.css", kind: "stylesheet", transferBytes: 20_000, durationMs: 80, inlined: false },
  ];
  const budget = overrides.budget ?? evaluateBudget(
    { vitals, summary, renderBlockingCount: renderBlocking.length, coverage, images },
    DEFAULT_BUDGET,
  );
  const result: AuditResult = {
    toolVersion: "0.1.0",
    url: "http://example.test/",
    finalUrl: "http://example.test/",
    startedAt: "2026-12-15T00:00:00.000Z",
    durationMs: 1500,
    browserVersion: "HeadlessChrome/159.0.0.0",
    throttle: "none",
    cpuThrottle: 1,
    viewport: { width: 1280, height: 800 },
    vitals,
    summary,
    resources: [
      {
        url: "http://example.test/",
        resourceType: "document",
        status: 200,
        startMs: 0,
        endMs: 90,
        transferBytes: 8000,
        decodedBytes: 8000,
        mimeType: "text/html",
        cacheControl: null,
        initiator: "other",
        renderBlocking: false,
        failed: false,
      },
    ],
    renderBlocking,
    images,
    coverage,
    cdpMetrics: { JSHeapUsedSize: 4_000_000, Nodes: 120 },
    findings: overrides.findings ?? [
      {
        severity: "warn",
        category: "Resources",
        title: "JavaScript over budget",
        detail: "120 KiB against 100 KiB",
        evidence: "total_js_bytes",
      },
    ],
    budget,
    screenshotDataUri: null,
    budgetName: DEFAULT_BUDGET.name,
    markdown: "",
    ...overrides,
  };
  result.markdown = toMarkdown(result);
  return result;
}

export function failingCheck(): BudgetCheck {
  return {
    id: "lcp_ms",
    label: "LCP",
    category: "metric",
    actual: 5000,
    limit: 2500,
    unit: "ms",
    comparison: "max",
    passed: false,
  };
}
