/**
 * 필터 갤러리 · 색 바꾸기(`color.replace-color`).
 *
 * 공개 기능 설명만 보고 새로 구현했다(다른 프로그램의 코드·상수·프리셋은 쓰지 않았다).
 *   - ibisPaint X 강좌 "Filter (Adjust Color): Replace Color"(https://ibispaint.com/lecture/index.jsp?no=160): 기준점 안의 색을
 *     색상·채도·명도로 고른 색으로 바꾸고, 기준점은 다섯 개까지 둘 수 있으며(많을수록 바뀐 색이 자연스러운 계조를 이룬다), 허용 범위
 *     (fuzziness)와 범위를 정한다.
 *   - Photopea 설명서: 색상 범위 선택은 고른 색과 비슷한 색을 허용 범위(Fuzziness)만큼 함께 고르고 픽셀마다 선택 정도가 다르다
 *     (https://www.photopea.com/learn/advanced-selecting). 조정은 색만 바꾼다(https://www.photopea.com/learn/adjustments-filters).
 * 갤러리에는 캔버스 위 기준점이 없으므로 기준 색을 색 매개변수 다섯 개로 받고, 기준 색 수 슬라이더가 앞에서부터 몇 개를 쓸지 정한다.
 *
 * 1. 선택 가중치: 픽셀 색과 가장 가까운 기준 색까지의 redmean 가중 RGB 거리(T. Riemersma, "Colour metric", CompuPhase. 저장소의
 *    색상 범위 선택 `studio-color-range.ts` 와 같은 식이고, 3 으로 나눠 흑↔백이 약 255 다). 거리가 허용 범위(1% = 2.55) 안이면 1,
 *    그 밖에서는 경계 부드러움(1% = 2.55) 폭 동안 smoothstep 으로 0 까지 줄어든다. 기준 색이 여럿이면 합집합(가장 큰 가중치)이다.
 * 2. 바꾼 색: HSL 에서 색을 옮긴 뒤 원본과 가중치만큼 섞는다.
 *    - 색상·채도·명도 이동: 색상을 돌리고, 채도는 ×(1 + 채도/100)(무채색은 무채색으로 남는다), 명도는 k = 명도/100 이 양수면
 *      흰색 쪽으로 l + (1 − l)k, 음수면 검정 쪽으로 l(1 + k) 옮긴다.
 *    - 대상 색으로: 기준 색 1 이 정확히 대상 색이 되는 이동(색상 차, 채도·명도는 위와 같은 꼴의 비례 이동)을 구해 선택된 모든 색에
 *      똑같이 적용한다. 그래서 그림자·밝은 곳의 상대 명암과 색상 차가 남는다. 대상 색이 기준 색 1 보다 진하면 채도가 0.2 아래인
 *      픽셀(색상이 거의 의미 없는 회색)의 색상을 대상 색상 쪽으로 모아, 회색이 제각각의 색상으로 물들지 않게 한다.
 * 알파와 투명 픽셀(알파 0)의 숨은 RGB 는 그대로 둔다. 반투명 가장자리는 직선 알파라 RGB 가 곧 보이는 색이므로 같은 색이면 같이 바뀐다.
 * 무작위성이 없어 결과는 시드와 무관하고, 크기 매개변수가 없어 context.scale 을 쓰지 않는다.
 *
 * cost 는 2026-11-29 실측이다(문서 3절 방법): 512² 사진형 그림(불투명·투명 섞임) 기본값 시간에, 같은 실행에서 번갈아 잰 실측 보정
 * 효과 15종(cost = 실측 × 1.15)의 cost/시간 중앙값을 곱해 같은 기준으로 맞췄다(15회 중앙값을 세 번 잰 중앙값 약 0.72 → 0.75).
 * 기준 색 수·허용 범위·경계 부드러움을 키우면 거리 계산과 고르는 픽셀이 늘어 무거워지므로(기준 색 5개 약 1.9배) 매개변수별 배율은
 * 실측 표(studio-filter-gallery-measured-cost)가 맡는다.
 */
import { clamp01, rgbToHsl } from "./studio-filter-gallery-kernel-utils";
import {
  paramChoices,
  paramColor,
  paramSelect,
  paramSlider,
  readColor,
  readSelect,
  readSlider,
} from "./studio-filter-gallery-param-specs";

