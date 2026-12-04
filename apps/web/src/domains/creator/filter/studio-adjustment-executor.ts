/**
 * studio-adjustment-executor.ts
 *
 * PSD 미지원 10종 확장 검토(2026-10-14) 판정으로 `StudioAdjustmentKind`에 추가된
 * 6종의 픽셀 실행기: brightness-contrast · exposure · vibrance · invert ·
 * posterize · threshold. 여기에 전수 대응(2026-10-15)으로 4종을 더했다:
 * black-white(헥스콘 분해) · photo-filter(기존 studio-photo-filter 위임) ·
 * selective-color(CMYK 근사) · color-lookup(.cube 3D LUT 삼선형 보간).
 *
 * Native `wasm64` (`memory64`) 확장 스위트 런타임이 예열된 경우 10종 전부를
 * Rust 커널(`wasm_apply_raster_adjustment_rgba` · `wasm_apply_cube_lut_3d_rgba`)로
 * 제자리 가속 실행하고, 미준비 시 아래 결정론적 TS 참조 수식으로 즉시 폴백(Fail-Closed)한다.
 */
import { applyStudioExposureAdjustment } from "../studio-advanced-pixel-filters";
import type { StudioImageDataLike } from "../studio-filters";
import { applyPhotoFilter } from "../studio-photo-filter";
import { applyVibrance, normalizeVibrance } from "../studio-vibrance";
import {
  tryWasmCubeLut3dInPlace,
  tryWasmRasterAdjustmentInPlace,
} from "../wasm64-runtime-bridge/studio-wasm64-drawing-tools-bridge";
import type { WasmRasterAdjustmentKind } from "../wasm64-runtime-bridge/wasm64-extended-suite-types";

import type { StudioAdjustmentKind } from "./studio-adjustment-effect-graph";

/** 효과 그래프 노드 파라미터와 같은 값 유니온. */
export type StudioAdjustmentParameters = Readonly<
  Record<string, number | string | boolean | readonly number[]>
>;

/** 이 실행기가 픽셀로 실행할 수 있는 조정 종류. */
export const STUDIO_ADJUSTMENT_EXECUTOR_KINDS = [
  "brightness-contrast",
  "exposure",
  "vibrance",
  "invert",
  "posterize",
  "threshold",
  "black-white",
  "photo-filter",
  "selective-color",
  "color-lookup",
] as const satisfies readonly StudioAdjustmentKind[];

export type StudioAdjustmentExecutorKind =
  (typeof STUDIO_ADJUSTMENT_EXECUTOR_KINDS)[number];

