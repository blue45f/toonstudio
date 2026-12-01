/**
 * WGSL 마이크로 셰이더 특화 컴파일러 & OPFS 호환 유계 LRU 파이프라인 캐시.
 *
 * - 활성 옵션만 남기고 동적 분기 12개를 정적 제거
 * - 유효한 WGSL 서브그룹 연산(`subgroupAdd(active_lane)`)과 균일 제어 흐름(`in_bounds` 프레디케이트) 보장
 * - `linear-f16` 출력 시 `texture_storage_2d<rgba16float, write>` 방출
 * - OPFS LRU 캐시: 단일 `hydrationPromise` 직렬화, 파일명 검증, 쓰기 실패 롤백, 버전/어댑터 fail-closed 무효화
 */

import { canonicalSerializeJson, computeSha256Hex } from "./crypto-digest-utils";

export const WGSL_BRUSH_TYPES = [
  "ink-pen",
  "watercolor-wet",
  "airbrush-soft",
  "screentone-halftone",
  "npr-contour",
] as const;

export type WgslBrushType = (typeof WGSL_BRUSH_TYPES)[number];

export const WGSL_COLOR_SPACES = ["srgb", "display-p3", "linear-f16"] as const;
export type WgslColorSpace = (typeof WGSL_COLOR_SPACES)[number];

export const WGSL_TILE_SIZES = [16, 32, 64] as const;
export type WgslTileSize = (typeof WGSL_TILE_SIZES)[number];

export const MAX_OPFS_PIPELINE_CACHE_ENTRIES = 128;
export const DEFAULT_OPFS_PIPELINE_CACHE_MAX_BYTES = 4 * 1024 * 1024;
export const SHADER_VERSION_PATTERN = /^[\w.-]{1,64}$/;

export interface WgslMicroShaderSpec {
  readonly shaderVersion: string;
  readonly adapterFingerprint: string;
  readonly brushType: WgslBrushType;
  readonly hasNormalChannel: boolean;
  readonly hasDepthChannel: boolean;
  readonly colorSpace: WgslColorSpace;
  readonly tileSize: WgslTileSize;
  readonly supportsSubgroups: boolean;
  readonly supportsShaderF16: boolean;
}

export interface SpecializedWgslMicroShader {
  readonly pipelineCacheKey: string;
  readonly shaderVersion: string;
  readonly adapterFingerprint: string;
  readonly featureBitmask: number;
  readonly workgroupSize: readonly [number, number, 1];
  readonly wgslSource: string;
  readonly sourceDigestHex: string;
  readonly eliminatedBranchCount: number;
  readonly activeBindings: readonly string[];
  readonly estimatedRegisterPressure: "low" | "medium" | "high";
  readonly byteLength: number;
}

export interface OpfsPipelineCacheEntry {
  readonly pipelineCacheKey: string;
  readonly shaderVersion: string;
  readonly adapterFingerprint: string;
  readonly featureBitmask: number;
  readonly sourceDigestHex: string;
  readonly wgslSource: string;
  readonly eliminatedBranchCount: number;
  readonly byteLength: number;
  readonly cachedAtMs: number;
  readonly lastAccessedAtMs: number;
}

export interface OpfsPipelineStorageBackend {
  readEntry(fileName: string): Promise<string | null>;
  writeEntry(fileName: string, payload: string): Promise<void>;
  deleteEntry(fileName: string): Promise<void>;
  listEntryNames(): Promise<readonly string[]>;
}

export interface OpfsPipelineCacheStats {
  readonly entryCount: number;
  readonly maxEntries: number;
  readonly totalBytes: number;
  readonly maxTotalBytes: number;
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
  readonly invalidations: number;
  readonly hitRatePct: number;
  readonly shaderVersion: string;
  readonly adapterFingerprint: string;
}

