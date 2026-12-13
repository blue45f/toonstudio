/**
 * 무할당 WebGPU 16x16 Prefix-Sum CSR Kubelka-Munk 분광 타일 디스패처.
 * - 64KB(128x128 RGBA8) CoW 페이지에서 더티 16x16 서브타일(1,024B = 64B의 16배 정렬)만 CSR 워크리스트로 패킹해 전송한다.
 * - 8밴드(400..700nm) Kubelka-Munk 2-flux 감산 혼색 및 OKLab Display-P3 C1 소프트 색역 압축을 수행한다.
 * - GPUBuffer / GPUTexture 핸들을 결정론적으로 추적하여 dispose() 및 device.lost 시 누수 0건으로 해제한다.
 */

import { COW_TILE_DIM_PX, StudioCowTileSnapshotStore, WGSL_SUBTILE_DIM_PX } from "./studio-cow-tile-snapshot-store";

export interface GpuDestroyableResourceLike {
  readonly label: string;
  destroyed: boolean;
  destroy(): void;
}

export interface OffscreenWebGpuBackendLike {
  readonly deviceId: string;
  readonly isLost: boolean;
  createTrackedBuffer(label: string, byteLength: number): GpuDestroyableResourceLike;
  createTrackedAtlasTexture(label: string, widthPx: number, heightPx: number): GpuDestroyableResourceLike;
  writeAlignedBuffer(target: GpuDestroyableResourceLike, dstOffset: number, src: ArrayBufferView, srcByteOffset: number, byteLength: number): void;
  dispatchComputeWorkgroups(workgroupCountX: number): void;
  presentOffscreenSwapchain(atlasF32Rgba: Float32Array, widthPx: number, heightPx: number): void;
}

export interface SpectralDispatchSummary {
  readonly dispatchedWorkgroups: number;
  readonly uploadedPayloadBytes: number;
  readonly activeGpuResources: number;
}

const KM_FLOOR = 0.002;
const BASIS_R = [0.18, 0.04, 0.02, 0.02, 0.05, 0.58, 0.90, 0.92] as const;
const BASIS_G = [0.02, 0.06, 0.42, 0.84, 0.82, 0.40, 0.08, 0.02] as const;
const BASIS_B = [0.80, 0.90, 0.56, 0.14, 0.13, 0.02, 0.02, 0.06] as const;
const REC_R = [0.028, -0.015, -0.072, -0.118, -0.094, 0.342, 0.548, 0.381] as const;
const REC_G = [-0.085, -0.132, 0.214, 0.538, 0.512, 0.128, -0.092, -0.083] as const;
const REC_B = [0.312, 0.584, 0.296, -0.088, -0.084, -0.042, -0.018, 0.040] as const;

const SRGB8_TO_LIN = (() => {
  const lut = new Float32Array(256);
  for (let i = 0; i < 256; i += 1) {
    const x = i / 255.0;
    lut[i] = Math.fround(x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
  }
  return lut;
})();

const MIX_SPEC_A = new Float32Array(8);
const MIX_SPEC_B = new Float32Array(8);
const MIX_OUT_P3 = new Float32Array(3);

function clamp01(v: number): number { return v < 0 ? 0 : v > 1 ? 1 : v; }

function linToSrgb8(c: number): number {
  const x = clamp01(c);
  const s = x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1.0 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(s * 255.0)));
}

function oklabToDisplayP3Into(L: number, a: number, b: number, out3: Float32Array): boolean {
  const lr = L + 0.39633778 * a + 0.21580376 * b;
  const mr = L - 0.10556135 * a - 0.06385417 * b;
  const sr = L - 0.08948418 * a - 1.29148555 * b;
  const l = lr * lr * lr, m = mr * mr * mr, s = sr * sr * sr;
  const r = 3.1277136 * l - 2.2571357 * m + 0.1294221 * s;
  const g = -1.0910093 * l + 2.4133327 * m - 0.3223234 * s;
  const bl = -0.0260108 * l - 0.5080464 * m + 1.5340572 * s;
  out3[0] = r; out3[1] = g; out3[2] = bl;
  return r >= 0 && r <= 1 && g >= 0 && g <= 1 && bl >= 0 && bl <= 1;
}

