import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";

/** 닫혀 있는 동안 자리를 차지하지 않는 접기. 머리의 더보기에서 연다. */
export const TUCKED_FOLD = "scroll-mt-24 [&:not([open])]:hidden";

/** 더보기에서 고른 접기를 열고 초점을 옮긴다. 접으면 초점은 더보기 단추로 돌아간다. */
export function openTuckedFold(id: string) {
  const fold = document.getElementById(id);
  if (!(fold instanceof HTMLDetailsElement)) return;
  fold.open = true;
  const onToggle = () => {
    if (fold.open) return;
    fold.removeEventListener("toggle", onToggle);
    const focused = document.activeElement;
    if (focused === null || focused === document.body || fold.contains(focused)) {
      document.querySelector<HTMLElement>(".scene-head__more")?.focus();
    }
  };
  fold.addEventListener("toggle", onToggle);
  requestAnimationFrame(() => {
    fold.scrollIntoView?.({ behavior: preferredScrollBehavior(), block: "nearest" });
    fold.querySelector("summary")?.focus({ preventScroll: true });
  });
}
