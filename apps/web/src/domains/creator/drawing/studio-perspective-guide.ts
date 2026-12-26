/**
 * studio-perspective-guide.ts — 원근(투시) 가이드 모델 (drawing 레인 본 배선)
 *
 * artcraft-features 초안(순수 모델)을 main 기준으로 다듬어 정본화한 모듈.
 * 1/2/3점 투시에서 소실점·지평선을 정의하고, 캔버스에 표시할 소실점 격자
 * 선 집합과 점 스냅(가이드 선으로의 투영)을 계산한다. 렌더·저장은 호출부
 * 책임이며, 펜 입력 스냅 세션은 studio-perspective-pen-snap.ts 가 맡는다.
 *
 * 기존 원근 체계와의 관계 (중복이 아니라 층위 분리):
 * - creator/studio-perspective-guide.ts — StudioPage 호스트 전용 원근자
 *   (문서 소실점 + 눈높이). 문서 모델을 소유한다.
 * - drawing/studio-rulers.ts — 자 패널의 퍼스펙티브 자(소실점 1–3개)와
 *   세션 스냅. 자 목록이 진실이다.
 * - 이 모듈 — 자 패널(StudioRulersPanel)이 1/2/3점 토글로 고른 가이드를
 *   "격자 표시 + 그리기 스냅"으로 바꾸는 순수 기하 층. 퍼스펙티브 자와는
 *   perspectiveGuideFromPerspectiveRuler / vanishingPointsFromPerspectiveGuide
 *   브리지로 왕복 변환한다 (어느 쪽도 다른 쪽을 import 하지 않는 단방향:
 *   이 모듈만 studio-rulers 의 타입을 참조한다).
 *
 * 확장 (B→A, 프리셋·가이드 종류):
 * - 장면 프리셋(PERSPECTIVE_SCENE_PRESETS): 복도·실내 코너·거리·넓은 광장·
 *   고층 올려보기·내려보기의 전형 구도를 소실점/수평선 배치로 한 번에 적용.
 * - 격자 밀도(PerspectiveGridDensity): divisions 를 성김/보통/촘촘/아주
 *   촘촘으로 고르는 이름 있는 옵션. divisions 직접 지정이 항상 우선한다.
 * - 표시 모드(PerspectiveGuideDisplayMode): "fisheye" 는 직선 격자를
 *   중심 기준 배럴 왜곡으로 휘게 한 근사 곡선 격자다. 곡선은 짧은 직선
 *   세그먼트(폴리라인)로 잘게 나눠 돌려주므로 기존 렌더·snapPointToGuides
 *   가 그대로 동작한다(스냅 대상만 직선에서 곡선 근사로 바뀐다).
 * - 보조 격자(PerspectiveAuxiliaryGuideKind): 동심원·방사 격자를
 *   family="auxiliary" 세그먼트로 붙인다. 소실점 격자와 독립이다.
 * - 위 확장은 전부 기본값이 기존 동작이다: 프리셋 미적용·밀도 standard·
 *   표시 linear·보조 none 이면 종전 결과와 동일하다.
 *
 * 좌표계: 캔버스 픽셀, y 아래 방향. 소실점은 캔버스 밖(음수·초과)도 허용한다.
 */

import { appendCurvilinearGuideSegments } from "./studio-curvilinear-perspective";
import { appendPerspectiveAuxiliarySegments } from "./studio-perspective-auxiliary-guide";
import {
  buildPerspectiveAuxiliarySegments,
  clipGuideLineToCanvas,
  perspectiveVanishingPoints,
  type GuideLine,
  type GuidePoint,
  type PerspectiveAuxiliaryGuideKind,
  type PerspectiveGuide,
  type PerspectiveKind,
} from "./studio-perspective-geometry";

export {
  buildPerspectiveAuxiliarySegments,
  clipGuideLineToCanvas,
  perspectiveVanishingPoints,
  type GuideLine,
  type GuidePoint,
  type PerspectiveAuxiliaryGuideKind,
  type PerspectiveGuide,
  type PerspectiveKind,
};
export { normalizePerspectiveGuide } from "./studio-perspective-guide-normalization";

/* ------------------------------------------------------------------ */
/* 격자 밀도                                                           */
/* ------------------------------------------------------------------ */

