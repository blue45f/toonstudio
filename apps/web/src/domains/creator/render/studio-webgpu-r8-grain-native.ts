import type { StudioBrushR8TextureGrainSource } from "../brush/studio-brush-r8-grain-asset-contract";
import {
  snapshotStudioBrushR8GrainAssetForTransfer,
  type StudioBrushR8GrainTransferSnapshotEntry,
} from "../brush/studio-brush-r8-grain-runtime";
import { sha256HexPortable } from "../studio-sha256";
import {
  STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS,
  STUDIO_WEBGPU_R8_GRAIN_NATIVE_REVISION,
  align,
  boundedNonNegativeInteger,
  boundedPositiveInteger,
  canonicalSourceKey,
  exactPrivateBytes,
  packStudioWebGpuR8GrainNativeUniform,
  planStudioWebGpuR8GrainNative,
  positiveSafeInteger,
  sampleStudioWebGpuR8GrainNativeCpu,
  studioWebGpuR8GrainDabCenterUv,
  studioWebGpuR8GrainNativeWgsl,
  type StudioWebGpuR8GrainNativeInput,
  type StudioWebGpuR8GrainNativeParameters,
  type StudioWebGpuR8GrainNativePlan,
  type StudioWebGpuR8GrainNativePlanResult,
  type StudioWebGpuR8GrainWgslBindings,
} from "./studio-webgpu-r8-grain-shader";

export {
  STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS,
  STUDIO_WEBGPU_R8_GRAIN_NATIVE_REVISION,
  packStudioWebGpuR8GrainNativeUniform,
  planStudioWebGpuR8GrainNative,
  sampleStudioWebGpuR8GrainNativeCpu,
  studioWebGpuR8GrainDabCenterUv,
  studioWebGpuR8GrainNativeWgsl,
  type StudioWebGpuR8GrainNativeInput,
  type StudioWebGpuR8GrainNativeParameters,
  type StudioWebGpuR8GrainNativePlan,
  type StudioWebGpuR8GrainNativePlanResult,
  type StudioWebGpuR8GrainWgslBindings,
};

/**
 * Exact native WebGPU bridge for the durable R8 paper-grain contract.
 *
 * This module deliberately does not accept URLs, encoded images, callbacks, or an already-created
 * GPUTexture. Its only binary authority is a private snapshot from the verified decoded-R8
 * registry. A caller therefore cannot bypass the encoded/decoded asset identity by supplying a
 * convenient remote texture.
 */
const GPU_TEXTURE_COPY_DST = 0x02;
const GPU_TEXTURE_BINDING = 0x04;

export interface StudioWebGpuR8GrainTextureLease {
  readonly kind: "studio-webgpu-r8-grain-texture-lease";
  readonly revision: typeof STUDIO_WEBGPU_R8_GRAIN_NATIVE_REVISION;
  readonly sourceKey: string;
  readonly source: Readonly<StudioBrushR8TextureGrainSource>;
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly sampler: GPUSampler;
  readonly width: number;
  readonly height: number;
  readonly channel: "alpha" | "luminance";
  readonly format: "r8unorm";
  readonly parameters: Readonly<StudioWebGpuR8GrainNativeParameters>;
  /** A fresh 32-byte uniform payload on every call; consumers may transfer or mutate it safely. */
  createUniformData(): Float32Array;
  /** Idempotent. An unreleased lease pins its texture against LRU eviction. */
  release(): void;
}

export interface StudioWebGpuR8GrainTextureCacheOptions {
  readonly device: GPUDevice;
  readonly maxEntries?: number;
  readonly maxTextureDimension2D?: number;
  readonly maxTextureByteLength?: number;
  readonly maxResidentBytes?: number;
  readonly maxStagingBytes?: number;
  readonly snapshotForTransfer?: (
    source: unknown,
  ) => Readonly<StudioBrushR8GrainTransferSnapshotEntry> | null;
  readonly onDeviceLost?: (info: GPUDeviceLostInfo) => void;
}

export interface StudioWebGpuR8GrainTextureCacheStats {
  readonly entries: number;
  readonly residentBytes: number;
  readonly maxEntries: number;
  readonly maxResidentBytes: number;
  readonly uploads: number;
  readonly hits: number;
  readonly misses: number;
  readonly evictions: number;
  readonly activeLeases: number;
  readonly disposed: boolean;
  readonly deviceLost: boolean;
}

