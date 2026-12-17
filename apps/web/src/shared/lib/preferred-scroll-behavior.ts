/**
 * 움직임 줄이기(prefers-reduced-motion)를 존중하는 스크롤 동작.
 *
 * 전역 CSS의 `scroll-behavior: auto !important`는 JS가 명시한
 * `behavior: "smooth"`를 덮지 못하므로, 스크롤을 일으키는 코드는
 * 이 헬퍼를 거쳐야 한다.
 */
export function preferredScrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "auto";
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ? "auto"
    : "smooth";
}
