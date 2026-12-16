import type { Readable, Writable } from "node:stream";
import type { AuditResult, Budget, ThrottleProfile } from "./types.js";
export interface McpOptions {
    input: Readable;
    output: Writable;
    auditRunner?: (input: {
        url: string;
        budget: Budget;
        throttle: ThrottleProfile;
        cpu: number;
    }) => Promise<AuditResult>;
}
export declare function createMcpServer(options: McpOptions): {
    close: () => void;
};
export declare function startStdioMcpServer(): void;
