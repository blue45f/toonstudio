/**
 * Renderer Tournament (V12 §5).
 *
 * Evidence-only candidate comparison. It measures real render
 * timings per scene-complexity bucket, caches the winner per device, applies
 * hysteresis (<12% expected gain = no switch; never switch while pen-down),
 * verifies challengers through a visual equivalence gate, runs shadow renders
 * that can never affect production output, and gates promotion on evidence.
 * A remote kill switch removes a provider from candidacy immediately.
 *
 * This module never owns a product surface and cannot execute or replace a
 * renderer. `winnerId` and `switched` describe a cached recommendation for
 * QA/benchmark or an explicit future selection boundary only. Product code
 * must not treat a tournament result as permission to retry a failed operation
 * with another provider.
 */

/* ------------------------------------------------------------------ */
/* §5.1 SceneFingerprint                                               */
/* ------------------------------------------------------------------ */

/**
 * Power-of-two quantizer: 0→0, 1→1, 2→2, 3..4→3, 5..8→4, … (deterministic).
 *
 * Exported so every bucket key in the studio quantizes identically — the
 * filter island's size/chain bucket (studio-filter-island-plan.ts) pools
 * cost samples the same way {@link computeSceneFingerprint} does, which is
 * what makes a `ProviderCostModel` estimate comparable to a seeded estimate
 * for the same bucket.
 */
export function quantizePow2Bucket(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(Math.log2(value)) + 1;
}

/* ------------------------------------------------------------------ */
/* §5.2 DeviceWorkloadProfile                                          */
/* ------------------------------------------------------------------ */

export interface DeviceWorkloadProfile {
  /** Stable hash of device/browser identity (winner cache partition key). */
  deviceHash: string;
  gpu: boolean;
  /** Hash of the engine build set, so upgrades invalidate stale conclusions. */
  engineHash: string;
  /**
   * Opt in to the explicit partition schema. Omitted profiles retain the V12
   * legacy `deviceHash` partition so existing persisted winner keys still load.
   */
  profileVersion?: 1 | 2;
  runtime?: "browser-main" | "browser-worker" | "node" | "native" | null;
  workload?: "interactive" | "preview" | "final" | "shadow" | null;
  browserEngine?: string | null;
  browserVersion?: string | null;
  operatingSystem?: string | null;
  architecture?: string | null;
  logicalCpuCount?: number | null;
  deviceMemoryGiB?: number | null;
  gpuBackend?: "none" | "webgpu" | "webgl2" | "metal" | "vulkan" | "dx12" | "other" | null;
  gpuVendor?: string | null;
  gpuArchitecture?: string | null;
  maxTextureDimension2D?: number | null;
  devicePixelRatio?: number | null;
  colorSpace?: string | null;
  powerPreference?: "low-power" | "high-performance" | "default" | null;
  /** Hash of the complete shader package; required by the V12 v2 partition. */
  shaderPackageHash?: string | null;
  viewportWidth?: number | null;
  viewportHeight?: number | null;
  qualityProfile?: string | null;
}

export function assertProfileText(label: string, value: string): void {
  if (value.trim().length === 0) {
    throw new RangeError(`${label} must be non-empty`);
  }
}

