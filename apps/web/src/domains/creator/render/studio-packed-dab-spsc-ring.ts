/**
 * Zero-copy 64-byte cache-line padded SPSC SharedArrayBuffer packed dab ring,
 * real WebAssembly capability probe (`simd128`, `relaxedSimd`, `memory64`),
 * and zero-allocation JS SoA stroke-to-dab pipeline matching
 * `crates/studio-wasm64-fast-kernels/src/hybrid_stroke_dab_kernel.rs` 1:1.
 *
 * Frozen 32-byte (`8 x f32`) packed dab stride:
 *   [0] x          (doc px)
 *   [1] y          (doc px)
 *   [2] radius     (doc px, >= 0.25)
 *   [3] pressure   ([0.05..1.0])
 *   [4] tiltX      ([-1.0..1.0])
 *   [5] tiltY      ([-1.0..1.0])
 *   [6] angle      (radians)
 *   [7] seedFlags  (packed deterministic seed + flags)
 */

export const PACKED_DAB_STRIDE_F32 = 8 as const;
export const PACKED_DAB_BYTES = PACKED_DAB_STRIDE_F32 * 4;
export const DIRTY_TILE_SIZE_PX = 256 as const;

const RING_WRITE_IDX_I32 = 0; // byte offset 0 (cache line 0)
const RING_READ_IDX_I32 = 16; // byte offset 64 (cache line 1)
const RING_HEADER_BYTES = 128;
const TAU = Math.PI * 2;

// Minimal valid WASM bytecode probes (real V8/JSC/SpiderMonkey validation, never hardcoded assumptions).
const WASM_PROBE_SIMD128 = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x05, 0x01, 0x60, 0x00, 0x01, 0x7b,
  0x03, 0x02, 0x01, 0x00,
  0x0a, 0x16, 0x01, 0x14, 0x00, 0xfd, 0x0c,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0x0b,
]);

const WASM_PROBE_RELAXED_SIMD = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x01, 0x07, 0x01, 0x60, 0x02, 0x7b, 0x7b, 0x01, 0x7b,
  0x03, 0x02, 0x01, 0x00,
  0x0a, 0x09, 0x01, 0x07, 0x00, 0x20, 0x00, 0x20, 0x01, 0xfd, 0x82, 0x02, 0x0b,
]);

const WASM_PROBE_MEMORY64 = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x05, 0x03, 0x01, 0x04, 0x01,
]);

export interface StudioWasmRuntimeCapabilities {
  readonly wasm: boolean;
  readonly simd128: boolean;
  readonly relaxedSimd: boolean;
  readonly memory64: boolean;
  readonly sharedArrayBuffer: boolean;
  readonly crossOriginIsolated: boolean;
  readonly webgpu: boolean;
  /** Fast default is `wasm32-simd128`; `wasm64-memory64` is opt-in for large-memory workloads. */
  readonly recommendedHotPathTarget: "wasm32-simd128" | "wasm32-scalar" | "js-soa";
  readonly optionalMemory64Target: "wasm64-memory64" | null;
}

function safeValidateWasm(bytes: Uint8Array): boolean {
  if (typeof WebAssembly === "undefined" || typeof WebAssembly.validate !== "function") {
    return false;
  }
  try {
    return WebAssembly.validate(bytes as BufferSource);
  } catch {
    return false;
  }
}

export function probeStudioWasmCapabilities(options?: {
  readonly preferMemory64?: boolean;
}): StudioWasmRuntimeCapabilities {
  const wasm = typeof WebAssembly !== "undefined";
  const simd128 = wasm && safeValidateWasm(WASM_PROBE_SIMD128);
  const relaxedSimd = simd128 && safeValidateWasm(WASM_PROBE_RELAXED_SIMD);
  const memory64 = wasm && safeValidateWasm(WASM_PROBE_MEMORY64);
  const crossOriginIsolated = Boolean(
    typeof globalThis !== "undefined" && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated,
  );
  const sharedArrayBuffer =
    crossOriginIsolated && typeof SharedArrayBuffer !== "undefined" && typeof Atomics !== "undefined";
  const nav = typeof navigator !== "undefined" ? (navigator as { gpu?: unknown }) : undefined;
  const webgpu = Boolean(nav?.gpu);

  const recommendedHotPathTarget: StudioWasmRuntimeCapabilities["recommendedHotPathTarget"] = simd128
    ? "wasm32-simd128"
    : wasm
      ? "wasm32-scalar"
      : "js-soa";

  return Object.freeze({
    wasm,
    simd128,
    relaxedSimd,
    memory64,
    sharedArrayBuffer,
    crossOriginIsolated,
    webgpu,
    recommendedHotPathTarget,
    optionalMemory64Target:
      memory64 && (options?.preferMemory64 ?? false) ? "wasm64-memory64" : memory64 ? "wasm64-memory64" : null,
  });
}

