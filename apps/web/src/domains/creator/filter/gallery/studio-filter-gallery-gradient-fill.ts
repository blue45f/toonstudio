/**
 * 필터 갤러리 · 그라데이션 칠하기(`render.gradient`) — 시작점에서 끝점까지 마디 색을 이어 칠해 합성한다.
 *
 * CSP 사용 설명서와 ibisPaint 새 기능 안내의 공개 설명만 보고 새로 구현했다(다른 프로그램의 코드·상수·프리셋은 쓰지 않았다).
 *   - [Gradient tool](https://help.clip-studio.com/en-us/manual_en/420_fill/Gradient_Tool.htm)·[Sub tool G](https://help.clip-studio.com/en-us/manual_en/810_subtools/G.htm):
 *     캔버스에서 끈 자리·길이·각도대로 그라데이션을 만든다. 모양은 Line(끈 선을 따라)·Circle(끈 만큼의 원, 원은 시작점이 중심)
 *     등이고, 바깥 처리(Edge process)는 끈 범위 밖을 Do not repeat·Repeat·Reverse·Do not draw 로 정한다. 색 막대의 마디마다
 *     색과 불투명도를 정한다.
 *   - [ibisPaint 새 기능 안내](https://ibispaint.com/newFeature.jsp)의 Gradation Pen: 레이어에 이미 그린 그림 위에 그라데이션을
 *     더하는 Add Mode 와, 그림을 지우고 그라데이션만 남기는 Overwrite Mode 를 고른다.
 * 갤러리는 캔버스 끌기 대신 시작점·끝점을 그림 크기의 % 슬라이더(핀 1·2)로 받고, 미리보기 위에서 가장 가까운 점을 끌어 옮길 수
 * 있다(studio-filter-gallery-center-pick). 마디는 시작·끝 두 개에 중간 마디를 셋까지 따로 켜 다섯 개까지 둔다(설명서의 색 막대는
 * 마디를 여럿 둔다. 여섯 개 이상은 아직이다). "그리지 않음"의 동작은 설명서에 없어 끈 범위 밖을 칠하지 않는 것으로 정했다.
 * 타원(Ellipse)은 끈 방향을 긴 축, 타원 비율을 짧은 축/긴 축으로 둔다(설명서는 끌어 만든 타원이라고만 해서 비율 슬라이더는 여기서
 * 정했다).
 *
 * - 위치 t: 직선은 (p − 시작)·(끝 − 시작) / |끝 − 시작|², 원은 |p − 시작| / |끝 − 시작| 이다(p 는 픽셀 가운데). 타원은 끈 방향
 *   성분 u 를 |끝 − 시작| 으로, 수직 성분 v 를 |끝 − 시작| × 비율로 나눈 √(u² + v²) 다. 시작과 끝이 거의 같으면 어디나 t = 1 이다.
 * - 마디: 켠 중간 마디를 위치 순서로 세우고(위치가 같으면 번호 순서: 중간 마디, 2, 3) 이웃한 두 마디 [p_i, p_(i+1)] 사이를
 *   (t − p_i) / (p_(i+1) − p_i) 로 선형으로 잇는다. 같은 위치에 놓인 두 마디 사이(길이 0)는 건너뛰어 그 자리에서 색이 계단처럼
 *   바뀐다. 마디가 둘이나 셋일 때의 값은 중간 마디가 하나뿐이던 때의 식(t / 중간, (t − 중간) / (1 − 중간))과 비트까지 같다.
 * - 바깥 처리: 반복 안 함은 [0, 1]로 자르고, 반복은 t − ⌊t⌋, 반전은 0→1→0 으로 오가는 삼각파, 그리지 않음은 범위 밖 픽셀을 그대로 둔다.
 * - 색·불투명도는 sRGB 값에서 선형으로 섞는다. "물감처럼 섞기"를 켜면 색만 저장소의 7밴드 Kubelka–Munk 혼색
 *   (studio-webgpu-km7-spectral-core)으로 섞는다. 이웃한 마디 쌍마다 256칸 색 표를 apply 한 번에 한 번 만들고(칸 i 는 i/255 만큼
 *   섞은 색이고, 양 끝 칸은 마디 색 그대로 두어 이웃 구간과 이음매 없이 만난다) 픽셀마다 이웃한 두 칸을 선형 보간해 읽는다.
 *   불투명도는 그대로 선형이다. 혼색기는 반사율에 바닥을 두어 검정을 약 7/255 밝기로 다루므로, 검정에 가까운 마디에서는 첫 칸
 *   (구간 길이의 1/255) 안에서 그만큼 가파르게 밝아진다. 두 마디 색이 같으면 표를 그 색으로만 채운다.
 * - 칠 범위(공개 설명이 밝히지 않은 세부는 여기서 정했다):
 *   - 그림 있는 곳만: 렌더 계열의 합성 방식(바꾸기·곱하기·스크린·오버레이·소프트 라이트)으로 원본 RGB 위에 만들고, 그 결과를
 *     불투명도만큼 원본과 섞는다. 알파는 그대로라 그림이 있는 곳(알파 > 0)에만 보인다. 2026-12-10 전에는 이 동작뿐이었다.
 *   - 투명한 곳까지(Add Mode 대응): 그라데이션을 한 겹의 레이어처럼 그림 위에 얹는다. 픽셀 알파 A·색 C, 그라데이션 색 G·불투명도
 *     w, 합성 방식으로 C 위에 G 를 섞은 색 B 일 때 알파는 w + A(1 − w), 색은 (w((1 − A)G + A·B) + (1 − w)A·C) / 알파다. 합성
 *     방식이 투명한 픽셀에서 어떻게 되는지는 공개 설명에 없어, 그림이 있는 만큼(A)만 걸리는 레이어 합성식(W3C Compositing Level 1)
 *     으로 정했다. 그래서 투명한 곳(A = 0)은 그라데이션 색·불투명도 그대로고, 불투명한 픽셀(A = 1)은 "그림 있는 곳만"과 같은
 *     계산을 탄다.
 *   - 그라데이션만 남기기(Overwrite Mode 대응): 그림을 지우고 RGB = 그라데이션 색, 알파 = 불투명도로 바꾼다. 밑에 아무것도 없으니
 *     합성 방식은 쓰지 않는다(컨트롤도 숨긴다). 끈 범위 밖을 어떻게 할지는 공개 설명에 없어, 그라데이션을 그리지 않는 곳(바깥 처리
 *     "그리지 않음"의 범위 밖과 불투명도 0 이하)도 그림을 지워 완전히 투명(0, 0, 0, 0)하게 두기로 정했다.
 * - 조건부 표시: 타원 비율은 모양이 타원일 때, 중간 마디의 위치·색·불투명도는 그 마디를 켰을 때, 합성 방식은 칠 범위가
 *   "그라데이션만 남기기"가 아닐 때만 보인다. 숨은 값은 그대로 저장되고 apply 는 표시 여부를 보지 않는다.
 * cost 0.8 은 2026-12-03 실측이다(문서 3절 방법). 2026-12-10 에 같은 방법으로 다시 잰 기본값은 × 1.15 로 0.80~0.98(여섯 번,
 * 중앙값 0.91)이었지만, 고치기 전 코드도 같은 실행에서 번갈아 재면 같은 시간이라(새/옛 중앙값 비 0.97~1.00) 기본 경로가 무거워진
 * 것이 아니다. cost 를 올리면 옛 매개변수만 쓰는 저장된 스택의 작업량이 모두 그만큼 커져 작업량 한도 가까이에서 적용되던 스택이
 * 멈추므로 cost 는 그대로 두고, 새 매개변수의 몫은 실측 표(studio-filter-gallery-measured-cost)의 배율에만 넣었다(옛 매개변수만
 * 쓰는 조합의 costFor 는 전과 같다). 합성 방식·원·타원·반전·중간 마디·불투명도·칠 범위·물감처럼 섞기 배율을 그 표가 맡는다.
 * 12-10 측정의 기본값 대비 배율은 투명한 곳까지 1.18, 그라데이션만 남기기 0.60, 물감처럼 섞기 1.05, 중간 마디 하나 1.08~1.10·
 * 셋 1.10 이다. 가장 무거운 조합(타원·소프트 라이트·반전·마디 다섯·불투명도 0·50%·투명한 곳까지·물감처럼 섞기)은 2.14 단위
 * (costFor 3.97)고, 모두 반투명한 그림에서는 2.72 단위다. 투명한 칸이 없는 그림은 건너뛸 픽셀이 없어 기본값도 약 1.2 단위다
 * (12-03 부터 있던 빈틈, 문서 5절). 물감 색 표를 만드는 시간은 표 하나에 약 0.06ms(넷이면 0.24ms)로 그림 크기와 상관없는 고정
 * 시간이라 cost 에 넣지 않았다.
 */
