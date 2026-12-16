import type { EditorCommandId, EditorCommandMap } from "../commands/commandPayloads";
import {
  isImeComposingEvent,
  isTextInputTarget,
  normalizeKeyboardCombo,
  normalizeShortcutString,
  type KeyboardEventLike,
} from "./normalizeCombo";

export type ShortcutScope = "global" | "canvas" | "drawing" | "dialog";

export interface ShortcutBinding<K extends EditorCommandId = EditorCommandId> {
  readonly id: string;
  readonly combo: string;
  readonly commandId: K;
  readonly payload?: EditorCommandMap[K];
  readonly scopes: readonly ShortcutScope[];
  readonly allowInTextInput?: boolean;
  readonly holdToActivate?: boolean;
  readonly description: string;
}

export const DEFAULT_STUDIO_KEYMAP: readonly ShortcutBinding[] = [
  { id: "history-undo", combo: "mod+z", commandId: "history.undo", scopes: ["global", "canvas", "drawing"], allowInTextInput: true, description: "실행 취소" },
  { id: "history-redo", combo: "mod+shift+z", commandId: "history.redo", scopes: ["global", "canvas", "drawing"], allowInTextInput: true, description: "다시 실행" },
  { id: "history-redo-win", combo: "mod+y", commandId: "history.redo", scopes: ["canvas", "drawing"], description: "다시 실행" },
  { id: "doc-save-draft", combo: "mod+s", commandId: "document.save", payload: { status: "draft", preserveEditor: true }, scopes: ["global", "canvas", "drawing"], allowInTextInput: true, description: "임시 저장" },
  { id: "palette-quick-access", combo: "mod+k", commandId: "palette.toggleQuickAccess", scopes: ["global", "canvas", "drawing"], allowInTextInput: true, description: "빠른 실행 열기" },
  { id: "tool-select", combo: "v", commandId: "tool.select", payload: { tool: "select" }, scopes: ["canvas", "drawing"], description: "선택 도구" },
  { id: "tool-draw-pen", combo: "b", commandId: "tool.select", payload: { tool: "draw", drawMode: "pen" }, scopes: ["canvas", "drawing"], description: "브러시 도구" },
  { id: "tool-draw-eraser", combo: "e", commandId: "tool.select", payload: { tool: "draw", drawMode: "eraser" }, scopes: ["canvas", "drawing"], description: "지우개 도구" },
  { id: "tool-hand-hold", combo: "space", commandId: "tool.select", payload: { tool: "hand" }, scopes: ["canvas", "drawing"], holdToActivate: true, description: "화면 손 이동(누른 동안)" },
  { id: "selection-all", combo: "mod+a", commandId: "selection.selectAll", scopes: ["canvas"], description: "전체 선택" },
  { id: "selection-copy", combo: "mod+c", commandId: "selection.copy", scopes: ["canvas"], description: "복사" },
  { id: "selection-cut", combo: "mod+x", commandId: "selection.cut", scopes: ["canvas"], description: "잘라내기" },
  { id: "selection-paste", combo: "mod+v", commandId: "selection.paste", scopes: ["canvas"], description: "붙여넣기" },
  { id: "selection-duplicate", combo: "mod+d", commandId: "selection.duplicate", scopes: ["canvas"], description: "복제" },
  { id: "selection-group", combo: "mod+g", commandId: "selection.group", scopes: ["canvas"], description: "그룹 묶기" },
  { id: "selection-ungroup", combo: "mod+shift+g", commandId: "selection.ungroup", scopes: ["canvas"], description: "그룹 풀기" },
  { id: "selection-delete", combo: "delete", commandId: "selection.delete", scopes: ["canvas"], description: "선택 삭제" },
  { id: "selection-backspace", combo: "backspace", commandId: "selection.delete", scopes: ["canvas"], description: "선택 삭제" },
  { id: "selection-deselect", combo: "escape", commandId: "selection.deselect", scopes: ["global", "canvas", "drawing", "dialog"], allowInTextInput: true, description: "선택/모달 해제" },
  { id: "pixel-marquee", combo: "m", commandId: "pixel.toggleMarquee", scopes: ["canvas", "drawing"], description: "영역 선택" },
  { id: "pixel-quick-mask", combo: "q", commandId: "pixel.toggleQuickMask", scopes: ["canvas", "drawing"], description: "빠른 마스크" },
  { id: "view-fit", combo: "mod+0", commandId: "view.fitViewport", scopes: ["global", "canvas", "drawing"], description: "화면 맞춤" },
  { id: "view-zoom-in", combo: "mod+=", commandId: "view.zoomStep", payload: { direction: "in" }, scopes: ["global", "canvas", "drawing"], description: "확대" },
  { id: "view-zoom-out", combo: "mod+-", commandId: "view.zoomStep", payload: { direction: "out" }, scopes: ["global", "canvas", "drawing"], description: "축소" },
  { id: "view-flip-h", combo: "h", commandId: "view.flipHorizontal", scopes: ["canvas", "drawing"], description: "좌우 반전 보기" },
  { id: "view-rulers", combo: "mod+r", commandId: "view.toggleRulers", scopes: ["canvas", "drawing"], description: "눈금자" },
  { id: "help-shortcuts", combo: "shift+/", commandId: "help.openShortcuts", scopes: ["canvas", "drawing"], description: "단축키 안내" },
];

export interface ShortcutMatchResult {
  readonly combo: string;
  readonly binding: ShortcutBinding;
}

export function matchShortcutBinding(
  event: KeyboardEventLike,
  activeScope: ShortcutScope,
  bindings: readonly ShortcutBinding[] = DEFAULT_STUDIO_KEYMAP,
): ShortcutMatchResult | null {
  if (isImeComposingEvent(event)) return null;
  const combo = normalizeKeyboardCombo(event);
  if (!combo) return null;
  const inTextInput = isTextInputTarget(event.target);

  for (const binding of bindings) {
    if (normalizeShortcutString(binding.combo) !== combo) continue;
    if (!binding.scopes.includes(activeScope) && !binding.scopes.includes("global")) continue;
    if (inTextInput && !binding.allowInTextInput) continue;
    return { combo, binding };
  }
  return null;
}
