/** 엔진들을 실제로 겨루게 하고 그림을 견준다. 기록과 고르는 규칙은 `tournament.ts`에 있다. */

import { computeSceneFingerprint } from "./scene-fingerprint";
import {
  assertProfileText,
  DEFAULT_HYSTERESIS_MIN_GAIN_PCT,
  type DeviceWorkloadProfile,
  type HysteresisPerformanceInput,
  HysteresisPolicy,
  type HysteresisSwitchEligibility,
  type ProviderCostModel,
  type RemoteKillSwitch,
  type VisualEquivalenceGate,
  type VisualGateResult,
  type WinnerCache,
} from "./tournament";

import type { ProviderQuarantineRegistry } from "./provider-quarantine";
import type { SceneIR } from "@toonstudio/studio-project-model";

export interface SceneFingerprint {
  /** Fingerprint trait schema. Bump only when bucket semantics change. */
  fingerprintVersion: 2 | 3;
  canvasWidth: number;
  canvasHeight: number;
  nodeCount: number;
  pathCount: number;
  pathSegmentCount: number;
  lineSegmentCount: number;
  curveSegmentCount: number;
  quadraticSegmentCount: number;
  cubicSegmentCount: number;
  closeCount: number;
  maxPathSegmentCount: number;
  strokeCount: number;
  fillCount: number;
  evenOddFillCount: number;
  gradientCount: number;
  linearGradientCount: number;
  radialGradientCount: number;
  sweepGradientCount: number;
  gradientStopCount: number;
  blendLayerCount: number;
  nonOpaqueNodeCount: number;
  groupDepth: number;
  maxGroupChildCount: number;
  clipPathCount: number;
  clipPathSegmentCount: number;
  textCount: number;
  /** Unicode scalar/code-point count; never presented as a shaped glyph count. */
  textCodePointCount: number;
  /** Changed paths / total paths, measured by the scene compiler. Null in legacy v2 mode. */
  changedPathRatio: number | null;
  /** Shaped glyph count supplied by the text layout provider. Never inferred from code points. */
  glyphCount: number | null;
  /** Unique shaped font faces used by the scene. Null when layout evidence is unavailable. */
  uniqueFontCount: number | null;
  imageCount: number | null;
  externalTextureCount: number | null;
  /** Semantic document layers, not renderer node/group count. */
  layerCount: number | null;
  maskDepth: number | null;
  filterNodeCount: number | null;
  maxFilterRadius: number | null;
  visibleBoundsRatio: number | null;
  animationRate: number | null;
  expectedOverdraw: number | null;
  canvasArea: number;
  /**
   * Quantized complexity key used by WinnerCache/ProviderCostModel. Same
   * scene always maps to the same bucket; scenes in the same power-of-two
   * complexity class intentionally share a bucket so measurements pool.
   */
  bucket: string;
}

/* ------------------------------------------------------------------ */
/* §5.7 ShadowRenderer orchestration — production output untouchable   */
/* ------------------------------------------------------------------ */

export interface ShadowComparisonReport {
  /** Gate verdict when the shadow render completed, null on shadow failure. */
  gate: VisualGateResult | null;
  /** Shadow failure message — surfaced, never swallowed silently. */
  error: string | null;
}

export interface ShadowComparisonOptions {
  winnerRender: () => Uint8Array | Promise<Uint8Array>;
  shadowRender: () => Uint8Array | Promise<Uint8Array>;
  gate: VisualEquivalenceGate;
  width: number;
  height: number;
  onReport: (report: ShadowComparisonReport) => void;
  /** Optional evidence sink for automatic shadow-failure quarantine. */
  quarantine?: ProviderQuarantineRegistry;
  shadowProviderId?: string;
}

/**
 * Returns the winner's pixels untouched (production contract). The shadow
 * render and comparison run asynchronously and report only via `onReport`;
 * shadow exceptions become `report.error` and can never affect the winner.
 */
