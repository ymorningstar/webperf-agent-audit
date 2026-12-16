#!/usr/bin/env node
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { audit, TOOL_VERSION } from "../audit.js";
import { DEFAULT_BUDGET, loadBudget, toMarkdown } from "../budget.js";
import { startStdioMcpServer } from "../mcp.js";
import { renderReport } from "../report.js";
import { startStaticServer } from "../server.js";
const HELP = `webperf-agent-audit ${TOOL_VERSION}

Usage:
  webperf audit <url> [options]
  webperf serve [--root examples/atlas-travel] [--port 4173] [--delay 80]
  webperf mcp
  webperf init [--path perf-budget.json] [--force]
  webperf compare <baseline.json> <candidate.json>

audit options:
  --budget <path>       perf-budget.json to evaluate (default: ./perf-budget.json if present)
  --throttle <profile>  none | fast3g | slow4g (default none)
  --cpu <n>             CDP CPU throttling multiplier (default 1)
  --timeout <ms>        navigation timeout (default 60000)
  --browser <channel>   msedge | chrome (default: msedge, then chrome)
  --html <path>         write a self-contained HTML report
  --json                print the full result as JSON
  --markdown            print the PR-ready Markdown table
  --no-screenshot       skip the page screenshot in the HTML report
  --no-fail             exit 0 even when the budget fails

The MCP server exposes audit_webperf and get_webperf_budget over stdio JSON-RPC.
`;
function fail(message, code = 2) {
    process.stderr.write(`${message}\n`);
    process.exit(code);
}
function throttle(value) {
    if (value === undefined)
        return "none";
    if (value === "none" || value === "fast3g" || value === "slow4g")
        return value;
    fail(`invalid --throttle ${value}; expected none, fast3g, or slow4g`);
}
async function commandAudit(rest) {
    const { values, positionals } = parseArgs({
        args: rest,
        allowPositionals: true,
        options: {
            budget: { type: "string" },
            throttle: { type: "string" },
            cpu: { type: "string" },
            timeout: { type: "string" },
            browser: { type: "string" },
            html: { type: "string" },
            json: { type: "boolean", default: false },
            markdown: { type: "boolean", default: false },
            screenshot: { type: "boolean", default: true },
            "no-screenshot": { type: "boolean", default: false },
            "no-fail": { type: "boolean", default: false },
        },
    });
    const url = positionals[0];
    if (!url)
        fail("audit needs a URL, for example: webperf audit http://127.0.0.1:4173");
    if (!/^https?:\/\//i.test(url))
        fail(`audit URL must be absolute http(s), got ${url}`);
    const budgetPath = values.budget ?? (existsSync("perf-budget.json") ? "perf-budget.json" : null);
    const budget = budgetPath ? await loadBudget(budgetPath).catch((error) => fail(String(error))) : DEFAULT_BUDGET;
    const cpu = values.cpu ? Number(values.cpu) : 1;
    if (!Number.isFinite(cpu) || cpu < 1 || cpu > 20)
        fail("--cpu must be a number between 1 and 20");
    const timeout = values.timeout ? Number(values.timeout) : 60_000;
    if (!Number.isFinite(timeout) || timeout < 1000)
        fail("--timeout must be at least 1000 ms");
    const htmlPath = values.html;
    const captureScreenshot = htmlPath !== undefined && values["no-screenshot"] !== true;
    const result = await audit({
        url,
        budget,
        throttle: throttle(values.throttle),
        cpuThrottle: cpu,
        timeoutMs: timeout,
        captureScreenshot,
        ...(values.browser ? { browserChannel: values.browser } : {}),
    });
    if (htmlPath) {
        const absolute = resolve(htmlPath);
        await mkdir(dirname(absolute), { recursive: true });
        await writeFile(absolute, renderReport(result), "utf8");
    }
    if (values.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    }
    else {
        const lines = [
            `Budget: ${result.budget.passed ? "PASS" : "FAIL"} (${result.budget.passedCount}/${result.budget.totalCount}, score ${result.budget.score}/100)`,
            `LCP ${result.vitals.lcpMs ?? "n/a"} ms · CLS ${result.vitals.cls.toFixed(3)} · INP ${result.vitals.inpMs ?? "n/a"} ms · TBT ${result.vitals.tbtMs} ms`,
            `Requests ${result.summary.requests} · transfer ${(result.summary.totalTransferBytes / 1024).toFixed(0)} KiB · render-blocking ${result.renderBlocking.length} · unused JS ${(result.coverage.unusedBytes / 1024).toFixed(0)} KiB`,
        ];
        for (const finding of result.findings.slice(0, 6)) {
            lines.push(`[${finding.severity.toUpperCase()}] ${finding.title}`);
        }
        if (htmlPath)
            lines.push(`HTML report: ${resolve(htmlPath)}`);
        process.stdout.write(`${lines.join("\n")}\n`);
    }
    if (values.markdown)
        process.stdout.write(`\n${values.json ? toMarkdown(result) : result.markdown}\n`);
    if (!result.budget.passed && !values["no-fail"])
        process.exitCode = 1;
}
async function commandServe(rest) {
    const { values } = parseArgs({
        args: rest,
        options: {
            root: { type: "string", default: "examples/atlas-travel" },
            port: { type: "string", default: "4173" },
            delay: { type: "string", default: "80" },
            host: { type: "string", default: "127.0.0.1" },
        },
    });
    const port = Number(values.port);
    const delay = Number(values.delay);
    if (!Number.isInteger(port) || port < 0 || port > 65535)
        fail("--port must be a TCP port");
    const running = await startStaticServer({
        root: values.root ?? "examples/atlas-travel",
        port,
        host: values.host,
        delayMs: Number.isFinite(delay) ? delay : 0,
    });
    process.stdout.write(`serving ${resolve(values.root ?? ".")} at http://${values.host}:${running.port} (${delay} ms asset delay)\n`);
    const shutdown = async () => {
        await running.close();
        process.exit(0);
    };
    process.on("SIGINT", () => void shutdown());
    process.on("SIGTERM", () => void shutdown());
}
async function commandInit(rest) {
    const { values } = parseArgs({
        args: rest,
        options: { path: { type: "string", default: "perf-budget.json" }, force: { type: "boolean", default: false } },
    });
    const path = resolve(values.path ?? "perf-budget.json");
    if (existsSync(path) && values.force !== true)
        fail(`${path} already exists; pass --force to overwrite`, 1);
    await writeFile(path, `${JSON.stringify(DEFAULT_BUDGET, null, 2)}\n`, "utf8");
    process.stdout.write(`wrote ${path}\n`);
}
async function commandCompare(rest) {
    const { positionals } = parseArgs({ args: rest, allowPositionals: true, options: {} });
    if (positionals.length !== 2)
        fail("compare needs <baseline.json> <candidate.json>");
    const read = async (path) => {
        try {
            return JSON.parse(await readFile(path, "utf8"));
        }
        catch (error) {
            return fail(`cannot read ${path}: ${error.message}`);
        }
    };
    const [baseline, candidate] = await Promise.all([read(positionals[0]), read(positionals[1])]);
    const rows = [
        ["LCP (ms)", baseline.vitals.lcpMs ?? 0, candidate.vitals.lcpMs ?? 0, false],
        ["CLS", baseline.vitals.cls, candidate.vitals.cls, false],
        ["INP (ms)", baseline.vitals.inpMs ?? 0, candidate.vitals.inpMs ?? 0, false],
        ["TBT (ms)", baseline.vitals.tbtMs, candidate.vitals.tbtMs, false],
        ["Transfer (KiB)", baseline.summary.totalTransferBytes / 1024, candidate.summary.totalTransferBytes / 1024, false],
        ["Unused JS (KiB)", baseline.coverage.unusedBytes / 1024, candidate.coverage.unusedBytes / 1024, false],
    ];
    process.stdout.write("| Metric | Baseline | Candidate | Delta |\n|---|---:|---:|---:|\n");
    for (const [label, before, after] of rows) {
        const delta = after - before;
        const sign = delta > 0 ? "+" : "";
        process.stdout.write(`| ${label} | ${before.toFixed(2)} | ${after.toFixed(2)} | ${sign}${delta.toFixed(2)} |\n`);
    }
    process.stdout.write(`\nBudget: ${candidate.budget.passed ? "PASS" : "FAIL"} (${candidate.budget.score}/100)\n`);
}
async function main() {
    const [command, ...rest] = process.argv.slice(2);
    if (!command || command === "--help" || command === "-h" || command === "help") {
        process.stdout.write(HELP);
        return;
    }
    if (command === "--version" || command === "-V") {
        process.stdout.write(`${TOOL_VERSION}\n`);
        return;
    }
    if (command === "audit")
        return commandAudit(rest);
    if (command === "serve")
        return commandServe(rest);
    if (command === "init")
        return commandInit(rest);
    if (command === "compare")
        return commandCompare(rest);
    if (command === "mcp") {
        startStdioMcpServer();
        return;
    }
    fail(`unknown command ${command}\n\n${HELP}`);
}
main().catch((error) => {
    process.stderr.write(`webperf: ${error.message}\n`);
    process.exit(1);
});
//# sourceMappingURL=cli.js.map