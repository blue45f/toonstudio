/** 그라데이션 맵을 화소에 거는 필터. 설정과 견본은 `gradient-map.ts`에 있다. */

import { tryWasmRgbLut256InPlace } from "../wasm64/runtime-bridge/studio-wasm64-production-drawing-bridge";
import type { StudioImageDataLike } from "../filter/filters";
import { defaultMapCopy, type GradientMap, type GradientStop, MAX_GRADIENT_STOPS, normalizeColor, normalizeGradientMap } from "./gradient-map";

/** 0..255 정수로 반올림·클램프 후 2자리 소문자 헥스. */
function channelHex(v: number): string {
  const n = Math.min(255, Math.max(0, Math.round(v)));
  return n.toString(16).padStart(2, "0");
}

/** {r,g,b}(0..255) → "#rrggbb" 소문자. */
function rgbToHex(r: number, g: number, b: number): string {
  return `#${channelHex(r)}${channelHex(g)}${channelHex(b)}`;
}

/** "#rrggbb"(정규화된 값) → {r,g,b} 0..255. 실패 시 검정 폴백. */
function hexChannels(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeColor(hex);
  if (!norm) return { r: 0, g: 0, b: 0 };
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
}

/** 흑→백 2-스톱(=흑백 변환)과 동일한지 — DEFAULT_GRADIENT_MAP과 같은 매핑인지. */
export function isDefaultGradientMap(g: GradientMap): boolean {
  if (!g || !Array.isArray(g.stops) || g.stops.length !== 2) return false;
  const [a, b] = g.stops;
  return (
    a!.pos === 0 &&
    normalizeColor(a!.color) === "#000000" &&
    b!.pos === 1 &&
    normalizeColor(b!.color) === "#ffffff"
  );
}

// ---------------------------------------------------------------------------
// LUT 빌드·적용
// ---------------------------------------------------------------------------

/**
 * 256칸 색 LUT(RGB) — 휘도 i(0..255)를 t=i/255로 보고, 그 t를 둘러싼 두 스톱 사이를
 * 선형보간한 색을 LUT[i*3..i*3+2]에 채운다. g는 정규화된 맵을 가정한다(양끝 0/1).
 *   LUT[0] = 첫 스톱 색, LUT[255] = 마지막 스톱 색.
 * Uint8ClampedArray가 반올림·0..255 클램프를 함께 처리한다.
 */
export function buildGradientLut(g: GradientMap): Uint8ClampedArray {
  const map = normalizeGradientMap(g);
  const stops = map.stops;
  const n = stops.length;
  // 각 스톱 색을 채널로 미리 풀어둔다.
  const cols = stops.map((s) => hexChannels(s.color));

  const lut = new Uint8ClampedArray(256 * 3);
  let seg = 0; // 현재 구간 시작 스톱 인덱스(휘도가 단조 증가하므로 앞으로만 전진).
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    // t를 포함하는 구간 [seg, seg+1] 찾기(stops[seg+1].pos >= t).
    while (seg < n - 2 && t > stops[seg + 1]!.pos) seg++;
    const p0 = stops[seg]!.pos;
    const p1 = stops[seg + 1]!.pos;
    const c0 = cols[seg]!;
    const c1 = cols[seg + 1]!;
    const span = p1 - p0;
    // 구간 내 보간 비율(폭 0인 중복 스톱은 뒤 색 채택).
    let f = span > 0 ? (t - p0) / span : 1;
    if (f < 0) f = 0;
    else if (f > 1) f = 1;
    const o = i * 3;
    lut[o] = c0.r + (c1.r - c0.r) * f;
    lut[o + 1] = c0.g + (c1.g - c0.g) * f;
    lut[o + 2] = c0.b + (c1.b - c0.b) * f;
  }
  return lut;
}

/**
 * 그라디언트 맵 제자리 적용 — 각 픽셀 휘도 t=(0.299r+0.587g+0.114b)/255를
 * 0..255 인덱스로 바꿔 LUT에서 색을 조회, r/g/b를 대체한다. 알파(+3)는 보존.
 * 항등(흑→백)이어도 흑백화이므로 항상 적용한다(no-op 분기 없음).
 */