function numParam(
  parameters: StudioAdjustmentParameters,
  key: string,
): number | undefined {
  const value = parameters[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function tryWasmLinearPixelsAdjustment(
  data: Uint8ClampedArray,
  kind: WasmRasterAdjustmentKind,
  params: readonly number[],
): boolean {
  const pixelCount = data.length >>> 2;
  if (pixelCount <= 0 || pixelCount * 4 !== data.length) return false;
  return tryWasmRasterAdjustmentInPlace(data, pixelCount, 1, kind, params);
}

// ---------------------------------------------------------------------------
// brightness/contrast — PSD 척도: brightness -150..150, contrast -50..100
// ---------------------------------------------------------------------------

export interface StudioBrightnessContrast {
  readonly brightness: number;
  readonly contrast: number;
  readonly useLegacy: boolean;
}

export function normalizeBrightnessContrast(
  parameters: StudioAdjustmentParameters,
): StudioBrightnessContrast {
  const useLegacy = parameters.useLegacy;
  return {
    brightness: clamp(numParam(parameters, "brightness") ?? 0, -150, 150),
    contrast: clamp(numParam(parameters, "contrast") ?? 0, -50, 100),
    useLegacy: typeof useLegacy === "boolean" ? useLegacy : false,
  };
}

export function applyBrightnessContrast(
  img: StudioImageDataLike,
  parameters: StudioAdjustmentParameters,
): void {
  const { brightness, contrast } = normalizeBrightnessContrast(parameters);
  if (brightness === 0 && contrast === 0) return;
  const data = img.data;
  if (tryWasmLinearPixelsAdjustment(data, "brightness-contrast", [brightness, contrast])) {
    return;
  }
  const factor = 1 + contrast / 100;
  const shift = (brightness / 150) * 127.5;
  for (let i = 0; i < data.length; i += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      data[i + channel] = (data[i + channel]! - 127.5) * factor + 127.5 + shift;
    }
  }
}

// ---------------------------------------------------------------------------
// exposure — 기존 실행기에 위임
// ---------------------------------------------------------------------------

export function applyExposureAdjustment(
  img: StudioImageDataLike,
  parameters: StudioAdjustmentParameters,
): void {
  applyStudioExposureAdjustment(img, {
    exposure: numParam(parameters, "exposure") ?? 0,
    gamma: numParam(parameters, "gamma") ?? 1,
    offset: numParam(parameters, "offset") ?? 0,
  });
}

// ---------------------------------------------------------------------------
// vibrance — 기존 실행기에 위임
// ---------------------------------------------------------------------------

export function applyVibranceAdjustment(
  img: StudioImageDataLike,
  parameters: StudioAdjustmentParameters,
): void {
  applyVibrance(
    img,
    normalizeVibrance({
      vibrance: numParam(parameters, "vibrance"),
      saturation: numParam(parameters, "saturation"),
    }),
  );
}

// ---------------------------------------------------------------------------
// invert — 파라미터 없음
// ---------------------------------------------------------------------------

export function applyInvertAdjustment(img: StudioImageDataLike): void {
  const data = img.data;
  if (tryWasmLinearPixelsAdjustment(data, "invert", [])) {
    return;
  }
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255 - data[i]!;
    data[i + 1] = 255 - data[i + 1]!;
    data[i + 2] = 255 - data[i + 2]!;
  }
}

// ---------------------------------------------------------------------------
// posterize — PSD 척도: levels 2..255 (기본 4)
// ---------------------------------------------------------------------------

export function normalizePosterizeLevels(
  parameters: StudioAdjustmentParameters,
): number {
  return Math.round(clamp(numParam(parameters, "levels") ?? 4, 2, 255));
}

export function applyPosterizeAdjustment(
  img: StudioImageDataLike,
  parameters: StudioAdjustmentParameters,
): void {
  const levels = normalizePosterizeLevels(parameters);
  const data = img.data;
  if (tryWasmLinearPixelsAdjustment(data, "posterize", [levels])) {
    return;
  }
  const band = 256 / levels;
  const scale = 255 / (levels - 1);
  for (let i = 0; i < data.length; i += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      const step = Math.min(levels - 1, Math.floor(data[i + channel]! / band));
      data[i + channel] = step * scale;
    }
  }
}

// ---------------------------------------------------------------------------
// threshold — PSD 척도: level 1..255 (기본 128)
// ---------------------------------------------------------------------------

export function normalizeThresholdLevel(
  parameters: StudioAdjustmentParameters,
): number {
  return Math.round(clamp(numParam(parameters, "level") ?? 128, 1, 255));
}

export function applyThresholdAdjustment(
  img: StudioImageDataLike,
  parameters: StudioAdjustmentParameters,
): void {
  const level = normalizeThresholdLevel(parameters);
  const data = img.data;
  if (tryWasmLinearPixelsAdjustment(data, "threshold", [level])) {
    return;
  }
  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!);
    const value = lum < level ? 0 : 255;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
  }
}

// ---------------------------------------------------------------------------
// black-white — PSD 척도: 6색 가중 -200..300 (기본 40/60/40/60/20/80)
// ---------------------------------------------------------------------------

export interface StudioBlackWhiteWeights {
  readonly reds: number;
  readonly yellows: number;
  readonly greens: number;
  readonly cyans: number;
  readonly blues: number;
  readonly magentas: number;
}

const BW_DEFAULTS: StudioBlackWhiteWeights = {
  reds: 40, yellows: 60, greens: 40, cyans: 60, blues: 20, magentas: 80,
};

