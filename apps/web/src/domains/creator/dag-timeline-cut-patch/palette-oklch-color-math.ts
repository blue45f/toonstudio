/**
 * sRGB ↔ OKLCH ↔ CIE L*a*b*(L* 0..100, D65) 변환,
 * Sharma(2005) 표준 CIEDE2000 ΔE00 지각 색차,
 * 그리고 2·3단 셀 셰이딩 램프 유도 순수 색과학 모듈.
 */

export interface SrgbColor { readonly r: number; readonly g: number; readonly b: number; }
export interface OklchColor { readonly l: number; readonly c: number; readonly h: number; }
export interface CieLabColor { readonly l: number; readonly a: number; readonly b: number; }
export type CelShadingMode = "2-tone" | "3-tone";

export interface CelShadingRamp {
  readonly mode: CelShadingMode;
  readonly baseHex: string;
  readonly baseOklch: OklchColor;
  readonly shadowHex: string;
  readonly shadowOklch: OklchColor;
  readonly highlightHex: string | null;
  readonly highlightOklch: OklchColor | null;
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{6})$/;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const LAB_DELTA = 6 / 29;
const LAB_DELTA_CUBED = LAB_DELTA ** 3;
const LAB_LINEAR_SLOPE = 1 / (3 * LAB_DELTA * LAB_DELTA);
const POW25_7 = 25 ** 7;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function normHue(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod === 0 ? 0 : mod;
}