function assertOptionalPositive(label: string, value: number | null | undefined): void {
  if (value === null || value === undefined) return;
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${label} must be a finite positive number, got ${value}`);
  }
}

function assertRequiredPositive(label: string, value: number | null | undefined): number {
  assertOptionalPositive(label, value);
  if (value === null || value === undefined) {
    throw new RangeError(`${label} is required by DeviceWorkloadProfile v2`);
  }
  return value;
}

function assertRequiredPositiveInteger(
  label: string,
  value: number | null | undefined,
): number {
  const resolved = assertRequiredPositive(label, value);
  if (!Number.isSafeInteger(resolved)) {
    throw new RangeError(`${label} must be a positive safe integer, got ${resolved}`);
  }
  return resolved;
}

function assertRequiredProfileText(
  label: string,
  value: string | null | undefined,
): string {
  if (value === null || value === undefined) {
    throw new RangeError(`${label} is required by DeviceWorkloadProfile v2`);
  }
  assertProfileText(label, value);
  return value;
}

function encodePartitionValue(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "?";
  return encodeURIComponent(String(value));
}

/**
 * Stable device/browser/engine/workload partition. Unknown traits remain `?`;
 * values are never guessed from unrelated signals. Legacy profiles deliberately
 * resolve to `deviceHash` so the existing cache and SQLite rows remain valid.
 */
export function deviceWorkloadPartitionKey(profile: DeviceWorkloadProfile): string {
  assertProfileText("deviceHash", profile.deviceHash);
  assertProfileText("engineHash", profile.engineHash);
  const hasV2Traits =
    profile.shaderPackageHash !== undefined ||
    profile.viewportWidth !== undefined ||
    profile.viewportHeight !== undefined ||
    profile.qualityProfile !== undefined;
  if (profile.profileVersion === undefined) {
    if (hasV2Traits) {
      throw new RangeError(`V12 shader/viewport/quality traits require profileVersion 2`);
    }
    return profile.deviceHash;
  }
  if (profile.profileVersion !== 1 && profile.profileVersion !== 2) {
    throw new RangeError(`unsupported DeviceWorkloadProfile version ${String(profile.profileVersion)}`);
  }
  assertOptionalPositive("logicalCpuCount", profile.logicalCpuCount);
  assertOptionalPositive("deviceMemoryGiB", profile.deviceMemoryGiB);
  assertOptionalPositive("maxTextureDimension2D", profile.maxTextureDimension2D);
  assertOptionalPositive("devicePixelRatio", profile.devicePixelRatio);
  const traits: Array<[string, string | number | boolean | null | undefined]> = [
    ["v", profile.profileVersion],
    ["device", profile.deviceHash],
    ["engine", profile.engineHash],
    ["gpu", profile.gpu],
    ["runtime", profile.runtime],
    ["workload", profile.workload],
    ["browser", profile.browserEngine],
    ["browserVersion", profile.browserVersion],
    ["os", profile.operatingSystem],
    ["arch", profile.architecture],
    ["cpu", profile.logicalCpuCount],
    ["memoryGiB", profile.deviceMemoryGiB],
    ["gpuBackend", profile.gpuBackend],
    ["gpuVendor", profile.gpuVendor],
    ["gpuArchitecture", profile.gpuArchitecture],
    ["maxTexture2D", profile.maxTextureDimension2D],
    ["dpr", profile.devicePixelRatio],
    ["colorSpace", profile.colorSpace],
    ["power", profile.powerPreference],
  ];
  if (profile.profileVersion === 2) {
    traits.push(
      ["shader", assertRequiredProfileText("shaderPackageHash", profile.shaderPackageHash)],
      ["viewportWidth", assertRequiredPositiveInteger("viewportWidth", profile.viewportWidth)],
      ["viewportHeight", assertRequiredPositiveInteger("viewportHeight", profile.viewportHeight)],
      ["quality", assertRequiredProfileText("qualityProfile", profile.qualityProfile)],
    );
  } else if (hasV2Traits) {
    throw new RangeError(`V12 shader/viewport/quality traits require profileVersion 2`);
  }
  return traits.map(([label, value]) => `${label}=${encodePartitionValue(value)}`).join("|");
}

/* ------------------------------------------------------------------ */
/* §5.3 ProviderCostModel — measured timings only, no fabrication      */
/* ------------------------------------------------------------------ */

export interface CostSample {
  coldMs?: number;
  warmMs?: number;
  cpuPreparationMs?: number;
  gpuPassMs?: number;
  memory?: MemoryObservation;
}

export interface MemoryObservation {
  peakCpuBytes?: number;
  peakGpuBytes?: number;
  peakWasmBytes?: number;
  peakTextureBytes?: number;
  peakBufferBytes?: number;
  atlasOccupancyPct?: number;
  atlasFragmentationPct?: number;
}

export interface MeasuredPercentiles {
  p50: number;
  p95: number;
  p99: number;
  samples: number;
}

export interface ProviderCostEvidence {
  warmMs: MeasuredPercentiles | null;
  coldMs: MeasuredPercentiles | null;
  cpuPreparationMs: MeasuredPercentiles | null;
  gpuPassMs: MeasuredPercentiles | null;
  memory: {
    peakCpuBytes: MeasuredPercentiles | null;
    peakGpuBytes: MeasuredPercentiles | null;
    peakWasmBytes: MeasuredPercentiles | null;
    peakTextureBytes: MeasuredPercentiles | null;
    peakBufferBytes: MeasuredPercentiles | null;
    atlasOccupancyPct: MeasuredPercentiles | null;
    atlasFragmentationPct: MeasuredPercentiles | null;
  };
  /** Number of accepted `record` calls, independent of axes present per call. */
  observations: number;
}

export interface CostEstimate {
  /** Median of measured warm renders, or null when none were measured. */
  warmP50Ms: number | null;
  /** Median of measured cold renders, or null when none were measured. */
  coldP50Ms: number | null;
  samples: number;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const upper = sorted[mid] ?? 0;
  if (sorted.length % 2 === 1) return upper;
  return ((sorted[mid - 1] ?? 0) + upper) / 2;
}

function nearestRank(values: number[], percentile: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1);
  return sorted[index] ?? null;
}

function measuredPercentiles(values: number[]): MeasuredPercentiles | null {
  const p50 = median(values);
  const p95 = nearestRank(values, 95);
  const p99 = nearestRank(values, 99);
  if (p50 === null || p95 === null || p99 === null) return null;
  return { p50, p95, p99, samples: values.length };
}

function assertValidMs(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite non-negative number, got ${value}`);
  }
}

