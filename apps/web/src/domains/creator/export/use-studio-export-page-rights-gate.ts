import { useCallback, useEffect, useMemo, useState } from "react";

import { loadSerialReverseAssetCache } from "../assets/serial-reverse-asset-store";
import type { PageState } from "../project/page-state";
import { STUDIO_RASTER_ASSETS } from "../render/studio-raster-assets";
import type { El, ImageEl } from "../studio-element-model";
import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import { collectDocumentRightsAssets } from "./studio-document-rights-collector";
import {
  evaluateExportRightsGate,
  recordExportRightsOverrideAudit,
  type ExportRightsGateAsset,
  type ExportRightsGateMode,
  type ExportRightsGateResult,
} from "./studio-export-rights-gate";

type SerialCacheStatus = "idle" | "loading" | "ready" | "error";

interface KvDependentImageEntry {
  readonly assetId: string;
  readonly name: string;
}

export interface UseStudioExportPageRightsGateInput {
  readonly activePage?: StudioExportPreviewPageLike | null;
  readonly extraAssets?: readonly ExportRightsGateAsset[];
  readonly personalBackupAllowed?: boolean;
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

const BUILTIN_RASTER_IDS: ReadonlySet<string> = new Set(STUDIO_RASTER_ASSETS.map((asset) => asset.id));

function findKvDependentImages(
  page: StudioExportPreviewPageLike | null | undefined,
): readonly KvDependentImageEntry[] {
  if (!page || page.elements.length === 0) return [];
  const found: KvDependentImageEntry[] = [];
  for (const item of page.elements) {
    if (item.type !== "image") continue;
    const image = item as ImageEl;
    const assetId = typeof image.builtinRasterAssetId === "string" ? image.builtinRasterAssetId.trim() : "";
    if (assetId && !BUILTIN_RASTER_IDS.has(assetId) && !image.sourceRights) {
      found.push({
        assetId,
        name: image.name?.trim() || "이미지",
      });
    }
  }
  return found;
}

function isAssetRestricted(asset: ExportRightsGateAsset): boolean {
  return asset.commercialAllowed === false || asset.verified === false;
}

function canonicalAssetMergeKey(assetId: string): string {
  return assetId.replace(/^(?:community|ai-provenance):/u, "");
}

function mergeAssetsById(
  sources: readonly (readonly ExportRightsGateAsset[])[],
): readonly ExportRightsGateAsset[] {
  const byKey = new Map<string, ExportRightsGateAsset>();
  for (const list of sources) {
    for (const asset of list) {
      const mergeKey = canonicalAssetMergeKey(asset.assetId);
      const existing = byKey.get(mergeKey);
      if (!existing) {
        byKey.set(mergeKey, asset);
      } else if (!isAssetRestricted(existing) && isAssetRestricted(asset)) {
        byKey.set(mergeKey, asset);
      }
    }
  }
  return [...byKey.values()];
}

/**
 * 내보내기 주 행동 줄에서 호출자가 `rightsGate`를 직접 주지 않았을 때,
 * 현재 활성 페이지 요소와 로컬 역자산화 사이드카에서 실제 Rights BOM을 자동 수집·판정한다.
 *
 * - 제한·미확인 소재가 0건이면 조용히 통과(`gate: null`)해 일반 문서·기존 패널 흐름을 방해하지 않는다.
 * - KV 의존 요소가 있는 콜드 세션에서는 하이드레이션 완료 전까지 fail-closed로 차단하고,
 *   KV 로드 실패 시 해당 요소를 미확인 소재(`UNKNOWN`)로 합류시켜 개인 백업 명시 확인 경로만 연다.
 * - 제한·미확인 소재가 1건 이상이면 기본 `commercial` 모드로 차단하고,
 *   공지 안에서 `개인 백업` 전환 + 명시 체크박스 확인 + 감사 기록을 강제한다.
 */
export function useStudioExportPageRightsGate({
  activePage,
  extraAssets,
  personalBackupAllowed = true,
  explicitGate,
  explicitPersonalBackupAcknowledged = false,
  onExplicitPersonalBackupAcknowledgeChange,
}: UseStudioExportPageRightsGateInput): UseStudioExportPageRightsGateState {
  const isExplicit = explicitGate !== undefined;
  const kvDependentImages = useMemo(
    () => (isExplicit ? [] : findKvDependentImages(activePage)),
    [isExplicit, activePage],
  );
  const hasKvDependentImage = kvDependentImages.length > 0;
  const hasActivePageElements = !isExplicit && Boolean(activePage?.elements.length);
  const [serialCacheStatus, setSerialCacheStatus] = useState<SerialCacheStatus>(() =>
    hasActivePageElements && hasKvDependentImage ? "loading" : "idle",
  );
  const [serialCacheVersion, setSerialCacheVersion] = useState(0);

  useEffect(() => {
    if (!hasActivePageElements) {
      setSerialCacheStatus("idle");
      return;
    }
    let cancelled = false;
    setSerialCacheStatus("loading");
    void loadSerialReverseAssetCache()
      .then(() => {
        if (!cancelled) {
          setSerialCacheStatus("ready");
          setSerialCacheVersion((version) => version + 1);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSerialCacheStatus("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hasActivePageElements, activePage?.id, hasKvDependentImage]);

  const isKvHydrating =
    !isExplicit
    && hasKvDependentImage
    && (serialCacheStatus === "loading" || serialCacheStatus === "idle");

  const kvLoadingGate = useMemo<ExportRightsGateResult | null>(() => {
    if (!isKvHydrating) return null;
    return Object.freeze({
      mode: "commercial",
      decision: "block",
      canExport: false,
      overrideRequired: false,
      overrideSatisfied: false,
      metadataStatus: "restricted",
      checkedAssetCount: kvDependentImages.length,
      blockedItems: Object.freeze([]),
      summaryKo: "로컬 권리 기록을 확인하는 중이라 잠시 저장을 막았어요.",
      acknowledgementLabelKo: null,
      emptyNoticeKo: null,
    });
  }, [isKvHydrating, kvDependentImages.length]);

  const collectedAssets = useMemo<readonly ExportRightsGateAsset[]>(() => {
    if (isExplicit) {
      return [];
    }
    void serialCacheVersion;
    const pageAssets: readonly ExportRightsGateAsset[] =
      activePage && activePage.elements.length > 0
        ? collectDocumentRightsAssets({
            pages: [toRightsInspectionPage(activePage)],
          }).assets
        : [];
    const kvErrorAssets: readonly ExportRightsGateAsset[] =
      serialCacheStatus === "error" && hasKvDependentImage
        ? kvDependentImages.map((entry) => ({
            assetId: entry.assetId,
            name: entry.name,
            licenseCode: "UNKNOWN",
            commercialAllowed: false,
            verified: false,
          }))
        : [];
    const supplementalAssets = extraAssets ?? [];
    if (kvErrorAssets.length === 0 && supplementalAssets.length === 0) {
      return pageAssets;
    }
    return mergeAssetsById([pageAssets, kvErrorAssets, supplementalAssets]);
  }, [
    isExplicit,
    activePage,
    serialCacheVersion,
    serialCacheStatus,
    hasKvDependentImage,
    kvDependentImages,
    extraAssets,
  ]);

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

  const allowPersonalBackup = personalBackupAllowed !== false;
  const activeMode: ExportRightsGateMode =
    allowPersonalBackup && selection.signature === blockedSignature ? selection.mode : "commercial";
  const activeAcknowledged =
    allowPersonalBackup && selection.signature === blockedSignature ? selection.acknowledged : false;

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

  const effectiveGate = isExplicit ? (explicitGate ?? null) : (kvLoadingGate ?? autoGate);
  const effectiveAck = isExplicit
    ? explicitPersonalBackupAcknowledged
    : kvLoadingGate
      ? false
      : activeAcknowledged;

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

  if (kvLoadingGate) {
    return {
      gate: kvLoadingGate,
      mode: "commercial",
      canSwitchMode: false,
      onModeChange: undefined,
      personalBackupAcknowledged: false,
      onPersonalBackupAcknowledgeChange: undefined,
      recordOverrideAuditIfNeeded,
    };
  }

  const canSwitchMode = hasAutoRestrictions && allowPersonalBackup;
  return {
    gate: autoGate,
    mode: activeMode,
    canSwitchMode,
    onModeChange: canSwitchMode ? handleModeChange : undefined,
    personalBackupAcknowledged: activeAcknowledged,
    onPersonalBackupAcknowledgeChange: canSwitchMode ? handleAckChange : undefined,
    recordOverrideAuditIfNeeded,
  };
}
