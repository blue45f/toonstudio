/**
 * 필터 갤러리 · 그라데이션 칠하기(`render.gradient`) — 시작점에서 끝점까지 두 색 사이를 이어 칠해 합성한다.
 *
 * CSP 사용 설명서의 공개 설명만 보고 새로 구현했다(다른 프로그램의 코드·상수·프리셋은 쓰지 않았다).
 *   - [Gradient tool](https://help.clip-studio.com/en-us/manual_en/420_fill/Gradient_Tool.htm)·[Sub tool G](https://help.clip-studio.com/en-us/manual_en/810_subtools/G.htm):
 *     캔버스에서 끈 자리·길이·각도대로 그라데이션을 만든다. 모양은 Line(끈 선을 따라)·Circle(끈 만큼의 원, 원은 시작점이 중심)
 *     등이고, 바깥 처리(Edge process)는 끈 범위 밖을 Do not repeat·Repeat·Reverse·Do not draw 로 정한다. 색 막대의 마디마다
 *     색과 불투명도를 정한다.
 * 갤러리는 캔버스 끌기 대신 시작점·끝점을 그림 크기의 % 슬라이더(핀 1·2)로 받고, 미리보기 위에서 가장 가까운 점을 끌어 옮길 수
 * 있다(studio-filter-gallery-center-pick). 마디는 시작·끝 두 개에 중간 마디 하나를 더 켤 수 있다(설명서의 색 막대는 마디를 여럿
 * 둔다). "그리지 않음"의 동작은 설명서에 없어 끈 범위 밖을 칠하지 않는 것으로 정했다. 타원(Ellipse)은 끈 방향을 긴 축, 타원 비율을
 * 짧은 축/긴 축으로 둔다(설명서는 끌어 만든 타원이라고만 해서 비율 슬라이더는 여기서 정했다). 네 개 이상의 마디는 아직이다.
 *
 * - 위치 t: 직선은 (p − 시작)·(끝 − 시작) / |끝 − 시작|², 원은 |p − 시작| / |끝 − 시작| 이다(p 는 픽셀 가운데). 타원은 끈 방향
 *   성분 u 를 |끝 − 시작| 으로, 수직 성분 v 를 |끝 − 시작| × 비율로 나눈 √(u² + v²) 다. 시작과 끝이 거의 같으면 어디나 t = 1 이다.
 * - 중간 마디를 켜면 t 가 0~중간 위치는 시작→중간, 중간 위치~1 은 중간→끝 마디 사이를 선형으로 잇는다.
 * - 바깥 처리: 반복 안 함은 [0, 1]로 자르고, 반복은 t − ⌊t⌋, 반전은 0→1→0 으로 오가는 삼각파, 그리지 않음은 범위 밖 픽셀을 그대로 둔다.
 * cost 는 2026-12-03 실측이다(문서 3절 방법, 512² 사진형 그림 기본값 × 1.15 를 세 번 잰 값 0.68~0.85, 중간 마디 분기를 더한 뒤
 * 0.85 → 0.8). 합성 방식·원·타원·반전·중간 마디·불투명도 배율은 실측 표(studio-filter-gallery-measured-cost)가 맡는다.
 * - 색·불투명도는 sRGB 값에서 선형으로 섞는다. 합성은 렌더 계열의 합성 방식(바꾸기·곱하기·스크린·오버레이·소프트 라이트)으로
 *   원본 RGB 위에 만들고, 그 결과를 불투명도만큼 원본과 섞는다. 알파는 그대로라 그림이 있는 곳(알파 > 0)에만 보인다.
 */
import {
  paramChoices,
  paramColor,
  paramSelect,
  paramSlider,
  paramToggle,
  readColor,
  readSelect,
  readSlider,
  readToggle,
} from "./studio-filter-gallery-param-specs";
import { BLEND, blendPixel } from "./studio-filter-gallery-render";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

type GradientShape = "line" | "circle" | "ellipse";
type GradientEdge = "none" | "repeat" | "reverse" | "skip";

const GF_SHAPE = paramSelect<GradientShape>(
  "shape",
  "모양",
  paramChoices(["line", "직선"], ["circle", "원"], ["ellipse", "타원"]),
  "line",
);
const GF_ASPECT = paramSlider("aspect", "타원 비율", 10, 100, 50, "%");
const GF_START_X = paramSlider("pin1X", "시작점 X", 0, 100, 20, "%");
const GF_START_Y = paramSlider("pin1Y", "시작점 Y", 0, 100, 50, "%");
const GF_END_X = paramSlider("pin2X", "끝점 X", 0, 100, 80, "%");
const GF_END_Y = paramSlider("pin2Y", "끝점 Y", 0, 100, 50, "%");
const GF_COLOR1 = paramColor("color1", "시작 색", "#000000");
const GF_COLOR2 = paramColor("color2", "끝 색", "#ffffff");
const GF_OPACITY1 = paramSlider("opacity1", "시작 불투명도", 0, 100, 100, "%");
const GF_OPACITY2 = paramSlider("opacity2", "끝 불투명도", 0, 100, 100, "%");
const GF_MIDDLE = paramToggle("middle", "중간 마디", false);
const GF_MIDDLE_POSITION = paramSlider("middlePosition", "중간 위치", 1, 99, 50, "%");
const GF_COLOR3 = paramColor("color3", "중간 색", "#808080");
const GF_OPACITY3 = paramSlider("opacity3", "중간 불투명도", 0, 100, 100, "%");
const GF_EDGE = paramSelect<GradientEdge>(
  "edge",
  "바깥 처리",
  paramChoices(["none", "반복 안 함"], ["repeat", "반복"], ["reverse", "반전"], ["skip", "그리지 않음"]),
  "none",
);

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

