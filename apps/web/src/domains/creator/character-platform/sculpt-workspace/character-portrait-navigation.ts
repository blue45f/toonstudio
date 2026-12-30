import type { KeyboardEvent } from "react";

import { isChoseongQuery, matchesHangulText } from "@/shared/lib/hangul";

export function characterNameMatches(name: string, query: string) {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const target = name.normalize("NFKC").toLowerCase();
  // NFKC가 호환 자모를 바꾸기 전에 초성 입력만 구분한다. 완성한 이름은 그대로 찾는다.
  if (isChoseongQuery(trimmed)) return matchesHangulText(target, trimmed);
  return target.includes(trimmed.normalize("NFKC").toLowerCase());
}

/** 실제 열 수에 맞춰 초점만 옮긴다. 모델은 Enter나 Space로 확인할 때 불러온다. */
export function movePortraitFocus(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing
    || !["Home", "End", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
  const current = event.currentTarget;
  const list = current.closest(".character-library__list");
  if (!list) return;
  const buttons = Array.from(list.querySelectorAll<HTMLButtonElement>("button:enabled"));
  const index = buttons.indexOf(current);
  if (index < 0) return;
  const columns = Number(getComputedStyle(list).getPropertyValue("--character-portrait-columns"))
    || (list.closest('[data-character-library-view="grid"]') ? 2 : 1);
  event.preventDefault();
  if ((event.key === "ArrowUp" && index < columns)
    || (event.key === "ArrowDown" && Math.floor(index / columns) === Math.floor((buttons.length - 1) / columns))) return;
  const offset = event.key === "ArrowUp" ? -columns : event.key === "ArrowDown" ? columns
    : event.key === "ArrowLeft" ? -1 : 1;
  const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1 : index + offset;
  const button = buttons[Math.min(buttons.length - 1, Math.max(0, next))];
  button?.focus({ preventScroll: true });
  button?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
}
