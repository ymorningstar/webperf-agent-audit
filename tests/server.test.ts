import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startStaticServer, type RunningServer } from "../src/server.js";

let running: RunningServer | null = null;

afterEach(async () => {
  if (running) await running.close();
  running = null;
});

describe("static demo server", () => {
  it("serves the demo page without cache headers", async () => {
    running = await startStaticServer({ root: "examples/atlas-travel" });
    const response = await fetch(`http://127.0.0.1:${running.port}/`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toBeNull();
    const body = await response.text();
    expect(body).toContain("Atlas &amp; Sand");
    expect(body).toContain("styles.css");
  });

  it("serves CSS and JS with the correct MIME type", async () => {
    running = await startStaticServer({ root: "examples/atlas-travel" });
    const css = await fetch(`http://127.0.0.1:${running.port}/styles.css`);
    expect(css.status).toBe(200);
    expect(css.headers.get("content-type")).toContain("text/css");
    const js = await fetch(`http://127.0.0.1:${running.port}/app.js`);
    expect(js.headers.get("content-type")).toContain("javascript");
  });

  it("returns 404 for missing assets and blocks traversal", async () => {
    running = await startStaticServer({ root: "examples/atlas-travel" });
    expect((await fetch(`http://127.0.0.1:${running.port}/nope.png`)).status).toBe(404);
    const traversal = await fetch(`http://127.0.0.1:${running.port}/..%2f..%2fpackage.json`);
    expect([403, 404]).toContain(traversal.status);
  });

  it("can serve an arbitrary temporary root and honour file content", async () => {
    const dir = await mkdtemp(join(tmpdir(), "webperf-server-"));
    await writeFile(join(dir, "index.html"), "<!doctype html><title>probe</title><p>hello</p>", "utf8");
    running = await startStaticServer({ root: dir, delayMs: 1 });
    const response = await fetch(`http://127.0.0.1:${running.port}/`);
    expect(await response.text()).toContain("probe");
  });
});
