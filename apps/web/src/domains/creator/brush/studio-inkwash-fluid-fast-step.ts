// ADR-0018 explicit JS reference/oracle & pre-WASM provider for zero-velocity InkWash stepping.
// Rust WASM64/WASM32 SIMD128 twin: crates/studio-wasm64-fast-kernels/src/inkwash_fluid_kernel.rs
import { STUDIO_LIVING_INK_FLUID_DEFAULTS as D, studioLivingInkEvaporationMultiplier as evap } from "../studio-living-ink-execution-protocol";
import { studioLivingInkReferenceChroma as chroma, type StudioLivingInkFluidReferenceField as RF, type StudioLivingInkFluidReferenceRegion as RR, type StudioLivingInkFluidReferenceStepParams as RP } from "../studio-living-ink-fluid-reference";

const BS = 4, BM = 15, W_MIN = D.pigmentWetGate.minimum, IW = 1 / Math.max(1e-8, D.pigmentWetGate.maximum - W_MIN);
const LE = new Uint16Array(new Uint8Array([1, 0]).buffer)[0] === 1;
const EXP_LUT_MAX = 12, EXP_LUT_SIZE = 4096, EXP_LUT_SCALE = EXP_LUT_SIZE / EXP_LUT_MAX;
const EXP_LUT_H = EXP_LUT_MAX / EXP_LUT_SIZE, EXP_LUT_H2_HALF = 0.5 * EXP_LUT_H * EXP_LUT_H;
const EXP_LUT = new Float64Array(EXP_LUT_SIZE);
for (let i = 0; i < EXP_LUT_SIZE; i += 1) EXP_LUT[i] = Math.exp(-i * EXP_LUT_H);
type St = readonly [Int32Array, Int32Array, Float64Array];
let mC: Uint32Array<ArrayBuffer> = new Uint32Array(0), aC: Uint32Array<ArrayBuffer> = new Uint32Array(0), vS: Int32Array<ArrayBuffer> = new Int32Array(0), vE: Int32Array<ArrayBuffer> = new Int32Array(0);
let pB: Uint8Array<ArrayBuffer> = new Uint8Array(0), nB: Uint8Array<ArrayBuffer> = new Uint8Array(0), rO: Uint8Array<ArrayBuffer> = new Uint8Array(0), pR: Uint8Array<ArrayBuffer> = new Uint8Array(0), nR: Uint8Array<ArrayBuffer> = new Uint8Array(0);
const stPool: [Int32Array<ArrayBuffer>, Int32Array<ArrayBuffer>, Float64Array<ArrayBuffer>][] = Array.from({ length: 8 }, () => [new Int32Array(0), new Int32Array(0), new Float64Array(0)]);
const u32 = (x: Uint32Array<ArrayBuffer>, n: number): Uint32Array<ArrayBuffer> => x.length >= n ? x : new Uint32Array(Math.max(n, x.length * 2, 1024));
const i32 = (x: Int32Array<ArrayBuffer>, n: number): Int32Array<ArrayBuffer> => x.length >= n ? x : new Int32Array(Math.max(n, x.length * 2, 1024));
const u8 = (x: Uint8Array<ArrayBuffer>, n: number): Uint8Array<ArrayBuffer> => x.length >= n ? x : new Uint8Array(Math.max(n, x.length * 2, 1024));
const f64 = (x: Float64Array<ArrayBuffer>, n: number): Float64Array<ArrayBuffer> => x.length >= n ? x : new Float64Array(Math.max(n, x.length * 2, 1024));
const cl = (v: number, l: number, h: number): number => v < l ? l : v > h ? h : v;
function st1(slot: number, s: number, e: number, sz: number, o: number, st: number): St {
  const n = Math.max(0, e - s), buf = stPool[slot]!, a = i32(buf[0], n), b = i32(buf[1], n), f = f64(buf[2], n), t = 1 / sz;
  buf[0] = a; buf[1] = b; buf[2] = f;
  for (let i = 0; i < n; i += 1) { const p = cl(cl((s + i + 0.5) * t + o, 0, 1) * sz - 0.5, 0, sz - 1), k = Math.floor(p); a[i] = k * st; b[i] = Math.min(k + 1, sz - 1) * st; f[i] = p - k; }
  return buf;
}
function sC(d: Float32Array, w: number, h: number, mw: number, mh: number, ux: number, uy: number, ch: number): number {
  const px = cl(cl(ux, 0, 1) * w - 0.5, 0, mw), py = cl(cl(uy, 0, 1) * h - 0.5, 0, mh), x0 = px | 0, y0 = py | 0, x1 = x0 < mw ? x0 + 1 : mw, y1 = y0 < mh ? y0 + 1 : mh, fx = px - x0, fy = py - y0, r0 = y0 * w, r1 = y1 * w;
  const a = d[(r0 + x0) * 4 + ch]!, b = d[(r0 + x1) * 4 + ch]!, c = d[(r1 + x0) * 4 + ch]!, e = d[(r1 + x1) * 4 + ch]!;
  return (a + (b - a) * fx) * (1 - fy) + (c + (e - c) * fx) * fy;
}
function cp4(dst: Float32Array, src: Float32Array, ids: Uint32Array, n: number, sh: number): void {
  for (let i = 0; i < n; i += 1) { const b = ids[i]! << sh; dst[b] = src[b]!; dst[b + 1] = src[b + 1]!; dst[b + 2] = src[b + 2]!; dst[b + 3] = src[b + 3]!; }
}
export function isStudioInkwashVelocityZero(v: Float32Array): boolean { for (let i = 0; i < v.length; i += 1) if (v[i] !== 0) return false; return true; }
export function stepZeroVelocityInkwashFluid(f: RF, cnt: number, pm: RP, reg?: RR): void {
  if (cnt <= 0) return;
  const { width: w, height: h, wet, wetScratch: wSc, pigment: pig, pigmentScratch: pSc } = f;
  const x0 = reg ? Math.floor(cl(reg.x0, 0, w)) : 0, y0 = reg ? Math.floor(cl(reg.y0, 0, h)) : 0, x1 = reg ? Math.ceil(cl(reg.x1, x0, w)) : w, y1 = reg ? Math.ceil(cl(reg.y1, y0, h)) : h;
  if (x0 >= x1 || y0 >= y1) return;
  const cr = cl(pm.capillaryCreep, 0, 1), ev = evap(pm.dryRate, pm.dt, pm.fixing === true), chr = chroma(pm.chromaticSeparation);
  const tx = 1 / w, ty = 1 / h, rx = tx * (1 + cr * D.creepReachGain), ry = ty * (1 + cr * D.creepReachGain), fx = rx * D.creepFarReach, fy = ry * D.creepFarReach;
  const bl = cl(cr * D.creepBlendGain, 0, D.creepBlendCeiling), fg = cr * D.frontAdvanceGain, hx = Math.ceil(fx * w) + 1, hy = Math.ceil(fy * h) + 1;
  const px0 = Math.max(0, x0 - hx), px1 = Math.min(w, x1 + hx), py0 = Math.max(0, y0 - hy), py1 = Math.min(h, y1 + hy);
  const pbx0 = px0 >> BS, pbx1 = (px1 + BM) >> BS, gbW = Math.max(1, pbx1 - pbx0), grH = Math.max(1, py1 - py0), ibx0 = x0 >> BS, ibx1 = (x1 + BM) >> BS;
  pB = u8(pB, grH * gbW); nB = u8(nB, grH * gbW); rO = u8(rO, gbW); pR = u8(pR, grH); nR = u8(nR, grH); pB.fill(0, 0, grH * gbW); pR.fill(0, 0, grH);
  for (let y = py0; y < py1; y += 1) { const r = y * w, gb = (y - py0) * gbW; let a = 0; for (let x = px0; x < px1; x += 1) if (wet[r + x]! > 0) { pB[gb + ((x >> BS) - pbx0)] = 1; a = 1; } pR[y - py0] = a; }
  const [exA, exB, exF] = st1(0, x0, x1, w, rx, 1), [wxA, wxB, wxF] = st1(1, x0, x1, w, -rx, 1), [feA, feB, feF] = st1(2, x0, x1, w, fx, 1), [fwA, fwB, fwF] = st1(3, x0, x1, w, -fx, 1);
  const [nyA_, nyB_, nyF_] = st1(4, y0, y1, h, ry, w), [syA_, syB_, syF_] = st1(5, y0, y1, h, -ry, w), [fnA_, fnB_, fnF_] = st1(6, y0, y1, h, fy, w), [fsA_, fsB_, fsF_] = st1(7, y0, y1, h, -fy, w);
  const maxC = Math.min((x1 - x0) * (y1 - y0), 65_536); mC = u32(mC, maxC); aC = u32(aC, maxC); vS = i32(vS, Math.min((y1 - y0) * Math.max(1, ibx1 - ibx0), 16_384)); vE = i32(vE, vS.length);
  const sep = cl(pm.chromaticSeparation, 0, 1), tpG = D.pigmentTransportBase + pm.bleed * D.pigmentTransportBleedGain, capC = D.pigmentCapillaryBase + pm.capillaryCreep * D.pigmentCapillaryGain;
  const c0 = chr[0], c1 = chr[1], c2 = chr[2], gSh = c1 * D.chromaGreenShiftScale, bSh = c2 * D.chromaBlueShiftScale, wR = D.pigmentWhiteChannelGain, doTp = pm.transport !== false;
  const dfS = pm.bleed * pm.dt * D.pigmentDiffusionDtScale, pC = D.pigmentChannelCeiling, wC = D.wetCeiling, mw = w - 1, mh = h - 1;
  for (let s = 0; s < cnt; s += 1) {
    let mN = 0, vN = 0; nB.fill(0, 0, grH * gbW); nR.fill(0, 0, grH);
    for (let y = y0; y < y1; y += 1) {
      const sy0 = y - hy > py0 ? y - hy : py0, sy1 = y + hy < py1 - 1 ? y + hy : py1 - 1; let hr = 0;
      for (let sy = sy0; sy <= sy1; sy += 1) if (pR[sy - py0]!) { hr = 1; break; }
      if (!hr) continue;
      rO.fill(0, 0, gbW);
      for (let sy = sy0; sy <= sy1; sy += 1) if (pR[sy - py0]!) { const bs = (sy - py0) * gbW; for (let g = 0; g < gbW; g += 1) if (pB[bs + g]!) rO[g] = 1; }
      const ryI = y - y0, dR = y * w, oG = (y - py0) * gbW, nyA = nyA_[ryI]!, nyB = nyB_[ryI]!, nyF = nyF_[ryI]!, syA = syA_[ryI]!, syB = syB_[ryI]!, syF = syF_[ryI]!, fnA = fnA_[ryI]!, fnB = fnB_[ryI]!, fnF = fnF_[ryI]!, fsA = fsA_[ryI]!, fsB = fsB_[ryI]!, fsF = fsF_[ryI]!;
      let oR = 0;
      for (let bx = ibx0; bx < ibx1; bx += 1) {
        const gbx = bx - pbx0; if (((gbx > 0 ? rO[gbx - 1]! : 0) | rO[gbx]! | (gbx + 1 < gbW ? rO[gbx + 1]! : 0)) === 0) continue;
        const bsx = (bx << BS) > x0 ? (bx << BS) : x0, bex = ((bx + 1) << BS) < x1 ? ((bx + 1) << BS) : x1; let bW = 0;
        for (let x = bsx; x < bex; x += 1) {
          const r = x - x0, c = dR + x, ctr = wet[c]!;
          const e0 = wet[dR + exA[r]!]!, e = e0 + (wet[dR + exB[r]!]! - e0) * exF[r]!, w0 = wet[dR + wxA[r]!]!, we = w0 + (wet[dR + wxB[r]!]! - w0) * wxF[r]!;
          const fe0 = wet[dR + feA[r]!]!, fe = fe0 + (wet[dR + feB[r]!]! - fe0) * feF[r]!, fw0 = wet[dR + fwA[r]!]!, fw = fw0 + (wet[dR + fwB[r]!]! - fw0) * fwF[r]!;
          const n0 = wet[nyA + x]!, n = n0 + (wet[nyB + x]! - n0) * nyF, s0 = wet[syA + x]!, so = s0 + (wet[syB + x]! - s0) * syF;
          const fn0 = wet[fnA + x]!, fn = fn0 + (wet[fnB + x]! - fn0) * fnF, fs0 = wet[fsA + x]!, fs = fs0 + (wet[fsB + x]! - fs0) * fsF;
          const fr = Math.max(fe > fw ? fe : fw, fn > fs ? fn : fs);
          let nw = (ctr + (0.25 * (e + we + n + so) - ctr) * bl + (fr > ctr ? (fr - ctr) * fg : 0)) * ev;
          if (nw <= 0) nw = 0; else { if (nw > wC) nw = wC; bW = 1; if (nw > W_MIN) { if (mN >= mC.length) mC = u32(mC, mN + 1); mC[mN++] = c; } }
          wSc[c] = nw;
        }
        if (vN >= vS.length) { vS = i32(vS, vN + 1); vE = i32(vE, vN + 1); } vS[vN] = dR + bsx; vE[vN++] = dR + bex; if (bW) { nB[oG + gbx] = 1; oR = 1; }
      }
      nR[y - py0] = oR;
    }
    for (let i = 0; i < vN; i += 1) { for (let k = vS[i]!, e = vE[i]!; k < e; k += 1) wet[k] = wSc[k]!; }
    for (let y = py0; y < py1; y += 1) {
      const gb = (y - py0) * gbW;
      if (y < y0 || y >= y1) { nB.set(pB.subarray(gb, gb + gbW), gb); nR[y - py0] = pR[y - py0]!; continue; }
      for (let g = 0; g < gbW; g += 1) { const bx = pbx0 + g; if (bx < ibx0 || bx >= ibx1) { const v = pB[gb + g]!; nB[gb + g] = v; if (v) nR[y - py0] = 1; } }
    }
    pB.set(nB.subarray(0, grH * gbW)); pR.set(nR.subarray(0, grH));
    if (mN > 0 && doTp) {
      let aN = 0;
      for (let i = 0; i < mN; i += 1) {
        const c = mC[i]!, t = cl((wet[c]! - W_MIN) * IW, 0, 1), mb = t * t * (3 - 2 * t); if (mb < 0.001) continue;
        const y = (c / w) | 0, x = c - y * w, rB = y * w, gxW = 0.5 * (wet[rB + (x < mw ? x + 1 : mw)]! - wet[rB + (x > 0 ? x - 1 : 0)]!), gyW = 0.5 * (wet[(y < mh ? y + 1 : mh) * w + x]! - wet[(y > 0 ? y - 1 : 0) * w + x]!);
        const gx = gxW + 1e-6, gy = gyW + 1e-6, gH = Math.sqrt(gx * gx + gy * gy), iG = 1 / (gH > 1e-8 ? gH : 1e-8), cp = capC * mb, ox = cl((x + 0.5) * tx + gx * iG * tx * cp, 0, 1), oy = cl((y + 0.5) * ty + gy * iG * ty * cp, 0, 1);
        const sx = gxW * 4 + 1e-5, sy = gyW * 4 + 1e-5, sH = Math.sqrt(sx * sx + sy * sy), iS = 1 / (sH > 1e-8 ? sH : 1e-8), sh = sep * mb * pm.dt * D.chromaShiftScale, sX = sx * iS * tx * sh, sY = sy * iS * ty * sh, tb = cl(mb * pm.dt * tpG, 0, D.pigmentTransportCeiling), b = c * 4;
        const q0 = pig[b]!, q1 = pig[b + 1]!, q2 = pig[b + 2]!, q3 = pig[b + 3]!;
        pSc[b] = q0 + (sC(pig, w, h, mw, mh, ox - sX * c0, oy - sY * c0, 0) - q0) * tb;
        pSc[b + 1] = q1 + (sC(pig, w, h, mw, mh, ox - sX * gSh, oy - sY * gSh, 1) - q1) * tb;
        pSc[b + 2] = q2 + (sC(pig, w, h, mw, mh, ox + sX * bSh, oy + sY * bSh, 2) - q2) * tb;
        pSc[b + 3] = q3 + (sC(pig, w, h, mw, mh, ox, oy, 3) - q3) * tb;
        if (aN >= aC.length) aC = u32(aC, aN + 1); aC[aN++] = b;
      }
      cp4(pig, pSc, aC, aN, 0);
    }
    if (mN > 0) {
      for (let i = 0; i < mN; i += 1) {
        const c = mC[i]!, t = cl((wet[c]! - W_MIN) * IW, 0, 1), d = Math.min(D.pigmentDiffusionCeiling, dfS * t * t * (3 - 2 * t));
        const y = (c / w) | 0, x = c - y * w, b = c * 4, we = (y * w + (x > 0 ? x - 1 : 0)) * 4, ea = (y * w + (x < mw ? x + 1 : mw)) * 4, so = ((y > 0 ? y - 1 : 0) * w + x) * 4, no = ((y < mh ? y + 1 : mh) * w + x) * 4;
        const k0 = pig[b]!, k1 = pig[b + 1]!, k2 = pig[b + 2]!, k3 = pig[b + 3]!;
        pSc[b] = k0 + (0.25 * (pig[we]! + pig[ea]! + pig[so]! + pig[no]!) - k0) * Math.min(pC, d * c0);
        pSc[b + 1] = k1 + (0.25 * (pig[we + 1]! + pig[ea + 1]! + pig[so + 1]! + pig[no + 1]!) - k1) * Math.min(pC, d * c1);
        pSc[b + 2] = k2 + (0.25 * (pig[we + 2]! + pig[ea + 2]! + pig[so + 2]! + pig[no + 2]!) - k2) * Math.min(pC, d * c2);
        pSc[b + 3] = k3 + (0.25 * (pig[we + 3]! + pig[ea + 3]! + pig[so + 3]! + pig[no + 3]!) - k3) * Math.min(pC, d * wR);
      }
      cp4(pig, pSc, mC, mN, 2);
    }
  }
}
const bC = (v: number): number => (!(v > 0) ? 0 : v >= 255 ? 255 : (v + 0.5) | 0);
export function rasterizeInkwashDisplayRgba(
  w: number, h: number, x0: number, y0: number, outW: number, outH: number,
  pig: Float32Array, fix: Float32Array, wet: Float32Array, paper: Readonly<{ r: number; g: number; b: number }>,
  str: number, sh: Readonly<{ r: number; g: number; b: number }>, lo: number, hi: number,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(outW * outH * 4), eR = bC(paper.r * 255), eG = bC(paper.g * 255), eB = bC(paper.b * 255), inv = 1 / Math.max(1e-8, hi - lo);
  const inB = LE && x0 >= 0 && y0 >= 0 && x0 + outW <= w && y0 + outH <= h;
  if (inB) new Uint32Array(rgba.buffer).fill(((eB << 16) | (eG << 8) | eR) >>> 0);
  const pR = paper.r * 255, pG = paper.g * 255, pB2 = paper.b * 255, shR = sh.r, shG = sh.g, shB = sh.b, kStr = str * EXP_LUT_SCALE;
  for (let y = 0; y < outH; y += 1) {
    const sy = y0 + y; if (sy < 0 || sy >= h) continue;
    const row = sy * w, outRow = y * outW;
    for (let x = 0; x < outW; x += 1) {
      const sx = x0 + x; if (sx < 0 || sx >= w) continue;
      const idx = row + sx, b = idx * 4, dR = (pig[b] ?? 0) + (fix[b] ?? 0), dG = (pig[b + 1] ?? 0) + (fix[b + 1] ?? 0), dB = (pig[b + 2] ?? 0) + (fix[b + 2] ?? 0), wt = wet[idx] ?? 0;
      if (dR === 0 && dG === 0 && dB === 0 && wt <= lo) { if (!inB) { const d = (outRow + x) * 4; rgba[d] = eR; rgba[d + 1] = eG; rgba[d + 2] = eB; } continue; }
      const d = (outRow + x) * 4, g = cl((wt - lo) * inv, 0, 1);
      let e0 = 1, e1 = 1, e2 = 1;
      if (dR !== 0) { const p = dR * kStr; if (p >= EXP_LUT_SIZE) e0 = 0; else if (p > 0) { const k = p | 0, u = p - k; e0 = EXP_LUT[k]! * (1 - u * (EXP_LUT_H - u * EXP_LUT_H2_HALF)); } else e0 = Math.exp(-dR * str); }
      if (dG === dR) e1 = e0; else if (dG !== 0) { const p = dG * kStr; if (p >= EXP_LUT_SIZE) e1 = 0; else if (p > 0) { const k = p | 0, u = p - k; e1 = EXP_LUT[k]! * (1 - u * (EXP_LUT_H - u * EXP_LUT_H2_HALF)); } else e1 = Math.exp(-dG * str); }
      if (dB === dR) e2 = e0; else if (dB === dG) e2 = e1; else if (dB !== 0) { const p = dB * kStr; if (p >= EXP_LUT_SIZE) e2 = 0; else if (p > 0) { const k = p | 0, u = p - k; e2 = EXP_LUT[k]! * (1 - u * (EXP_LUT_H - u * EXP_LUT_H2_HALF)); } else e2 = Math.exp(-dB * str); }
      const tR = e0 * (1 - g * shR), tG = e1 * (1 - g * shG), tB = e2 * (1 - g * shB);
      rgba[d] = bC(pR * tR); rgba[d + 1] = bC(pG * tG); rgba[d + 2] = bC(pB2 * tB); rgba[d + 3] = bC((1 - Math.min(tR, tG, tB)) * 255);
    }
  }
  return rgba;
}
