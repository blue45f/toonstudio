/**
 * `crates/studio-wasm64-fast-kernels/src/physics_media_kernels.rs` 2차 실물 커널 4종과
 * 정밀 동등성을 보장하는 순수 JS 레퍼런스/폴백 구현 및 공통 입력 검증기.
 */

export const WAVE2_XPBD_MAX_ITERATIONS = 256 as const;
export const WAVE2_PHOTO_SKETCH_MAX_RADIUS = 64 as const;
export const WAVE2_FOLEY_MAX_SAMPLES = 4096 as const;
export const WAVE2_FOLEY_STATE_LEN = 8 as const;
export const WAVE2_FOLEY_DEFAULT_SEED = 0x6d2b_79f5 as const;

const DEQUE_RING_CAP = 256;
const DEQUE_RING_MASK = DEQUE_RING_CAP - 1;
const MIN_DISTANCE_SQ = Math.fround(1e-12);
const MIN_DISTANCE = Math.fround(1e-6);
const HALF_PI_F32 = Math.fround(Math.PI / 2);
const TWO_PI_F32 = Math.fround(Math.PI * 2);
const FRAC_1_SQRT_2_F32 = Math.fround(Math.SQRT1_2);
const MAX_TILT_RAD = Math.fround(1.6);
const MIN_SAMPLE_RATE = 8_000;
const MAX_SAMPLE_RATE = 192_000;

const INV_LN2_F32 = Math.fround(1.44269504);
const LN2_HI_F32 = Math.fround(0.69314575);
const LN2_LO_F32 = Math.fround(1.4286068e-6);
const F32_HALF = Math.fround(0.5);
const F32_INV6 = Math.fround(1 / 6);
const F32_INV24 = Math.fround(1 / 24);
const F32_INV120 = Math.fround(1 / 120);
const F32_INV720 = Math.fround(1 / 720);

const f32 = (v: number): number => Math.fround(v);
const clamp01F32 = (vIn: number): number => {
  const v = f32(vIn);
  return !Number.isFinite(v) || v <= 0 ? 0 : v >= 1 ? 1 : v;
};
const clampF32 = (vIn: number, lo: number, hi: number): number => {
  const v = f32(vIn);
  return !Number.isFinite(v) || v < lo ? lo : v > hi ? hi : v;
};
const roundClampU8F32 = (vIn: number): number => {
  const v = f32(vIn);
  return !Number.isFinite(v) || v <= 0 ? 0 : v >= 255 ? 255 : Math.trunc(f32(v + F32_HALF));
};
const DENORMAL_FLOOR_F32 = Math.fround(1e-20);
const flushDenormalF32 = (v: number): number =>
  !Number.isFinite(v) || Math.abs(v) < DENORMAL_FLOOR_F32 ? 0 : f32(v);

function expNegF32(xInput: number): number {
  const x = f32(xInput);
  if (!Number.isFinite(x) || x >= 88.0) return 0;
  if (x <= 0.0) return 1;
  const k = Math.trunc(f32(f32(x * INV_LN2_F32) + F32_HALF));
  if (k >= 127) return 0;
  const kf = f32(k);
  const r = f32(f32(x - f32(kf * LN2_HI_F32)) - f32(kf * LN2_LO_F32));
  const p6 = f32(F32_INV120 - f32(r * F32_INV720));
  const p5 = f32(F32_INV24 - f32(r * p6));
  const p4 = f32(F32_INV6 - f32(r * p5));
  const p3 = f32(F32_HALF - f32(r * p4));
  const p2 = f32(1.0 - f32(r * p3));
  const poly = f32(1.0 - f32(r * p2));
  const out = f32(poly * f32(Math.pow(2, -k)));
  return out > 0 ? out : 0;
}

function sinCosF32(xInput: number): readonly [number, number] {
  const x = f32(xInput);
  if (!Number.isFinite(x)) return [0, 1];
  const PI64 = Math.PI;
  const TWO_PI64 = Math.PI * 2;
  const HALF_PI64 = Math.PI / 2;
  let a = x - Math.trunc(x / TWO_PI64) * TWO_PI64;
  if (a < 0) a += TWO_PI64;
  let sinSign = 1;
  let cosSign = 1;
  if (a > PI64) { a -= PI64; sinSign = -1; cosSign = -1; }
  if (a > HALF_PI64) { a = PI64 - a; cosSign = -cosSign; }
  const swap = a > Math.PI / 4;
  const u = swap ? HALF_PI64 - a : a;
  const u2 = u * u;
  const s = u * (1 + u2 * (-1 / 6 + u2 * (1 / 120 + u2 * (-1 / 5040 + u2 * (1 / 362880 - u2 / 39916800)))));
  const c = 1 + u2 * (-0.5 + u2 * (1 / 24 + u2 * (-1 / 720 + u2 * (1 / 40320 - u2 / 3628800))));
  return [f32(sinSign * (swap ? c : s)), f32(cosSign * (swap ? s : c))];
}

