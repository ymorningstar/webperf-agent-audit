import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "../src/audit.js";
import { DEFAULT_BUDGET } from "../src/budget.js";
import { startStaticServer, type RunningServer } from "../src/server.js";

let server: RunningServer;

beforeAll(async () => {
  server = await startStaticServer({ root: "examples/atlas-travel", delayMs: 40 });
});

afterAll(async () => {
  await server.close();
});

describe("real browser audit", () => {
  it(
    "measures the demo page and fails its intentionally bad budget",
    async (context) => {
      let result;
      try {
        result = await audit({
          url: `http://127.0.0.1:${server.port}/`,
          budget: DEFAULT_BUDGET,
          throttle: "fast3g",
          cpuThrottle: 2,
          captureScreenshot: false,
          timeoutMs: 45_000,
        });
      } catch (error) {
        if ((error as Error).message.includes("no Chromium-family browser")) {
          context.skip();
          return;
        }
        throw error;
      }

      expect(result.summary.requests).toBeGreaterThanOrEqual(5);
      expect(result.vitals.lcpMs).not.toBeNull();
      expect(result.vitals.lcpMs!).toBeGreaterThan(0);
      expect(result.vitals.inpMs).not.toBeNull();
      expect(result.vitals.inpMs!).toBeGreaterThan(150);
      expect(result.coverage.totalBytes).toBeGreaterThan(100_000);
      expect(result.coverage.unusedBytes).toBeGreaterThan(100_000);
      expect(result.renderBlocking.length).toBeGreaterThanOrEqual(3);
      expect(result.summary.cacheMissingCount).toBeGreaterThan(0);
      expect(result.budget.checks.length).toBeGreaterThanOrEqual(10);
      expect(result.budget.passed).toBe(false);
      expect(result.findings.some((finding) => finding.category === "Render path")).toBe(true);
      expect(result.markdown).toContain("Web performance budget");
      expect(result.browserVersion.length).toBeGreaterThan(0);
    },
    90_000,
  );
});
