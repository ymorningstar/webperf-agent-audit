export type Severity = "error" | "warn" | "info";
export type ThrottleProfile = "none" | "fast3g" | "slow4g";
export interface Vitals {
    lcpMs: number | null;
    lcpElement: string | null;
    cls: number;
    inpMs: number | null;
    tbtMs: number;
    fcpMs: number | null;
    domContentLoadedMs: number;
    loadMs: number;
}
export interface NetworkResource {
    url: string;
    resourceType: string;
    status: number;
    startMs: number;
    endMs: number;
    transferBytes: number;
    decodedBytes: number;
    mimeType: string;
    cacheControl: string | null;
    initiator: string;
    renderBlocking: boolean;
    failed: boolean;
}
export interface ResourceSummary {
    requests: number;
    failedRequests: number;
    totalTransferBytes: number;
    jsBytes: number;
    cssBytes: number;
    imageBytes: number;
    fontBytes: number;
    htmlBytes: number;
    thirdPartyRequests: number;
    thirdPartyBytes: number;
    cacheMissingCount: number;
}
export interface RenderBlockingResource {
    url: string;
    kind: "stylesheet" | "script" | "css-import";
    transferBytes: number;
    durationMs: number;
    inlined: boolean;
}
export interface ImageInfo {
    src: string;
    displayedWidth: number;
    displayedHeight: number;
    naturalWidth: number;
    naturalHeight: number;
    hasDimensions: boolean;
    transferBytes: number;
    oversized: boolean;
}
export interface CoverageEntry {
    url: string;
    totalBytes: number;
    unusedBytes: number;
    unusedPercent: number;
}
export interface CoverageSummary {
    totalBytes: number;
    unusedBytes: number;
    entries: CoverageEntry[];
}
export interface Finding {
    severity: Severity;
    category: string;
    title: string;
    detail: string;
    evidence?: string;
}
export interface BudgetCheck {
    id: string;
    label: string;
    category: "metric" | "resource" | "rule";
    actual: number;
    limit: number;
    unit: "ms" | "score" | "bytes" | "count";
    comparison: "max" | "min";
    passed: boolean;
}
export interface BudgetEvaluation {
    passed: boolean;
    checks: BudgetCheck[];
    passedCount: number;
    totalCount: number;
    score: number;
}
export interface MetricBudget {
    lcp_ms: number;
    cls: number;
    inp_ms: number;
    tbt_ms: number;
}
export interface ResourceBudget {
    total_js_bytes: number;
    total_css_bytes: number;
    total_transfer_bytes: number;
    requests: number;
    render_blocking_requests: number;
    unused_js_bytes: number;
}
export interface BudgetRules {
    require_cache_headers: boolean;
    max_image_bytes: number;
}
export interface Budget {
    name: string;
    metrics: MetricBudget;
    resources: ResourceBudget;
    rules: BudgetRules;
}
export interface AuditResult {
    toolVersion: string;
    url: string;
    finalUrl: string;
    startedAt: string;
    durationMs: number;
    browserVersion: string;
    throttle: ThrottleProfile;
    cpuThrottle: number;
    viewport: {
        width: number;
        height: number;
    };
    vitals: Vitals;
    summary: ResourceSummary;
    resources: NetworkResource[];
    renderBlocking: RenderBlockingResource[];
    images: ImageInfo[];
    coverage: CoverageSummary;
    cdpMetrics: Record<string, number>;
    findings: Finding[];
    budget: BudgetEvaluation;
    screenshotDataUri: string | null;
    budgetName: string;
    markdown: string;
}