/** 분리(detached)된 ArrayBuffer 기반 TypedArray 접근을 실행 전에 차단한다. */
export function assertAttachedBuffer(view: ArrayBufferView, label: string): void {
  const buf = view.buffer;
  const isDetached =
    ("detached" in buf && Boolean((buf as ArrayBuffer & { readonly detached?: boolean }).detached)) ||
    (buf.byteLength === 0 && view.byteLength > 0);
  if (isDetached) throw new RangeError(`${label} 버퍼가 이미 분리(detached)돼 사용할 수 없어요.`);
}

/** 동일 ArrayBuffer 위의 겹치는 슬라이스(별칭) 전달을 사전 차단한다. */
export function assertDisjointViews(a: ArrayBufferView, b: ArrayBufferView, labelA: string, labelB: string): void {
  if (a.buffer !== b.buffer || a.byteLength === 0 || b.byteLength === 0) return;
  if (a.byteOffset < b.byteOffset + b.byteLength && b.byteOffset < a.byteOffset + a.byteLength) {
    throw new RangeError(`${labelA}와 ${labelB} 버퍼 영역이 서로 겹치면 안 돼요.`);
  }
}

export function validateWave2GridDims(width: number, height: number): number {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || !Number.isSafeInteger(width * height * 16)) {
    throw new RangeError(`유효하지 않은 Wave-2 격자 해상도예요: ${String(width)}x${String(height)}`);
  }
  return width * height;
}

export function validateXpbdArgs(
  positions: Float32Array, invMass: Float32Array, edges: Uint32Array, restLengths: Float32Array,
  vertexCount: number, edgeCount: number, iterations: number, compliance: number, dt: number,
): void {
  assertAttachedBuffer(positions, "XPBD positions");
  assertAttachedBuffer(invMass, "XPBD invMass");
  assertAttachedBuffer(edges, "XPBD edges");
  assertAttachedBuffer(restLengths, "XPBD restLengths");
  assertDisjointViews(positions, invMass, "positions", "invMass");
  assertDisjointViews(positions, edges, "positions", "edges");
  assertDisjointViews(positions, restLengths, "positions", "restLengths");
  if (!Number.isInteger(vertexCount) || vertexCount <= 0 || !Number.isSafeInteger(vertexCount * 12)) {
    throw new RangeError(`유효하지 않은 XPBD vertexCount: ${String(vertexCount)}`);
  }
  if (!Number.isInteger(edgeCount) || edgeCount < 0 || !Number.isSafeInteger(edgeCount * 8)) {
    throw new RangeError(`유효하지 않은 XPBD edgeCount: ${String(edgeCount)}`);
  }
  if (!Number.isInteger(iterations) || iterations <= 0 || iterations > WAVE2_XPBD_MAX_ITERATIONS) {
    throw new RangeError(`XPBD iterations는 1..${String(WAVE2_XPBD_MAX_ITERATIONS)} 정수여야 해요.`);
  }
  if (!Number.isFinite(compliance) || compliance < 0 || !Number.isFinite(dt) || dt <= 0) {
    throw new RangeError("XPBD compliance(>=0) 또는 dt(>0)가 유효하지 않아요.");
  }
  if (positions.length !== vertexCount * 3 || invMass.length !== vertexCount || edges.length !== edgeCount * 2 || restLengths.length !== edgeCount) {
    throw new RangeError("XPBD 입력 버퍼 길이가 정점/엣지 수와 일치하지 않아요.");
  }
}