export function normalizeBlackWhite(
  parameters: StudioAdjustmentParameters,
): StudioBlackWhiteWeights {
  const pick = (key: keyof StudioBlackWhiteWeights): number =>
    clamp(numParam(parameters, key) ?? BW_DEFAULTS[key], -200, 300);
  return {
    reds: pick("reds"), yellows: pick("yellows"), greens: pick("greens"),
    cyans: pick("cyans"), blues: pick("blues"), magentas: pick("magentas"),
  };
}

function hexChannels(hex: string | undefined): readonly [number, number, number] | undefined {
  if (!hex) return undefined;
  const m = /^#([0-9a-fA-F]{6})$/.exec(hex);
  if (!m) return undefined;
  const packed = Number.parseInt(m[1]!, 16);
  return [(packed >> 16) & 0xff, (packed >> 8) & 0xff, packed & 0xff];
}

export function applyBlackWhiteAdjustment(
  img: StudioImageDataLike,
  parameters: StudioAdjustmentParameters,
): void {
  const w = normalizeBlackWhite(parameters);
  const tintRaw = parameters.tintColor;
  const tint = parameters.useTint === true
    ? hexChannels(typeof tintRaw === "string" ? tintRaw : undefined)
    : undefined;
  const data = img.data;
  if (
    tryWasmLinearPixelsAdjustment(data, "black-white", [
      w.reds,
      w.yellows,
      w.greens,
      w.cyans,
      w.blues,
      w.magentas,
      tint ? 1 : 0,
      tint ? tint[0] : 0,
      tint ? tint[1] : 0,
      tint ? tint[2] : 0,
    ])
  ) {
    return;
  }
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const mn = Math.min(r, g, b);
    let gray = mn;
    if (b === mn) {
      const rr = r - mn;
      const gg = g - mn;
      if (rr >= gg) gray += (rr - gg) * (w.reds / 100) + gg * (w.yellows / 100);
      else gray += (gg - rr) * (w.greens / 100) + rr * (w.yellows / 100);
    } else if (r === mn) {
      const gg = g - mn;
      const bb = b - mn;
      if (gg >= bb) gray += (gg - bb) * (w.greens / 100) + bb * (w.cyans / 100);
      else gray += (bb - gg) * (w.blues / 100) + gg * (w.cyans / 100);
    } else {
      const rr = r - mn;
      const bb = b - mn;
      if (bb >= rr) gray += (bb - rr) * (w.blues / 100) + rr * (w.magentas / 100);
      else gray += (rr - bb) * (w.reds / 100) + bb * (w.magentas / 100);
    }
    if (tint) {
      data[i] = gray * (0.4 + 1.2 * (tint[0] / 255));
      data[i + 1] = gray * (0.4 + 1.2 * (tint[1] / 255));
      data[i + 2] = gray * (0.4 + 1.2 * (tint[2] / 255));
    } else {
      data[i] = gray;
      data[i + 1] = gray;
      data[i + 2] = gray;
    }
  }
}

// ---------------------------------------------------------------------------
// photo-filter — 기존 studio-photo-filter 엔진 위임
// ---------------------------------------------------------------------------

export function applyPhotoFilterAdjustment(
  img: StudioImageDataLike,
  parameters: StudioAdjustmentParameters,
): void {
  const color = parameters.color;
  applyPhotoFilter(img, {
    color: typeof color === "string" ? color : "#ec8a00",
    density: clamp(numParam(parameters, "density") ?? 25, 0, 100),
    preserveLuminosity: parameters.preserveLuminosity !== false,
  });
}

// ---------------------------------------------------------------------------
// selective-color — PSD 척도: mode relative|absolute, 9범위 × CMYK -100..100
// ---------------------------------------------------------------------------

const SELECTIVE_RANGE_NAMES = [
  "reds", "yellows", "greens", "cyans", "blues", "magentas", "whites", "neutrals", "blacks",
] as const;

type SelectiveRangeName = (typeof SELECTIVE_RANGE_NAMES)[number];