export type StudioWebGpuR8GrainTextureAcquireResult =
  | Readonly<{ status: "ready"; lease: Readonly<StudioWebGpuR8GrainTextureLease> }>
  | Readonly<{ status: "inactive" }>
  | Readonly<{
      status: "rejected";
      reason:
        | "invalid-input"
        | "invalid-source"
        | "coordinate-budget"
        | "asset-not-hydrated"
        | "snapshot-invalid"
        | "snapshot-identity-mismatch"
        | "decoded-byte-length-mismatch"
        | "decoded-hash-mismatch"
        | "texture-dimension-budget"
        | "texture-byte-budget"
        | "staging-budget"
        | "resident-budget"
        | "texture-upload-failed";
    }>
  | Readonly<{ status: "device-lost" }>
  | Readonly<{ status: "disposed" }>;

export interface StudioWebGpuR8GrainTextureAcquireOptions {
  /**
   * Request-scoped share of the cache's resident budget. A host runtime uses this to combine
   * generic tip assets and durable grain textures under one total ceiling.
   */
  readonly maxResidentBytes?: number;
}

interface CachedTexture {
  readonly sourceKey: string;
  readonly source: Readonly<StudioBrushR8TextureGrainSource>;
  readonly texture: GPUTexture;
  readonly view: GPUTextureView;
  readonly width: number;
  readonly height: number;
  readonly channel: "alpha" | "luminance";
  readonly residentBytes: number;
  activeLeases: number;
}

interface NormalizedCacheOptions {
  readonly maxEntries: number;
  readonly maxTextureDimension2D: number;
  readonly maxTextureByteLength: number;
  readonly maxResidentBytes: number;
  readonly maxStagingBytes: number;
}

function safeDestroy(texture: GPUTexture | null | undefined): void {
  try {
    texture?.destroy();
  } catch {
    // Device-loss and implementation-specific double-destroy errors are non-authoritative.
  }
}

function validateSnapshot(
  plan: Readonly<StudioWebGpuR8GrainNativePlan>,
  snapshot: Readonly<StudioBrushR8GrainTransferSnapshotEntry>,
): StudioWebGpuR8GrainTextureAcquireResult | Readonly<{
  status: "validated";
  decodedBytes: Uint8Array;
}> {
  if (
    typeof snapshot !== "object"
    || snapshot === null
    || typeof snapshot.sourceKey !== "string"
    || !exactPrivateBytes(snapshot.decodedBytes)
  ) {
    return Object.freeze({ status: "rejected", reason: "snapshot-invalid" });
  }
  const snapshotKey = canonicalSourceKey(snapshot.source);
  if (
    snapshot.sourceKey !== plan.sourceKey
    || snapshotKey !== plan.sourceKey
  ) {
    return Object.freeze({
      status: "rejected",
      reason: "snapshot-identity-mismatch",
    });
  }
  const expectedByteLength = plan.source.asset.width * plan.source.asset.height;
  if (
    !Number.isSafeInteger(expectedByteLength)
    || snapshot.decodedBytes.byteLength !== expectedByteLength
  ) {
    return Object.freeze({
      status: "rejected",
      reason: "decoded-byte-length-mismatch",
    });
  }
  const digest = `sha256:${sha256HexPortable(snapshot.decodedBytes)}`;
  if (digest !== plan.source.asset.decodedSha256) {
    return Object.freeze({ status: "rejected", reason: "decoded-hash-mismatch" });
  }
  return Object.freeze({ status: "validated", decodedBytes: snapshot.decodedBytes });
}

/**
 * Device-local R8 texture cache. Resident resources are content-addressed by the complete durable
 * source JSON, not by assetId or URL. Active leases are pinned; if the budget cannot be met without
 * destroying an active texture, acquisition fails closed.
 */
