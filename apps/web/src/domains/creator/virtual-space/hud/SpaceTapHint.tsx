import { useEffect } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const AUTO_DISMISS_MS = 4500;

/** 첫 진입 이동 안내 알약: 한 번 걷거나 누르거나 4.5초가 지나면 자연스럽게 사라진다. */
export function SpaceTapHint({ moved, onDone }: { readonly moved: boolean; readonly onDone: () => void }) {
  const bt = useBilingual("SpaceTapHint");
  useEffect(() => {
    if (moved) onDone();
  }, [moved, onDone]);
  useEffect(() => {
    const timer = window.setTimeout(onDone, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [onDone]);
  return (
    <button
      type="button"
      className="space-tap-hint"
      data-space-interactive="true"
      onClick={onDone}
      aria-label={bt("바닥을 눌러 이동하고 방향키도 쓸 수 있어요. 누르면 닫혀요", "Click floor to walk or use arrow keys. Tap to close")}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden focusable="false">
        <circle className="space-tap-hint__ripple" cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <circle cx="12" cy="12" r="3.5" fill="currentColor" />
      </svg>
      <span>{bt("바닥을 눌러 이동 · 방향키 지원", "Click floor to walk · Arrow keys")}</span>
    </button>
  );
}
