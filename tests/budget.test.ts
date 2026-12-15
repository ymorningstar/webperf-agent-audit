import { describe, expect, it } from "vitest";
import { BudgetError, evaluateBudget, toMarkdown, validateBudget } from "../src/budget.js";
import { baseCoverage, baseImages, baseSummary, baseVitals, makeResult } from "./fixtures.js";

const budget = validateBudget({
  name: "test budget",
  metrics: { lcp_ms: 2500, cls: 0.1, inp_ms: 200, tbt_ms: 300 },
  resources: { total_js_bytes: 200_000, requests: 20 },
  rules: { require_cache_headers: true, max_image_bytes: 200_000 },
});

describe("budget validation", () => {
  it("fills defaults and accepts partial budgets", () => {
    expect(budget.name).toBe("test budget");
    expect(budget.metrics.lcp_ms).toBe(2500);
    expect(budget.resources.total_css_bytes).toBeGreaterThan(0);
    expect(budget.rules.require_cache_headers).toBe(true);
  });

  it("rejects negative and non-numeric limits", () => {
    expect(() => validateBudget({ metrics: { lcp_ms: -1 } })).toThrow(BudgetError);
    expect(() => validateBudget({ metrics: { lcp_ms: "fast" } })).toThrow(BudgetError);
    expect(() => validateBudget(null)).toThrow(BudgetError);
  });
});

describe("budget evaluation", () => {
  it("passes a clean run", () => {
    const evaluation = evaluateBudget(
      {
        vitals: baseVitals,
        summary: baseSummary,
        renderBlockingCount: 1,
        coverage: baseCoverage,
        images: baseImages,
      },
      budget,
    );
    expect(evaluation.passed).toBe(true);
    expect(evaluation.score).toBe(100);
    expect(evaluation.checks.every((check) => check.passed)).toBe(true);
  });

  it("fails slow LCP, missing cache headers, and oversized images", () => {
    const evaluation = evaluateBudget(
      {
        vitals: { ...baseVitals, lcpMs: 5000 },
        summary: { ...baseSummary, cacheMissingCount: 3 },
        renderBlockingCount: 1,
        coverage: baseCoverage,
        images: [{ ...baseImages[0]!, transferBytes: 300_000 }],
      },
      budget,
    );
    expect(evaluation.passed).toBe(false);
    expect(evaluation.checks.find((check) => check.id === "lcp_ms")?.passed).toBe(false);
    expect(evaluation.checks.find((check) => check.id === "cache_missing_count")?.passed).toBe(false);
    expect(evaluation.checks.find((check) => check.id === "oversized_images")?.passed).toBe(false);
    expect(evaluation.score).toBeLessThan(100);
  });

  it("does not add a cache rule when the budget disables it", () => {
    const evaluation = evaluateBudget(
      {
        vitals: baseVitals,
        summary: { ...baseSummary, cacheMissingCount: 10 },
        renderBlockingCount: 0,
        coverage: baseCoverage,
        images: baseImages,
      },
      { ...budget, rules: { ...budget.rules, require_cache_headers: false } },
    );
    expect(evaluation.checks.some((check) => check.id === "cache_missing_count")).toBe(false);
  });
});

describe("markdown export", () => {
  it("renders a PR table with pass and fail rows", () => {
    const result = makeResult();
    expect(result.markdown).toContain("## Web performance budget");
    expect(result.markdown).toContain("| Check | Budget | Measured | Result |");
    expect(result.markdown).toContain("LCP");
    expect(result.markdown).toContain("Render-blocking");
  });
});
