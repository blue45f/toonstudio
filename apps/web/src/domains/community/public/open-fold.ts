import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";

/** 접힌 칸을 펴고 그 자리로 간다. 쓰는 칸이 있으면 바로 쓸 수 있게 초점을 준다. */
export function openFold(id: string) {
  const fold = document.getElementById(id);
  if (!fold) return;
  if (fold instanceof HTMLDetailsElement) fold.open = true;
  fold.scrollIntoView?.({ behavior: preferredScrollBehavior(), block: "start" });
  const target = fold.querySelector<HTMLElement>("textarea:not([disabled])") ?? fold.querySelector<HTMLElement>("summary");
  target?.focus({ preventScroll: true });
}

/** 글을 첫 문장과 나머지로 나눈다. 그림이 없는 글에서 첫 문장을 크게 보일 때 쓴다. */
export function splitOpening(text: string, limit = 90): { readonly opening: string; readonly rest: string } {
  const trimmed = text.trim();
  const end = trimmed.search(/(?<=[.!?。…])\s|\n/u);
  if (end < 0) return trimmed.length <= limit ? { opening: trimmed, rest: "" } : { opening: "", rest: trimmed };
  return end <= limit ? { opening: trimmed.slice(0, end), rest: trimmed.slice(end).trim() } : { opening: "", rest: trimmed };
}