function srgbToLinear(c: number): number {
  const u = clampUnit(c);
  return u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(c: number): number {
  const u = clampUnit(c);
  return u <= 0.0031308 ? 12.92 * u : 1.055 * u ** (1 / 2.4) - 0.055;
}

/** `#RRGGBB` 문자열을 정규화 sRGB(0..1)로 파싱한다. */
export function parseHexToSrgb(hex: string): SrgbColor | null {
  if (typeof hex !== "string") return null;
  const match = HEX_COLOR_RE.exec(hex.trim());
  if (!match) return null;
  const value = Number.parseInt(match[1], 16);
  return {
    r: ((value >>> 16) & 0xff) / 255,
    g: ((value >>> 8) & 0xff) / 255,
    b: (value & 0xff) / 255,
  };
}

/** 정규화 sRGB(0..1)를 대문자 `#RRGGBB` 문자열로 변환한다. */
export function srgbToHex(rgb: SrgbColor): string {
  const byteHex = (v: number): string =>
    Math.round(clampUnit(v) * 255).toString(16).padStart(2, "0").toUpperCase();
  return `#${byteHex(rgb.r)}${byteHex(rgb.g)}${byteHex(rgb.b)}`;
}

/** sRGB(0..1)를 OKLCH 좌표로 변환한다(무채색 C≈0일 때 H는 NaN 없이 정확히 0). */
export function srgbToOklch(rgb: SrgbColor): OklchColor {
  const r = srgbToLinear(rgb.r);
  const g = srgbToLinear(rgb.g);
  const b = srgbToLinear(rgb.b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bOk = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(a, bOk);
  const H = C < 1e-6 || !Number.isFinite(C) ? 0 : normHue(Math.atan2(bOk, a) * RAD_TO_DEG);
  return {
    l: Number(clampUnit(L).toFixed(4)),
    c: C < 1e-6 || !Number.isFinite(C) ? 0 : Number(C.toFixed(4)),
    h: Number(H.toFixed(2)),
  };
}

/** OKLCH 좌표를 정규화 sRGB(0..1)로 역변환한다. */
export function oklchToSrgb(color: OklchColor): SrgbColor {
  const L = clampUnit(color.l);
  const C = Number.isFinite(color.c) && color.c > 0 ? color.c : 0;
  const hRad = C === 0 ? 0 : normHue(color.h) * DEG_TO_RAD;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

/** CSS `oklch(L C H)` 표기 문자열을 생성한다. */
export function formatOklchCss(color: OklchColor): string {
  const safeC = Number.isFinite(color.c) && color.c > 0 ? color.c : 0;
  const safeH = safeC === 0 ? 0 : normHue(color.h);
  return `oklch(${clampUnit(color.l).toFixed(3)} ${safeC.toFixed(3)} ${safeH.toFixed(1)})`;
}

/** OKLCH 좌표를 D65 기준 CIE 1976 L*a*b* (L* ∈ [0, 100]) 좌표로 변환한다. */
export function oklchToCieLab(color: OklchColor): CieLabColor {
  const L = clampUnit(color.l);
  const C = Number.isFinite(color.c) && color.c > 0 ? color.c : 0;
  const hRad = C === 0 ? 0 : normHue(color.h) * DEG_TO_RAD;
  const aOk = C * Math.cos(hRad);
  const bOk = C * Math.sin(hRad);
  const l = (L + 0.3963377774 * aOk + 0.2158037573 * bOk) ** 3;
  const m = (L - 0.1055613458 * aOk - 0.0638541728 * bOk) ** 3;
  const s = (L - 0.0894841775 * aOk - 1.291485548 * bOk) ** 3;
  const rLin = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bLin = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  const x = (0.4124564 * rLin + 0.3575761 * gLin + 0.1804375 * bLin) / 0.95047;
  const y = 0.2126729 * rLin + 0.7151522 * gLin + 0.072175 * bLin;
  const z = (0.0193339 * rLin + 0.119192 * gLin + 0.9503041 * bLin) / 1.08883;
  const f = (t: number): number => (t > LAB_DELTA_CUBED ? Math.cbrt(t) : LAB_LINEAR_SLOPE * t + 4 / 29);
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return { l: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/** CIE L*a*b*(L* 0..100) 좌표 간 Sharma, Wu, Dalal(2005) 표준 CIEDE2000 색차(ΔE00)를 계산한다. */
export function computeCiede2000Lab(lab1: CieLabColor, lab2: CieLabColor): number {
  const cBar = 0.5 * (Math.hypot(lab1.a, lab1.b) + Math.hypot(lab2.a, lab2.b));
  const cBar7 = cBar ** 7;
  const g = cBar === 0 ? 0 : 0.5 * (1 - Math.sqrt(cBar7 / (cBar7 + POW25_7)));
  const a1p = (1 + g) * lab1.a;
  const a2p = (1 + g) * lab2.a;
  const c1p = Math.hypot(a1p, lab1.b);
  const c2p = Math.hypot(a2p, lab2.b);
  const h1p = c1p < 1e-12 ? 0 : normHue(Math.atan2(lab1.b, a1p) * RAD_TO_DEG);
  const h2p = c2p < 1e-12 ? 0 : normHue(Math.atan2(lab2.b, a2p) * RAD_TO_DEG);
  const dLp = lab2.l - lab1.l;
  const dCp = c2p - c1p;
  const cProd = c1p * c2p;
  let dhp = 0;
  if (cProd > 0) {
    const diff = h2p - h1p;
    dhp = Math.abs(diff) <= 180 ? diff : diff > 180 ? diff - 360 : diff + 360;
  }
  const dHp = 2 * Math.sqrt(cProd) * Math.sin(dhp * 0.5 * DEG_TO_RAD);
  const lBarP = 0.5 * (lab1.l + lab2.l);
  const cBarP = 0.5 * (c1p + c2p);
  let hBarP = h1p + h2p;
  if (cProd > 0) {
    if (Math.abs(h1p - h2p) <= 180) hBarP = 0.5 * (h1p + h2p);
    else if (h1p + h2p < 360) hBarP = 0.5 * (h1p + h2p + 360);
    else hBarP = 0.5 * (h1p + h2p - 360);
  }
  const t =
    1 -
    0.17 * Math.cos((hBarP - 30) * DEG_TO_RAD) +
    0.24 * Math.cos(2 * hBarP * DEG_TO_RAD) +
    0.32 * Math.cos((3 * hBarP + 6) * DEG_TO_RAD) -
    0.2 * Math.cos((4 * hBarP - 63) * DEG_TO_RAD);
  const lTerm = (lBarP - 50) ** 2;
  const sL = 1 + (0.015 * lTerm) / Math.sqrt(20 + lTerm);
  const sC = 1 + 0.045 * cBarP;
  const sH = 1 + 0.015 * cBarP * t;
  const dTheta = 30 * Math.exp(-(((hBarP - 275) / 25) ** 2));
  const cBarP7 = cBarP ** 7;
  const rC = cBarP === 0 ? 0 : 2 * Math.sqrt(cBarP7 / (cBarP7 + POW25_7));
  const rT = -Math.sin(2 * dTheta * DEG_TO_RAD) * rC;
  const [dl, dc, dh] = [dLp / sL, dCp / sC, dHp / sH];
  return Number(Math.sqrt(Math.max(0, dl * dl + dc * dc + dh * dh + rT * dc * dh)).toFixed(4));
}

/** 두 OKLCH 색상을 CIE L*a*b*(L* 0..100)로 변환한 뒤 CIEDE2000 ΔE00을 계산한다. */
export function computeOklchDeltaE00(a: OklchColor, b: OklchColor): number {
  return computeCiede2000Lab(oklchToCieLab(a), oklchToCieLab(b));
}

/** 기준 sRGB Hex로부터 sRGB 색역 실현 가능한 2·3단 OKLCH 셀 셰이딩 톤 램프를 결정론적으로 유도한다. */
export function deriveCelShadingRamp(baseHex: string, mode: CelShadingMode): CelShadingRamp | null {
  const srgb = parseHexToSrgb(baseHex);
  if (!srgb) return null;
  const baseOklch = srgbToOklch(srgb);
  const rawShadow: OklchColor = {
    l: Number(clampUnit(baseOklch.l - 0.13).toFixed(4)),
    c: Number(Math.min(0.28, baseOklch.c + 0.016).toFixed(4)),
    h: baseOklch.c === 0 ? 0 : Number(normHue(baseOklch.h - 8).toFixed(2)),
  };
  const shadowSrgb = oklchToSrgb(rawShadow);
  const shadowHex = srgbToHex(shadowSrgb);
  const shadowOklch = srgbToOklch(parseHexToSrgb(shadowHex) ?? shadowSrgb);

  let highlightHex: string | null = null;
  let highlightOklch: OklchColor | null = null;
  if (mode === "3-tone") {
    const rawHi: OklchColor = {
      l: Number(clampUnit(baseOklch.l + 0.1).toFixed(4)),
      c: Number(Math.max(0, baseOklch.c - 0.014).toFixed(4)),
      h: baseOklch.c === 0 ? 0 : Number(normHue(baseOklch.h + 6).toFixed(2)),
    };
    const hiSrgb = oklchToSrgb(rawHi);
    highlightHex = srgbToHex(hiSrgb);
    highlightOklch = srgbToOklch(parseHexToSrgb(highlightHex) ?? hiSrgb);
  }
  const canonicalBaseHex = srgbToHex(srgb);
  return {
    mode,
    baseHex: canonicalBaseHex,
    baseOklch: srgbToOklch(parseHexToSrgb(canonicalBaseHex) ?? srgb),
    shadowHex,
    shadowOklch,
    highlightHex,
    highlightOklch,
  };
}
