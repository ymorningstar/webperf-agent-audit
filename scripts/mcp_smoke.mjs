// Scripted stdio MCP client: proves the real process performs the JSON-RPC
// handshake, lists tools, and calls get_webperf_budget without a browser.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const child = spawn(process.execPath, ["dist/bin/cli.js", "mcp"], {
  stdio: ["pipe", "pipe", "inherit"],
});
const lines = createInterface({ input: child.stdout });
const replies = [];
lines.on("line", (line) => {
  const parsed = JSON.parse(line);
  replies.push(parsed);
  if (parsed.id === 3) finish();
});

function send(payload) {
  child.stdin.write(`${JSON.stringify(payload)}\n`);
}

let timer = setTimeout(() => {
  console.error("MCP smoke test timed out");
  child.kill();
  process.exit(1);
}, 10_000);

function finish() {
  clearTimeout(timer);
  const init = replies.find((reply) => reply.id === 1);
  const tools = replies.find((reply) => reply.id === 2);
  const call = replies.find((reply) => reply.id === 3);
  const names = (tools?.result?.tools ?? []).map((tool) => tool.name);
  if (init?.result?.serverInfo?.name !== "webperf-agent-audit") throw new Error("bad initialize reply");
  if (!names.includes("audit_webperf")) throw new Error("audit_webperf missing");
  if (!call?.result?.structuredContent?.metrics?.lcp_ms) throw new Error("budget tool returned no budget");
  console.log(`initialize ok: ${init.result.protocolVersion}`);
  console.log(`tools/list ok: ${names.join(", ")}`);
  console.log(`tools/call ok: lcp budget ${call.result.structuredContent.metrics.lcp_ms} ms`);
  child.stdin.end();
  child.kill();
}

send({
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "1" } },
});
send({ jsonrpc: "2.0", method: "notifications/initialized" });
send({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
send({
  jsonrpc: "2.0",
  id: 3,
  method: "tools/call",
  params: { name: "get_webperf_budget", arguments: {} },
});
