/**
 * 작가가 설정에서 옮긴 키를 편집기가 아는 키로 바꿔 읽는다.
 *
 * 도구 키는 처리기가 설정에서 바로 찾지만, 실행취소·복제·묶기·합치기·화면 맞춤은 처리기가 고정 키로 찾는다.
 * 그래서 설정에 적힌 키를 누르면 그 고정 키를 누른 것으로 읽고, 작가가 옮기거나 비운 처음 키는 아무 일도 하지 않게 한다.
 */
import {
  matchStudioShortcut,
  parseStudioShortcutChord,
  type StudioShortcutActionId,
} from "../studio-app-settings";

import type { StudioShortcutSettings } from "./studio-command-shortcut";

/** 처리기가 읽는 키 입력. 바꿔 읽은 입력도 같은 모양이다. */
export type StudioKeyPress = Pick<
  KeyboardEvent,
  | "key" | "code" | "keyCode" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey"
  | "repeat" | "isComposing" | "target" | "defaultPrevented" | "preventDefault"
>;

/** 설정을 옮기면 처음 키가 비는 명령과 그 고정 키. */
const MOVABLE: Readonly<Partial<Record<StudioShortcutActionId, string>>> = {
  undo: "Mod+Z",
  redo: "Mod+Shift+Z",
  "merge-layer-down": "Mod+E",
  "duplicate-layer": "Mod+J",
  "group-layers": "Mod+G",
};

/** 설정의 키 말고도 언제나 듣는 고정 키(Home·End)가 있는 명령. */
const ALWAYS_LISTENING: Readonly<Partial<Record<StudioShortcutActionId, string>>> = {
  "fit-view": "Home",
  "actual-size-view": "End",
};

const FIXED_KEYS = { ...MOVABLE, ...ALWAYS_LISTENING };
const FIXED_KEY_ACTIONS = Object.keys(FIXED_KEYS) as StudioShortcutActionId[];

function pressedAs(event: KeyboardEvent, chord: string): StudioKeyPress {
  const parsed = parseStudioShortcutChord(chord);
  const key = parsed?.key ?? "";
  return {
    key: parsed?.shift ? key : key.length === 1 ? key.toLowerCase() : key,
    code: /^[A-Z]$/u.test(key) ? `Key${key}` : key,
    keyCode: 0,
    metaKey: parsed?.mod ?? false,
    ctrlKey: false,
    shiftKey: parsed?.shift ?? false,
    altKey: parsed?.alt ?? false,
    repeat: event.repeat,
    isComposing: event.isComposing,
    target: event.target,
    defaultPrevented: event.defaultPrevented,
    preventDefault: () => event.preventDefault(),
  };
}

export function readStudioSettingsKey(event: KeyboardEvent, shortcuts: StudioShortcutSettings): StudioKeyPress {
  // 글자를 조합하는 중에 누른 키는 처리기가 버린다.
  if (event.isComposing || event.keyCode === 229) return event;
  const pressed = (action: StudioShortcutActionId) => matchStudioShortcut(shortcuts[action] ?? "", event);
  const wanted = FIXED_KEY_ACTIONS.find(pressed);
  const freed = wanted === undefined && Object.values(MOVABLE).some((chord) => matchStudioShortcut(chord, event));
  if (wanted === undefined && !freed) return event;
  // 같은 키를 다른 동작에도 주었으면 그 동작이 먼저 받는다.
  const others = (Object.keys(shortcuts) as StudioShortcutActionId[]).filter((action) => !(action in FIXED_KEYS));
  if (others.some(pressed)) return event;
  return pressedAs(event, wanted === undefined ? "" : FIXED_KEYS[wanted] ?? "");
}