/** 격자 밀도 이름. divisions 숫자 대신 패널·저장에서 쓰는 안정 식별자. */
export type PerspectiveGridDensity = "sparse" | "standard" | "dense" | "fine";

/** 밀도 → 기준점 양쪽으로 만들 평행 이동선 칸 수(buildVanishingGuideLines). */
export const PERSPECTIVE_GRID_DENSITY_DIVISIONS: Readonly<
  Record<PerspectiveGridDensity, number>
> = {
  sparse: 3,
  standard: 6,
  dense: 10,
  fine: 16,
} as const;

/** 밀도의 divisions. 알 수 없는 밀도면 standard 값. */
export function perspectiveGridDivisionsForDensity(
  density: PerspectiveGridDensity | undefined,
): number {
  return PERSPECTIVE_GRID_DENSITY_DIVISIONS[density ?? "standard"];
}



/** from 에서 through 방향으로 뻗는 단위 방향 × reach 만큼 간 끝점. */
function rayEnd(
  from: GuidePoint,
  through: GuidePoint,
  reach: number,
  sign: 1 | -1,
): GuidePoint {
  const dx = through.x - from.x;
  const dy = through.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  return {
    x: from.x + (dx / len) * reach * sign,
    y: from.y + (dy / len) * reach * sign,
  };
}

/**
 * 한 평면(바닥·벽)의 격자 가이드 선을 만든다.
 * anchor는 평면 위 기준점, divisions는 기준점에서 소실점 방향으로 나눌 칸 수.
 * 각 소실점마다 "기준점을 지나는 선"과 기준점을 소실점과 수직 방향으로
 * 조금씩 옮긴 평행 이동선들(격자 칸)을 함께 낸다. 선은 양방향으로
 * 캔버스 대각선의 2배까지 뻗어 있어, 표시 측은 clipGuideLineToCanvas 로
 * 잘라 쓰거나 그대로 그려도 된다(캔버스 밖은 잘리는 것이 전제).
 * 지평선 패밀리: 좌·우 소실점이 모두 있으면 그 둘을 잇는 직선, 하나만
 * 있으면 그 점을 지나는 수평선을 한 줄 포함한다(horizonAngle=0 기준 —
 * 기울어진 지평선은 호출부가 점을 회전시켜 넣는 것을 전제로 한다).
 */
export function buildVanishingGuideLines(input: {
  readonly guide: PerspectiveGuide;
  readonly canvas: { readonly width: number; readonly height: number };
  readonly anchor: GuidePoint;
  /** 직접 칸 수. 주면 density 보다 우선한다. */
  readonly divisions?: number;
  /** 이름 있는 밀도. divisions 가 없을 때만 쓰인다. 기본 standard(6). */
  readonly density?: PerspectiveGridDensity;
}): GuideLine[] {
  const { guide, canvas, anchor } = input;
  const divisions = Math.max(
    1,
    Math.min(
      24,
      input.divisions ?? perspectiveGridDivisionsForDensity(input.density),
    ),
  );
  const reach = Math.hypot(canvas.width, canvas.height) * 2;
  const lines: GuideLine[] = [];

  // 지평선
  if (guide.left && guide.right) {
    lines.push({
      from: rayEnd(guide.left, guide.right, reach, -1),
      to: rayEnd(guide.left, guide.right, reach, 1),
      family: "horizon",
    });
  } else if (guide.left || guide.right) {
    const vp = (guide.left ?? guide.right) as GuidePoint;
    lines.push({
      from: { x: vp.x - reach, y: vp.y },
      to: { x: vp.x + reach, y: vp.y },
      family: "horizon",
    });
  }

  const families: Array<{ vp?: GuidePoint; family: GuideLine["family"] }> = [
    { vp: guide.left, family: "left" },
    { vp: guide.right, family: "right" },
    { vp: guide.vertical, family: "vertical" },
  ];
  for (const { vp, family } of families) {
    if (!vp) continue;
    const pushLine = (from: GuidePoint): void => {
      // 기준점이 소실점과 겹치면 방향이 정의되지 않는다 — 그 줄은 건너뛴다.
      if (Math.hypot(vp.x - from.x, vp.y - from.y) < 1e-9) return;
      lines.push({
        from: rayEnd(from, vp, reach, -1),
        to: rayEnd(from, vp, reach, 1),
        family,
      });
    };
    pushLine(anchor);
    for (let i = 1; i <= divisions; i += 1) {
      const spread = i * (canvas.height / (divisions * 2));
      const shifted: GuidePoint =
        family === "vertical"
          ? { x: anchor.x + spread, y: anchor.y }
          : { x: anchor.x, y: anchor.y + spread };
      pushLine(shifted);
      const shiftedBack: GuidePoint =
        family === "vertical"
          ? { x: anchor.x - spread, y: anchor.y }
          : { x: anchor.x, y: anchor.y - spread };
      pushLine(shiftedBack);
    }
  }
  return lines;
}



