/** 현재 지원하는 휠·손가락 입력 설정을 정규화한다. */
import type {
  StudioMouseWheelAction,
  StudioTouchThreeFinger,
  StudioTouchTwoFinger,
  StudioTouchTwoFingerTap,
} from "../studio-app-settings";

export const STUDIO_APP_SETTINGS_SCHEMA_VERSION = 2 as const;

export type StudioInputGestureFields = {
  twoFinger: StudioTouchTwoFinger;
  twoFingerTap: StudioTouchTwoFingerTap;
  threeFinger: StudioTouchThreeFinger;
};

const TWO_FINGER_DRAG = ["pan-zoom", "none"] as const;
const TWO_FINGER_TAP = ["undo", "none"] as const;
const THREE_FINGER_TAP = ["redo", "undo", "toggle-ui", "none"] as const;
const WHEEL = ["zoom", "pan", "brush-size"] as const;

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function normalizeStudioWheelAction(
  value: unknown,
  fallback: StudioMouseWheelAction,
): StudioMouseWheelAction {
  return pick(value, WHEEL, fallback);
}

/** 끌기와 톡은 독립 설정이며, 지원하지 않는 값은 현재 기본값을 따른다. */
export function normalizeStudioInputGestureFields(
  touch: Record<string, unknown>,
  defaults: StudioInputGestureFields,
): StudioInputGestureFields {
  return {
    twoFinger: pick(touch.twoFinger, TWO_FINGER_DRAG, defaults.twoFinger),
    twoFingerTap: pick(touch.twoFingerTap, TWO_FINGER_TAP, defaults.twoFingerTap),
    threeFinger: pick(touch.threeFinger, THREE_FINGER_TAP, defaults.threeFinger),
  };
}
