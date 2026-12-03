/**
 * 입력 설정(휠·손가락 제스처)의 저장 형식 이행.
 *
 * 1판 저장값에는 두 손가락 "끌기"와 "톡"이 한 값(`twoFinger`)으로 묶여 있었고, 세 손가락 톡에는
 * 다시 하기가 없었다. 2판은 끌기와 톡을 나누고 세 손가락에 다시 하기를 더한다.
 *
 * 원칙: 저장값이 있는 사용자는 이행 뒤에도 손에 익은 동작이 그대로다. 1판 기록에서 빠진 칸은
 * 그때의 실제 동작(휠=확대, 두 손가락 톡=되돌리기, 세 손가락 톡=되돌리기)으로 채운다. 1판에는
 * 두 손가락 톡 설정 칸이 없었지만 그리기 도구에서는 설정과 상관없이 늘 되돌리기였다. 새 기본값
 * (휠=이동, 세 손가락 톡=다시)은 저장값이 없는 새 사용자에게만 간다.
 */
import type {
  StudioMouseWheelAction,
  StudioTouchThreeFinger,
  StudioTouchTwoFinger,
  StudioTouchTwoFingerTap,
} from "../studio-app-settings";

export const STUDIO_APP_SETTINGS_SCHEMA_VERSION = 2 as const;

/** 1판(스키마 버전 표시가 없던 저장값)의 기본값. 빠진 칸을 이 값으로 채워 동작을 보존한다. */
export const LEGACY_STUDIO_INPUT_DEFAULTS = Object.freeze({
  wheel: "zoom",
  twoFinger: "pan-zoom",
  twoFingerTap: "undo",
  threeFinger: "undo",
} as const satisfies {
  wheel: StudioMouseWheelAction;
  twoFinger: StudioTouchTwoFinger;
  twoFingerTap: StudioTouchTwoFingerTap;
  threeFinger: StudioTouchThreeFinger;
});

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

/** 스키마 버전 표시가 없거나 2보다 작으면 1판 저장값으로 본다. */
export function isLegacyStudioAppSettingsRecord(record: Record<string, unknown>): boolean {
  const version = record.schemaVersion;
  return !(typeof version === "number" && Number.isFinite(version) && version >= STUDIO_APP_SETTINGS_SCHEMA_VERSION);
}

export function normalizeStudioWheelAction(
  value: unknown,
  legacy: boolean,
  fallback: StudioMouseWheelAction,
): StudioMouseWheelAction {
  return pick(value, WHEEL, legacy ? LEGACY_STUDIO_INPUT_DEFAULTS.wheel : fallback);
}

/**
 * 두 손가락 끌기·두 손가락 톡·세 손가락 톡을 정규화한다.
 * 1판의 `twoFinger: "undo-redo"`는 "두 손가락으로 끌어도 화면이 움직이지 않고, 톡 치면 되돌린다"였으므로
 * 끌기=없음, 톡=되돌리기로 옮긴다. 이미 톡 값을 따로 가진 기록은 그 값을 따른다.
 */
export function normalizeStudioInputGestureFields(
  touch: Record<string, unknown>,
  legacy: boolean,
  defaults: StudioInputGestureFields,
): StudioInputGestureFields {
  const base = legacy ? LEGACY_STUDIO_INPUT_DEFAULTS : defaults;
  const combinedUndo = touch.twoFinger === "undo-redo";
  return {
    twoFinger: combinedUndo ? "none" : pick(touch.twoFinger, TWO_FINGER_DRAG, base.twoFinger),
    twoFingerTap: pick(touch.twoFingerTap, TWO_FINGER_TAP, combinedUndo ? "undo" : base.twoFingerTap),
    threeFinger: pick(touch.threeFinger, THREE_FINGER_TAP, base.threeFinger),
  };
}
