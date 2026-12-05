import { useEffect, type RefObject } from "react";

const DEFAULT_EPSILON_PX = 1;
const DEFAULT_SELECTOR = "button, a[href], summary";

export interface SyncScrollClippedOptions {
  readonly axis: "x" | "y";
  readonly mode?: "partial" | "outside";
  readonly attribute?: string;
  readonly selector?: string;
  readonly epsilonPx?: number;
}

/**
 * 스크롤 컨테이너 바깥으로 잘린(또는 벗어난) 인터랙티브 컨트롤에 데이터 속성을 동기화한다.
 * `visibility: hidden`과 함께 사용하면 레이아웃·스크롤 치수(`scrollWidth`/`scrollHeight`)는
 * 그대로 유지하면서, 클립 경계 너머의 컨트롤이 인접 툴바·푸터와 겹쳐 보이는 문제를 없앤다.
 */
export function syncScrollClippedControls(
  container: HTMLElement | null,
  options: SyncScrollClippedOptions,
): void {
  if (!container) return;
  const containerRect = container.getBoundingClientRect();
  const dimension = options.axis === "x" ? containerRect.width : containerRect.height;
  if (dimension <= 0) return;

  const attribute = options.attribute ?? "data-studio-scroll-clipped";
  const selector = options.selector ?? DEFAULT_SELECTOR;
  const mode = options.mode ?? "partial";
  const epsilon = options.epsilonPx ?? DEFAULT_EPSILON_PX;

  for (const node of container.querySelectorAll<HTMLElement>(selector)) {
    const rect = node.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      node.removeAttribute(attribute);
      continue;
    }
    const start = options.axis === "x" ? rect.left : rect.top;
    const end = options.axis === "x" ? rect.right : rect.bottom;
    const boundStart = options.axis === "x" ? containerRect.left : containerRect.top;
    const boundEnd = options.axis === "x" ? containerRect.right : containerRect.bottom;
    const clipped = mode === "outside"
      ? end <= boundStart + epsilon || start >= boundEnd - epsilon
      : start < boundStart - epsilon || end > boundEnd + epsilon;

    if (clipped) {
      if (node.getAttribute(attribute) !== "true") node.setAttribute(attribute, "true");
    } else if (node.hasAttribute(attribute)) {
      node.removeAttribute(attribute);
    }
  }
}

export function useScrollClippedControls(
  ref: RefObject<HTMLElement | null>,
  options: SyncScrollClippedOptions,
): void {
  const { axis, mode, attribute, selector, epsilonPx } = options;
  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    let frame = 0;
    const run = () => {
      frame = 0;
      syncScrollClippedControls(container, { axis, mode, attribute, selector, epsilonPx });
    };
    const schedule = () => {
      if (frame !== 0) return;
      if (typeof requestAnimationFrame === "function") {
        frame = requestAnimationFrame(run);
        return;
      }
      run();
    };
    run();
    container.addEventListener("scroll", schedule, { passive: true });
    const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    resizeObserver?.observe(container);
    const mutationObserver = typeof MutationObserver === "function" ? new MutationObserver(schedule) : null;
    mutationObserver?.observe(container, { childList: true, subtree: true });
    return () => {
      if (frame !== 0 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
      container.removeEventListener("scroll", schedule);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [ref, axis, mode, attribute, selector, epsilonPx]);
}
