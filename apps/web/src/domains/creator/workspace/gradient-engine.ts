/**
 * Studio Gradient Engine — 일러스트레이터급 그라데이션 엔진.
 * 도형/텍스트 공용 멀티스톱(2~5) 그라데이션 — 선형(임의 각도, CSS 각도 규약)과
 * 방사(radial, 중심→최원거리 꼭짓점)를 하나의 직렬화 스펙으로 다룬다.
 *
 * 산출물 3종(전부 순수 함수, Konva/DOM 무의존):
 *  1. Konva fill* props — StudioPage의 react-konva 노드에 스프레드할 수 있는
 *     fillLinearGradient*·fillRadialGradient* + fillPriority 묶음.
 *  2. canvas 2D ctx 파라미터 — createLinearGradient/createRadialGradient 인자 계산
 *     (요소 로컬 bbox 입력). Konva가 내부에서 쓰는 것과 동일한 기하라서
 *     오프스크린 합성·내보내기 경로에서도 화면과 같은 결과가 나온다.
 *  3. CSS gradient 문자열 — 패널 미리보기/프리셋 스와치용. 선형 기하는 CSS
 *     linear-gradient 알고리즘을 그대로 구현해 미리보기와 캔버스가 픽셀 일치한다.
 *
 * 좌표 규약: bbox는 "그라데이션을 입힐 노드의 로컬 좌표계" 기준이다.
 *  - Rect/Text처럼 원점이 좌상단인 노드 → { x: 0, y: 0, width, height }
 *  - Ellipse/Star/RegularPolygon처럼 원점이 중심인 노드 → { x: -w/2, y: -h/2, width: w, height: h }
 * 각도 규약: CSS와 동일 — 0°=위쪽, 90°=오른쪽, 180°=아래쪽(시계방향).
 * 기존 studio-gradients(텍스트 2색 세로/가로)의 vertical=180°, horizontal=90°에 대응한다.
 */

import { isHexColor } from "./hex-color-check";

// ---------------------------------------------------------------------------
// 타입·상수
// ---------------------------------------------------------------------------

/** 색 단계 하나 — offset은 0..1, color는 #rrggbb(소문자 정규화). */
export type GradientStop = { offset: number; color: string };

/** 그라데이션 종류 — 선형(각도) 또는 방사(중심에서 퍼짐). */
export type GradientType = "linear" | "radial";

/**
 * 직렬화 그라데이션 스펙 — 요소(El)에 그대로 저장하는 JSON 호환 형태.
 * radial일 때 angleDeg는 무시되지만 값은 보존한다(종류 전환 시 각도 유지).
 */
export type StudioGradientSpec = {
  type: GradientType;
  angleDeg: number;
  stops: GradientStop[];
};

/** 그라데이션을 입힐 요소의 로컬 bbox — x/y는 로컬 원점 기준 좌상단. */
export type GradientBBox = { x: number; y: number; width: number; height: number };

/** 색 단계 개수 범위 — 일러스트레이터식 멀티스톱(최소 2, 최대 5). */
export const GRADIENT_STOPS_MIN = 2;
export const GRADIENT_STOPS_MAX = 5;

/**
 * 기본 스펙 — 기존 텍스트 그라데이션 기본색(#ff3b30→#ffcc00)·세로 방향(180°)을 계승해
 * 구 문서와 첫 화면이 동일하게 보인다.
 */
export const DEFAULT_GRADIENT_SPEC: StudioGradientSpec = {
  type: "linear",
  angleDeg: 180,
  stops: [
    { offset: 0, color: "#ff3b30" },
    { offset: 1, color: "#ffcc00" },
  ],
};

// ---------------------------------------------------------------------------
// 색 유틸 — 헥스 정규화·보간
// ---------------------------------------------------------------------------

/** #rgb/#rrggbb(대소문자 무관)를 소문자 #rrggbb로 정규화. 무효하면 fallback. */
export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !isHexColor(value)) return fallback;
  const hex = value.toLowerCase();
  if (hex.length === 7) return hex;
  // #rgb → #rrggbb 확장
  return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
}

export function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

