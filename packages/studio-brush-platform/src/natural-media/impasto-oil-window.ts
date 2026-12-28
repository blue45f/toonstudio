/** 두껍게 바른 유화 물감의 높이를 쌓고 고르고 긁는 계산. 펜촉의 계산은 `dip-pen-railroading-and-impasto.ts`에 있다. */

import { getStudioBrushNaturalMediaWasm64 } from "../wasm64-natural-media-accelerator";

import { evaluateDipPenRailroadingProfile } from "./dip-pen-railroading-and-impasto";

// 딥펜·임파스토 도구는 이 파일 하나만 늦게 부른다. 첫 화면은 펜촉 계산만 따로 가져간다.
export { evaluateDipPenRailroadingProfile };

const f = Math.fround;

const KM_R_MIN = 1e-4;

/** 스탬프/셰이더 업로드용 1D 횡단 알파 LUT(`samples` 포인트, [-1, 1])를 샘플링한다. */
export function sampleDipPenStrokeCrossSection(
  nibGap: number,
  gapMax: number,
  railroadThresholdRatio: number,
  samples = 33,
): Float32Array {
  const wasm = getStudioBrushNaturalMediaWasm64();
  if (wasm) return wasm.sampleDipPenCrossSection(nibGap, gapMax, railroadThresholdRatio, samples);
  const count = Math.max(3, Math.floor(samples));
  const out = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const crossPos = (i / (count - 1)) * 2 - 1;
    out[i] = evaluateDipPenRailroadingProfile(nibGap, gapMax, railroadThresholdRatio, crossPos).crossSectionAlpha;
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* 2. Kubelka-Munk 2-Flux 안료 혼색 & 유화 나이프 임파스토 스크레이프         */
/* -------------------------------------------------------------------------- */

export const OIL_OPACITY_K = 4;
export const OIL_YIELD_SCALE = 1.2;
export const OIL_LEVEL_RATE = 0.12;
export const OIL_RELOAD = 0.03;
export const OIL_EPS = 1e-6;

function clampReflectance(R: number): number {
  return R < KM_R_MIN ? KM_R_MIN : R > 1 ? 1 : R;
}

/** Kubelka-Munk F(R) = (1 - R)^2 / (2R), R ∈ [1e-4, 1]. */
export function reflectanceToKsRatio(R: number): number {
  const r = clampReflectance(R);
  return f(((1 - r) * (1 - r)) / (2 * r));
}

/** 역변환 R∞ = 1 + q - sqrt(q(q + 2)). */
export function ksRatioToReflectance(q: number): number {
  const qq = q < 0 ? 0 : q;
  return f(clampReflectance(1 + qq - Math.sqrt(qq * (qq + 2))));
}

const NB_DX = [-1, 1, 0, 0] as const;
const NB_DY = [0, 0, -1, 1] as const;

function kmMixChannel(ra: number, rb: number, tt: number): number {
  return ksRatioToReflectance(f(reflectanceToKsRatio(ra) * (1 - tt) + reflectanceToKsRatio(rb) * tt));
}

/** 선형 RGB 반사율 3채널 Kubelka-Munk 감산 안료 혼색. */
export function kmMixRgb(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  const tt = t < 0 ? 0 : t > 1 ? 1 : t;
  return [kmMixChannel(a[0], b[0], tt), kmMixChannel(a[1], b[1], tt), kmMixChannel(a[2], b[2], tt)];
}

/** 행 우선 유화 높이·젖음·색질량 로컬 윈도우. */
export interface ImpastoOilWindow {
  readonly width: number;
  readonly heightPx: number;
  /** 총 높이 H = base + volume. */
  readonly height: Float32Array;
  /** 마른 릴리프 높이 B. */
  readonly base: Float32Array;
  /** 이동 가능한 젖은 부피 m (≤ V). */
  readonly wet: Float32Array;
  /** 질량 가중 선형 반사율 색 C = V * color. */
  readonly cr: Float32Array;
  readonly cg: Float32Array;
  readonly cb: Float32Array;
}

export interface ImpastoOilCarry {
  r: number;
  g: number;
  b: number;
  loaded: boolean;
}

export function createImpastoOilCarry(): ImpastoOilCarry {
  return { r: 0, g: 0, b: 0, loaded: false };
}

export function createImpastoOilWindow(width: number, heightPx: number): ImpastoOilWindow {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(heightPx));
  const n = safeW * safeH;
  return {
    width: safeW,
    heightPx: safeH,
    height: new Float32Array(n),
    base: new Float32Array(n),
    wet: new Float32Array(n),
    cr: new Float32Array(n),
    cg: new Float32Array(n),
    cb: new Float32Array(n),
  };
}

