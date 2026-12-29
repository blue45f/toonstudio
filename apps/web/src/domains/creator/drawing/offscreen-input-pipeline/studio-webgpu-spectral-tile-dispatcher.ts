/**
 * 무할당 WebGPU 16x16 Prefix-Sum CSR Kubelka-Munk 분광 타일 디스패처.
 * - 64KB(128x128 RGBA8) CoW 워드 슬랩에서 더티 16x16 서브타일(256 u32 = 1,024B)을 32비트 워드 단위로 패킹한다.
 * - 빈 서브타일 행(16픽셀=64B)은 cleanSubtileSpan64F32 단일 SIMD 복사로 스킵하고, WGSL 유니폼에 사전 계산된
 *   Display-P3 종이 기질 색상을 전달해 GPU 컴퓨트 스레드의 불필요한 pow/이분 탐색을 제거한다.
 */

import { COW_TILE_DIM_PX, StudioCowTileSnapshotStore, WGSL_SUBTILE_DIM_PX } from "./studio-cow-tile-snapshot-store";
import {
  SRGB8_TO_LINEAR_LUT,
  evaluateKubelkaMunk8DisplayP3Into,
  fastLinearFloatToSrgb8,
  mixKubelkaMunkPigmentPacked32,
  mixKubelkaMunkPigmentRgba8Into,
  softCompressOklabToLinearDisplayP3Into,
} from "./studio-spectral-pigment-color-kernel";

export {
  evaluateKubelkaMunk8DisplayP3Into,
  fastLinearFloatToSrgb8,
  mixKubelkaMunkPigmentPacked32,
  mixKubelkaMunkPigmentRgba8Into,
  softCompressOklabToLinearDisplayP3Into,
};

export interface GpuDestroyableResourceLike {
  readonly label: string;
  destroyed: boolean;
  destroy(): void;
}

export interface OffscreenWebGpuBackendLike {
  readonly deviceId: string;
  readonly isLost: boolean;
  /** True when the backend reads `atlasF32Rgba` on the CPU during present (Canvas2D fallback / sharedSink). False on native WebGPU swapchain blit. */
  readonly requiresCpuAtlas?: boolean;
  createTrackedBuffer(label: string, byteLength: number): GpuDestroyableResourceLike;
  createTrackedAtlasTexture(label: string, widthPx: number, heightPx: number): GpuDestroyableResourceLike;
  writeAlignedBuffer(target: GpuDestroyableResourceLike, dstOffset: number, src: ArrayBufferView, srcByteOffset: number, byteLength: number): void;
  dispatchComputeWorkgroups(workgroupCountX: number): void;
  presentOffscreenSwapchain(atlasF32Rgba: Float32Array, widthPx: number, heightPx: number): void;
  clearAtlasToPaperSubstrate?(r: number, g: number, b: number): void;
}

export interface SpectralDispatchSummary {
  readonly dispatchedWorkgroups: number;
  readonly uploadedPayloadBytes: number;
  readonly activeGpuResources: number;
}

const MIX_OUT_P3 = new Float32Array(3);
const EMPTY_ATLAS_F32 = new Float32Array(0);
const P3_L1_SLOTS = 512;
const P3_L1_MASK = P3_L1_SLOTS - 1;

export class StudioWebGpuSpectralTileDispatcher {
  public readonly maxWorkgroupsPerFrame: number;
  public readonly atlasWidthPx: number;
  public readonly atlasHeightPx: number;
  public readonly atlasTilesX: number;
  private atlasRgbaF32Buffer: Float32Array;
  private usesCpuAtlas: boolean;

  public get atlasRgbaF32(): Float32Array { return this.atlasRgbaF32Buffer; }

  private readonly atlasSubtilesX: number;
  private readonly atlasSubtilesY: number;
  private readonly atlasTouchedWords: Uint32Array;
  private readonly cleanSubtileSpan64F32 = new Float32Array(WGSL_SUBTILE_DIM_PX * 4);
  private readonly cleanSubtileSpans: readonly Float32Array[];
  private atlasInitialized = false;

  private backend: OffscreenWebGpuBackendLike;
  private readonly trackedResources: GpuDestroyableResourceLike[] = [];
  private uniformBuffer: GpuDestroyableResourceLike;
  private worklistBuffer: GpuDestroyableResourceLike;
  private pigmentStagingBuffer: GpuDestroyableResourceLike;
  private atlasTexture: GpuDestroyableResourceLike;