function selectiveCategory(r: number, g: number, b: number): SelectiveRangeName {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx - mn < 12) {
    const lightness = (mx + mn) / 2 / 255;
    if (lightness > 0.8) return "whites";
    if (lightness < 0.2) return "blacks";
    return "neutrals";
  }
  const d = mx - mn;
  let h: number;
  if (mx === r) h = 60 * (((g - b) / d) % 6);
  else if (mx === g) h = 60 * ((b - r) / d + 2);
  else h = 60 * ((r - g) / d + 4);
  if (h < 0) h += 360;
  if (h < 30 || h >= 330) return "reds";
  if (h < 90) return "yellows";
  if (h < 150) return "greens";
  if (h < 210) return "cyans";
  if (h < 270) return "blues";
  return "magentas";
}

export function applySelectiveColorAdjustment(
  img: StudioImageDataLike,
  parameters: StudioAdjustmentParameters,
): void {
  const mode = parameters.mode === "absolute" ? "absolute" : "relative";
  const ranges = new Map<SelectiveRangeName, readonly number[]>();
  for (const name of SELECTIVE_RANGE_NAMES) {
    const values = parameters[`range.${name}`];
    if (Array.isArray(values) && values.length >= 4) ranges.set(name, values);
  }
  if (ranges.size === 0) return;

  const data = img.data;
  const wasmParams = new Float32Array(40);
  wasmParams[0] = mode === "absolute" ? 1 : 0;
  for (let ri = 0; ri < SELECTIVE_RANGE_NAMES.length; ri += 1) {
    const vals = ranges.get(SELECTIVE_RANGE_NAMES[ri]!);
    if (!vals) continue;
    const base = 1 + ri * 4;
    wasmParams[base] = clamp(vals[0] ?? 0, -100, 100);
    wasmParams[base + 1] = clamp(vals[1] ?? 0, -100, 100);
    wasmParams[base + 2] = clamp(vals[2] ?? 0, -100, 100);
    wasmParams[base + 3] = clamp(vals[3] ?? 0, -100, 100);
  }
  const pixelCount = data.length >>> 2;
  if (
    pixelCount > 0 &&
    pixelCount * 4 === data.length &&
    tryWasmRasterAdjustmentInPlace(data, pixelCount, 1, "selective-color", wasmParams)
  ) {
    return;
  }

  const delta = (channel: number, adjust: number): number =>
    mode === "absolute" ? (adjust / 100) * 255 : (adjust / 100) * channel;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const adjust = ranges.get(selectiveCategory(r, g, b));
    if (!adjust) continue;
    const [ac, am, ay, ak] = [
      clamp(adjust[0] ?? 0, -100, 100), clamp(adjust[1] ?? 0, -100, 100),
      clamp(adjust[2] ?? 0, -100, 100), clamp(adjust[3] ?? 0, -100, 100),
    ];
    if (ac === 0 && am === 0 && ay === 0 && ak === 0) continue;
    let c = 255 - r;
    let m = 255 - g;
    let y = 255 - b;
    c += delta(c, ac);
    m += delta(m, am);
    y += delta(y, ay);
    const kBase = 255 - Math.max(255 - c, 255 - m, 255 - y);
    const kShift = delta(Math.max(0, kBase), ak);
    data[i] = 255 - c - kShift;
    data[i + 1] = 255 - m - kShift;
    data[i + 2] = 255 - y - kShift;
  }
}

// ---------------------------------------------------------------------------
// color-lookup — 내장 .cube 3D LUT (LUT_3D_SIZE + RGB 트리플, R 최속 순서)
// ---------------------------------------------------------------------------

export interface StudioCubeLut {
  readonly size: number;
  /** size^3 × 3, 0..1 float — 인덱스 ((b*size + g)*size + r)*3 (.cube 규약) */
  readonly table: readonly number[];
}

export function parseCubeLut(text: string): StudioCubeLut | undefined {
  let size: number | undefined;
  const values: number[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("LUT_3D_SIZE")) {
      const n = Number(line.split(/\s+/)[1]);
      if (Number.isInteger(n) && n >= 2 && n <= 64) size = n;
      continue;
    }
    if (/^(TITLE|DOMAIN_MIN|DOMAIN_MAX|LUT_1D_SIZE|LUT_1D_INPUT_RANGE|LUT_3D_INPUT_RANGE)\b/.test(line)) continue;
    const parts = line.split(/\s+/).map(Number);
    if (parts.length === 3 && parts.every((v) => Number.isFinite(v))) values.push(...parts);
  }
  if (size === undefined || values.length < size * size * size * 3) return undefined;
  return { size, table: values.slice(0, size * size * size * 3) };
}

