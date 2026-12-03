import { useLayoutEffect, useRef, type RefObject } from "react";

import { fitStudioViewToWidth } from "../studio-view-controls";

interface StudioCanvasAutoScaleOptions {
  readonly wrapRef: RefObject<HTMLDivElement | null>;
  readonly documentWidth: number;
  readonly maximumScale: number;
  readonly setScale: (scale: number) => void;
}

/** 실제 뷰포트의 표시 수명에서만 유효한 폭을 원고 배율에 반영한다. */
export function useStudioCanvasAutoScale({
  wrapRef,
  documentWidth,
  maximumScale,
  setScale,
}: StudioCanvasAutoScaleOptions): void {
  const documentWidthRef = useRef(documentWidth);
  useLayoutEffect(() => {
    documentWidthRef.current = documentWidth;
  }, [documentWidth]);

  useLayoutEffect(() => {
    const node = wrapRef.current;
    if (!node) return undefined;
    let active = true;
    let previousWidth = 0;
    let previousDocumentWidth = 0;
    const measure = (): void => {
      if (!active || !node.isConnected || wrapRef.current !== node) return;
      const width = node.clientWidth;
      const currentDocumentWidth = documentWidthRef.current;
      // 안내 배너가 높이만 바꿔도 ResizeObserver가 호출된다. 사용자가 고른 배율을 보존한다.
      if (width === previousWidth && currentDocumentWidth === previousDocumentWidth) return;
      previousWidth = width;
      previousDocumentWidth = currentDocumentWidth;
      // Suspense 가림이나 아직 배치되지 않은 0폭으로 정상 배율을 덮어쓰지 않는다.
      if (!Number.isFinite(width) || width <= 0
        || !Number.isFinite(currentDocumentWidth) || currentDocumentWidth <= 0) return;
      // 너비 맞춤 공용 헬퍼를 쓴다 — 페이스트보드·윤곽선용 24px 여백이 양쪽에 들어가
      // 페이지가 뷰포트 가장자리에 딱 붙어 윤곽선이 잘리는 일이 없다.
      setScale(fitStudioViewToWidth(width, currentDocumentWidth, maximumScale));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    globalThis.addEventListener("resize", measure);
    return () => {
      active = false;
      observer?.disconnect();
      globalThis.removeEventListener("resize", measure);
    };
  }, [maximumScale, setScale, wrapRef]);
}
