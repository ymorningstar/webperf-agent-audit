import { createInterface } from "node:readline";
import { audit, TOOL_VERSION } from "./audit.js";
import { DEFAULT_BUDGET, validateBudget } from "./budget.js";
const TOOL_SCHEMA = {
    type: "object",
    properties: {
        url: {
            type: "string",
            description: "Absolute http(s) URL of the page to audit.",
        },
        budget: {
            type: "object",
            description: "Optional budget object. Defaults to the built-in 2.5s/0.1/200ms budget.",
        },
        throttle: {
            type: "string",
            enum: ["none", "fast3g", "slow4g"],
            description: "Network emulation profile. Default none.",
        },
        cpu: {
            type: "number",
            minimum: 1,
            maximum: 20,
            description: "CDP CPU throttling multiplier. Default 1.",
        },
    },
    required: ["url"],
    additionalProperties: false,
};
export function createMcpServer(options) {
    const runner = options.auditRunner ??
        (async (input) => audit({ url: input.url, budget: input.budget, throttle: input.throttle, cpuThrottle: input.cpu }));
    const send = (payload) => {
        options.output.write(`${JSON.stringify(payload)}\n`);
    };
    const result = (id, value) => {
        send({ jsonrpc: "2.0", id, result: value });
    };
    const error = (id, code, message) => {
        send({ jsonrpc: "2.0", id, error: { code, message } });
    };
    const reader = createInterface({ input: options.input, crlfDelay: Infinity });
    reader.on("line", (line) => {
        const trimmed = line.trim();
        if (!trimmed)
            return;
        let request;
        try {
            request = JSON.parse(trimmed);
        }
        catch {
            error(null, -32700, "parse error");
            return;
        }
        if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") {
            error(request?.id ?? null, -32600, "invalid request");
            return;
        }
        const isNotification = request.id === undefined;
        const id = request.id ?? null;
        if (request.method === "initialize") {
            result(id, {
                protocolVersion: "2024-11-05",
                capabilities: { tools: { listChanged: false } },
                serverInfo: { name: "webperf-agent-audit", version: TOOL_VERSION },
                instructions: "Audits a URL with a real Chromium browser and CDP: LCP/CLS/lab INP, render-blocking chain, unused JS, cache headers, and a perf budget gate.",
            });
            return;
        }
        if (request.method === "notifications/initialized" || isNotification)
            return;
        if (request.method === "ping") {
            result(id, {});
            return;
        }
        if (request.method === "tools/list") {
            result(id, {
                tools: [
                    {
                        name: "audit_webperf",
                        description: "Run a real Chromium CDP performance audit against a URL and evaluate a Core Web Vitals + asset budget. Returns a Markdown PR report and structured results.",
                        inputSchema: TOOL_SCHEMA,
                    },
                    {
                        name: "get_webperf_budget",
                        description: "Return the default performance budget used when no budget is supplied.",
                        inputSchema: { type: "object", properties: {}, additionalProperties: false },
                    },
                ],
            });
            return;
        }
        if (request.method === "tools/call") {
            void handleToolCall(request, id);
            return;
        }
        error(id, -32601, `method not found: ${request.method}`);
    });
    async function handleToolCall(request, id) {
        const params = request.params ?? {};
        const name = typeof params.name === "string" ? params.name : "";
        const args = params.arguments && typeof params.arguments === "object"
            ? params.arguments
            : {};
        if (name === "get_webperf_budget") {
            result(id, {
                content: [{ type: "text", text: JSON.stringify(DEFAULT_BUDGET, null, 2) }],
                structuredContent: DEFAULT_BUDGET,
            });
            return;
        }
        if (name !== "audit_webperf") {
            result(id, {
                content: [{ type: "text", text: `unknown tool: ${name}` }],
                isError: true,
            });
            return;
        }
        const url = typeof args.url === "string" ? args.url : "";
        if (!/^https?:\/\//i.test(url)) {
            result(id, {
                content: [{ type: "text", text: "audit_webperf requires an absolute http(s) url" }],
                isError: true,
            });
            return;
        }
        const throttle = ["none", "fast3g", "slow4g"].includes(args.throttle)
            ? args.throttle
            : "none";
        const cpu = typeof args.cpu === "number" && args.cpu >= 1 && args.cpu <= 20 ? args.cpu : 1;
        try {
            const budget = args.budget ? validateBudget(args.budget) : DEFAULT_BUDGET;
            const report = await runner({ url, budget, throttle, cpu });
            const compact = {
                url: report.finalUrl,
                budget: {
                    passed: report.budget.passed,
                    score: report.budget.score,
                    checks: report.budget.checks,
                },
                vitals: report.vitals,
                summary: report.summary,
                renderBlocking: report.renderBlocking,
                coverage: report.coverage,
                findings: report.findings,
                conditions: { throttle, cpu, browser: report.browserVersion },
            };
            result(id, {
                content: [{ type: "text", text: report.markdown }],
                structuredContent: compact,
                isError: false,
            });
        }
        catch (cause) {
            result(id, {
                content: [{ type: "text", text: `audit failed: ${cause.message}` }],
                isError: true,
            });
        }
    }
    return {
        close: () => reader.close(),
    };
}
export function startStdioMcpServer() {
    createMcpServer({ input: process.stdin, output: process.stdout });
    process.stderr.write(`webperf-agent-audit MCP ${TOOL_VERSION} ready on stdio\n`);
}
//# sourceMappingURL=mcp.js.map