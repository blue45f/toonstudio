import { useEffect, useState, useSyncExternalStore } from "react";

import { STUDIO_CANVAS_WIDTH } from "../canvas/studio-canvas-constants";

/**
 * 고른 크기의 그림이 나오는 배율. 원고는 폭 720 좌표로 그리므로 작품을 만들 때 고른 너비로 키우고,
 * 편집기에서 폭을 따로 정한 페이지는 그 폭 그대로 내보낸다. 크기를 고른 적이 없으면 null이다.
 */
export function studioChosenSizeScale(workWidth: number | null | undefined, canvasWidth: number): number | null {
  if (canvasWidth !== STUDIO_CANVAS_WIDTH) return 1;
  return typeof workWidth === "number" && Number.isSafeInteger(workWidth) && workWidth > 0 ? workWidth / canvasWidth : null;
}

/** 지금 열려 있는 편집기의 작품 너비. 내보내기 창과 크기 칸이 함께 읽는다. */
let openWorkWidth: number | null = null;
const listeners = new Set<() => void>();

function announce(width: number | null): void {
  openWorkWidth = width;
  for (const notify of listeners) notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useStudioWorkWidth(): number | null {
  return useSyncExternalStore(subscribe, () => openWorkWidth, () => null);
}

/** 내보내기 배율. 배율을 고르기 전에는 고른 크기로, 크기를 고른 적이 없는 원고는 2배로 나간다. */
export function useStudioExportScale(workWidth: number | null, canvasWidth: number): readonly [number, (scale: number | null) => void] {
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => {
    announce(workWidth);
    return () => announce(null);
  }, [workWidth]);
  return [picked ?? studioChosenSizeScale(workWidth, canvasWidth) ?? 2, setPicked];
}
