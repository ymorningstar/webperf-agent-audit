import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { createMcpServer } from "../src/mcp.js";
import { makeResult } from "./fixtures.js";

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) throw new Error("timed out waiting for MCP output");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe("MCP stdio server", () => {
  it("handshakes, lists tools, and executes audit_webperf", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: string[] = [];
    output.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split("\n")) {
        if (line.trim()) lines.push(line.trim());
      }
    });
    let calls = 0;
    createMcpServer({
      input,
      output,
      auditRunner: async ({ url }) => {
        calls += 1;
        return makeResult({ finalUrl: url, url });
      },
    });

    input.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test" } },
      })}\n`,
    );
    input.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);
    input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })}\n`);
    input.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "audit_webperf", arguments: { url: "http://example.test/", throttle: "fast3g", cpu: 2 } },
      })}\n`,
    );
    await waitFor(() => lines.length >= 3);

    const replies = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    const init = replies.find((reply) => reply.id === 1) as { result: Record<string, unknown> };
    expect(init.result.protocolVersion).toBe("2024-11-05");
    expect((init.result.serverInfo as Record<string, unknown>).name).toBe("webperf-agent-audit");
    expect((init.result.capabilities as { tools: unknown }).tools).toBeTruthy();

    const tools = replies.find((reply) => reply.id === 2) as {
      result: { tools: Array<{ name: string; inputSchema: { required: string[] } }> };
    };
    expect(tools.result.tools.map((tool) => tool.name)).toEqual([
      "audit_webperf",
      "get_webperf_budget",
    ]);
    expect(tools.result.tools[0]!.inputSchema.required).toContain("url");

    const call = replies.find((reply) => reply.id === 3) as {
      result: { content: Array<{ type: string; text: string }>; structuredContent: Record<string, unknown>; isError: boolean };
    };
    expect(call.result.isError).toBe(false);
    expect(call.result.content[0]!.type).toBe("text");
    expect(call.result.content[0]!.text).toContain("Web performance budget");
    expect((call.result.structuredContent as { url: string }).url).toBe("http://example.test/");
    expect(calls).toBe(1);
    expect(lines.every((line) => line.startsWith("{"))).toBe(true);
  });

  it("returns a tool error for an invalid URL and an unknown tool", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: string[] = [];
    output.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split("\n")) if (line.trim()) lines.push(line.trim());
    });
    createMcpServer({
      input,
      output,
      auditRunner: async () => {
        throw new Error("should not run");
      },
    });
    input.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "audit_webperf", arguments: { url: "not-a-url" } },
      })}\n`,
    );
    input.write(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "nope", arguments: {} },
      })}\n`,
    );
    await waitFor(() => lines.length >= 2);
    const replies = lines.map((line) => JSON.parse(line) as { id: number; result: { isError: boolean } });
    expect(replies[0]!.result.isError).toBe(true);
    expect(replies[1]!.result.isError).toBe(true);
  });

  it("emits a JSON-RPC parse error without crashing", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const lines: string[] = [];
    output.on("data", (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split("\n")) if (line.trim()) lines.push(line.trim());
    });
    createMcpServer({ input, output, auditRunner: async () => makeResult() });
    input.write("{not json}\n");
    await waitFor(() => lines.length >= 1);
    const reply = JSON.parse(lines[0]!) as { id: null; error: { code: number } };
    expect(reply.id).toBeNull();
    expect(reply.error.code).toBe(-32700);
  });
});
