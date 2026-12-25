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
import { createStudioHostMarketplaceApplyValue } from "../../studio-cuttoon-editor/studio-host-marketplace-apply";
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
  return useMemo(() => createStudioHostMarketplaceApplyValue({
    applySavedBrush: (saved) => forwardSlots.applySavedBrush(saved),
    getCurrentToolState: () => forwardSlots.readActiveColorToolState?.(),
    isStudioFilterPreparationBusy: () => forwardSlots.isStudioFilterPreparationBusy?.() ?? false,
    setMenu, setColor, rememberColor, activatePrimaryCanvasTool, openInspectorRoute, isMobile,
    selected, openStudioFilter, setError, setStatusNotice, announceDrawingShortcut,
    collaborationDocumentLocked, activeSurfaceReviewLocked, setSceneSimilarAnchorId,
    openBackground3dFromMenu, setBg3dInitialScene,
    messages: {
      filterPreviewFailed: () => translateNow("studio.hostStatus.marketplaceFilterPreviewFailed", "필터 미리보기를 열지 못했어요. 상단 오류 안내를 확인해 주세요."),
      modelOpening: (name) => translateNow("studio.hostStatus.marketplace3dModelOpening", { name }, "“{name}” 3D 모델을 편집기에 불러오고 있어요…"),
      modelOpened: (name) => translateNow("studio.hostStatus.marketplace3dModelOpened", { name }, "“{name}” 3D 모델을 편집기에 열었어요. 구도를 맞춘 뒤 컷에 삽입하세요."),
      modelOpenFailed: () => translateNow("studio.hostStatus.marketplace3dModelOpenFailed", "3D 모델을 열지 못했어요."),
    },
  }), [activatePrimaryCanvasTool, activeSurfaceReviewLocked, announceDrawingShortcut, collaborationDocumentLocked, forwardSlots, isMobile, openBackground3dFromMenu, openInspectorRoute, openStudioFilter, rememberColor, selected, setBg3dInitialScene, setColor, setError, setMenu, setSceneSimilarAnchorId, setStatusNotice]);
}