export function validateWetPaperArgs(
  pigmentIn: Float32Array, wetnessIn: Float32Array, paperGrain: Float32Array,
  pigmentOut: Float32Array, wetnessOut: Float32Array,
  width: number, height: number, diffusionRate: number, evaporationRate: number, backrunStrength: number,
): number {
  assertAttachedBuffer(pigmentIn, "wetPaper pigmentIn");
  assertAttachedBuffer(wetnessIn, "wetPaper wetnessIn");
  assertAttachedBuffer(paperGrain, "wetPaper paperGrain");
  assertAttachedBuffer(pigmentOut, "wetPaper pigmentOut");
  assertAttachedBuffer(wetnessOut, "wetPaper wetnessOut");
  assertDisjointViews(pigmentOut, pigmentIn, "pigmentOut", "pigmentIn");
  assertDisjointViews(pigmentOut, wetnessIn, "pigmentOut", "wetnessIn");
  assertDisjointViews(pigmentOut, paperGrain, "pigmentOut", "paperGrain");
  assertDisjointViews(pigmentOut, wetnessOut, "pigmentOut", "wetnessOut");
  assertDisjointViews(wetnessOut, pigmentIn, "wetnessOut", "pigmentIn");
  assertDisjointViews(wetnessOut, wetnessIn, "wetnessOut", "wetnessIn");
  assertDisjointViews(wetnessOut, paperGrain, "wetnessOut", "paperGrain");
  const pixelCount = validateWave2GridDims(width, height);
  if (
    pigmentIn.length !== pixelCount * 4 || pigmentOut.length !== pixelCount * 4 ||
    wetnessIn.length !== pixelCount || wetnessOut.length !== pixelCount || paperGrain.length !== pixelCount
  ) {
    throw new RangeError("습지 확산 입출력 버퍼 길이가 해상도와 일치하지 않아요.");
  }
  if (
    !Number.isFinite(diffusionRate) || diffusionRate < 0 || diffusionRate > 1 ||
    !Number.isFinite(evaporationRate) || evaporationRate < 0 || evaporationRate > 1 ||
    !Number.isFinite(backrunStrength) || backrunStrength < 0 || backrunStrength > 1
  ) {
    throw new RangeError("습지 확산 파라미터(diffusion/evaporation/backrun)는 [0, 1] 유한값이어야 해요.");
  }
  return pixelCount;
}

export function validatePhotoSketchArgs(
  srcRgba: Uint8Array, dstRgba: Uint8Array,
  width: number, height: number, radius: number, sensitivity: number, blackPoint: number,
): number {
  assertAttachedBuffer(srcRgba, "photoSketch srcRgba");
  assertAttachedBuffer(dstRgba, "photoSketch dstRgba");
  assertDisjointViews(srcRgba, dstRgba, "srcRgba", "dstRgba");
  const pixelCount = validateWave2GridDims(width, height);
  if (srcRgba.length !== pixelCount * 4 || dstRgba.length !== pixelCount * 4) {
    throw new RangeError("스케치 선화 추출 RGBA 버퍼 길이가 해상도와 일치하지 않아요.");
  }
  if (
    !Number.isInteger(radius) || radius <= 0 || radius > WAVE2_PHOTO_SKETCH_MAX_RADIUS ||
    !Number.isFinite(sensitivity) || sensitivity <= 0 || sensitivity > 10 ||
    !Number.isFinite(blackPoint) || blackPoint < 0 || blackPoint > 0.95
  ) {
    throw new RangeError("스케치 추출 파라미터(radius/sensitivity/blackPoint)가 유효하지 않아요.");
  }
  return pixelCount;
}

export function validateFoleyArgs(
  out: Float32Array, state: Float32Array, sampleCount: number, channels: 1 | 2,
  strokeSpeed: number, pressure: number, tiltRad: number, substrateRoughness: number, sampleRate: number,
): void {
  assertAttachedBuffer(out, "foley out");
  assertAttachedBuffer(state, "foley state");
  assertDisjointViews(out, state, "out", "state");
  if (!Number.isInteger(sampleCount) || sampleCount <= 0 || sampleCount > WAVE2_FOLEY_MAX_SAMPLES) {
    throw new RangeError(`Foley sampleCount는 1..${String(WAVE2_FOLEY_MAX_SAMPLES)} 정수여야 해요.`);
  }
  if (channels !== 1 && channels !== 2) {
    throw new RangeError(`Foley channels는 1 또는 2여야 해요: ${String(channels)}`);
  }
  if (out.length !== sampleCount * channels || state.length !== WAVE2_FOLEY_STATE_LEN) {
    throw new RangeError("Foley 출력 또는 상태 버퍼 길이가 규격과 일치하지 않아요.");
  }
  if (
    !Number.isFinite(strokeSpeed) || strokeSpeed < 0 ||
    !Number.isFinite(pressure) || pressure < 0 || pressure > 1 ||
    !Number.isFinite(tiltRad) || tiltRad < 0 || tiltRad > MAX_TILT_RAD ||
    !Number.isFinite(substrateRoughness) || substrateRoughness < 0 || substrateRoughness > 1 ||
    !Number.isFinite(sampleRate) || sampleRate < MIN_SAMPLE_RATE || sampleRate > MAX_SAMPLE_RATE
  ) {
    throw new RangeError("Foley DSP 파라미터가 유효한 범위를 벗어났어요.");
  }
}

