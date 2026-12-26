import { sha256HexPortable } from "../studio-sha256";

import {
  STUDIO_BRUSH_R8_GRAIN_ASSET_LIMITS,
  normalizeStudioBrushR8TextureGrainSource,
  serializeStudioBrushR8TextureGrainSourceCanonical,
  type StudioBrushR8TextureGrainSource,
} from "./studio-brush-r8-grain-asset-contract";

import {
  applyStudioBrushTextureV1,
  studioBrushTextureIsPlainMultiplyV1,
} from "./studio-brush-texture-combine";

import { resolveStudioBrushGrainMovementAnchor } from "./studio-brush-grain-movement";
import type { NormalizedStudioBrushGrainSettings } from "./studio-brush-material-dynamics";
import type { StudioBrushTipAlphaMap } from "./studio-brush-tip-stamp";

export const STUDIO_BRUSH_R8_GRAIN_REGISTRY_DEFAULTS = Object.freeze({
  maxEntries: 32,
  maxBytes: STUDIO_BRUSH_R8_GRAIN_ASSET_LIMITS.maxDecodedByteLength,
});

export interface StudioBrushR8GrainSampleInput {
  readonly x: number;
  readonly y: number;
  readonly strokeOriginX: number;
  readonly strokeOriginY: number;
  readonly strokeSeed: number;
  readonly space: "canvas-fixed" | "stroke-fixed";
  /** CSS pixels per complete R8 texture repeat. */
  readonly scale: number;
  readonly amount: number;
  readonly contrast: number;
  readonly seed: number;
}

export interface StudioBrushR8GrainSampler {
  readonly sourceKey: string;
  readonly source: Readonly<StudioBrushR8TextureGrainSource>;
  sampleAlphaMultiplierAt(input: StudioBrushR8GrainSampleInput): number;
  /**
   * Optional contrasted pattern value (0..1) before any amount/depth is applied — the input the
   * texture combine module consumes. Optional so hand-written test samplers keep compiling;
   * texture composition fails closed (null) when a sampler cannot provide it.
   */
  samplePatternValueAt?(input: StudioBrushR8GrainSampleInput): number;
}

export interface StudioBrushR8GrainHydrationReceipt {
  readonly sourceKey: string;
  readonly assetId: string;
  readonly encodedSha256: string;
  readonly decodedSha256: string;
  readonly decodedByteLength: number;
  readonly cached: boolean;
}

export type StudioBrushR8GrainHydrationResult =
  | Readonly<{
      status: "ready";
      receipt: Readonly<StudioBrushR8GrainHydrationReceipt>;
    }>
  | Readonly<{
      status: "rejected";
      reason:
        | "invalid-source"
        | "invalid-decoded-bytes"
        | "decoded-dimension-mismatch"
        | "decoded-hash-mismatch"
        | "registry-budget";
    }>;

export interface StudioBrushR8GrainRegistryOptions {
  readonly maxEntries?: number;
  readonly maxBytes?: number;
}

export interface StudioBrushR8GrainRegistryStats {
  readonly entries: number;
  readonly bytes: number;
  readonly maxEntries: number;
  readonly maxBytes: number;
  readonly hits: number;
  readonly misses: number;
  readonly hydrations: number;
  readonly evictions: number;
}

/**
 * Structured-clone/transfer boundary for worker renderers. `decodedBytes` is always a private
 * copy; transferring or mutating it cannot detach or corrupt the realm-local registry entry.
 */
export interface StudioBrushR8GrainTransferSnapshotEntry {
  readonly sourceKey: string;
  readonly source: Readonly<StudioBrushR8TextureGrainSource>;
  readonly decodedBytes: Uint8Array;
}

export interface StudioBrushR8GrainTransferSnapshot {
  readonly entries: readonly Readonly<StudioBrushR8GrainTransferSnapshotEntry>[];
  readonly totalDecodedBytes: number;
}

interface StudioBrushR8GrainRegistryEntry {
  readonly sourceKey: string;
  readonly source: Readonly<StudioBrushR8TextureGrainSource>;
  readonly bytes: Uint8Array;
  readonly sampler: Readonly<StudioBrushR8GrainSampler>;
}