import { mixKm7SpectralSrgb8Into } from "../../render/studio-webgpu-km7-spectral-core";

import {
  paramChoices,
  paramColor,
  paramSelect,
  paramSlider,
  paramToggle,
  paramVisibleWhen,
  readColor,
  readSelect,
  readSlider,
  readToggle,
} from "./studio-filter-gallery-param-specs";
import { BLEND, blendPixel } from "./studio-filter-gallery-render";

import type { ColorSpec, Rgb, SliderSpec, ToggleSpec } from "./studio-filter-gallery-param-specs";
import type { StudioFilterGalleryEffectDef, StudioFilterGalleryParams } from "./studio-filter-gallery-types";

type GradientShape = "line" | "circle" | "ellipse";
type GradientEdge = "none" | "repeat" | "reverse" | "skip";
type GradientCoverage = "opaque" | "over" | "replace";

const GF_SHAPE = paramSelect<GradientShape>(
  "shape",
  "모양",
  paramChoices(["line", "직선"], ["circle", "원"], ["ellipse", "타원"]),
  "line",
);
const GF_ASPECT = paramVisibleWhen(paramSlider("aspect", "타원 비율", 10, 100, 50, "%"), "shape", "ellipse");
const GF_START_X = paramSlider("pin1X", "시작점 X", 0, 100, 20, "%");
const GF_START_Y = paramSlider("pin1Y", "시작점 Y", 0, 100, 50, "%");
const GF_END_X = paramSlider("pin2X", "끝점 X", 0, 100, 80, "%");
const GF_END_Y = paramSlider("pin2Y", "끝점 Y", 0, 100, 50, "%");
const GF_COLOR1 = paramColor("color1", "시작 색", "#000000");
const GF_COLOR2 = paramColor("color2", "끝 색", "#ffffff");
const GF_OPACITY1 = paramSlider("opacity1", "시작 불투명도", 0, 100, 100, "%");
const GF_OPACITY2 = paramSlider("opacity2", "끝 불투명도", 0, 100, 100, "%");

