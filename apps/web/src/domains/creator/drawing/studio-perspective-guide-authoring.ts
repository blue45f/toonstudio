/** 투시 안내선을 만들고 바꾸는 견본과 도구. 그리는 선의 계산은 `studio-perspective-guide.ts`에 있다. */

import type { RulerPoint, StudioPerspectiveRuler } from "./studio-rulers";
import { appendCurvilinearGuideSegments } from "./studio-curvilinear-perspective";
import { appendPerspectiveAuxiliarySegments } from "./studio-perspective-auxiliary-guide";
import { normalizePerspectiveGuide } from "./studio-perspective-guide-normalization";
import {
  buildPerspectiveGridSegments,
  type GuideLine,
  type GuidePoint,
  normalizePerspectiveFisheyeStrength,
  type PerspectiveAuxiliaryGuideKind,
  type PerspectiveGridDensity,
  type PerspectiveGuide,
  type PerspectiveKind,
  perspectiveVanishingPoints,
  projectPointToLine,
  warpPerspectivePointForFisheye,
} from "./studio-perspective-guide";

export const PERSPECTIVE_KINDS: readonly PerspectiveKind[] = [
  "one-point",
  "two-point",
  "three-point",
] as const;

export function isPerspectiveKind(value: unknown): value is PerspectiveKind {
  return (PERSPECTIVE_KINDS as readonly unknown[]).includes(value);
}

export const PERSPECTIVE_GRID_DENSITIES: readonly PerspectiveGridDensity[] = [
  "sparse",
  "standard",
  "dense",
  "fine",
] as const;

export function isPerspectiveGridDensity(
  value: unknown,
): value is PerspectiveGridDensity {
  return (PERSPECTIVE_GRID_DENSITIES as readonly unknown[]).includes(value);
}

export function normalizePerspectiveGridDensity(
  value: unknown,
  fallback: PerspectiveGridDensity = "standard",
): PerspectiveGridDensity {
  return isPerspectiveGridDensity(value) ? value : fallback;
}

/** 점 개수(1–3) ↔ 투시 종류. 범위를 벗어나면 null. */
export function perspectiveKindForPointCount(
  count: number,
): PerspectiveKind | null {
  if (count === 1) return "one-point";
  if (count === 2) return "two-point";
  if (count === 3) return "three-point";
  return null;
}

/** 캔버스 중앙 지평선 + 폭 비례 간격으로 기본 가이드를 만든다. */
export function createDefaultPerspectiveGuide(
  kind: PerspectiveKind,
  canvas: { readonly width: number; readonly height: number },
): PerspectiveGuide {
  const { width, height } = canvas;
  const cy = height / 2;
  const base: PerspectiveGuide = {
    kind,
    horizonAngle: 0,
    left: { x: -width * 0.6, y: cy },
    right: { x: width * 1.6, y: cy },
  };
  if (kind === "one-point") {
    return { kind, horizonAngle: 0, left: { x: width / 2, y: cy } };
  }
  if (kind === "three-point") {
    return { ...base, vertical: { x: width / 2, y: -height * 1.2 } };
  }
  return base;
}

/** 기본 스냅 임계(캔버스 px). 이 안의 가장 가까운 가이드 선으로 스냅한다. */
export const PERSPECTIVE_GUIDE_SNAP_THRESHOLD_PX = 10;

