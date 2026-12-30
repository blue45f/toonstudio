import { useEffect, useState, type FocusEvent } from "react";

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

  useEffect(() => {
    if (!emblaApi || !enabled || delayMs <= 0 || reduceMotion || hovered || focused || hidden) return undefined;
    let dragging = false;
    let timer: number | undefined;
    const stop = () => {
      if (timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
    };
    const start = () => {
      stop();
      if (dragging) return;
      timer = window.setInterval(() => {
        emblaApi.scrollNext();
      }, delayMs);
    };
    const onPointerDown = () => {
      dragging = true;
      stop();
    };
    const onRelease = () => {
      dragging = false;
      start();
    };
    const onSelect = () => start();

    start();
    emblaApi.on("select", onSelect);
    emblaApi.on("pointerDown", onPointerDown);
    emblaApi.on("pointerUp", onRelease);
    emblaApi.on("settle", onRelease);
    emblaApi.on("reInit", onRelease);
    return () => {
      stop();
      emblaApi.off("select", onSelect);
      emblaApi.off("pointerDown", onPointerDown);
      emblaApi.off("pointerUp", onRelease);
      emblaApi.off("settle", onRelease);
      emblaApi.off("reInit", onRelease);
    };
  }, [delayMs, emblaApi, enabled, focused, hidden, hovered, reduceMotion]);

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
