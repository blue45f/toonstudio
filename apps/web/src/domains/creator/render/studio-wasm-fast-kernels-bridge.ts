/**
 * Zero-alloc TypeScript bridge for `crates/studio-wasm64-fast-kernels`.
 *
 * Prefers `wasm32-simd128` (and optional `memory64` builds when available) and falls back
 * transparently to deterministic zero-alloc TypeScript implementations when `.wasm` has not
 * been compiled or loaded yet in the host environment.
 */

export const LUMINOUS_ROUND_STEPS = 24;
export const LUMINOUS_ROUND_CAP_FLOATS = LUMINOUS_ROUND_STEPS * 2;
export const LUMINOUS_QUAD_FLOATS = 8;
export const OIL_FIXED_MAX_LOAD = 0.62;
export const OIL_WIDTH_BUCKET_SIZE = 4.0;
export const OIL_WIDTH_BUCKETS = 8;
export const MEDIA_DAB_INPUT_STRIDE_F32 = 5;
export const MEDIA_DAB_OUTPUT_STRIDE_F32 = 2;

const QUANTIZE_SCALE = 10_000;
const POINT_EPS = 1e-6;
const ROUND_COS_24 = new Float32Array(LUMINOUS_ROUND_STEPS);
const ROUND_SIN_24 = new Float32Array(LUMINOUS_ROUND_STEPS);
for (let i = 0; i < LUMINOUS_ROUND_STEPS; i += 1) {
  const angle = (Math.PI * 2 * i) / LUMINOUS_ROUND_STEPS;
  ROUND_COS_24[i] = Math.cos(angle);
  ROUND_SIN_24[i] = Math.sin(angle);
}

export interface StudioWasmFastKernelExports {
  readonly memory: WebAssembly.Memory;
  readonly wasm_fast_alloc?: (bytes: number) => number;
  readonly wasm_fast_free?: (ptr: number, bytes: number) => void;
  readonly wasm_fast_luminous_extrude_section_f32?: (
    sectionsPtr: number,
    sectionCount: number,
    outQuadsPtr: number,
  ) => number;
  readonly wasm_fast_luminous_round_cap_f32?: (
    cx: number,
    cy: number,
    radius: number,
    outCapPtr: number,
  ) => number;
  readonly wasm_fast_oil_band_runs_i8?: (
    loadsPtr: number,
    widthsPtr: number,
    count: number,
    loadBands: number,
    dryLiftoff: number,
    hysteresis: number,
    outBandsPtr: number,
    outBucketsPtr: number,
  ) => number;
  readonly wasm_fast_media_dab_modulate_batch_f32?: (
    mode: number,
    seed: number,
    paramY: number,
    paramZ: number,
    strength: number,
    pressure: number,
    flow: number,
    hardness: number,
    inputsPtr: number,
    sampleCount: number,
    outPtr: number,
  ) => number;
  readonly wasm_fast_build_pressure_lut_256?: (
    deadzone: number,
    saturation: number,
    gamma: number,
    outLutPtr: number,
  ) => number;
}

export type StudioFastKernelBackendMode = "wasm-simd128" | "wasm-memory64" | "ts-fallback";

export interface StudioWasmFastKernelBridgeState {
  mode: StudioFastKernelBackendMode;
  exports: StudioWasmFastKernelExports | null;
}

const activeBridge: StudioWasmFastKernelBridgeState = {
  mode: "ts-fallback",
  exports: null,
};

export function installStudioWasmFastKernels(
  exports: StudioWasmFastKernelExports | null,
  mode: Exclude<StudioFastKernelBackendMode, "ts-fallback"> = "wasm-simd128",
): void {
  if (!exports) {
    activeBridge.exports = null;
    activeBridge.mode = "ts-fallback";
    return;
  }
  activeBridge.exports = exports;
  activeBridge.mode = mode;
}

export function getStudioWasmFastKernelMode(): StudioFastKernelBackendMode {
  return activeBridge.mode;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function quantizeLuminous(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * QUANTIZE_SCALE) / QUANTIZE_SCALE;
  return r === 0 ? 0 : r;
}