/** 중간 마디 하나의 컨트롤 넷: 켜는 토글과, 켰을 때만 보이는 위치·색·불투명도. */
interface MiddleStopSpecs {
  readonly toggle: ToggleSpec;
  readonly position: SliderSpec;
  readonly color: ColorSpec;
  readonly opacity: SliderSpec;
}

function middleStop(
  keys: readonly [toggle: string, position: string, color: string, opacity: string],
  suffix: string,
  position: number,
  color: string,
): MiddleStopSpecs {
  const [toggleKey, positionKey, colorKey, opacityKey] = keys;
  return {
    toggle: paramToggle(toggleKey, `중간 마디${suffix}`, false),
    position: paramVisibleWhen(paramSlider(positionKey, `중간 위치${suffix}`, 1, 99, position, "%"), toggleKey, true),
    color: paramVisibleWhen(paramColor(colorKey, `중간 색${suffix}`, color), toggleKey, true),
    opacity: paramVisibleWhen(paramSlider(opacityKey, `중간 불투명도${suffix}`, 0, 100, 100, "%"), toggleKey, true),
  };
}

/**
 * 중간 마디 셋. 저마다 따로 켜고, 이 순서가 위치가 같을 때의 순서다. 첫째는 전부터 있던 키라 이름에 번호가 없다. 기본 위치·색은
 * 기본 그라데이션(검정→흰색) 위의 값이라 켜기만 해서는 그림이 거의 달라지지 않는다.
 */