export interface StudioBrushR8TipPaperCompositionInput {
  readonly tip: StudioBrushTipAlphaMap;
  readonly sampler: StudioBrushR8GrainSampler;
  readonly grain: NormalizedStudioBrushGrainSettings;
  readonly centerX: number;
  readonly centerY: number;
  readonly radiusX: number;
  readonly radiusY: number;
  readonly angleRadians: number;
  readonly strokeOriginX: number;
  readonly strokeOriginY: number;
  readonly strokeSeed: number;
  /** Dab ordinal for texture depth jitter. Ignored without a grain texture section. */
  readonly dabIndex?: number;
  /** 지우개 획이면 질감 반전 설정이 패턴을 뒤집는다. */
  readonly erasing?: boolean;
}

const UINT32_RANGE = 0x1_0000_0000;
const MAX_REGISTRY_ENTRIES = 256;
const MAX_REGISTRY_BYTES = 256 * 1_024 * 1_024;
const REVISION_CACHE_LIMIT = 256;
const TEXT_ENCODER = new TextEncoder();
const R8_SAMPLER_BUFFERS = new WeakMap<StudioBrushR8GrainSampler, { readonly bytes: Uint8Array; readonly width: number; readonly height: number }>();
const CANONICAL_SOURCE_KEY_CACHE = new WeakMap<object, string>();
const JSON_OBJECT_CACHE = new WeakMap<object, string>();
const DEEP_FROZEN_CACHE = new WeakMap<object, true>();
const COMPOSITION_REVISION_CACHE = new Map<string, string>();
function isDeeplyFrozenInternal(value: unknown, seen: Set<object>): boolean {
  if (typeof value !== "object" || value === null) return true;
  if (DEEP_FROZEN_CACHE.has(value) || seen.has(value)) return true;
  if (!Object.isFrozen(value) || ArrayBuffer.isView(value) || value instanceof Date || value instanceof RegExp || value instanceof Map || value instanceof Set) return false;
  seen.add(value);
  for (const key of Reflect.ownKeys(value)) {
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if (!desc || !("value" in desc) || !isDeeplyFrozenInternal(desc.value, seen)) return false;
  }
  return true;
}
export function isStudioValueDeeplyFrozen(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return true;
  if (DEEP_FROZEN_CACHE.has(value)) return true;
  if (!Object.isFrozen(value)) return false;
  const seen = new Set<object>();
  if (!isDeeplyFrozenInternal(value, seen)) return false;
  for (const obj of seen) DEEP_FROZEN_CACHE.set(obj, true);
  return true;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

function finiteNumber(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

/** 시드와 소금으로 정하는 0..1 값. 질감이 시작하는 자리(위상)를 정한다. */
export function mixedUnit(seed: number, salt: number): number {
  let value = ((Math.trunc(seed) >>> 0) ^ salt) >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb_352d);
  value ^= value >>> 15;
  value = Math.imul(value, 0x846c_a68b);
  value ^= value >>> 16;
  return (value >>> 0) / UINT32_RANGE;
}

function safeRegistryLimit(
  value: number | undefined,
  fallback: number,
  maximum: number,
): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? Math.min(value, maximum)
    : fallback;
}

