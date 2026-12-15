import { chromium, type Browser, type CDPSession, type Page } from "playwright-core";
import { evaluateBudget, toMarkdown } from "./budget.js";
import { VERSION } from "./version.js";
import type {
  AuditResult,
  Budget,
  CoverageSummary,
  Finding,
  ImageInfo,
  NetworkResource,
  RenderBlockingResource,
  ResourceSummary,
  Severity,
  ThrottleProfile,
  Vitals,
} from "./types.js";

export const TOOL_VERSION = VERSION;

export interface AuditOptions {
  url: string;
  budget: Budget;
  throttle?: ThrottleProfile;
  cpuThrottle?: number;
  timeoutMs?: number;
  viewport?: { width: number; height: number };
  captureScreenshot?: boolean;
  browserChannel?: string;
}

interface RawVitals {
  lcpMs: number | null;
  lcpElement: string | null;
  cls: number;
  inpMs: number | null;
  tbtMs: number;
  fcpMs: number | null;
  domContentLoadedMs: number;
  loadMs: number;
}

interface DomFacts {
  renderBlocking: Array<{ url: string; kind: "stylesheet" | "script" }>;
  images: Array<{
    src: string;
    displayedWidth: number;
    displayedHeight: number;
    naturalWidth: number;
    naturalHeight: number;
    hasDimensions: boolean;
  }>;
  stylesheetCount: number;
  inlineStyleBytes: number;
}

const VITALS_INIT = String.raw`
(() => {
  const state = {
    lcpMs: null, lcpElement: null, cls: 0, inpMs: null, tbtMs: 0,
    fcpMs: null, longTaskCount: 0, eventCount: 0
  };
  const describe = (el) => {
    if (!el) return null;
    let out = el.tagName ? el.tagName.toLowerCase() : "unknown";
    if (el.id) out += "#" + el.id;
    if (typeof el.className === "string" && el.className.trim()) {
      out += "." + el.className.trim().split(/\s+/).slice(0, 2).join(".");
    }
    return out;
  };
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (typeof entry.startTime === "number") {
          state.lcpMs = entry.startTime;
          state.lcpElement = describe(entry.element);
        }
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch (error) {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) state.cls += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  } catch (error) {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (["click", "pointerdown", "keydown"].includes(entry.name)) {
          state.eventCount += 1;
          state.inpMs = Math.max(state.inpMs || 0, entry.duration);
        }
      }
    }).observe({ type: "event", buffered: true, durationThreshold: 16 });
  } catch (error) {}
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        state.longTaskCount += 1;
        state.tbtMs += Math.max(0, entry.duration - 50);
      }
    }).observe({ type: "longtask", buffered: true });
  } catch (error) {}
  try {
    new PerformanceObserver((list) => {
      const paint = list.getEntries().find((entry) => entry.name === "first-contentful-paint");
      if (paint) state.fcpMs = paint.startTime;
    }).observe({ type: "paint", buffered: true });
  } catch (error) {}
  window.__webperf = state;
  window.__webperfRead = () => {
    const nav = performance.getEntriesByType("navigation")[0];
    return Object.assign({}, state, {
      domContentLoadedMs: nav ? nav.domContentLoadedEventEnd : 0,
      loadMs: nav ? nav.loadEventEnd : 0
    });
  };
})();
`;

interface PendingRequest {
  url: string;
  resourceType: string;
  startTimestamp: number;
  startMs: number;
  status: number;
  mimeType: string;
  cacheControl: string | null;
  initiator: string;
  transferBytes: number;
  decodedBytes: number;
  endMs: number;
  failed: boolean;
}

