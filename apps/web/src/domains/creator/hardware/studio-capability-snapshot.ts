/** 기기의 성능 정보를 바로잡는다. 등급을 매기는 기준은 `studio-capability-tier.ts`에 있다. */

export const STUDIO_CAPABILITY_LIMIT_NAMES = [
  "maxBufferSize",
  "maxStorageBufferBindingSize",
  "maxUniformBufferBindingSize",
  "maxComputeWorkgroupStorageSize",
  "maxComputeInvocationsPerWorkgroup",
  "maxTextureDimension2D",
  "maxTextureDimension3D",
  "maxStorageBuffersPerShaderStage",
] as const;

export type StudioCapabilityLimitName = (typeof STUDIO_CAPABILITY_LIMIT_NAMES)[number];

export type StudioCapabilityAdapterLimits = {
  readonly [Name in StudioCapabilityLimitName]?: number;
};

/** 어댑터를 못 얻었을 때의 사유. 등급 판정은 같지만 사용자 문구는 달라진다. */
export type StudioCapabilityProbeFailure =
  | "webgpu-api-unavailable"
  | "adapter-unavailable"
  | "adapter-request-failed"
  | "adapter-request-timeout"
  | "adapter-request-aborted";

export interface StudioCapabilitySnapshot {
  readonly webgpuAvailable: boolean;
  readonly adapterAvailable: boolean;
  readonly limits: StudioCapabilityAdapterLimits;
  readonly features: readonly string[];
  readonly crossOriginIsolated: boolean;
  readonly sharedArrayBufferAvailable: boolean;
  /** 확인 불가는 `null` — 0 과 구분해야 문구가 정직해진다. */
  readonly hardwareConcurrency: number | null;
  readonly deviceMemoryGb: number | null;
  readonly probeFailure: StudioCapabilityProbeFailure | null;
}

export interface StudioCapabilitySnapshotInput {
  readonly webgpuAvailable?: boolean;
  readonly adapterAvailable?: boolean;
  readonly limits?: StudioCapabilityAdapterLimits | null;
  readonly features?: Iterable<string> | null;
  readonly crossOriginIsolated?: boolean;
  readonly sharedArrayBufferAvailable?: boolean;
  readonly hardwareConcurrency?: number | null;
  readonly deviceMemoryGb?: number | null;
  readonly probeFailure?: StudioCapabilityProbeFailure | null;
}

function finiteNonNegative(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function normalizeLimits(input: StudioCapabilityAdapterLimits | null | undefined) {
  const limits: { -readonly [Name in StudioCapabilityLimitName]?: number } = {};
  for (const name of STUDIO_CAPABILITY_LIMIT_NAMES) {
    const value = finiteNonNegative(input?.[name]);
    if (value !== null) limits[name] = value;
  }
  return Object.freeze(limits) as StudioCapabilityAdapterLimits;
}

function normalizeFeatures(input: Iterable<string> | null | undefined): readonly string[] {
  if (!input) return Object.freeze([]);
  const seen = new Set<string>();
  for (const feature of input) {
    if (typeof feature === "string" && feature.length > 0) seen.add(feature);
  }
  return Object.freeze([...seen]);
}

/** 부분 fixture·probe 결과를 모두 같은 형태로 정규화한다(테스트와 런타임이 같은 경로). */
export function normalizeStudioCapabilitySnapshot(
  input: StudioCapabilitySnapshotInput | null | undefined,
): StudioCapabilitySnapshot {
  return Object.freeze({
    webgpuAvailable: input?.webgpuAvailable === true,
    adapterAvailable: input?.adapterAvailable === true,
    limits: normalizeLimits(input?.limits),
    features: normalizeFeatures(input?.features),
    crossOriginIsolated: input?.crossOriginIsolated === true,
    sharedArrayBufferAvailable: input?.sharedArrayBufferAvailable === true,
    hardwareConcurrency: finiteNonNegative(input?.hardwareConcurrency),
    deviceMemoryGb: finiteNonNegative(input?.deviceMemoryGb),
    probeFailure: input?.probeFailure ?? null,
  });
}