function canonicalSourceKey(source: unknown): string | null {
  if (typeof source !== "object" || source === null || !isStudioValueDeeplyFrozen(source)) return serializeStudioBrushR8TextureGrainSourceCanonical(source);
  const cached = CANONICAL_SOURCE_KEY_CACHE.get(source);
  if (cached !== undefined) return cached;
  const key = serializeStudioBrushR8TextureGrainSourceCanonical(source);
  if (key !== null) CANONICAL_SOURCE_KEY_CACHE.set(source, key);
  return key;
}
function exactUint8Copy(value: unknown): Uint8Array | null {
  if (!(value instanceof Uint8Array) || Object.getPrototypeOf(value) !== Uint8Array.prototype) return null;
  if (typeof SharedArrayBuffer !== "undefined" && value.buffer instanceof SharedArrayBuffer) return null;
  try { const copy = new Uint8Array(value.byteLength); copy.set(value); return copy; } catch { return null; }
}
function sampleRepeatedBilinearR8(bytes: Uint8Array, width: number, height: number, u: number, v: number): number {
  const texelX = positiveModulo(u, 1) * width - 0.5, texelY = positiveModulo(v, 1) * height - 0.5;
  const x0 = Math.floor(texelX), y0 = Math.floor(texelY), tx = texelX - x0, ty = texelY - y0;
  const wx0 = positiveModulo(x0, width), wy0 = positiveModulo(y0, height);
  const wx1 = (wx0 + 1) % width, wy1 = (wy0 + 1) % height;
  const r0 = wy0 * width, r1 = wy1 * width;
  const topLeft = bytes[r0 + wx0]! / 255, bottomLeft = bytes[r1 + wx0]! / 255;
  const top = topLeft + (bytes[r0 + wx1]! / 255 - topLeft) * tx;
  const bottom = bottomLeft + (bytes[r1 + wx1]! / 255 - bottomLeft) * tx;
  return top + (bottom - top) * ty;
}
function createSampler(sourceKey: string, source: Readonly<StudioBrushR8TextureGrainSource>, bytes: Uint8Array): Readonly<StudioBrushR8GrainSampler> {
  const { width, height } = source.asset;
  const contrastedPatternAt = (input: StudioBrushR8GrainSampleInput): number | null => {
    if (!Number.isFinite(input.x) || !Number.isFinite(input.y) || !Number.isFinite(input.scale) || input.scale <= 0) return null;
    const contrast = clamp01(finiteNumber(input.contrast, 0));
    const anchorX = input.space === "stroke-fixed" ? finiteNumber(input.strokeOriginX, 0) : 0;
    const anchorY = input.space === "stroke-fixed" ? finiteNumber(input.strokeOriginY, 0) : 0;
    const phaseSeed = ((Math.trunc(finiteNumber(input.strokeSeed, 1)) >>> 0) ^ (Math.trunc(finiteNumber(input.seed, 1)) >>> 0)) >>> 0;
    const sampled = sampleRepeatedBilinearR8(bytes, width, height, (input.x - anchorX) / input.scale + mixedUnit(phaseSeed, 0x9e37_79b9), (input.y - anchorY) / input.scale + mixedUnit(phaseSeed, 0x243f_6a88));
    return clamp01((sampled - 0.5) * (1 + contrast * 4) + 0.5);
  };
  const sampler = Object.freeze({
    sourceKey, source,
    sampleAlphaMultiplierAt(input: StudioBrushR8GrainSampleInput): number {
      const amount = clamp01(finiteNumber(input.amount, 0));
      if (amount <= 0) return 1;
      const contrasted = contrastedPatternAt(input);
      return contrasted === null ? 1 : clamp01(1 - amount * (1 - contrasted));
    },
    samplePatternValueAt(input: StudioBrushR8GrainSampleInput): number { return contrastedPatternAt(input) ?? 1; },
  });
  R8_SAMPLER_BUFFERS.set(sampler, { bytes, width, height });
  return sampler;
}
function tipMapHeaderIsValid(map: StudioBrushTipAlphaMap): boolean {
  return Number.isSafeInteger(map.size) && map.size > 0 && map.alphas instanceof Float32Array && map.alphas.length === map.size * map.size;
}
function cachedObjectJson(value: object): string {
  if (!isStudioValueDeeplyFrozen(value)) return JSON.stringify(value);
  const cached = JSON_OBJECT_CACHE.get(value);
  if (cached !== undefined) return cached;
  const serialized = JSON.stringify(value);
  JSON_OBJECT_CACHE.set(value, serialized);
  return serialized;
}
function tipContentIdentity(map: StudioBrushTipAlphaMap): string {
  if (typeof map.revision === "string" || typeof map.revision === "number") return `${typeof map.revision}:${String(map.revision)}`;
  const bytes = new Uint8Array(map.alphas.length);
  for (let index = 0; index < map.alphas.length; index += 1) bytes[index] = Math.round(clamp01(map.alphas[index]!) * 255);
  return `sha256:${sha256HexPortable(bytes)}`;
}
function compositionRevision(input: StudioBrushR8TipPaperCompositionInput): string {
  const { grain } = input, tipId = tipContentIdentity(input.tip), sourceKey = input.sampler.sourceKey;
  const movementKey = grain.movement ? String(grain.movement) : "";
  const textureKey = grain.texture ? cachedObjectJson(grain.texture) : "";
  const memoKey = `${tipId.length}:${tipId}|${sourceKey.length}:${sourceKey}|${grain.space}|${grain.scale}|${grain.amount}|${grain.contrast}|${grain.seed}|${movementKey.length}:${movementKey}|${input.centerX}|${input.centerY}|${input.radiusX}|${input.radiusY}|${input.angleRadians}|${input.strokeOriginX}|${input.strokeOriginY}|${input.strokeSeed}|${textureKey.length}:${textureKey}|${input.erasing ? 1 : 0}`;
  const cached = COMPOSITION_REVISION_CACHE.get(memoKey);
  if (cached !== undefined) { COMPOSITION_REVISION_CACHE.delete(memoKey); COMPOSITION_REVISION_CACHE.set(memoKey, cached); return cached; }
  const canonical = JSON.stringify({
    version: 1, tip: tipId, source: input.sampler.sourceKey, space: grain.space, scale: grain.scale, amount: grain.amount,
    contrast: grain.contrast, seed: grain.seed, ...(grain.movement ? { movement: grain.movement } : {}),
    centerX: input.centerX, centerY: input.centerY, radiusX: input.radiusX, radiusY: input.radiusY,
    angleRadians: input.angleRadians, strokeOriginX: input.strokeOriginX, strokeOriginY: input.strokeOriginY, strokeSeed: input.strokeSeed,
    ...(grain.texture ? { texture: grain.texture } : {}), ...(input.erasing ? { erasing: true } : {}),
  });
  const revision = `r8-tip-paper-v1:sha256:${sha256HexPortable(TEXT_ENCODER.encode(canonical))}`;
  if (COMPOSITION_REVISION_CACHE.size >= REVISION_CACHE_LIMIT) COMPOSITION_REVISION_CACHE.delete(COMPOSITION_REVISION_CACHE.keys().next().value!);
  COMPOSITION_REVISION_CACHE.set(memoKey, revision);
  return revision;
}