/** 1. Rust `xpbd_cloth_distance_step`과 정밀 동등한 순수 JS 레퍼런스/폴백. */
export function xpbdClothDistanceStepJs(
  positions: Float32Array, invMass: Float32Array, edges: Uint32Array, restLengths: Float32Array,
  vertexCount: number, edgeCount: number, iterations: number, compliance: number, dt: number,
): number {
  validateXpbdArgs(positions, invMass, edges, restLengths, vertexCount, edgeCount, iterations, compliance, dt);
  const dtSq = f32(f32(dt) * f32(dt));
  const alphaTilde = dtSq > 0 ? f32(f32(compliance) / dtSq) : Number.NaN;
  if (!Number.isFinite(dtSq) || dtSq <= 0 || !Number.isFinite(alphaTilde)) {
    throw new RangeError("XPBD dt² 또는 alphaTilde가 유한하지 않아요.");
  }
  for (let i = 0; i < positions.length; i += 1) {
    if (!Number.isFinite(positions[i])) throw new RangeError(`XPBD positions[${String(i)}]가 비유한 값이에요.`);
  }
  for (let i = 0; i < invMass.length; i += 1) {
    if (!Number.isFinite(invMass[i]) || invMass[i] < 0) throw new RangeError(`XPBD invMass[${String(i)}]가 유효하지 않아요.`);
  }
  for (let e = 0; e < edgeCount; e += 1) {
    if (edges[e * 2] >= vertexCount || edges[e * 2 + 1] >= vertexCount) {
      throw new RangeError(`XPBD 엣지 ${String(e)}의 정점 인덱스가 범위를 초과했어요.`);
    }
    if (!Number.isFinite(restLengths[e]) || restLengths[e] < 0) {
      throw new RangeError(`XPBD restLengths[${String(e)}]가 유효하지 않아요.`);
    }
  }
  if (edgeCount === 0) return 0;

  const lambdas = new Float32Array(edgeCount);
  let solved = 0;
  for (let iter = 0; iter < iterations; iter += 1) {
    for (let e = 0; e < edgeCount; e += 1) {
      const a = edges[e * 2];
      const b = edges[e * 2 + 1];
      if (a === b) continue;
      const wa = f32(invMass[a]);
      const wb = f32(invMass[b]);
      const wSum = f32(wa + wb);
      if (!Number.isFinite(wSum) || wSum <= 0) continue;

      const a3 = a * 3;
      const b3 = b * 3;
      const dx = f32(positions[b3] - positions[a3]);
      const dy = f32(positions[b3 + 1] - positions[a3 + 1]);
      const dz = f32(positions[b3 + 2] - positions[a3 + 2]);
      const distSq = f32(f32(f32(dx * dx) + f32(dy * dy)) + f32(dz * dz));
      if (!Number.isFinite(distSq)) continue;
      const rest = f32(restLengths[e]);
      let dist: number;
      let nx: number;
      let ny: number;
      let nz: number;
      if (distSq <= MIN_DISTANCE_SQ) {
        if (rest <= 0) continue;
        dist = 0;
        nx = 1;
        ny = 0;
        nz = 0;
      } else {
        const d = f32(Math.sqrt(distSq));
        if (d <= MIN_DISTANCE) {
          if (rest <= 0) continue;
          dist = 0;
          nx = 1;
          ny = 0;
          nz = 0;
        } else {
          const invDist = f32(1 / d);
          dist = d;
          nx = f32(dx * invDist);
          ny = f32(dy * invDist);
          nz = f32(dz * invDist);
        }
      }

      const denom = f32(wSum + alphaTilde);
      if (!Number.isFinite(denom) || denom <= 0) continue;
      const cErr = f32(dist - rest);
      const dLambda = f32(f32(-cErr - f32(alphaTilde * lambdas[e])) / denom);
      if (!Number.isFinite(dLambda)) continue;
      const nextLambda = f32(lambdas[e] + dLambda);
      if (!Number.isFinite(nextLambda)) continue;
      lambdas[e] = nextLambda;

      if (wa > 0) {
        const sA = f32(wa * dLambda);
        positions[a3] = f32(positions[a3] - f32(nx * sA));
        positions[a3 + 1] = f32(positions[a3 + 1] - f32(ny * sA));
        positions[a3 + 2] = f32(positions[a3 + 2] - f32(nz * sA));
      }
      if (wb > 0) {
        const sB = f32(wb * dLambda);
        positions[b3] = f32(positions[b3] + f32(nx * sB));
        positions[b3 + 1] = f32(positions[b3 + 1] + f32(ny * sB));
        positions[b3 + 2] = f32(positions[b3 + 2] + f32(nz * sB));
      }
      solved += 1;
    }
  }
  return solved;
}

function wetPairFluxJs(wp: number, wq: number, gp: number, gq: number, diffRate: number): number {
  const perm = f32(1.0 - f32(f32(0.55) * f32(F32_HALF * f32(gp + gq))));
  const kWater = f32(f32(f32(f32(0.22) * diffRate) * f32(f32(0.25) + f32(f32(0.75) * f32(F32_HALF * f32(wp + wq))))) * perm);
  return f32(kWater * f32(wq - wp));
}

