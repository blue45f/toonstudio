import { useEffect, useRef } from "react";
import { useStudioReferenceLoupeText } from "./studio-reference-loupe-i18n";

/** 속성 서랍을 잠시 접고 이미지 영역을 가리지 않는 모드 종료 경로를 제공한다. */
export function StudioReferenceLoupeControls({ status, onExit }: { readonly status: string | null; readonly onExit: () => void }) {
  const text = useStudioReferenceLoupeText();
  const exitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { exitRef.current?.focus(); }, []);
  return <div data-studio-reference-eyedropper-tools="true" className="flex shrink-0 items-center gap-2 border-b border-line bg-panel px-2 py-1">
    <p className="min-w-0 flex-1 text-xs leading-relaxed text-fg-2">{text.instruction}</p>
    <span role="status" aria-live="polite" className="sr-only">{status}</span>
    <button ref={exitRef} type="button" aria-label={text.exitLabel} onClick={onExit}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onExit(); } }}
      className="min-h-11 min-w-11 shrink-0 rounded-lg border border-accent/60 bg-accent-soft px-3 text-xs font-semibold text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{text.exit}</button>
  </div>;
}
