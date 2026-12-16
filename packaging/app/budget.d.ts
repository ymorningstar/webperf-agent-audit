import type { AuditResult, Budget, BudgetEvaluation, CoverageSummary, ImageInfo, ResourceSummary, Vitals } from "./types.js";
export declare const DEFAULT_BUDGET: Budget;
export declare class BudgetError extends Error {
}
export declare function loadBudget(path: string): Promise<Budget>;
export declare function validateBudget(value: unknown): Budget;
export declare function evaluateBudget(input: {
    vitals: Vitals;
    summary: ResourceSummary;
    renderBlockingCount: number;
    coverage: CoverageSummary;
    images: ImageInfo[];
}, budget: Budget): BudgetEvaluation;
export declare function toMarkdown(result: AuditResult): string;
