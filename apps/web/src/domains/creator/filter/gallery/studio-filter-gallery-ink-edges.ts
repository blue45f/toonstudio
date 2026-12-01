/**
 * 필터 갤러리 · 젖은 가장자리(`artistic.wet-edge`)와 선화 추출(레벨)(`sketch.line-levels`).
 *
 * 공개 설명만 보고 새로 구현했다(범위·기본값·식은 여기서 정했다).
 *   - 젖은 가장자리: ibisPaint X 강좌 [Filter (Style): Wet Edge](https://ibispaint.com/lecture/index.jsp?no=68) — 칠한 면의 테두리를
 *     수채 물감이 고인 듯 짙게 하고 폭·세기를 슬라이더로 정한다. 알파 50% 이상을 칠한 면으로 보고 면 밖(알파 50% 미만)까지의 정확한
 *     유클리드 거리 d(px)를 잰다. 폭 w 안에서 k = 세기 × (1 − d/w)² 만큼 색을 자기 곱(c²/255 — 같은 물감을 한 번 더 겹친 듯 짙고 채도가
 *     높다)으로 섞는다. 반투명 가장자리 픽셀은 d = 0 처럼 가장 짙고, 알파는 그대로다. 면 안쪽의 색 경계와 그림 테두리는 가장자리로 보지
 *     않는다.
 *   - 선화 추출(레벨): MediBang Paint 사용 설명서 [Line Extraction](https://medibangpaint.com/en/medibang-pro/manual/effects/line_extraction/)
 *     — 스캔·사진한 손그림에서 선만 뽑아 아래 레이어에 칠할 수 있게 하고 어두운 점·중간 점·밝은 점을 조절한다. 휘도 L(0~255)을
 *     t = clamp((L − 어두운 점)/(밝은 점 − 어두운 점))^(1/감마)(중간 점 = 감마)로 펴고 알파 = 원래 알파 × (1 − t)(어두운 선은 불투명,
 *     밝은 종이는 투명)로 둔다. 색은 원래 색을 지키거나 잉크 색 하나로 칠한다(색 방식). 밝은 점이 어두운 점 이하면 어두운 점 + 1 로 본다.
 * 알파가 0 인 픽셀은 건드리지 않는다.
 */
import { euclideanDistance } from "./studio-filter-gallery-map-edge";
import { paramChoices, paramColor, paramSelect, paramSlider, readColor, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef, StudioFilterGalleryImage, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

// ── 젖은 가장자리 ───────────────────────────────────────────────

const EDGE_WIDTH = paramSlider("width", "폭", 1, 100, 12, "px");
const EDGE_STRENGTH = paramSlider("strength", "세기", 0, 100, 60, "%");

function applyWetEdge(
  image: StudioFilterGalleryImage, params: StudioFilterGalleryParams, context: { readonly seed: number; readonly scale: number },
): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  const strength = readSlider(params, EDGE_STRENGTH) / 100;
  if (strength <= 0) return;
  const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
  const reach = readSlider(params, EDGE_WIDTH) * scale, count = width * height;
  const inside = new Uint8Array(count);
  for (let index = 0; index < count; index += 1) inside[index] = data[index * 4 + 3]! >= 128 ? 1 : 0;
  const distance = euclideanDistance(inside, width, height);
  for (let index = 0, offset = 0; index < count; index += 1, offset += 4) {
    if (data[offset + 3] === 0) continue;
    const d = inside[index] === 1 ? distance[index]! : 0;
    if (d >= reach) continue;
    const falloff = 1 - d / reach, k = strength * falloff * falloff;
    for (let channel = 0; channel < 3; channel += 1) {
      const value = data[offset + channel]!;
      data[offset + channel] = value + ((value * value) / 255 - value) * k;
    }
  }
}