export interface OpfsPipelineCacheStore {
  get(pipelineCacheKey: string): Promise<OpfsPipelineCacheEntry | null>;
  set(shader: SpecializedWgslMicroShader): Promise<boolean>;
  delete(pipelineCacheKey: string): Promise<boolean>;
  invalidateStale(): Promise<number>;
  clear(): Promise<void>;
  compileOrFetch(spec: WgslMicroShaderSpec): Promise<{
    readonly shader: SpecializedWgslMicroShader;
    readonly cacheHit: boolean;
  }>;
  getStats(): OpfsPipelineCacheStats;
}

const BRUSH_BIT_INDEX: Readonly<Record<WgslBrushType, number>> = Object.freeze({
  "ink-pen": 0,
  "watercolor-wet": 1,
  "airbrush-soft": 2,
  "screentone-halftone": 3,
  "npr-contour": 4,
});

const COLOR_SPACE_BITS: Readonly<Record<WgslColorSpace, number>> = Object.freeze({
  srgb: 0,
  "display-p3": 1,
  "linear-f16": 2,
});

const TILE_SIZE_BITS: Readonly<Record<WgslTileSize, number>> = Object.freeze({
  16: 0,
  32: 1,
  64: 2,
});

const WORKGROUP_BY_TILE: Readonly<Record<WgslTileSize, readonly [number, number, 1]>> =
  Object.freeze({
    16: [8, 8, 1],
    32: [16, 8, 1],
    64: [16, 16, 1],
  });

const TEXT_ENCODER = new TextEncoder();

function assertValidShaderVersion(shaderVersion: string): string {
  if (!SHADER_VERSION_PATTERN.test(shaderVersion)) {
    throw new RangeError("shaderVersion은 영숫자·밑줄·점·하이픈(1~64자)만 허용합니다.");
  }
  return shaderVersion;
}

