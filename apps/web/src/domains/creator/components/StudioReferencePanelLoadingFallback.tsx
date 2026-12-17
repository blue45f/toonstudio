import { frozenStatus5Text } from "../status-i18n/studio-viewport-chrome-status-i18n";

export function StudioReferencePanelLoadingFallback() {
  return (
    <div role="status" aria-live="polite"
      aria-label={frozenStatus5Text("studio.frozenStatus5.lazy.referenceLoadingLabel", "레퍼런스 캔버스 불러오는 중")}
      data-studio-reference-panel-loading="true"
      className="fixed right-3 top-20 z-[70] flex min-h-24 w-[min(300px,calc(100vw-1.5rem))] items-center gap-3 rounded-xl border border-line bg-panel px-4 py-3 shadow-[0_12px_36px_oklch(0.05_0.01_70/0.4)]"
    >
      <span
        aria-hidden
        className="relative grid size-9 shrink-0 place-items-center rounded-lg border border-accent/30 bg-accent-soft"
      >
        <span className="size-2 rounded-full bg-accent motion-safe:animate-pulse" />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-bold text-fg">레퍼런스 캔버스</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-fg-3">
          {frozenStatus5Text("studio.frozenStatus5.lazy.referenceLoadingText", "자유 보드와 저장된 배치를 준비하고 있어요…")}
        </span>
      </span>
    </div>
  );
}
