import { SlidersHorizontal } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioMobileBrushQuickBridgeProps {
  readonly activeBrushName: string;
  readonly savedCount: number;
  readonly onOpenDrawSettings: () => void;
}

/**
 * 모바일 "내 브러시 관리" 시트 상단의 1탭 브리지.
 * 저장한 브러시가 0개여도 기본 브러시·필압·굵기 설정 시트로 즉시 이동해 막힘을 없앤다.
 */
export function StudioMobileBrushQuickBridge({
  activeBrushName,
  savedCount,
  onOpenDrawSettings,
}: StudioMobileBrushQuickBridgeProps) {
  const bt = useBilingual("studio.mobileBrushQuickBridge");

  return (
    <div
      data-studio-mobile-brush-quick-bridge="true"
      className="mb-3 rounded-2xl border border-line bg-card/85 p-2.5"
    >
      <div className="mb-2 flex flex-col gap-1.5 px-1">
        <span className="min-w-0 text-xs font-semibold leading-snug text-fg [overflow-wrap:anywhere]">
          {savedCount === 0
            ? bt("기본 브러시는 저장 없이 바로 조절해요", "Adjust built-in brushes right away")
            : bt(`현재 브러시 · ${activeBrushName}`, `Active brush · ${activeBrushName}`)}
        </span>
        {savedCount === 0 ? (
          <span className="w-fit max-w-full rounded-lg border border-line bg-panel px-2 py-1 text-xs font-medium leading-snug text-fg-2 [overflow-wrap:anywhere]">
            {activeBrushName}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        data-studio-mobile-open-draw-settings="true"
        onClick={onOpenDrawSettings}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-accent/35 bg-accent-soft/75 px-3 py-2 text-xs font-semibold text-fg [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 hover:bg-accent-soft enabled:active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:transform-none"
      >
        <SlidersHorizontal size={15} className="shrink-0 text-accent" aria-hidden="true" />
        <span>{bt("기본 브러시 · 필압 · 굵기 설정 열기", "Open built-in brush, pressure & size settings")}</span>
      </button>
    </div>
  );
}