function paintVolumeAt(win: ImpastoOilWindow, offset: number): number {
  const v = (win.height[offset] ?? 0) - (win.base[offset] ?? 0);
  return v > 0 ? v : 0;
}

/** 윈도우 전체의 총 물감 부피와 젖은 물감 부피 합을 측정한다(보존 법칙 검증용). */
export function measureImpastoVolume(win: ImpastoOilWindow): {
  readonly totalVolume: number;
  readonly wetVolume: number;
} {
  let totalVolume = 0;
  let wetVolume = 0;
  for (let i = 0; i < win.height.length; i += 1) {
    totalVolume += paintVolumeAt(win, i);
    wetVolume += win.wet[i] ?? 0;
  }
  return { totalVolume, wetVolume };
}

/** 물감 침착: `dep[o]` 부피를 더하고 아래 젖은 물감과 KM 혼색한다. */
export function depositImpastoOilWindow(
  win: ImpastoOilWindow,
  dep: Float32Array,
  color: readonly [number, number, number],
  mixing = 0.55,
): void {
  const wasm = getStudioBrushNaturalMediaWasm64();
  if (wasm) { wasm.oilDepositWindow(win.width, win.heightPx, win.height, win.base, win.wet, win.cr, win.cg, win.cb, dep, color, mixing); return; }
  const len = Math.min(dep.length, win.height.length);
  for (let o = 0; o < len; o += 1) {
    const dv = dep[o] ?? 0;
    if (dv <= 0) continue;
    const v0 = paintVolumeAt(win, o);
    const m0 = win.wet[o] ?? 0;
    let cr = color[0];
    let cg = color[1];
    let cb = color[2];
    if (v0 > OIL_EPS && m0 > OIL_EPS) {
      const t = dv / (dv + mixing * m0 + 1e-9);
      const tt = t < 0 ? 0 : t > 1 ? 1 : t;
      cr = kmMixChannel((win.cr[o] ?? 0) / v0, color[0], tt);
      cg = kmMixChannel((win.cg[o] ?? 0) / v0, color[1], tt);
      cb = kmMixChannel((win.cb[o] ?? 0) / v0, color[2], tt);
    }
    const v1 = v0 + dv;
    win.height[o] = f((win.height[o] ?? 0) + dv);
    win.wet[o] = f(m0 + dv);
    win.cr[o] = f(cr * v1);
    win.cg[o] = f(cg * v1);
    win.cb[o] = f(cb * v1);
  }
}

/** 붓/나이프가 들고 있는 픽업 색을 갱신한다. */
export function updateImpastoOilCarry(
  win: ImpastoOilWindow,
  weight: Float32Array,
  carry: ImpastoOilCarry,
  dabColor: readonly [number, number, number],
  depositTotal: number,
  pickup = 0.65,
): [number, number, number] {
  if (!carry.loaded) {
    carry.r = dabColor[0];
    carry.g = dabColor[1];
    carry.b = dabColor[2];
    carry.loaded = true;
    return [carry.r, carry.g, carry.b];
  }
  let mu = 0;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  if (pickup > 0) {
    const len = Math.min(weight.length, win.wet.length);
    for (let o = 0; o < len; o += 1) {
      const wgt = weight[o] ?? 0;
      if (wgt <= 0) continue;
      const m = win.wet[o] ?? 0;
      if (m <= OIL_EPS) continue;
      const v = paintVolumeAt(win, o);
      if (v <= OIL_EPS) continue;
      const q = wgt * m;
      mu += q;
      sr += (q * (win.cr[o] ?? 0)) / v;
      sg += (q * (win.cg[o] ?? 0)) / v;
      sb += (q * (win.cb[o] ?? 0)) / v;
    }
  }
  let cr = carry.r;
  let cg = carry.g;
  let cb = carry.b;
  if (mu > OIL_EPS) {
    const wMix = (pickup * mu) / (mu + depositTotal + 1e-9);
    const tt = wMix < 0 ? 0 : wMix > 1 ? 1 : wMix;
    cr = kmMixChannel(cr, sr / mu, tt);
    cg = kmMixChannel(cg, sg / mu, tt);
    cb = kmMixChannel(cb, sb / mu, tt);
  }
  cr = kmMixChannel(cr, dabColor[0], OIL_RELOAD);
  cg = kmMixChannel(cg, dabColor[1], OIL_RELOAD);
  cb = kmMixChannel(cb, dabColor[2], OIL_RELOAD);
  carry.r = cr;
  carry.g = cg;
  carry.b = cb;
  return [cr, cg, cb];
}