export interface StudioPackedDabRingStats {
  readonly capacityDabs: number;
  readonly isShared: boolean;
  readonly availableToRead: number;
  readonly droppedDabs: number;
}

function nextPowerOfTwo(value: number): number {
  let n = Math.max(2, Math.floor(value));
  n -= 1;
  n |= n >> 1;
  n |= n >> 2;
  n |= n >> 4;
  n |= n >> 8;
  n |= n >> 16;
  return n + 1;
}

/**
 * Lock-free Single-Producer Single-Consumer (SPSC) packed dab ring buffer.
 * - Uses `64-byte` cache-line padded `Atomics` indices on `SharedArrayBuffer` when COOP/COEP is active.
 * - Falls back seamlessly to a zero-allocation single-thread `ArrayBuffer` when cross-origin isolation is absent.
 * - Zero JS object allocations during push/drain hot paths.
 */
export class StudioPackedDabSpscRing {
  readonly capacityDabs: number;
  readonly mask: number;
  readonly isShared: boolean;
  readonly buffer: ArrayBufferLike;
  private readonly indices: Int32Array;
  private readonly data: Float32Array;
  private localWrite = 0;
  private localRead = 0;
  private droppedCount = 0;
  private readonly peekView: { slice: Float32Array<ArrayBufferLike>; count: number } = { slice: new Float32Array(0), count: 0 };

