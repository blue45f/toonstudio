import { useEffect, useRef, useState, type FocusEvent } from "react";

import type { UseEmblaCarouselType } from "embla-carousel-react";

export const AD_AUTOPLAY_DELAY_MS = 5200;

export interface CarouselAutoplayController {
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: () => void;
  onBlur: (event: FocusEvent<HTMLElement>) => void;
}

/**
 * 광고 캐러셀 자동 전환 타이머.
 * `prefers-reduced-motion: reduce`, 마우스 호버, 내부 포커스, 문서 비가시 상태,
 * 모바일 터치 드래그(`pointerDown`)에서는 멈추고 수동 전환 후에도 전체 지연 시간을 다시 확보한다.
 */
export function useCarouselAutoplay(
  emblaApi: UseEmblaCarouselType[1],
  enabled: boolean,
  delayMs: number = AD_AUTOPLAY_DELAY_MS,
): CarouselAutoplayController {
  const dragging = useRef(false);
  const [timerRevision, setTimerRevision] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(() =>
    typeof document !== "undefined" && document.visibilityState === "hidden",
  );
  const [reduceMotion, setReduceMotion] = useState(() =>
    typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );

  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const onVisibilityChange = () => setHidden(document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = (event: MediaQueryListEvent) => setReduceMotion(event.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  // Track pointer lifetime regardless of hover/focus/visibility pause.
  // Subscribing only while the timer runs loses pointerDown when another pause is active.
  useEffect(() => {
    if (!emblaApi || !enabled) return undefined;
    const resetDelay = () => setTimerRevision((revision) => revision + 1);
    const onPointerDown = () => {
      dragging.current = true;
      resetDelay();
    };
    const onRelease = () => {
      dragging.current = false;
      resetDelay();
    };
    emblaApi.on("select", resetDelay);
    emblaApi.on("pointerDown", onPointerDown);
    emblaApi.on("pointerUp", onRelease);
    emblaApi.on("settle", onRelease);
    emblaApi.on("reInit", onRelease);
    return () => {
      dragging.current = false;
      emblaApi.off("select", resetDelay);
      emblaApi.off("pointerDown", onPointerDown);
      emblaApi.off("pointerUp", onRelease);
      emblaApi.off("settle", onRelease);
      emblaApi.off("reInit", onRelease);
    };
  }, [emblaApi, enabled]);

  useEffect(() => {
    if (!emblaApi || !enabled || delayMs <= 0 || reduceMotion || hovered || focused || hidden || dragging.current) return undefined;
    const timer = window.setInterval(() => {
      if (!dragging.current) emblaApi.scrollNext();
    }, delayMs);
    return () => window.clearInterval(timer);
  }, [delayMs, emblaApi, enabled, focused, hidden, hovered, reduceMotion, timerRevision]);

  return {
    onMouseEnter: () => setHovered(true),
    onMouseLeave: () => setHovered(false),
    onFocus: () => setFocused(true),
    onBlur: (event) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        setFocused(false);
      }
    },
  };
}
