/** 렌더러 경합의 결과로 필터의 계산 자리를 고르고, 저장한 기록을 읽는다. */

import {
  type RemoteKillSwitch,
  type WinnerCache,
  createFuzzyNeighborhoodGate,
  type VisualEquivalenceGate,
} from "@toonstudio/studio-engine-registry/tournament";
import {
  runShadowComparison,
  type ShadowComparisonReport,
} from "@toonstudio/studio-engine-registry/tournament-execution";
import { isValidPersistedEntry, type PersistedTournamentStateV1, STUDIO_TOURNAMENT_WINNER_SCHEMA_VERSION } from "./renderer-tournament-runtime";

/**
 * Validates an untrusted payload (JSON, DB row, …) into persisted tournament
 * state. Foreign schema versions and malformed payloads resolve to null,
 * malformed entries are dropped — adapters share this instead of re-deriving
 * the schema. Never throws.
 */
export function parsePersistedTournamentState(
  payload: unknown,
): PersistedTournamentStateV1 | null {
  if (typeof payload !== "object" || payload === null) return null;
  const { version, entries } = payload as { version?: unknown; entries?: unknown };
  if (version !== STUDIO_TOURNAMENT_WINNER_SCHEMA_VERSION) return null;
  if (!Array.isArray(entries)) return null;
  return {
    version: STUDIO_TOURNAMENT_WINNER_SCHEMA_VERSION,
    entries: entries.filter(isValidPersistedEntry).map((entry) => ({
      bucket: entry.bucket,
      deviceHash: entry.deviceHash,
      providerId: entry.providerId,
      expectedWarmMs: entry.expectedWarmMs,
      decidedAtSample: entry.decidedAtSample,
    })),
  };
}

/* ------------------------------------------------------------------ */
/* Shadow sampling runner                                              */
/* ------------------------------------------------------------------ */

/** Idle-callback-shaped scheduler; injected so tests control timing. */
export type ShadowSampleScheduler = (task: () => void) => void;

export interface ScheduleShadowSampleOptions {
  scheduler: ShadowSampleScheduler;
  winnerRender: () => Uint8Array | Promise<Uint8Array>;
  shadowRender: () => Uint8Array | Promise<Uint8Array>;
  width: number;
  height: number;
  onReport: (report: ShadowComparisonReport) => void;
  /** Defaults to the registry's fuzzy neighborhood gate. */
  gate?: VisualEquivalenceGate;
}

/**
 * Runs the production (winner) render immediately and returns its pixels by
 * reference, untouched. The shadow comparison is deferred onto the injected
 * scheduler and reuses runShadowComparison, so shadow work can only observe
 * the winner; every shadow-side exception surfaces exclusively as
 * `report.error` — never as a thrown error and never as a change to the
 * production result.
 */
export function scheduleShadowSample(
  options: ScheduleShadowSampleOptions,
): Promise<Uint8Array> {
  const gate = options.gate ?? createFuzzyNeighborhoodGate();
  const winnerPixels = Promise.resolve().then(options.winnerRender);
  options.scheduler(() => {
    runShadowComparison({
      // Reuses the already-started production render — no double render, and
      // the gate sees the exact same buffer the caller received.
      winnerRender: () => winnerPixels,
      shadowRender: options.shadowRender,
      gate,
      width: options.width,
      height: options.height,
      onReport: options.onReport,
    }).catch((error: unknown) => {
      // Reached only when the production render itself rejected (the caller
      // already sees that rejection through the returned promise); the shadow
      // side still reports instead of throwing.
      try {
        options.onReport({
          gate: null,
          error: error instanceof Error ? error.message : String(error),
        });
      } catch {
        // Observer hygiene never affects production output.
      }
    });
  });
  return winnerPixels;
}

/* ------------------------------------------------------------------ */
/* Candidate observation — never product execution authority           */
/* ------------------------------------------------------------------ */

export interface SelectFilterLaneInput<TLane extends string> {
  /** Observation candidates in their baseline evidence order. */
  lanes: readonly TLane[];
  bucket: string;
  deviceHash: string;
  winnerCache: WinnerCache;
  killSwitch: RemoteKillSwitch;
  laneProviderId: (lane: TLane) => string;
}

export interface SelectFilterLaneResult<TLane extends string> {
  /** Surviving observation candidates. Empty means no provider is available. */
  lanes: TLane[];
  /** Lanes whose providers are currently killed. */
  killedLanes: TLane[];
  /** Lane the winner cache moved (or confirmed) at the head, if any. */
  promotedLane: TLane | null;
  /** Explicit fail-closed outcome when every supplied provider is killed. */
  unavailableReason: "all-providers-killed" | null;
}

/**
 * Pure, observation-only projection of already-hydrated in-memory tournament
 * state onto a candidate list (no I/O, no awaits):
 * 1. killed providers leave the candidate set. If every supplied provider is
 *    killed, the result is empty and explicitly unavailable; no provider is
 *    resurrected;
 * 2. a cached winner for this bucket/device moves its lane to the head. A
 *    winner that is killed or not in the candidate set promotes nothing.
 * With an empty cache and no kills the input order is returned unchanged.
 */
export function selectFilterLane<TLane extends string>(
  input: SelectFilterLaneInput<TLane>,
): SelectFilterLaneResult<TLane> {
  const killedLanes = input.lanes.filter((lane) =>
    input.killSwitch.isKilled(input.laneProviderId(lane)),
  );
  let lanes = input.lanes.filter(
    (lane) => !input.killSwitch.isKilled(input.laneProviderId(lane)),
  );

  if (lanes.length === 0 && input.lanes.length > 0) {
    return {
      lanes: [],
      killedLanes,
      promotedLane: null,
      unavailableReason: "all-providers-killed",
    };
  }

  const winner = input.winnerCache.get(input.bucket, input.deviceHash);
  let promotedLane: TLane | null = null;
  if (winner) {
    const winnerLane = lanes.find(
      (lane) => input.laneProviderId(lane) === winner.providerId,
    );
    if (winnerLane !== undefined) {
      promotedLane = winnerLane;
      if (lanes[0] !== winnerLane) {
        lanes = [winnerLane, ...lanes.filter((lane) => lane !== winnerLane)];
      }
    }
  }

  return { lanes, killedLanes, promotedLane, unavailableReason: null };
}
