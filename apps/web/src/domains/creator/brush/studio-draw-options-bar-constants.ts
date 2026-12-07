/**
 * StudioDrawOptionsBar — 아이콘 버튼 스타일, 힌트 변형, 안정화 프리셋(상수).
 *
 * 컴포넌트 파일에서 상수를 함께 내보내면 빠른 새로고침이 깨져 `studio-draw-options-bar-parts.tsx` 에서 분리했다.
 */

import { useEffect, useState, type RefObject } from "react";

import { cn } from "@/shared/lib/utils";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import {
  STUDIO_BRUSH_OPACITY_CHIPS,
  STUDIO_BRUSH_SIZE_CHIPS,
} from "../studio-brush";

export interface StudioDrawDockFrame {
  readonly center: number;
  readonly width: number;
}

/**
 * 도킹 상태의 그리기 옵션 바 높이를 CSS 변수로 공유하고, 캔버스 뷰포트 중앙/너비에 맞춰 정렬한다.
 */
export function useStudioDrawDockFrame(
  rootRef: RefObject<HTMLDivElement | null>,
  docked: boolean,
): StudioDrawDockFrame | null {
  const [canvasDockFrame, setCanvasDockFrame] = useState<StudioDrawDockFrame | null>(null);

  useEffect(() => {
    if (!docked) return;
    const dockRoot = rootRef.current;
    if (!dockRoot || typeof document === "undefined") return;
    const editor =
      dockRoot.closest<HTMLElement>('[data-studio-editor="true"]') ?? document.documentElement;
    function publishHeight() {
      const height = Math.ceil(dockRoot!.getBoundingClientRect().height);
      if (height > 0) editor.style.setProperty("--studio-draw-options-height", `${height}px`);
    }
    publishHeight();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(publishHeight);
    observer?.observe(dockRoot);
    return () => {
      observer?.disconnect();
      editor.style.removeProperty("--studio-draw-options-height");
    };
  }, [docked, rootRef]);

  useEffect(() => {
    if (!docked) return;
    const root = rootRef.current;
    if (!root) return;
    const editor = root.closest<HTMLElement>('[data-studio-editor="true"]');
    const measuredCanvasViewport = editor?.querySelector<HTMLElement>("[data-studio-canvas-viewport]");
    if (!measuredCanvasViewport) return;

    function measureCanvasFrame() {
      const rect = measuredCanvasViewport!.getBoundingClientRect();
      const viewportWidth = Math.max(
        0,
        globalThis.innerWidth || document.documentElement.clientWidth,
      );
      const screenWidth = Math.max(0, viewportWidth - 24);
      const minimumWidth = Math.min(320, screenWidth);
      const width = Math.min(Math.max(rect.width - 24, minimumWidth), screenWidth, 1536);
      const half = width / 2;
      const center = Math.min(
        Math.max(rect.left + rect.width / 2, 12 + half),
        viewportWidth - 12 - half,
      );
      setCanvasDockFrame((current) =>
        current && Math.abs(current.center - center) < 0.5 && Math.abs(current.width - width) < 0.5
          ? current
          : { center, width },
      );
    }

    measureCanvasFrame();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measureCanvasFrame);
    observer?.observe(measuredCanvasViewport);
    globalThis.addEventListener("resize", measureCanvasFrame);
    return () => {
      observer?.disconnect();
      globalThis.removeEventListener("resize", measureCanvasFrame);
    };
  }, [docked, rootRef]);

  return canvasDockFrame;
}

export const iconBtn = cn(
  "grid min-h-11 min-w-11 shrink-0 place-items-center rounded-lg border active:scale-[0.98] transition-colors duration-150 motion-reduce:transition-none",
  STUDIO_FOCUS_RING
);

export const BRUSH_SIZE_HINT_VARIANT = {
  xs: "preset-xs",
  s: "preset-s",
  m: "preset-m",
  l: "preset-l",
  xl: "preset-xl",
  xxl: "preset-xxl",
} as const satisfies Record<(typeof STUDIO_BRUSH_SIZE_CHIPS)[number]["id"], string>;

export const BRUSH_OPACITY_HINT_VARIANT = {
  o20: "preset-20",
  o40: "preset-40",
  o60: "preset-60",
  o80: "preset-80",
  o100: "preset-100",
} as const satisfies Record<(typeof STUDIO_BRUSH_OPACITY_CHIPS)[number]["id"], string>;

export const STUDIO_STABILIZER_STRENGTH_PRESETS = [
  { value: 0, label: "끔", description: "입력 지연 없이 원본 제스처를 그대로 사용해요.", previewVariant: "standard" },
  { value: 2, label: "스케치", description: "빠른 러프와 짧은 선을 가볍게 안정화해요.", previewVariant: "standard" },
  { value: 5, label: "선화", description: "일반적인 캐릭터 선화에 균형 잡힌 보정을 적용해요.", previewVariant: "adaptive" },
  { value: 8, label: "정밀", description: "긴 곡선과 장식선을 강하게 안정화해요.", previewVariant: "precision" },
] as const;