export async function launchBrowser(channel?: string): Promise<Browser> {
  const candidates = channel
    ? [channel]
    : process.env.WEBPERF_BROWSER
      ? [process.env.WEBPERF_BROWSER]
      : ["msedge", "chrome"];
  const errors: string[] = [];
  for (const candidate of candidates) {
    try {
      return await chromium.launch({
        headless: true,
        channel: candidate,
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      });
    } catch (error) {
      errors.push(`${candidate}: ${(error as Error).message.split("\n")[0]}`);
    }
  }
  try {
    return await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  } catch (error) {
    errors.push(`bundled chromium: ${(error as Error).message.split("\n")[0]}`);
  }
  throw new Error(
    `no Chromium-family browser could be launched. Tried ${candidates.join(", ")}.\n` +
      `Install Edge/Chrome or run \`npx playwright install chromium\`.\n${errors.join("\n")}`,
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "";
  }
}

function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url;
  }
}

export async function audit(options: AuditOptions): Promise<AuditResult> {
  const startedAt = new Date();
  const started = performance.now();
  const throttle = options.throttle ?? "none";
  const cpuThrottle = options.cpuThrottle ?? 1;
  const timeoutMs = options.timeoutMs ?? 60_000;
  const viewport = options.viewport ?? { width: 1280, height: 800 };

  const browser = await launchBrowser(options.browserChannel);
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0 Safari/537.36 webperf-agent-audit/0.1",
  });
  const page = await context.newPage();
  const cdp: CDPSession = await context.newCDPSession(page);

  const pending = new Map<string, PendingRequest>();
  const completed: NetworkResource[] = [];
  let timeOrigin: number | null = null;

  await cdp.send("Network.enable");
  await cdp.send("Performance.enable");
  if (cpuThrottle > 1) {
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuThrottle });
  }
  if (throttle !== "none") {
    const profile =
      throttle === "slow4g"
        ? { latency: 150, download: (1.6 * 1024 * 1024) / 8, upload: (750 * 1024) / 8 }
        : { latency: 100, download: (3.0 * 1024 * 1024) / 8, upload: (1.5 * 1024 * 1024) / 8 };
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: profile.latency,
      downloadThroughput: profile.download,
      uploadThroughput: profile.upload,
      connectionType: throttle === "slow4g" ? "cellular4g" : "cellular3g",
    });
  }

  cdp.on("Network.requestWillBeSent", (event) => {
    if (timeOrigin === null) timeOrigin = event.timestamp;
    const url = event.request.url;
    if (url.startsWith("data:") || url.startsWith("blob:")) return;
    pending.set(event.requestId, {
      url,
      resourceType: (event.type || "Other").toLowerCase(),
      startTimestamp: event.timestamp,
      startMs: Math.max(0, (event.timestamp - (timeOrigin ?? event.timestamp)) * 1000),
      status: 0,
      mimeType: "",
      cacheControl: null,
      initiator: String(event.initiator?.type ?? "other"),
      transferBytes: 0,
      decodedBytes: 0,
      endMs: Math.max(0, (event.timestamp - (timeOrigin ?? event.timestamp)) * 1000),
      failed: false,
    });
  });

  cdp.on("Network.responseReceived", (event) => {
    const entry = pending.get(event.requestId);
    if (!entry) return;
    entry.status = event.response.status;
    entry.mimeType = event.response.mimeType;
    const headers = event.response.headers ?? {};
    const cacheHeader = Object.keys(headers).find((key) => key.toLowerCase() === "cache-control");
    entry.cacheControl = cacheHeader ? String(headers[cacheHeader]) : null;
    entry.transferBytes = Math.max(entry.transferBytes, event.response.encodedDataLength || 0);
  });

  cdp.on("Network.loadingFinished", (event) => {
    const entry = pending.get(event.requestId);
    if (!entry) return;
    entry.transferBytes = Math.max(entry.transferBytes, event.encodedDataLength || 0);
    entry.endMs = Math.max(0, (event.timestamp - (timeOrigin ?? event.timestamp)) * 1000);
    completed.push(toResource(entry));
    pending.delete(event.requestId);
  });

  cdp.on("Network.loadingFailed", (event) => {
    const entry = pending.get(event.requestId);
    if (!entry) return;
    entry.failed = true;
    entry.endMs = Math.max(0, (event.timestamp - (timeOrigin ?? event.timestamp)) * 1000);
    completed.push(toResource(entry));
    pending.delete(event.requestId);
  });

  await page.addInitScript({ content: VITALS_INIT });
  await page.coverage.startJSCoverage({ resetOnNavigation: false });

  let navigationError: string | null = null;
  try {
    await page.goto(options.url, { waitUntil: "load", timeout: timeoutMs });
  } catch (error) {
    navigationError = (error as Error).message.split("\n")[0] ?? "navigation failed";
    throw new Error(`audit navigation failed for ${options.url}: ${navigationError}`);
  }
  await page.waitForTimeout(1100);

  const readVitals = async (): Promise<RawVitals | null> =>
    page.evaluate(() => {
      const reader = (window as unknown as { __webperfRead?: () => RawVitals }).__webperfRead;
      return reader ? reader() : null;
    });
  const preInteractionVitals = await readVitals();

  // One synthetic interaction gives a lab INP candidate. It is not field INP.
  try {
    const button = page.locator("button:visible").first();
    if ((await button.count()) > 0) {
      await button.click({ timeout: 900 });
    } else {
      await page.mouse.click(24, 24);
    }
  } catch {
    // A page without a safe button still gets metrics; INP stays null.
  }
  await page.waitForTimeout(400);

  const postInteractionVitals = await readVitals();
  const rawVitals = mergeVitals(preInteractionVitals, postInteractionVitals);

  const domFacts = await page.evaluate((): DomFacts => {
    const absolute = (value: string): string => {
      try {
        return new URL(value, location.href).toString();
      } catch {
        return value;
      }
    };
    const blocking: Array<{ url: string; kind: "stylesheet" | "script" }> = [];
    for (const link of Array.from(document.querySelectorAll('link[rel~="stylesheet"]'))) {
      const media = link.getAttribute("media");
      const disabled = link.hasAttribute("disabled");
      if (disabled || (media && media !== "all")) continue;
      const href = link.getAttribute("href");
      if (href) blocking.push({ url: absolute(href), kind: "stylesheet" });
    }
    for (const script of Array.from(document.querySelectorAll("script[src]"))) {
      if (script.hasAttribute("async") || script.hasAttribute("defer")) continue;
      if (!script.closest("head")) continue;
      const src = script.getAttribute("src");
      if (src) blocking.push({ url: absolute(src), kind: "script" });
    }
    const images = Array.from(document.querySelectorAll("img")).map((image) => {
      const rect = image.getBoundingClientRect();
      return {
        src: absolute(image.currentSrc || image.src),
        displayedWidth: Math.round(rect.width),
        displayedHeight: Math.round(rect.height),
        naturalWidth: image.naturalWidth,
        naturalHeight: image.naturalHeight,
        hasDimensions: image.hasAttribute("width") || image.hasAttribute("height"),
      };
    });
    let inlineStyleBytes = 0;
    for (const style of Array.from(document.querySelectorAll("style"))) {
      inlineStyleBytes += (style.textContent ?? "").length;
    }
    return {
      renderBlocking: blocking,
      images,
      stylesheetCount: document.styleSheets.length,
      inlineStyleBytes,
    };
  });

  const cdpPerformance = await cdp.send("Performance.getMetrics");
  const cdpMetrics: Record<string, number> = {};
  for (const metric of cdpPerformance.metrics) {
    cdpMetrics[metric.name] = Math.round(metric.value * 1000) / 1000;
  }

  let screenshotDataUri: string | null = null;
  if (options.captureScreenshot !== false) {
    try {
      const buffer = await page.screenshot({ type: "jpeg", quality: 62, fullPage: false });
      screenshotDataUri = `data:image/jpeg;base64,${buffer.toString("base64")}`;
    } catch {
      screenshotDataUri = null;
    }
  }

  const coverageEntries = await page.coverage.stopJSCoverage();
  const coverage = summarizeCoverage(coverageEntries);
  const finalUrl = page.url();
  const browserVersion = browser.version();
  await context.close();
  await browser.close();

  const resources = completed.map((resource) => ({
    ...resource,
    renderBlocking: domFacts.renderBlocking.some(
      (blocking) => normalizeUrl(blocking.url) === normalizeUrl(resource.url),
    ),
  }));
  const renderBlocking = buildRenderBlocking(domFacts, resources);
  const images = buildImages(domFacts, resources);
  const summary = summarizeResources(resources, options.url);
  const vitals = normalizeVitals(rawVitals);
  const budget = evaluateBudget(
    { vitals, summary, renderBlockingCount: renderBlocking.length, coverage, images },
    options.budget,
  );
  const findings = buildFindings({ vitals, summary, renderBlocking, images, coverage, budget });
  const durationMs = Math.round(performance.now() - started);

  const result: AuditResult = {
    toolVersion: TOOL_VERSION,
    url: options.url,
    finalUrl,
    startedAt: startedAt.toISOString(),
    durationMs,
    browserVersion,
    throttle,
    cpuThrottle,
    viewport,
    vitals,
    summary,
    resources: resources.sort((a, b) => a.startMs - b.startMs),
    renderBlocking,
    images,
    coverage,
    cdpMetrics,
    findings,
    budget,
    screenshotDataUri,
    budgetName: options.budget.name,
    markdown: "",
  };
  result.markdown = toMarkdown(result);
  return result;
}

