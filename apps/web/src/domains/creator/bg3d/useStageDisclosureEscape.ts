import { useLayoutEffect, type RefObject } from "react";

/** Keep details semantics and let a nested React control consume Escape before the disclosure folds. */
export function useStageDisclosureEscape(
  summary: RefObject<HTMLElement | null>,
  expanded: boolean,
  fold: () => void,
) {
  useLayoutEffect(() => {
    const panel = summary.current?.closest("details");
    if (!panel || !expanded) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing || !panel?.open
        || !(event.target instanceof Node) || !panel.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      fold();
    }
    // Bubble at the document, after React's delegated handlers on the root.
    panel.ownerDocument.addEventListener("keydown", onKeyDown);
    return () => panel.ownerDocument.removeEventListener("keydown", onKeyDown);
  }, [summary, expanded, fold]);
}