/**
 * Multiplies a tip alpha map by verified paper samples in document space. The resulting immutable
 * revision is shared by live, committed and SVG consumers of the coverage mark plan.
 */
export function composeStudioBrushR8TipPaperAlphaMap(
  input: StudioBrushR8TipPaperCompositionInput,
): StudioBrushTipAlphaMap | null {
  const { grain, sampler, tip } = input;
  const sourceMatches = (grain.source === sampler.source && isStudioValueDeeplyFrozen(sampler.source))
    || canonicalSourceKey(grain.source) === sampler.sourceKey;
  if (
    !tipMapHeaderIsValid(tip)
    || !grain.source
    || (grain.texture !== undefined && !sampler.samplePatternValueAt)
    || !sourceMatches
    || !Number.isFinite(input.centerX)
    || !Number.isFinite(input.centerY)
    || !Number.isFinite(input.radiusX)
    || !Number.isFinite(input.radiusY)
    || input.radiusX <= 0
    || input.radiusY <= 0
    || !Number.isFinite(input.angleRadians)
  ) {
    return null;
  }
  const size = tip.size;
  const srcAlphas = tip.alphas;
  const alphas = new Float32Array(srcAlphas.length);
  const cosine = Math.cos(input.angleRadians);
  const sine = Math.sin(input.angleRadians);
  // Grain Movement: rolling grain rides this dab, so the paper anchor slides toward its centre.
  const anchor = resolveStudioBrushGrainMovementAnchor(
    grain, input.centerX, input.centerY, input.strokeOriginX, input.strokeOriginY,
  );
  const anchorX = anchor.space === "stroke-fixed" ? finiteNumber(anchor.strokeOriginX ?? 0, 0) : 0;
  const anchorY = anchor.space === "stroke-fixed" ? finiteNumber(anchor.strokeOriginY ?? 0, 0) : 0;
  const texture = grain.texture && !(studioBrushTextureIsPlainMultiplyV1(grain.texture) && grain.texture.depth === grain.amount)
    ? grain.texture : null;
  const erasing = input.erasing === true;
  const dabIndex = input.dabIndex ?? 0;
  const strokeSeed = input.strokeSeed;
  const direct = R8_SAMPLER_BUFFERS.get(sampler);
  const canSampleDirect = direct !== undefined && Number.isFinite(grain.scale) && grain.scale > 0;
  const amount = clamp01(finiteNumber(grain.amount, 0));
  const contrastGain = 1 + clamp01(finiteNumber(grain.contrast, 0)) * 4;
  const phaseSeed = ((Math.trunc(finiteNumber(strokeSeed, 1)) >>> 0) ^ (Math.trunc(finiteNumber(grain.seed, 1)) >>> 0)) >>> 0;
  const phaseX = canSampleDirect ? mixedUnit(phaseSeed, 0x9e37_79b9) : 0;
  const phaseY = canSampleDirect ? mixedUnit(phaseSeed, 0x243f_6a88) : 0;
  const reusableSample: { -readonly [K in keyof StudioBrushR8GrainSampleInput]: StudioBrushR8GrainSampleInput[K] } = {
    x: 0, y: 0, strokeOriginX: anchor.strokeOriginX ?? 0, strokeOriginY: anchor.strokeOriginY ?? 0,
    strokeSeed, space: anchor.space, scale: grain.scale, amount: grain.amount, contrast: grain.contrast, seed: grain.seed,
  };
  const invSize = 2 / size;
  const radiusX = input.radiusX, radiusY = input.radiusY, centerX = input.centerX, centerY = input.centerY;
  for (let y = 0; y < size; y += 1) {
    const localY = ((y + 0.5) * invSize - 1) * radiusY;
    const rowOff = y * size;
    const rowBaseX = centerX - localY * sine;
    const rowBaseY = centerY + localY * cosine;
    for (let x = 0; x < size; x += 1) {
      const index = rowOff + x;
      const rawAlpha = srcAlphas[index]!;
      if (!Number.isFinite(rawAlpha)) return null;
      if (rawAlpha <= 0) continue;
      const tipAlpha = rawAlpha >= 1 ? 1 : rawAlpha;
      const localX = ((x + 0.5) * invSize - 1) * radiusX;
      const worldX = rowBaseX + localX * cosine;
      const worldY = rowBaseY + localX * sine;
      if (canSampleDirect) {
        if (!texture && amount <= 0) {
          alphas[index] = tipAlpha;
          continue;
        }
        const sampled = Number.isFinite(worldX) && Number.isFinite(worldY)
          ? sampleRepeatedBilinearR8(direct.bytes, direct.width, direct.height, (worldX - anchorX) / grain.scale + phaseX, (worldY - anchorY) / grain.scale + phaseY)
          : null;
        const contrasted = sampled === null ? 1 : clamp01((sampled - 0.5) * contrastGain + 0.5);
        alphas[index] = texture
          ? applyStudioBrushTextureV1(texture, tipAlpha, contrasted, strokeSeed, dabIndex, null, erasing)
          : tipAlpha * (sampled === null ? 1 : clamp01(1 - amount * (1 - contrasted)));
      } else {
        reusableSample.x = worldX;
        reusableSample.y = worldY;
        alphas[index] = texture
          ? applyStudioBrushTextureV1(texture, tipAlpha, sampler.samplePatternValueAt!(reusableSample), strokeSeed, dabIndex, null, erasing)
          : tipAlpha * sampler.sampleAlphaMultiplierAt(reusableSample);
      }
    }
  }
  return {
    size,
    alphas,
    shape: tip.shape,
    softness: tip.softness,
    custom: true,
    revision: compositionRevision(input),
  };
}