function toResource(entry: PendingRequest): NetworkResource {
  return {
    url: entry.url,
    resourceType: entry.resourceType,
    status: entry.status,
    startMs: Math.round(entry.startMs * 10) / 10,
    endMs: Math.round(entry.endMs * 10) / 10,
    transferBytes: entry.transferBytes,
    decodedBytes: entry.decodedBytes,
    mimeType: entry.mimeType,
    cacheControl: entry.cacheControl,
    initiator: entry.initiator,
    renderBlocking: false,
    failed: entry.failed,
  };
}

function summarizeCoverage(
  entries: Array<{
    url: string;
    source?: string;
    functions: Array<{ ranges: Array<{ count: number; startOffset: number; endOffset: number }> }>;
  }>,
): CoverageSummary {
  const rows = [];
  let totalBytes = 0;
  let unusedBytes = 0;
  for (const entry of entries) {
    if (!entry.source) continue;
    const length = entry.source.length;
    if (length === 0) continue;
    // V8 reports an executed outer wrapper spanning the whole file, so marking
    // positive ranges would call every unreachable helper "used". The union of
    // zero-count ranges is the reliable dead-code signal.
    const dead = new Uint8Array(length);
    for (const fn of entry.functions) {
      for (const range of fn.ranges) {
        if (range.count === 0) {
          dead.fill(1, Math.max(0, range.startOffset), Math.min(length, range.endOffset));
        }
      }
    }
    let unused = 0;
    for (let index = 0; index < dead.length; index += 1) unused += dead[index] ?? 0;
    totalBytes += length;
    unusedBytes += unused;
    rows.push({
      url: entry.url,
      totalBytes: length,
      unusedBytes: unused,
      unusedPercent: length ? Math.round((unused / length) * 1000) / 10 : 0,
    });
  }
  rows.sort((a, b) => b.unusedBytes - a.unusedBytes);
  return { totalBytes, unusedBytes, entries: rows };
}

