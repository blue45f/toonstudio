/**
 * 120Hz/240Hz 브러시 기하·적분 데이터 플레인:
 * - 픽셀 속도 보정 영위상 등방성 1-Euro 필터 + 매크로 잉크 코너 클램핑 +
 *   3점 라그랑주 경계 접선 C2/G2 5차 에르미트 구심(`alpha = 0.5`) 적응 세분화 (`< 0.025 px` 현 오차)
 * - 거리·시간 정규화 도막 적분기 (`T11`: 배치 청크 크기 `1 / 7 / 64` 불변성 `< 1e-12`)
 */

import {
  getStudioBrushWorkflowWasm64,
  type OneEuroCentripetalConfig,
} from "./extreme-brush-spsc-wasm64";

export {
  BRUSH_XYTP_STRIDE,
  STYLUS_SPSC_CACHE_LINE_BYTES,
  STYLUS_SPSC_DATA_BYTE_OFFSET,
  STYLUS_SPSC_READ_BYTE_OFFSET,
  STYLUS_SPSC_WRITE_BYTE_OFFSET,
  StudioSpscStylusRing,
  createOneEuroCentripetalConfig,
  createStudioBrushWorkflowWasm64FromBytes,
  createStudioBrushWorkflowWasm64FromExports,
  getStudioBrushWorkflowWasm64,
  registerStudioBrushWorkflowWasm64,
} from "./extreme-brush-spsc-wasm64";
export type {
  DecodedHlcStrokeChunkMeta,
  OneEuroCentripetalConfig,
  StudioBrushWorkflowWasm64Bridge,
  StudioBrushWorkflowWasm64Stats,
} from "./extreme-brush-spsc-wasm64";

const TAU = Math.PI * 2;
const DERIVATIVE_CUTOFF_HZ = 1.0;
const MACRO_CORNER_WINDOW = 4;
const MIN_MACRO_ARM_PX = 5.0;
const MAX_SUBDIV_STEPS = 32;

let tsFilteredScratch = new Float64Array(0);
let tsTempScratch = new Float64Array(0);
let tsTangentsScratch = new Float64Array(0);
let tsCurvaturesScratch = new Float64Array(0);
let tsCornersScratch = new Uint8Array(0);
const ptScratch = new Float64Array(6);

function ensureTsSplineScratch(n: number): void {
  if (tsFilteredScratch.length < n * 4) {
    const cap = Math.max(512, tsFilteredScratch.length * 2, n * 4);
    tsFilteredScratch = new Float64Array(cap);
    tsTempScratch = new Float64Array(cap);
  }
  if (tsTangentsScratch.length < n * 2) {
    const cap = Math.max(256, tsTangentsScratch.length * 2, n * 2);
    tsTangentsScratch = new Float64Array(cap);
    tsCurvaturesScratch = new Float64Array(cap);
  }
  if (tsCornersScratch.length < n) {
    const cap = Math.max(128, tsCornersScratch.length * 2, n);
    tsCornersScratch = new Uint8Array(cap);
  }
}

function lowpassAlpha(dtS: number, cutoffHz: number): number {
  const tau = 1 / (TAU * Math.max(1e-4, cutoffHz));
  return 1 / (1 + tau / Math.max(1e-5, dtS));
}

function fastHypot2(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return 0;
  const s = dx * dx + dy * dy;
  return s > 1e-300 && s < 1e300 ? Math.sqrt(s) : Math.hypot(dx, dy);
}

function centripetalDt(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const dSq = dx * dx + dy * dy;
  if (dSq <= 1e-16) return 1e-4;
  return Math.max(1e-4, Math.sqrt(dSq < 1e300 ? Math.sqrt(dSq) : Math.hypot(dx, dy)));
}