export function softCompressOklabToLinearDisplayP3Into(L: number, a: number, b: number, out3: Float32Array): void {
  if (oklabToDisplayP3Into(L, a, b, out3)) return;
  const chroma = Math.hypot(a, b);
  if (chroma <= 1e-6) {
    out3[0] = clamp01(out3[0] ?? 0); out3[1] = clamp01(out3[1] ?? 0); out3[2] = clamp01(out3[2] ?? 0);
    return;
  }
  const dirA = a / chroma, dirB = b / chroma;
  let lo = 0.0, hi = chroma;
  for (let iter = 0; iter < 10; iter += 1) {
    const mid = 0.5 * (lo + hi);
    if (oklabToDisplayP3Into(L, dirA * mid, dirB * mid, out3)) lo = mid;
    else hi = mid;
  }
  const cMax = Math.max(1e-5, lo), knee = 0.88 * cMax;
  let cMapped = chroma;
  if (chroma > knee) {
    const span = Math.max(1e-5, cMax - knee), excess = chroma - knee;
    cMapped = knee + span * (excess / (excess + span));
  }
  oklabToDisplayP3Into(L, dirA * cMapped, dirB * cMapped, out3);
  out3[0] = clamp01(out3[0] ?? 0); out3[1] = clamp01(out3[1] ?? 0); out3[2] = clamp01(out3[2] ?? 0);
}

export function mixKubelkaMunkPigmentRgba8Into(
  baseR: number, baseG: number, baseB: number, baseA: number,
  wetR: number, wetG: number, wetB: number, wetA: number,
  outBytes: Uint8Array, outOffset: number,
): void {
  const bLinR = SRGB8_TO_LIN[baseR & 255] ?? 0, bLinG = SRGB8_TO_LIN[baseG & 255] ?? 0, bLinB = SRGB8_TO_LIN[baseB & 255] ?? 0;
  const wLinR = SRGB8_TO_LIN[wetR & 255] ?? 0, wLinG = SRGB8_TO_LIN[wetG & 255] ?? 0, wLinB = SRGB8_TO_LIN[wetB & 255] ?? 0;
  for (let i = 0; i < 8; i += 1) {
    const br = BASIS_R[i] ?? 0, bg = BASIS_G[i] ?? 0, bb = BASIS_B[i] ?? 0;
    MIX_SPEC_A[i] = Math.max(KM_FLOOR, Math.min(1, bLinR * br + bLinG * bg + bLinB * bb));
    MIX_SPEC_B[i] = Math.max(KM_FLOOR, Math.min(1, wLinR * br + wLinG * bg + wLinB * bb));
  }
  const t = clamp01(wetA / Math.max(1, baseA + wetA));
  const cA = Math.pow(1.0 - t, 1.35) * Math.max(KM_FLOOR, 0.2126 * bLinR + 0.7152 * bLinG + 0.0722 * bLinB);
  const cB = Math.pow(t, 1.35) * Math.max(KM_FLOOR, 0.2126 * wLinR + 0.7152 * wLinG + 0.0722 * wLinB);
  const inv = 1.0 / Math.max(1e-6, cA + cB);
  let linR = 0, linG = 0, linB = 0;
  for (let i = 0; i < 8; i += 1) {
    const rA = MIX_SPEC_A[i] ?? KM_FLOOR, rB = MIX_SPEC_B[i] ?? KM_FLOOR;
    const dA = 1.0 - rA, dB = 1.0 - rB;
    const q = Math.max(0, (((dA * dA) / (2.0 * rA)) * cA + ((dB * dB) / (2.0 * rB)) * cB) * inv);
    const rMix = 1.0 / (1.0 + q + Math.sqrt(q * q + 2.0 * q));
    linR += (REC_R[i] ?? 0) * rMix; linG += (REC_G[i] ?? 0) * rMix; linB += (REC_B[i] ?? 0) * rMix;
  }
  outBytes[outOffset] = linToSrgb8(linR);
  outBytes[outOffset + 1] = linToSrgb8(linG);
  outBytes[outOffset + 2] = linToSrgb8(linB);
  outBytes[outOffset + 3] = Math.min(255, baseA + wetA - Math.trunc((baseA * wetA) / 255));
}