/** 임계 거리 안의 가장 가까운 가이드 선으로 점을 스냅한다. 없으면 null. */
export function snapPointToGuides(
  point: GuidePoint,
  lines: readonly GuideLine[],
  thresholdPx: number = PERSPECTIVE_GUIDE_SNAP_THRESHOLD_PX,
): GuidePoint | null {
  let best: GuidePoint | null = null;
  let bestDist = thresholdPx;
  for (const line of lines) {
    const { projected, distance } = projectPointToLine(point, line);
    if (distance < bestDist) {
      bestDist = distance;
      best = projected;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* 장면 프리셋                                                         */
/* ------------------------------------------------------------------ */

/**
 * 전형적 구도 프리셋 식별자.
 * - corridor: 실내 복도·터널 — 중앙 1점, 수평선 약간 위.
 * - room-corner: 실내 코너 — 방 모서리가 보이는 2점.
 * - street: 거리 — 한쪽이 더 가까운 비대칭 2점.
 * - wide-plaza: 넓은 광장 — 소실점이 먼 완만한 2점, 수평선 낮게.
 * - high-rise-up: 고층 올려보기 — 수평선이 아래, 수직 소실점이 위 먼 곳.
 * - overlook-down: 내려보기 — 수평선이 위, 수직 소실점이 아래 먼 곳.
 */
export type PerspectiveScenePresetId =
  | "corridor"
  | "room-corner"
  | "street"
  | "wide-plaza"
  | "high-rise-up"
  | "overlook-down";

export interface PerspectiveScenePresetPoint {
  /** 캔버스 폭 대비 비율 (0–1 밖 허용). x = xRatio × width. */
  readonly xRatio: number;
  /** 캔버스 높이 대비 비율 (0–1 밖 허용). y = yRatio × height. */
  readonly yRatio: number;
}

export interface PerspectiveScenePreset {
  readonly id: PerspectiveScenePresetId;
  readonly kind: PerspectiveKind;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly descriptionKo: string;
  readonly descriptionEn: string;
  /** 수평선 높이 비율. left/right(1점에서는 left)의 yRatio 와 같다. */
  readonly horizonYRatio: number;
  readonly left: PerspectiveScenePresetPoint;
  readonly right?: PerspectiveScenePresetPoint;
  readonly vertical?: PerspectiveScenePresetPoint;
}

export const PERSPECTIVE_SCENE_PRESETS: readonly PerspectiveScenePreset[] = [
  {
    id: "corridor",
    kind: "one-point",
    labelKo: "복도",
    labelEn: "Corridor",
    descriptionKo: "실내 복도·터널처럼 한가운데로 빨려 들어가는 1점 구도",
    descriptionEn: "One-point view down a corridor or tunnel",
    horizonYRatio: 0.46,
    left: { xRatio: 0.5, yRatio: 0.46 },
  },
  {
    id: "room-corner",
    kind: "two-point",
    labelKo: "실내 코너",
    labelEn: "Room corner",
    descriptionKo: "방 모서리가 정면에 오는 실내 2점 구도",
    descriptionEn: "Two-point interior with the room corner facing you",
    horizonYRatio: 0.54,
    left: { xRatio: -0.55, yRatio: 0.54 },
    right: { xRatio: 1.55, yRatio: 0.54 },
  },
  {
    id: "street",
    kind: "two-point",
    labelKo: "거리",
    labelEn: "Street",
    descriptionKo: "가까운 건물면이 강조되는 비대칭 거리 2점 구도",
    descriptionEn: "Asymmetric two-point street view with a nearer face",
    horizonYRatio: 0.56,
    left: { xRatio: -1.05, yRatio: 0.56 },
    right: { xRatio: 1.38, yRatio: 0.56 },
  },
  {
    id: "wide-plaza",
    kind: "two-point",
    labelKo: "넓은 광장",
    labelEn: "Wide plaza",
    descriptionKo: "소실점이 멀어 경사가 완만한 광장·풍경 2점 구도",
    descriptionEn: "Gentle two-point view across a wide plaza",
    horizonYRatio: 0.62,
    left: { xRatio: -1.5, yRatio: 0.62 },
    right: { xRatio: 2.5, yRatio: 0.62 },
  },
  {
    id: "high-rise-up",
    kind: "three-point",
    labelKo: "고층 올려보기",
    labelEn: "Looking up at high-rises",
    descriptionKo: "수평선이 아래로 내려가고 건물이 위로 모이는 올려보기 3점 구도",
    descriptionEn: "Three-point view looking up — verticals converge above",
    horizonYRatio: 0.7,
    left: { xRatio: -0.65, yRatio: 0.7 },
    right: { xRatio: 1.65, yRatio: 0.7 },
    vertical: { xRatio: 0.5, yRatio: -1.9 },
  },
  {
    id: "overlook-down",
    kind: "three-point",
    labelKo: "내려보기",
    labelEn: "Looking down",
    descriptionKo: "수평선이 위로 올라가고 아래로 모이는 내려보기 3점 구도",
    descriptionEn: "Three-point view looking down — verticals converge below",
    horizonYRatio: 0.3,
    left: { xRatio: -0.65, yRatio: 0.3 },
    right: { xRatio: 1.65, yRatio: 0.3 },
    vertical: { xRatio: 0.5, yRatio: 2.9 },
  },
] as const;

export function isPerspectiveScenePresetId(
  value: unknown,
): value is PerspectiveScenePresetId {
  return PERSPECTIVE_SCENE_PRESETS.some((preset) => preset.id === value);
}

export function perspectiveScenePresetById(
  id: PerspectiveScenePresetId | string,
): PerspectiveScenePreset | null {
  return PERSPECTIVE_SCENE_PRESETS.find((preset) => preset.id === id) ?? null;
}

function presetPoint(
  point: PerspectiveScenePresetPoint,
  canvas: { readonly width: number; readonly height: number },
): GuidePoint {
  return { x: point.xRatio * canvas.width, y: point.yRatio * canvas.height };
}

/**
 * 프리셋 → 가이드. 캔버스 크기에 비례해 소실점·수평선 배치를 한 번에 만든다.
 * 알 수 없는 id 거나 캔버스가 유효하지 않으면 null. 결과는 항상
 * normalizePerspectiveGuide 를 통과한 형태(kind↔소실점 정합 보장)다.
 */
export function createPerspectiveGuideFromScenePreset(
  preset: PerspectiveScenePresetId | PerspectiveScenePreset | string,
  canvas: { readonly width: number; readonly height: number },
): PerspectiveGuide | null {
  const resolved =
    typeof preset === "string" ? perspectiveScenePresetById(preset) : preset;
  if (!resolved) return null;
  if (
    !(canvas.width > 0) ||
    !(canvas.height > 0) ||
    !Number.isFinite(canvas.width) ||
    !Number.isFinite(canvas.height)
  ) {
    return null;
  }
  return normalizePerspectiveGuide({
    kind: resolved.kind,
    horizonAngle: 0,
    left: presetPoint(resolved.left, canvas),
    right: resolved.right ? presetPoint(resolved.right, canvas) : undefined,
    vertical: resolved.vertical
      ? presetPoint(resolved.vertical, canvas)
      : undefined,
  });
}

/* ------------------------------------------------------------------ */
/* 표시 모드: 직선 / 피쉬아이 곡선 근사                                */
/* ------------------------------------------------------------------ */

export type PerspectiveGuideDisplayMode = "linear" | "fisheye";

export const PERSPECTIVE_GUIDE_DISPLAY_MODES: readonly PerspectiveGuideDisplayMode[] =
  ["linear", "fisheye"] as const;

export function isPerspectiveGuideDisplayMode(
  value: unknown,
): value is PerspectiveGuideDisplayMode {
  return (PERSPECTIVE_GUIDE_DISPLAY_MODES as readonly unknown[]).includes(value);
}

export function normalizePerspectiveGuideDisplayMode(
  value: unknown,
  fallback: PerspectiveGuideDisplayMode = "linear",
): PerspectiveGuideDisplayMode {
  return isPerspectiveGuideDisplayMode(value) ? value : fallback;
}

/**
 * 표시용 세그먼트 — 표시 모드를 반영한 단일 진입점.
 * - linear: buildPerspectiveGridSegments 와 완전히 동일하다.
 * - fisheye: 잘린 직선 세그먼트를 잘게 나눈 뒤 각 연결점을 왜곡해
 *   곡선 근사 폴리라인으로 돌려준다. 결과도 GuideLine[] 이므로 기존
 *   오버레이 렌더와 snapPointToGuides 가 그대로 동작한다.
 */
export function buildPerspectiveDisplaySegments(input: {
  readonly guide: PerspectiveGuide;
  readonly canvas: { readonly width: number; readonly height: number };
  readonly anchor?: GuidePoint;
  readonly divisions?: number;
  readonly density?: PerspectiveGridDensity;
  readonly displayMode?: PerspectiveGuideDisplayMode;
  readonly fisheyeStrength?: number;
  /** 곡선 근사 절분 수 (세그먼트당). 기본 12, 2–32로 자른다. */
  readonly fisheyeSubdivisions?: number;
}): GuideLine[] {
  if (input.displayMode !== "fisheye") {
    return buildPerspectiveGridSegments(input);
  }
  const strength = normalizePerspectiveFisheyeStrength(input.fisheyeStrength);
  if (strength <= 0) return buildPerspectiveGridSegments(input);
  const subdivisions = Math.max(
    2,
    Math.min(32, Math.round(input.fisheyeSubdivisions ?? 12)),
  );
  const straight = buildPerspectiveGridSegments({
    ...input, guide: { ...input.guide, auxiliaryKind: "none", curveFamily: false },
  });
  const curved: GuideLine[] = [];
  for (const segment of straight) {
    let prev = warpPerspectivePointForFisheye(
      segment.from,
      input.canvas,
      strength,
    );
    for (let i = 1; i <= subdivisions; i += 1) {
      const t = i / subdivisions;
      const raw = {
        x: segment.from.x + (segment.to.x - segment.from.x) * t,
        y: segment.from.y + (segment.to.y - segment.from.y) * t,
      };
      const next = warpPerspectivePointForFisheye(raw, input.canvas, strength);
      if (Math.hypot(next.x - prev.x, next.y - prev.y) >= 1e-9) {
        curved.push({ from: prev, to: next, family: segment.family });
      }
      prev = next;
    }
  }
  appendPerspectiveAuxiliarySegments(curved, input.guide, input.canvas);
  return appendCurvilinearGuideSegments(curved, input.guide, input.canvas);
}

export const PERSPECTIVE_AUXILIARY_GUIDE_KINDS: readonly PerspectiveAuxiliaryGuideKind[] =
  ["none", "concentric", "radial", "curvilinear"] as const;

export function isPerspectiveAuxiliaryGuideKind(
  value: unknown,
): value is PerspectiveAuxiliaryGuideKind {
  return (PERSPECTIVE_AUXILIARY_GUIDE_KINDS as readonly unknown[]).includes(
    value,
  );
}

export function normalizePerspectiveAuxiliaryGuideKind(
  value: unknown,
  fallback: PerspectiveAuxiliaryGuideKind = "none",
): PerspectiveAuxiliaryGuideKind {
  return isPerspectiveAuxiliaryGuideKind(value) ? value : fallback;
}

/* ------------------------------------------------------------------ */
/* 통합 빌더 (패널·호스트 공용)                                        */
/* ------------------------------------------------------------------ */

export interface PerspectiveGuideRenderOptions {
  readonly divisions?: number;
  readonly density?: PerspectiveGridDensity;
  readonly displayMode?: PerspectiveGuideDisplayMode;
  readonly fisheyeStrength?: number;
  readonly auxiliaryKind?: PerspectiveAuxiliaryGuideKind;
  readonly auxiliaryCenter?: GuidePoint;
}

/**
 * 소실점 격자(표시 모드 반영) + 보조 격자를 한 번에 만든다.
 * 옵션을 하나도 주지 않으면 buildPerspectiveGridSegments 와 동일하다 —
 * 확장을 끈 상태는 기존 동작과 완전히 같다.
 */
export function buildPerspectiveGuideSegments(input: {
  readonly guide: PerspectiveGuide;
  readonly canvas: { readonly width: number; readonly height: number };
  readonly anchor?: GuidePoint;
  readonly options?: PerspectiveGuideRenderOptions;
}): GuideLine[] {
  const options = input.options ?? {};
  const segments = buildPerspectiveDisplaySegments({
    guide: { ...input.guide, auxiliaryKind: "none", curveFamily: false },
    canvas: input.canvas,
    anchor: input.anchor,
    divisions: options.divisions,
    density: options.density,
    displayMode: options.displayMode,
    fisheyeStrength: options.fisheyeStrength,
  });
  const auxiliaryKind = options.auxiliaryKind ?? input.guide.auxiliaryKind ?? "none";
  const nextGuide = { ...input.guide, auxiliaryKind, curveFamily: auxiliaryKind === "curvilinear" ? true : (options.auxiliaryKind ? false : input.guide.curveFamily) };
  appendPerspectiveAuxiliarySegments(segments, nextGuide, input.canvas, options.auxiliaryCenter);
  return appendCurvilinearGuideSegments(segments, nextGuide, input.canvas);
}

/* ------------------------------------------------------------------ */
/* studio-rulers 퍼스펙티브 자와의 브리지                              */
/* ------------------------------------------------------------------ */

/**
 * 퍼스펙티브 자(소실점 배열) → 가이드.
 * 1개 → one-point(left), 2개 → two-point(left/right), 3개 → three-point.
 * 소실점이 없거나 4개 이상이면 null(자 팩토리가 1–3개만 허용하므로
 * 실제로는 빈 배열만 null 이다).
 */
export function perspectiveGuideFromPerspectiveRuler(
  ruler: Pick<StudioPerspectiveRuler, "vanishingPoints">,
): PerspectiveGuide | null {
  const points = ruler.vanishingPoints;
  const kind = perspectiveKindForPointCount(points.length);
  if (!kind) return null;
  const [first, second, third] = points;
  if (kind === "one-point") {
    return { kind, horizonAngle: 0, left: { x: first.x, y: first.y } };
  }
  if (kind === "two-point") {
    return {
      kind,
      horizonAngle: 0,
      left: { x: first.x, y: first.y },
      right: { x: second.x, y: second.y },
    };
  }
  return {
    kind,
    horizonAngle: 0,
    left: { x: first.x, y: first.y },
    right: { x: second.x, y: second.y },
    vertical: { x: third.x, y: third.y },
  };
}

/**
 * 가이드 → 소실점 배열. createStudioPerspectiveRuler({ vanishingPoints })
 * 에 그대로 넘길 수 있는 형태다(RulerPoint 와 GuidePoint 는 구조 동일).
 */
export function vanishingPointsFromPerspectiveGuide(
  guide: PerspectiveGuide,
): RulerPoint[] {
  return perspectiveVanishingPoints(guide).map((point) => ({
    x: point.x,
    y: point.y,
  }));
}
