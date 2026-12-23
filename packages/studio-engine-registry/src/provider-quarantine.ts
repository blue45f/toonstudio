/** 잘못 그린 엔진을 빼 두었다가 증거가 모이면 되살린다. */

import { assertProfileText, type VisualGateResult } from "./tournament";

import type { ShadowComparisonReport } from "./tournament-execution";

export interface ProviderQuarantinePolicy {
  visualFailureThreshold: number;
  shadowFailureThreshold: number;
  revivalVisualPasses: number;
  revivalShadowPasses: number;
}

export const DEFAULT_PROVIDER_QUARANTINE_POLICY: Readonly<ProviderQuarantinePolicy> =
  Object.freeze({
    // A visual mismatch is a correctness blocker, not a performance warning.
    visualFailureThreshold: 1,
    shadowFailureThreshold: 3,
    revivalVisualPasses: 3,
    revivalShadowPasses: 3,
  });

export interface ProviderHealthSnapshot {
  providerId: string;
  visualPasses: number;
  visualFailures: number;
  consecutiveVisualFailures: number;
  shadowPasses: number;
  shadowFailures: number;
  consecutiveShadowFailures: number;
  /** Passing observations recorded after the current quarantine began. */
  recoveryVisualPasses: number;
  recoveryShadowPasses: number;
  quarantined: boolean;
  quarantineReason: string | null;
  /** Monotonic token that prevents evidence from an older quarantine being reused. */
  quarantineEpoch: number;
}

export interface QuarantineRevivalEvidence {
  quarantineEpoch: number;
  visualPasses: number;
  shadowPasses: number;
  soakPassed: boolean;
}

export type QuarantineRevivalOutcome =
  | { revived: true }
  | { revived: false; reasons: string[] };

type MutableProviderHealth = ProviderHealthSnapshot;

