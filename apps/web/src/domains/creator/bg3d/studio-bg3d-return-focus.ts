import type { KeyboardEvent } from "react";

const primary = ".scene-assistant__primary:enabled";
const initial = "[data-bg3d-initial-focus]:enabled";

/** 취소 버튼이 사라져도 같은 Enter가 복귀한 원고 넣기나 닫기를 누르지 않게 한다. */
export function preventStudioBg3dInsertRepeat(event: KeyboardEvent<HTMLDivElement>) {
  if (event.repeat && event.key === "Enter" && event.target instanceof HTMLButtonElement
    && event.target.matches(`${primary}, ${initial}`)) event.preventDefault();
}

export function restoreStudioBg3dInsertFocus(dialog: HTMLElement) {
  const doc = dialog.ownerDocument;
  if (!dialog.isConnected || (doc.activeElement !== doc.body && doc.activeElement !== dialog)) return;
  const target = dialog.querySelector<HTMLElement>(primary) ?? dialog.querySelector<HTMLElement>(initial);
  target?.focus({ preventScroll: true });
}

/** 편집기를 닫으면 처음 열었던 버튼을 찾는다. */
export function resolveStudioBg3dReturnFocus(
  dialog: HTMLElement | null,
): HTMLElement | null {
  if (!dialog) return null;
  const ownerDocument = dialog.ownerDocument;
  const activeElement = ownerDocument.activeElement;
  if (
    activeElement && activeElement !== ownerDocument.body
    && !dialog.contains(activeElement)
    && typeof (activeElement as HTMLElement).focus === "function"
  ) {
    // Returning null lets the shared modal owner capture the exact still-mounted launcher.
    return null;
  }

  const candidates = [...ownerDocument.querySelectorAll<HTMLButtonElement>("button:not([disabled])")]
    .filter((button) => !dialog.contains(button) && button.getClientRects().length > 0);
  const normalizedText = (button: HTMLButtonElement) =>
    button.textContent?.replace(/\s+/gu, " ").trim() ?? "";
  return candidates.find((button) =>
    button.dataset.studioBg3dLauncher === "true"
    || button.title === "3D 배경 재편집"
    || normalizedText(button) === "3D 배경"
  ) ?? candidates.find((button) =>
    button.getAttribute("aria-haspopup") === "menu"
    && normalizedText(button).startsWith("배경")
  ) ?? null;
}
