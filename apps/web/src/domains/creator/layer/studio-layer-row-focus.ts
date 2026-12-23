/**
 * 고른 줄이 사라진 뒤(그룹 해제·삭제·선택 해제) 초점을 남은 맨 윗줄에 둔다.
 * 검색 칸에 두면 바로 누른 ⌘Z가 글자 되돌리기로 가서 방금 한 일이 되돌아가지 않는다.
 * 줄이 하나도 없으면 새 레이어 단추로 간다.
 */
export function focusTopStudioLayerRow(rows: ReadonlyMap<string, HTMLElement>): void {
  let top: HTMLElement | null = null;
  for (const row of rows.values()) {
    if (!row.isConnected) continue;
    if (!top || top.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_PRECEDING) top = row;
  }
  (top ?? document.querySelector<HTMLElement>('[data-studio-layer-quick-create="true"]'))?.focus();
}

/**
 * 묶거나 지우면 초점이 있던 줄이나 단추가 사라지거나 꺼진다. 그때만 방금 묶은 줄로, 없으면 맨 윗줄로 초점을 옮긴다.
 */
export function keepStudioLayerRowFocus(rows: ReadonlyMap<string, HTMLElement>): void {
  globalThis.requestAnimationFrame?.(() => {
    const active = document.activeElement;
    if (active && active !== document.body && !active.matches(":disabled")) return;
    const grouped = document.querySelector<HTMLElement>('[data-studio-layer-group-selection="all"] [role="treeitem"]');
    if (grouped) grouped.focus();
    else focusTopStudioLayerRow(rows);
  });
}