function evalQuinticCentripetalInto(
  q0x: number,
  q0y: number,
  q1x: number,
  q1y: number,
  m0x: number,
  m0y: number,
  m1x: number,
  m1y: number,
  k0x: number,
  k0y: number,
  k1x: number,
  k1y: number,
  dt: number,
  u: number,
  out: Float64Array,
  offset: number,
): void {
  const u2 = u * u;
  const u3 = u2 * u;
  const u4 = u3 * u;
  const u5 = u4 * u;
  const h00 = 1 - 10 * u3 + 15 * u4 - 6 * u5;
  const h10 = u - 6 * u3 + 8 * u4 - 3 * u5;
  const h20 = 0.5 * (u2 - 3 * u3 + 3 * u4 - u5);
  const h01 = 10 * u3 - 15 * u4 + 6 * u5;
  const h11 = -4 * u3 + 7 * u4 - 3 * u5;
  const h21 = 0.5 * (u3 - 2 * u4 + u5);
  const dt2 = dt * dt;
  out[offset] =
    h00 * q0x + h10 * (dt * m0x) + h20 * (dt2 * k0x) + h01 * q1x + h11 * (dt * m1x) + h21 * (dt2 * k1x);
  out[offset + 1] =
    h00 * q0y + h10 * (dt * m0y) + h20 * (dt2 * k0y) + h01 * q1y + h11 * (dt * m1y) + h21 * (dt2 * k1y);
}

/**
 * Rust `filter_1euro_catmull_rom_subdivide`와 수학적으로 동일한 무할당 SoA TypeScript 참조 커널.
 */