/** 부피 보존 no-flux gather 이류 밀기(젖은 물감 + 색 동반 이동, KM 혼색). */
export function pushImpastoOilWindow(
  win: ImpastoOilWindow,
  amount: Float32Array,
  dirX: Int8Array,
  dirY: Int8Array,
  mixing = 0.55,
): void {
  const wasm = getStudioBrushNaturalMediaWasm64();
  if (wasm) { wasm.oilPushWindow(win.width, win.heightPx, win.height, win.base, win.wet, win.cr, win.cg, win.cb, amount, dirX, dirY, mixing); return; }
  const { width: w, heightPx: h } = win;
  const n = w * h;
  const mv = new Float32Array(n);
  const target = new Int32Array(n).fill(-1);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const o = y * w + x;
      const a = amount[o] ?? 0;
      if (a <= 0) continue;
      const nx = x + (dirX[o] ?? 0);
      const ny = y + (dirY[o] ?? 0);
      if (nx < 0 || ny < 0 || nx >= w || ny >= h || (nx === x && ny === y)) continue;
      const m = win.wet[o] ?? 0;
      if (m <= OIL_EPS) continue;
      mv[o] = f(m * (a > 1 ? 1 : a));
      target[o] = ny * w + nx;
    }
  }
  const outH = new Float32Array(win.height);
  const outWet = new Float32Array(win.wet);
  const outR = new Float32Array(win.cr);
  const outG = new Float32Array(win.cg);
  const outB = new Float32Array(win.cb);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const o = y * w + x;
      const v0 = paintVolumeAt(win, o);
      const own = mv[o] ?? 0;
      const vr = v0 - own;
      const mr = (win.wet[o] ?? 0) - own;
      let cr = v0 > OIL_EPS ? (win.cr[o] ?? 0) / v0 : 0;
      let cg = v0 > OIL_EPS ? (win.cg[o] ?? 0) / v0 : 0;
      let cb = v0 > OIL_EPS ? (win.cb[o] ?? 0) / v0 : 0;
      let incoming = 0;
      for (let k = 0; k < 4; k += 1) {
        const sx = x + (NB_DX[k] ?? 0);
        const sy = y + (NB_DY[k] ?? 0);
        if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
        const so = sy * w + sx;
        if ((target[so] ?? -1) !== o) continue;
        const q = mv[so] ?? 0;
        if (q <= 0) continue;
        const sv = paintVolumeAt(win, so);
        if (sv <= OIL_EPS) continue;
        const qr = (win.cr[so] ?? 0) / sv;
        const qg = (win.cg[so] ?? 0) / sv;
        const qb = (win.cb[so] ?? 0) / sv;
        if (vr + incoming <= OIL_EPS) {
          cr = qr;
          cg = qg;
          cb = qb;
        } else {
          const t = q / (q + mixing * (mr + incoming) + 1e-9);
          const tt = t < 0 ? 0 : t > 1 ? 1 : t;
          cr = kmMixChannel(cr, qr, tt);
          cg = kmMixChannel(cg, qg, tt);
          cb = kmMixChannel(cb, qb, tt);
        }
        incoming += q;
      }
      const vNew = vr + incoming;
      outH[o] = f((win.base[o] ?? 0) + vNew);
      outWet[o] = f(mr + incoming);
      outR[o] = f(cr * vNew);
      outG[o] = f(cg * vNew);
      outB[o] = f(cb * vNew);
    }
  }
  win.height.set(outH);
  win.wet.set(outWet);
  win.cr.set(outR);
  win.cg.set(outG);
  win.cb.set(outB);
}

export interface PaletteKnifeScrapeOptions {
  readonly centerX: number;
  readonly centerY: number;
  readonly radius: number;
  readonly angleRad: number;
  /** 긁어내는 강도 [0, 0.95]. 기본 0.72. */
  readonly scrapeStrength?: number;
  /** 혼색 가중치 [0, 1]. 기본 0.55. */
  readonly mixing?: number;
  /** 측면 가장자리 둑(Ridge) 형성 비율 [0, 1]. 기본 0.45. */
  readonly lateralRidgeThreshold?: number;
}

/**
 * 유화 팔레트 나이프 임파스토 스크레이프:
 * 나이프 중심의 젖은 물감을 진행 방향과 양 측면 가장자리로 밀어내어 중앙은 얇아지고
 * 가장자리에는 부피 보존 임파스토 둑(Ridge)이 쌓이게 한다.
 */