/**
 * 표시용 격자 세그먼트 — buildVanishingGuideLines 를 캔버스로 자른 결과.
 * anchor 기본값은 캔버스 중앙. 오버레이·패널 미리보기는 이 결과만 그린다.
 */
export function buildPerspectiveGridSegments(input: {
  readonly guide: PerspectiveGuide;
  readonly canvas: { readonly width: number; readonly height: number };
  readonly anchor?: GuidePoint;
  readonly divisions?: number;
  readonly density?: PerspectiveGridDensity;
}): GuideLine[] {
  const anchor = input.anchor ?? {
    x: input.canvas.width / 2,
    y: input.canvas.height / 2,
  };
  const lines = buildVanishingGuideLines({
    guide: input.guide,
    canvas: input.canvas,
    anchor,
    divisions: input.divisions,
    density: input.density,
  });
  const segments: GuideLine[] = [];
  for (const line of lines) {
    const clipped = clipGuideLineToCanvas(line, input.canvas);
    if (clipped) segments.push(clipped);
  }
  appendPerspectiveAuxiliarySegments(segments, input.guide, input.canvas);
  return appendCurvilinearGuideSegments(segments, input.guide, input.canvas);
}

/** 점과 직선 사이의 최단 투영. 스냅 판정·스냅 결과 공용. */
export function projectPointToLine(
  point: GuidePoint,
  line: GuideLine,
): { projected: GuidePoint; distance: number } {
  const { from, to } = line;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lenSq = dx * dx + dy * dy || 1;
  const t = ((point.x - from.x) * dx + (point.y - from.y) * dy) / lenSq;
  const projected = { x: from.x + dx * t, y: from.y + dy * t };
  return {
    projected,
    distance: Math.hypot(point.x - projected.x, point.y - projected.y),
  };
}

/** 피쉬아이 강도 기본값·범위 (0 = 직선과 동일, 1 = 가장 강한 휨). */
export const PERSPECTIVE_FISHEYE_STRENGTH_DEFAULT = 0.35;
export const PERSPECTIVE_FISHEYE_STRENGTH_MAX = 1;

export function normalizePerspectiveFisheyeStrength(
  value: number | undefined,
  fallback: number = PERSPECTIVE_FISHEYE_STRENGTH_DEFAULT,
): number {
  const candidate =
    value !== undefined && Number.isFinite(value) ? value : fallback;
  return Math.max(0, Math.min(PERSPECTIVE_FISHEYE_STRENGTH_MAX, candidate));
}

/**
 * 한 점을 캔버스 중심 기준 배럴 왜곡으로 민다(피쉬아이 근사).
 * 중심에서 멀수록 안쪽으로 더 당겨지므로, 중심을 지나지 않는 직선은
 * 볼록한 곡선으로 휜다. strength 0 이면 입력 그대로다.
 */
export function warpPerspectivePointForFisheye(
  point: GuidePoint,
  canvas: { readonly width: number; readonly height: number },
  strength: number,
): GuidePoint {
  const k = normalizePerspectiveFisheyeStrength(strength, 0);
  if (k <= 0) return { x: point.x, y: point.y };
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const maxR = Math.hypot(canvas.width, canvas.height) / 2 || 1;
  const dx = point.x - cx;
  const dy = point.y - cy;
  const r = Math.hypot(dx, dy) / maxR;
  const scale = 1 - 0.45 * k * r * r;
  return { x: cx + dx * scale, y: cy + dy * scale };
}


