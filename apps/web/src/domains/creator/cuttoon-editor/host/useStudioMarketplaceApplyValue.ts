"use no memo";

import { useMemo } from "react";

import { translateNow } from "@/shared/lib/i18n";

import type { StudioMarketplaceApplyContextValue } from "../../assets/StudioMarketplaceApplyContext";
import type { BrushMenuAndSceneAdmissionSlice } from "../slices/useBrushMenuAndSceneAdmissionSlice";
import type { CompanionLayerSelectionSlice } from "../slices/useCompanionLayerSelectionSlice";
import type { DrawingSessionSlice } from "../slices/useDrawingSessionSlice";
import type { EditorNavigationCrdtSlice } from "../slices/useEditorNavigationCrdtSlice";
import type { FilterBrushStateSlice } from "../slices/useFilterBrushStateSlice";
import type { PageCommitAndSharingSlice } from "../slices/usePageCommitAndSharingSlice";
import type { RasterFilterDialogSlice } from "../slices/useRasterFilterDialogSlice";
import type { WorkspacePanelsSlice } from "../slices/useWorkspacePanelsSlice";
import { bi } from "./bi";
import type { EditorForwardSlots } from "./editorForwardSlots";

type MarketplaceApplyDeps = Pick<EditorNavigationCrdtSlice, "activeSurfaceReviewLocked" | "collaborationDocumentLocked" | "setError" | "setStatusNotice">
  & Pick<FilterBrushStateSlice, "announceDrawingShortcut" | "rememberColor" | "setColor">
  & Pick<WorkspacePanelsSlice, "isMobile" | "openInspectorRoute" | "setMenu">
  & Pick<BrushMenuAndSceneAdmissionSlice, "openBackground3dFromMenu" | "setBg3dInitialScene">
  & Pick<PageCommitAndSharingSlice, "setSceneSimilarAnchorId">
  & Pick<RasterFilterDialogSlice, "openStudioFilter">
  & Pick<CompanionLayerSelectionSlice, "selected">
  & Pick<DrawingSessionSlice, "activatePrimaryCanvasTool">
  & { readonly forwardSlots: EditorForwardSlots };

/** 편집기 마켓 작업의 지연 로딩과 상태 전달은 호스트 렌더링과 분리한다. */
export function useStudioMarketplaceApplyValue({
  activatePrimaryCanvasTool, activeSurfaceReviewLocked, announceDrawingShortcut, collaborationDocumentLocked,
  forwardSlots, isMobile, openBackground3dFromMenu, openInspectorRoute, openStudioFilter, rememberColor,
  selected, setBg3dInitialScene, setColor, setError, setMenu, setSceneSimilarAnchorId, setStatusNotice,
}: MarketplaceApplyDeps): StudioMarketplaceApplyContextValue {
  return useMemo(() => ({
    applyInstalledPack: async (
      pack: import("../../workspace/creator-pack-catalog").StudioCreatorPackDefinition,
      options?: import("../../assets/marketplace-deep-link-auto-apply").StudioMarketplacePackApplyOptions,
    ) => {
      const { applyInstalledStudioCreatorPackNow } = await import("../../assets/marketplace-deep-link-auto-apply");
      let redirectedToAdjustmentLayer = false;
      const result = await applyInstalledStudioCreatorPackNow(pack, {
        applySavedBrush: (saved) => {
          forwardSlots.applySavedBrush(saved);
          setMenu(null);
        },
        applyColor: (hex) => {
          setColor(hex);
          rememberColor(hex);
          activatePrimaryCanvasTool("draw", "pen");
          setMenu(null);
          openInspectorRoute({ primary: "properties" }, isMobile ? "draw" : null);
        },
        openStudioFilter: async (kind, draft) => {
          if (selected?.type === "image" && selected.adjustmentLayer) {
            redirectedToAdjustmentLayer = true;
            await openStudioFilter(kind, draft);
            setMenu(null);
            return true;
          }
          const opened = await openStudioFilter(kind, draft);
          if (opened) setMenu(null);
          return opened;
        },
      }, options);
      if (redirectedToAdjustmentLayer) {
        const message = bi("보정 레이어의 필터 관리 패널을 열었어요. 여기에서 효과를 추가하거나 편집하세요.", "Opened the adjustment layer's filter controls. Add or edit effects there.");
        setError(null);
        setStatusNotice(message);
        return { status: "applied" as const, message };
      }
      if (result.status === "applied") { setError(null); setStatusNotice(result.message); announceDrawingShortcut(result.message); return result; }
      if (result.status === "skipped") { return { status: "error" as const, message: translateNow("studio.hostStatus.marketplaceFilterPreviewFailed", "필터 미리보기를 열지 못했어요. 상단 오류 안내를 확인해 주세요.") }; }
      setError(result.message);
      return result;
    },
    openBundledPack: async (
      pack: import("../../workspace/creator-pack-catalog").StudioCreatorPackDefinition,
      entryId?: string,
    ) => {
      const { openStudioMarketplaceCatalog } = await import("../../assets/marketplace-catalog-open");
      let openedTemplate = false;
      const result = await openStudioMarketplaceCatalog(pack, {
        isCurrent: () => true,
        canMutate: () => !collaborationDocumentLocked && !activeSurfaceReviewLocked,
        openTemplate: (id) => { openedTemplate = true; setMenu("scene"); setSceneSimilarAnchorId(id); },
        openBackground3d: openBackground3dFromMenu,
        setInitialScene: setBg3dInitialScene,
      }, entryId);
      if (result.status === "opened") {
        if (!openedTemplate) setMenu(null);
        setError(null);
        setStatusNotice(result.message);
      } else {
        setError(result.message);
      }
      return result;
    },
    placeCc0ModelIn3d: async (
      instance: import("../../assets/cc0-asset-delivery").StudioCc0SceneObjectInstance,
      asset: import("../../assets/cc0-asset-delivery").StudioCc0Asset,
    ): Promise<boolean> => {
      setStatusNotice(translateNow("studio.hostStatus.marketplace3dModelOpening", { name: asset.name }, "“{name}” 3D 모델을 편집기에 불러오고 있어요…"));
      try {
        const { prepareStudioMarketplaceCc0ModelScene } = await import("../../assets/marketplace-cc0-model");
        const scene = await prepareStudioMarketplaceCc0ModelScene(
          asset.id,
          { isCurrent: () => true },
          {
            id: asset.id,
            title: asset.name,
            glbUrl: instance.modelUrl,
            relativePath: asset.path,
            license: "CC0 1.0",
            author: asset.provider,
            bytes: asset.bytes,
            sha256: asset.sha256,
          },
        );
        openBackground3dFromMenu();
        setBg3dInitialScene(scene);
        setMenu(null);
        setError(null);
        setStatusNotice(translateNow("studio.hostStatus.marketplace3dModelOpened", { name: asset.name }, "“{name}” 3D 모델을 편집기에 열었어요. 구도를 맞춘 뒤 컷에 삽입하세요."));
        return true;
      } catch (caught: unknown) {
        setError(caught instanceof Error && caught.message.trim() ? caught.message : translateNow("studio.hostStatus.marketplace3dModelOpenFailed", "3D 모델을 열지 못했어요."));
        return false;
      }
    },
  }), [activatePrimaryCanvasTool, activeSurfaceReviewLocked, announceDrawingShortcut, collaborationDocumentLocked, forwardSlots, isMobile, openBackground3dFromMenu, openInspectorRoute, openStudioFilter, rememberColor, selected, setBg3dInitialScene, setColor, setError, setMenu, setSceneSimilarAnchorId, setStatusNotice]);
}