function signedArea(pts: Float32Array, offset: number, count: number): number {
  if (count < 3) return 0;
  let sum = 0;
  for (let i = 0; i < count; i += 1) {
    const j = (i + 1) % count;
    const x0 = pts[offset + i * 2]!;
    const y0 = pts[offset + i * 2 + 1]!;
    const x1 = pts[offset + j * 2]!;
    const y1 = pts[offset + j * 2 + 1]!;
    sum += x0 * y1 - x1 * y0;
  }
  return 0.5 * sum;
}

function normalizeCcwInPlace(pts: Float32Array, offset: number, count: number): void {
  if (signedArea(pts, offset, count) < 0) {
    for (let i = 0; i < (count >> 1); i += 1) {
      const j = count - 1 - i;
      const xi = offset + i * 2;
      const xj = offset + j * 2;
      const tx = pts[xi]!;
      const ty = pts[xi + 1]!;
      pts[xi] = pts[xj]!;
      pts[xi + 1] = pts[xj + 1]!;
      pts[xj] = tx;
      pts[xj + 1] = ty;
    }
  }
}

export function hash2U32(px: number, py: number, seed: number): number {
  const ix = Math.floor(px) | 0;
  const iy = Math.floor(py) | 0;
  let h =
    Math.imul(ix, 374_761_393)
    ^ Math.imul(iy, 668_265_263)
    ^ Math.imul(seed | 0, 2_246_822_519);
  h = Math.imul(h ^ (h >>> 13), 1_274_126_177);
  h ^= h >>> 16;
  return (h & 0x00ff_ffff) / 16_777_215;
}

function valueNoise2d(px: number, py: number, seed: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2U32(ix, iy, seed);
  const b = hash2U32(ix + 1, iy, seed);
  const c = hash2U32(ix, iy + 1, seed);
  const d = hash2U32(ix + 1, iy + 1, seed);
  return mix(mix(a, b, ux), mix(c, d, ux), uy);
}

function fbm2d(px: number, py: number, seed: number): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 3; i += 1) {
    value += amp * valueNoise2d(px * freq, py * freq, (seed + i * 17) >>> 0);
    freq *= 2.07;
    amp *= 0.5;
  }
  return value;
}

export function fastExtrudeLuminousSections(
  sections6f32: Float32Array,
  sectionCount: number,
  outQuads8f32: Float32Array,
): number {
  if (sectionCount <= 0) return 0;
  const ex = activeBridge.exports;
  if (ex?.wasm_fast_luminous_extrude_section_f32 && ex.wasm_fast_alloc && ex.wasm_fast_free) {
    const inBytes = sectionCount * 6 * 4;
    const outBytes = sectionCount * LUMINOUS_QUAD_FLOATS * 4;
    const inPtr = ex.wasm_fast_alloc(inBytes);
    const outPtr = ex.wasm_fast_alloc(outBytes);
    if (inPtr && outPtr) {
      try {
        new Float32Array(ex.memory.buffer, inPtr, sectionCount * 6).set(
          sections6f32.subarray(0, sectionCount * 6),
        );
        const emitted = ex.wasm_fast_luminous_extrude_section_f32(inPtr, sectionCount, outPtr);
        if (emitted >= 0) {
          outQuads8f32.set(new Float32Array(ex.memory.buffer, outPtr, emitted * LUMINOUS_QUAD_FLOATS));
          return emitted;
        }
      } finally {
        ex.wasm_fast_free(outPtr, outBytes);
        ex.wasm_fast_free(inPtr, inBytes);
      }
    }
  }

  let emitted = 0;
  for (let i = 0; i < sectionCount; i += 1) {
    const s = i * 6;
    const x0 = sections6f32[s]!;
    const y0 = sections6f32[s + 1]!;
    const r0 = Math.max(0, sections6f32[s + 2]!);
    const x1 = sections6f32[s + 3]!;
    const y1 = sections6f32[s + 4]!;
    const r1 = Math.max(0, sections6f32[s + 5]!);
    const dx = x1 - x0;
    const dy = y1 - y0;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= POINT_EPS * POINT_EPS || (r0 <= POINT_EPS && r1 <= POINT_EPS)) continue;
    const invLen = 1 / Math.sqrt(lenSq);
    const nx = -dy * invLen;
    const ny = dx * invLen;
    const d = emitted * LUMINOUS_QUAD_FLOATS;
    outQuads8f32[d] = quantizeLuminous(x0 + nx * r0);
    outQuads8f32[d + 1] = quantizeLuminous(y0 + ny * r0);
    outQuads8f32[d + 2] = quantizeLuminous(x1 + nx * r1);
    outQuads8f32[d + 3] = quantizeLuminous(y1 + ny * r1);
    outQuads8f32[d + 4] = quantizeLuminous(x1 - nx * r1);
    outQuads8f32[d + 5] = quantizeLuminous(y1 - ny * r1);
    outQuads8f32[d + 6] = quantizeLuminous(x0 - nx * r0);
    outQuads8f32[d + 7] = quantizeLuminous(y0 - ny * r0);
    normalizeCcwInPlace(outQuads8f32, d, 4);
    emitted += 1;
  }
  return emitted;
}

