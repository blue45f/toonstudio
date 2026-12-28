import { Download, Loader2 } from "lucide-react";
import { useId, useMemo, type RefObject } from "react";

import { exportFormatLabel, type ExportFormat } from "./studio-export";
import { summarizeStudioExportLayerVisibility, type StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import type { useStudioExportRightsGate } from "./studio-export-destinations";
import { useStudioExportedLook } from "./studio-exported-look";
import { exportMenuText } from "./studio-export-menu-i18n";
import type { ExportRightsGateAsset, ExportRightsGateResult } from "./studio-export-rights-gate";
import {
  StudioExportRightsGateNotice,
  type ExportMetadataEmbedNotice,
} from "./StudioExportRightsGateNotice";
import { useStudioExportPageRightsGate } from "./use-studio-export-page-rights-gate";

export type StudioExportRightsFinding = ReturnType<typeof useStudioExportRightsGate>["findings"][number];

const NO_PAGE: StudioExportPreviewPageLike = { id: "", elements: [] };

interface StudioExportPrimaryActionBarProps {
  readonly exportFormat: ExportFormat;
  readonly exportTransparent: boolean;
  readonly activePage?: StudioExportPreviewPageLike | null;
  /** 현재 페이지 저장 자체가 진행 중이면 단추 이름을 바꾸고 aria-busy를 알린다. */
  readonly isExporting: boolean;
  /** 다른 내보내기가 돌고 있으면 중복 저장을 막는다. */
  readonly locked: boolean;
  /** 문서 전체 상업 출고 권리 차단 상태(개인 백업 명시 확인이 통과되면 내려받기를 연다). */
  readonly commercialRightsLocked?: boolean;
  /** 다중 페이지·문서 전체 권리 차단 목록(활성 페이지 외 차단 소재도 공지와 감사 기록에 합류시킨다). */
  readonly documentRightsFindings?: readonly StudioExportRightsFinding[];
  /** 개인 백업 전환 허용 여부(웹툰 규격 슬라이스처럼 상업 출고 전용 경로에서는 false로 잠근다). */
  readonly personalBackupAllowed?: boolean;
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
  commercialRightsLocked = false,
  documentRightsFindings,
  personalBackupAllowed = true,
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
  const extraAssets = useMemo<readonly ExportRightsGateAsset[] | undefined>(() => {
    if (!documentRightsFindings || documentRightsFindings.length === 0) return undefined;
    return documentRightsFindings.map((finding) => ({
      assetId: finding.canonicalAssetId ?? finding.assetId,
      name: finding.name,
      licenseCode: finding.reasonKind === "unverified" ? "UNKNOWN" : finding.licenseCode,
      commercialAllowed: false,
      verified: finding.reasonKind !== "unverified",
    }));
  }, [documentRightsFindings]);
  const resolvedRights = useStudioExportPageRightsGate({
    activePage,
    extraAssets,
    personalBackupAllowed,
    explicitGate: rightsGate,
    explicitPersonalBackupAcknowledged: personalBackupAcknowledged,
    onExplicitPersonalBackupAcknowledgeChange: onPersonalBackupAcknowledgeChange,
  });
  const effectiveAck = resolvedRights.personalBackupAcknowledged;
  const canSwitchMode = personalBackupAllowed && resolvedRights.canSwitchMode;
  const personalBackupUnlocked =
    personalBackupAllowed
    && canSwitchMode
    && resolvedRights.mode === "personal-backup"
    && effectiveAck;
  const commercialBlockActive = commercialRightsLocked && !personalBackupUnlocked;
  const fallbackCommercialGate = useMemo<ExportRightsGateResult | null>(() => {
    if (!commercialBlockActive || (resolvedRights.gate && resolvedRights.gate.decision !== "allow")) {
      return null;
    }
    return {
      mode: "commercial",
      decision: "block",
      canExport: false,
      overrideRequired: false,
      overrideSatisfied: false,
      metadataStatus: "restricted",
      checkedAssetCount: 0,
      blockedItems: [],
      summaryKo: "상업 출고 불가·미확인 소재가 있어 저장을 막았어요. 권리 증빙을 확인하거나 검증된 CC0 소재로 교체해 주세요.",
      acknowledgementLabelKo: null,
      emptyNoticeKo: null,
    };
  }, [commercialBlockActive, resolvedRights.gate]);
  const effectiveGate = fallbackCommercialGate ?? resolvedRights.gate;
  const gateBlocked = effectiveGate
    ? effectiveGate.decision === "block"
      || (effectiveGate.decision === "require-override" && !effectiveAck)
    : false;
  const effectiveLocked = locked || gateBlocked || commercialBlockActive;
  const hasGateDescription = Boolean(
    effectiveGate
      && (effectiveGate.decision === "block"
        || effectiveGate.decision === "require-override"
        || (effectiveGate.decision === "allow" && effectiveGate.metadataStatus === "empty" && effectiveGate.emptyNoticeKo)),
  );
  const describedBy = [empty ? emptyId : null, hasGateDescription ? gateId : null]
    .filter((id): id is string => Boolean(id))
    .join(" ") || undefined;
  const buttonLabel = isExporting
    ? exportMenuText("currentBusy")
    : effectiveGate?.decision === "block"
      ? "권리 확인 전 저장 불가"
      : effectiveGate?.decision === "require-override" && !effectiveAck
        ? "백업 확인 후 내려받기"
        : exportMenuText("currentDownload", { format: exportFormatLabel(exportFormat) });

  return (
    <div
      data-studio-export-primary-action="true"
      className="sticky -bottom-4 z-20 -mx-3 -mb-4 mt-3 space-y-2 border-t border-line bg-panel px-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
    >
      <StudioExportRightsGateNotice
        gate={effectiveGate}
        gateId={gateId}
        mode={resolvedRights.mode}
        canSwitchMode={canSwitchMode}
        onModeChange={canSwitchMode ? resolvedRights.onModeChange : undefined}
        personalBackupAcknowledged={effectiveAck}
        onPersonalBackupAcknowledgeChange={resolvedRights.onPersonalBackupAcknowledgeChange}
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
          onClick={() => {
            if (effectiveLocked) return;
            resolvedRights.recordOverrideAuditIfNeeded();
            onDownload();
          }}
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