const GF_MIDDLES: readonly MiddleStopSpecs[] = [
  middleStop(["middle", "middlePosition", "color3", "opacity3"], "", 50, "#808080"),
  middleStop(["middle2", "middle2Position", "color4", "opacity4"], " 2", 25, "#404040"),
  middleStop(["middle3", "middle3Position", "color5", "opacity5"], " 3", 75, "#c0c0c0"),
];

const GF_PIGMENT = paramToggle("pigment", "물감처럼 섞기", false);
const GF_EDGE = paramSelect<GradientEdge>(
  "edge",
  "바깥 처리",
  paramChoices(["none", "반복 안 함"], ["repeat", "반복"], ["reverse", "반전"], ["skip", "그리지 않음"]),
  "none",
);
const GF_COVERAGE = paramSelect<GradientCoverage>(
  "coverage",
  "칠 범위",
  paramChoices(["opaque", "그림 있는 곳만"], ["over", "투명한 곳까지"], ["replace", "그라데이션만 남기기"]),
  "opaque",
);
/** 합성 방식은 그림 위에 얹을 때만 쓰인다("그라데이션만 남기기"에서는 숨긴다). */
const GF_BLEND = paramVisibleWhen(BLEND.spec, "coverage", "opaque", "over");

const mix = (from: number, to: number, t: number): number => from + (to - from) * t;

/** 바깥 처리를 적용한 위치(0~1). 그리지 않음에서 범위 밖이면 null 이다. */
export function studioGradientFillEdgePosition(t: number, edge: GradientEdge): number | null {
  if (edge === "repeat") return t - Math.floor(t);
  if (edge === "reverse") {
    const cycle = t - 2 * Math.floor(t / 2);
    return cycle <= 1 ? cycle : 2 - cycle;
  }
  if (edge === "skip") return t < 0 || t > 1 ? null : t;
  return Math.min(1, Math.max(0, t));
}

/** 마디 하나: 위치(0~1)·색(0~255)·불투명도(0~1). */
interface GradientStop {
  readonly at: number;
  readonly rgb: Rgb;
  readonly opacity: number;
}

/** 마디 목록: 시작(0), 켠 중간 마디(위치 오름차순, 위치가 같으면 번호 순서), 끝(1). */
function gradientStops(params: StudioFilterGalleryParams): GradientStop[] {
  const middles: GradientStop[] = [];
  for (const stop of GF_MIDDLES) {
    if (!readToggle(params, stop.toggle)) continue;
    middles.push({
      at: readSlider(params, stop.position) / 100,
      rgb: readColor(params, stop.color),
      opacity: readSlider(params, stop.opacity) / 100,
    });
  }
  // Array.prototype.sort 는 안정 정렬이라 위치가 같은 마디는 번호 순서를 지킨다.
  middles.sort((left, right) => left.at - right.at);
  return [
    { at: 0, rgb: readColor(params, GF_COLOR1), opacity: readSlider(params, GF_OPACITY1) / 100 },
    ...middles,
    { at: 1, rgb: readColor(params, GF_COLOR2), opacity: readSlider(params, GF_OPACITY2) / 100 },
  ];
}

/** 물감 색 표의 칸 수. 칸 i 는 두 마디 색을 i / (칸 수 − 1) 만큼 섞은 색이다. */
const PIGMENT_RAMP_SIZE = 256;

/**
 * 이웃한 두 마디 색을 7밴드 KM 혼색으로 섞은 RGB 표(칸마다 r, g, b). 양 끝 칸은 마디 색 그대로 두어 이웃 구간의 표와 같은 색에서
 * 만난다. 두 색이 같으면 섞을 것이 없으므로 그 색으로만 채운다(혼색기는 검정을 반사율 바닥만큼 밝게 돌려준다).
 */