  constructor(capacityDabs = 4096, forceNonShared = false) {
    this.capacityDabs = nextPowerOfTwo(capacityDabs);
    this.mask = this.capacityDabs - 1;
    const totalBytes = RING_HEADER_BYTES + this.capacityDabs * PACKED_DAB_BYTES;
    const canShare =
      !forceNonShared &&
      typeof SharedArrayBuffer !== "undefined" &&
      typeof Atomics !== "undefined" &&
      Boolean((globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated);
    this.isShared = canShare;
    this.buffer = canShare ? new SharedArrayBuffer(totalBytes) : new ArrayBuffer(totalBytes);
    this.indices = new Int32Array(this.buffer, 0, RING_HEADER_BYTES / 4);
    this.data = new Float32Array(this.buffer, RING_HEADER_BYTES, this.capacityDabs * PACKED_DAB_STRIDE_F32);
  }

  private loadWrite(): number {
    return this.isShared ? Atomics.load(this.indices, RING_WRITE_IDX_I32) : this.localWrite;
  }

  private loadRead(): number {
    return this.isShared ? Atomics.load(this.indices, RING_READ_IDX_I32) : this.localRead;
  }

  private storeWrite(val: number): void {
    if (this.isShared) {
      Atomics.store(this.indices, RING_WRITE_IDX_I32, val);
    } else {
      this.localWrite = val;
    }
  }

  private storeRead(val: number): void {
    if (this.isShared) {
      Atomics.store(this.indices, RING_READ_IDX_I32, val);
    } else {
      this.localRead = val;
    }
  }

  /** Pushes a single packed 8-float dab without allocating any JS object. */
  pushDab(
    x: number,
    y: number,
    radius: number,
    pressure: number,
    tiltX: number,
    tiltY: number,
    angle: number,
    seedFlags: number,
  ): boolean {
    const w = this.loadWrite();
    const r = this.loadRead();
    if (w - r >= this.capacityDabs) {
      this.droppedCount += 1;
      return false;
    }
    const slot = (w & this.mask) * PACKED_DAB_STRIDE_F32;
    const d = this.data;
    d[slot] = x;
    d[slot + 1] = y;
    d[slot + 2] = radius;
    d[slot + 3] = pressure;
    d[slot + 4] = tiltX;
    d[slot + 5] = tiltY;
    d[slot + 6] = angle;
    d[slot + 7] = seedFlags;
    this.storeWrite(w + 1);
    return true;
  }

  /** Bulk-pushes packed dabs from a flat `Float32Array` (returns count written). */
  pushPackedSlice(src: Float32Array, dabCount: number): number {
    if (dabCount <= 0) return 0;
    const w = this.loadWrite();
    const r = this.loadRead();
    const free = this.capacityDabs - (w - r);
    const toWrite = dabCount < free ? dabCount : free;
    if (toWrite < dabCount) {
      this.droppedCount += dabCount - toWrite;
    }
    if (toWrite <= 0) return 0;
    const d = this.data;
    const startSlot = w & this.mask;
    const firstChunk = Math.min(toWrite, this.capacityDabs - startSlot);
    d.set(src.subarray(0, firstChunk * PACKED_DAB_STRIDE_F32), startSlot * PACKED_DAB_STRIDE_F32);
    const secondChunk = toWrite - firstChunk;
    if (secondChunk > 0) {
      d.set(
        src.subarray(firstChunk * PACKED_DAB_STRIDE_F32, toWrite * PACKED_DAB_STRIDE_F32),
        0,
      );
    }
    this.storeWrite(w + toWrite);
    return toWrite;
  }

  /**
   * Zero-copy drain into a caller-provided reusable `Float32Array` destination.
   * Returns exact number of dabs drained.
   */
  drainInto(dst: Float32Array, maxDabs: number): number {
    if (maxDabs <= 0) return 0;
    const r = this.loadRead();
    const w = this.loadWrite();
    const avail = w - r;
    if (avail <= 0) return 0;
    const count = Math.min(avail, maxDabs, Math.floor(dst.length / PACKED_DAB_STRIDE_F32));
    if (count <= 0) return 0;
    const d = this.data;
    const startSlot = r & this.mask;
    const firstChunk = Math.min(count, this.capacityDabs - startSlot);
    dst.set(
      d.subarray(startSlot * PACKED_DAB_STRIDE_F32, (startSlot + firstChunk) * PACKED_DAB_STRIDE_F32),
      0,
    );
    const secondChunk = count - firstChunk;
    if (secondChunk > 0) {
      dst.set(d.subarray(0, secondChunk * PACKED_DAB_STRIDE_F32), firstChunk * PACKED_DAB_STRIDE_F32);
    }
    this.storeRead(r + count);
    return count;
  }

  /** Returns zero-copy contiguous `.subarray()` view of available dabs without wrap copy. */
  peekContiguousSubarray(maxDabs = this.capacityDabs): { readonly slice: Float32Array; readonly count: number } {
    const r = this.loadRead();
    const w = this.loadWrite();
    const avail = w - r;
    if (avail <= 0) {
      this.peekView.slice = this.data.subarray(0, 0); this.peekView.count = 0; return this.peekView;
    }
    const startSlot = r & this.mask;
    const count = Math.min(avail, maxDabs, this.capacityDabs - startSlot);
    this.peekView.slice = this.data.subarray(
      startSlot * PACKED_DAB_STRIDE_F32,
      (startSlot + count) * PACKED_DAB_STRIDE_F32,
    );
    this.peekView.count = count;
    return this.peekView;
  }

  consume(count: number): void {
    if (count <= 0) return;
    const r = this.loadRead();
    const w = this.loadWrite();
    const clamped = Math.min(count, w - r);
    if (clamped > 0) {
      this.storeRead(r + clamped);
    }
  }

  available(): number {
    return Math.max(0, this.loadWrite() - this.loadRead());
  }

  reset(): void {
    this.storeRead(0);
    this.storeWrite(0);
    this.droppedCount = 0;
  }

  getStats(): StudioPackedDabRingStats {
    return {
      capacityDabs: this.capacityDabs,
      isShared: this.isShared,
      availableToRead: this.available(),
      droppedDabs: this.droppedCount,
    };
  }
}

export interface StudioHybridStrokeConfig {
  readonly baseRadius: number;
  readonly spacingRatio: number;
  readonly minCutoffHz: number;
  readonly betaSpeed: number;
  readonly dCutoffHz: number;
  readonly pressureGamma: number;
  readonly velocityThinning: number;
  readonly subdivisionsPerSpan: number;
  readonly baseSeed: number;
  readonly modeFlags: number;
}

export const DEFAULT_HYBRID_STROKE_CONFIG: StudioHybridStrokeConfig = Object.freeze({
  baseRadius: 8,
  spacingRatio: 0.22,
  minCutoffHz: 1.5,
  betaSpeed: 0.025,
  dCutoffHz: 1.0,
  pressureGamma: 1.0,
  velocityThinning: 0.12,
  subdivisionsPerSpan: 4,
  baseSeed: 101,
  modeFlags: 0,
});

export interface SparseDirtyTileBoundsView {
  hasDirty: boolean;
  minTx: number;
  minTy: number;
  maxTx: number;
  maxTy: number;
  dirtyCount: number;
}

/**
 * Zero-allocation streaming stroke-to-packed-dab pipeline (SoA scalar arrays only).
 * Mirrors `crates/studio-wasm64-fast-kernels/src/hybrid_stroke_dab_kernel.rs` for instant
 * JS/TS parity and zero-GC hot loops inside 120Hz/240Hz pointermove handlers.
 */
export class StudioPackedDabPipeline {
  private readonly cfg: StudioHybridStrokeConfig;
  private initialized = false;
  private prevX = 0;
  private prevY = 0;
  private prevDx = 0;
  private prevDy = 0;
  private readonly ringX = new Float64Array(4);
  private readonly ringY = new Float64Array(4);
  private readonly ringP = new Float64Array(4);
  private readonly ringTx = new Float64Array(4);
  private readonly ringTy = new Float64Array(4);
  private readonly ringDt = new Float64Array(4);
  private arcAccum = 0;
  private lastX = 0;
  private lastY = 0;
  private hasLast = false;
  private pointCount = 0;
  private emittedTotal = 0;
  readonly dirty: SparseDirtyTileBoundsView = {
    hasDirty: false,
    minTx: 0,
    minTy: 0,
    maxTx: 0,
    maxTy: 0,
    dirtyCount: 0,
  };

