import { Download, Loader2 } from "lucide-react";
import { useId, useMemo, type RefObject } from "react";

import { exportFormatLabel, type ExportFormat } from "./studio-export";
import { summarizeStudioExportLayerVisibility, type StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import { useStudioExportedLook } from "./studio-exported-look";
import { exportMenuText } from "./studio-export-menu-i18n";
import type { ExportRightsGateResult } from "./studio-export-rights-gate";
import {
  StudioExportRightsGateNotice,
  type ExportMetadataEmbedNotice,
} from "./StudioExportRightsGateNotice";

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
  /** 선택적 권리 차단 게이트 판정 결과(전달 시 block / 미확인 override 상태에서 저장 버튼 차단). */
  readonly rightsGate?: ExportRightsGateResult | null;
  readonly personalBackupAcknowledged?: boolean;
  readonly onPersonalBackupAcknowledgeChange?: (acknowledged: boolean) => void;
  /** PNG 보조 메타데이터 삽입 성공 여부(실패 시 사실 그대로 경고). */
  readonly metadataEmbedNotice?: ExportMetadataEmbedNotice | null;
}

/**
 * 시트 바닥에 붙는 주 행동 줄. 스크롤하지 않아도 보이며, 안전 여백 안쪽에 둔다.
 * 빈 페이지도 막지 않고 옆에 사실만 알리며, 권리 게이트 차단 시에는 저장을 fail-closed로 막는다.
 */
export function StudioExportPrimaryActionBar({
  exportFormat,
  exportTransparent,
  activePage,
  isExporting,
  locked,
  buttonRef,
  onDownload,
  rightsGate,
  personalBackupAcknowledged = false,
  onPersonalBackupAcknowledgeChange,
  metadataEmbedNotice,
}: StudioExportPrimaryActionBarProps) {
  const emptyId = useId();
  const look = useStudioExportedLook(activePage ?? NO_PAGE);
  const gateId = useId();
  const empty = useMemo(
    () => activePage ? summarizeStudioExportLayerVisibility(look.page, exportFormat, exportTransparent).visibleElementCount === 0 : false,
    [activePage, look, exportFormat, exportTransparent],
  );
  const gateBlocked = rightsGate
    ? rightsGate.decision === "block"
      || (rightsGate.decision === "require-override" && !personalBackupAcknowledged)
    : false;
  const effectiveLocked = locked || gateBlocked;
  const hasGateDescription = Boolean(
    rightsGate
      && (rightsGate.decision === "block"
        || rightsGate.decision === "require-override"
        || (rightsGate.decision === "allow" && rightsGate.metadataStatus === "empty" && rightsGate.emptyNoticeKo)),
  );
  const describedBy = [empty ? emptyId : null, hasGateDescription ? gateId : null]
    .filter((id): id is string => Boolean(id))
    .join(" ") || undefined;
  const buttonLabel = isExporting
    ? exportMenuText("currentBusy")
    : rightsGate?.decision === "block"
      ? "권리 확인 전 저장 불가"
      : rightsGate?.decision === "require-override" && !personalBackupAcknowledged
        ? "백업 확인 후 내려받기"
        : exportMenuText("currentDownload", { format: exportFormatLabel(exportFormat) });

  return (
    <div
      data-studio-export-primary-action="true"
      className="sticky -bottom-4 z-20 -mx-3 -mb-4 mt-3 space-y-2 border-t border-line bg-panel px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
    >
      <StudioExportRightsGateNotice
        gate={rightsGate}
        gateId={gateId}
        personalBackupAcknowledged={personalBackupAcknowledged}
        onPersonalBackupAcknowledgeChange={onPersonalBackupAcknowledgeChange}
        metadataEmbedNotice={metadataEmbedNotice}
      />
      <div className="flex items-center gap-3">
        {empty ? (
          <p id={emptyId} data-studio-export-empty-page="true" className="shrink-0 text-xs font-medium text-fg-2 [word-break:keep-all]">
            {exportMenuText("emptyPage")}
          </p>
        ) : null}
        <button
          ref={buttonRef}
          type="button"
          onClick={() => { if (!effectiveLocked) onDownload(); }}
          disabled={effectiveLocked}
          aria-busy={isExporting || undefined}
          aria-describedby={describedBy}
          className="flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-3 text-sm font-bold text-on-accent transition-[filter] hover:brightness-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none [word-break:keep-all]"
        >
          {isExporting ? <Loader2 size={16} aria-hidden className="animate-spin motion-reduce:animate-none" /> : <Download size={16} aria-hidden />}
          {buttonLabel}
        </button>
      </div>
    </div>
  );
}