export async function runShadowComparison(
  options: ShadowComparisonOptions,
): Promise<Uint8Array> {
  const winnerPixels = await options.winnerRender();
  void (async () => {
    let report: ShadowComparisonReport;
    try {
      const shadowPixels = await options.shadowRender();
      report = {
        gate: options.gate(shadowPixels, winnerPixels, options.width, options.height),
        error: null,
      };
    } catch (error) {
      report = {
        gate: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
    if (options.quarantine && options.shadowProviderId) {
      try {
        options.quarantine.recordShadowReport(options.shadowProviderId, report);
      } catch {
        // Health telemetry must never be able to alter production output.
      }
    }
    try {
      options.onReport(report);
    } catch {
      // A throwing report sink must not surface as an unhandled rejection —
      // the production-unaffected contract outranks observer hygiene.
    }
  })();
  return winnerPixels;
}

/* ------------------------------------------------------------------ */
/* §5.7.1 Deterministic shadow sampling policy                         */
/* ------------------------------------------------------------------ */

export type ShadowSamplingChannel = "development" | "canary" | "general";

export interface ShadowSamplingPolicy {
  minProbability: number;
  defaultProbability: number;
  maxProbability: number;
  requiresIdle: boolean;
  requiresUserOptIn: boolean;
}

export const SHADOW_SAMPLING_POLICIES: Readonly<
  Record<ShadowSamplingChannel, Readonly<ShadowSamplingPolicy>>
> = Object.freeze({
  development: Object.freeze({
    minProbability: 0.1,
    defaultProbability: 0.1,
    maxProbability: 1,
    requiresIdle: false,
    requiresUserOptIn: false,
  }),
  canary: Object.freeze({
    minProbability: 0.05,
    defaultProbability: 0.05,
    maxProbability: 0.05,
    requiresIdle: false,
    requiresUserOptIn: false,
  }),
  general: Object.freeze({
    minProbability: 0.001,
    defaultProbability: 0.001,
    maxProbability: 0.01,
    requiresIdle: true,
    requiresUserOptIn: true,
  }),
});

export interface ShadowSamplingRequest {
  channel: ShadowSamplingChannel;
  /** Stable scene/provider/frame identity. The same key always returns the same decision. */
  sampleKey: string;
  probability?: number;
  idle?: boolean;
  userOptIn?: boolean;
}

/** Deterministic FNV-1a projection into the half-open unit interval [0, 1). */
export function shadowSamplingUnitInterval(sampleKey: string): number {
  assertProfileText("sampleKey", sampleKey);
  let hash = 0x811c9dc5;
  for (let index = 0; index < sampleKey.length; index += 1) {
    const codeUnit = sampleKey.charCodeAt(index);
    hash ^= codeUnit & 0xff;
    hash = Math.imul(hash, 0x01000193) >>> 0;
    hash ^= codeUnit >>> 8;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash / 0x1_0000_0000;
}

export function shouldSampleShadowRender(request: ShadowSamplingRequest): boolean {
  const policy = SHADOW_SAMPLING_POLICIES[request.channel];
  if (!policy) {
    throw new RangeError(`unknown shadow sampling channel ${String(request.channel)}`);
  }
  const probability = request.probability ?? policy.defaultProbability;
  if (
    !Number.isFinite(probability) ||
    probability < policy.minProbability ||
    probability > policy.maxProbability
  ) {
    throw new RangeError(
      `${request.channel} shadow probability must be within [${policy.minProbability}, ${policy.maxProbability}], got ${probability}`,
    );
  }
  if (policy.requiresIdle && request.idle !== true) return false;
  if (policy.requiresUserOptIn && request.userOptIn !== true) return false;
  return shadowSamplingUnitInterval(`${request.channel}:${request.sampleKey}`) < probability;
}

/* ------------------------------------------------------------------ */
/* §5.8 PromotionRegistry + RemoteKillSwitch                           */
/* ------------------------------------------------------------------ */

export interface PromotionEvidence {
  /** Visual equivalence gate passed against the reference renderer. */
  visualGate: boolean;
  /** Measured expected gain (percent) that beat the hysteresis threshold. */
  hysteresisGain: number;
  /** Shadow soak completed without divergence or errors. */
  soakPassed: boolean;
}

export type PromotionOutcome =
  | { promoted: true }
  | { promoted: false; reasons: string[] };

export class PromotionRegistry {
  private readonly promoted = new Map<string, PromotionEvidence>();

  constructor(readonly minGainPct: number = DEFAULT_HYSTERESIS_MIN_GAIN_PCT) {}

  promote(providerId: string, evidence: PromotionEvidence): PromotionOutcome {
    const reasons: string[] = [];
    if (!evidence.visualGate) {
      reasons.push("visual equivalence gate not passed");
    }
    if (!Number.isFinite(evidence.hysteresisGain) || evidence.hysteresisGain < this.minGainPct) {
      reasons.push(
        `hysteresis gain ${evidence.hysteresisGain}% is below the required ${this.minGainPct}%`,
      );
    }
    if (!evidence.soakPassed) {
      reasons.push("shadow soak not passed");
    }
    if (reasons.length > 0) {
      return { promoted: false, reasons };
    }
    this.promoted.set(providerId, evidence);
    return { promoted: true };
  }

  isPromoted(providerId: string): boolean {
    return this.promoted.has(providerId);
  }

  evidenceFor(providerId: string): PromotionEvidence | null {
    return this.promoted.get(providerId) ?? null;
  }

  demote(providerId: string): boolean {
    return this.promoted.delete(providerId);
  }
}

/* ------------------------------------------------------------------ */
/* §5.9 runTournament                                                  */
/* ------------------------------------------------------------------ */

export interface TournamentCandidate {
  providerId: string;
  render: () => Uint8Array;
}

/** `switched` means the evidence cache changed; no renderer is switched here. */
export type TournamentDecision = "cached" | "cold-race" | "hysteresis-hold" | "switched";

export interface RaceTiming {
  providerId: string;
  warmMs: number;
  gate: VisualGateResult | null;
}

export interface TournamentStats {
  fingerprint: SceneFingerprint;
  bucket: string;
  excludedByKillSwitch: string[];
  excludedByQuarantine: string[];
  /** Non-empty only on cold races (cached decisions never re-render). */
  raceTimings: RaceTiming[];
  /** Candidates disqualified by the visual equivalence gate this run. */
  gateFailures: string[];
  challengerId: string | null;
  expectedGainPct: number | null;
}

export interface TournamentRequest {
  scene: SceneIR;
  profile: DeviceWorkloadProfile;
  candidates: TournamentCandidate[];
  costModel: ProviderCostModel;
  winnerCache: WinnerCache;
  killSwitch: RemoteKillSwitch;
  quarantine?: ProviderQuarantineRegistry;
  /** Optional visual gate; requires `referenceRender` to take effect. */
  gate?: VisualEquivalenceGate;
  referenceRender?: () => Uint8Array;
  penDown?: boolean;
  hysteresis?: HysteresisPolicy;
  /**
   * Enables the full V12 120-frame/scene-boundary/texture-boundary gate.
   * Omission preserves the bounded-corpus behavior of pre-contract callers.
   */
  switchEligibility?: HysteresisSwitchEligibility;
  /** Explicit legacy/test escape hatch for corpora without a frame lifecycle. */
  boundedImmediateSwitchEvaluation?: boolean;
  /** Clock injection for deterministic measurement in tests. */
  now?: () => number;
}

export interface TournamentResult {
  winnerId: string;
  decision: TournamentDecision;
  stats: TournamentStats;
}

export class TournamentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TournamentError";
  }
}

function runColdRace(
  request: TournamentRequest,
  eligible: TournamentCandidate[],
  fingerprint: SceneFingerprint,
  excludedByKillSwitch: string[],
  excludedByQuarantine: string[],
  now: () => number,
): TournamentResult {
  const { bucket } = fingerprint;
  const referencePixels =
    request.gate && request.referenceRender ? request.referenceRender() : null;
  const raceTimings: RaceTiming[] = [];
  const gateFailures: string[] = [];
  let winner: { providerId: string; warmMs: number } | null = null;

  for (const candidate of eligible) {
    const start = now();
    const pixels = candidate.render();
    const warmMs = Math.max(0, now() - start);
    // Measurements accumulate whether or not the candidate wins — the cached
    // path later compares challengers using exactly these real samples.
    request.costModel.record(candidate.providerId, bucket, { warmMs }, request.profile);
    let gateResult: VisualGateResult | null = null;
    if (referencePixels && request.gate) {
      gateResult = request.gate(
        pixels,
        referencePixels,
        request.scene.width,
        request.scene.height,
      );
      request.quarantine?.recordVisualGate(candidate.providerId, gateResult);
    }
    raceTimings.push({ providerId: candidate.providerId, warmMs, gate: gateResult });
    if (gateResult && !gateResult.pass) {
      gateFailures.push(candidate.providerId);
      continue;
    }
    if (!winner || warmMs < winner.warmMs) {
      winner = { providerId: candidate.providerId, warmMs };
    }
  }

  if (!winner) {
    throw new TournamentError(
      `bucket ${bucket}: every candidate failed the visual equivalence gate [${gateFailures.join(", ")}]`,
    );
  }

  request.winnerCache.set(bucket, request.profile, {
    providerId: winner.providerId,
    expectedWarmMs: winner.warmMs,
    decidedAtSample: request.costModel.sampleCount(
      winner.providerId,
      bucket,
      request.profile,
    ),
  });

  return {
    winnerId: winner.providerId,
    decision: "cold-race",
    stats: {
      fingerprint,
      bucket,
      excludedByKillSwitch,
      excludedByQuarantine,
      raceTimings,
      gateFailures,
      challengerId: null,
      expectedGainPct: null,
    },
  };
}

/**
 * Runs a synchronous evidence tournament. The returned winner is advisory and
 * must never replace a selected provider for an operation already in flight.
 */
export function runTournament(request: TournamentRequest): TournamentResult {
  const penDown = request.penDown ?? false;
  const hysteresis = request.hysteresis ?? new HysteresisPolicy();
  const now = request.now ?? ((): number => performance.now());
  const fingerprint = computeSceneFingerprint(request.scene);
  const { bucket } = fingerprint;

  const excludedByKillSwitch = request.candidates
    .filter((candidate) => request.killSwitch.isKilled(candidate.providerId))
    .map((candidate) => candidate.providerId);
  const excludedByQuarantine = request.candidates
    .filter((candidate) => request.quarantine?.isQuarantined(candidate.providerId) === true)
    .map((candidate) => candidate.providerId);
  const eligible = request.candidates.filter(
    (candidate) =>
      !request.killSwitch.isKilled(candidate.providerId) &&
      request.quarantine?.isQuarantined(candidate.providerId) !== true,
  );
  if (eligible.length === 0) {
    throw new TournamentError(
      `bucket ${bucket}: no eligible candidates (kill switch removed [${excludedByKillSwitch.join(", ")}], quarantine removed [${excludedByQuarantine.join(", ")}])`,
    );
  }

  const cached = request.winnerCache.get(bucket, request.profile);
  const incumbent =
    cached && eligible.some((candidate) => candidate.providerId === cached.providerId)
      ? cached
      : null;

  // A remote kill, quarantine, or provider withdrawal cannot silently hand a
  // live stroke to a different primary surface owner. Fail closed and let the
  // caller retry at pen-up; neither exclusion mechanism is auto-revived here.
  if (penDown && cached && !incumbent) {
    throw new TournamentError(
      `bucket ${bucket}: primary provider ${cached.providerId} unavailable while pen-down; switch deferred until pen-up`,
    );
  }

  // No usable cached winner (first sight of this bucket/device, or the cached
  // winner was killed/withdrawn) → cold race with real measurements.
  if (!incumbent) {
    return runColdRace(
      request,
      eligible,
      fingerprint,
      excludedByKillSwitch,
      excludedByQuarantine,
      now,
    );
  }

  const baseStats: TournamentStats = {
    fingerprint,
    bucket,
    excludedByKillSwitch,
    excludedByQuarantine,
    raceTimings: [],
    gateFailures: [],
    challengerId: null,
    expectedGainPct: null,
  };

  // Challengers compete only with real accumulated measurements; a candidate
  // without samples in this bucket has no estimate and cannot challenge.
  const incumbentWarmMs =
    request.costModel.estimate(incumbent.providerId, bucket, request.profile)?.warmP50Ms ??
    incumbent.expectedWarmMs;
  let challenger: { providerId: string; warmMs: number } | null = null;
  for (const candidate of eligible) {
    if (candidate.providerId === incumbent.providerId) continue;
    const warmP50Ms = request.costModel.estimate(
      candidate.providerId,
      bucket,
      request.profile,
    )?.warmP50Ms;
    if (warmP50Ms === null || warmP50Ms === undefined) continue;
    if (!challenger || warmP50Ms < challenger.warmMs) {
      challenger = { providerId: candidate.providerId, warmMs: warmP50Ms };
    }
  }

  if (!challenger) {
    return { winnerId: incumbent.providerId, decision: "cached", stats: baseStats };
  }

  const performanceInput: HysteresisPerformanceInput = {
    incumbentWarmMs,
    challengerWarmMs: challenger.warmMs,
    penDown,
  };
  if (request.switchEligibility && request.boundedImmediateSwitchEvaluation) {
    throw new TournamentError(
      `switchEligibility and boundedImmediateSwitchEvaluation are mutually exclusive`,
    );
  }
  const decision = request.boundedImmediateSwitchEvaluation
    ? hysteresis.evaluateBounded(performanceInput)
    : hysteresis.evaluateV12({ ...performanceInput, ...request.switchEligibility });
  const stats: TournamentStats = {
    ...baseStats,
    challengerId: challenger.providerId,
    expectedGainPct: decision.expectedGainPct,
  };

  if (decision.allow) {
    request.winnerCache.set(bucket, request.profile, {
      providerId: challenger.providerId,
      expectedWarmMs: challenger.warmMs,
      decidedAtSample: request.costModel.sampleCount(
        challenger.providerId,
        bucket,
        request.profile,
      ),
    });
    return { winnerId: challenger.providerId, decision: "switched", stats };
  }

  // Not switching. A challenger that is not actually faster is just the
  // cached steady state; a faster-but-held challenger is a hysteresis hold
  // (either <12% expected gain or pen-down).
  if (decision.reason === "no-gain") {
    return { winnerId: incumbent.providerId, decision: "cached", stats };
  }
  return { winnerId: incumbent.providerId, decision: "hysteresis-hold", stats };
}
