/**
 * 모션 웹툰 컷별 카메라 시작(A)·종료(B) 포커스 타깃 좌표(얼굴 표정·말풍선 중심 팬/줌) 계산기.
 *
 * - 정규화 좌표 `[0..1]`(`{ x: 0.5, y: 0.5 }` = 정중앙)를 기준으로, 포커스 이동 시에도
 *   이미지 바깥 검은 여백이 절대 노출되지 않도록 최소 오버스캔 배율(`effectiveScale`)과
 *   안전 이동 한계(`±((effectiveScale - 1) / 2) * 100%`)를 함께 보장한다.
 * - 라이브 CSS 플레이어(`--mw-focus-from` / `--mw-focus-to`)와 오프스크린 MP4·WebM·GIF 렌더러
 *   (`sampleCameraTransform`)가 동일한 키프레임 수치를 공유한다.
 */

import type { CutCameraFocusPoint, CutDirection } from "./motion-webtoon-model";

export const CENTER_CAMERA_FOCUS_POINT: CutCameraFocusPoint = {
  x: 0.5,
  y: 0.5,
};

export type MotionCameraFocusPresetId =
  | "center"
  | "upper-face"
  | "face-to-bubble"
  | "left-to-right";

export interface MotionCameraFocusPreset {
  readonly id: MotionCameraFocusPresetId;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly focusStart: CutCameraFocusPoint;
  readonly focusEnd: CutCameraFocusPoint;
}

export const MOTION_CAMERA_FOCUS_PRESETS: readonly MotionCameraFocusPreset[] = [
  {
    id: "center",
    titleKo: "중앙 기본",
    titleEn: "Center",
    focusStart: { x: 0.5, y: 0.5 },
    focusEnd: { x: 0.5, y: 0.5 },
  },
  {
    id: "upper-face",
    titleKo: "상단 표정 줌",
    titleEn: "Upper Face",
    focusStart: { x: 0.5, y: 0.42 },
    focusEnd: { x: 0.5, y: 0.24 },
  },
  {
    id: "face-to-bubble",
    titleKo: "표정 → 하단 대사",
    titleEn: "Face → Dialogue",
    focusStart: { x: 0.36, y: 0.28 },
    focusEnd: { x: 0.64, y: 0.72 },
  },
  {
    id: "left-to-right",
    titleKo: "좌 → 우 시선 팬",
    titleEn: "Left → Right",
    focusStart: { x: 0.26, y: 0.45 },
    focusEnd: { x: 0.74, y: 0.45 },
  },
] as const;

const FOCUS_EPSILON = 0.001;
/** 포커스 편차(0~0.5)를 무대 이동 퍼센트로 투영하는 감도 계수(%). */
const FOCUS_PAN_GAIN_PERCENT = 56;

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  return Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
}

export function clampCameraFocusPoint(
  point?: Partial<CutCameraFocusPoint> | null,
): CutCameraFocusPoint {
  if (!point) return CENTER_CAMERA_FOCUS_POINT;
  return {
    x: clampUnit(typeof point.x === "number" ? point.x : 0.5),
    y: clampUnit(typeof point.y === "number" ? point.y : 0.5),
  };
}

export function isCenterCameraFocusPoint(point?: CutCameraFocusPoint | null): boolean {
  if (!point) return true;
  return (
    Math.abs(point.x - 0.5) <= FOCUS_EPSILON &&
    Math.abs(point.y - 0.5) <= FOCUS_EPSILON
  );
}

export function hasCustomCameraFocus(
  direction: Pick<CutDirection, "focusStart" | "focusEnd">,
): boolean {
  return (
    !isCenterCameraFocusPoint(direction.focusStart) ||
    !isCenterCameraFocusPoint(direction.focusEnd)
  );
}

export function resolveCutFocusEndpoints(
  direction: Pick<CutDirection, "focusStart" | "focusEnd">,
): { readonly start: CutCameraFocusPoint; readonly end: CutCameraFocusPoint } {
  return {
    start: clampCameraFocusPoint(direction.focusStart),
    end: clampCameraFocusPoint(direction.focusEnd),
  };
}

export function detectActiveCameraFocusPreset(
  direction: Pick<CutDirection, "focusStart" | "focusEnd">,
): MotionCameraFocusPresetId | null {
  const { start, end } = resolveCutFocusEndpoints(direction);
  for (const preset of MOTION_CAMERA_FOCUS_PRESETS) {
    const matchStart =
      Math.abs(start.x - preset.focusStart.x) <= 0.01 &&
      Math.abs(start.y - preset.focusStart.y) <= 0.01;
    const matchEnd =
      Math.abs(end.x - preset.focusEnd.x) <= 0.01 &&
      Math.abs(end.y - preset.focusEnd.y) <= 0.01;
    if (matchStart && matchEnd) return preset.id;
  }
  return null;
}

function clampRange(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * 기본 카메라 변환(`baseX`, `baseY`, `baseScale`)에 포커스 타깃(`focus`)을 합성한다.
 * 포커스가 정중앙에서 벗어난 만큼 이미지를 반대 방향으로 이동시키되,
 * 가장자리 검은 빈틈이 보이지 않도록 `effectiveScale` 오버스캔을 자동 확보한다.
 */
export function applyFocusPointToTransform(
  base: { readonly x: number; readonly y: number; readonly scale: number },
  focus: CutCameraFocusPoint,
): { readonly x: number; readonly y: number; readonly scale: number } {
  const clamped = clampCameraFocusPoint(focus);
  const dxFromCenter = 0.5 - clamped.x;
  const dyFromCenter = 0.5 - clamped.y;
  const maxAxisDeviation = Math.max(Math.abs(dxFromCenter), Math.abs(dyFromCenter));

  const minOverscanScale = 1 + (2 * maxAxisDeviation * FOCUS_PAN_GAIN_PERCENT) / 100;
  const effectiveScale = Math.max(base.scale, Math.round(minOverscanScale * 10000) / 10000);
  const maxSafeBleedPercent = Math.max(0, ((effectiveScale - 1) / 2) * 100);

  const rawX = base.x + dxFromCenter * FOCUS_PAN_GAIN_PERCENT;
  const rawY = base.y + dyFromCenter * FOCUS_PAN_GAIN_PERCENT;

  return {
    x: Math.round(clampRange(rawX, -maxSafeBleedPercent, maxSafeBleedPercent) * 10000) / 10000,
    y: Math.round(clampRange(rawY, -maxSafeBleedPercent, maxSafeBleedPercent) * 10000) / 10000,
    scale: effectiveScale,
  };
}
