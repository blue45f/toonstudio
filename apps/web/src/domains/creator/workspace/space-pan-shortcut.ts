const STUDIO_SPACE_PAN_INTERACTIVE_SELECTOR = [
  "a[href]",
  "button",
  // 슬라이더는 스페이스를 쓰지 않는다. 크기를 바꾼 뒤 바로 화면을 옮길 수 있게 둔다.
  "input:not([type='range'])",
  "select",
  "summary",
  "textarea",
  "[contenteditable]:not([contenteditable='false'])",
  "[role='button']",
  "[role='checkbox']",
  "[role='combobox']",
  "[role='listbox']",
  "[role='menuitem']",
  "[role='menuitemcheckbox']",
  "[role='menuitemradio']",
  "[role='option']",
  "[role='radio']",
  "[role='searchbox']",
  "[role='slider']",
  "[role='spinbutton']",
  "[role='switch']",
  "[role='tab']",
  "[role='textbox']",
  "[role='tree']",
  "[role='treeitem']",
].join(",");

/** Modal dialogs and shortcut boundaries own their keys; the canvas behind them must not pan. */
const STUDIO_SPACE_PAN_BLOCKING_SCOPE_SELECTOR = "[aria-modal='true'],[data-studio-shortcut-boundary='true']";

/**
 * Space pans the canvas only from canvas/background focus. Native controls must keep their
 * browser activation behavior; preventing Space on a focused button makes it look keyboard-dead.
 * Inside a modal or shortcut boundary Space keeps its native meaning too (for example scrolling a
 * focused preview region), and the hidden canvas must not arm space-pan behind the dialog.
 */
export function shouldStartStudioSpacePan(input: {
  readonly code: string;
  readonly editing: boolean;
  readonly isSpacePressed: boolean;
  readonly target: EventTarget | null;
}): boolean {
  if (input.code !== "Space" || input.editing || input.isSpacePressed) return false;
  const candidate = input.target as { closest?: (selector: string) => Element | null } | null;
  return !candidate?.closest?.(STUDIO_SPACE_PAN_INTERACTIVE_SELECTOR)
    && !candidate?.closest?.(STUDIO_SPACE_PAN_BLOCKING_SCOPE_SELECTOR);
}