  private readonly uniformU32 = new Uint32Array(16);
  private readonly uniformF32: Float32Array;
  private readonly worklistU32: Uint32Array;
  private readonly pigmentStagingBytes: Uint8Array;
  private readonly pigmentStagingWords: Uint32Array;
  private readonly cleanPaperRowTemplate: Float32Array;
  private readonly p3CacheTags = new Uint32Array(P3_L1_SLOTS);
  private readonly p3CacheRgb = new Float32Array(P3_L1_SLOTS * 3);
  private readonly summaryScratch = { dispatchedWorkgroups: 0, uploadedPayloadBytes: 0, activeGpuResources: 0 };

  private destroyedResourcesTotal = 0;
  private readonly substrateLinR = SRGB8_TO_LINEAR_LUT[250] ?? 0.955;
  private readonly substrateLinG = SRGB8_TO_LINEAR_LUT[248] ?? 0.938;
  private readonly substrateLinB = SRGB8_TO_LINEAR_LUT[244] ?? 0.905;
  private readonly concentrationGamma = 1.65;
  private readonly substrateP3R: number;
  private readonly substrateP3G: number;
  private readonly substrateP3B: number;

  public constructor(
    backend: OffscreenWebGpuBackendLike, atlasWidthPx = 1024, atlasHeightPx = 1536, maxWorkgroupsPerFrame = 128,
  ) {
    this.backend = backend;
    this.atlasWidthPx = atlasWidthPx;
    this.atlasHeightPx = atlasHeightPx;
    this.atlasTilesX = Math.max(1, Math.floor(atlasWidthPx / COW_TILE_DIM_PX));
    this.atlasSubtilesX = Math.max(1, Math.ceil(atlasWidthPx / WGSL_SUBTILE_DIM_PX));
    this.atlasSubtilesY = Math.max(1, Math.ceil(atlasHeightPx / WGSL_SUBTILE_DIM_PX));
    this.atlasTouchedWords = new Uint32Array(((this.atlasSubtilesX * this.atlasSubtilesY) + 31) >>> 5);
    this.maxWorkgroupsPerFrame = maxWorkgroupsPerFrame;

    evaluateKubelkaMunk8DisplayP3Into(
      this.substrateLinR, this.substrateLinG, this.substrateLinB, 0, 0, 0, 0, this.concentrationGamma, MIX_OUT_P3,
    );
    this.substrateP3R = MIX_OUT_P3[0] ?? 0.95;
    this.substrateP3G = MIX_OUT_P3[1] ?? 0.94;
    this.substrateP3B = MIX_OUT_P3[2] ?? 0.91;

    this.cleanPaperRowTemplate = new Float32Array(atlasWidthPx * 4);
    for (let i = 0; i < this.cleanPaperRowTemplate.length; i += 4) {
      this.cleanPaperRowTemplate[i] = this.substrateP3R;
      this.cleanPaperRowTemplate[i + 1] = this.substrateP3G;
      this.cleanPaperRowTemplate[i + 2] = this.substrateP3B;
      this.cleanPaperRowTemplate[i + 3] = 1.0;
    }
    this.cleanSubtileSpan64F32.set(this.cleanPaperRowTemplate.subarray(0, Math.min(64, this.cleanPaperRowTemplate.length)));
    const spans: Float32Array[] = new Array(WGSL_SUBTILE_DIM_PX + 1);
    for (let cols = 0; cols <= WGSL_SUBTILE_DIM_PX; cols += 1) {
      spans[cols] = cols === WGSL_SUBTILE_DIM_PX
        ? this.cleanSubtileSpan64F32
        : this.cleanSubtileSpan64F32.subarray(0, cols * 4);
    }
    this.cleanSubtileSpans = spans;

    this.usesCpuAtlas = backend.requiresCpuAtlas !== false;
    this.atlasRgbaF32Buffer = this.usesCpuAtlas
      ? new Float32Array(atlasWidthPx * atlasHeightPx * 4)
      : EMPTY_ATLAS_F32;
    this.uniformF32 = new Float32Array(this.uniformU32.buffer);
    this.worklistU32 = new Uint32Array(maxWorkgroupsPerFrame * 4);
    this.pigmentStagingBytes = new Uint8Array(maxWorkgroupsPerFrame * 1024);
    this.pigmentStagingWords = new Uint32Array(this.pigmentStagingBytes.buffer);

    this.uniformBuffer = this.track(backend.createTrackedBuffer("spectral-dispatch-uniform-256b", 256));
    this.worklistBuffer = this.track(backend.createTrackedBuffer("csr-subtile-worklist-64b", maxWorkgroupsPerFrame * 16));
    this.pigmentStagingBuffer = this.track(backend.createTrackedBuffer("cow-pigment-subtiles-1kb", maxWorkgroupsPerFrame * 1024));
    this.atlasTexture = this.track(backend.createTrackedAtlasTexture("display-p3-rgba16f-atlas", atlasWidthPx, atlasHeightPx));
    this.resetAtlasToCleanPaperSubstrate();
  }