function assertValidBytes(label: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${label} must be a non-negative safe integer, got ${value}`);
  }
}

function assertValidPct(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new RangeError(`${label} must be within [0, 100], got ${value}`);
  }
}

type MemoryAxis = keyof MemoryObservation;

const MEMORY_AXES = [
  "peakCpuBytes",
  "peakGpuBytes",
  "peakWasmBytes",
  "peakTextureBytes",
  "peakBufferBytes",
  "atlasOccupancyPct",
  "atlasFragmentationPct",
] as const satisfies readonly MemoryAxis[];

interface ProviderCostEntry {
  cold: number[];
  warm: number[];
  cpuPreparation: number[];
  gpuPass: number[];
  memory: Record<MemoryAxis, number[]>;
  observations: number;
}

function createCostEntry(): ProviderCostEntry {
  return {
    cold: [],
    warm: [],
    cpuPreparation: [],
    gpuPass: [],
    memory: {
      peakCpuBytes: [],
      peakGpuBytes: [],
      peakWasmBytes: [],
      peakTextureBytes: [],
      peakBufferBytes: [],
      atlasOccupancyPct: [],
      atlasFragmentationPct: [],
    },
    observations: 0,
  };
}

type CostPartition = DeviceWorkloadProfile | string | undefined;

function costPartitionKey(partition: CostPartition): string {
  if (partition === undefined) return "";
  if (typeof partition === "string") return partition;
  return partition.profileVersion === undefined ? "" : deviceWorkloadPartitionKey(partition);
}

export class ProviderCostModel {
  private readonly samples = new Map<string, ProviderCostEntry>();

  private static key(providerId: string, bucket: string, partition?: CostPartition): string {
    const suffix = costPartitionKey(partition);
    return suffix.length === 0
      ? `${providerId}::${bucket}`
      : `${providerId}::${bucket}::${suffix}`;
  }

  record(
    providerId: string,
    bucket: string,
    sample: CostSample,
    partition?: CostPartition,
  ): void {
    const timingValues = [
      ["coldMs", sample.coldMs],
      ["warmMs", sample.warmMs],
      ["cpuPreparationMs", sample.cpuPreparationMs],
      ["gpuPassMs", sample.gpuPassMs],
    ] as const;
    const memoryValues = MEMORY_AXES.flatMap((axis) => {
      const value = sample.memory?.[axis];
      return value === undefined ? [] : [[axis, value] as const];
    });
    if (timingValues.every(([, value]) => value === undefined) && memoryValues.length === 0) {
      throw new RangeError("cost sample must carry at least one measured observation");
    }
    for (const [label, value] of timingValues) {
      if (value !== undefined) assertValidMs(label, value);
    }
    for (const [axis, value] of memoryValues) {
      if (axis === "atlasOccupancyPct" || axis === "atlasFragmentationPct") {
        assertValidPct(axis, value);
      } else {
        assertValidBytes(axis, value);
      }
    }

    const key = ProviderCostModel.key(providerId, bucket, partition);
    const entry = this.samples.get(key) ?? createCostEntry();
    if (sample.coldMs !== undefined) entry.cold.push(sample.coldMs);
    if (sample.warmMs !== undefined) entry.warm.push(sample.warmMs);
    if (sample.cpuPreparationMs !== undefined) {
      entry.cpuPreparation.push(sample.cpuPreparationMs);
    }
    if (sample.gpuPassMs !== undefined) entry.gpuPass.push(sample.gpuPassMs);
    for (const [axis, value] of memoryValues) entry.memory[axis].push(value);
    entry.observations += 1;
    this.samples.set(key, entry);
  }

  /** Returns null when nothing was measured — estimates are never invented. */
  estimate(
    providerId: string,
    bucket: string,
    partition?: CostPartition,
  ): CostEstimate | null {
    const entry = this.samples.get(ProviderCostModel.key(providerId, bucket, partition));
    if (!entry) return null;
    const samples = entry.cold.length + entry.warm.length;
    if (samples === 0) return null;
    return {
      warmP50Ms: median(entry.warm),
      coldP50Ms: median(entry.cold),
      samples,
    };
  }

  /** Full measured evidence. Every unobserved axis is explicitly `null`. */
  evidence(
    providerId: string,
    bucket: string,
    partition?: CostPartition,
  ): ProviderCostEvidence | null {
    const entry = this.samples.get(ProviderCostModel.key(providerId, bucket, partition));
    if (!entry) return null;
    return {
      warmMs: measuredPercentiles(entry.warm),
      coldMs: measuredPercentiles(entry.cold),
      cpuPreparationMs: measuredPercentiles(entry.cpuPreparation),
      gpuPassMs: measuredPercentiles(entry.gpuPass),
      memory: {
        peakCpuBytes: measuredPercentiles(entry.memory.peakCpuBytes),
        peakGpuBytes: measuredPercentiles(entry.memory.peakGpuBytes),
        peakWasmBytes: measuredPercentiles(entry.memory.peakWasmBytes),
        peakTextureBytes: measuredPercentiles(entry.memory.peakTextureBytes),
        peakBufferBytes: measuredPercentiles(entry.memory.peakBufferBytes),
        atlasOccupancyPct: measuredPercentiles(entry.memory.atlasOccupancyPct),
        atlasFragmentationPct: measuredPercentiles(entry.memory.atlasFragmentationPct),
      },
      observations: entry.observations,
    };
  }

  sampleCount(providerId: string, bucket: string, partition?: CostPartition): number {
    const entry = this.samples.get(ProviderCostModel.key(providerId, bucket, partition));
    return entry ? entry.cold.length + entry.warm.length : 0;
  }


  observationCount(providerId: string, bucket: string, partition?: CostPartition): number {
    return this.samples.get(ProviderCostModel.key(providerId, bucket, partition))?.observations ?? 0;
  }
}

/* ------------------------------------------------------------------ */
/* §5.4 WinnerCache                                                    */
/* ------------------------------------------------------------------ */

export interface WinnerCacheEntry {
  providerId: string;
  expectedWarmMs: number;
  /** Cost-model sample count for the winner at decision time (audit trail). */
  decidedAtSample: number;
}

export class WinnerCache {
  private readonly entries = new Map<string, WinnerCacheEntry>();

  private static key(
    bucket: string,
    device: string | DeviceWorkloadProfile,
  ): string {
    const partition = typeof device === "string" ? device : deviceWorkloadPartitionKey(device);
    return `${bucket}::${partition}`;
  }

  get(
    bucket: string,
    device: string | DeviceWorkloadProfile,
  ): WinnerCacheEntry | null {
    return this.entries.get(WinnerCache.key(bucket, device)) ?? null;
  }

  set(
    bucket: string,
    device: string | DeviceWorkloadProfile,
    entry: WinnerCacheEntry,
  ): void {
    this.entries.set(WinnerCache.key(bucket, device), entry);
  }

  delete(bucket: string, device: string | DeviceWorkloadProfile): boolean {
    return this.entries.delete(WinnerCache.key(bucket, device));
  }

  /** Drops every cached decision won by `providerId` (kill-switch cleanup). */
  evictProvider(providerId: string): number {
    let evicted = 0;
    for (const [key, entry] of this.entries) {
      if (entry.providerId === providerId) {
        this.entries.delete(key);
        evicted += 1;
      }
    }
    return evicted;
  }

  get size(): number {
    return this.entries.size;
  }
}

/* ------------------------------------------------------------------ */
/* §5.5 HysteresisPolicy — gain + frame/scene/texture boundary gates   */
/* ------------------------------------------------------------------ */

export const DEFAULT_HYSTERESIS_MIN_GAIN_PCT = 12;
export const DEFAULT_HYSTERESIS_MIN_OBSERVED_FRAMES = 120;

export type SwitchHoldReason =
  | "pen-down"
  | "no-gain"
  | "below-hysteresis-threshold"
  | "eligibility-evidence-missing"
  | "different-texture-boundary"
  | "insufficient-observed-frames-or-scene-boundary"
  | "gain-above-threshold";

export interface SwitchDecision {
  allow: boolean;
  expectedGainPct: number;
  reason: SwitchHoldReason;
}

export interface HysteresisPerformanceInput {
  incumbentWarmMs: number;
  challengerWarmMs: number;
  penDown: boolean;
}

export interface HysteresisSwitchEligibility {
  /** Frames observed since the incumbent became primary for this scene bucket. */
  observedFrames: number;
  /** True only at an explicit scene/island ownership boundary. */
  sceneBoundary: boolean;
  /** Both providers consume and produce the same texture boundary contract. */
  sameTextureBoundary: boolean;
}

export interface HysteresisPolicyOptions {
  minObservedFrames?: number;
}

export class HysteresisPolicy {
  readonly minObservedFrames: number;

  constructor(
    readonly minGainPct: number = DEFAULT_HYSTERESIS_MIN_GAIN_PCT,
    options: HysteresisPolicyOptions = {},
  ) {
    if (!Number.isFinite(minGainPct) || minGainPct <= 0) {
      throw new RangeError(`minGainPct must be positive, got ${minGainPct}`);
    }
    this.minObservedFrames =
      options.minObservedFrames ?? DEFAULT_HYSTERESIS_MIN_OBSERVED_FRAMES;
    if (!Number.isSafeInteger(this.minObservedFrames) || this.minObservedFrames <= 0) {
      throw new RangeError(
        `minObservedFrames must be a positive safe integer, got ${this.minObservedFrames}`,
      );
    }
  }

  private performanceDecision(input: HysteresisPerformanceInput): SwitchDecision | null {
    if (!Number.isFinite(input.incumbentWarmMs) || input.incumbentWarmMs <= 0) {
      throw new RangeError(
        `incumbentWarmMs must be a finite positive number, got ${input.incumbentWarmMs}`,
      );
    }
    if (!Number.isFinite(input.challengerWarmMs) || input.challengerWarmMs < 0) {
      throw new RangeError(
        `challengerWarmMs must be a finite non-negative number, got ${input.challengerWarmMs}`,
      );
    }
    const expectedGainPct =
      ((input.incumbentWarmMs - input.challengerWarmMs) / input.incumbentWarmMs) * 100;
    // Pen-down is the absolute first blocker, independent of timing evidence.
    if (input.penDown) {
      return { allow: false, expectedGainPct, reason: "pen-down" };
    }
    if (expectedGainPct <= 0) {
      return { allow: false, expectedGainPct, reason: "no-gain" };
    }
    if (expectedGainPct < this.minGainPct) {
      return { allow: false, expectedGainPct, reason: "below-hysteresis-threshold" };
    }
    return null;
  }

  /**
   * Full V12 switch contract. A challenger may switch after 120 observed
   * frames OR at an explicit scene boundary, and only across an equivalent
   * texture boundary. Missing evidence fails closed.
   */
  evaluateV12(
    input: HysteresisPerformanceInput & Partial<HysteresisSwitchEligibility>,
  ): SwitchDecision {
    const performance = this.performanceDecision(input);
    if (performance) return performance;
    const expectedGainPct =
      ((input.incumbentWarmMs - input.challengerWarmMs) / input.incumbentWarmMs) * 100;
    if (
      input.observedFrames === undefined ||
      input.sceneBoundary === undefined ||
      input.sameTextureBoundary === undefined
    ) {
      return { allow: false, expectedGainPct, reason: "eligibility-evidence-missing" };
    }
    if (!Number.isSafeInteger(input.observedFrames) || input.observedFrames < 0) {
      throw new RangeError(
        `observedFrames must be a non-negative safe integer, got ${input.observedFrames}`,
      );
    }
    if (typeof input.sceneBoundary !== "boolean") {
      throw new TypeError(`sceneBoundary must be boolean`);
    }
    if (typeof input.sameTextureBoundary !== "boolean") {
      throw new TypeError(`sameTextureBoundary must be boolean`);
    }
    if (!input.sameTextureBoundary) {
      return { allow: false, expectedGainPct, reason: "different-texture-boundary" };
    }
    if (input.observedFrames < this.minObservedFrames && !input.sceneBoundary) {
      return {
        allow: false,
        expectedGainPct,
        reason: "insufficient-observed-frames-or-scene-boundary",
      };
    }
    return { allow: true, expectedGainPct, reason: "gain-above-threshold" };
  }

  /**
   * Explicit compatibility override for bounded corpora and deterministic
   * microbenchmarks that do not own a 120-frame lifecycle or texture surface.
   * Production callers should use evaluateV12.
   */
  evaluateBounded(input: HysteresisPerformanceInput): SwitchDecision {
    const performance = this.performanceDecision(input);
    if (performance) return performance;
    const expectedGainPct =
      ((input.incumbentWarmMs - input.challengerWarmMs) / input.incumbentWarmMs) * 100;
    return { allow: true, expectedGainPct, reason: "gain-above-threshold" };
  }

  /** @deprecated Use evaluateV12 in product code or evaluateBounded in bounded tests. */
  evaluate(input: HysteresisPerformanceInput): SwitchDecision {
    return this.evaluateBounded(input);
  }
}

/* ------------------------------------------------------------------ */
/* §5.6 VisualEquivalenceGate                                          */
/* ------------------------------------------------------------------ */

export interface VisualGateResult {
  pass: boolean;
  mismatchPct: number;
}

export type VisualEquivalenceGate = (
  candidatePixels: Uint8Array,
  referencePixels: Uint8Array,
  width: number,
  height: number,
) => VisualGateResult;

export const DEFAULT_GATE_FUZZY_DELTA = 48;
export const DEFAULT_GATE_MISMATCH_PCT = 0.5;

/**
 * Same algorithm as tests/visual/cross-renderer-diff.test.ts: a pixel matches
 * if any pixel of the other image within Chebyshev radius 1 agrees within
 * `fuzzyDelta` per channel, checked in both directions so extra ink and
 * missing ink both fail. AA phase shifts pass; structural divergence trips.
 */
function directionalMismatches(
  from: Uint8Array,
  to: Uint8Array,
  width: number,
  height: number,
  fuzzyDelta: number,
): number {
  let mismatches = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const base = (y * width + x) * 4;
      let matched = false;
      for (let dy = -1; dy <= 1 && !matched; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1 && !matched; dx += 1) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const other = (ny * width + nx) * 4;
          let channelMax = 0;
          for (let c = 0; c < 4; c += 1) {
            const delta = Math.abs((from[base + c] ?? 0) - (to[other + c] ?? 0));
            if (delta > channelMax) channelMax = delta;
          }
          if (channelMax <= fuzzyDelta) matched = true;
        }
      }
      if (!matched) mismatches += 1;
    }
  }
  return mismatches;
}

export function createFuzzyNeighborhoodGate(options?: {
  fuzzyDelta?: number;
  mismatchPctGate?: number;
}): VisualEquivalenceGate {
  const fuzzyDelta = options?.fuzzyDelta ?? DEFAULT_GATE_FUZZY_DELTA;
  const mismatchPctGate = options?.mismatchPctGate ?? DEFAULT_GATE_MISMATCH_PCT;
  return (candidatePixels, referencePixels, width, height) => {
    const expected = width * height * 4;
    if (candidatePixels.length !== expected || referencePixels.length !== expected) {
      throw new Error(
        `pixel buffer size mismatch: expected ${expected}, got candidate=${candidatePixels.length} reference=${referencePixels.length}`,
      );
    }
    const worst = Math.max(
      directionalMismatches(candidatePixels, referencePixels, width, height, fuzzyDelta),
      directionalMismatches(referencePixels, candidatePixels, width, height, fuzzyDelta),
    );
    const mismatchPct = (worst / (width * height)) * 100;
    return { pass: mismatchPct <= mismatchPctGate, mismatchPct };
  };
}

export class RemoteKillSwitch {
  private readonly killed = new Map<string, string>();

  kill(providerId: string, reason: string): void {
    this.killed.set(providerId, reason);
  }

  revive(providerId: string, options: { penDown?: boolean } = {}): boolean {
    if (options.penDown) return false;
    return this.killed.delete(providerId);
  }

  isKilled(providerId: string): boolean {
    return this.killed.has(providerId);
  }

  reasonFor(providerId: string): string | null {
    return this.killed.get(providerId) ?? null;
  }

  listKilled(): Array<{ providerId: string; reason: string }> {
    return [...this.killed.entries()].map(([providerId, reason]) => ({
      providerId,
      reason,
    }));
  }
}
