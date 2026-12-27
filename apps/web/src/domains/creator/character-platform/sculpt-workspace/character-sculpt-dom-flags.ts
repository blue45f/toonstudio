import { useLayoutEffect } from "react";

let openShaperCount = 0;

/**
 * Marks `document.body` while the full-screen character shaper portal is mounted
 * so background studio chrome stays hidden without a `body:has(...)` selector.
 */
export function useCharacterShaperBodyFlag(): void {
  useLayoutEffect(() => {
    if (typeof document === "undefined") return undefined;
    openShaperCount += 1;
    document.body.setAttribute("data-character-shaper-open", "true");
    return () => {
      openShaperCount = Math.max(0, openShaperCount - 1);
      if (openShaperCount === 0) {
        document.body.removeAttribute("data-character-shaper-open");
      }
    };
  }, []);
}
