import { Download, Loader2 } from "lucide-react";
import { useId, useMemo, type RefObject } from "react";

import { exportFormatLabel, type ExportFormat } from "./studio-export";
import { summarizeStudioExportLayerVisibility, type StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import { useStudioExportedLook } from "./studio-exported-look";
import { exportMenuText } from "./studio-export-menu-i18n";

const NO_PAGE: StudioExportPreviewPageLike = { id: "", elements: [] };

interface StudioExportPrimaryActionBarProps {
  readonly exportFormat: ExportFormat;
  readonly exportTransparent: boolean;
  readonly activePage?: StudioExportPreviewPageLike | null;
  /** 현재 페이지 저장 자체가 진행 중이면 단추 이름을 바꾸고 aria-busy를 알린다. */
  readonly isExporting: boolean;
  /** 다른 내보내기가 돌고 있으면 중복 저장을 막는다. */
  readonly locked: boolean;
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  readonly onDownload: () => void;
}

/**
 * 시트 바닥에 붙는 주 행동 줄. 스크롤하지 않아도 보이며, 안전 여백 안쪽에 둔다.
 * 빈 페이지도 막지 않고 옆에 사실만 알린다.
 */
export function StudioExportPrimaryActionBar({
  exportFormat, exportTransparent, activePage, isExporting, locked, buttonRef, onDownload,
}: StudioExportPrimaryActionBarProps) {
  const emptyId = useId();
  const look = useStudioExportedLook(activePage ?? NO_PAGE);
  const empty = useMemo(
    () => activePage ? summarizeStudioExportLayerVisibility(look.page, exportFormat, exportTransparent).visibleElementCount === 0 : false,
    [activePage, look, exportFormat, exportTransparent],
  );
  return (
    <div
      data-studio-export-primary-action="true"
      className="sticky -bottom-4 z-20 -mx-3 -mb-4 mt-3 flex items-center gap-3 border-t border-line bg-panel px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
    >
      {empty ? (
        <p id={emptyId} data-studio-export-empty-page="true" className="shrink-0 text-xs font-medium text-fg-2">
          {exportMenuText("emptyPage")}
        </p>
      ) : null}
      <button
        ref={buttonRef}
        type="button"
        onClick={() => { if (!locked) onDownload(); }}
        disabled={locked}
        aria-busy={isExporting || undefined}
        aria-describedby={empty ? emptyId : undefined}
        className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-3 text-sm font-bold text-on-accent transition-[filter] hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
      >
        {isExporting ? <Loader2 size={16} aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Download size={16} aria-hidden />}
        {isExporting ? exportMenuText("currentBusy") : exportMenuText("currentDownload", { format: exportFormatLabel(exportFormat) })}
      </button>
    </div>
  );
}
