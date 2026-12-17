import type { KeyboardEvent } from "react";

/**
 * 탭·라디오처럼 "하나만 선택"되는 버튼 묶음의 WAI-ARIA 키보드 패턴.
 * ←/→/↑/↓/Home/End로 다음 항목을 고르고 포커스도 함께 옮긴다(자동 선택).
 * 호출 쪽은 선택된 항목만 tabIndex 0, 나머지는 -1로 둬 Tab 진입점을 하나로 만든다.
 */
export function handleRovingSelectionKeyDown(
  event: KeyboardEvent<HTMLButtonElement>,
  containerSelector: string,
  itemSelector: string,
): void {
  if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].includes(event.key)) return;
  const container = event.currentTarget.closest(containerSelector);
  if (!container) return;
  const items = Array.from(container.querySelectorAll<HTMLButtonElement>(itemSelector)).filter(
    (item) => item.closest(containerSelector) === container && !item.disabled,
  );
  const current = items.indexOf(event.currentTarget);
  if (current < 0 || items.length === 0) return;
  event.preventDefault();
  const next =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? items.length - 1
        : event.key === "ArrowRight" || event.key === "ArrowDown"
          ? (current + 1) % items.length
          : (current - 1 + items.length) % items.length;
  items[next]?.focus();
  items[next]?.click();
}

export function handleTabListKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
  handleRovingSelectionKeyDown(event, '[role="tablist"]', '[role="tab"]');
}

export function handleRadioGroupKeyDown(event: KeyboardEvent<HTMLButtonElement>): void {
  handleRovingSelectionKeyDown(event, '[role="radiogroup"]', '[role="radio"]');
}