function assertPositiveFiniteLimit(value: number, fieldName: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${fieldName} 값은 0보다 큰 유한한 수여야 합니다.`);
  }
  return Math.trunc(value);
}

function computeFeatureBitmask(spec: WgslMicroShaderSpec): number {
  let mask = 0;
  mask |= BRUSH_BIT_INDEX[spec.brushType] & 0x07;
  mask |= (spec.hasNormalChannel ? 1 : 0) << 3;
  mask |= (spec.hasDepthChannel ? 1 : 0) << 4;
  mask |= (COLOR_SPACE_BITS[spec.colorSpace] & 0x03) << 5;
  mask |= (TILE_SIZE_BITS[spec.tileSize] & 0x03) << 7;
  mask |= (spec.supportsSubgroups ? 1 : 0) << 9;
  mask |= (spec.supportsShaderF16 ? 1 : 0) << 10;
  return mask >>> 0;
}

function buildBrushKernelWgsl(brushType: WgslBrushType, scalarType: "f16" | "f32"): string {
  switch (brushType) {
    case "ink-pen":
      return [
        `fn eval_brush_coverage(dist: ${scalarType}, pressure: ${scalarType}) -> ${scalarType} {`,
        `  let edge = clamp((${scalarType}(1.0) - dist) * ${scalarType}(6.0), ${scalarType}(0.0), ${scalarType}(1.0));`,
        `  return edge * clamp(pressure, ${scalarType}(0.15), ${scalarType}(1.0));`,
        `}`,
      ].join("\n");
    case "watercolor-wet":
      return [
        `fn eval_brush_coverage(dist: ${scalarType}, pressure: ${scalarType}) -> ${scalarType} {`,
        `  let rim = smoothstep(${scalarType}(0.65), ${scalarType}(1.0), dist) * ${scalarType}(0.32);`,
        `  let body = (${scalarType}(1.0) - dist * dist) * ${scalarType}(0.68);`,
        `  return clamp((body + rim) * pressure, ${scalarType}(0.0), ${scalarType}(1.0));`,
        `}`,
      ].join("\n");
    case "airbrush-soft":
      return [
        `fn eval_brush_coverage(dist: ${scalarType}, pressure: ${scalarType}) -> ${scalarType} {`,
        `  let falloff = exp(-dist * dist * ${scalarType}(3.2));`,
        `  return clamp(falloff * pressure * ${scalarType}(0.85), ${scalarType}(0.0), ${scalarType}(1.0));`,
        `}`,
      ].join("\n");
    case "screentone-halftone":
      return [
        `fn eval_brush_coverage(dist: ${scalarType}, pressure: ${scalarType}) -> ${scalarType} {`,
        `  let cell = fract(dist * ${scalarType}(12.0));`,
        `  let dot_mask = select(${scalarType}(0.0), ${scalarType}(1.0), cell < clamp(pressure, ${scalarType}(0.1), ${scalarType}(0.92)));`,
        `  return dot_mask;`,
        `}`,
      ].join("\n");
    case "npr-contour":
      return [
        `fn eval_brush_coverage(dist: ${scalarType}, pressure: ${scalarType}) -> ${scalarType} {`,
        `  let contour = smoothstep(${scalarType}(0.18), ${scalarType}(0.42), dist);`,
        `  return clamp(contour * pressure, ${scalarType}(0.0), ${scalarType}(1.0));`,
        `}`,
      ].join("\n");
  }
}

function buildColorTransferWgsl(colorSpace: WgslColorSpace): string {
  switch (colorSpace) {
    case "srgb":
      return [
        `fn encode_output_rgb(linear_rgb: vec3<f32>) -> vec3<f32> {`,
        `  return pow(clamp(linear_rgb, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2));`,
        `}`,
      ].join("\n");
    case "display-p3":
      return [
        `fn encode_output_rgb(linear_rgb: vec3<f32>) -> vec3<f32> {`,
        `  let p3_gamut = vec3<f32>(`,
        `    linear_rgb.r * 0.8225 + linear_rgb.g * 0.1774,`,
        `    linear_rgb.r * 0.0332 + linear_rgb.g * 0.9669,`,
        `    linear_rgb.r * 0.0171 + linear_rgb.g * 0.0724 + linear_rgb.b * 0.9108`,
        `  );`,
        `  return pow(clamp(p3_gamut, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2));`,
        `}`,
      ].join("\n");
    case "linear-f16":
      return [
        `fn encode_output_rgb(linear_rgb: vec3<f32>) -> vec3<f32> {`,
        `  return clamp(linear_rgb, vec3<f32>(0.0), vec3<f32>(4.0));`,
        `}`,
      ].join("\n");
  }
}

/**
 * 활성 옵션만 남기고 불필요한 런타임 분기를 정적 제거한 특화 WGSL 컴퓨트 셰이더를 생성한다.
 */
export function specializeWgslMicroShader(
  spec: WgslMicroShaderSpec,
): SpecializedWgslMicroShader {
  const safeVersion = assertValidShaderVersion(spec.shaderVersion);
  if (!spec.adapterFingerprint.trim()) {
    throw new RangeError("adapterFingerprint는 비워 둘 수 없습니다.");
  }

  const featureBitmask = computeFeatureBitmask(spec);
  const workgroupSize = WORKGROUP_BY_TILE[spec.tileSize];
  const useF16 = spec.supportsShaderF16 && spec.colorSpace === "linear-f16";
  const scalarType: "f16" | "f32" = useF16 ? "f16" : "f32";
  const storageTexFormat = spec.colorSpace === "linear-f16" ? "rgba16float" : "rgba8unorm";

  const directives: string[] = [];
  if (useF16) directives.push("enable f16;");
  if (spec.supportsSubgroups) directives.push("enable subgroups;");

  const activeBindings: string[] = ["params", "src_tile", "dst_tile"];
  const bindingLines: string[] = [
    "@group(0) @binding(0) var<uniform> params: TileBrushParams;",
    "@group(0) @binding(1) var src_tile: texture_2d<f32>;",
    `@group(0) @binding(2) var dst_tile: texture_storage_2d<${storageTexFormat}, write>;`,
  ];
  let nextBinding = 3;
  if (spec.hasNormalChannel) {
    activeBindings.push("normal_channel");
    bindingLines.push(`@group(0) @binding(${nextBinding}) var normal_channel: texture_2d<f32>;`);
    nextBinding += 1;
  }
  if (spec.hasDepthChannel) {
    activeBindings.push("depth_channel");
    bindingLines.push(`@group(0) @binding(${nextBinding}) var depth_channel: texture_2d<f32>;`);
  }

  const shadingSteps: string[] = [
    `  let tile_dim = ${spec.tileSize}u;`,
    `  let in_bounds = gid.x < tile_dim && gid.y < tile_dim;`,
    `  let safe_coord = vec2<i32>(i32(min(gid.x, tile_dim - 1u)), i32(min(gid.y, tile_dim - 1u)));`,
    `  let base_px = select(vec4<f32>(0.0), textureLoad(src_tile, safe_coord, 0), in_bounds);`,
    `  let dist = clamp(length(vec2<f32>(safe_coord) - params.origin) / max(params.radius, 1.0), 0.0, 1.0);`,
    `  var coverage = select(0.0, f32(eval_brush_coverage(${scalarType}(dist), ${scalarType}(params.pressure))), in_bounds);`,
  ];

  if (spec.hasNormalChannel) {
    shadingSteps.push(
      `  let normal_sample = textureLoad(normal_channel, safe_coord, 0).xyz * 2.0 - vec3<f32>(1.0);`,
      `  let n_dot_l = clamp(dot(normalize(normal_sample), vec3<f32>(0.35, 0.45, 0.82)), 0.2, 1.0);`,
      `  coverage = coverage * n_dot_l;`,
    );
  }
  if (spec.hasDepthChannel) {
    shadingSteps.push(
      `  let depth_sample = textureLoad(depth_channel, safe_coord, 0).r;`,
      `  let depth_weight = smoothstep(0.02, 0.98, 1.0 - depth_sample);`,
      `  coverage = coverage * mix(0.65, 1.0, depth_weight);`,
    );
  }
  if (spec.supportsSubgroups) {
    // 균일 제어 흐름(uniform control flow)에서 유효 WGSL 내장 함수 subgroupAdd만 호출
    shadingSteps.push(
      `  let active_lane = select(0u, 1u, in_bounds);`,
      `  let active_coverage = select(0.0, coverage, in_bounds);`,
      `  let lane_count = max(subgroupAdd(active_lane), 1u);`,
      `  let subgroup_mean = subgroupAdd(active_coverage) / f32(lane_count);`,
      `  coverage = mix(coverage, subgroup_mean, 0.08);`,
    );
  }

  shadingSteps.push(
    `  if (in_bounds) {`,
    `    let blended_rgb = mix(base_px.rgb, params.brush_rgb, coverage);`,
    `    let encoded_rgb = encode_output_rgb(blended_rgb);`,
    `    textureStore(dst_tile, safe_coord, vec4<f32>(encoded_rgb, max(base_px.a, coverage)));`,
    `  }`,
  );

  const eliminatedBranchCount = 12;
  const wgslSource = [
    `// Specialized WGSL micro-shader v${safeVersion} mask=0x${featureBitmask.toString(16)}`,
    ...directives,
    "",
    "struct TileBrushParams {",
    "  origin: vec2<f32>,",
    "  radius: f32,",
    "  pressure: f32,",
    "  brush_rgb: vec3<f32>,",
    "  tile_size: u32,",
    "};",
    "",
    ...bindingLines,
    "",
    buildBrushKernelWgsl(spec.brushType, scalarType),
    "",
    buildColorTransferWgsl(spec.colorSpace),
    "",
    `@compute @workgroup_size(${workgroupSize[0]}, ${workgroupSize[1]}, ${workgroupSize[2]})`,
    "fn main(@builtin(global_invocation_id) gid: vec3<u32>) {",
    ...shadingSteps,
    "}",
  ].join("\n");

  const sourceDigestHex = computeSha256Hex(wgslSource);
  const adapterHash = computeSha256Hex(spec.adapterFingerprint).slice(0, 12);
  const pipelineCacheKey = `wgsl:${safeVersion}:${adapterHash}:m${featureBitmask.toString(16).padStart(4, "0")}:${sourceDigestHex.slice(0, 16)}`;
  const byteLength = TEXT_ENCODER.encode(wgslSource).byteLength;

  const pressureScore =
    (spec.hasNormalChannel ? 1 : 0) +
    (spec.hasDepthChannel ? 1 : 0) +
    (spec.supportsSubgroups ? 1 : 0) +
    (spec.tileSize === 64 ? 1 : 0);
  const estimatedRegisterPressure: "low" | "medium" | "high" =
    pressureScore <= 1 ? "low" : pressureScore <= 2 ? "medium" : "high";

  return Object.freeze({
    pipelineCacheKey,
    shaderVersion: safeVersion,
    adapterFingerprint: spec.adapterFingerprint,
    featureBitmask,
    workgroupSize,
    wgslSource,
    sourceDigestHex,
    eliminatedBranchCount,
    activeBindings: Object.freeze(activeBindings),
    estimatedRegisterPressure,
    byteLength,
  });
}

