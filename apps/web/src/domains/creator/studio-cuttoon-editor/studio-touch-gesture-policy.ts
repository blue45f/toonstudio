import type { StudioAppSettings } from "../studio-app-settings";

/** `twoFingerTap`이 없는 호출(1판 모양)은 `twoFinger: "undo-redo"`에서 톡 동작을 끌어낸다. */
export type StudioTouchTapPreferences = Pick<StudioAppSettings["touch"], "twoFinger" | "threeFinger">
  & Partial<Pick<StudioAppSettings["touch"], "twoFingerTap">>;
export type StudioTouchTapAction = "undo" | "redo" | "toggle-ui";

/**
 * 여러 손가락 톡 판정 기준. 끌기(이동)·벌리기(확대)와 톡이 서로 오인되지 않게 셋을 모두 본다.
 * - 시간: 여러 손가락이 닿고 모두 떨어질 때까지 320ms 이하
 * - 이동: 어느 손가락도 시작점에서 12px 넘게 움직이지 않음(넘으면 끌기 = 화면 이동)
 * - 배율: 두 손가락 거리 변화가 1%(센서 흔들림 2px보다 작으면 2px) 이하(넘으면 벌리기 = 확대·축소)
 * 캔버스가 핀치 정착 때 1% 미만 배율 변화를 버리면, 같은 접촉이 톡이면서 확대가 되는 일이 없다.
 */
export const STUDIO_MULTI_TOUCH_TAP_MAX_MS = 320;
export const STUDIO_MULTI_TOUCH_TAP_SLOP_PX = 12;
export const STUDIO_MULTI_TOUCH_PINCH_MIN_SCALE_DELTA = 0.01;
export const STUDIO_MULTI_TOUCH_PINCH_JITTER_PX = 2;

export type StudioMultiTouchPoint = { readonly x: number; readonly y: number };
export type StudioMultiTouchTapSample = {
  readonly durationMs: number;
  /** 손가락별 시작점(손가락 순서는 고정). */
  readonly start: readonly StudioMultiTouchPoint[];
  /** 지금까지 손가락이 시작점에서 멀어진 가장 큰 거리(px). */
  readonly maxTravelPx: number;
  /** 지금까지 본 두 손가락 거리 변화의 최댓값(px). 두 손가락일 때만 의미가 있다. */
  readonly maxSpreadChangePx: number;
};

export function studioMultiTouchTravelPx(
  start: readonly StudioMultiTouchPoint[],
  latest: readonly StudioMultiTouchPoint[],
): number {
  let max = 0;
  for (let index = 0; index < Math.min(start.length, latest.length); index += 1) {
    const a = start[index]!;
    const b = latest[index]!;
    max = Math.max(max, Math.hypot(b.x - a.x, b.y - a.y));
  }
  return max;
}

function spread(points: readonly StudioMultiTouchPoint[]): number {
  return points.length === 2 ? Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y) : 0;
}

/** 두 손가락 거리 변화(px). 두 손가락이 아니면 0 — 세 손가락 이상은 이동 거리로만 가른다. */
export function studioMultiTouchSpreadChangePx(
  start: readonly StudioMultiTouchPoint[],
  latest: readonly StudioMultiTouchPoint[],
): number {
  if (start.length !== 2 || latest.length !== 2) return 0;
  return Math.abs(spread(latest) - spread(start));
}

/** 이 거리에서 손 떨림으로 치는 두 손가락 거리 변화(px). 톡 판정과 캔버스 핀치 기준선이 같은 값을 쓴다. */
export function studioPinchSpreadThresholdPx(startSpreadPx: number): number {
  return Math.max(startSpreadPx * STUDIO_MULTI_TOUCH_PINCH_MIN_SCALE_DELTA, STUDIO_MULTI_TOUCH_PINCH_JITTER_PX);
}

/** 두 손가락 거리 변화가 확대·축소로 볼 만큼인가. */
export function isStudioPinchSpreadChange(startSpreadPx: number, spreadChangePx: number): boolean {
  if (!(startSpreadPx > 0)) return false;
  return spreadChangePx > studioPinchSpreadThresholdPx(startSpreadPx);
}

/** 손가락이 모두 떨어진 순간, 이 접촉을 톡으로 칠지 정한다. */
export function isStudioMultiTouchTap(sample: StudioMultiTouchTapSample): boolean {
  return sample.durationMs >= 0
    && sample.durationMs <= STUDIO_MULTI_TOUCH_TAP_MAX_MS
    && sample.maxTravelPx <= STUDIO_MULTI_TOUCH_TAP_SLOP_PX
    && !isStudioPinchSpreadChange(spread(sample.start), sample.maxSpreadChangePx);
}

function twoFingerTapOf(preferences: StudioTouchTapPreferences): "undo" | "none" {
  return preferences.twoFingerTap ?? (preferences.twoFinger === "undo-redo" ? "undo" : "none");
}

/** 실행기와 도크 안내가 같은 사용자 설정을 해석한다. 네 손가락 톡은 늘 캔버스만 보기(도구 숨기기)다. */
export function resolveStudioTouchTapAction(
  count: number,
  preferences: StudioTouchTapPreferences,
): StudioTouchTapAction | null {
  if (count === 2) return twoFingerTapOf(preferences) === "undo" ? "undo" : null;
  if (count === 3) return preferences.threeFinger === "none" ? null : preferences.threeFinger;
  return count === 4 ? "toggle-ui" : null;
}