const wetEdge: StudioFilterGalleryEffectDef = {
  id: "artistic.wet-edge",
  category: "artistic",
  label: "젖은 가장자리",
  description: "칠한 면의 테두리 안쪽을 폭만큼 짙게 해 수채 물감이 마르며 가장자리에 고인 듯한 진한 테두리를 만듭니다.",
  references: [
    "ibisPaint X · 젖은 가장자리(Filter (Style): Wet Edge: 폭·세기)",
    "https://ibispaint.com/lecture/index.jsp?no=68",
  ],
  params: [EDGE_WIDTH, EDGE_STRENGTH],
  // 2026-11-30 실측(512² 사진형 그림): 폭과 상관없이 약 0.8~0.95 단위(거리 변환이 픽셀 수에 비례) × 1.15.
  cost: 1.1,
  apply: applyWetEdge,
};

// ── 선화 추출(레벨) ─────────────────────────────────────────────

const SHADOW = paramSlider("shadow", "어두운 점", 0, 254, 50);
const MIDTONE = paramSlider("midtone", "중간 점(감마)", 10, 400, 100, "%");
const HIGHLIGHT = paramSlider("highlight", "밝은 점", 1, 255, 220);
const COLOR_MODE = paramSelect("color", "색", paramChoices(["original", "원래 색"], ["ink", "잉크 색"]), "original");
const INK = paramColor("ink", "잉크 색", "#1a1a1a");

function applyLineLevels(image: StudioFilterGalleryImage, params: StudioFilterGalleryParams): void {
  const { width, height, data } = image;
  if (width <= 0 || height <= 0) return;
  const shadow = readSlider(params, SHADOW), highlight = Math.max(shadow + 1, readSlider(params, HIGHLIGHT));
  const exponent = 100 / readSlider(params, MIDTONE), useInk = readSelect(params, COLOR_MODE) === "ink", ink = readColor(params, INK);
  // 휘도 0~255 정수마다 남길 알파 비율(1 − t)을 미리 구하고 그 사이는 선형 보간한다(거듭제곱을 픽셀마다 하지 않는다).
  const keep = new Float64Array(257);
  for (let level = 0; level <= 256; level += 1) {
    keep[level] = 1 - Math.min(1, Math.max(0, (Math.min(level, 255) - shadow) / (highlight - shadow))) ** exponent;
  }
  for (let offset = 0; offset < data.length; offset += 4) {
    if (data[offset + 3] === 0) continue;
    const luma = 0.2126 * data[offset]! + 0.7152 * data[offset + 1]! + 0.0722 * data[offset + 2]!;
    const level = Math.min(255, Math.floor(luma)), frac = luma - level;
    data[offset + 3] = data[offset + 3]! * (keep[level]! + (keep[level + 1]! - keep[level]!) * frac);
    if (useInk) {
      data[offset] = ink[0]; data[offset + 1] = ink[1]; data[offset + 2] = ink[2];
    }
  }
}

const lineLevels: StudioFilterGalleryEffectDef = {
  id: "sketch.line-levels",
  category: "sketch",
  label: "선화 추출(레벨)",
  description: "스캔하거나 찍은 손그림의 밝은 종이를 투명하게 지우고 어두운 선만 남깁니다. 어두운 점·중간 점·밝은 점으로 어디까지를 선으로 볼지 정하고, 선 색은 원래 색이나 잉크 색으로 고릅니다.",
  references: [
    "MediBang Paint · 선화 추출(Line Extraction: 어두운 점·중간 점·밝은 점)",
    "https://medibangpaint.com/en/medibang-pro/manual/effects/line_extraction/",
  ],
  params: [SHADOW, MIDTONE, HIGHLIGHT, COLOR_MODE, INK],
  // 2026-11-30 실측: 약 0.17 단위(휘도 표 보간) × 1.15 를 0.1 단위로 올림.
  cost: 0.2,
  apply: applyLineLevels,
};

/** 젖은 가장자리(분류 artistic, 예술 효과 끝)와 선화 추출(레벨)(분류 sketch, 스케치 끝). */
export const STUDIO_FILTER_GALLERY_INK_EDGE_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [wetEdge, lineLevels];
