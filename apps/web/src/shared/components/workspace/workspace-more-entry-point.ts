/** 더 많은 일을 여는 단추. 머리의 ⋯가 있으면 그것, 폰에서는 아래 탭의 '더보기'. 창을 닫으면 여기로 돌아온다. */
export function workspaceMoreEntry(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".workspace-more-trigger")
    ?? document.querySelector<HTMLElement>("[data-workspace-menu-trigger]");
}

/** 새 단추가 그려질 시간. 그 사이 다른 곳으로 옮긴 초점은 빼앗지 않는다. */
const ENTRY_SETTLE_MS = 150;

/** 누른 단추가 화면에서 사라졌을 때만, 대신 생긴 단추로 초점을 옮긴다. */
export function focusWorkspaceMoreEntry(): void {
  window.setTimeout(() => {
    const focused = document.activeElement;
    if (focused === null || focused === document.body) workspaceMoreEntry()?.focus({ preventScroll: true });
  }, ENTRY_SETTLE_MS);
}