export function evaluateKubelkaMunk8DisplayP3Into(
  baseLinR: number, baseLinG: number, baseLinB: number,
  pigLinR: number, pigLinG: number, pigLinB: number,
  pigAlpha01: number, gamma: number, out3: Float32Array,
): void {
  if (pigAlpha01 <= 1e-5) {
    const l0 = Math.cbrt(Math.max(0, 0.41222147 * baseLinR + 0.53633254 * baseLinG + 0.05144599 * baseLinB));
    const m0 = Math.cbrt(Math.max(0, 0.21190350 * baseLinR + 0.68069955 * baseLinG + 0.10739696 * baseLinB));
    const s0 = Math.cbrt(Math.max(0, 0.08830246 * baseLinR + 0.28171884 * baseLinG + 0.62997870 * baseLinB));
    softCompressOklabToLinearDisplayP3Into(
      0.21045426 * l0 + 0.79361779 * m0 - 0.00407205 * s0,
      1.97799850 * l0 - 2.42859220 * m0 + 0.45059371 * s0,
      0.02590404 * l0 + 0.78277177 * m0 - 0.80867577 * s0, out3,
    );
    return;
  }
  for (let i = 0; i < 8; i += 1) {
    const br = BASIS_R[i] ?? 0, bg = BASIS_G[i] ?? 0, bb = BASIS_B[i] ?? 0;
    const ra = baseLinR * br + baseLinG * bg + baseLinB * bb;
    const rb = pigLinR * br + pigLinG * bg + pigLinB * bb;
    MIX_SPEC_A[i] = ra < KM_FLOOR ? KM_FLOOR : ra > 1 ? 1 : ra;
    MIX_SPEC_B[i] = rb < KM_FLOOR ? KM_FLOOR : rb > 1 ? 1 : rb;
  }
  const t = clamp01(pigAlpha01);
  const cA = Math.pow(1.0 - t, gamma) * Math.max(KM_FLOOR, 0.2126 * baseLinR + 0.7152 * baseLinG + 0.0722 * baseLinB);
  const cB = Math.pow(t, gamma) * Math.max(KM_FLOOR, 0.2126 * pigLinR + 0.7152 * pigLinG + 0.0722 * pigLinB);
  const invSum = 1.0 / Math.max(1e-6, cA + cB);
  let linR = 0, linG = 0, linB = 0;
  for (let i = 0; i < 8; i += 1) {
    const rA = MIX_SPEC_A[i] ?? KM_FLOOR, rB = MIX_SPEC_B[i] ?? KM_FLOOR;
    const dA = 1.0 - rA, dB = 1.0 - rB;
    const q = Math.max(0, (((dA * dA) / (2.0 * rA)) * cA + ((dB * dB) / (2.0 * rB)) * cB) * invSum);
    const rMix = 1.0 / (1.0 + q + Math.sqrt(q * q + 2.0 * q));
    linR += (REC_R[i] ?? 0) * rMix; linG += (REC_G[i] ?? 0) * rMix; linB += (REC_B[i] ?? 0) * rMix;
  }
  linR = clamp01(linR); linG = clamp01(linG); linB = clamp01(linB);
  const l = Math.cbrt(Math.max(0, 0.41222147 * linR + 0.53633254 * linG + 0.05144599 * linB));
  const m = Math.cbrt(Math.max(0, 0.21190350 * linR + 0.68069955 * linG + 0.10739696 * linB));
  const s = Math.cbrt(Math.max(0, 0.08830246 * linR + 0.28171884 * linG + 0.62997870 * linB));
  softCompressOklabToLinearDisplayP3Into(
    0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
    1.97799850 * l - 2.42859220 * m + 0.45059371 * s,
    0.02590404 * l + 0.78277177 * m - 0.80867577 * s, out3,
  );
}

export class StudioWebGpuSpectralTileDispatcher {
  public readonly maxWorkgroupsPerFrame: number;
  public readonly atlasWidthPx: number;
  public readonly atlasHeightPx: number;
  public readonly atlasTilesX: number;
  public readonly atlasRgbaF32: Float32Array;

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
  private readonly summaryScratch = { dispatchedWorkgroups: 0, uploadedPayloadBytes: 0, activeGpuResources: 0 };