function buildRenderBlocking(
  dom: DomFacts,
  resources: NetworkResource[],
): RenderBlockingResource[] {
  const byUrl = new Map(resources.map((resource) => [normalizeUrl(resource.url), resource]));
  return dom.renderBlocking.map((blocking) => {
    const match = byUrl.get(normalizeUrl(blocking.url));
    return {
      url: blocking.url,
      kind: blocking.kind,
      transferBytes: match?.transferBytes ?? 0,
      durationMs: match ? Math.round((match.endMs - match.startMs) * 10) / 10 : 0,
      inlined: false,
    };
  });
}

function buildImages(dom: DomFacts, resources: NetworkResource[]): ImageInfo[] {
  const byUrl = new Map(resources.map((resource) => [normalizeUrl(resource.url), resource]));
  return dom.images.map((image) => {
    const transferBytes = byUrl.get(normalizeUrl(image.src))?.transferBytes ?? 0;
    return {
      ...image,
      transferBytes,
      oversized: transferBytes > 200_000,
    };
  });
}

function summarizeResources(resources: NetworkResource[], pageUrl: string): ResourceSummary {
  const pageHost = hostOf(pageUrl);
  const summary: ResourceSummary = {
    requests: resources.length,
    failedRequests: 0,
    totalTransferBytes: 0,
    jsBytes: 0,
    cssBytes: 0,
    imageBytes: 0,
    fontBytes: 0,
    htmlBytes: 0,
    thirdPartyRequests: 0,
    thirdPartyBytes: 0,
    cacheMissingCount: 0,
  };
  for (const resource of resources) {
    const bytes = resource.transferBytes;
    summary.totalTransferBytes += bytes;
    if (resource.failed) summary.failedRequests += 1;
    const type = resource.resourceType;
    const mime = resource.mimeType.toLowerCase();
    if (type === "script" || mime.includes("javascript")) summary.jsBytes += bytes;
    else if (type === "stylesheet" || mime.includes("text/css")) summary.cssBytes += bytes;
    else if (type === "image" || mime.startsWith("image/")) summary.imageBytes += bytes;
    else if (type === "font" || mime.includes("font")) summary.fontBytes += bytes;
    else if (type === "document" || mime.includes("text/html")) summary.htmlBytes += bytes;
    if (hostOf(resource.url) !== pageHost) {
      summary.thirdPartyRequests += 1;
      summary.thirdPartyBytes += bytes;
    }
    const isStatic = ["script", "stylesheet", "image", "font"].includes(type);
    if (isStatic && !resource.failed && !hasCacheHeader(resource.cacheControl)) {
      summary.cacheMissingCount += 1;
    }
  }
  return summary;
}