  constructor(config?: Partial<StudioHybridStrokeConfig>) {
    this.cfg = { ...DEFAULT_HYBRID_STROKE_CONFIG, ...config };
  }

  reset(): void {
    this.initialized = false;
    this.prevX = 0;
    this.prevY = 0;
    this.prevDx = 0;
    this.prevDy = 0;
    this.arcAccum = Math.max(0.5, this.cfg.baseRadius * 2 * this.cfg.spacingRatio);
    this.lastX = 0;
    this.lastY = 0;
    this.hasLast = false;
    this.pointCount = 0;
    this.emittedTotal = 0;
    this.dirty.hasDirty = false;
    this.dirty.minTx = 0;
    this.dirty.minTy = 0;
    this.dirty.maxTx = 0;
    this.dirty.maxTy = 0;
    this.dirty.dirtyCount = 0;
  }

  private static alpha(cutoffHz: number, dtSec: number): number {
    const tau = 1 / (TAU * Math.max(0.05, cutoffHz));
    const dt = Math.max(1e-4, dtSec);
    return 1 / (1 + tau / dt);
  }

  private markDirty(x: number, y: number, radius: number): void {
    const r = Math.max(0.25, radius) + 1;
    const inv = 1 / DIRTY_TILE_SIZE_PX;
    const x0 = Math.floor((x - r) * inv);
    const y0 = Math.floor((y - r) * inv);
    const x1 = Math.floor((x + r) * inv);
    const y1 = Math.floor((y + r) * inv);
    if (!this.dirty.hasDirty) {
      this.dirty.hasDirty = true;
      this.dirty.minTx = x0;
      this.dirty.minTy = y0;
      this.dirty.maxTx = x1;
      this.dirty.maxTy = y1;
    } else {
      if (x0 < this.dirty.minTx) this.dirty.minTx = x0;
      if (y0 < this.dirty.minTy) this.dirty.minTy = y0;
      if (x1 > this.dirty.maxTx) this.dirty.maxTx = x1;
      if (y1 > this.dirty.maxTy) this.dirty.maxTy = y1;
    }
    this.dirty.dirtyCount = (this.dirty.maxTx - this.dirty.minTx + 1) * (this.dirty.maxTy - this.dirty.minTy + 1);
  }