function pigmentRamp(from: Rgb, to: Rgb): Float64Array {
  const ramp = new Float64Array(PIGMENT_RAMP_SIZE * 3);
  const same = from[0] === to[0] && from[1] === to[1] && from[2] === to[2];
  const mixed = new Float64Array(3);
  for (let index = 0; index < PIGMENT_RAMP_SIZE; index += 1) {
    if (same || index === 0) {
      ramp.set(from, index * 3);
    } else if (index === PIGMENT_RAMP_SIZE - 1) {
      ramp.set(to, index * 3);
    } else {
      mixKm7SpectralSrgb8Into(from[0], from[1], from[2], to[0], to[1], to[2], index / (PIGMENT_RAMP_SIZE - 1), mixed);
      ramp.set(mixed, index * 3);
    }
  }
  return ramp;
}

const gradientFill: StudioFilterGalleryEffectDef = {
  id: "render.gradient",
  category: "render",
  label: "그라데이션 칠하기",
  description:
    "시작점에서 끝점까지 색을 직선·원·타원 모양으로 이어 칠하고, 미리보기를 끌어 두 점을 옮기고, 바깥을 반복·반전할 수 있어요. 중간 마디를 셋까지 켜 다섯 색을 잇고, 투명한 곳까지 칠하거나 그라데이션만 남기고, 색을 물감처럼 섞을 수도 있어요.",
  references: [
    "CLIP STUDIO PAINT · 그라데이션 도구(Gradient: 모양·바깥 처리)",
    "ibisPaint · 그라데이션 펜(Gradation Pen: Add Mode·Overwrite Mode)",
    "https://ibispaint.com/newFeature.jsp",
  ],
  params: [
    GF_SHAPE, GF_ASPECT, GF_START_X, GF_START_Y, GF_END_X, GF_END_Y, GF_COLOR1, GF_COLOR2, GF_OPACITY1, GF_OPACITY2,
    ...GF_MIDDLES.flatMap((stop) => [stop.toggle, stop.position, stop.color, stop.opacity]),
    GF_PIGMENT, GF_EDGE, GF_COVERAGE, GF_BLEND,
  ],
  cost: 0.8,
  apply(image, params) {
    const { width, height, data } = image;
    const shape = readSelect(params, GF_SHAPE);
    const edge = readSelect(params, GF_EDGE);
    const coverage = readSelect(params, GF_COVERAGE);
    const opaqueOnly = coverage === "opaque", replace = coverage === "replace";
    const startX = (readSlider(params, GF_START_X) / 100) * width, startY = (readSlider(params, GF_START_Y) / 100) * height;
    const deltaX = (readSlider(params, GF_END_X) / 100) * width - startX;
    const deltaY = (readSlider(params, GF_END_Y) / 100) * height - startY;
    const lengthSquared = deltaX * deltaX + deltaY * deltaY;
    const length = Math.sqrt(lengthSquared);
    const degenerate = length < 1e-6;
    const stops = gradientStops(params);
    const lastSegment = stops.length - 2;
    const positions = Float64Array.from(stops, (stop) => stop.at);
    const reds = Float64Array.from(stops, (stop) => stop.rgb[0]);
    const greens = Float64Array.from(stops, (stop) => stop.rgb[1]);
    const blues = Float64Array.from(stops, (stop) => stop.rgb[2]);
    const opacities = Float64Array.from(stops, (stop) => stop.opacity);
    // 물감처럼 섞기: 구간(이웃한 마디 쌍)마다 색 표 하나.
    const ramps = readToggle(params, GF_PIGMENT)
      ? stops.slice(0, -1).map((stop, index) => pigmentRamp(stop.rgb, stops[index + 1]!.rgb))
      : null;
    // 타원: 끈 방향 단위 벡터와 짧은 축 길이. 비율 100% 는 원과 같다.
    const unitX = degenerate ? 1 : deltaX / length, unitY = degenerate ? 0 : deltaY / length;
    const minor = length * (readSlider(params, GF_ASPECT) / 100);
    const mode = BLEND.read(params);
    for (let y = 0, offset = 0; y < height; y += 1) {
      const dy = y + 0.5 - startY;
      for (let x = 0; x < width; x += 1, offset += 4) {
        const alpha = data[offset + 3]!;
        if (alpha === 0 && opaqueOnly) continue;
        const dx = x + 0.5 - startX;
        let raw: number;
        if (degenerate) {
          raw = 1;
        } else if (shape === "circle") {
          raw = Math.sqrt(dx * dx + dy * dy) / length;
        } else if (shape === "ellipse") {
          const along = (dx * unitX + dy * unitY) / length, across = (dy * unitX - dx * unitY) / minor;
          raw = Math.sqrt(along * along + across * across);
        } else {
          raw = (dx * deltaX + dy * deltaY) / lengthSquared;
        }
        const t = studioGradientFillEdgePosition(raw, edge);
        if (t === null) {
          if (replace) data.fill(0, offset, offset + 4);
          continue;
        }
        // t 가 놓인 구간 [p_i, p_(i+1)]. 다음 마디에 닿으면 다음 구간으로 넘어가므로 길이 0 인 구간은 고르지 않는다. 중간 마디가
        // 없으면 구간이 [0, 1] 하나라 구간 안 위치가 t 그대로다((t − 0) / (1 − 0) 과 비트까지 같아 나눗셈을 건너뛴다).
        let segment = 0, local = t;
        if (lastSegment > 0) {
          while (segment < lastSegment && t >= positions[segment + 1]!) segment += 1;
          const from = positions[segment]!;
          local = (t - from) / (positions[segment + 1]! - from);
        }
        const next = segment + 1;
        const weight = mix(opacities[segment]!, opacities[next]!, local);
        if (weight <= 0) {
          if (replace) data.fill(0, offset, offset + 4);
          continue;
        }
        let red: number, green: number, blue: number;
        if (ramps) {
          const ramp = ramps[segment]!;
          const cell = local * (PIGMENT_RAMP_SIZE - 1), index = Math.min(PIGMENT_RAMP_SIZE - 2, Math.floor(cell));
          const part = cell - index, at = index * 3;
          red = mix(ramp[at]!, ramp[at + 3]!, part); green = mix(ramp[at + 1]!, ramp[at + 4]!, part); blue = mix(ramp[at + 2]!, ramp[at + 5]!, part);
        } else {
          red = mix(reds[segment]!, reds[next]!, local); green = mix(greens[segment]!, greens[next]!, local); blue = mix(blues[segment]!, blues[next]!, local);
        }
        if (replace || alpha === 0) {
          // 그라데이션만 남기기, 그리고 투명한 곳(A = 0)에 얹기: 그라데이션 색·불투명도 그대로다.
          data[offset] = red; data[offset + 1] = green; data[offset + 2] = blue;
          data[offset + 3] = weight * 255;
          continue;
        }
        const baseR = data[offset]!, baseG = data[offset + 1]!, baseB = data[offset + 2]!;
        blendPixel(data, offset, mode, red, green, blue);
        if (opaqueOnly || alpha === 255) {
          if (weight < 1) {
            data[offset] = mix(baseR, data[offset]!, weight);
            data[offset + 1] = mix(baseG, data[offset + 1]!, weight);
            data[offset + 2] = mix(baseB, data[offset + 2]!, weight);
          }
          continue;
        }
        // 투명한 곳까지 · 반투명 픽셀: 그라데이션 레이어를 위에 얹는다(합성 방식은 그림이 있는 만큼만 걸린다).
        const cover = alpha / 255, outAlpha = weight + cover * (1 - weight), kept = (1 - weight) * cover;
        data[offset] = (weight * ((1 - cover) * red + cover * data[offset]!) + kept * baseR) / outAlpha;
        data[offset + 1] = (weight * ((1 - cover) * green + cover * data[offset + 1]!) + kept * baseG) / outAlpha;
        data[offset + 2] = (weight * ((1 - cover) * blue + cover * data[offset + 2]!) + kept * baseB) / outAlpha;
        data[offset + 3] = outAlpha * 255;
      }
    }
  },
};

/** 그라데이션 칠하기 효과(분류 render). 등록부가 QR 코드 뒤·파형 그라데이션 앞에 둔다. */
export const STUDIO_FILTER_GALLERY_GRADIENT_FILL_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [gradientFill];
