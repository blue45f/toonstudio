import { useRef, useState, type ComponentProps } from "react";

import { StudioBg3dAssetLibraryPanel as ExistingAssetLibraryPanel } from "./StudioBg3dAssetLibraryPanel";
import { StudioBg3dBlenderImportPanel } from "./StudioBg3dBlenderImportPanel";
import { StudioBg3dImageCharacterPanel } from "./StudioBg3dImageCharacterPanel";
import type { StudioBg3dModelImportActions } from "./studio-bg3d-editor-model-import-actions";
import { StudioBg3dAuthoredEnvironmentCyclesPanel } from "./StudioBg3dAuthoredEnvironmentCyclesPanel";
import { StudioBg3dBundleThemePackPanel } from "./StudioBg3dBundleThemePackPanel";
import { StudioBg3dEssentialPosePropPanel } from "./StudioBg3dEssentialPosePropPanel";
import { StudioBg3dWebtoonAssetDropCard } from "./StudioBg3dWebtoonAssetDropCard";
import { StudioReferenceRebuildPresets } from "./StudioReferenceRebuildPresets";
import { getStudioBg3dBundledProvenance } from "./studio-bg3d-asset-rights-catalog";
import type { WebtoonNprQuickLookPreset } from "./studio-bg3d-webtoon-asset-normalizer";
import { useStudioBg3dAssetRights } from "./useStudioBg3dAssetRights";

import { useT } from "@/shared/lib/i18n";
import "../studio-bg3d-panel-status-i18n";

type Props = ComponentProps<typeof ExistingAssetLibraryPanel> & {
  readonly onImportFiles?: StudioBg3dModelImportActions["importModelFiles"];
  readonly localBlendScopeKey?: string;
  readonly onApplyWebtoonQuickLook?: (preset: WebtoonNprQuickLookPreset) => void;
};

/**
 * Compose the optional generator without relocating the canonical file-input and rights panel.
 * 카드의 권리 보기는 저장된 권리 기록(라이브러리 레코드·메타데이터 저장소)을 읽어야 하므로, 저장소 읽기는 리프 패널이
 * 아니라 이 합성 계층이 맡고 패널에는 읽은 결과만 속성으로 넘긴다.
 */
export function StudioBg3dAssetLibraryPanelWithPresets(props: Props) {
  const t = useT();
  const scopeRef = useRef<HTMLDivElement>(null);
  const [isBuilding, setIsBuilding] = useState(false);
  const rights = useStudioBg3dAssetRights(props.entries, getStudioBg3dBundledProvenance);

  const handOffFile = (file: File): void => {
    const input = scopeRef.current?.querySelector<HTMLInputElement>('input[type="file"]');
    const importButton = input?.nextElementSibling;
    if (!input || props.isUploading || props.isRestoringScene || props.deletingModelId !== null
      || !(importButton instanceof HTMLButtonElement) || importButton.disabled) {
      throw new Error(t("studio.bg3dPanelStatus.assetLibraryWithPresets.importStartBlocked", "현재 가져오기를 시작할 수 없어요. 진행 중인 작업과 이용 권리 입력을 확인해 주세요."));
    }
    if (typeof DataTransfer !== "function") {
      throw new Error(t("studio.bg3dPanelStatus.assetLibraryWithPresets.directTransferUnsupported", "이 브라우저는 직접 전달을 지원하지 않아요. 검토실에서 GLB를 저장한 뒤 가져와 주세요."));
    }
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const panelDisabled = props.isUploading || props.isRestoringScene || props.deletingModelId !== null;

  return (
    <div ref={scopeRef}>
      <fieldset disabled={isBuilding && !props.isUploading} className="m-0 min-w-0 border-0 p-0">
        <ExistingAssetLibraryPanel
          {...props}
          renderLocalImport={props.onImportFiles ? (importRights, ready, onImported) => (
            <>
              <StudioBg3dWebtoonAssetDropCard
                disabled={props.isRestoringScene || props.deletingModelId !== null || isBuilding || !ready}
                deviceProfile={props.deviceProfileLabel === "모바일" ? "mobile" : "desktop"}
                onApplyQuickLook={props.onApplyWebtoonQuickLook}
                onImportPreparedFile={async (file) => {
                  const accepted = (await props.onImportFiles?.([file], importRights)) === true;
                  if (accepted) onImported();
                  return accepted;
                }}
              />
              <StudioBg3dBlenderImportPanel
                scopeKey={props.localBlendScopeKey ?? ""}
                rightsKey={JSON.stringify(importRights)}
                disabled={props.isRestoringScene || props.deletingModelId !== null || isBuilding || !ready}
                importing={props.isUploading}
                onImported={onImported}
                onFile={async (file, signal) => (await props.onImportFiles?.([file], importRights, signal)) === true}
              />
              <StudioBg3dImageCharacterPanel scopeKey={props.localBlendScopeKey ?? ""} rightsKey={JSON.stringify(importRights)}
                disabled={props.isRestoringScene || props.deletingModelId !== null || isBuilding || !ready} importing={props.isUploading}
                onImported={onImported} onFile={async (file, signal) => (await props.onImportFiles?.([file], importRights, signal, "floor")) === true} />
            </>
          ) : undefined}
          rightsViews={props.rightsViews ?? rights.views}
          rightsLoadState={props.rightsLoadState ?? rights.state}
        />
        <StudioBg3dBundleThemePackPanel
          onAdd={props.onAdd}
          disabled={panelDisabled}
        />
        <StudioBg3dAuthoredEnvironmentCyclesPanel
          onAdd={props.onAdd}
          disabled={panelDisabled}
        />
      </fieldset>
      <StudioBg3dEssentialPosePropPanel
        key={props.localBlendScopeKey}
        disabled={panelDisabled}
        onFile={(file, entry, signal) => props.onImportFiles
          ? props.onImportFiles([file], {
            status: "licensed",
            licenseName: entry.license,
            commercialUse: true,
            attributionRequired: false,
          }, signal)
          : handOffFile(file)}
        onBusyChange={setIsBuilding}
      />
      <StudioReferenceRebuildPresets
        disabled={panelDisabled}
        onFile={handOffFile}
        onBusyChange={setIsBuilding}
      />
    </div>
  );
}