function pigmentPairFluxJs(
  cp: number, cq: number, wp: number, wq: number, gp: number, gq: number, diffRate: number, backrun: number,
): number {
  const wetLink = f32(F32_HALF * f32(wp + wq));
  if (wetLink <= 0) return 0;
  const perm = f32(1.0 - f32(f32(0.55) * f32(F32_HALF * f32(gp + gq))));
  const jDiff = f32(f32(f32(f32(f32(0.16) * diffRate) * wetLink) * perm) * f32(cq - cp));
  const advGain = f32(f32(f32(0.18) * backrun) * perm);
  const jAdv = wq > wp
    ? f32(Math.min(f32(0.18), f32(f32(advGain * wq) * f32(wq - wp))) * cq)
    : f32(-Math.min(f32(0.18), f32(f32(advGain * wp) * f32(wp - wq))) * cp);
  const lo = -Math.min(f32(f32(0.24) * cp), f32(f32(0.25) * f32(1.0 - cq)));
  const hi = Math.min(f32(f32(0.24) * cq), f32(f32(0.25) * f32(1.0 - cp)));
  return clampF32(f32(jDiff + jAdv), lo, hi);
}

/** 2. Rust `wet_paper_capillary_step`과 정밀 동등한 순수 JS 레퍼런스/폴백. */
export function wetPaperCapillaryStepJs(
  pigmentIn: Float32Array, wetnessIn: Float32Array, paperGrain: Float32Array,
  pigmentOut: Float32Array, wetnessOut: Float32Array,
  width: number, height: number, diffusionRate: number, evaporationRate: number, backrunStrength: number,
): number {
  const pixelCount = validateWetPaperArgs(
    pigmentIn, wetnessIn, paperGrain, pigmentOut, wetnessOut,
    width, height, diffusionRate, evaporationRate, backrunStrength,
  );
  const rgbaLen = pixelCount * 4;
  const diff = f32(diffusionRate);
  const evap = f32(evaporationRate);
  const backrun = f32(backrunStrength);
  for (let i = 0; i < rgbaLen; i += 1) {
    if (!Number.isFinite(pigmentIn[i])) throw new RangeError("pigmentIn에 비유한 값이 있어요.");
  }
  for (let i = 0; i < pixelCount; i += 1) {
    if (!Number.isFinite(wetnessIn[i]) || !Number.isFinite(paperGrain[i])) {
      throw new RangeError("wetnessIn 또는 paperGrain에 비유한 값이 있어요.");
    }
  }

  const neighbors = new Int32Array(4);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const p = row + x;
      const p4 = p * 4;
      const wp = clamp01F32(wetnessIn[p]);
      const gp = clamp01F32(paperGrain[p]);
      const cp0 = clamp01F32(pigmentIn[p4]);
      const cp1 = clamp01F32(pigmentIn[p4 + 1]);
      const cp2 = clamp01F32(pigmentIn[p4 + 2]);
      const cp3 = clamp01F32(pigmentIn[p4 + 3]);

      let dw = 0; let dc0 = 0; let dc1 = 0; let dc2 = 0; let dc3 = 0; let front = 0; let nCount = 0;
      if (x > 0) neighbors[nCount++] = p - 1;
      if (x + 1 < width) neighbors[nCount++] = p + 1;
      if (y > 0) neighbors[nCount++] = p - width;
      if (y + 1 < height) neighbors[nCount++] = p + width;

      for (let k = 0; k < nCount; k += 1) {
        const q = neighbors[k];
        const wq = clamp01F32(wetnessIn[q]);
        const gq = clamp01F32(paperGrain[q]);
        const q4 = q * 4;
        dw = f32(dw + wetPairFluxJs(wp, wq, gp, gq, diff));
        const drop = f32(wp - wq);
        if (drop > front) front = drop;
        dc0 = f32(dc0 + pigmentPairFluxJs(cp0, clamp01F32(pigmentIn[q4]), wp, wq, gp, gq, diff, backrun));
        dc1 = f32(dc1 + pigmentPairFluxJs(cp1, clamp01F32(pigmentIn[q4 + 1]), wp, wq, gp, gq, diff, backrun));
        dc2 = f32(dc2 + pigmentPairFluxJs(cp2, clamp01F32(pigmentIn[q4 + 2]), wp, wq, gp, gq, diff, backrun));
        dc3 = f32(dc3 + pigmentPairFluxJs(cp3, clamp01F32(pigmentIn[q4 + 3]), wp, wq, gp, gq, diff, backrun));
      }

      const wDiffused = clamp01F32(f32(wp + dw));
      const evapFactor = f32(1.0 - f32(evap * f32(f32(0.15) + f32(f32(f32(0.15) * backrun) * clamp01F32(front)))));
      wetnessOut[p] = clamp01F32(f32(wDiffused * evapFactor));
      pigmentOut[p4] = clamp01F32(f32(cp0 + dc0));
      pigmentOut[p4 + 1] = clamp01F32(f32(cp1 + dc1));
      pigmentOut[p4 + 2] = clamp01F32(f32(cp2 + dc2));
      pigmentOut[p4 + 3] = clamp01F32(f32(cp3 + dc3));
    }
  }
  return pixelCount;
}

