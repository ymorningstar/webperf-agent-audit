import { describe, expect, it } from "vitest";
import { renderReport } from "../src/report.js";
import { makeResult } from "./fixtures.js";

describe("HTML report", () => {
  it("renders a self-contained report with filters and diagnostics", () => {
    const result = makeResult();
    const html = renderReport(result);
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Budget gate");
    expect(html).toContain("Network waterfall");
    expect(html).toContain("data-filter=\"all\"");
    expect(html).toContain("data-filter=\"error\"");
    expect(html).toContain("CDP");
    expect(html).toContain("Render-blocking chain");
    expect(html).toContain("Unused JavaScript");
    expect(html).not.toContain("<script src=");
  });

  it("escapes untrusted URLs and finding text", () => {
    const result = makeResult({
      finalUrl: "http://example.test/<script>alert(1)</script>",
      findings: [
        {
          severity: "error",
          category: "Security",
          title: "<img src=x onerror=alert(1)>",
          detail: "detail with <script>",
          evidence: "ev",
        },
      ],
    });
    const html = renderReport(result);
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("embeds a screenshot when one is provided", () => {
    const result = makeResult({ screenshotDataUri: "data:image/jpeg;base64,AAAA" });
    const html = renderReport(result);
    expect(html).toContain('class="page-shot" src="data:image/jpeg;base64,AAAA"');
  });
});
