import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type PointerEvent,
  type RefObject,
} from "react";

interface CatalogInkIndicatorOptions {
  /** 현재 활성 탭/링크를 찾는 CSS 선택자 (기본: `[aria-current="page"], [aria-selected="true"]`). */
  readonly activeSelector?: string;
  /** 호버·포커스 미리보기 대상 자식 선택자 (예: `a, [role="tab"], button`). 생략하면 활성 항목만 추적한다. */
  readonly itemSelector?: string;
  /** 글자 폭에 맞춰 양옆에서 들여놓을 최대 여백(px). 0이면 요소 전체 폭에 맞춘다. */
  readonly maxInsetPx?: number;
}

export interface CatalogInkIndicatorResult {
  readonly style: CSSProperties;
  readonly onPointerMove?: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerLeave?: () => void;
  readonly onFocusCapture?: (event: FocusEvent<HTMLElement>) => void;
  readonly onBlurCapture?: (event: FocusEvent<HTMLElement>) => void;
}

interface CatalogInkStyle extends CSSProperties {
  "--ink-x"?: string;
  "--ink-w"?: string;
}

/**
 * 카탈로그 탭·요일 스트립 전용 transform 기반 슬라이딩 인디케이터 훅.
 *
 * width/left 레이아웃 애니메이션 없이 1px 기준 막대를 `translateX(--ink-x) scaleX(--ink-w)`로만
 * 이동시킨다. 첫 측정 전에는 전이를 켜지 않아 초기 점프가 없고, ResizeObserver가 없는 jsdom에서도
 * 안전하게 동작한다.
 */