/** 3. Rust `photo_sketch_extract_lines`와 정밀 동등한 순수 JS 레퍼런스/폴백. */
export function photoSketchExtractLinesJs(
  srcRgba: Uint8Array, dstRgba: Uint8Array,
  width: number, height: number, radius: number, sensitivity: number, blackPoint: number,
): number {
  const pixelCount = validatePhotoSketchArgs(srcRgba, dstRgba, width, height, radius, sensitivity, blackPoint);
  const sens = f32(sensitivity);
  const bp = f32(blackPoint);

  for (let p = 0; p < pixelCount; p += 1) {
    const off = p * 4;
    const a = srcRgba[off + 3];
    const luma = (54 * srcRgba[off] + 183 * srcRgba[off + 1] + 19 * srcRgba[off + 2] + 128) >> 8;
    const overWhite = a === 255 ? luma : Math.trunc((luma * a + 255 * (255 - a) + 127) / 255);
    dstRgba[off] = overWhite > 255 ? 255 : overWhite;
  }

  const posQ = new Int32Array(DEQUE_RING_CAP);
  const valQ = new Uint8Array(DEQUE_RING_CAP);

  for (let y = 0; y < height; y += 1) {
    const rowBase = y * width;
    let sum = 0; let count = 0;
    for (let x = 0; x <= Math.min(radius, width - 1); x += 1) { sum += dstRgba[(rowBase + x) * 4]; count += 1; }
    for (let x = 0; x < width; x += 1) {
      if (x > 0) {
        if (x + radius < width) { sum += dstRgba[(rowBase + x + radius) * 4]; count += 1; }
        if (x > radius) { sum -= dstRgba[(rowBase + x - radius - 1) * 4]; count -= 1; }
      }
      dstRgba[(rowBase + x) * 4 + 1] = Math.trunc((sum + (count >> 1)) / count);
    }
    let head = 0; let tail = 0; let len = 0; let pushX = 0;
    for (let x = 0; x < width; x += 1) {
      const winEnd = Math.min(x + radius, width - 1);
      while (pushX <= winEnd) {
        const v = dstRgba[(rowBase + pushX) * 4];
        while (len > 0 && valQ[(tail - 1) & DEQUE_RING_MASK] <= v) { tail = (tail - 1) & DEQUE_RING_MASK; len -= 1; }
        posQ[tail] = pushX; valQ[tail] = v; tail = (tail + 1) & DEQUE_RING_MASK; len += 1; pushX += 1;
      }
      const winStart = Math.max(0, x - radius);
      while (len > 0 && posQ[head] < winStart) { head = (head + 1) & DEQUE_RING_MASK; len -= 1; }
      dstRgba[(rowBase + x) * 4 + 2] = valQ[head];
    }
  }

  for (let x = 0; x < width; x += 1) {
    let sum = 0; let count = 0;
    for (let y = 0; y <= Math.min(radius, height - 1); y += 1) { sum += dstRgba[(y * width + x) * 4 + 1]; count += 1; }
    let head = 0; let tail = 0; let len = 0; let pushY = 0;
    for (let y = 0; y < height; y += 1) {
      if (y > 0) {
        if (y + radius < height) { sum += dstRgba[((y + radius) * width + x) * 4 + 1]; count += 1; }
        if (y > radius) { sum -= dstRgba[((y - radius - 1) * width + x) * 4 + 1]; count -= 1; }
      }
      const mean2d = Math.trunc((sum + (count >> 1)) / count);
      const winEnd = Math.min(y + radius, height - 1);
      while (pushY <= winEnd) {
        const v = dstRgba[(pushY * width + x) * 4 + 2];
        while (len > 0 && valQ[(tail - 1) & DEQUE_RING_MASK] <= v) { tail = (tail - 1) & DEQUE_RING_MASK; len -= 1; }
        posQ[tail] = pushY; valQ[tail] = v; tail = (tail + 1) & DEQUE_RING_MASK; len += 1; pushY += 1;
      }
      const winStart = Math.max(0, y - radius);
      while (len > 0 && posQ[head] < winStart) { head = (head + 1) & DEQUE_RING_MASK; len -= 1; }
      dstRgba[(y * width + x) * 4 + 3] = Math.max(1, Math.min(255, Math.trunc((3 * mean2d + 7 * valQ[head] + 5) / 10)));
    }
  }

  const paperCut = clampF32(f32(f32(0.14) / sens), f32(0.01), f32(0.6));
  const whitePoint = Math.max(f32(1.0 - paperCut), f32(bp + f32(0.02)));
  const invSpan = f32(1.0 / f32(whitePoint - bp));
  let inkPixels = 0;

  for (let p = 0; p < pixelCount; p += 1) {
    const off = p * 4;
    const ratio = clamp01F32(f32(f32(dstRgba[off]) / Math.max(1.0, f32(dstRgba[off + 3]))));
    let ink = 0;
    if (ratio <= bp) ink = 1.0;
    else if (ratio < whitePoint) {
      const t = clamp01F32(f32(f32(whitePoint - ratio) * invSpan));
      ink = f32(f32(t * t) * f32(3.0 - f32(2.0 * t)));
    }
    const grayU8 = roundClampU8F32(f32(f32(1.0 - ink) * 255.0));
    const alphaU8 = roundClampU8F32(f32(ink * 255.0));
    if (alphaU8 > 0) inkPixels += 1;
    dstRgba[off] = grayU8; dstRgba[off + 1] = grayU8; dstRgba[off + 2] = grayU8; dstRgba[off + 3] = alphaU8;
  }
  return inkPixels;
}

