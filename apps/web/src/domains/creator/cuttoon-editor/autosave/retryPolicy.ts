import { studioAutosaveDocumentBusy } from "../../storage/autosave-opfs-error";
import { isStudioAutosaveSupersededFailure } from "../../studio-cuttoon-editor/runtime/studio-autosave-monotonic-gate";

export type AutosaveFailureKind = "busy" | "superseded" | "transient" | "terminal";

export interface AutosaveRetryPolicyOptions {
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  readonly maxAttempts?: number;
  readonly jitterRatio?: number;
  readonly random?: () => number;
}

export function classifyAutosaveFailure(cause: unknown): AutosaveFailureKind {
  if (isStudioAutosaveSupersededFailure(cause)) return "superseded";
  if (studioAutosaveDocumentBusy(cause)) return "busy";
  if (cause instanceof Error && /permission|security|unsupported/i.test(cause.message)) {
    return "terminal";
  }
  return "transient";
}

export function computeAutosaveRetryDelayMs(
  attempt: number,
  options: AutosaveRetryPolicyOptions = {},
): number | null {
  const maxAttempts = options.maxAttempts ?? 4;
  if (attempt < 0 || attempt >= maxAttempts) return null;

  const baseDelayMs = options.baseDelayMs ?? 1_500;
  const maxDelayMs = options.maxDelayMs ?? 24_000;
  const jitterRatio = Math.max(0, Math.min(0.5, options.jitterRatio ?? 0.2));
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
  const rand = options.random ? options.random() : Math.random();
  const offset = (rand * 2 - 1) * jitterRatio * exp;
  return Math.max(100, Math.round(exp + offset));
}

export function shouldScheduleRetry(kind: AutosaveFailureKind, attempt: number, maxAttempts = 4): boolean {
  if (kind === "superseded" || kind === "terminal") return false;
  return attempt < maxAttempts;
}