  public get activeGpuResourceCount(): number {
    let live = 0;
    for (let i = 0; i < this.trackedResources.length; i += 1) {
      if (!(this.trackedResources[i]?.destroyed ?? true)) live += 1;
    }
    return live;
  }

  public get totalDestroyedResourceCount(): number { return this.destroyedResourcesTotal; }

  public rebindBackendAfterDeviceLoss(nextBackend: OffscreenWebGpuBackendLike): void {
    this.dispose();
    this.backend = nextBackend;
    const nextUsesCpuAtlas = nextBackend.requiresCpuAtlas !== false;
    if (nextUsesCpuAtlas !== this.usesCpuAtlas) {
      this.usesCpuAtlas = nextUsesCpuAtlas;
      this.atlasRgbaF32Buffer = nextUsesCpuAtlas
        ? new Float32Array(this.atlasWidthPx * this.atlasHeightPx * 4)
        : EMPTY_ATLAS_F32;
      this.atlasInitialized = false;
    }
    this.uniformBuffer = this.track(nextBackend.createTrackedBuffer("spectral-dispatch-uniform-256b", 256));
    this.worklistBuffer = this.track(nextBackend.createTrackedBuffer("csr-subtile-worklist-64b", this.maxWorkgroupsPerFrame * 16));
    this.pigmentStagingBuffer = this.track(nextBackend.createTrackedBuffer("cow-pigment-subtiles-1kb", this.maxWorkgroupsPerFrame * 1024));
    this.atlasTexture = this.track(nextBackend.createTrackedAtlasTexture("display-p3-rgba16f-atlas", this.atlasWidthPx, this.atlasHeightPx));
    void this.atlasTexture;
    this.resetAtlasToCleanPaperSubstrate();
  }

  public dispose(): void {
    for (let i = 0; i < this.trackedResources.length; i += 1) {
      const res = this.trackedResources[i];
      if (res && !res.destroyed) {
        res.destroy();
        this.destroyedResourcesTotal += 1;
      }
    }
    this.trackedResources.length = 0;
  }

  private markAtlasRegionTouched(atlasX: number, atlasY: number): void {
    const sx0 = Math.max(0, atlasX >>> 4);
    const sy0 = Math.max(0, atlasY >>> 4);
    const sx1 = Math.min(this.atlasSubtilesX - 1, (atlasX + WGSL_SUBTILE_DIM_PX - 1) >>> 4);
    const sy1 = Math.min(this.atlasSubtilesY - 1, (atlasY + WGSL_SUBTILE_DIM_PX - 1) >>> 4);
    for (let sy = sy0; sy <= sy1; sy += 1) {
      for (let sx = sx0; sx <= sx1; sx += 1) {
        const bitIdx = sy * this.atlasSubtilesX + sx;
        const w = bitIdx >>> 5;
        this.atlasTouchedWords[w] = (this.atlasTouchedWords[w] ?? 0) | (1 << (bitIdx & 31));
      }
    }
  }