export function applyGradientMap(img: StudioImageDataLike, g: GradientMap): void {
  const lut = buildGradientLut(g);
  if (tryWasmRgbLut256InPlace(img.data, new Uint8Array(lut.buffer, lut.byteOffset, lut.byteLength), true)) return;
  const data = img.data;
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!;
    // 휘도는 0..255 — 반올림해 LUT 인덱스로.
    let idx = Math.round(lum);
    if (idx < 0) idx = 0;
    else if (idx > 255) idx = 255;
    const o = idx * 3;
    data[i] = lut[o]!;
    data[i + 1] = lut[o + 1]!;
    data[i + 2] = lut[o + 2]!;
  }
}

// ---------------------------------------------------------------------------
// flat 배열 변환 — 저장/Konva attrs용 평탄 number[].
// [pos0, r0,g0,b0,  pos1, r1,g1,b1, ...] — 스톱당 4개, 가변 길이(4의 배수).
// ---------------------------------------------------------------------------

/** 그라디언트 맵 → [pos, r, g, b, ...] 평탄 배열(스톱당 4개, 색은 0..255). */
export function gradientMapToFlat(g: GradientMap): number[] {
  const map = normalizeGradientMap(g);
  const flat: number[] = [];
  for (const s of map.stops) {
    const c = hexChannels(s.color);
    flat.push(s.pos, c.r, c.g, c.b);
  }
  return flat;
}

/** [pos, r, g, b, ...] 평탄 배열 → 그라디언트 맵(4개씩 묶어 normalize). 4의 배수 꼬리 밖은 버린다. */
export function flatToGradientMap(flat: number[]): GradientMap {
  if (!Array.isArray(flat)) return defaultMapCopy();
  const stops: GradientStop[] = [];
  const limit = Math.min(flat.length, MAX_GRADIENT_STOPS * 4);
  for (let i = 0; i + 3 < limit; i += 4) {
    const pos = flat[i]!;
    const r = flat[i + 1]!;
    const g = flat[i + 2]!;
    const b = flat[i + 3]!;
    // 숫자가 아니면 normalizeGradientMap이 걸러내도록 둔다(color는 항상 유효 헥스로 직렬화).
    if (
      typeof r !== "number" ||
      typeof g !== "number" ||
      typeof b !== "number" ||
      !Number.isFinite(r) ||
      !Number.isFinite(g) ||
      !Number.isFinite(b)
    ) {
      continue;
    }
    stops.push({ pos, color: rgbToHex(r, g, b) });
  }
  return normalizeGradientMap({ stops });
}

// ---------------------------------------------------------------------------
// Konva 등록용 — StudioPage가 node.attrs.gradientMap(flat number[])로 부착.
// attrs는 외부 입력이므로 flatToGradientMap으로 안전 변환, 누락/무효(2 스톱 미만)면 no-op.
// ---------------------------------------------------------------------------

/**
 * Konva 필터 함수 — node(`this`).attrs.gradientMap(평탄 number[])를
 * flatToGradientMap → applyGradientMap. attrs 누락·gradientMap 무효·유효 스톱 2개 미만이면 no-op.
 */
export function gradientMapKonvaFilter(
  this: { attrs?: Record<string, unknown> },
  imageData: StudioImageDataLike
): void {
  const attrs = this.attrs;
  if (!attrs) return;
  const flat = attrs.gradientMap;
  if (!Array.isArray(flat)) return;
  // 스톱(4칸) 경계를 보존하며 유효 튜플만 채택한다. 무효 원소만 빼서 배열을
  // 당기면 뒤 스톱의 pos/r/g/b 의미가 바뀌어 엉뚱한 색이 적용될 수 있다.
  const numeric: number[] = [];
  const limit = Math.min(flat.length, MAX_GRADIENT_STOPS * 4);
  for (let i = 0; i + 3 < limit; i += 4) {
    const tuple = flat.slice(i, i + 4);
    if (tuple.every((v) => typeof v === "number" && Number.isFinite(v))) {
      numeric.push(...(tuple as number[]));
    }
  }
  // 스톱 하나당 4개 — 2 스톱 미만(8개 미만)이면 적용하지 않는다.
  if (numeric.length < 8) return;
  applyGradientMap(imageData, flatToGradientMap(numeric));
}
