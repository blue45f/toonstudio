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
  cachedNodes?: readonly HTMLElement[],
): void {
  if (!container) return;
  if (container.closest("[inert], [aria-hidden='true']")) return;
  const attribute = options.attribute ?? "data-studio-scroll-clipped";
  const selector = options.selector ?? DEFAULT_SELECTOR;
  const epsilon = options.epsilonPx ?? DEFAULT_EPSILON_PX;
  const nodes = cachedNodes ?? Array.from(container.querySelectorAll<HTMLElement>(selector));
  if (nodes.length === 0) return;

  // 실제 DOM 크기가 있는 환경에서 해당 축에 넘침이 없으면 개별 getBoundingClientRect 측정을 생략한다.
  if (options.axis === "x") {
    if (container.clientWidth > 0 && container.scrollWidth > 0 && container.scrollWidth <= container.clientWidth + epsilon) {
      for (const node of nodes) {
        if (node.hasAttribute(attribute)) node.removeAttribute(attribute);
      }
      return;
    }
  } else if (container.clientHeight > 0 && container.scrollHeight > 0 && container.scrollHeight <= container.clientHeight + epsilon) {
    for (const node of nodes) {
      if (node.hasAttribute(attribute)) node.removeAttribute(attribute);
    }
    return;
  }

  const containerRect = container.getBoundingClientRect();
  const dimension = options.axis === "x" ? containerRect.width : containerRect.height;
  if (dimension <= 0) return;

  const mode = options.mode ?? "partial";
  const boundStart = options.axis === "x" ? containerRect.left : containerRect.top;
  const boundEnd = options.axis === "x" ? containerRect.right : containerRect.bottom;

  // 2패스(전체 읽기 → 전체 쓰기)로 루프 안 강제 동기 리플로 연쇄를 차단한다.
  const rects = new Array<DOMRect>(nodes.length);
  for (let index = 0; index < nodes.length; index += 1) {
    rects[index] = nodes[index]!.getBoundingClientRect();
  }

  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index]!;
    const rect = rects[index]!;
    if (rect.width <= 0 || rect.height <= 0) {
      if (node.hasAttribute(attribute)) node.removeAttribute(attribute);
      continue;
    }
    const start = options.axis === "x" ? rect.left : rect.top;
    const end = options.axis === "x" ? rect.right : rect.bottom;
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
    let nodesDirty = true;
    let cachedNodes: HTMLElement[] = [];
    const effectiveSelector = selector ?? DEFAULT_SELECTOR;
    const run = () => {
      frame = 0;
      if (nodesDirty) {
        nodesDirty = false;
        cachedNodes = Array.from(container.querySelectorAll<HTMLElement>(effectiveSelector));
      }
      syncScrollClippedControls(container, { axis, mode, attribute, selector, epsilonPx }, cachedNodes);
    };
    const schedule = () => {
      if (frame !== 0) return;
      if (typeof requestAnimationFrame === "function") {
        frame = requestAnimationFrame(run);
        return;
      }
      run();
    };
    schedule();
    container.addEventListener("scroll", schedule, { passive: true });
    const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
    resizeObserver?.observe(container);
    const mutationObserver = typeof MutationObserver === "function"
      ? new MutationObserver(() => {
          nodesDirty = true;
          schedule();
        })
      : null;
    mutationObserver?.observe(container, { childList: true, subtree: true });
    return () => {
      if (frame !== 0 && typeof cancelAnimationFrame === "function") cancelAnimationFrame(frame);
      container.removeEventListener("scroll", schedule);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [ref, axis, mode, attribute, selector, epsilonPx]);
}