const gradientFill: StudioFilterGalleryEffectDef = {
  id: "render.gradient",
  category: "render",
  label: "그라데이션 칠하기",
  description:
    "시작점에서 끝점까지 두 색을 직선·원·타원 모양으로 이어 칠해 합성해요. 중간 마디를 켜면 세 색을 잇고, 미리보기를 끌어 두 점을 옮기고, 바깥을 반복·반전할 수 있어요.",
  references: ["CLIP STUDIO PAINT · 그라데이션 도구(Gradient: 모양·바깥 처리)"],
  params: [
    GF_SHAPE, GF_ASPECT, GF_START_X, GF_START_Y, GF_END_X, GF_END_Y, GF_COLOR1, GF_COLOR2, GF_OPACITY1, GF_OPACITY2,
    GF_MIDDLE, GF_MIDDLE_POSITION, GF_COLOR3, GF_OPACITY3, GF_EDGE, BLEND.spec,
  ],
  cost: 0.8,
  apply(image, params) {
    const { width, height, data } = image;
    const shape = readSelect(params, GF_SHAPE);
    const edge = readSelect(params, GF_EDGE);
    const startX = (readSlider(params, GF_START_X) / 100) * width, startY = (readSlider(params, GF_START_Y) / 100) * height;
    const deltaX = (readSlider(params, GF_END_X) / 100) * width - startX;
    const deltaY = (readSlider(params, GF_END_Y) / 100) * height - startY;
    const lengthSquared = deltaX * deltaX + deltaY * deltaY;
    const length = Math.sqrt(lengthSquared);
    const degenerate = length < 1e-6;
    const [r1, g1, b1] = readColor(params, GF_COLOR1), [r2, g2, b2] = readColor(params, GF_COLOR2);
    const opacity1 = readSlider(params, GF_OPACITY1) / 100, opacity2 = readSlider(params, GF_OPACITY2) / 100;
    const middle = readToggle(params, GF_MIDDLE);
    const middleAt = readSlider(params, GF_MIDDLE_POSITION) / 100;
    const [r3, g3, b3] = readColor(params, GF_COLOR3);
    const opacity3 = readSlider(params, GF_OPACITY3) / 100;
    // 타원: 끈 방향 단위 벡터와 짧은 축 길이. 비율 100% 는 원과 같다.
    const unitX = degenerate ? 1 : deltaX / length, unitY = degenerate ? 0 : deltaY / length;
    const minor = length * (readSlider(params, GF_ASPECT) / 100);
    const mode = BLEND.read(params);
    for (let y = 0, offset = 0; y < height; y += 1) {
      const dy = y + 0.5 - startY;
      for (let x = 0; x < width; x += 1, offset += 4) {
        if (data[offset + 3] === 0) continue;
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
        if (t === null) continue;
        // 중간 마디가 있으면 [0, 중간] 은 시작→중간, [중간, 1] 은 중간→끝 마디를 잇는다.
        let red: number, green: number, blue: number, weight: number;
        if (middle && t < middleAt) {
          const local = t / middleAt;
          red = mix(r1, r3, local); green = mix(g1, g3, local); blue = mix(b1, b3, local);
          weight = mix(opacity1, opacity3, local);
        } else if (middle) {
          const local = (t - middleAt) / (1 - middleAt);
          red = mix(r3, r2, local); green = mix(g3, g2, local); blue = mix(b3, b2, local);
          weight = mix(opacity3, opacity2, local);
        } else {
          red = mix(r1, r2, t); green = mix(g1, g2, t); blue = mix(b1, b2, t);
          weight = mix(opacity1, opacity2, t);
        }
        if (weight <= 0) continue;
        const baseR = data[offset]!, baseG = data[offset + 1]!, baseB = data[offset + 2]!;
        blendPixel(data, offset, mode, red, green, blue);
        if (weight < 1) {
          data[offset] = mix(baseR, data[offset]!, weight);
          data[offset + 1] = mix(baseG, data[offset + 1]!, weight);
          data[offset + 2] = mix(baseB, data[offset + 2]!, weight);
        }
      }
    }
  },
};

/** 그라데이션 칠하기 효과(분류 render). 등록부가 QR 코드 뒤·파형 그라데이션 앞에 둔다. */
export const STUDIO_FILTER_GALLERY_GRADIENT_FILL_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [gradientFill];