  private destroyedResourcesTotal = 0;
  private readonly substrateLinR = SRGB8_TO_LIN[250] ?? 0.955;
  private readonly substrateLinG = SRGB8_TO_LIN[248] ?? 0.938;
  private readonly substrateLinB = SRGB8_TO_LIN[244] ?? 0.905;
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
    this.maxWorkgroupsPerFrame = maxWorkgroupsPerFrame;

    evaluateKubelkaMunk8DisplayP3Into(
      this.substrateLinR, this.substrateLinG, this.substrateLinB, 0, 0, 0, 0, this.concentrationGamma, MIX_OUT_P3,
    );
    this.substrateP3R = MIX_OUT_P3[0] ?? 0.95;
    this.substrateP3G = MIX_OUT_P3[1] ?? 0.94;
    this.substrateP3B = MIX_OUT_P3[2] ?? 0.91;

    this.atlasRgbaF32 = new Float32Array(atlasWidthPx * atlasHeightPx * 4);
    this.resetAtlasToCleanPaperSubstrate();

    this.uniformF32 = new Float32Array(this.uniformU32.buffer);
    this.worklistU32 = new Uint32Array(maxWorkgroupsPerFrame * 4);
    this.pigmentStagingBytes = new Uint8Array(maxWorkgroupsPerFrame * 1024);

    this.uniformBuffer = this.track(backend.createTrackedBuffer("spectral-dispatch-uniform-256b", 256));
    this.worklistBuffer = this.track(backend.createTrackedBuffer("csr-subtile-worklist-64b", maxWorkgroupsPerFrame * 16));
    this.pigmentStagingBuffer = this.track(backend.createTrackedBuffer("cow-pigment-subtiles-1kb", maxWorkgroupsPerFrame * 1024));
    this.atlasTexture = this.track(backend.createTrackedAtlasTexture("display-p3-rgba16f-atlas", atlasWidthPx, atlasHeightPx));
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
    this.resetAtlasToCleanPaperSubstrate();
    this.uniformBuffer = this.track(nextBackend.createTrackedBuffer("spectral-dispatch-uniform-256b", 256));
    this.worklistBuffer = this.track(nextBackend.createTrackedBuffer("csr-subtile-worklist-64b", this.maxWorkgroupsPerFrame * 16));
    this.pigmentStagingBuffer = this.track(nextBackend.createTrackedBuffer("cow-pigment-subtiles-1kb", this.maxWorkgroupsPerFrame * 1024));
    this.atlasTexture = this.track(nextBackend.createTrackedAtlasTexture("display-p3-rgba16f-atlas", this.atlasWidthPx, this.atlasHeightPx));
    void this.atlasTexture;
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
    let cachedPacked = -1, cachedR = 0, cachedG = 0, cachedB = 0;