/** 테스트 및 OPFS 미지원 환경에서 쓰는 순수 메모리 백엔드(Web Storage 미사용). */
export function createInMemoryOpfsPipelineBackend(): OpfsPipelineStorageBackend {
  const files = new Map<string, string>();
  return {
    async readEntry(fileName: string): Promise<string | null> {
      return files.get(fileName) ?? null;
    },
    async writeEntry(fileName: string, payload: string): Promise<void> {
      files.set(fileName, payload);
    },
    async deleteEntry(fileName: string): Promise<void> {
      files.delete(fileName);
    },
    async listEntryNames(): Promise<readonly string[]> {
      return [...files.keys()];
    },
  };
}

function toSafeOpfsFileName(pipelineCacheKey: string): string {
  return `pipe-${computeSha256Hex(pipelineCacheKey).slice(0, 24)}.json`;
}

function parseValidatedCacheEntry(raw: string): OpfsPipelineCacheEntry | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const candidate = parsed as Record<string, unknown>;
    if (
      typeof candidate.pipelineCacheKey !== "string" ||
      typeof candidate.shaderVersion !== "string" ||
      typeof candidate.adapterFingerprint !== "string" ||
      typeof candidate.featureBitmask !== "number" ||
      typeof candidate.sourceDigestHex !== "string" ||
      typeof candidate.wgslSource !== "string" ||
      typeof candidate.eliminatedBranchCount !== "number" ||
      typeof candidate.byteLength !== "number" ||
      typeof candidate.cachedAtMs !== "number" ||
      typeof candidate.lastAccessedAtMs !== "number"
    ) {
      return null;
    }
    if (computeSha256Hex(candidate.wgslSource) !== candidate.sourceDigestHex) {
      return null;
    }
    return candidate as unknown as OpfsPipelineCacheEntry;
  } catch {
    return null;
  }
}