export function filter1EuroCentripetalSplineTs(
  inXytp: Float64Array,
  sampleCount: number,
  config: OneEuroCentripetalConfig,
  outXytp: Float64Array,
): number {
  const n = Math.min(sampleCount, Math.floor(inXytp.length / 4));
  const outCap = Math.floor(outXytp.length / 4);
  if (n <= 0) return 0;
  if (outCap < n) throw new RangeError(`outXytp 용량이 부족해요 (${outCap} < ${n})`);
  if (n < 3) {
    outXytp.set(inXytp.subarray(0, n * 4), 0);
    return n;
  }

  ensureTsSplineScratch(n);
  const filtered = tsFilteredScratch;
  const bwd = tsTempScratch;
  const tangents = tsTangentsScratch;
  const curvatures = tsCurvaturesScratch;
  const corners = tsCornersScratch;

  corners.fill(0, 0, n);
  corners[0] = 1;
  corners[n - 1] = 1;
  if (n > MACRO_CORNER_WINDOW * 2) {
    const w = MACRO_CORNER_WINDOW;
    for (let i = w; i < n - w; i += 1) {
      const px = inXytp[(i - w) * 4]!;
      const py = inXytp[(i - w) * 4 + 1]!;
      const cx = inXytp[i * 4]!;
      const cy = inXytp[i * 4 + 1]!;
      const nx = inXytp[(i + w) * 4]!;
      const ny = inXytp[(i + w) * 4 + 1]!;
      const inX = cx - px;
      const inY = cy - py;
      const outX = nx - cx;
      const outY = ny - cy;
      const lenIn = fastHypot2(inX, inY);
      const lenOut = fastHypot2(outX, outY);
      if (lenIn < MIN_MACRO_ARM_PX || lenOut < MIN_MACRO_ARM_PX) continue;
      const cosVal = (inX * outX + inY * outY) / (lenIn * lenOut);
      if (cosVal <= config.cornerCosThreshold) {
        const cdx = nx - px;
        const cdy = ny - py;
        const clen = Math.max(1e-6, fastHypot2(cdx, cdy));
        const dPrev = Math.abs((inXytp[(i - 1) * 4]! - px) * cdy - (inXytp[(i - 1) * 4 + 1]! - py) * cdx) / clen;
        const dCurr = Math.abs((cx - px) * cdy - (cy - py) * cdx) / clen;
        const dNext = Math.abs((inXytp[(i + 1) * 4]! - px) * cdy - (inXytp[(i + 1) * 4 + 1]! - py) * cdx) / clen;
        if (dCurr >= dPrev && dCurr >= dNext && corners[i - 1] === 0) {
          corners[i] = 1;
        }
      }
    }
  }

  const s = Math.min(1, Math.max(0, config.strength));
  if (s === 0) {
    filtered.set(inXytp.subarray(0, n * 4), 0);
  } else {
    let spanStart = 0;
    while (spanStart < n - 1) {
      let spanEnd = spanStart + 1;
      while (spanEnd < n - 1 && corners[spanEnd] === 0) spanEnd += 1;

      const sb = spanStart * 4;
      const eb = spanEnd * 4;
      let fx = inXytp[sb]!;
      let fy = inXytp[sb + 1]!;
      let prevRx = fx;
      let prevRy = fy;
      let prevT = inXytp[sb + 2]!;
      let dvx = 0;
      let dvy = 0;
      filtered[sb] = fx;
      filtered[sb + 1] = fy;
      filtered[sb + 2] = prevT;
      filtered[sb + 3] = Math.min(1, Math.max(0, inXytp[sb + 3]!));

      for (let idx = spanStart + 1; idx <= spanEnd; idx += 1) {
        const b = idx * 4;
        const rx = inXytp[b]!;
        const ry = inXytp[b + 1]!;
        const rt = inXytp[b + 2]!;
        const dtS = Math.min(0.25, Math.max(1 / 2000, Math.abs(rt - prevT) * 0.001));
        prevT = rt;
        const ivx = (rx - prevRx) / dtS;
        const ivy = (ry - prevRy) / dtS;
        prevRx = rx;
        prevRy = ry;
        const ad = lowpassAlpha(dtS, DERIVATIVE_CUTOFF_HZ);
        dvx += (ivx - dvx) * ad;
        dvy += (ivy - dvy) * ad;
        const fc = config.minCutoffHz + config.beta * fastHypot2(dvx, dvy);
        const ap = lowpassAlpha(dtS, fc);
        fx += (rx - fx) * ap;
        fy += (ry - fy) * ap;
        filtered[b] = fx;
        filtered[b + 1] = fy;
        filtered[b + 2] = rt;
        filtered[b + 3] = Math.min(1, Math.max(0, inXytp[b + 3]!));
      }

      let bx = inXytp[eb]!;
      let by = inXytp[eb + 1]!;
      let prevBrx = bx;
      let prevBry = by;
      let nextT = inXytp[eb + 2]!;
      let bdvx = 0;
      let bdvy = 0;
      bwd[eb] = bx;
      bwd[eb + 1] = by;
      for (let idx = spanEnd - 1; idx >= spanStart; idx -= 1) {
        const b = idx * 4;
        const rx = inXytp[b]!;
        const ry = inXytp[b + 1]!;
        const rt = inXytp[b + 2]!;
        const dtS = Math.min(0.25, Math.max(1 / 2000, Math.abs(nextT - rt) * 0.001));
        nextT = rt;
        const ivx = (rx - prevBrx) / dtS;
        const ivy = (ry - prevBry) / dtS;
        prevBrx = rx;
        prevBry = ry;
        const ad = lowpassAlpha(dtS, DERIVATIVE_CUTOFF_HZ);
        bdvx += (ivx - bdvx) * ad;
        bdvy += (ivy - bdvy) * ad;
        const fc = config.minCutoffHz + config.beta * fastHypot2(bdvx, bdvy);
        const ap = lowpassAlpha(dtS, fc);
        bx += (rx - bx) * ap;
        by += (ry - by) * ap;
        bwd[b] = bx;
        bwd[b + 1] = by;
      }

      for (let idx = spanStart; idx <= spanEnd; idx += 1) {
        const b = idx * 4;
        filtered[b] = 0.5 * (filtered[b]! + bwd[b]!);
        filtered[b + 1] = 0.5 * (filtered[b + 1]! + bwd[b + 1]!);
      }
      const err0x = inXytp[sb]! - filtered[sb]!;
      const err0y = inXytp[sb + 1]! - filtered[sb + 1]!;
      const err1x = inXytp[eb]! - filtered[eb]!;
      const err1y = inXytp[eb + 1]! - filtered[eb + 1]!;
      const denom = Math.max(1, spanEnd - spanStart);
      for (let idx = spanStart; idx <= spanEnd; idx += 1) {
        const u = (idx - spanStart) / denom;
        const b = idx * 4;
        filtered[b] = filtered[b]! + err0x * (1 - u) + err1x * u;
        filtered[b + 1] = filtered[b + 1]! + err0y * (1 - u) + err1y * u;
      }
      filtered[sb] = inXytp[sb]!;
      filtered[sb + 1] = inXytp[sb + 1]!;
      filtered[eb] = inXytp[eb]!;
      filtered[eb + 1] = inXytp[eb + 1]!;

      if (spanEnd - spanStart + 1 >= 5) {
        const passes = 2 + Math.trunc(s * 4);
        const weight = 0.35 + 0.15 * s;
        for (let p = 0; p < passes; p += 1) {
          bwd.set(filtered.subarray(sb, eb + 4), sb);
          for (let idx = spanStart + 1; idx < spanEnd; idx += 1) {
            const pb = (idx - 1) * 4;
            const cb = idx * 4;
            const nb = (idx + 1) * 4;
            filtered[cb] = bwd[cb]! + (0.5 * (bwd[pb]! + bwd[nb]!) - bwd[cb]!) * weight;
            filtered[cb + 1] = bwd[cb + 1]! + (0.5 * (bwd[pb + 1]! + bwd[nb + 1]!) - bwd[cb + 1]!) * weight;
          }
        }
      }
      spanStart = spanEnd;
    }
  }

  let writeSamples = 0;
  let spanStart = 0;
  while (spanStart < n - 1) {
    let spanEnd = spanStart + 1;
    while (spanEnd < n - 1 && corners[spanEnd] === 0) spanEnd += 1;
    const spanSegs = spanEnd - spanStart;

    for (let i = spanStart; i <= spanEnd; i += 1) {
      const qix = filtered[i * 4]!;
      const qiy = filtered[i * 4 + 1]!;
      if (i === spanStart) {
        const q1x = filtered[(i + 1) * 4]!;
        const q1y = filtered[(i + 1) * 4 + 1]!;
        const dt0 = centripetalDt(qix, qiy, q1x, q1y);
        if (spanSegs >= 2) {
          const q2x = filtered[(i + 2) * 4]!;
          const q2y = filtered[(i + 2) * 4 + 1]!;
          const dt1 = centripetalDt(q1x, q1y, q2x, q2y);
          const sum = dt0 + dt1;
          const w0 = (2 * dt0 + dt1) / sum;
          const w1 = dt0 / sum;
          tangents[i * 2] = ((q1x - qix) / dt0) * w0 - ((q2x - q1x) / dt1) * w1;
          tangents[i * 2 + 1] = ((q1y - qiy) / dt0) * w0 - ((q2y - q1y) / dt1) * w1;
        } else {
          tangents[i * 2] = (q1x - qix) / dt0;
          tangents[i * 2 + 1] = (q1y - qiy) / dt0;
        }
      } else if (i === spanEnd) {
        const qm1x = filtered[(i - 1) * 4]!;
        const qm1y = filtered[(i - 1) * 4 + 1]!;
        const dt1 = centripetalDt(qm1x, qm1y, qix, qiy);
        if (spanSegs >= 2) {
          const qm2x = filtered[(i - 2) * 4]!;
          const qm2y = filtered[(i - 2) * 4 + 1]!;
          const dt0 = centripetalDt(qm2x, qm2y, qm1x, qm1y);
          const sum = dt0 + dt1;
          const w1 = (2 * dt1 + dt0) / sum;
          const w0 = dt1 / sum;
          tangents[i * 2] = ((qix - qm1x) / dt1) * w1 - ((qm1x - qm2x) / dt0) * w0;
          tangents[i * 2 + 1] = ((qiy - qm1y) / dt1) * w1 - ((qm1y - qm2y) / dt0) * w0;
        } else {
          tangents[i * 2] = (qix - qm1x) / dt1;
          tangents[i * 2 + 1] = (qiy - qm1y) / dt1;
        }
      } else {
        const qpx = filtered[(i - 1) * 4]!;
        const qpy = filtered[(i - 1) * 4 + 1]!;
        const qnx = filtered[(i + 1) * 4]!;
        const qny = filtered[(i + 1) * 4 + 1]!;
        const dtP = centripetalDt(qpx, qpy, qix, qiy);
        const dtN = centripetalDt(qix, qiy, qnx, qny);
        const sum = dtP + dtN;
        tangents[i * 2] = (((qix - qpx) / dtP) * dtN + ((qnx - qix) / dtN) * dtP) / sum;
        tangents[i * 2 + 1] = (((qiy - qpy) / dtP) * dtN + ((qny - qiy) / dtN) * dtP) / sum;
      }
    }

    for (let i = spanStart + 1; i < spanEnd; i += 1) {
      const dtP = centripetalDt(
        filtered[(i - 1) * 4]!,
        filtered[(i - 1) * 4 + 1]!,
        filtered[i * 4]!,
        filtered[i * 4 + 1]!,
      );
      const dtN = centripetalDt(
        filtered[i * 4]!,
        filtered[i * 4 + 1]!,
        filtered[(i + 1) * 4]!,
        filtered[(i + 1) * 4 + 1]!,
      );
      const avg = Math.max(1e-4, 0.5 * (dtP + dtN));
      curvatures[i * 2] = (tangents[(i + 1) * 2]! - tangents[(i - 1) * 2]!) / (2 * avg);
      curvatures[i * 2 + 1] = (tangents[(i + 1) * 2 + 1]! - tangents[(i - 1) * 2 + 1]!) / (2 * avg);
    }
    if (spanSegs >= 2) {
      const dt0 = centripetalDt(
        filtered[spanStart * 4]!,
        filtered[spanStart * 4 + 1]!,
        filtered[(spanStart + 1) * 4]!,
        filtered[(spanStart + 1) * 4 + 1]!,
      );
      curvatures[spanStart * 2] = (tangents[(spanStart + 1) * 2]! - tangents[spanStart * 2]!) / dt0;
      curvatures[spanStart * 2 + 1] =
        (tangents[(spanStart + 1) * 2 + 1]! - tangents[spanStart * 2 + 1]!) / dt0;

      const dtm = centripetalDt(
        filtered[(spanEnd - 1) * 4]!,
        filtered[(spanEnd - 1) * 4 + 1]!,
        filtered[spanEnd * 4]!,
        filtered[spanEnd * 4 + 1]!,
      );
      curvatures[spanEnd * 2] = (tangents[spanEnd * 2]! - tangents[(spanEnd - 1) * 2]!) / dtm;
      curvatures[spanEnd * 2 + 1] =
        (tangents[spanEnd * 2 + 1]! - tangents[(spanEnd - 1) * 2 + 1]!) / dtm;
    } else {
      curvatures[spanStart * 2] = 0;
      curvatures[spanStart * 2 + 1] = 0;
      curvatures[spanEnd * 2] = 0;
      curvatures[spanEnd * 2 + 1] = 0;
    }

    for (let seg = spanStart; seg < spanEnd; seg += 1) {
      const q0x = filtered[seg * 4]!;
      const q0y = filtered[seg * 4 + 1]!;
      const q1x = filtered[(seg + 1) * 4]!;
      const q1y = filtered[(seg + 1) * 4 + 1]!;
      const dt = centripetalDt(q0x, q0y, q1x, q1y);
      const m0x = tangents[seg * 2]!;
      const m0y = tangents[seg * 2 + 1]!;
      const m1x = tangents[(seg + 1) * 2]!;
      const m1y = tangents[(seg + 1) * 2 + 1]!;
      const k0x = curvatures[seg * 2]!;
      const k0y = curvatures[seg * 2 + 1]!;
      const k1x = curvatures[(seg + 1) * 2]!;
      const k1y = curvatures[(seg + 1) * 2 + 1]!;

      const maxErr = config.maxChordErrorPx;
      const useSqErr = maxErr >= 0 && maxErr < 1e150 && (maxErr === 0 || maxErr > 1e-150);
      const maxErrSq = useSqErr ? maxErr * maxErr : 0;
      let steps = 1;
      while (steps < MAX_SUBDIV_STEPS) {
        let exceeded = false;
        for (let st = 0; st < steps; st += 1) {
          const ua = st / steps;
          const ub = (st + 1) / steps;
          const um = 0.5 * (ua + ub);
          evalQuinticCentripetalInto(q0x, q0y, q1x, q1y, m0x, m0y, m1x, m1y, k0x, k0y, k1x, k1y, dt, ua, ptScratch, 0);
          evalQuinticCentripetalInto(q0x, q0y, q1x, q1y, m0x, m0y, m1x, m1y, k0x, k0y, k1x, k1y, dt, ub, ptScratch, 2);
          evalQuinticCentripetalInto(q0x, q0y, q1x, q1y, m0x, m0y, m1x, m1y, k0x, k0y, k1x, k1y, dt, um, ptScratch, 4);
          const ex = ptScratch[4]! - 0.5 * (ptScratch[0]! + ptScratch[2]!);
          const ey = ptScratch[5]! - 0.5 * (ptScratch[1]! + ptScratch[3]!);
          if (useSqErr ? !(ex * ex + ey * ey <= maxErrSq) : !(fastHypot2(ex, ey) <= maxErr)) {
            exceeded = true;
            break;
          }
        }
        if (!exceeded) break;
        steps *= 2;
      }

      const remaining = n - 1 - (seg + 1);
      const maxAffordable = Math.max(1, outCap - (writeSamples + 1 + remaining));
      const finalSteps = Math.min(steps, maxAffordable);
      const t0 = filtered[seg * 4 + 2]!;
      const t1 = filtered[(seg + 1) * 4 + 2]!;
      const p0 = filtered[seg * 4 + 3]!;
      const p1 = filtered[(seg + 1) * 4 + 3]!;

      for (let st = 0; st < finalSteps; st += 1) {
        const u = st / finalSteps;
        const dst = writeSamples * 4;
        if (st === 0) {
          outXytp[dst] = q0x;
          outXytp[dst + 1] = q0y;
        } else {
          evalQuinticCentripetalInto(q0x, q0y, q1x, q1y, m0x, m0y, m1x, m1y, k0x, k0y, k1x, k1y, dt, u, outXytp, dst);
        }
        outXytp[dst + 2] = t0 + (t1 - t0) * u;
        outXytp[dst + 3] = Math.min(1, Math.max(0, p0 + (p1 - p0) * u));
        writeSamples += 1;
      }
    }
    spanStart = spanEnd;
  }

  const lastSrc = (n - 1) * 4;
  const lastDst = writeSamples * 4;
  outXytp[lastDst] = filtered[lastSrc]!;
  outXytp[lastDst + 1] = filtered[lastSrc + 1]!;
  outXytp[lastDst + 2] = filtered[lastSrc + 2]!;
  outXytp[lastDst + 3] = filtered[lastSrc + 3]!;
  return writeSamples + 1;
}