/** 각도를 [0, 360) 범위로 감싼다(음수·초과 허용). */
export function wrapAngleDeg(angle: number): number {
  if (!Number.isFinite(angle)) return DEFAULT_GRADIENT_SPEC.angleDeg;
  return ((angle % 360) + 360) % 360;
}

/**
 * 어떤 입력이든 안전한 스펙으로 정규화한 새 객체를 돌려준다(입력 무변이).
 * - type: linear/radial 외 → linear
 * - angleDeg: 유한수 → [0,360) 감싸기, 아니면 180
 * - stops: 유효(유한 offset + 헥스 색)만 채택 → offset 0..1 클램프 → 오름차순 정렬
 *   → 최대 5개. 유효 스톱이 2개 미만이면 기본 스톱으로 대체.
 */
export function normalizeGradientSpec(value: unknown): StudioGradientSpec {
  const raw = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const type: GradientType = raw.type === "radial" ? "radial" : "linear";
  const angleDeg = wrapAngleDeg(typeof raw.angleDeg === "number" ? raw.angleDeg : NaN);
  const rawStops = Array.isArray(raw.stops) ? raw.stops : [];
  const stops = rawStops
    .filter(
      (s): s is GradientStop =>
        typeof s === "object" &&
        s !== null &&
        typeof (s as GradientStop).offset === "number" &&
        Number.isFinite((s as GradientStop).offset) &&
        typeof (s as GradientStop).color === "string" &&
        isHexColor((s as GradientStop).color)
    )
    .map((s) => ({ offset: clamp01(s.offset), color: normalizeHexColor(s.color, "#000000") }))
    .sort((a, b) => a.offset - b.offset)
    .slice(0, GRADIENT_STOPS_MAX);
  return {
    type,
    angleDeg,
    stops: stops.length >= GRADIENT_STOPS_MIN ? stops : DEFAULT_GRADIENT_SPEC.stops.map((s) => ({ ...s })),
  };
}

// ---------------------------------------------------------------------------
// 기하 — CSS linear-gradient 알고리즘과 동일한 선형 축, farthest-corner 방사
// ---------------------------------------------------------------------------

const snapZero = (v: number): number => (Math.abs(v) < 1e-9 ? 0 : v);

/**
 * 선형 그라데이션의 시작/끝 점 — CSS linear-gradient(angle)와 동일한 기하.
 * 그라데이션 축은 bbox 중심을 지나고, 축 길이는 |w·sinA| + |h·cosA|
 * (CSS 명세의 gradient line length)라서 모든 모서리가 0..1 안에 든다.
 */
export function linearGradientPoints(
  spec: Pick<StudioGradientSpec, "angleDeg">,
  bbox: GradientBBox
): { start: { x: number; y: number }; end: { x: number; y: number } } {
  const rad = (wrapAngleDeg(spec.angleDeg) * Math.PI) / 180;
  // CSS 규약: 0°=위, 90°=오른쪽(캔버스 y축은 아래가 +라 dirY에 -cos).
  const dirX = snapZero(Math.sin(rad));
  const dirY = snapZero(-Math.cos(rad));
  const half = (Math.abs(bbox.width * dirX) + Math.abs(bbox.height * dirY)) / 2;
  const cx = bbox.x + bbox.width / 2;
  const cy = bbox.y + bbox.height / 2;
  return {
    start: { x: cx - dirX * half, y: cy - dirY * half },
    end: { x: cx + dirX * half, y: cy + dirY * half },
  };
}

/**
 * 방사 그라데이션 기하 — 중심은 bbox 중앙, 끝 반지름은 가장 먼 꼭짓점까지
 * (CSS radial-gradient(circle) 기본 farthest-corner와 동일 → 미리보기와 일치).
 */
export function radialGradientGeometry(bbox: GradientBBox): {
  center: { x: number; y: number };
  startRadius: number;
  endRadius: number;
} {
  return {
    center: { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 },
    startRadius: 0,
    endRadius: Math.hypot(bbox.width / 2, bbox.height / 2),
  };
}

// ---------------------------------------------------------------------------
// 산출물 1 — Konva fill* props
// ---------------------------------------------------------------------------