export function scrapeImpastoPaletteKnife(
  win: ImpastoOilWindow,
  options: PaletteKnifeScrapeOptions,
): void {
  const { width: w, heightPx: h } = win;
  const n = w * h;
  if (n === 0 || !(options.radius > 0)) return;
  const wasm = getStudioBrushNaturalMediaWasm64();
  if (wasm) { wasm.oilScrapePaletteKnife(w, h, win.height, win.base, win.wet, win.cr, win.cg, win.cb, [options.centerX, options.centerY, options.radius, options.angleRad, options.scrapeStrength ?? 0.72, options.mixing ?? 0.55, options.lateralRidgeThreshold ?? 0.45]); return; }
  const clampedStrength = Math.max(0, Math.min(0.95, options.scrapeStrength ?? 0.72));
  const mixing = Math.max(0, Math.min(1, options.mixing ?? 0.55));
  const ridgeThreshold = Math.max(0.15, Math.min(0.85, options.lateralRidgeThreshold ?? 0.45));

  const cosA = Math.cos(options.angleRad);
  const sinA = Math.sin(options.angleRad);
  const stepX = Math.round(cosA) as -1 | 0 | 1;
  const stepY = Math.round(sinA) as -1 | 0 | 1;
  const primaryDx: -1 | 0 | 1 = stepX === 0 && stepY === 0 ? 1 : stepX;
  const primaryDy: -1 | 0 | 1 = stepX === 0 && stepY === 0 ? 0 : stepY;
  // 4-이웃 gather 제약을 지키기 위해 측면 방향은 주축에 수직인 단일 축으로 분해한다.
  const lateralAxisX: -1 | 0 | 1 = primaryDx === 0 ? 1 : 0;
  const lateralAxisY: -1 | 0 | 1 = primaryDx === 0 ? 0 : 1;

  const amount = new Float32Array(n);
  const dirX = new Int8Array(n);
  const dirY = new Int8Array(n);

  const rSq = options.radius * options.radius;
  const invRadius = 1 / options.radius;
  const y0 = Math.max(0, Math.floor(options.centerY - options.radius));
  const y1 = Math.min(h - 1, Math.ceil(options.centerY + options.radius));
  const x0 = Math.max(0, Math.floor(options.centerX - options.radius));
  const x1 = Math.min(w - 1, Math.ceil(options.centerX + options.radius));
  for (let y = y0; y <= y1; y += 1) {
    const dy = y - options.centerY;
    const dySq = dy * dy;
    for (let x = x0; x <= x1; x += 1) {
      const dx = x - options.centerX;
      const distSq = dx * dx + dySq;
      if (distSq > rSq) continue;
      const dist = Math.sqrt(distSq);
      const o = y * w + x;
      const radialFalloff = 1 - dist * invRadius * 0.65;
      amount[o] = f(clampedStrength * radialFalloff);
      const cross = -dx * sinA + dy * cosA;
      if (Math.abs(cross) > options.radius * ridgeThreshold) {
        const sign = cross >= 0 ? 1 : -1;
        dirX[o] = (lateralAxisX * sign) as -1 | 0 | 1;
        dirY[o] = (lateralAxisY * sign) as -1 | 0 | 1;
      } else {
        dirX[o] = primaryDx;
        dirY[o] = primaryDy;
      }
    }
  }

  const passes = Math.max(1, Math.min(4, Math.round(options.radius * 0.4)));
  for (let p = 0; p < passes; p += 1) {
    pushImpastoOilWindow(win, amount, dirX, dirY, mixing);
  }
}

export interface ImpastoStepOptions {
  readonly viscosity: number;
  readonly oilYield: number;
  readonly dryingMs: number;
  readonly dtMs: number;
}

