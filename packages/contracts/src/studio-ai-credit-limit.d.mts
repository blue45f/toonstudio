export declare const STUDIO_AI_CREDIT_LIMIT_VERSION: 1;

export interface StudioAiCreditBillingReceipt {
  readonly version: 1;
  readonly maxCredits: number;
  readonly reservedCredits: number;
  readonly chargedCredits: number | null;
  readonly status: "not_charged" | "captured" | "released" | "unknown";
  readonly retry?: "reconciliation_required";
}

export declare function isStudioAiCreditLimit(value: unknown): value is number;
export declare function isStudioAiCreditBillingReceipt(value: unknown): value is StudioAiCreditBillingReceipt;
