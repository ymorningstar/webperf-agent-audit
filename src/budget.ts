import { readFile } from "node:fs/promises";
import type {
  AuditResult,
  Budget,
  BudgetCheck,
  BudgetEvaluation,
  CoverageSummary,
  ImageInfo,
  ResourceSummary,
  Vitals,
} from "./types.js";

export const DEFAULT_BUDGET: Budget = {
  name: "default web budget",
  metrics: {
    lcp_ms: 2500,
    cls: 0.1,
    inp_ms: 200,
    tbt_ms: 300,
  },
  resources: {
    total_js_bytes: 350_000,
    total_css_bytes: 100_000,
    total_transfer_bytes: 1_200_000,
    requests: 45,
    render_blocking_requests: 2,
    unused_js_bytes: 180_000,
  },
  rules: {
    require_cache_headers: true,
    max_image_bytes: 200_000,
  },
};

export class BudgetError extends Error {}

export async function loadBudget(path: string): Promise<Budget> {
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (error) {
    throw new BudgetError(`cannot read budget ${path}: ${(error as Error).message}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new BudgetError(`budget is not valid JSON: ${(error as Error).message}`);
  }
  return validateBudget(parsed);
}

export function validateBudget(value: unknown): Budget {
  if (!value || typeof value !== "object") {
    throw new BudgetError("budget must be a JSON object");
  }
  const input = value as Record<string, unknown>;
  const metrics = (input.metrics ?? {}) as Record<string, unknown>;
  const resources = (input.resources ?? {}) as Record<string, unknown>;
  const rules = (input.rules ?? {}) as Record<string, unknown>;
  const number = (source: Record<string, unknown>, key: string, fallback: number): number => {
    const raw = source[key];
    if (raw === undefined) return fallback;
    if (typeof raw !== "number" || Number.isNaN(raw) || raw < 0) {
      throw new BudgetError(`budget field ${key} must be a non-negative number`);
    }
    return raw;
  };
  const bool = (source: Record<string, unknown>, key: string, fallback: boolean): boolean => {
    const raw = source[key];
    if (raw === undefined) return fallback;
    if (typeof raw !== "boolean") throw new BudgetError(`budget field ${key} must be boolean`);
    return raw;
  };
  return {
    name: typeof input.name === "string" && input.name ? input.name : "unnamed budget",
    metrics: {
      lcp_ms: number(metrics, "lcp_ms", DEFAULT_BUDGET.metrics.lcp_ms),
      cls: number(metrics, "cls", DEFAULT_BUDGET.metrics.cls),
      inp_ms: number(metrics, "inp_ms", DEFAULT_BUDGET.metrics.inp_ms),
      tbt_ms: number(metrics, "tbt_ms", DEFAULT_BUDGET.metrics.tbt_ms),
    },
    resources: {
      total_js_bytes: number(resources, "total_js_bytes", DEFAULT_BUDGET.resources.total_js_bytes),
      total_css_bytes: number(resources, "total_css_bytes", DEFAULT_BUDGET.resources.total_css_bytes),
      total_transfer_bytes: number(
        resources,
        "total_transfer_bytes",
        DEFAULT_BUDGET.resources.total_transfer_bytes,
      ),
      requests: number(resources, "requests", DEFAULT_BUDGET.resources.requests),
      render_blocking_requests: number(
        resources,
        "render_blocking_requests",
        DEFAULT_BUDGET.resources.render_blocking_requests,
      ),
      unused_js_bytes: number(resources, "unused_js_bytes", DEFAULT_BUDGET.resources.unused_js_bytes),
    },
    rules: {
      require_cache_headers: bool(
        rules,
        "require_cache_headers",
        DEFAULT_BUDGET.rules.require_cache_headers,
      ),
      max_image_bytes: number(rules, "max_image_bytes", DEFAULT_BUDGET.rules.max_image_bytes),
    },
  };
}

export function evaluateBudget(
  input: {
    vitals: Vitals;
    summary: ResourceSummary;
    renderBlockingCount: number;
    coverage: CoverageSummary;
    images: ImageInfo[];
  },
  budget: Budget,
): BudgetEvaluation {
  const checks: BudgetCheck[] = [];
  const add = (
    id: string,
    label: string,
    category: BudgetCheck["category"],
    actual: number,
    limit: number,
    unit: BudgetCheck["unit"],
    comparison: BudgetCheck["comparison"] = "max",
  ): void => {
    const passed = comparison === "max" ? actual <= limit : actual >= limit;
    checks.push({ id, label, category, actual, limit, unit, comparison, passed });
  };

  add("lcp_ms", "LCP", "metric", input.vitals.lcpMs ?? 0, budget.metrics.lcp_ms, "ms");
  add("cls", "CLS", "metric", input.vitals.cls, budget.metrics.cls, "score");
  add("inp_ms", "INP (lab interaction)", "metric", input.vitals.inpMs ?? 0, budget.metrics.inp_ms, "ms");
  add("tbt_ms", "Total blocking time", "metric", input.vitals.tbtMs, budget.metrics.tbt_ms, "ms");
  add(
    "total_js_bytes",
    "JavaScript transfer",
    "resource",
    input.summary.jsBytes,
    budget.resources.total_js_bytes,
    "bytes",
  );
  add(
    "total_css_bytes",
    "CSS transfer",
    "resource",
    input.summary.cssBytes,
    budget.resources.total_css_bytes,
    "bytes",
  );
  add(
    "total_transfer_bytes",
    "All transfer",
    "resource",
    input.summary.totalTransferBytes,
    budget.resources.total_transfer_bytes,
    "bytes",
  );
  add("requests", "Requests", "resource", input.summary.requests, budget.resources.requests, "count");
  add(
    "render_blocking_requests",
    "Render-blocking requests",
    "resource",
    input.renderBlockingCount,
    budget.resources.render_blocking_requests,
    "count",
  );
  add(
    "unused_js_bytes",
    "Unused JavaScript",
    "resource",
    input.coverage.unusedBytes,
    budget.resources.unused_js_bytes,
    "bytes",
  );

  if (budget.rules.require_cache_headers) {
    add(
      "cache_missing_count",
      "Missing cache headers",
      "rule",
      input.summary.cacheMissingCount,
      0,
      "count",
    );
  }
  const oversized = input.images.filter((image) => image.transferBytes > budget.rules.max_image_bytes);
  add(
    "oversized_images",
    "Oversized images",
    "rule",
    oversized.length,
    0,
    "count",
  );

  const passedCount = checks.filter((check) => check.passed).length;
  return {
    passed: passedCount === checks.length,
    checks,
    passedCount,
    totalCount: checks.length,
    score: checks.length ? Math.round((passedCount / checks.length) * 100) : 100,
  };
}

function formatValue(value: number, unit: BudgetCheck["unit"]): string {
  if (unit === "bytes") return `${(value / 1024).toFixed(1)} KiB`;
  if (unit === "ms") return `${value.toFixed(0)} ms`;
  if (unit === "score") return value.toFixed(3);
  return value.toFixed(0);
}

export function toMarkdown(result: AuditResult): string {
  const rows = result.budget.checks
    .map(
      (check) =>
        `| ${check.label} | ${formatValue(check.limit, check.unit)} | ${formatValue(check.actual, check.unit)} | ${check.passed ? "✅ pass" : "❌ fail"} |`,
    )
    .join("\n");
  const failed = result.budget.totalCount - result.budget.passedCount;
  const verdict = result.budget.passed
    ? `✅ **${result.budgetName}** passed all ${result.budget.totalCount} checks.`
    : `❌ **${result.budgetName}** failed ${failed} of ${result.budget.totalCount} checks (score ${result.budget.score}/100).`;
  const blocking = result.renderBlocking
    .slice(0, 6)
    .map((item) => `- \`${item.kind}\` ${item.url} — ${(item.transferBytes / 1024).toFixed(1)} KiB`)
    .join("\n");
  return `## Web performance budget — ${result.finalUrl}

${verdict}

| Check | Budget | Measured | Result |
|---|---:|---:|---|
${rows}

### Render-blocking chain

${blocking || "- none detected"}

### Lab vitals

| Metric | Value |
|---|---:|
| LCP | ${result.vitals.lcpMs === null ? "n/a" : `${result.vitals.lcpMs.toFixed(0)} ms`} |
| CLS | ${result.vitals.cls.toFixed(3)} |
| INP (synthetic click) | ${result.vitals.inpMs === null ? "n/a" : `${result.vitals.inpMs.toFixed(0)} ms`} |
| TBT | ${result.vitals.tbtMs.toFixed(0)} ms |

<sub>Measured with CDP + PerformanceObserver under ${result.throttle} network and ${result.cpuThrottle}× CPU throttling. INP is a lab interaction, not field data.</sub>`;
}