/** Bingham 항복 문턱 레벨링과 시간척도 건조 감쇠를 1스텝 진행한다. */
export function stepImpastoBinghamLeveling(
  win: ImpastoOilWindow,
  options: ImpastoStepOptions,
): { readonly movedVolume: number } {
  const wasm = getStudioBrushNaturalMediaWasm64();
  if (wasm) return { movedVolume: wasm.oilStepBinghamLeveling(win.width, win.heightPx, win.height, win.base, win.wet, win.cr, win.cg, win.cb, [options.viscosity, options.oilYield, options.dryingMs, options.dtMs]) };
  const { width: w, heightPx: h } = win;
  const rate = OIL_LEVEL_RATE * Math.max(0, 1 - options.viscosity) * (options.dtMs / (1000 / 60));
  const yieldH = Math.max(0, options.oilYield) * OIL_YIELD_SCALE;
  let movedVolume = 0;

  if (rate > 0) {
    const outH = new Float32Array(win.height);
    const outWet = new Float32Array(win.wet);
    const outR = new Float32Array(win.cr);
    const outG = new Float32Array(win.cg);
    const outB = new Float32Array(win.cb);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const o = y * w + x;
        const ho = win.height[o] ?? 0;
        const mo = win.wet[o] ?? 0;
        const vo = paintVolumeAt(win, o);
        let out = 0;
        let inV = 0;
        let inR = 0;
        let inG = 0;
        let inB = 0;
        for (let k = 0; k < 4; k += 1) {
          const nx = x + (NB_DX[k] ?? 0);
          const ny = y + (NB_DY[k] ?? 0);
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const no = ny * w + nx;
          const hn = win.height[no] ?? 0;
          const dOut = ho - hn - yieldH;
          if (dOut > 0 && mo > OIL_EPS) out += Math.min(rate * dOut, 0.25 * mo);
          const dIn = hn - ho - yieldH;
          const mn = win.wet[no] ?? 0;
          if (dIn > 0 && mn > OIL_EPS) {
            const fl = Math.min(rate * dIn, 0.25 * mn);
            const vn = Math.max(paintVolumeAt(win, no), OIL_EPS);
            inV += fl;
            inR += (fl * (win.cr[no] ?? 0)) / vn;
            inG += (fl * (win.cg[no] ?? 0)) / vn;
            inB += (fl * (win.cb[no] ?? 0)) / vn;
          }
        }
        if (out <= 0 && inV <= 0) continue;
        movedVolume += out + inV;
        const cr = vo > OIL_EPS ? (win.cr[o] ?? 0) / vo : 0;
        const cg = vo > OIL_EPS ? (win.cg[o] ?? 0) / vo : 0;
        const cb = vo > OIL_EPS ? (win.cb[o] ?? 0) / vo : 0;
        outH[o] = f(ho - out + inV);
        outWet[o] = f(mo - out + inV);
        outR[o] = f((win.cr[o] ?? 0) - out * cr + inR);
        outG[o] = f((win.cg[o] ?? 0) - out * cg + inG);
        outB[o] = f((win.cb[o] ?? 0) - out * cb + inB);
      }
    }
    win.height.set(outH);
    win.wet.set(outWet);
    win.cr.set(outR);
    win.cg.set(outG);
    win.cb.set(outB);
  }

  const decay = 1 - Math.min(1, Math.max(0, options.dtMs) / Math.max(1, options.dryingMs));
  for (let i = 0; i < win.wet.length; i += 1) {
    const m = win.wet[i] ?? 0;
    if (m > 0) win.wet[i] = m * decay < OIL_EPS ? 0 : f(m * decay);
  }

  return { movedVolume };
}

/** 높이장 H로부터 스페큘러 임파스토 조명용 단위 법선 벡터(nx, ny, nz)를 계산한다. */
export function computeImpastoReliefNormals(
  win: ImpastoOilWindow,
  reliefScale = 2.0,
): Float32Array {
  const wasm = getStudioBrushNaturalMediaWasm64();
  if (wasm) return wasm.oilComputeReliefNormals(win.width, win.heightPx, win.height, reliefScale);
  const { width: w, heightPx: h } = win;
  const normals = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y += 1) {
    const ym = y > 0 ? y - 1 : y;
    const yp = y + 1 < h ? y + 1 : y;
    for (let x = 0; x < w; x += 1) {
      const xm = x > 0 ? x - 1 : x;
      const xp = x + 1 < w ? x + 1 : x;
      const dhdx = ((win.height[y * w + xp] ?? 0) - (win.height[y * w + xm] ?? 0)) * 0.5 * reliefScale;
      const dhdy = ((win.height[yp * w + x] ?? 0) - (win.height[ym * w + x] ?? 0)) * 0.5 * reliefScale;
      const lenSq = dhdx * dhdx + dhdy * dhdy + 1;
      const invLen = lenSq < 1e300 ? 1 / Math.sqrt(lenSq) : 1 / Math.hypot(-dhdx, -dhdy, 1);
      const out = (y * w + x) * 3;
      normals[out] = f(-dhdx * invLen);
      normals[out + 1] = f(-dhdy * invLen);
      normals[out + 2] = f(invLen);
    }
  }
  return normals;
}