function hasCacheHeader(cacheControl: string | null): boolean {
  if (!cacheControl) return false;
  const lower = cacheControl.toLowerCase();
  if (lower.includes("no-store") || lower.includes("no-cache")) return false;
  const match = /max-age=(\d+)/.exec(lower);
  return match ? Number(match[1]) >= 300 : lower.includes("immutable");
}

function mergeVitals(before: RawVitals | null, after: RawVitals | null): RawVitals | null {
  if (!before) return after;
  if (!after) return before;
  const lcpMs = Math.max(before.lcpMs ?? 0, after.lcpMs ?? 0) || null;
  return {
    lcpMs,
    lcpElement: (after.lcpMs ?? 0) >= (before.lcpMs ?? 0) ? after.lcpElement : before.lcpElement,
    cls: Math.max(before.cls, after.cls),
    inpMs: after.inpMs ?? before.inpMs,
    tbtMs: Math.max(before.tbtMs, after.tbtMs),
    fcpMs: before.fcpMs ?? after.fcpMs,
    domContentLoadedMs: Math.max(before.domContentLoadedMs, after.domContentLoadedMs),
    loadMs: Math.max(before.loadMs, after.loadMs),
  };
}

function normalizeVitals(raw: RawVitals | null): Vitals {
  if (!raw) {
    return {
      lcpMs: null,
      lcpElement: null,
      cls: 0,
      inpMs: null,
      tbtMs: 0,
      fcpMs: null,
      domContentLoadedMs: 0,
      loadMs: 0,
    };
  }
  const round = (value: number | null, digits = 0): number | null =>
    value === null || Number.isNaN(value) ? null : Math.round(value * 10 ** digits) / 10 ** digits;
  return {
    lcpMs: round(raw.lcpMs),
    lcpElement: raw.lcpElement,
    cls: round(raw.cls, 4) ?? 0,
    inpMs: round(raw.inpMs),
    tbtMs: round(raw.tbtMs) ?? 0,
    fcpMs: round(raw.fcpMs),
    domContentLoadedMs: round(raw.domContentLoadedMs) ?? 0,
    loadMs: round(raw.loadMs) ?? 0,
  };
}