export function fastEmitLuminousRoundCap(
  cx: number,
  cy: number,
  radius: number,
  outCap48f32: Float32Array,
): number {
  if (radius <= POINT_EPS) return 0;
  const ex = activeBridge.exports;
  if (ex?.wasm_fast_luminous_round_cap_f32 && ex.wasm_fast_alloc && ex.wasm_fast_free) {
    const outBytes = LUMINOUS_ROUND_CAP_FLOATS * 4;
    const outPtr = ex.wasm_fast_alloc(outBytes);
    if (outPtr) {
      try {
        const verts = ex.wasm_fast_luminous_round_cap_f32(cx, cy, radius, outPtr);
        if (verts >= 0) {
          outCap48f32.set(new Float32Array(ex.memory.buffer, outPtr, LUMINOUS_ROUND_CAP_FLOATS));
          return verts;
        }
      } finally {
        ex.wasm_fast_free(outPtr, outBytes);
      }
    }
  }
  for (let i = 0; i < LUMINOUS_ROUND_STEPS; i += 1) {
    outCap48f32[i * 2] = quantizeLuminous(cx + ROUND_COS_24[i]! * radius);
    outCap48f32[i * 2 + 1] = quantizeLuminous(cy + ROUND_SIN_24[i]! * radius);
  }
  normalizeCcwInPlace(outCap48f32, 0, LUMINOUS_ROUND_STEPS);
  return LUMINOUS_ROUND_STEPS;
}

