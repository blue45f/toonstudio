import { useLayoutEffect, useState } from "react";

/** 머리(공개 머리·작업공간 윗줄)가 비워 둔 상태 자리. */
const ANCHOR_SELECTOR = "[data-service-status-anchor]";

function visibleAnchor(): HTMLElement | null {
  for (const element of document.querySelectorAll<HTMLElement>(ANCHOR_SELECTOR)) {
    if (element.getClientRects().length > 0 || element.closest("header")?.getClientRects().length) return element;
  }
  return null;
}

/** 화면이 바뀌어 머리가 다시 그려지면 새 자리를 찾는다. */
export function useServiceStatusAnchor(active: boolean, routeKey: string): HTMLElement | null {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!active || typeof document === "undefined") {
      setAnchor(null);
      return undefined;
    }
    const sync = () => {
      const next = visibleAnchor();
      setAnchor((current) => (current === next ? current : next));
    };
    sync();
    const observer = typeof MutationObserver === "function" ? new MutationObserver(sync) : null;
    observer?.observe(document.body, { childList: true, subtree: true });
    return () => observer?.disconnect();
  }, [active, routeKey]);
  return anchor;
}