export function useCatalogInkIndicator(
  containerRef: RefObject<HTMLElement | null>,
  activeKey: string | number,
  options: CatalogInkIndicatorOptions = {},
): CatalogInkIndicatorResult {
  const {
    activeSelector = '[aria-current="page"], [aria-selected="true"], [data-ink-active="true"]',
    itemSelector,
    maxInsetPx = 8,
  } = options;

  const [style, setStyle] = useState<CatalogInkStyle>({ opacity: 0 });
  const publishedStyleRef = useRef(style);
  const previewTargetRef = useRef<HTMLElement | null>(null);
  const bindingRef = useRef<{
    element: HTMLElement;
    activeKey: string | number;
    measureTarget: (target?: HTMLElement | null) => void;
    cleanup: (clearReady?: boolean) => void;
  } | null>(null);

  const publishStyle = useCallback((next: CatalogInkStyle) => {
    const previous = publishedStyleRef.current;
    if (previous["--ink-x"] === next["--ink-x"] && previous["--ink-w"] === next["--ink-w"] && previous.opacity === next.opacity) return;
    // commit 뒤의 측정·입력에서만 갱신한다. 같은 프레임의 알림은 대기 중인 상태도 다시 발행하지 않는다.
    publishedStyleRef.current = next;
    setStyle(next);
  }, []);

  const measureTarget = useCallback(
    (explicitTarget?: HTMLElement | null) => {
      const container = containerRef.current;
      if (!container) return;
      const target =
        explicitTarget ??
        previewTargetRef.current ??
        container.querySelector<HTMLElement>(activeSelector);
      if (!target || !container.contains(target)) {
        publishStyle({ ...publishedStyleRef.current, opacity: 0 });
        return;
      }
      const containerBox = container.getBoundingClientRect();
      const targetBox = target.getBoundingClientRect();
      const inset = maxInsetPx > 0 ? Math.min(maxInsetPx, targetBox.width * 0.18) : 0;
      const width = Math.max(0, targetBox.width - inset * 2);
      const offsetX = targetBox.left - containerBox.left + container.scrollLeft + inset;
      const x = `${Math.round(offsetX)}px`;
      const w = String(Math.max(1, Math.round(width)));
      const opacity = width > 0 ? 1 : 0;
      publishStyle({ "--ink-x": x, "--ink-w": w, opacity });
    },
    [activeSelector, containerRef, maxInsetPx, publishStyle],
  );

  useLayoutEffect(() => {
    const container = containerRef.current;
    const previous = bindingRef.current;
    if (previous?.element === container && previous.activeKey === activeKey && previous.measureTarget === measureTarget) return;
    // 같은 DOM의 선택 변경에는 기존 전이를 유지하고, 실제 분리 때만 준비 표식을 지운다.
    previous?.cleanup(previous.element !== container);
    bindingRef.current = null;
    if (!container) return;
    previewTargetRef.current = null;
    let disposed = false;
    let frame: number | null = null;
    let needsMeasure = false;
    const scheduleFrame = () => {
      if (disposed || frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        if (disposed) return;
        if (needsMeasure) {
          needsMeasure = false;
          measureTarget(null);
        }
        if (!container.hasAttribute("data-ink-ready")) container.setAttribute("data-ink-ready", "true");
      });
    };
    measureTarget(null);
    if (!container.hasAttribute("data-ink-ready") && typeof window !== "undefined") {
      scheduleFrame();
    }
    const handleResize = () => {
      if (disposed) return;
      // 관찰자·창 크기·폰트 완료가 이어져도 같은 프레임에는 한 번만 잰다.
      needsMeasure = true;
      scheduleFrame();
    };
    const observer =
      typeof ResizeObserver === "function"
        ? new ResizeObserver(handleResize)
        : null;
    observer?.observe(container);
    window.addEventListener("resize", handleResize);
    if (document.fonts?.status !== "loaded") {
      void document.fonts?.ready?.then(handleResize).catch(() => undefined);
    }
    const cleanup = (clearReady = true) => {
      disposed = true;
      if (frame !== null) window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", handleResize);
      if (clearReady) container.removeAttribute("data-ink-ready");
    };
    bindingRef.current = { element: container, activeKey, measureTarget, cleanup };
    // 로딩 후 붙거나 사라지는 ref를 매 commit 확인하되, 같은 바인딩은 재생성하지 않는다.
  });

  useLayoutEffect(() => () => {
    bindingRef.current?.cleanup();
    bindingRef.current = null;
  }, []);

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLElement>) => {
      if (!itemSelector || event.pointerType === "touch") return;
      const item = (event.target as Element | null)?.closest?.(itemSelector);
      if (item instanceof HTMLElement && containerRef.current?.contains(item)) {
        if (previewTargetRef.current !== item) {
          previewTargetRef.current = item;
          measureTarget(item);
        }
      }
    },
    [containerRef, itemSelector, measureTarget],
  );

  const onPointerLeave = useCallback(() => {
    const focused = itemSelector ? document.activeElement?.closest(itemSelector) : null;
    previewTargetRef.current = focused instanceof HTMLElement && containerRef.current?.contains(focused)
      ? focused
      : null;
    measureTarget(null);
  }, [containerRef, itemSelector, measureTarget]);

  const onFocusCapture = useCallback(
    (event: FocusEvent<HTMLElement>) => {
      if (!itemSelector) return;
      const item = (event.target as Element | null)?.closest?.(itemSelector);
      if (item instanceof HTMLElement && containerRef.current?.contains(item)) {
        previewTargetRef.current = item;
        measureTarget(item);
      }
    },
    [containerRef, itemSelector, measureTarget],
  );

  const onBlurCapture = useCallback(
    (event: FocusEvent<HTMLElement>) => {
      if (!itemSelector) return;
      const nextFocused = event.relatedTarget as Node | null;
      if (!nextFocused || !containerRef.current?.contains(nextFocused)) {
        previewTargetRef.current = null;
        measureTarget(null);
      }
    },
    [containerRef, itemSelector, measureTarget],
  );

  if (!itemSelector) {
    return { style };
  }

  return {
    style,
    onPointerMove,
    onPointerLeave,
    onFocusCapture,
    onBlurCapture,
  };
}
