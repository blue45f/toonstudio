import { useCallback, useLayoutEffect, useRef, useState, type SetStateAction } from "react";

import type { StudioMobileSheet } from "../../StudioMobileEditingDock";

export function useStudioMobileSheetTransition(scope: string) {
  const [mobileSheet, setSheet] = useState<StudioMobileSheet>(null);
  const intent = useRef(0);
  const cancelPendingMobileSheet = useCallback(() => { intent.current += 1; }, []);
  useLayoutEffect(() => cancelPendingMobileSheet, [scope, cancelPendingMobileSheet]);

  const setMobileSheet = useCallback((next: SetStateAction<StudioMobileSheet>) => {
    cancelPendingMobileSheet();
    setSheet(next);
  }, [cancelPendingMobileSheet]);

  const scheduleMobileSheet = useCallback((next: NonNullable<StudioMobileSheet>, beforeOpen: () => void) => {
    const ticket = ++intent.current;
    const openIfCurrent = () => {
      if (intent.current !== ticket) return;
      beforeOpen();
      setMobileSheet(next);
    };
    // Allow the inspector tab layout to settle, without restoring a superseded modal.
    if (typeof globalThis.requestAnimationFrame === "function") {
      globalThis.requestAnimationFrame(() => {
        if (intent.current === ticket) globalThis.requestAnimationFrame(openIfCurrent);
      });
    } else {
      globalThis.setTimeout(openIfCurrent, 0);
    }
  }, [setMobileSheet]);

  return { mobileSheet, setMobileSheet, scheduleMobileSheet, cancelPendingMobileSheet };
}