/**
 * Realm-local verified decoded-R8 cache. Hydration owns a private byte copy; lookups expose only a
 * sampler closure, never the backing bytes or a mutable view.
 */
export class StudioBrushR8GrainRegistry {
  private readonly entries = new Map<string, StudioBrushR8GrainRegistryEntry>();
  private readonly maxEntries: number;
  private readonly maxBytes: number;
  private byteLength = 0;
  private hits = 0;
  private misses = 0;
  private hydrations = 0;
  private evictions = 0;

  constructor(options: StudioBrushR8GrainRegistryOptions = {}) {
    this.maxEntries = safeRegistryLimit(
      options.maxEntries,
      STUDIO_BRUSH_R8_GRAIN_REGISTRY_DEFAULTS.maxEntries,
      MAX_REGISTRY_ENTRIES,
    );
    this.maxBytes = safeRegistryLimit(
      options.maxBytes,
      STUDIO_BRUSH_R8_GRAIN_REGISTRY_DEFAULTS.maxBytes,
      MAX_REGISTRY_BYTES,
    );
  }

  hydrate(
    sourceValue: unknown,
    decodedBytesValue: unknown,
  ): StudioBrushR8GrainHydrationResult {
    const source = normalizeStudioBrushR8TextureGrainSource(sourceValue);
    const sourceKey = source ? canonicalSourceKey(source) : null;
    if (!source || !sourceKey) {
      return { status: "rejected", reason: "invalid-source" };
    }
    const decodedBytes = exactUint8Copy(decodedBytesValue);
    if (!decodedBytes) {
      return { status: "rejected", reason: "invalid-decoded-bytes" };
    }
    if (decodedBytes.byteLength !== source.asset.width * source.asset.height) {
      decodedBytes.fill(0);
      return { status: "rejected", reason: "decoded-dimension-mismatch" };
    }
    if (decodedBytes.byteLength > this.maxBytes) {
      decodedBytes.fill(0);
      return { status: "rejected", reason: "registry-budget" };
    }
    const decodedSha256 = `sha256:${sha256HexPortable(decodedBytes)}`;
    if (decodedSha256 !== source.asset.decodedSha256) {
      decodedBytes.fill(0);
      return { status: "rejected", reason: "decoded-hash-mismatch" };
    }

    const existing = this.entries.get(sourceKey);
    if (existing) {
      decodedBytes.fill(0);
      this.touch(existing);
      return {
        status: "ready",
        receipt: this.receipt(existing, true),
      };
    }

    const entry: StudioBrushR8GrainRegistryEntry = {
      sourceKey,
      source,
      bytes: decodedBytes,
      sampler: createSampler(sourceKey, source, decodedBytes),
    };
    this.entries.set(sourceKey, entry);
    this.byteLength += decodedBytes.byteLength;
    this.hydrations += 1;
    this.evictToBudget();
    if (!this.entries.has(sourceKey)) {
      return { status: "rejected", reason: "registry-budget" };
    }
    return {
      status: "ready",
      receipt: this.receipt(entry, false),
    };
  }