function buildFindings(input: {
  vitals: Vitals;
  summary: ResourceSummary;
  renderBlocking: RenderBlockingResource[];
  images: ImageInfo[];
  coverage: CoverageSummary;
  budget: AuditResult["budget"];
}): Finding[] {
  const findings: Finding[] = [];
  const failed = input.budget.checks.filter((check) => !check.passed);
  const severityFor = (id: string): Severity => {
    if (["lcp_ms", "cls", "inp_ms"].includes(id)) return "error";
    if (["tbt_ms", "render_blocking_requests", "total_js_bytes"].includes(id)) return "warn";
    return "warn";
  };
  for (const check of failed) {
    findings.push({
      severity: severityFor(check.id),
      category: check.category === "metric" ? "Core Web Vitals" : check.category === "rule" ? "Rules" : "Resources",
      title: `${check.label} over budget`,
      detail: `${check.label} is ${format(check.actual, check.unit)} against a limit of ${format(check.limit, check.unit)}.`,
      evidence: check.id,
    });
  }
  if (input.renderBlocking.length > 0) {
    const bytes = input.renderBlocking.reduce((sum, item) => sum + item.transferBytes, 0);
    findings.push({
      severity: "info",
      category: "Render path",
      title: `${input.renderBlocking.length} render-blocking resource${input.renderBlocking.length === 1 ? "" : "s"}`,
      detail: `Head CSS/scripts block first paint and carry ${(bytes / 1024).toFixed(1)} KiB. Inline critical CSS or defer non-critical scripts.`,
      evidence: input.renderBlocking.map((item) => item.url).slice(0, 4).join(", "),
    });
  }
  if (input.summary.cacheMissingCount > 0) {
    findings.push({
      severity: "info",
      category: "Caching",
      title: `${input.summary.cacheMissingCount} static assets lack a reusable cache header`,
      detail: "Set a long max-age or immutable Cache-Control on fingerprinted JS, CSS, images, and fonts.",
    });
  }
  const unsized = input.images.filter((image) => !image.hasDimensions);
  if (unsized.length > 0) {
    findings.push({
      severity: "info",
      category: "Images",
      title: `${unsized.length} image${unsized.length === 1 ? "" : "s"} without width/height`,
      detail: "Unsized images can shift layout after load and inflate CLS. Add intrinsic dimensions or aspect-ratio.",
      evidence: unsized.map((image) => image.src).slice(0, 3).join(", "),
    });
  }
  const topUnused = input.coverage.entries[0];
  if (topUnused && topUnused.unusedPercent > 40) {
    findings.push({
      severity: "info",
      category: "JavaScript",
      title: `${topUnused.unusedPercent.toFixed(0)}% of ${shortUrl(topUnused.url)} never ran`,
      detail: `${(topUnused.unusedBytes / 1024).toFixed(1)} KiB of ${(topUnused.totalBytes / 1024).toFixed(1)} KiB was unused during the audit.`,
      evidence: topUnused.url,
    });
  }
  if (input.summary.thirdPartyRequests > 0) {
    findings.push({
      severity: "info",
      category: "Third parties",
      title: `${input.summary.thirdPartyRequests} third-party request${input.summary.thirdPartyRequests === 1 ? "" : "s"}`,
      detail: `${(input.summary.thirdPartyBytes / 1024).toFixed(1)} KiB transferred to other origins; each adds DNS/TLS and availability risk.`,
    });
  }
  if (findings.length === 0) {
    findings.push({
      severity: "info",
      category: "Budget",
      title: "All measured budgets pass",
      detail: "No budget violations or diagnostics were recorded for this run.",
    });
  }
  return findings;
}

function format(value: number, unit: AuditResult["budget"]["checks"][number]["unit"]): string {
  if (unit === "bytes") return `${(value / 1024).toFixed(1)} KiB`;
  if (unit === "ms") return `${value.toFixed(0)} ms`;
  if (unit === "score") return value.toFixed(3);
  return value.toFixed(0);
}

function shortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const file = parsed.pathname.split("/").pop() ?? parsed.pathname;
    return file || parsed.host;
  } catch {
    return url;
  }
}