/** Konva 노드에 스프레드할 그라데이션 채우기 props(미적용이면 전부 없음). */
export type KonvaGradientFillProps = {
  fillPriority?: "linear-gradient" | "radial-gradient";
  fillLinearGradientStartPoint?: { x: number; y: number };
  fillLinearGradientEndPoint?: { x: number; y: number };
  fillLinearGradientColorStops?: Array<number | string>;
  fillRadialGradientStartPoint?: { x: number; y: number };
  fillRadialGradientEndPoint?: { x: number; y: number };
  fillRadialGradientStartRadius?: number;
  fillRadialGradientEndRadius?: number;
  fillRadialGradientColorStops?: Array<number | string>;
};

/** 스톱 배열 → Konva colorStops 평탄 배열([offset, color, offset, color, ...]). */
export function flattenColorStops(stops: GradientStop[]): Array<number | string> {
  return stops.flatMap((s) => [s.offset, s.color]);
}

/**
 * 스펙 → Konva fill props. null/undefined면 빈 객체를 돌려줘 스프레드가 no-op이 된다
 * (react-konva는 사라진 prop을 기본값으로 되돌리므로 그라데이션 해제도 자동 처리).
 * fillPriority를 명시해 fill(단색)이 함께 있어도 그라데이션이 이긴다.
 */
export function konvaGradientProps(
  spec: StudioGradientSpec | null | undefined,
  bbox: GradientBBox
): KonvaGradientFillProps {
  if (spec == null) return {};
  const safe = normalizeGradientSpec(spec);
  const colorStops = flattenColorStops(safe.stops);
  if (safe.type === "radial") {
    const { center, startRadius, endRadius } = radialGradientGeometry(bbox);
    return {
      fillPriority: "radial-gradient",
      fillRadialGradientStartPoint: center,
      fillRadialGradientEndPoint: center,
      fillRadialGradientStartRadius: startRadius,
      fillRadialGradientEndRadius: endRadius,
      fillRadialGradientColorStops: colorStops,
    };
  }
  const { start, end } = linearGradientPoints(safe, bbox);
  return {
    fillPriority: "linear-gradient",
    fillLinearGradientStartPoint: start,
    fillLinearGradientEndPoint: end,
    fillLinearGradientColorStops: colorStops,
  };
}

// ---------------------------------------------------------------------------
// StudioPage 통합 헬퍼 — 구 텍스트 그라데이션 호환 + 텍스트 bbox 추정
// ---------------------------------------------------------------------------

/**
 * 기존 TextEl 2색 그라데이션 필드(gradientColorStart/End + vertical/horizontal)를
 * 엔진 스펙으로 변환 — 구 문서가 새 렌더 경로에서 동일하게 보이도록 한다.
 * 기본색·방향 기본값(vertical)은 기존 StudioPage 렌더 폴백과 동일하다.
 */
export function legacyTextGradientToSpec(
  start: string | undefined,
  end: string | undefined,
  direction: "vertical" | "horizontal" | undefined
): StudioGradientSpec {
  return {
    type: "linear",
    angleDeg: direction === "horizontal" ? 90 : 180,
    stops: [
      { offset: 0, color: normalizeHexColor(start, "#ff3b30") },
      { offset: 1, color: normalizeHexColor(end, "#ffcc00") },
    ],
  };
}

/**
 * Konva.Text 로컬 bbox 추정 — 원점(0,0)에서 시작하고 높이는
 * max(fontSize×1.3(기존 한 줄 규약), 줄수×fontSize×lineHeight)로 여러 줄도 덮는다.
 */
export function estimateTextGradientBBox(input: {
  width: number;
  text: string;
  fontSize: number;
  lineHeight?: number;
}): GradientBBox {
  const lineCount = Math.max(1, input.text.split("\n").length);
  const lineHeight = input.lineHeight ?? 1;
  const height = Math.max(input.fontSize * 1.3, lineCount * input.fontSize * lineHeight);
  return { x: 0, y: 0, width: Math.max(1, input.width), height: Math.max(1, height) };
}