function decodeBytesText(bytes: readonly number[]): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    out += String.fromCharCode(...bytes.slice(i, i + 8192).map((v) => v & 0xff));
  }
  return out;
}

export function applyColorLookupAdjustment(
  img: StudioImageDataLike,
  parameters: StudioAdjustmentParameters,
): boolean {
  const bytes = parameters.lutBytes;
  if (!Array.isArray(bytes) || bytes.length === 0) return false;
  const lut = parseCubeLut(decodeBytesText(bytes));
  if (!lut) return false;
  const { size, table } = lut;
  const bgr = parameters.dataOrder === "bgr" || parameters.tableOrder === "bgr";
  const data = img.data;
  const pixelCount = data.length >>> 2;
  if (
    pixelCount > 0 &&
    pixelCount * 4 === data.length &&
    tryWasmCubeLut3dInPlace(data, pixelCount, 1, table, {
      lutSize: size,
      bgrOrder: bgr,
    })
  ) {
    return true;
  }

  const at = (ri: number, gi: number, bi: number, ch: number): number =>
    table[(((bi * size + gi) * size + ri) * 3) + ch]!;
  for (let i = 0; i < data.length; i += 4) {
    let rn = data[i]! / 255;
    const gn = data[i + 1]! / 255;
    let bn = data[i + 2]! / 255;
    if (bgr) [rn, bn] = [bn, rn];
    const rp = rn * (size - 1);
    const gp = gn * (size - 1);
    const bp = bn * (size - 1);
    const r0 = Math.floor(rp);
    const g0 = Math.floor(gp);
    const b0 = Math.floor(bp);
    const r1 = Math.min(size - 1, r0 + 1);
    const g1 = Math.min(size - 1, g0 + 1);
    const b1 = Math.min(size - 1, b0 + 1);
    const fr = rp - r0;
    const fg = gp - g0;
    const fb = bp - b0;
    for (let ch = 0; ch < 3; ch += 1) {
      const c000 = at(r0, g0, b0, ch);
      const c100 = at(r1, g0, b0, ch);
      const c010 = at(r0, g1, b0, ch);
      const c110 = at(r1, g1, b0, ch);
      const c001 = at(r0, g0, b1, ch);
      const c101 = at(r1, g0, b1, ch);
      const c011 = at(r0, g1, b1, ch);
      const c111 = at(r1, g1, b1, ch);
      const x00 = c000 + (c100 - c000) * fr;
      const x10 = c010 + (c110 - c010) * fr;
      const x01 = c001 + (c101 - c001) * fr;
      const x11 = c011 + (c111 - c011) * fr;
      const y0 = x00 + (x10 - x00) * fg;
      const y1 = x01 + (x11 - x01) * fg;
      data[i + ch] = (y0 + (y1 - y0) * fb) * 255;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// 디스패치
// ---------------------------------------------------------------------------

export function applyStudioAdjustmentPixels(
  img: StudioImageDataLike,
  kind: StudioAdjustmentKind,
  parameters: StudioAdjustmentParameters,
): boolean {
  switch (kind) {
    case "brightness-contrast":
      applyBrightnessContrast(img, parameters);
      return true;
    case "exposure":
      applyExposureAdjustment(img, parameters);
      return true;
    case "vibrance":
      applyVibranceAdjustment(img, parameters);
      return true;
    case "invert":
      applyInvertAdjustment(img);
      return true;
    case "posterize":
      applyPosterizeAdjustment(img, parameters);
      return true;
    case "threshold":
      applyThresholdAdjustment(img, parameters);
      return true;
    case "black-white":
      applyBlackWhiteAdjustment(img, parameters);
      return true;
    case "photo-filter":
      applyPhotoFilterAdjustment(img, parameters);
      return true;
    case "selective-color":
      applySelectiveColorAdjustment(img, parameters);
      return true;
    case "color-lookup":
      return applyColorLookupAdjustment(img, parameters);
    default:
      return false;
  }
}