  public dispatchDirtySubtileWorklist(
    cowStore: StudioCowTileSnapshotStore, branchId: number,
    workgroupLogicalTiles: Uint32Array, workgroupSubtilePackedXY: Uint32Array,
    workgroupAtlasOriginX: Uint32Array, workgroupAtlasOriginY: Uint32Array, activeCount: number,
  ): SpectralDispatchSummary {
    const count = Math.min(activeCount, this.maxWorkgroupsPerFrame);
    if (count <= 0) {
      this.summaryScratch.dispatchedWorkgroups = 0;
      this.summaryScratch.uploadedPayloadBytes = 0;
      this.summaryScratch.activeGpuResources = this.activeGpuResourceCount;
      return this.summaryScratch;
    }

    const subP3R = this.substrateP3R, subP3G = this.substrateP3G, subP3B = this.substrateP3B;
    const atlasW = this.atlasWidthPx, atlasH = this.atlasHeightPx;
    const usesCpuAtlas = this.usesCpuAtlas;
    const atlasF32 = this.atlasRgbaF32Buffer, stagingWords = this.pigmentStagingWords;
    const tags = this.p3CacheTags, rgbVals = this.p3CacheRgb;
    const cleanSpans = this.cleanSubtileSpans;
    let lastPacked = 0, lastR = 0, lastG = 0, lastB = 0;

    for (let w = 0; w < count; w += 1) {
      const logicalTile = workgroupLogicalTiles[w] ?? 0, subXY = workgroupSubtilePackedXY[w] ?? 0;
      const subX = subXY & 7, subY = (subXY >>> 3) & 7;
      const atlasX = workgroupAtlasOriginX[w] ?? 0, atlasY = workgroupAtlasOriginY[w] ?? 0;

      const wlBase = w << 2;
      this.worklistU32[wlBase] = logicalTile;
      this.worklistU32[wlBase + 1] = subXY;
      this.worklistU32[wlBase + 2] = atlasX;
      this.worklistU32[wlBase + 3] = atlasY;

      const cowWords = cowStore.readTileWordsReadOnly(branchId, logicalTile);
      const stagingWordBase = w << 8;
      const tileStartPxX = subX << 4, tileStartPxY = subY << 4;

      if (!usesCpuAtlas) {
        // Native WebGPU swapchain blit executes Kubelka-Munk shading strictly on the GPU compute pass.
        // Pack only the 256 u32 pigment words per dirty subtile; skip the 25.1 MB CPU atlas and KM8 loop.
        for (let row = 0; row < WGSL_SUBTILE_DIM_PX; row += 1) {
          const srcRowWord = ((tileStartPxY + row) << 7) + tileStartPxX;
          const dstRowWord = stagingWordBase + (row << 4);
          for (let col = 0; col < WGSL_SUBTILE_DIM_PX; col += 1) {
            stagingWords[dstRowWord + col] = cowWords[srcRowWord + col] ?? 0;
          }
        }
        continue;
      }

      const visibleCols = atlasX < atlasW ? Math.min(WGSL_SUBTILE_DIM_PX, atlasW - atlasX) : 0;
      const cleanSpan = cleanSpans[visibleCols]!;
      let anyNonPaperWritten = false;

      for (let row = 0; row < WGSL_SUBTILE_DIM_PX; row += 1) {
        const srcRowWord = ((tileStartPxY + row) << 7) + tileStartPxX;
        const dstRowWord = stagingWordBase + (row << 4);
        const outY = atlasY + row;

        if (outY >= atlasH || visibleCols === 0) {
          for (let col = 0; col < WGSL_SUBTILE_DIM_PX; col += 1) {
            stagingWords[dstRowWord + col] = cowWords[srcRowWord + col] ?? 0;
          }
          continue;
        }

        const atlasRowBase = (outY * atlasW + atlasX) << 2;
        let col = 0;
        let firstInkPacked = 0;
        for (; col < visibleCols; col += 1) {
          const p = cowWords[srcRowWord + col] ?? 0;
          stagingWords[dstRowWord + col] = p;
          if ((p >>> 24) !== 0) {
            firstInkPacked = p;
            break;
          }
        }
        if (col === visibleCols) {
          for (; col < WGSL_SUBTILE_DIM_PX; col += 1) {
            stagingWords[dstRowWord + col] = cowWords[srcRowWord + col] ?? 0;
          }
          atlasF32.set(cleanSpan, atlasRowBase);
          continue;
        }

        if (col > 0) atlasF32.set(cleanSpans[col]!, atlasRowBase);
        anyNonPaperWritten = true;

        for (let c = col; c < visibleCols; c += 1) {
          let packed: number;
          if (c === col) {
            packed = firstInkPacked;
          } else {
            packed = cowWords[srcRowWord + c] ?? 0;
            stagingWords[dstRowWord + c] = packed;
          }
          const aIdx = atlasRowBase + (c << 2);
          if ((packed >>> 24) === 0) {
            atlasF32[aIdx] = subP3R; atlasF32[aIdx + 1] = subP3G;
            atlasF32[aIdx + 2] = subP3B; atlasF32[aIdx + 3] = 1.0;
          } else {
            if (packed !== lastPacked) {
              const slot = (Math.imul(packed, 0x9e3779b1) >>> 23) & P3_L1_MASK;
              const cBase = slot * 3;
              if (tags[slot] !== packed) {
                evaluateKubelkaMunk8DisplayP3Into(
                  this.substrateLinR, this.substrateLinG, this.substrateLinB,
                  SRGB8_TO_LINEAR_LUT[packed & 0xff] ?? 0,
                  SRGB8_TO_LINEAR_LUT[(packed >>> 8) & 0xff] ?? 0,
                  SRGB8_TO_LINEAR_LUT[(packed >>> 16) & 0xff] ?? 0,
                  (packed >>> 24) * (1.0 / 255.0), this.concentrationGamma, MIX_OUT_P3,
                );
                tags[slot] = packed;
                rgbVals[cBase] = MIX_OUT_P3[0] ?? 0;
                rgbVals[cBase + 1] = MIX_OUT_P3[1] ?? 0;
                rgbVals[cBase + 2] = MIX_OUT_P3[2] ?? 0;
              }
              lastPacked = packed;
              lastR = rgbVals[cBase] ?? 0;
              lastG = rgbVals[cBase + 1] ?? 0;
              lastB = rgbVals[cBase + 2] ?? 0;
            }
            atlasF32[aIdx] = lastR;
            atlasF32[aIdx + 1] = lastG;
            atlasF32[aIdx + 2] = lastB;
            atlasF32[aIdx + 3] = 1.0;
          }
        }
        for (let tail = visibleCols; tail < WGSL_SUBTILE_DIM_PX; tail += 1) {
          stagingWords[dstRowWord + tail] = cowWords[srcRowWord + tail] ?? 0;
        }
      }
      if (anyNonPaperWritten) this.markAtlasRegionTouched(atlasX, atlasY);
    }

    this.uniformU32[0] = count >>> 0;
    this.uniformU32[1] = atlasW >>> 0;
    this.uniformU32[2] = 0xfff4f8fa;
    this.uniformF32[3] = this.concentrationGamma;
    this.uniformF32[4] = subP3R;
    this.uniformF32[5] = subP3G;
    this.uniformF32[6] = subP3B;
    this.uniformU32[7] = 0;

    const worklistBytes = (count * 16 + 63) & ~63, stagingBytes = count << 10;
    this.backend.writeAlignedBuffer(this.uniformBuffer, 0, this.uniformU32, 0, 64);
    this.backend.writeAlignedBuffer(this.worklistBuffer, 0, this.worklistU32, 0, worklistBytes);
    this.backend.writeAlignedBuffer(this.pigmentStagingBuffer, 0, this.pigmentStagingBytes, 0, stagingBytes);
    this.backend.dispatchComputeWorkgroups(count);
    this.backend.presentOffscreenSwapchain(atlasF32, atlasW, atlasH);

    this.summaryScratch.dispatchedWorkgroups = count;
    this.summaryScratch.uploadedPayloadBytes = 64 + worklistBytes + stagingBytes;
    this.summaryScratch.activeGpuResources = this.activeGpuResourceCount;
    return this.summaryScratch;
  }