export function fastOilBandRunsI8(
  loads: Float32Array,
  widths: Float32Array,
  count: number,
  loadBands: number,
  dryLiftoff: number,
  hysteresis: number,
  outBands: Int8Array,
  outBuckets: Int8Array,
): number {
  if (count <= 0) return 0;
  const ex = activeBridge.exports;
  if (ex?.wasm_fast_oil_band_runs_i8 && ex.wasm_fast_alloc && ex.wasm_fast_free) {
    const fBytes = count * 4;
    const lPtr = ex.wasm_fast_alloc(fBytes);
    const wPtr = ex.wasm_fast_alloc(fBytes);
    const bPtr = ex.wasm_fast_alloc(count);
    const kPtr = ex.wasm_fast_alloc(count);
    if (lPtr && wPtr && bPtr && kPtr) {
      try {
        new Float32Array(ex.memory.buffer, lPtr, count).set(loads.subarray(0, count));
        new Float32Array(ex.memory.buffer, wPtr, count).set(widths.subarray(0, count));
        const active = ex.wasm_fast_oil_band_runs_i8(
          lPtr,
          wPtr,
          count,
          loadBands,
          dryLiftoff,
          hysteresis,
          bPtr,
          kPtr,
        );
        if (active >= 0) {
          outBands.set(new Int8Array(ex.memory.buffer, bPtr, count));
          outBuckets.set(new Int8Array(ex.memory.buffer, kPtr, count));
          return active;
        }
      } finally {
        ex.wasm_fast_free(kPtr, count);
        ex.wasm_fast_free(bPtr, count);
        ex.wasm_fast_free(wPtr, fBytes);
        ex.wasm_fast_free(lPtr, fBytes);
      }
    }
  }

  const inv = 1 / OIL_FIXED_MAX_LOAD;
  const maxBand = loadBands - 1;
  let held = -1;
  let active = 0;
  for (let i = 0; i < count; i += 1) {
    const norm = loads[i]! * inv;
    if (norm < dryLiftoff) {
      held = -1;
      outBands[i] = -1;
      outBuckets[i] = -1;
      continue;
    }
    const sc = norm * loadBands;
    const raw = Math.min(maxBand, Math.max(0, Math.floor(sc)));
    const band =
      held < 0
      || (raw > held && sc >= held + 1 + hysteresis)
      || (raw < held && sc <= held - hysteresis)
        ? raw
        : held;
    held = band;
    const wb = Math.min(OIL_WIDTH_BUCKETS - 1, Math.floor(Math.max(0, widths[i]!) / OIL_WIDTH_BUCKET_SIZE));
    outBands[i] = band;
    outBuckets[i] = wb;
    active += 1;
  }
  return active;
}

