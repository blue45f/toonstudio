/**
 * 셰이퍼 무대(부모 요소) 안에서 WebGL 캔버스가 그려지는 사각형을 잰다. 구도 가이드와 같은 방식으로
 * 캔버스 교체 · 크기 변경을 따라간다.
 */
import { useLayoutEffect, useState } from "react";

import type { RefObject } from "react";

export interface BackplateSurfaceRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

function same(left: BackplateSurfaceRect | null, right: BackplateSurfaceRect): boolean {
  return left !== null && Math.abs(left.x - right.x) < 0.25 && Math.abs(left.y - right.y) < 0.25
    && Math.abs(left.width - right.width) < 0.25 && Math.abs(left.height - right.height) < 0.25;
}

export function useBackplateSurface(rootRef: RefObject<HTMLElement | null>): BackplateSurfaceRect | null {
  const [surface, setSurface] = useState<BackplateSurfaceRect | null>(null);
  useLayoutEffect(() => {
    const host = rootRef.current?.parentElement;
    if (!host) return;
    let observed: HTMLCanvasElement | null = null;
    let resize: ResizeObserver | null = null;
    const update = () => {
      const canvas = host.querySelector<HTMLCanvasElement>("canvas:not([data-character-backplate-canvas])");
      if (!canvas) return;
      if (observed !== canvas) {
        if (observed) resize?.unobserve(observed);
        observed = canvas;
        resize?.observe(canvas);
      }
      const hostBounds = host.getBoundingClientRect();
      const bounds = canvas.getBoundingClientRect();
      const next = { x: bounds.left - hostBounds.left, y: bounds.top - hostBounds.top, width: bounds.width, height: bounds.height };
      if (next.width > 0 && next.height > 0) setSurface((current) => same(current, next) ? current : next);
    };
    if (typeof ResizeObserver === "function") {
      resize = new ResizeObserver(update);
      resize.observe(host);
    }
    const mutations = typeof MutationObserver === "function" ? new MutationObserver(update) : null;
    mutations?.observe(host, { childList: true, subtree: true });
    window.addEventListener("resize", update);
    update();
    const frame = typeof requestAnimationFrame === "function" ? requestAnimationFrame(update) : null;
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("resize", update);
      mutations?.disconnect();
      resize?.disconnect();
    };
  }, [rootRef]);
  return surface;
}