  public resetAtlasToCleanPaperSubstrate(): void {
    if (!this.usesCpuAtlas) {
      this.atlasTouchedWords.fill(0);
      this.atlasInitialized = true;
      this.backend.clearAtlasToPaperSubstrate?.(this.substrateP3R, this.substrateP3G, this.substrateP3B);
      return;
    }
    const totalFloats = this.atlasRgbaF32Buffer.length, rowFloats = this.cleanPaperRowTemplate.length;
    if (totalFloats <= 0 || rowFloats <= 0) return;
    if (!this.atlasInitialized) {
      this.atlasRgbaF32Buffer.set(this.cleanPaperRowTemplate, 0);
      let filled = rowFloats;
      while (filled < totalFloats) {
        const copyLen = Math.min(filled, totalFloats - filled);
        this.atlasRgbaF32Buffer.copyWithin(filled, 0, copyLen);
        filled += copyLen;
      }
      this.atlasTouchedWords.fill(0);
      this.atlasInitialized = true;
    } else {
      const subXCount = this.atlasSubtilesX, atlasW = this.atlasWidthPx, atlasH = this.atlasHeightPx;
      for (let w = 0; w < this.atlasTouchedWords.length; w += 1) {
        let word = this.atlasTouchedWords[w] ?? 0;
        if (word === 0) continue;
        this.atlasTouchedWords[w] = 0;
        while (word !== 0) {
          const lsb = word & -word;
          const idx = (w << 5) + (31 - Math.clz32(lsb));
          word ^= lsb;
          const sy = (idx / subXCount) | 0, sx = idx - sy * subXCount;
          const pxX = sx << 4, pxY = sy << 4;
          const spanCols = Math.min(WGSL_SUBTILE_DIM_PX, atlasW - pxX);
          const rows = Math.min(WGSL_SUBTILE_DIM_PX, atlasH - pxY);
          const span = this.cleanSubtileSpans[spanCols]!;
          for (let r = 0; r < rows; r += 1) {
            this.atlasRgbaF32Buffer.set(span, ((pxY + r) * atlasW + pxX) * 4);
          }
        }
      }
    }
    this.backend.clearAtlasToPaperSubstrate?.(this.substrateP3R, this.substrateP3G, this.substrateP3B);
  }

  private track(res: GpuDestroyableResourceLike): GpuDestroyableResourceLike {
    this.trackedResources.push(res);
    return res;
  }
}
