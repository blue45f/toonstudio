import { defaultStudioShortcuts, type StudioAppSettings, type StudioShortcutActionId } from "../studio-app-settings";

/** 편집기에 고정 키로만 있는 동작과 그 키. */
const FIXED_KEYS = {
  "zoom-in": { key: "=", code: "Equal" },
  "zoom-out": { key: "-", code: "Minus" },
  "opacity-up": { key: "]", code: "BracketRight", altKey: true },
  "opacity-down": { key: "[", code: "BracketLeft", altKey: true },
} as const;

/** 고른 동작 하나에만 주는 키. 편집기의 고정 키와 겹치지 않는다. */
const ONLY_KEY = "F24";

const NO_SHORTCUTS = Object.fromEntries(
  Object.keys(defaultStudioShortcuts()).map((action) => [action, ""]),
) as StudioAppSettings["shortcuts"];

/**
 * 보조 기기의 단추처럼 동작을 이미 알고 있는 누름을 단축키 처리기에 넘길 모양으로 만든다.
 *
 * 처리기를 그대로 거치므로 잠금·원고 상태에 따른 처리와 알림이 키보드와 같다. 작가가 키를 바꾸거나 비웠어도 그 동작이 실행된다.
 */
export function studioActionKeyPress(
  action: StudioShortcutActionId | keyof typeof FIXED_KEYS,
): { readonly press: KeyboardEvent; readonly shortcuts: StudioAppSettings["shortcuts"] } {
  if (action in FIXED_KEYS) {
    return { press: new KeyboardEvent("keydown", FIXED_KEYS[action as keyof typeof FIXED_KEYS]), shortcuts: NO_SHORTCUTS };
  }
  return {
    press: new KeyboardEvent("keydown", { key: ONLY_KEY, code: ONLY_KEY, cancelable: true }),
    shortcuts: { ...NO_SHORTCUTS, [action]: ONLY_KEY },
  };
}
