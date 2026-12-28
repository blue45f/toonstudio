import { useCallback, useEffect, useMemo, useState } from "react";

import { loadSerialReverseAssetCache } from "../assets/serial-reverse-asset-store";
import type { PageState } from "../project/page-state";
import type { El } from "../studio-element-model";
import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import { collectDocumentRightsAssets } from "./studio-document-rights-collector";
import {
  evaluateExportRightsGate,
  recordExportRightsOverrideAudit,
  type ExportRightsGateMode,
  type ExportRightsGateResult,
} from "./studio-export-rights-gate";

export interface UseStudioExportPageRightsGateInput {
  readonly activePage?: StudioExportPreviewPageLike | null;
  readonly explicitGate?: ExportRightsGateResult | null;
  readonly explicitPersonalBackupAcknowledged?: boolean;
  readonly onExplicitPersonalBackupAcknowledgeChange?: (acknowledged: boolean) => void;
}

export interface UseStudioExportPageRightsGateState {
  readonly gate: ExportRightsGateResult | null;
  readonly mode: ExportRightsGateMode;
  readonly canSwitchMode: boolean;
  readonly onModeChange?: (mode: ExportRightsGateMode) => void;
  readonly personalBackupAcknowledged: boolean;
  readonly onPersonalBackupAcknowledgeChange?: (acknowledged: boolean) => void;
  readonly recordOverrideAuditIfNeeded: () => void;
}

interface AutoModeSelectionState {
  readonly signature: string;
  readonly mode: ExportRightsGateMode;
  readonly acknowledged: boolean;
}

function toRightsInspectionPage(page: StudioExportPreviewPageLike): PageState {
  const elements: El[] = [];
  for (const item of page.elements) {
    if (item.type === "image" || item.type === "frame") {
      elements.push(item as El);
    }
  }
  return {
    id: page.id,
    elements,
    bg: page.bg ?? "#ffffff",
    bgGrad: page.bgGrad ? [...page.bgGrad] : null,
    canvasH: page.canvasH ?? 1080,
  };
}

/**
 * 내보내기 주 행동 줄에서 호출자가 `rightsGate`를 직접 주지 않았을 때,
 * 현재 활성 페이지 요소와 로컬 역자산화 사이드카에서 실제 Rights BOM을 자동 수집·판정한다.
 *
 * - 제한·미확인 소재가 0건이면 조용히 통과(`gate: null`)해 일반 문서·기존 패널 흐름을 방해하지 않는다.
 * - 제한·미확인 소재가 1건 이상이면 기본 `commercial` 모드로 차단하고,
 *   공지 안에서 `개인 백업` 전환 + 명시 체크박스 확인 + 감사 기록을 강제한다.
 */
export function useStudioExportPageRightsGate({
  activePage,
  explicitGate,
  explicitPersonalBackupAcknowledged = false,
  onExplicitPersonalBackupAcknowledgeChange,
}: UseStudioExportPageRightsGateInput): UseStudioExportPageRightsGateState {
  const isExplicit = explicitGate !== undefined;
  const [serialCacheVersion, setSerialCacheVersion] = useState(0);
  const hasActivePageElements = !isExplicit && Boolean(activePage?.elements.length);

  useEffect(() => {
    if (!hasActivePageElements) return;
    let cancelled = false;
    void loadSerialReverseAssetCache()
      .then(() => {
        if (!cancelled) {
          setSerialCacheVersion((version) => version + 1);
        }
      })
      .catch(() => {
        // 콜드 세션에서 로컬 KV를 열지 못해도 동기 페이지 요소 수집을 그대로 유지한다.
      });
    return () => {
      cancelled = true;
    };
  }, [hasActivePageElements, activePage?.id]);

  const collectedAssets = useMemo(() => {
    if (isExplicit || !activePage || activePage.elements.length === 0) {
      return [];
    }
    void serialCacheVersion;
    return collectDocumentRightsAssets({
      pages: [toRightsInspectionPage(activePage)],
    }).assets;
  }, [isExplicit, activePage, serialCacheVersion]);

  const commercialCheck = useMemo(() => {
    if (isExplicit || collectedAssets.length === 0) return null;
    return evaluateExportRightsGate({
      mode: "commercial",
      assets: collectedAssets,
    });
  }, [isExplicit, collectedAssets]);

  const hasAutoRestrictions = Boolean(commercialCheck && commercialCheck.blockedItems.length > 0);
  const blockedSignature = useMemo(() => {
    if (!hasAutoRestrictions || !commercialCheck) return "";
    const pageKey = activePage?.id ?? "";
    const blockedKeys = commercialCheck.blockedItems
      .map((item) => `${item.assetId}:${item.licenseCode}`)
      .join(",");
    return `${pageKey}|${blockedKeys}`;
  }, [hasAutoRestrictions, commercialCheck, activePage?.id]);

  const [selection, setSelection] = useState<AutoModeSelectionState>({
    signature: "",
    mode: "commercial",
    acknowledged: false,
  });

  const activeMode: ExportRightsGateMode =
    selection.signature === blockedSignature ? selection.mode : "commercial";
  const activeAcknowledged =
    selection.signature === blockedSignature ? selection.acknowledged : false;

  const handleModeChange = useCallback(
    (nextMode: ExportRightsGateMode) => {
      setSelection({
        signature: blockedSignature,
        mode: nextMode,
        acknowledged: false,
      });
    },
    [blockedSignature],
  );

  const handleAckChange = useCallback(
    (acknowledged: boolean) => {
      setSelection((prev) => ({
        signature: blockedSignature,
        mode: prev.signature === blockedSignature ? prev.mode : "personal-backup",
        acknowledged,
      }));
    },
    [blockedSignature],
  );

  const autoGate = useMemo(() => {
    if (!hasAutoRestrictions || !commercialCheck) return null;
    if (activeMode === "commercial") return commercialCheck;
    return evaluateExportRightsGate({
      mode: "personal-backup",
      assets: collectedAssets,
      personalBackupAcknowledged: activeAcknowledged,
    });
  }, [hasAutoRestrictions, commercialCheck, activeMode, collectedAssets, activeAcknowledged]);

  const effectiveGate = isExplicit ? (explicitGate ?? null) : autoGate;
  const effectiveAck = isExplicit ? explicitPersonalBackupAcknowledged : activeAcknowledged;

  const recordOverrideAuditIfNeeded = useCallback(() => {
    if (!effectiveGate) return;
    if (effectiveGate.decision === "require-override" && effectiveAck) {
      recordExportRightsOverrideAudit(effectiveGate);
    }
  }, [effectiveGate, effectiveAck]);

  if (isExplicit) {
    return {
      gate: explicitGate ?? null,
      mode: explicitGate?.mode ?? "commercial",
      canSwitchMode: false,
      personalBackupAcknowledged: explicitPersonalBackupAcknowledged,
      onPersonalBackupAcknowledgeChange: onExplicitPersonalBackupAcknowledgeChange,
      recordOverrideAuditIfNeeded,
    };
  }

  return {
    gate: autoGate,
    mode: activeMode,
    canSwitchMode: hasAutoRestrictions,
    onModeChange: hasAutoRestrictions ? handleModeChange : undefined,
    personalBackupAcknowledged: activeAcknowledged,
    onPersonalBackupAcknowledgeChange: hasAutoRestrictions ? handleAckChange : undefined,
    recordOverrideAuditIfNeeded,
  };
}
