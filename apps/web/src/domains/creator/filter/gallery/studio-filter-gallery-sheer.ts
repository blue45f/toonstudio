/**
 * 필터 갤러리 · 비침 무늬(`texture.sheer`) — 규칙적인 무늬를 알파에 뚫어 얇은 천처럼 아래가 비쳐 보이게 한다.
 *
 * ibisPaint X 공개 강좌 "Filter (Artistic): Sheer"(https://ibispaint.com/lecture/index.jsp?no=116)의 기능 설명(십자·선 무늬를
 * 그림에 입혀 거친 분위기를 내고, 종류는 십자·선·원·사각형·육각형 다섯 가지이며 크기·방향·양을 정한다)만 보고 새로 구현했다.
 * 강좌는 무늬의 식·범위·기본값을 밝히지 않아 아래 정의와 범위는 여기서 정했다(크기 → 간격, 방향 → 각도, 양 → 비침 정도에
 * 굵기를 더했다).
 *
 * - 무늬는 그림 중심을 원점으로 각도만큼 돌린 좌표의 규칙 격자다. 간격(px)은 격자 주기, 굵기(간격의 %)는 무늬 하나의 폭이다.
 *   - 선: 각도 방향으로 뻗은 폭 w 의 띠가 간격마다 놓인다. 십자: 서로 수직인 두 띠 묶음의 합집합(격자선).
 *   - 사각형: 두 띠 묶음의 교집합, 곧 한 변 w 의 정사각형 구멍. 원: 지름 w 의 둥근 구멍(정사각 격자).
 *   - 육각형: 이웃 거리가 간격인 삼각 격자 위의, 마주 보는 변 사이가 w 인 육각형 구멍(굵기 100% 면 빈틈없이 덮인다).
 * - 계단 방지: 띠는 1px 픽셀 상자와 띠가 겹치는 길이(1차원 상자 필터)로 덮인 몫을 구하고, 십자·사각형은 두 방향 몫을 합집합
 *   (a + b − ab)·교집합(ab)으로 잇는다(축에 나란하면 정확하다). 원·육각형은 가까운 격자점 넷의 부호 거리로 경계 1px 을 선형으로
 *   감쇠해 더한다(이웃 구멍이 맞닿는 곳에 틈이 생기지 않게). 1px 보다 작은 구멍은 넓이 쪽으로 줄인다.
 * - 알파만 고친다: a' = a × (1 − 비침 정도 × 덮인 몫). RGB 와 완전 투명 픽셀은 그대로 둔다.
 * 간격은 문서 px 이라 context.scale 을 곱해 이미지 px 로 쓴다(엔진은 지금 1 을 넘기고, 명세 최솟값 아래로는 줄이지 않는다). 무작위성이
 * 없어 결과는 시드와 무관하다.
 *
 * cost 는 2026-11-29 실측이다(문서 3절 방법): 512² 사진형 그림(불투명·투명 섞임) 기본값 시간에, 같은 실행에서 번갈아 잰 실측 보정
 * 효과 15종(cost = 실측 × 1.15)의 cost/시간 중앙값을 곱해 같은 기준으로 맞췄다(15회 중앙값을 세 번 잰 중앙값 약 0.92 → 0.95).
 * 원(약 1.4배)·육각형(약 1.7배) 무늬와 아주 좁은 간격의 배율은 실측 표(studio-filter-gallery-measured-cost)가 맡는다.
 */
import { clamp01 } from "./studio-filter-gallery-kernel-utils";
import { paramChoices, paramSelect, paramSlider, readSelect, readSlider } from "./studio-filter-gallery-param-specs";

import type { StudioFilterGalleryEffectDef } from "./studio-filter-gallery-types";

// 선택지를 as const 로 두어 무늬 값이 문자열 리터럴 합집합이 되게 한다(patternCoverage 의 switch 가 빠짐없이 검사된다).
const SHEER_PATTERNS = [["cross", "십자"], ["line", "선"], ["circle", "원"], ["square", "사각형"], ["hex", "육각형"]] as const;
type SheerPattern = (typeof SHEER_PATTERNS)[number][0];

const SH_PATTERN = paramSelect<SheerPattern>("pattern", "무늬", paramChoices(...SHEER_PATTERNS), "cross");
const SH_SPACING = paramSlider("spacing", "간격", 2, 200, 12, "px");
const SH_THICKNESS = paramSlider("thickness", "굵기", 1, 100, 25, "%");
const SH_ANGLE = paramSlider("angle", "각도", 0, 180, 45, "°");
const SH_AMOUNT = paramSlider("amount", "비침 정도", 0, 100, 70, "%");

const SQRT3_HALF = Math.sqrt(3) / 2;

/** 1px 픽셀 상자 [p − ½, p + ½] 가 띠 [center − half, center + half] 와 겹치는 길이. */
const overlap = (position: number, center: number, half: number): number =>
  Math.max(0, Math.min(position + 0.5, center + half) - Math.max(position - 0.5, center - half));

/**
 * 간격 spacing 마다 놓인 폭 width 띠들이 픽셀 상자(좌표 position)를 덮는 몫. 간격이 2px 이상이라 가장 가까운 두 띠만 닿을 수 있고,
 * 띠가 간격만큼 넓으면 빈틈이 없다.
 */