export interface CreateOpfsPipelineCacheStoreOptions {
  readonly shaderVersion: string;
  readonly adapterFingerprint: string;
  readonly maxEntries?: number;
  readonly maxTotalBytes?: number;
  readonly backend?: OpfsPipelineStorageBackend;
  readonly nowMs?: () => number;
}

/** OPFS 호환 유계 LRU 파이프라인/셰이더 메타데이터 캐시 스토어를 생성한다. */
export function createOpfsPipelineCacheStore(
  options: CreateOpfsPipelineCacheStoreOptions,
): OpfsPipelineCacheStore {
  const safeVersion = assertValidShaderVersion(options.shaderVersion);
  if (!options.adapterFingerprint.trim()) {
    throw new RangeError("adapterFingerprint는 비워 둘 수 없습니다.");
  }
  const requestedMaxEntries =
    options.maxEntries === undefined
      ? MAX_OPFS_PIPELINE_CACHE_ENTRIES
      : assertPositiveFiniteLimit(options.maxEntries, "maxEntries");
  const maxEntries = Math.max(1, Math.min(MAX_OPFS_PIPELINE_CACHE_ENTRIES, requestedMaxEntries));

  const requestedMaxBytes =
    options.maxTotalBytes === undefined
      ? DEFAULT_OPFS_PIPELINE_CACHE_MAX_BYTES
      : assertPositiveFiniteLimit(options.maxTotalBytes, "maxTotalBytes");
  const maxTotalBytes = Math.max(1024, requestedMaxBytes);

  const backend = options.backend ?? createInMemoryOpfsPipelineBackend();
  const nowMs = options.nowMs ?? (() => Date.now());

  const lruIndex = new Map<string, OpfsPipelineCacheEntry>();
  let totalBytes = 0;
  let hits = 0;
  let misses = 0;
  let evictions = 0;
  let invalidations = 0;
  let hydrationPromise: Promise<void> | null = null;

  function isEntryCompatible(entry: OpfsPipelineCacheEntry): boolean {
    return (
      entry.shaderVersion === safeVersion &&
      entry.adapterFingerprint === options.adapterFingerprint
    );
  }

  function ensureHydrated(): Promise<void> {
    if (hydrationPromise) return hydrationPromise;
    hydrationPromise = (async () => {
      const fileNames = await backend.listEntryNames();
      const loaded: OpfsPipelineCacheEntry[] = [];
      for (const fileName of fileNames) {
        const raw = await backend.readEntry(fileName);
        if (raw === null) continue;
        const entry = parseValidatedCacheEntry(raw);
        if (
          !entry ||
          !isEntryCompatible(entry) ||
          toSafeOpfsFileName(entry.pipelineCacheKey) !== fileName
        ) {
          invalidations += 1;
          await backend.deleteEntry(fileName);
          continue;
        }
        const persistedBytes = TEXT_ENCODER.encode(raw).byteLength;
        loaded.push(Object.freeze({ ...entry, byteLength: persistedBytes }));
      }
      loaded.sort((a, b) => a.lastAccessedAtMs - b.lastAccessedAtMs);
      for (const entry of loaded) {
        const prev = lruIndex.get(entry.pipelineCacheKey);
        if (prev) {
          totalBytes = Math.max(0, totalBytes - prev.byteLength);
          lruIndex.delete(entry.pipelineCacheKey);
        }
        lruIndex.set(entry.pipelineCacheKey, entry);
        totalBytes += entry.byteLength;
      }
      await enforceBounds();
    })().catch((error: unknown) => {
      hydrationPromise = null;
      throw error;
    });
    return hydrationPromise;
  }

  async function enforceBounds(): Promise<void> {
    while (lruIndex.size > maxEntries || totalBytes > maxTotalBytes) {
      const oldestKey = lruIndex.keys().next().value;
      if (typeof oldestKey !== "string") break;
      const removed = lruIndex.get(oldestKey);
      lruIndex.delete(oldestKey);
      if (removed) {
        totalBytes = Math.max(0, totalBytes - removed.byteLength);
        evictions += 1;
        await backend.deleteEntry(toSafeOpfsFileName(oldestKey));
      }
    }
  }

  async function get(pipelineCacheKey: string): Promise<OpfsPipelineCacheEntry | null> {
    await ensureHydrated();
    const existing = lruIndex.get(pipelineCacheKey);
    if (!existing) {
      misses += 1;
      return null;
    }
    if (!isEntryCompatible(existing)) {
      lruIndex.delete(pipelineCacheKey);
      totalBytes = Math.max(0, totalBytes - existing.byteLength);
      invalidations += 1;
      misses += 1;
      await backend.deleteEntry(toSafeOpfsFileName(pipelineCacheKey));
      return null;
    }
    const touched: OpfsPipelineCacheEntry = Object.freeze({
      ...existing,
      lastAccessedAtMs: nowMs(),
    });
    lruIndex.delete(pipelineCacheKey);
    lruIndex.set(pipelineCacheKey, touched);
    hits += 1;
    // 재로딩 후에도 LRU 순서가 유지되도록 접근 시각을 안전하게 반영(실패 시 조회는 유지)
    void backend
      .writeEntry(toSafeOpfsFileName(pipelineCacheKey), canonicalSerializeJson(touched))
      .catch(() => undefined);
    return touched;
  }

  async function set(shader: SpecializedWgslMicroShader): Promise<boolean> {
    await ensureHydrated();
    if (
      shader.shaderVersion !== safeVersion ||
      shader.adapterFingerprint !== options.adapterFingerprint
    ) {
      invalidations += 1;
      return false;
    }
    const timestamp = nowMs();
    const entry: OpfsPipelineCacheEntry = Object.freeze({
      pipelineCacheKey: shader.pipelineCacheKey,
      shaderVersion: shader.shaderVersion,
      adapterFingerprint: shader.adapterFingerprint,
      featureBitmask: shader.featureBitmask,
      sourceDigestHex: shader.sourceDigestHex,
      wgslSource: shader.wgslSource,
      eliminatedBranchCount: shader.eliminatedBranchCount,
      byteLength: shader.byteLength,
      cachedAtMs: timestamp,
      lastAccessedAtMs: timestamp,
    });
    const serialized = canonicalSerializeJson(entry);
    const persistedBytes = TEXT_ENCODER.encode(serialized).byteLength;
    if (persistedBytes > maxTotalBytes) {
      return false;
    }
    const sizedEntry: OpfsPipelineCacheEntry = Object.freeze({
      ...entry,
      byteLength: persistedBytes,
    });

    // 백엔드 쓰기가 실패하면 메모리 인덱스에도 반영하지 않아 유령 엔트리를 차단
    await backend.writeEntry(toSafeOpfsFileName(shader.pipelineCacheKey), serialized);

    const previous = lruIndex.get(shader.pipelineCacheKey);
    if (previous) {
      totalBytes = Math.max(0, totalBytes - previous.byteLength);
      lruIndex.delete(shader.pipelineCacheKey);
    }
    lruIndex.set(shader.pipelineCacheKey, sizedEntry);
    totalBytes += persistedBytes;
    await enforceBounds();
    return true;
  }

  async function remove(pipelineCacheKey: string): Promise<boolean> {
    await ensureHydrated();
    const existing = lruIndex.get(pipelineCacheKey);
    if (!existing) return false;
    lruIndex.delete(pipelineCacheKey);
    totalBytes = Math.max(0, totalBytes - existing.byteLength);
    await backend.deleteEntry(toSafeOpfsFileName(pipelineCacheKey));
    return true;
  }

  async function invalidateStale(): Promise<number> {
    await ensureHydrated();
    let removedCount = 0;
    for (const [key, entry] of [...lruIndex.entries()]) {
      if (!isEntryCompatible(entry)) {
        lruIndex.delete(key);
        totalBytes = Math.max(0, totalBytes - entry.byteLength);
        invalidations += 1;
        removedCount += 1;
        await backend.deleteEntry(toSafeOpfsFileName(key));
      }
    }
    return removedCount;
  }

  async function clear(): Promise<void> {
    await ensureHydrated();
    const keys = [...lruIndex.keys()];
    lruIndex.clear();
    totalBytes = 0;
    for (const key of keys) {
      await backend.deleteEntry(toSafeOpfsFileName(key));
    }
  }

  async function compileOrFetch(spec: WgslMicroShaderSpec): Promise<{
    readonly shader: SpecializedWgslMicroShader;
    readonly cacheHit: boolean;
  }> {
    const compiled = specializeWgslMicroShader(spec);
    const cached = await get(compiled.pipelineCacheKey);
    if (cached && cached.sourceDigestHex === compiled.sourceDigestHex) {
      return Object.freeze({ shader: compiled, cacheHit: true });
    }
    await set(compiled);
    return Object.freeze({ shader: compiled, cacheHit: false });
  }

  function getStats(): OpfsPipelineCacheStats {
    const totalLookups = hits + misses;
    const hitRatePct = totalLookups > 0 ? Math.round((hits / totalLookups) * 1000) / 10 : 0;
    return Object.freeze({
      entryCount: lruIndex.size,
      maxEntries,
      totalBytes,
      maxTotalBytes,
      hits,
      misses,
      evictions,
      invalidations,
      hitRatePct,
      shaderVersion: safeVersion,
      adapterFingerprint: options.adapterFingerprint,
    });
  }

  return {
    get,
    set,
    delete: remove,
    invalidateStale,
    clear,
    compileOrFetch,
    getStats,
  };
}