/** 4. Rust `foley_biquad_friction_block`과 정밀 동등한 순수 JS 레퍼런스/폴백. */
export function foleyBiquadFrictionBlockJs(
  out: Float32Array, state: Float32Array, sampleCount: number, channels: 1 | 2,
  strokeSpeed: number, pressure: number, tiltRad: number, substrateRoughness: number, sampleRate: number,
): number {
  validateFoleyArgs(out, state, sampleCount, channels, strokeSpeed, pressure, tiltRad, substrateRoughness, sampleRate);
  for (let i = 0; i < WAVE2_FOLEY_STATE_LEN; i += 1) {
    if (!Number.isFinite(state[i])) throw new RangeError(`Foley state[${String(i)}]가 비유한 값이에요.`);
  }
  if (state[6] < 0 || state[6] > 65535 || state[7] < 0 || state[7] > 65535) {
    throw new RangeError("Foley PRNG 상태 슬롯(6..7)은 0..65535 범위여야 해요.");
  }

  const spd = f32(strokeSpeed); const prs = f32(pressure); const tilt = f32(tiltRad);
  const rough = f32(substrateRoughness); const sr = f32(sampleRate);
  const speedNorm = clamp01F32(f32(spd / f32(1.0 + spd)));
  const tiltNorm = clamp01F32(f32(tilt / HALF_PI_F32));

  const fcBp = clampF32(
    f32(f32(f32(900.0 + f32(2800.0 * speedNorm)) + f32(1100.0 * rough)) * f32(1.0 - f32(f32(0.35) * tiltNorm))),
    80.0, f32(f32(0.45) * sr),
  );
  const qBp = clampF32(f32(f32(f32(1.2) + f32(f32(2.8) * f32(1.0 - tiltNorm))) + f32(f32(1.4) * rough)), f32(0.5), 8.0);
  const [sinBp, cosBp] = sinCosF32(f32(f32(TWO_PI_F32 * fcBp) / sr));
  const alphaBp = f32(sinBp / f32(2.0 * qBp));
  const invA0Bp = f32(1.0 / f32(1.0 + alphaBp));
  const bpB0 = f32(alphaBp * invA0Bp); const bpB2 = f32(-alphaBp * invA0Bp);
  const bpA1 = f32(f32(-2.0 * cosBp) * invA0Bp); const bpA2 = f32(f32(1.0 - alphaBp) * invA0Bp);

  const fcLs = clampF32(f32(f32(260.0 + f32(240.0 * prs)) + f32(120.0 * rough)), 60.0, f32(f32(0.4) * sr));
  const ampLs = f32(f32(1.0 + f32(f32(0.65) * prs)) + f32(f32(0.45) * tiltNorm));
  const [sinLs, cosLs] = sinCosF32(f32(f32(TWO_PI_F32 * fcLs) / sr));
  const twoSqrtAAlpha = f32(f32(2.0 * f32(Math.sqrt(ampLs))) * f32(sinLs * FRAC_1_SQRT_2_F32));
  const ap1 = f32(ampLs + 1.0); const am1 = f32(ampLs - 1.0);
  const invA0Ls = f32(1.0 / f32(f32(ap1 + f32(am1 * cosLs)) + twoSqrtAAlpha));
  const lsB0 = f32(f32(ampLs * f32(f32(ap1 - f32(am1 * cosLs)) + twoSqrtAAlpha)) * invA0Ls);
  const lsB1 = f32(f32(f32(2.0 * ampLs) * f32(am1 - f32(ap1 * cosLs))) * invA0Ls);
  const lsB2 = f32(f32(ampLs * f32(f32(ap1 - f32(am1 * cosLs)) - twoSqrtAAlpha)) * invA0Ls);
  const lsA1 = f32(f32(-2.0 * f32(am1 + f32(ap1 * cosLs))) * invA0Ls);
  const lsA2 = f32(f32(f32(ap1 + f32(am1 * cosLs)) - twoSqrtAAlpha) * invA0Ls);

  let bpZ1 = clampF32(state[0], -16.0, 16.0); let bpZ2 = clampF32(state[1], -16.0, 16.0);
  let lsZ1 = clampF32(state[2], -16.0, 16.0); let lsZ2 = clampF32(state[3], -16.0, 16.0);
  let envGain = clamp01F32(state[4]);
  let grainPhase = state[5] >= 0 && state[5] < 1 ? f32(state[5]) : 0;
  let seed = (((Math.trunc(state[7]) & 0xffff) << 16) | (Math.trunc(state[6]) & 0xffff)) >>> 0;
  if (seed === 0) seed = WAVE2_FOLEY_DEFAULT_SEED;

  const targetGain = clamp01F32(f32(f32(prs * f32(f32(0.15) + f32(f32(0.85) * speedNorm))) * f32(f32(0.45) + f32(f32(0.55) * rough))));
  const smoothCoeff = f32(1.0 - expNegF32(f32(1.0 / f32(f32(0.004) * sr))));
  const grainStep = f32(f32(16.0 + f32(f32(95.0 * speedNorm) * f32(f32(0.4) + f32(f32(0.6) * rough)))) / sr);
  const gritThreshold = Math.trunc(f32(rough * 18.0));
  const stereoPan = f32(f32(tiltNorm - F32_HALF) * f32(0.35));
  const leftGain = f32(1.0 - stereoPan); const rightGain = f32(1.0 + stereoPan);
  const inv23 = f32(1.0 / 8388608.0);

  for (let i = 0; i < sampleCount; i += 1) {
    envGain = f32(envGain + f32(f32(targetGain - envGain) * smoothCoeff));
    seed = (seed ^ (seed << 13)) >>> 0;
    seed = (seed ^ (seed >>> 17)) >>> 0;
    seed = (seed ^ (seed << 5)) >>> 0;
    const white = f32(f32(f32(seed >>> 8) * inv23) - 1.0);
    grainPhase = f32(grainPhase + grainStep);
    if (grainPhase >= 1.0) grainPhase = f32(grainPhase - 1.0);
    const tri = grainPhase < 0.5 ? f32(grainPhase * 2.0) : f32(f32(1.0 - grainPhase) * 2.0);
    const grainMod = f32(1.0 - f32(f32(rough * f32(0.45)) * tri));
    const grit = (seed & 0xff) < gritThreshold ? f32(white * f32(0.65)) : 0;
    const x = f32(f32(f32(white * grainMod) + grit) * envGain);

    const y1 = f32(f32(bpB0 * x) + bpZ1);
    bpZ1 = flushDenormalF32(f32(f32(-bpA1 * y1) + bpZ2));
    bpZ2 = flushDenormalF32(f32(f32(bpB2 * x) - f32(bpA2 * y1)));
    const y2 = f32(f32(lsB0 * y1) + lsZ1);
    lsZ1 = flushDenormalF32(f32(f32(f32(lsB1 * y1) - f32(lsA1 * y2)) + lsZ2));
    lsZ2 = flushDenormalF32(f32(f32(lsB2 * y1) - f32(lsA2 * y2)));

    if (channels === 1) out[i] = clampF32(y2, -1.0, 1.0);
    else { out[i * 2] = clampF32(f32(y2 * leftGain), -1.0, 1.0); out[i * 2 + 1] = clampF32(f32(y2 * rightGain), -1.0, 1.0); }
  }

  state[0] = clampF32(bpZ1, -16.0, 16.0); state[1] = clampF32(bpZ2, -16.0, 16.0);
  state[2] = clampF32(lsZ1, -16.0, 16.0); state[3] = clampF32(lsZ2, -16.0, 16.0);
  state[4] = clamp01F32(envGain);
  state[5] = grainPhase >= 0 && grainPhase < 1 ? grainPhase : 0;
  state[6] = seed & 0xffff; state[7] = (seed >>> 16) & 0xffff;
  return sampleCount;
}
