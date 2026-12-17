import { useEffect } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

/** 첫 안내는 글 대신 '바닥을 누르는 손' 그림 하나. 한 번 걸으면 저절로 닫힌다. */
export function SpaceTapHint({ moved, onDone }: { readonly moved: boolean; readonly onDone: () => void }) {
  const bt = useBilingual("SpaceTapHint");
  useEffect(() => { if (moved) onDone(); }, [moved, onDone]);
  return <button type="button" className="space-tap-hint" data-space-interactive="true" onClick={onDone}
    aria-label={bt("바닥을 누르면 걸어가요. 누르면 닫혀요", "Tap the floor to walk. Tap to close")}>
    <svg viewBox="0 0 96 80" width="96" height="80" aria-hidden focusable="false">
      <ellipse className="space-tap-hint__ripple" cx="40" cy="60" rx="28" ry="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <ellipse cx="40" cy="60" rx="12" ry="4" fill="currentColor" fillOpacity=".25" />
      <path d="M40 58V26a5 5 0 0 1 10 0v16l4-1a5 5 0 0 1 6 4l1 2a5 5 0 0 1 6 3l1 6c1 9-4 16-12 18h-7c-5 0-9-3-11-7l-6-10a4 4 0 0 1 7-4z"
        fill="var(--color-card)" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  </button>;
}
