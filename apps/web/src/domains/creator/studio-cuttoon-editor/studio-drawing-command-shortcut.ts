import { defaultStudioShortcuts, normalizeStudioShortcutChordKey, type StudioShortcutActionId } from "../studio-app-settings";

const defaults = defaultStudioShortcuts();
export type DrawingCommandSettings = {
  readonly shortcuts: Partial<Record<StudioShortcutActionId, string>>;
  readonly general?: { readonly confirmBeforeClearLayer: boolean };
};

/**
 * 키캡 표기를 한 곳에서 만든다(사용자가 바꾼 키 반영). 기존 디스패처와 같은 설정·키 정규화를 써서
 * 미지정 단축키를 안내하지 않는다.
 * - `display`: 툴팁 키캡에 보일 글자(예 "B", "Ctrl/⌘+Z"). 이름 뒤에 " · B"로 붙이지 않는다.
 * - `title`: 예전 호출부 호환용 "이름 · 키" 문자열(버튼 `title` 속성으로는 쓰지 않는다).
 */
export function drawingCommandShortcut(settings: DrawingCommandSettings | undefined, id: StudioShortcutActionId, label: string) {
  const chord = normalizeStudioShortcutChordKey(settings?.shortcuts[id] ?? defaults[id]);
  if (!chord) return { label, title: label };
  const mod = chord.startsWith("Mod+");
  const display = mod ? chord.replace("Mod+", "Ctrl/⌘+") : chord;
  return {
    label,
    display,
    title: label + " · " + display,
    "aria-keyshortcuts": mod ? chord.replace("Mod+", "Control+") + " " + chord.replace("Mod+", "Meta+") : chord,
    keycap: chord.length === 1 ? chord : undefined,
  };
}
