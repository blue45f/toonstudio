import { useCallback, useEffect, useState } from "react";

/**
 * 판 너비를 잰다(ResizeObserver). 화면 폭이 아니라 판이 놓인 자리의 폭으로 배치를 고른다.
 * 재기 전(서버 렌더·시험 환경)에는 fallback 으로 그린다.
 */
export function useElementWidth(fallback: number): { readonly ref: (node: Element | null) => void; readonly width: number } {
  const [node, setNode] = useState<Element | null>(null);
  const [width, setWidth] = useState(0);
  const ref = useCallback((next: Element | null) => setNode(next), []);

  useEffect(() => {
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry?.contentRect.width ?? 0);
      setWidth((current) => (current === next ? current : next));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  return { ref, width: width > 0 ? width : fallback };
}