export class StudioWebGpuR8GrainTextureCache {
  readonly #device: GPUDevice;
  readonly #sampler: GPUSampler;
  readonly #options: Readonly<NormalizedCacheOptions>;
  readonly #snapshotForTransfer: (
    source: unknown,
  ) => Readonly<StudioBrushR8GrainTransferSnapshotEntry> | null;
  readonly #entries = new Map<string, CachedTexture>();
  #residentBytes = 0;
  #uploads = 0;
  #hits = 0;
  #misses = 0;
  #evictions = 0;
  #disposed = false;
  #deviceLost = false;

  public constructor(options: StudioWebGpuR8GrainTextureCacheOptions) {
    if (!options || typeof options !== "object" || !options.device) {
      throw new TypeError("A GPUDevice is required");
    }
    this.#device = options.device;
    const reportedMaximum = Number(options.device.limits?.maxTextureDimension2D);
    const deviceMaximum = positiveSafeInteger(reportedMaximum)
      ? reportedMaximum
      : STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS.maxTextureDimension2D;
    this.#options = Object.freeze({
      maxEntries: boundedNonNegativeInteger(
        options.maxEntries,
        STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS.maxEntries,
        256,
      ),
      maxTextureDimension2D: boundedPositiveInteger(
        options.maxTextureDimension2D,
        Math.min(
          deviceMaximum,
          STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS.maxTextureDimension2D,
        ),
        Math.min(
          deviceMaximum,
          STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS.maxTextureDimension2D,
        ),
      ),
      maxTextureByteLength: boundedNonNegativeInteger(
        options.maxTextureByteLength,
        STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS.maxTextureByteLength,
        STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS.maxTextureByteLength,
      ),
      maxResidentBytes: boundedNonNegativeInteger(
        options.maxResidentBytes,
        STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS.maxResidentBytes,
        512 * 1_024 * 1_024,
      ),
      maxStagingBytes: boundedNonNegativeInteger(
        options.maxStagingBytes,
        STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS.maxStagingBytes,
        512 * 1_024 * 1_024,
      ),
    });
    this.#snapshotForTransfer =
      options.snapshotForTransfer ?? snapshotStudioBrushR8GrainAssetForTransfer;
    this.#sampler = this.#device.createSampler({
      label: "Studio verified R8 paper repeat-bilinear sampler",
      addressModeU: "repeat",
      addressModeV: "repeat",
      magFilter: "linear",
      minFilter: "linear",
      mipmapFilter: "nearest",
    });
    void this.#device.lost.then((info) => {
      if (this.#disposed) return;
      this.#deviceLost = true;
      this.#destroyAll();
      options.onDeviceLost?.(info);
    });
  }

  public acquire(
    input: unknown,
    options: StudioWebGpuR8GrainTextureAcquireOptions = {},
  ): StudioWebGpuR8GrainTextureAcquireResult {
    if (this.#disposed) return Object.freeze({ status: "disposed" });
    if (this.#deviceLost) return Object.freeze({ status: "device-lost" });
    const planned = planStudioWebGpuR8GrainNative(input);
    if (planned.status !== "ready") return planned;
    const { plan } = planned;
    if (
      options.maxResidentBytes !== undefined
      && (
        !Number.isSafeInteger(options.maxResidentBytes)
        || options.maxResidentBytes < 0
      )
    ) {
      return Object.freeze({ status: "rejected", reason: "resident-budget" });
    }
    const effectiveResidentBudget = options.maxResidentBytes === undefined
      ? this.#options.maxResidentBytes
      : Math.min(options.maxResidentBytes, this.#options.maxResidentBytes);
    const existing = this.#entries.get(plan.sourceKey);
    if (existing) {
      if (
        existing.residentBytes > effectiveResidentBudget
        || !this.#evictFor(0, effectiveResidentBudget, existing.sourceKey)
      ) {
        return Object.freeze({ status: "rejected", reason: "resident-budget" });
      }
      this.#hits += 1;
      this.#touch(existing);
      return Object.freeze({ status: "ready", lease: this.#lease(existing, plan) });
    }
    this.#misses += 1;

    let snapshot: Readonly<StudioBrushR8GrainTransferSnapshotEntry> | null;
    try {
      snapshot = this.#snapshotForTransfer(plan.source);
    } catch {
      snapshot = null;
    }
    if (!snapshot) {
      return Object.freeze({ status: "rejected", reason: "asset-not-hydrated" });
    }
    let decodedBytes: Uint8Array | null = exactPrivateBytes(snapshot.decodedBytes)
      ? snapshot.decodedBytes
      : null;
    let staging: Uint8Array | null = null;
    let texture: GPUTexture | null = null;
    try {
      const validated = validateSnapshot(plan, snapshot);
      if (validated.status !== "validated") return validated;
      decodedBytes = validated.decodedBytes;
      const { width, height } = plan.source.asset;
      if (
        width > this.#options.maxTextureDimension2D
        || height > this.#options.maxTextureDimension2D
      ) {
        return Object.freeze({
          status: "rejected",
          reason: "texture-dimension-budget",
        });
      }
      if (decodedBytes.byteLength > this.#options.maxTextureByteLength) {
        return Object.freeze({ status: "rejected", reason: "texture-byte-budget" });
      }
      const bytesPerRow = align(
        width,
        STUDIO_WEBGPU_R8_GRAIN_NATIVE_LIMITS.rowAlignment,
      );
      const stagingByteLength = bytesPerRow * height;
      if (
        !Number.isSafeInteger(stagingByteLength)
        || stagingByteLength > this.#options.maxStagingBytes
      ) {
        return Object.freeze({ status: "rejected", reason: "staging-budget" });
      }
      const residentBytes = Math.max(decodedBytes.byteLength, stagingByteLength);
      if (
        this.#options.maxEntries === 0
        || residentBytes > effectiveResidentBudget
        || !this.#evictFor(residentBytes, effectiveResidentBudget)
      ) {
        return Object.freeze({ status: "rejected", reason: "resident-budget" });
      }

      staging = new Uint8Array(stagingByteLength);
      for (let row = 0; row < height; row += 1) {
        staging.set(
          decodedBytes.subarray(row * width, (row + 1) * width),
          row * bytesPerRow,
        );
      }
      texture = this.#device.createTexture({
        label: `Studio verified R8 grain ${plan.source.asset.decodedSha256}`,
        size: { width, height, depthOrArrayLayers: 1 },
        format: "r8unorm",
        usage: GPU_TEXTURE_BINDING | GPU_TEXTURE_COPY_DST,
      });
      this.#device.queue.writeTexture(
        { texture },
        staging,
        { offset: 0, bytesPerRow, rowsPerImage: height },
        { width, height, depthOrArrayLayers: 1 },
      );
      const entry: CachedTexture = {
        sourceKey: plan.sourceKey,
        source: plan.source,
        texture,
        view: texture.createView(),
        width,
        height,
        channel: plan.source.asset.channel,
        residentBytes,
        activeLeases: 0,
      };
      this.#entries.set(entry.sourceKey, entry);
      this.#residentBytes += residentBytes;
      this.#uploads += 1;
      texture = null;
      return Object.freeze({ status: "ready", lease: this.#lease(entry, plan) });
    } catch {
      safeDestroy(texture);
      return Object.freeze({ status: "rejected", reason: "texture-upload-failed" });
    } finally {
      staging?.fill(0);
      decodedBytes?.fill(0);
    }
  }

  public stats(): Readonly<StudioWebGpuR8GrainTextureCacheStats> {
    let activeLeases = 0;
    for (const entry of this.#entries.values()) activeLeases += entry.activeLeases;
    return Object.freeze({
      entries: this.#entries.size,
      residentBytes: this.#residentBytes,
      maxEntries: this.#options.maxEntries,
      maxResidentBytes: this.#options.maxResidentBytes,
      uploads: this.#uploads,
      hits: this.#hits,
      misses: this.#misses,
      evictions: this.#evictions,
      activeLeases,
      disposed: this.#disposed,
      deviceLost: this.#deviceLost,
    });
  }

  /**
   * Evicts inactive LRU resources until the cache fits a host runtime's current budget share.
   * Active leases are never destroyed; `false` asks the host to fail the frame closed.
   */
  public trimToResidentBytes(maxResidentBytes: number): boolean {
    if (this.#disposed || this.#deviceLost) return false;
    if (!Number.isSafeInteger(maxResidentBytes) || maxResidentBytes < 0) return false;
    const budget = Math.min(maxResidentBytes, this.#options.maxResidentBytes);
    return this.#evictFor(0, budget);
  }

  public dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#destroyAll();
  }

  #lease(
    entry: CachedTexture,
    plan: Readonly<StudioWebGpuR8GrainNativePlan>,
  ): Readonly<StudioWebGpuR8GrainTextureLease> {
    entry.activeLeases += 1;
    let released = false;
    const lease: StudioWebGpuR8GrainTextureLease = {
      kind: "studio-webgpu-r8-grain-texture-lease",
      revision: STUDIO_WEBGPU_R8_GRAIN_NATIVE_REVISION,
      sourceKey: entry.sourceKey,
      source: entry.source,
      texture: entry.texture,
      view: entry.view,
      sampler: this.#sampler,
      width: entry.width,
      height: entry.height,
      channel: entry.channel,
      format: "r8unorm",
      parameters: plan.parameters,
      createUniformData: () => packStudioWebGpuR8GrainNativeUniform(plan.parameters),
      release: () => {
        if (released) return;
        released = true;
        entry.activeLeases = Math.max(0, entry.activeLeases - 1);
      },
    };
    return Object.freeze(lease);
  }

  #touch(entry: CachedTexture): void {
    this.#entries.delete(entry.sourceKey);
    this.#entries.set(entry.sourceKey, entry);
  }

  #evictFor(
    incomingBytes: number,
    residentBudget: number,
    protectedSourceKey?: string,
  ): boolean {
    while (
      this.#entries.size + (incomingBytes > 0 ? 1 : 0) > this.#options.maxEntries
      || this.#residentBytes + incomingBytes > residentBudget
    ) {
      let candidate: CachedTexture | null = null;
      for (const entry of this.#entries.values()) {
        if (
          entry.activeLeases === 0
          && entry.sourceKey !== protectedSourceKey
        ) {
          candidate = entry;
          break;
        }
      }
      if (!candidate) return false;
      this.#entries.delete(candidate.sourceKey);
      this.#residentBytes = Math.max(0, this.#residentBytes - candidate.residentBytes);
      safeDestroy(candidate.texture);
      this.#evictions += 1;
    }
    return true;
  }

  #destroyAll(): void {
    for (const entry of this.#entries.values()) safeDestroy(entry.texture);
    this.#entries.clear();
    this.#residentBytes = 0;
  }
}