export function fastMediaDabModulateBatch(
  mode: number,
  seed: number,
  paramY: number,
  paramZ: number,
  strength: number,
  pressure: number,
  flow: number,
  hardness: number,
  inputs5f32: Float32Array,
  sampleCount: number,
  out2f32: Float32Array,
): number {
  if (sampleCount <= 0) return 0;
  const ex = activeBridge.exports;
  if (ex?.wasm_fast_media_dab_modulate_batch_f32 && ex.wasm_fast_alloc && ex.wasm_fast_free) {
    const inBytes = sampleCount * MEDIA_DAB_INPUT_STRIDE_F32 * 4;
    const outBytes = sampleCount * MEDIA_DAB_OUTPUT_STRIDE_F32 * 4;
    const inPtr = ex.wasm_fast_alloc(inBytes);
    const outPtr = ex.wasm_fast_alloc(outBytes);
    if (inPtr && outPtr) {
      try {
        new Float32Array(ex.memory.buffer, inPtr, sampleCount * MEDIA_DAB_INPUT_STRIDE_F32).set(
          inputs5f32.subarray(0, sampleCount * MEDIA_DAB_INPUT_STRIDE_F32),
        );
        const processed = ex.wasm_fast_media_dab_modulate_batch_f32(
          mode,
          seed >>> 0,
          paramY,
          paramZ,
          strength,
          pressure,
          flow,
          hardness,
          inPtr,
          sampleCount,
          outPtr,
        );
        if (processed >= 0) {
          out2f32.set(new Float32Array(ex.memory.buffer, outPtr, processed * MEDIA_DAB_OUTPUT_STRIDE_F32));
          return processed;
        }
      } finally {
        ex.wasm_fast_free(outPtr, outBytes);
        ex.wasm_fast_free(inPtr, inBytes);
      }
    }
  }

  const s = clamp01(strength);
  const p = clamp01(pressure);
  const f = clamp01(flow);
  const h = clamp01(hardness);
  const uSeed = seed >>> 0;

  for (let i = 0; i < sampleCount; i += 1) {
    const src = i * MEDIA_DAB_INPUT_STRIDE_F32;
    const docX = inputs5f32[src]!;
    const docY = inputs5f32[src + 1]!;
    const localX = inputs5f32[src + 2]!;
    const localY = inputs5f32[src + 3]!;
    const along = inputs5f32[src + 4]!;
    const dist = Math.hypot(localX, localY);

    let cov = 1;
    let tint = 1;
    if (mode === 1) {
      const tooth = fbm2d(docX * 0.24, docY * 0.24, uSeed);
      const edgeWarp = (valueNoise2d(docX * 0.16, docY * 0.16, (uSeed ^ 0x9e37_79b1) >>> 0) - 0.5) * 0.16;
      const wetRim = smoothstep(0.54, 0.92, dist + edgeWarp) * (1 - smoothstep(0.92, 1, dist + edgeWarp));
      cov = Math.min(2, Math.max(0, mix(0.72, 1.18, 1 - tooth) * (1 + s * 0.78 * wetRim)));
      tint = mix(1, 0.8, wetRim * s) * mix(0.94, 1.04, tooth);
    } else if (mode === 2) {
      const rakeFreq = Math.max(5, paramZ);
      const dragNoise = valueNoise2d(along * 2.5 + docX * 0.08, localY * 0.6 + docY * 0.08, uSeed);
      const phase1 = localY * rakeFreq * Math.PI + dragNoise * 2.3;
      const phase2 = localY * rakeFreq * 2.13 * Math.PI - dragNoise * 1.4 + along * 0.9;
      const ridge = Math.min(1, Math.max(0, 0.62 * (0.5 + 0.5 * Math.sin(phase1)) + 0.38 * (0.5 + 0.5 * Math.sin(phase2))));
      const ridgeSlope = Math.min(1, Math.max(-1, 0.62 * Math.cos(phase1) + 0.38 * Math.cos(phase2)));
      const normalShade = 1 + ridgeSlope * 0.14 * Math.min(1, Math.max(0.25, p));
      const tuftMask = smoothstep(0.08, 0.42, ridge + p * 0.28);
      cov = mix(0.48, 1, tuftMask) * (1 - smoothstep(0.76, 1, dist));
      tint = Math.min(1.18, Math.max(0.72, normalShade * mix(0.9, 1.08, ridge)));
    } else if (mode === 3) {
      const tooth = fbm2d(docX * 0.32, docY * 0.44, uSeed);
      const threshold = Math.min(0.88, Math.max(0.1, paramY * (1.12 - p * 0.76)));
      cov = smoothstep(threshold - 0.24, threshold + 0.2, tooth);
      tint = mix(0.92, 1.04, tooth);
    } else if (mode === 4) {
      const dirX = along * 0.62 + docX * 0.52;
      const dirY = localY * 0.95 + docY * 0.68;
      const tooth = valueNoise2d(dirX, dirY, uSeed) * 0.55
        + valueNoise2d(dirX * 2.41 + 3.7, dirY * 2.41 - 9.1, (uSeed ^ 0x517c_c1b7) >>> 0) * 0.45;
      const threshold = Math.min(0.86, Math.max(0.06, paramY * (1.06 - p * 0.68)));
      cov = smoothstep(threshold - 0.12, threshold + 0.12, tooth);
      tint = Math.min(1.08, Math.max(0.88, 1 + (tooth - 0.5) * 0.12 * p));
    } else if (mode === 5) {
      const felt = valueNoise2d(along * 0.85 + docX * 0.12, localY * 6.5 + docY * 0.12, uSeed);
      const bleedRim = smoothstep(0.74, 0.96, dist) * (1 - smoothstep(0.96, 1, dist));
      cov = mix(0.92, 1.03, felt) * (1 + bleedRim * 0.14);
      tint = mix(0.96, 1.02, felt) * (1 - bleedRim * 0.06);
    } else if (mode === 6) {
      const gauss = Math.exp(-dist * dist * (2.6 + (1 - h) * 2.2));
      const dither = (hash2U32(docX, docY, uSeed) - 0.5) * 0.08;
      cov = clamp01(gauss * f + dither * f);
      tint = 1 + dither * 0.25;
    }

    const dst = i * MEDIA_DAB_OUTPUT_STRIDE_F32;
    out2f32[dst] = cov;
    out2f32[dst + 1] = tint;
  }

  return sampleCount;
}
