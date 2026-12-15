import { memo } from "react";

import { StudioToolbarDivider } from "./workspace/chrome-ui";
import { studioToolButtonClass } from "./studio-panel-ui";
import { studioUiDensityAllows } from "./studio-ui-density";
import { studioWorkModeAllowsRegion } from "./studio-cuttoon-editor/runtime/studio-work-mode-gating";
import { TOOL_BELT_HINTS } from "./StudioToolBeltHints";
import { StudioToolBeltCanvasControls } from "./workspace/StudioToolBeltCanvasControls";
import { StudioToolBeltCreateModeGroups } from "./StudioToolBeltCreateModeGroups";
import { StudioToolBeltQuickActions } from "./StudioToolBeltQuickActions";

import type { StudioToolBeltContentProps } from "./studio-cuttoon-editor/studio-tool-belt-content-types";

export type {
  StudioToolBeltHintMap,
  StudioBgScene,
  StudioFxAsset,
  StudioEmeresTemplate,
  StudioOptionalAssetPacks,
  StudioSceneTemplatePacks,
  StudioSfxPacks,
  FxPickerSection,
  StudioToolBeltContentHandlers,
  StudioToolBeltContentProps,
} from "./studio-cuttoon-editor/studio-tool-belt-content-types";

const STUDIO_CANVAS_IMAGE_ACCEPT =
  "image/*,.bmp,.dib,.tga,.icb,.vda,.vst,.ppm,.pam,.qoi,.tif,.tiff,.hdr";

const toolBtn = (active: boolean) => studioToolButtonClass(active, { dense: true });

/** Icon-only belt buttons: keep the 44px touch-target contract on coarse pointers
 *  (the dense px-3 padding alone leaves a 14–15px glyph at ~40px width). */
const iconToolBtnTouch = "pointer-coarse:min-w-11 pointer-coarse:justify-center";

export const StudioToolBeltContent = memo(function StudioToolBeltContent(
  props: StudioToolBeltContentProps
) {
  const {
    canvasOnlyMode,
    collaborationDocumentLocked,
    collaborationLockMessage,
    hi,
    history,
    historyPanelOpen,
    isFullscreen,
    maximized,
    presentationPanelsHidden,
    setHistoryPanelOpen,
    setZoom,
    uiDensityMode,
    visibleLeftPanelOpen,
    visibleRightPanelOpen,
    toggleWorkspaceWideMode,
    zoom,
    stableHandlers,
  } = props;
  const isWorkspaceWideMode = !visibleLeftPanelOpen && !visibleRightPanelOpen;
  const isUndoDisabled = hi === 0 || collaborationDocumentLocked;
  const isRedoDisabled = hi >= history.length - 1 || collaborationDocumentLocked;
  const {
    enterCanvasOnlyMode,
    fitCanvasToWidth,
    redo,
    resetView,
    setActualPixelView,
    toggleFullscreen,
    toggleMaximize,
    undo,
  } = stableHandlers;

  const fitCanvasToWidthWithFocus = () => {
    fitCanvasToWidth();
    if (!isWorkspaceWideMode && !presentationPanelsHidden) {
      toggleWorkspaceWideMode();
    }
  };

  return (
    <>
        {/* 모바일: 가로 스크롤 가능 힌트(좌측 페이드). 데스크톱에선 숨김. */}
        <span aria-hidden className="pointer-events-none sticky left-0 -ml-1 h-8 w-2 shrink-0 self-stretch bg-gradient-to-r from-panel to-transparent lg:hidden" />
        {/* Quick Actions — undo/redo/history always near the left of the top bar.
            Work-mode gate: composed with the density verdict like every other
            chrome region (studio-work-mode-gating.ts). "quick-actions" is
            never folded by the current work-mode matrix and mode "all" (or an
            unwired host) is the identity, so this renders exactly as before
            until a mode actually folds the region. */}
        {studioUiDensityAllows(uiDensityMode, "quick-actions")
          && studioWorkModeAllowsRegion(props.workMode ?? "all", "quick-actions", props.uiAdvancedToolsExpanded === true) ? (
          <StudioToolBeltQuickActions
            collaborationDocumentLocked={collaborationDocumentLocked}
            collaborationLockMessage={collaborationLockMessage}
            buttonClass={iconToolBtnTouch}
            hi={hi}
            history={history}
            historyPanelOpen={historyPanelOpen}
            isRedoDisabled={isRedoDisabled}
            isUndoDisabled={isUndoDisabled}
            redo={redo}
            setHistoryPanelOpen={setHistoryPanelOpen}
            toolBtn={toolBtn}
            undo={undo}
          />
        ) : null}
        <StudioToolbarDivider />
        <StudioToolBeltCreateModeGroups
          hints={TOOL_BELT_HINTS}
          studioCanvasImageAccept={STUDIO_CANVAS_IMAGE_ACCEPT}
          toolBelt={props}
        />
        {/* 줌·화면 맞춤·캔버스 최대화 — 모바일은 하단 도구막대가 대체 */}
        <StudioToolBeltCanvasControls
          canvasOnlyMode={canvasOnlyMode}
          isFullscreen={isFullscreen}
          maximized={maximized}
          presentationPanelsHidden={presentationPanelsHidden}
          zoom={zoom}
          isWorkspaceWideMode={isWorkspaceWideMode}
          toolBtn={toolBtn}
          setZoom={setZoom}
          enterCanvasOnlyMode={enterCanvasOnlyMode}
          onFitCanvasToWidth={fitCanvasToWidthWithFocus}
          resetView={resetView}
          setActualPixelView={setActualPixelView}
          toggleWorkspaceWideMode={toggleWorkspaceWideMode}
          toggleMaximize={toggleMaximize}
          toggleFullscreen={toggleFullscreen}
          hints={{
            zoomOut: TOOL_BELT_HINTS.zoomOut,
            zoomIn: TOOL_BELT_HINTS.zoomIn,
            actualSize: TOOL_BELT_HINTS.actualSize,
            fitWidth: TOOL_BELT_HINTS.fitWidth,
            resetView: TOOL_BELT_HINTS.resetView,
            workspaceFocus: TOOL_BELT_HINTS.workspaceFocus,
            workspaceRestore: TOOL_BELT_HINTS.workspaceRestore,
            maximizeWindow: TOOL_BELT_HINTS.maximizeWindow,
            restoreWindow: TOOL_BELT_HINTS.restoreWindow,
            fullscreen: TOOL_BELT_HINTS.fullscreen,
            exitFullscreen: TOOL_BELT_HINTS.exitFullscreen,
            canvasOnly: TOOL_BELT_HINTS.canvasOnly,
          }}
        />
    </>
  );
});