export function filter1EuroCentripetalSplineSoA(
  inXytp: Float64Array,
  sampleCount: number,
  config: OneEuroCentripetalConfig,
  outXytp: Float64Array,
): number {
  const wasm = getStudioBrushWorkflowWasm64();
  if (wasm) {
    return wasm.filter1EuroCatmullRom(inXytp, sampleCount, config, outXytp);
  }
  return filter1EuroCentripetalSplineTs(inXytp, sampleCount, config, outXytp);
}

export function discreteCurvatureVariationEnergy(xytp: Float64Array, count: number): number {
  if (count < 4) return 0;
  let prevK = 0;
  let prevS = 0;
  let hasPrev = false;
  let total = 0;
  for (let i = 1; i < count - 1; i += 1) {
    const x0 = xytp[(i - 1) * 4]!;
    const y0 = xytp[(i - 1) * 4 + 1]!;
    const x1 = xytp[i * 4]!;
    const y1 = xytp[i * 4 + 1]!;
    const x2 = xytp[(i + 1) * 4]!;
    const y2 = xytp[(i + 1) * 4 + 1]!;
    const a = fastHypot2(x1 - x0, y1 - y0);
    const b = fastHypot2(x2 - x1, y2 - y1);
    const c = fastHypot2(x2 - x0, y2 - y0);
    if (a < 1e-5 || b < 1e-5 || c < 1e-5) continue;
    const cross = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    const kappa = (2 * cross) / (a * b * c);
    const ds = 0.5 * (a + b);
    if (hasPrev) {
      const step = Math.max(1e-5, 0.5 * (prevS + ds));
      const dk = (kappa - prevK) / step;
      total += dk * dk * step;
    }
    prevK = kappa;
    prevS = ds;
    hasPrev = true;
  }
  return total;
}