function assertPositiveInteger(label: string, value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${label} must be a positive safe integer, got ${value}`);
  }
}

function createProviderHealth(providerId: string): MutableProviderHealth {
  return {
    providerId,
    visualPasses: 0,
    visualFailures: 0,
    consecutiveVisualFailures: 0,
    shadowPasses: 0,
    shadowFailures: 0,
    consecutiveShadowFailures: 0,
    recoveryVisualPasses: 0,
    recoveryShadowPasses: 0,
    quarantined: false,
    quarantineReason: null,
    quarantineEpoch: 0,
  };
}

function assertVisualGateResult(result: VisualGateResult): void {
  if (
    typeof result.pass !== "boolean" ||
    !Number.isFinite(result.mismatchPct) ||
    result.mismatchPct < 0 ||
    result.mismatchPct > 100
  ) {
    throw new RangeError(`visual gate result must carry pass:boolean and mismatchPct within [0, 100]`);
  }
}

/**
 * Evidence-only automatic quarantine. Failures accumulate deterministically;
 * passes reset consecutive counters but never auto-revive a quarantined
 * provider. Revival requires post-quarantine evidence and a pen-up boundary.
 */
export class ProviderQuarantineRegistry {
  readonly policy: Readonly<ProviderQuarantinePolicy>;
  private readonly health = new Map<string, MutableProviderHealth>();

  constructor(policy: Partial<ProviderQuarantinePolicy> = {}) {
    this.policy = Object.freeze({ ...DEFAULT_PROVIDER_QUARANTINE_POLICY, ...policy });
    assertPositiveInteger("visualFailureThreshold", this.policy.visualFailureThreshold);
    assertPositiveInteger("shadowFailureThreshold", this.policy.shadowFailureThreshold);
    assertPositiveInteger("revivalVisualPasses", this.policy.revivalVisualPasses);
    assertPositiveInteger("revivalShadowPasses", this.policy.revivalShadowPasses);
  }

  private state(providerId: string): MutableProviderHealth {
    const existing = this.health.get(providerId);
    if (existing) return existing;
    const created = createProviderHealth(providerId);
    this.health.set(providerId, created);
    return created;
  }

  private quarantine(state: MutableProviderHealth, reason: string): void {
    if (state.quarantined) return;
    state.quarantined = true;
    state.quarantineReason = reason;
    state.quarantineEpoch += 1;
    state.recoveryVisualPasses = 0;
    state.recoveryShadowPasses = 0;
  }

  /** Immediately quarantines a provider after one verified correctness failure. */
  recordCorrectnessFailure(providerId: string, detail: string): ProviderHealthSnapshot {
    assertProfileText("providerId", providerId);
    assertProfileText("correctness failure detail", detail);
    const state = this.state(providerId);
    state.visualFailures += 1;
    state.consecutiveVisualFailures += 1;
    this.quarantine(state, `correctness blocker: ${detail}`);
    return { ...state };
  }

  recordVisualGate(providerId: string, result: VisualGateResult): ProviderHealthSnapshot {
    assertProfileText("providerId", providerId);
    assertVisualGateResult(result);
    const state = this.state(providerId);
    if (result.pass) {
      state.visualPasses += 1;
      state.consecutiveVisualFailures = 0;
      if (state.quarantined) state.recoveryVisualPasses += 1;
    } else {
      state.visualFailures += 1;
      state.consecutiveVisualFailures += 1;
      if (state.consecutiveVisualFailures >= this.policy.visualFailureThreshold) {
        this.quarantine(
          state,
          `correctness blocker: visual gate failed ${state.consecutiveVisualFailures} consecutive times`,
        );
      }
    }
    return { ...state };
  }

  recordShadowReport(
    providerId: string,
    report: ShadowComparisonReport,
  ): ProviderHealthSnapshot {
    assertProfileText("providerId", providerId);
    if (report.gate) assertVisualGateResult(report.gate);
    const state = this.state(providerId);
    const passed = report.error === null && report.gate?.pass === true;
    if (passed) {
      state.shadowPasses += 1;
      state.consecutiveShadowFailures = 0;
      if (state.quarantined) state.recoveryShadowPasses += 1;
    } else {
      state.shadowFailures += 1;
      state.consecutiveShadowFailures += 1;
      // A completed visual comparison that diverges is one correctness
      // blocker and quarantines immediately. Runtime/performance failures may
      // retain the configured consecutive threshold.
      if (report.gate?.pass === false) {
        this.quarantine(
          state,
          `correctness blocker: shadow visual divergence (${report.gate.mismatchPct}%)`,
        );
      } else if (state.consecutiveShadowFailures >= this.policy.shadowFailureThreshold) {
        const detail = report.error ?? "visual divergence";
        this.quarantine(
          state,
          `shadow failed ${state.consecutiveShadowFailures} consecutive times: ${detail}`,
        );
      }
    }
    return { ...state };
  }

  isQuarantined(providerId: string): boolean {
    return this.health.get(providerId)?.quarantined ?? false;
  }

  reasonFor(providerId: string): string | null {
    return this.health.get(providerId)?.quarantineReason ?? null;
  }

  snapshot(providerId: string): ProviderHealthSnapshot | null {
    const state = this.health.get(providerId);
    return state ? { ...state } : null;
  }

  listQuarantined(): ProviderHealthSnapshot[] {
    return [...this.health.values()]
      .filter((state) => state.quarantined)
      .map((state) => ({ ...state }));
  }

  revive(
    providerId: string,
    evidence: QuarantineRevivalEvidence,
    options: { penDown?: boolean } = {},
  ): QuarantineRevivalOutcome {
    assertPositiveInteger("quarantineEpoch", evidence.quarantineEpoch);
    if (!Number.isSafeInteger(evidence.visualPasses) || evidence.visualPasses < 0) {
      throw new RangeError(`visualPasses must be a non-negative safe integer`);
    }
    if (!Number.isSafeInteger(evidence.shadowPasses) || evidence.shadowPasses < 0) {
      throw new RangeError(`shadowPasses must be a non-negative safe integer`);
    }
    const state = this.health.get(providerId);
    const reasons: string[] = [];
    if (!state?.quarantined) reasons.push("provider is not quarantined");
    if (options.penDown) reasons.push("revival is forbidden while pen-down");
    if (state && evidence.quarantineEpoch !== state.quarantineEpoch) {
      reasons.push(
        `quarantine epoch ${evidence.quarantineEpoch} does not match ${state.quarantineEpoch}`,
      );
    }
    if (state && evidence.visualPasses !== state.recoveryVisualPasses) {
      reasons.push(
        `visual evidence ${evidence.visualPasses} does not match ${state.recoveryVisualPasses} recorded post-quarantine passes`,
      );
    }
    if (state && evidence.shadowPasses !== state.recoveryShadowPasses) {
      reasons.push(
        `shadow evidence ${evidence.shadowPasses} does not match ${state.recoveryShadowPasses} recorded post-quarantine passes`,
      );
    }
    if (evidence.visualPasses < this.policy.revivalVisualPasses) {
      reasons.push(
        `visual passes ${evidence.visualPasses} below ${this.policy.revivalVisualPasses}`,
      );
    }
    if (evidence.shadowPasses < this.policy.revivalShadowPasses) {
      reasons.push(
        `shadow passes ${evidence.shadowPasses} below ${this.policy.revivalShadowPasses}`,
      );
    }
    if (!evidence.soakPassed) reasons.push("post-quarantine soak not passed");
    if (reasons.length > 0 || !state) return { revived: false, reasons };
    state.quarantined = false;
    state.quarantineReason = null;
    state.consecutiveVisualFailures = 0;
    state.consecutiveShadowFailures = 0;
    state.recoveryVisualPasses = 0;
    state.recoveryShadowPasses = 0;
    return { revived: true };
  }
}