import type { Rgb } from "./studio-filter-gallery-param-specs";
import type { StudioFilterGalleryEffectDef, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

const RC_COUNT = paramSlider("count", "기준 색 수", 1, 5, 1);
// 기본 기준 색(빨강·노랑·초록·파랑·검정에 가까운 회색)은 서로 redmean 거리 약 93 이상 떨어져, 기본 허용 범위·경계(합 약 36)로는
// 다른 기본 기준 색을 고르지 않는다.
const RC_COLORS = [
  paramColor("color1", "기준 색 1", "#d8453b"),
  paramColor("color2", "기준 색 2", "#f0d232"),
  paramColor("color3", "기준 색 3", "#4caf50"),
  paramColor("color4", "기준 색 4", "#2f5fe0"),
  paramColor("color5", "기준 색 5", "#202020"),
] as const;
// 기본값(허용 8% = 20.4·경계 6% = 15.3 단위, 합 약 36)은 저장소 색상 범위 선택의 기본(거리 20 까지 완전 선택, 40 에서 0)과 맞춘
// 좁은 범위다. 살색을 고를 때 하늘(거리 약 70)처럼 다른 색까지 반쯤 물들지 않게 하고, 짙은 그림자(빨강 기준 색에서 거리 약 60)는
// 허용 범위를 올리거나 기준 색을 더해 고른다.
const RC_FUZZINESS = paramSlider("fuzziness", "허용 범위", 0, 100, 8, "%");
const RC_FALLOFF = paramSlider("falloff", "경계 부드러움", 0, 100, 6, "%");
const RC_MODE = paramSelect(
  "mode",
  "바꾸는 방식",
  paramChoices(["shift", "색상·채도·명도 이동"], ["replace", "대상 색으로"]),
  "shift",
);
const RC_HUE = paramSlider("hue", "색상", -180, 180, 120, "°");
const RC_SATURATION = paramSlider("saturation", "채도", -100, 100, 0, "%");
const RC_LIGHTNESS = paramSlider("lightness", "명도", -100, 100, 0, "%");
const RC_TARGET = paramColor("target", "대상 색", "#2f6fd0");

/** 허용 범위·경계 부드러움 1% 가 redmean 거리 몇 단위인지(100% = 흑↔백 255). */
const DISTANCE_PER_PERCENT = 2.55;
/** 대상 색이 더 진할 때 이 채도보다 옅은 픽셀의 색상을 대상 색상 쪽으로 모은다(완전한 회색은 대상 색상 그대로). */
const HUE_KEEP_SATURATION = 0.2;

/** redmean 가중 RGB 거리의 제곱에 9 를 곱한 값(제곱근·나누기 전). 0 = 같은 색, 흑↔백은 약 9 × 255². */
function redmeanSquared9(red: number, green: number, blue: number, refs: Float64Array, at: number): number {
  const refRed = refs[at]!, mean = (red + refRed) / 2;
  const dr = red - refRed, dg = green - refs[at + 1]!, db = blue - refs[at + 2]!;
  return (2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db;
}

/** 0~1 의 smoothstep(3t² − 2t³). */
const smooth01 = (t: number): number => t * t * (3 - 2 * t);

/** 거리 → 선택 가중치. 허용 범위 안은 1, 경계 부드러움 폭 동안 smoothstep 으로 0 까지. */
function selectionWeight(distance: number, full: number, band: number): number {
  if (distance <= full) return 1;
  if (band <= 0) return 0;
  const t = (distance - full) / band;
  return t >= 1 ? 0 : 1 - smooth01(t);
}

/** v(0~1) 를 k(−1~1) 만큼 옮긴다: 양수면 1 쪽으로 v + (1 − v)k, 음수면 0 쪽으로 v(1 + k). */
const proportionalShift = (value: number, amount: number): number =>
  amount >= 0 ? value + (1 - value) * amount : value * (1 + amount);

/** from 이 정확히 to 가 되는 proportionalShift 의 k. */
function proportionalAmount(from: number, to: number): number {
  if (to >= from) return from >= 1 ? 0 : (to - from) / (1 - from);
  return from <= 0 ? 0 : (to - from) / from;
}

/** 선택된 색에 똑같이 적용하는 HSL 이동. 색상 단위는 한 바퀴 = 1 이다. */
interface ColorMove {
  readonly replace: boolean;
  /** 색상·채도·명도 이동: 더할 색상과 채도 배율. */
  readonly hueTurn: number;
  readonly saturationScale: number;
  /** 대상 색으로: 기준 색 1·대상 색의 색상, 채도 비례 이동 k, 옅은 픽셀 색상 모으기 여부. */
  readonly referenceHue: number;
  readonly targetHue: number;
  readonly saturationAmount: number;
  readonly gatherGrayHue: boolean;
  /** 두 방식 공통: 명도 비례 이동 k. */
  readonly lightnessAmount: number;
}

function colorMove(params: StudioFilterGalleryParams, reference: Rgb): ColorMove {
  if (readSelect(params, RC_MODE) === "shift") {
    return {
      replace: false,
      hueTurn: readSlider(params, RC_HUE) / 360,
      saturationScale: 1 + readSlider(params, RC_SATURATION) / 100,
      referenceHue: 0, targetHue: 0, saturationAmount: 0, gatherGrayHue: false,
      lightnessAmount: readSlider(params, RC_LIGHTNESS) / 100,
    };
  }
  const hsl = new Float32Array(3);
  rgbToHsl(reference[0], reference[1], reference[2], hsl);
  const referenceHue = hsl[0]!, referenceSaturation = hsl[1]!, referenceLightness = hsl[2]!;
  const target = readColor(params, RC_TARGET);
  rgbToHsl(target[0], target[1], target[2], hsl);
  const saturationAmount = proportionalAmount(referenceSaturation, hsl[1]!);
  return {
    replace: true, hueTurn: 0, saturationScale: 1,
    referenceHue, targetHue: hsl[0]!, saturationAmount, gatherGrayHue: saturationAmount > 0,
    lightnessAmount: proportionalAmount(referenceLightness, hsl[2]!),
  };
}

const hueChannel = (p: number, q: number, hue: number): number => {
  const t = hue - Math.floor(hue);
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 0.5) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
};

/** HSL(색상 한 바퀴 = 1, 채도·명도 0~1) → RGB(0~255). 픽셀 루프에서 부르므로 함수를 새로 만들지 않는다. */
function hslToRgbInto(hue: number, saturation: number, lightness: number, out: Float32Array): void {
  if (saturation <= 1e-9) {
    out[0] = lightness * 255; out[1] = lightness * 255; out[2] = lightness * 255;
    return;
  }
  const q = lightness < 0.5 ? lightness * (1 + saturation) : lightness + saturation - lightness * saturation, p = 2 * lightness - q;
  out[0] = hueChannel(p, q, hue + 1 / 3) * 255;
  out[1] = hueChannel(p, q, hue) * 255;
  out[2] = hueChannel(p, q, hue - 1 / 3) * 255;
}

/** 픽셀의 HSL(hsl)을 move 만큼 옮긴 색을 out 에 RGB(0~255)로 쓴다. */
function moveColor(move: ColorMove, hsl: Float32Array, out: Float32Array): void {
  const hue = hsl[0]!, saturation = hsl[1]!;
  let nextHue: number, nextSaturation: number;
  if (move.replace) {
    // 기준 색 1 과의 색상 차를 그대로 대상 색상 둘레에 옮긴다(−½~½ 바퀴로 감는다).
    const offset = hue - move.referenceHue - Math.round(hue - move.referenceHue);
    const keep = move.gatherGrayHue && saturation < HUE_KEEP_SATURATION ? smooth01(saturation / HUE_KEEP_SATURATION) : 1;
    nextHue = move.targetHue + offset * keep;
    nextSaturation = proportionalShift(saturation, move.saturationAmount);
  } else {
    nextHue = hue + move.hueTurn;
    nextSaturation = clamp01(saturation * move.saturationScale);
  }
  hslToRgbInto(nextHue, nextSaturation, proportionalShift(hsl[2]!, move.lightnessAmount), out);
}

const replaceColor: StudioFilterGalleryEffectDef = {
  id: "color.replace-color",
  category: "color",
  label: "색 바꾸기",
  description:
    "기준 색(최대 5개)과 비슷한 색을 허용 범위와 경계 부드러움만큼 골라 색상·채도·명도를 옮기거나, 기준 색 1 이 대상 색이 되도록 명암을 살려 바꿉니다(알파 유지).",
  references: ["ibisPaint X · 색 바꾸기(Replace Color)", "Photopea · 색상 대체(Replace Color)"],
  params: [
    RC_COUNT, ...RC_COLORS, RC_FUZZINESS, RC_FALLOFF, RC_MODE, RC_HUE, RC_SATURATION, RC_LIGHTNESS, RC_TARGET,
  ],
  cost: 0.75,
  apply(image, params) {
    const count = Math.round(readSlider(params, RC_COUNT));
    const refs = new Float64Array(count * 3);
    for (let index = 0; index < count; index += 1) refs.set(readColor(params, RC_COLORS[index]!), index * 3);
    const full = readSlider(params, RC_FUZZINESS) * DISTANCE_PER_PERCENT;
    const band = readSlider(params, RC_FALLOFF) * DISTANCE_PER_PERCENT;
    // 9·거리² 로 비교해 고르지 않을 픽셀은 제곱근 없이 건너뛴다.
    const reach = full + band, reachSquared9 = 9 * reach * reach;
    const move = colorMove(params, readColor(params, RC_COLORS[0]));
    const hsl = new Float32Array(3), moved = new Float32Array(3);
    const { data } = image;
    for (let offset = 0; offset < data.length; offset += 4) {
      if (data[offset + 3] === 0) continue;
      const red = data[offset]!, green = data[offset + 1]!, blue = data[offset + 2]!;
      let nearest = redmeanSquared9(red, green, blue, refs, 0);
      for (let at = 3; at < refs.length; at += 3) nearest = Math.min(nearest, redmeanSquared9(red, green, blue, refs, at));
      if (nearest > reachSquared9) continue;
      const weight = selectionWeight(Math.sqrt(nearest) / 3, full, band);
      if (weight <= 0) continue;
      rgbToHsl(red, green, blue, hsl);
      moveColor(move, hsl, moved);
      data[offset] = red + (moved[0]! - red) * weight;
      data[offset + 1] = green + (moved[1]! - green) * weight;
      data[offset + 2] = blue + (moved[2]! - blue) * weight;
    }
  },
};

/** 색 바꾸기 효과(분류 color). 등록부가 색 분류 맨 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_REPLACE_COLOR_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [replaceColor];