  resolve(sourceValue: unknown): Readonly<StudioBrushR8GrainSampler> | null {
    const sourceKey = canonicalSourceKey(sourceValue);
    if (!sourceKey) {
      this.misses += 1;
      return null;
    }
    const entry = this.entries.get(sourceKey);
    if (!entry) {
      this.misses += 1;
      return null;
    }
    this.hits += 1;
    this.touch(entry);
    return entry.sampler;
  }

  snapshotForTransfer(
    sourceValue: unknown,
  ): Readonly<StudioBrushR8GrainTransferSnapshotEntry> | null {
    const sourceKey = canonicalSourceKey(sourceValue);
    if (!sourceKey) return null;
    const entry = this.entries.get(sourceKey);
    if (!entry) return null;
    const decodedBytes = new Uint8Array(entry.bytes.byteLength);
    decodedBytes.set(entry.bytes);
    return Object.freeze({
      sourceKey,
      source: entry.source,
      decodedBytes,
    });
  }

  snapshotManyForTransfer(
    sourceValues: readonly unknown[],
  ): Readonly<StudioBrushR8GrainTransferSnapshot> {
    const entries: Readonly<StudioBrushR8GrainTransferSnapshotEntry>[] = [];
    const seen = new Set<string>();
    let totalDecodedBytes = 0;
    for (const sourceValue of sourceValues) {
      const sourceKey = canonicalSourceKey(sourceValue);
      if (!sourceKey || seen.has(sourceKey)) continue;
      seen.add(sourceKey);
      const entry = this.entries.get(sourceKey);
      if (!entry) continue;
      const nextTotal = totalDecodedBytes + entry.bytes.byteLength;
      // The registry itself is bounded, but keep this worker boundary fail-closed if its internal
      // accounting is ever changed independently.
      if (!Number.isSafeInteger(nextTotal) || nextTotal > this.maxBytes) break;
      const decodedBytes = new Uint8Array(entry.bytes.byteLength);
      decodedBytes.set(entry.bytes);
      entries.push(Object.freeze({
        sourceKey,
        source: entry.source,
        decodedBytes,
      }));
      totalDecodedBytes = nextTotal;
    }
    return Object.freeze({
      entries: Object.freeze(entries),
      totalDecodedBytes,
    });
  }