  /**
   * Ingests a single raw pointer sample and writes emitted 32-byte dabs straight into `ring`.
   * Zero JS object allocations.
   */
  pushPoint(
    rawX: number,
    rawY: number,
    rawPressure: number,
    rawTiltX: number,
    rawTiltY: number,
    rawDtSec: number,
    ring: StudioPackedDabSpscRing,
  ): number {
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return 0;
    const cfg = this.cfg;
    const p = rawPressure < 0.05 ? 0.05 : rawPressure > 1 ? 1 : rawPressure;
    const tx = rawTiltX < -1 ? -1 : rawTiltX > 1 ? 1 : rawTiltX;
    const ty = rawTiltY < -1 ? -1 : rawTiltY > 1 ? 1 : rawTiltY;
    const dt = rawDtSec < 1e-4 ? 1e-4 : rawDtSec > 0.25 ? 0.25 : rawDtSec;

    let fx: number;
    let fy: number;
    if (!this.initialized) {
      this.initialized = true;
      this.prevX = rawX;
      this.prevY = rawY;
      this.prevDx = 0;
      this.prevDy = 0;
      fx = rawX;
      fy = rawY;
      this.arcAccum = Math.max(0.5, cfg.baseRadius * 2 * cfg.spacingRatio);
    } else {
      const rawDx = (rawX - this.prevX) / dt;
      const rawDy = (rawY - this.prevY) / dt;
      const aD = StudioPackedDabPipeline.alpha(cfg.dCutoffHz, dt);
      const edx = this.prevDx + aD * (rawDx - this.prevDx);
      const edy = this.prevDy + aD * (rawDy - this.prevDy);
      const speed = Math.sqrt(edx * edx + edy * edy);
      const cutoff = Math.max(0.05, cfg.minCutoffHz) + Math.max(0, cfg.betaSpeed) * speed;
      const a = StudioPackedDabPipeline.alpha(cutoff, dt);
      fx = this.prevX + a * (rawX - this.prevX);
      fy = this.prevY + a * (rawY - this.prevY);
      this.prevX = fx;
      this.prevY = fy;
      this.prevDx = edx;
      this.prevDy = edy;
    }

    if (this.pointCount === 0) {
      for (let k = 0; k < 4; k += 1) {
        this.ringX[k] = fx;
        this.ringY[k] = fy;
        this.ringP[k] = p;
        this.ringTx[k] = tx;
        this.ringTy[k] = ty;
        this.ringDt[k] = dt;
      }
    } else {
      this.ringX[0] = this.ringX[1];
      this.ringX[1] = this.ringX[2];
      this.ringX[2] = this.ringX[3];
      this.ringX[3] = fx;
      this.ringY[0] = this.ringY[1];
      this.ringY[1] = this.ringY[2];
      this.ringY[2] = this.ringY[3];
      this.ringY[3] = fy;
      this.ringP[0] = this.ringP[1];
      this.ringP[1] = this.ringP[2];
      this.ringP[2] = this.ringP[3];
      this.ringP[3] = p;
      this.ringTx[0] = this.ringTx[1];
      this.ringTx[1] = this.ringTx[2];
      this.ringTx[2] = this.ringTx[3];
      this.ringTx[3] = tx;
      this.ringTy[0] = this.ringTy[1];
      this.ringTy[1] = this.ringTy[2];
      this.ringTy[2] = this.ringTy[3];
      this.ringTy[3] = ty;
      this.ringDt[0] = this.ringDt[1];
      this.ringDt[1] = this.ringDt[2];
      this.ringDt[2] = this.ringDt[3];
      this.ringDt[3] = dt;
    }

    const isFirst = this.pointCount === 0;
    this.pointCount += 1;
    const baseR = Math.max(0.25, cfg.baseRadius);
    const spacingPx = Math.max(0.5, baseR * 2 * Math.min(2, Math.max(0.05, cfg.spacingRatio)));
    const subs = isFirst ? 1 : Math.min(16, Math.max(1, cfg.subdivisionsPerSpan));

    const p0x = this.ringX[0];
    const p0y = this.ringY[0];
    const p1x = this.ringX[1];
    const p1y = this.ringY[1];
    const p2x = this.ringX[2];
    const p2y = this.ringY[2];
    const p3x = this.ringX[3];
    const p3y = this.ringY[3];

    const dt01 = Math.max(1e-4, Math.sqrt(Math.sqrt((p1x - p0x) * (p1x - p0x) + (p1y - p0y) * (p1y - p0y))));
    const dt12 = Math.max(1e-4, Math.sqrt(Math.sqrt((p2x - p1x) * (p2x - p1x) + (p2y - p1y) * (p2y - p1y))));
    const dt23 = Math.max(1e-4, Math.sqrt(Math.sqrt((p3x - p2x) * (p3x - p2x) + (p3y - p2y) * (p3y - p2y))));
    const t1 = dt01;
    const t2 = t1 + dt12;
    const t3 = t2 + dt23;
    const segDt = Math.max(1e-4, this.ringDt[2] / subs);

    let emitted = 0;
    for (let s = 0; s < subs; s += 1) {
      const tNorm = isFirst ? 1 : (s + 1) / subs;
      let sx: number;
      let sy: number;
      if (isFirst) {
        sx = fx;
        sy = fy;
      } else {
        const t = t1 + tNorm * dt12;
        const a1x = ((t1 - t) * p0x + t * p1x) / t1;
        const a1y = ((t1 - t) * p0y + t * p1y) / t1;
        const a2x = ((t2 - t) * p1x + (t - t1) * p2x) / dt12;
        const a2y = ((t2 - t) * p1y + (t - t1) * p2y) / dt12;
        const a3x = ((t3 - t) * p2x + (t - t2) * p3x) / dt23;
        const a3y = ((t3 - t) * p2y + (t - t2) * p3y) / dt23;
        const b1x = ((t2 - t) * a1x + t * a2x) / t2;
        const b1y = ((t2 - t) * a1y + t * a2y) / t2;
        const b2x = ((t3 - t) * a2x + (t - t1) * a3x) / (t3 - t1);
        const b2y = ((t3 - t) * a2y + (t - t1) * a3y) / (t3 - t1);
        sx = ((t2 - t) * b1x + (t - t1) * b2x) / dt12;
        sy = ((t2 - t) * b1y + (t - t1) * b2y) / dt12;
      }

      const sp = this.ringP[1] + (this.ringP[2] - this.ringP[1]) * tNorm;
      const stx = this.ringTx[1] + (this.ringTx[2] - this.ringTx[1]) * tNorm;
      const sty = this.ringTy[1] + (this.ringTy[2] - this.ringTy[1]) * tNorm;
      const dx = this.hasLast ? sx - this.lastX : 0;
      const dy = this.hasLast ? sy - this.lastY : 0;
      const segLen = Math.sqrt(dx * dx + dy * dy);
      this.arcAccum += segLen;

      if (this.arcAccum >= spacingPx) {
        const speed = this.hasLast ? segLen / segDt : 0;
        const vNorm = speed > 2400 ? 1 : speed / 2400;
        const pShaped = cfg.pressureGamma === 1 ? sp : Math.pow(sp, Math.max(0.25, cfg.pressureGamma));
        const radius = Math.max(0.25, baseR * pShaped * (1 - Math.min(0.85, Math.max(0, cfg.velocityThinning)) * vNorm));
        const angle = segLen > 1e-4 ? Math.atan2(dy, dx) : 0;
        const seedFlags = ((cfg.baseSeed + this.emittedTotal) ^ cfg.modeFlags) & 0x00ff_ffff;
        if (ring.pushDab(sx, sy, radius, sp, stx, sty, angle, seedFlags)) {
          this.markDirty(sx, sy, radius);
          this.emittedTotal += 1;
          emitted += 1;
        }
        this.arcAccum = 0;
      }
      this.lastX = sx;
      this.lastY = sy;
      this.hasLast = true;
    }
    return emitted;
  }
}