    for (let w = 0; w < count; w += 1) {
      const logicalTile = workgroupLogicalTiles[w] ?? 0, subXY = workgroupSubtilePackedXY[w] ?? 0;
      const subX = subXY & 7, subY = (subXY >>> 3) & 7;
      const atlasX = workgroupAtlasOriginX[w] ?? 0, atlasY = workgroupAtlasOriginY[w] ?? 0;

      const wlBase = w * 4;
      this.worklistU32[wlBase] = logicalTile;
      this.worklistU32[wlBase + 1] = subXY;
      this.worklistU32[wlBase + 2] = atlasX;
      this.worklistU32[wlBase + 3] = atlasY;

      const cowPage = cowStore.readTileReadOnly(branchId, logicalTile);
      const stagingBase = w * 1024;
      const tileStartPxX = subX * WGSL_SUBTILE_DIM_PX, tileStartPxY = subY * WGSL_SUBTILE_DIM_PX;

      for (let row = 0; row < WGSL_SUBTILE_DIM_PX; row += 1) {
        const srcRowOffset = ((tileStartPxY + row) * COW_TILE_DIM_PX + tileStartPxX) * 4;
        const dstRowOffset = stagingBase + row * 64;
        const outY = atlasY + row, yInBounds = outY < this.atlasHeightPx;

        for (let col = 0; col < WGSL_SUBTILE_DIM_PX; col += 1) {
          const sOff = srcRowOffset + col * 4, dOff = dstRowOffset + col * 4;
          const pr = cowPage[sOff] ?? 0, pg = cowPage[sOff + 1] ?? 0, pb = cowPage[sOff + 2] ?? 0, pa = cowPage[sOff + 3] ?? 0;
          this.pigmentStagingBytes[dOff] = pr;
          this.pigmentStagingBytes[dOff + 1] = pg;
          this.pigmentStagingBytes[dOff + 2] = pb;
          this.pigmentStagingBytes[dOff + 3] = pa;

          const outX = atlasX + col;
          if (yInBounds && outX < this.atlasWidthPx) {
            const aIdx = (outY * this.atlasWidthPx + outX) * 4;
            if (pa === 0) {
              this.atlasRgbaF32[aIdx] = subP3R; this.atlasRgbaF32[aIdx + 1] = subP3G;
              this.atlasRgbaF32[aIdx + 2] = subP3B; this.atlasRgbaF32[aIdx + 3] = 1.0;
            } else {
              const packed = (pr | (pg << 8) | (pb << 16) | (pa << 24)) >>> 0;
              if (packed !== cachedPacked) {
                evaluateKubelkaMunk8DisplayP3Into(
                  this.substrateLinR, this.substrateLinG, this.substrateLinB,
                  SRGB8_TO_LIN[pr] ?? 0, SRGB8_TO_LIN[pg] ?? 0, SRGB8_TO_LIN[pb] ?? 0,
                  pa / 255.0, this.concentrationGamma, MIX_OUT_P3,
                );
                cachedPacked = packed;
                cachedR = MIX_OUT_P3[0] ?? 0; cachedG = MIX_OUT_P3[1] ?? 0; cachedB = MIX_OUT_P3[2] ?? 0;
              }
              this.atlasRgbaF32[aIdx] = cachedR; this.atlasRgbaF32[aIdx + 1] = cachedG;
              this.atlasRgbaF32[aIdx + 2] = cachedB; this.atlasRgbaF32[aIdx + 3] = 1.0;
            }
          }
        }
      }
    }

    this.uniformU32[0] = count >>> 0;
    this.uniformU32[1] = this.atlasWidthPx >>> 0;
    this.uniformU32[2] = 0xfff4f8fa;
    this.uniformF32[3] = this.concentrationGamma;

    const worklistBytes = (count * 16 + 63) & ~63, stagingBytes = count * 1024;
    this.backend.writeAlignedBuffer(this.uniformBuffer, 0, this.uniformU32, 0, 64);
    this.backend.writeAlignedBuffer(this.worklistBuffer, 0, this.worklistU32, 0, worklistBytes);
    this.backend.writeAlignedBuffer(this.pigmentStagingBuffer, 0, this.pigmentStagingBytes, 0, stagingBytes);
    this.backend.dispatchComputeWorkgroups(count);
    this.backend.presentOffscreenSwapchain(this.atlasRgbaF32, this.atlasWidthPx, this.atlasHeightPx);

    this.summaryScratch.dispatchedWorkgroups = count;
    this.summaryScratch.uploadedPayloadBytes = 64 + worklistBytes + stagingBytes;
    this.summaryScratch.activeGpuResources = this.activeGpuResourceCount;
    return this.summaryScratch;
  }

  public resetAtlasToCleanPaperSubstrate(): void {
    const pr = this.substrateP3R, pg = this.substrateP3G, pb = this.substrateP3B;
    for (let i = 0; i < this.atlasRgbaF32.length; i += 4) {
      this.atlasRgbaF32[i] = pr; this.atlasRgbaF32[i + 1] = pg;
      this.atlasRgbaF32[i + 2] = pb; this.atlasRgbaF32[i + 3] = 1.0;
    }
  }

  private track(res: GpuDestroyableResourceLike): GpuDestroyableResourceLike {
    this.trackedResources.push(res);
    return res;
  }
}