  release(sourceValue: unknown): boolean {
    const sourceKey = canonicalSourceKey(sourceValue);
    if (!sourceKey) return false;
    const entry = this.entries.get(sourceKey);
    if (!entry) return false;
    this.deleteEntry(entry);
    return true;
  }

  reset(): void {
    for (const entry of this.entries.values()) entry.bytes.fill(0);
    this.entries.clear();
    this.byteLength = 0;
    this.hits = 0;
    this.misses = 0;
    this.hydrations = 0;
    this.evictions = 0;
  }

  stats(): Readonly<StudioBrushR8GrainRegistryStats> {
    return Object.freeze({
      entries: this.entries.size,
      bytes: this.byteLength,
      maxEntries: this.maxEntries,
      maxBytes: this.maxBytes,
      hits: this.hits,
      misses: this.misses,
      hydrations: this.hydrations,
      evictions: this.evictions,
    });
  }

  private touch(entry: StudioBrushR8GrainRegistryEntry): void {
    this.entries.delete(entry.sourceKey);
    this.entries.set(entry.sourceKey, entry);
  }

  private deleteEntry(entry: StudioBrushR8GrainRegistryEntry): void {
    if (this.entries.get(entry.sourceKey) !== entry) return;
    this.entries.delete(entry.sourceKey);
    this.byteLength = Math.max(0, this.byteLength - entry.bytes.byteLength);
    entry.bytes.fill(0);
  }

  private evictToBudget(): void {
    while (
      this.entries.size > this.maxEntries
      || this.byteLength > this.maxBytes
    ) {
      const oldest = this.entries.values().next().value as
        | StudioBrushR8GrainRegistryEntry
        | undefined;
      if (!oldest) break;
      this.deleteEntry(oldest);
      this.evictions += 1;
    }
  }

  private receipt(
    entry: StudioBrushR8GrainRegistryEntry,
    cached: boolean,
  ): Readonly<StudioBrushR8GrainHydrationReceipt> {
    return Object.freeze({
      sourceKey: entry.sourceKey,
      assetId: entry.source.asset.assetId,
      encodedSha256: entry.source.asset.encodedSha256,
      decodedSha256: entry.source.asset.decodedSha256,
      decodedByteLength: entry.bytes.byteLength,
      cached,
    });
  }
}

const sharedStudioBrushR8GrainRegistry = new StudioBrushR8GrainRegistry();

export function hydrateStudioBrushR8GrainAsset(
  source: unknown,
  decodedBytes: unknown,
): StudioBrushR8GrainHydrationResult {
  return sharedStudioBrushR8GrainRegistry.hydrate(source, decodedBytes);
}

export function resolveStudioBrushR8GrainSampler(
  source: unknown,
): Readonly<StudioBrushR8GrainSampler> | null {
  return sharedStudioBrushR8GrainRegistry.resolve(source);
}

export function snapshotStudioBrushR8GrainAssetForTransfer(
  source: unknown,
): Readonly<StudioBrushR8GrainTransferSnapshotEntry> | null {
  return sharedStudioBrushR8GrainRegistry.snapshotForTransfer(source);
}

export function snapshotStudioBrushR8GrainAssetsForTransfer(
  sources: readonly unknown[],
): Readonly<StudioBrushR8GrainTransferSnapshot> {
  return sharedStudioBrushR8GrainRegistry.snapshotManyForTransfer(sources);
}

export function releaseStudioBrushR8GrainAsset(source: unknown): boolean {
  return sharedStudioBrushR8GrainRegistry.release(source);
}

export function resetStudioBrushR8GrainRegistry(): void {
  sharedStudioBrushR8GrainRegistry.reset();
}

export function studioBrushR8GrainRegistryStats(): Readonly<StudioBrushR8GrainRegistryStats> {
  return sharedStudioBrushR8GrainRegistry.stats();
}
