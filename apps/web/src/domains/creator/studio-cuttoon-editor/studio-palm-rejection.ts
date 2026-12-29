/** 손바닥이 닿은 것을 가려 내고 손가락 동작을 안내한다. 손가락 수에 따른 동작은 `studio-touch-gesture-policy.ts`에 있다. */

import {
  StudioTouchGestureGuard,
  type PalmRejectionDecision,
  type TouchGestureGuardConfig,
  type TouchPointerSample,
} from "../drawing/studio-touch-gesture-guard";
import { resolveStudioTouchTapAction, type StudioTouchTapPreferences } from "./studio-touch-gesture-policy";

/** 캔버스 포인터 세션용 팜 리젝션·홀드 스크럽 가드 인스턴스를 생성한다 (AC-005). */
export function createStudioTouchGestureGuard(
  config?: TouchGestureGuardConfig,
): StudioTouchGestureGuard {
  return new StudioTouchGestureGuard(config);
}

/** 펜 활성·350ms 쿨다운·접촉 면적(>=28px) 기준으로 손바닥 오입력을 차단한다. */
export function evaluateStudioPalmRejection(
  guard: StudioTouchGestureGuard,
  sample: TouchPointerSample,
): PalmRejectionDecision {
  return guard.evaluatePalmRejection(sample);
}

type Localize = (ko: string, en: string) => string;
const koreanOnly: Localize = (ko) => ko;

/** 설정에 켜진 동작만 사람 말로 안내한다. `localize`를 넘기면 영어 화면에서도 맞는 문구가 나온다. */
export function studioTouchGestureSteps(
  preferences: StudioTouchTapPreferences,
  localize: Localize = koreanOnly,
) {
  const hints: { fingers: 2 | 3 | 4; pinch?: boolean; label: string }[] = [];
  if (preferences.twoFinger === "pan-zoom") {
    hints.push({ fingers: 2, pinch: true, label: localize("두 손가락으로 캔버스를 이동·확대해요.", "Use two fingers to pan and zoom the canvas.") });
  }
  if (resolveStudioTouchTapAction(2, preferences) === "undo") {
    hints.push({ fingers: 2, label: localize("두 손가락으로 톡 치면 되돌려요.", "Tap with two fingers to undo.") });
  }
  const three = resolveStudioTouchTapAction(3, preferences);
  if (three === "redo") hints.push({ fingers: 3, label: localize("세 손가락으로 톡 치면 다시 해요.", "Tap with three fingers to redo.") });
  else if (three === "undo") hints.push({ fingers: 3, label: localize("세 손가락으로 톡 치면 되돌려요.", "Tap with three fingers to undo.") });
  else if (three === "toggle-ui") hints.push({ fingers: 3, label: localize("세 손가락으로 톡 치면 캔버스만 보기를 켜거나 꺼요.", "Tap with three fingers to turn Canvas only on or off.") });
  hints.push({ fingers: 4, label: localize("네 손가락으로 톡 치면 캔버스만 보기를 켜거나 꺼요.", "Tap with four fingers to turn Canvas only on or off.") });
  return hints;
}

export function studioTouchGestureHint(
  preferences: StudioTouchTapPreferences,
  localize: Localize = koreanOnly,
): string {
  return studioTouchGestureSteps(preferences, localize).map(({ label }) => label).join(" ");
}