export interface NormalizedBrushDepositionState {
  hasLast: boolean;
  lastX: number;
  lastY: number;
  lastTMs: number;
  totalDistancePx: number;
  totalElapsedMs: number;
  totalDepositedMass: number;
  carryDistancePx: number;
}

export function createNormalizedBrushDepositionState(): NormalizedBrushDepositionState {
  return {
    hasLast: false,
    lastX: 0,
    lastY: 0,
    lastTMs: 0,
    totalDistancePx: 0,
    totalElapsedMs: 0,
    totalDepositedMass: 0,
    carryDistancePx: 0,
  };
}

export function resetNormalizedBrushDepositionState(
  state: NormalizedBrushDepositionState,
): NormalizedBrushDepositionState {
  state.hasLast = false;
  state.lastX = 0;
  state.lastY = 0;
  state.lastTMs = 0;
  state.totalDistancePx = 0;
  state.totalElapsedMs = 0;
  state.totalDepositedMass = 0;
  state.carryDistancePx = 0;
  return state;
}

export function integrateNormalizedBrushDepositionSoA(
  state: NormalizedBrushDepositionState,
  chunkXytp: Float64Array,
  sampleCount: number,
  params: {
    readonly depositPerPx: number;
    readonly depositPerMs: number;
    readonly dabSpacingPx: number;
  },
  outDabsXypm?: Float64Array,
): number {
  const spacing = Math.max(0.1, params.dabSpacingPx);
  const maxDabs = outDabsXypm ? Math.floor(outDabsXypm.length / 4) : 0;
  let emittedDabs = 0;

  for (let i = 0; i < sampleCount; i += 1) {
    const b = i * 4;
    const x = chunkXytp[b]!;
    const y = chunkXytp[b + 1]!;
    const tMs = chunkXytp[b + 2]!;
    const p = Math.min(1, Math.max(0, chunkXytp[b + 3]!));

    if (!state.hasLast) {
      state.hasLast = true;
      state.lastX = x;
      state.lastY = y;
      state.lastTMs = tMs;
      continue;
    }

    const dx = x - state.lastX;
    const dy = y - state.lastY;
    const ds = fastHypot2(dx, dy);
    const dt = Math.max(0, tMs - state.lastTMs);
    const mass = params.depositPerPx * ds + params.depositPerMs * dt;

    state.totalDistancePx += ds;
    state.totalElapsedMs += dt;
    state.totalDepositedMass += mass;

    if (outDabsXypm && ds > 1e-9) {
      let distLeft = state.carryDistancePx + ds;
      let traveled = spacing - state.carryDistancePx;
      while (distLeft >= spacing && emittedDabs < maxDabs) {
        const u = Math.min(1, Math.max(0, traveled / ds));
        const dBase = emittedDabs * 4;
        outDabsXypm[dBase] = state.lastX + dx * u;
        outDabsXypm[dBase + 1] = state.lastY + dy * u;
        outDabsXypm[dBase + 2] = p;
        outDabsXypm[dBase + 3] = params.depositPerPx * spacing;
        emittedDabs += 1;
        distLeft -= spacing;
        traveled += spacing;
      }
      state.carryDistancePx = distLeft;
    }

    state.lastX = x;
    state.lastY = y;
    state.lastTMs = tMs;
  }

  return emittedDabs;
}