function stripeCoverage(position: number, spacing: number, width: number): number {
  if (width >= spacing) return 1;
  const nearest = spacing * Math.round(position / spacing);
  const next = position >= nearest ? nearest + spacing : nearest - spacing, half = width / 2;
  return Math.min(1, overlap(position, nearest, half) + overlap(position, next, half));
}

/** 부호 거리(px, 안쪽이 음수)로 구한 구멍 하나의 덮인 몫. 경계 1px 을 선형으로 감쇠하고, 1px 보다 작은 구멍은 넓이 쪽으로 줄인다. */
const holeCoverage = (signedDistance: number, size: number): number =>
  clamp01(Math.min(0.5 - signedDistance, size)) * Math.min(1, size);

/** 정사각 격자(간격 spacing)의 둥근 구멍(지름 size). 둘러싼 격자점 넷의 몫을 더한다. */
function circleCoverage(u: number, v: number, spacing: number, size: number): number {
  const column = Math.floor(u / spacing), row = Math.floor(v / spacing), radius = size / 2;
  let sum = 0;
  for (let j = row; j <= row + 1; j += 1) {
    const dv = v - j * spacing;
    for (let i = column; i <= column + 1; i += 1) {
      // Math.hypot 은 넘침을 막느라 느려(픽셀당 몇 배) 거리가 작은 여기서는 제곱근을 직접 쓴다.
      const du = u - i * spacing;
      sum += holeCoverage(Math.sqrt(du * du + dv * dv) - radius, size);
    }
  }
  return Math.min(1, sum);
}

/**
 * 삼각 격자(기저 (D, 0)·(D/2, D√3/2), 이웃 거리 D)의 육각형 구멍. 구멍의 변은 이웃 방향(0°·60°·120°)을 보고 마주 보는 변
 * 사이가 size 다(size = D 면 격자의 보로노이 칸과 같아 빈틈이 없다). 점을 품은 평행사변형의 꼭짓점 넷의 몫을 더한다.
 */
function hexCoverage(u: number, v: number, spacing: number, size: number): number {
  const fractionalRow = v / (spacing * SQRT3_HALF), fractionalColumn = u / spacing - fractionalRow / 2;
  const column = Math.floor(fractionalColumn), row = Math.floor(fractionalRow), apothem = size / 2;
  let sum = 0;
  for (let j = row; j <= row + 1; j += 1) {
    for (let i = column; i <= column + 1; i += 1) {
      const du = u - spacing * (i + j / 2), dv = v - spacing * SQRT3_HALF * j;
      const across = Math.max(Math.abs(du), Math.abs(du / 2 + dv * SQRT3_HALF), Math.abs(du / 2 - dv * SQRT3_HALF));
      sum += holeCoverage(across - apothem, size);
    }
  }
  return Math.min(1, sum);
}

/** 돌린 좌표 (u = 각도 방향, v = 그 수직 방향)에서 무늬가 픽셀을 덮는 몫(0~1). */
function patternCoverage(pattern: SheerPattern, u: number, v: number, spacing: number, size: number): number {
  switch (pattern) {
    case "line":
      return stripeCoverage(v, spacing, size);
    case "cross": {
      const across = stripeCoverage(v, spacing, size), along = stripeCoverage(u, spacing, size);
      return across + along - across * along;
    }
    case "square":
      return stripeCoverage(v, spacing, size) * stripeCoverage(u, spacing, size);
    case "circle":
      return circleCoverage(u, v, spacing, size);
    case "hex":
      return hexCoverage(u, v, spacing, size);
  }
}

const sheer: StudioFilterGalleryEffectDef = {
  id: "texture.sheer",
  category: "texture",
  label: "비침 무늬",
  description:
    "십자·선·원·사각형·육각형 무늬를 일정한 간격과 각도로 알파에 뚫어 얇은 천처럼 아래가 비치게 합니다(RGB 는 그대로 두고 알파만 줄입니다).",
  references: ["ibisPaint X · 시어(Sheer: 십자·선·원·사각형·육각형)"],
  params: [SH_PATTERN, SH_SPACING, SH_THICKNESS, SH_ANGLE, SH_AMOUNT],
  cost: 0.95,
  apply(image, params, context) {
    const amount = readSlider(params, SH_AMOUNT) / 100;
    if (amount <= 0) return;
    const { width, height, data } = image;
    const pattern = readSelect(params, SH_PATTERN);
    const scale = Number.isFinite(context.scale) && context.scale > 0 ? context.scale : 1;
    const spacing = Math.max(SH_SPACING.min, readSlider(params, SH_SPACING) * scale);
    const size = (readSlider(params, SH_THICKNESS) / 100) * spacing;
    const angle = (readSlider(params, SH_ANGLE) * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const centerX = width / 2, centerY = height / 2;
    for (let y = 0, offset = 0; y < height; y += 1) {
      const dy = y + 0.5 - centerY;
      for (let x = 0; x < width; x += 1, offset += 4) {
        const alpha = data[offset + 3]!;
        if (alpha === 0) continue;
        const dx = x + 0.5 - centerX;
        const coverage = patternCoverage(pattern, dx * cos + dy * sin, dy * cos - dx * sin, spacing, size);
        if (coverage > 0) data[offset + 3] = alpha * (1 - amount * coverage);
      }
    }
  },
};

/** 비침 무늬 효과(분류 texture). 등록부가 텍스처 분류 맨 뒤에 둔다. */
export const STUDIO_FILTER_GALLERY_SHEER_EFFECTS: readonly StudioFilterGalleryEffectDef[] = [sheer];
