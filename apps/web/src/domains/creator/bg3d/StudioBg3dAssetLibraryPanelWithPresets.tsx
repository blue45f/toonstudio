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

import type { StudioBg3dEssentialAssetEntry } from "./studio-bg3d-essential-pose-prop-catalog";
import { useI18n, useT } from "@/shared/lib/i18n";
import "../studio-bg3d-panel-status-i18n";

type Props = ComponentProps<typeof ExistingAssetLibraryPanel> & {
  readonly onPlaceCatalogProp: (
    importFiles: StudioBg3dModelImportActions["importModelFiles"], file: File, entry: StudioBg3dEssentialAssetEntry,
    signal: AbortSignal,
  ) => Promise<boolean>;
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
  const lang = useI18n((state) => state.lang);
  const bt = (ko: string, en: string) => (lang === "en" ? en : ko);
  const scopeRef = useRef<HTMLDivElement>(null);
  const [poseBuilding, setPoseBuilding] = useState(false);
  const [rebuildBuilding, setRebuildBuilding] = useState(false);
  const isBuilding = poseBuilding || rebuildBuilding;
  const [starterImageFailed, setStarterImageFailed] = useState(false);
  const [extraToolsOpen, setExtraToolsOpen] = useState(false);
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
      </fieldset>

      <section
        data-testid="bg3d-asset-presets-starter-card"
        className="mt-3 overflow-hidden rounded-xl border border-line bg-card [word-break:keep-all]"
      >
        {!starterImageFailed ? (
          <img
            src="/brand/atelier-editorial/start-bg3d-stage.webp"
            alt={bt("나무 책상 위 3D 카페 모형과 제도 도구", "Scale cafe model and drafting tools on a wooden desk")}
            width={1280}
            height={720}
            loading="lazy"
            decoding="async"
            onError={() => setStarterImageFailed(true)}
            className="aspect-[16/9] max-h-40 w-full object-cover"
          />
        ) : (
          <div
            data-testid="bg3d-asset-presets-starter-fallback"
            aria-hidden="true"
            className="flex aspect-[16/9] max-h-40 w-full items-center justify-center bg-raised text-xs font-medium text-fg-2"
          >
            {bt("3D 배경 모형", "3D stage starter")}
          </div>
        )}
        <div className="px-3 pt-3">
          <h3 className="text-sm font-semibold text-fg">
            {bt("3D 프리셋 · 소품", "3D presets · props")}
          </h3>
          <p className="mt-0.5 text-xs text-fg-2">
            {bt("배경·포즈를 한곳에서 골라요.", "Pick environments and poses in one place.")}
          </p>
        </div>
        <div className="mt-2 border-t border-line px-3 py-2">
          <button
            type="button"
            aria-expanded={extraToolsOpen}
            data-testid="bg3d-asset-extra-packs-toggle"
            onClick={() => setExtraToolsOpen((prev) => {
              if (prev) setRebuildBuilding(false);
              return !prev;
            })}
            className="flex min-h-11 min-w-11 w-full items-center justify-between rounded-lg bg-panel px-3 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <span>{bt("환경 · 테마 팩 · 재구성 도구", "Environments · theme packs · rebuild")}</span>
            <span aria-hidden="true">{extraToolsOpen ? "−" : "+"}</span>
          </button>
        </div>
      </section>

      <details
        data-testid="bg3d-asset-presets-disclosure"
        className="mt-2 [word-break:keep-all]"
      >
        <summary
          data-testid="bg3d-asset-presets-summary"
          className="flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-between rounded-lg bg-panel px-3 py-2 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent marker:content-none"
        >
          <span>{bt("포즈 · 소품 프리셋", "Pose · prop presets")}</span>
          <span className="text-fg-2" aria-hidden="true">▾</span>
        </summary>
        <div className="pt-1">
          <StudioBg3dEssentialPosePropPanel
            key={props.localBlendScopeKey}
            disabled={panelDisabled}
            directPlacement={Boolean(props.onImportFiles)}
            onFile={(file, entry, signal) => {
              if (!props.onImportFiles) return handOffFile(file);
              const terms = { licenseName: entry.license, commercialUse: true, attributionRequired: false };
              if (entry.classification === "prop") {
                return props.onPlaceCatalogProp(props.onImportFiles, file, entry, signal);
              }
              return props.onImportFiles([file], { ...terms, status: "licensed" }, signal);
            }}
            onBusyChange={setPoseBuilding}
          />
        </div>
      </details>

      {extraToolsOpen ? (
        <div data-testid="bg3d-asset-extra-packs-region" className="mt-2 space-y-2">
          <fieldset disabled={isBuilding && !props.isUploading} className="m-0 min-w-0 border-0 p-0">
            <StudioBg3dAuthoredEnvironmentCyclesPanel
              onAdd={props.onAdd}
              disabled={panelDisabled}
            />
            <StudioBg3dBundleThemePackPanel
              onAdd={props.onAdd}
              disabled={panelDisabled}
            />
          </fieldset>
          <StudioReferenceRebuildPresets
            disabled={panelDisabled}
            onFile={handOffFile}
            onBusyChange={setRebuildBuilding}
          />
        </div>
      ) : null}
    </div>
  );
}
