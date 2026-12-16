import { type Browser } from "playwright-core";
import type { AuditResult, Budget, ThrottleProfile } from "./types.js";
export declare const TOOL_VERSION = "0.1.0";
export interface AuditOptions {
    url: string;
    budget: Budget;
    throttle?: ThrottleProfile;
    cpuThrottle?: number;
    timeoutMs?: number;
    viewport?: {
        width: number;
        height: number;
    };
    captureScreenshot?: boolean;
    browserChannel?: string;
}
export declare function launchBrowser(channel?: string): Promise<Browser>;
export declare function audit(options: AuditOptions): Promise<AuditResult>;
