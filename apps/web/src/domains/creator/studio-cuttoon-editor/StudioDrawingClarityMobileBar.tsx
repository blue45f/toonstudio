import { ArrowLeftRight, Eye, Lasso, Maximize2, Minimize2, Scan, Share2 } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { toggleStudioObjectLasso, useStudioObjectSelectShape } from "../selection/studio-object-select-shape";
import { setStudioWorkspaceDeviceOverride, updateStudioWorkspaceLiveLayout, updateStudioWorkspacePreferences } from "../studio-workspaces";
import { StudioEditorReturnButton } from "../workspace/StudioEditorReturnButton";
import { returnFromStudioEditorInBrowser } from "../workspace/editor-return-navigation";
import { StudioDocumentChromeSlot } from "../studio-shell/StudioDocumentChromeSlot";
import { requestStudioMobileDeviceGuide } from "../studio-shell/mobile-device-guide-channel";
import { requestStudioShellFloatingLayoutManagerOpen } from "../studio-shell/studio-shell-floating-layout-events";
import { parseStudioWorkspaceRoute } from "../project/workspace-route";
import { installStudioCommandExecutionBindings } from "../hardware/command-execution-registry";
import { hasStudioCommandSearchHost, requestStudioCommandSearch, subscribeStudioCommandSearchHostReadiness } from "../studio-help-center-channel";
import { requestStudioAllTools } from "../inspector/toolbar-channel";
import { openStudioSupergapRuntimeHub } from "../runtime-leaves/studio-capability-runtime-hub-lazy-bridge";
import { preloadStudioAssetToolPopoverBody, preloadStudioCutToolPopoverBody } from "../workspace/tool-belt-lazy-ui";
import { preloadStudioInspectorDrawingSurface } from "../inspector/inspector-aside-loader";
import { useStudioDrawingCommandPresentation } from "./useStudioDrawingCommandPresentation";
import { createStudioDrawingClarityCommandBindings } from "./StudioDrawingClarityCommands";
import { StudioDrawingClarityMobileHelp } from "./StudioDrawingClarityMobileHelp";
import { StudioDrawingClarityMore } from "./StudioDrawingClarityMore";
import type { StudioDrawingClarityQuickAction } from "./StudioDrawingClarityMore";
import { StudioDrawingMobileDocumentSheet } from "./StudioDrawingMobileDocumentSheet";
import type { StudioDrawingDocumentPopoverSession } from "./StudioDrawingDocumentPopover";
import { requestStudioDrawingReliability } from "./studio-drawing-assistance-channel";
import { useStudioDrawingClarity } from "./StudioDrawingClarityContext";
import { useStudioDrawingPreviewContext } from "./studio-drawing-preview-context";
import { useStudioMobileOptionCommandBindings } from "./use-studio-mobile-option-command-bindings";
import type { StudioMobileOptionCommandSession } from "./use-studio-mobile-option-command-bindings";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import "./StudioDrawingMobileWorkspace.css";
import "./StudioDrawingMobileZoomPill.css";

export type StudioDrawingClarityMobileSession = Omit<StudioDrawingDocumentPopoverSession, "studioMenubarContentHandlers"> & Pick<StudioCuttoonEditorViewSession,
  "title" | "studioMenubarActivePageLabel" | "studioMainMenuGroups" | "setMobileSheet" | "setMenu" | "location" | "activePageIndex"
  | "mobileSheet" | "setHistoryPanelOpen" | "setExportMenuOpen" | "setTeamPanelOpen" | "setTutorialHubOpen" | "appSettings" | "saveSyncStore"
  | "mobileImmersive" | "mobileQuickActionsButton" | "workspaceControlSide" | "workspaceState" | "currentStudioWorkspaceDeviceKind">
  & Partial<Pick<StudioCuttoonEditorViewSession, "activeSurfaceReviewLocked" | "pageEditLocked" | "tool" | "activatePrimaryCanvasTool" | "advancedFillActive" | "studioLeftToolRailHandlers" | "zoom" | "effScale" | "zoomLocked" | "viewTransformSuppressed">>
  & Omit<StudioMobileOptionCommandSession, "studioOptionsBarsHandlers">
  & {
    readonly studioOptionsBarsHandlers?: StudioMobileOptionCommandSession["studioOptionsBarsHandlers"];
    readonly studioMobileEditingDockHandlers: Pick<StudioCuttoonEditorViewSession["studioMobileEditingDockHandlers"], "openInspectorRoute">;
    readonly studioMenubarContentHandlers: StudioDrawingDocumentPopoverSession["studioMenubarContentHandlers"]
      & Pick<StudioCuttoonEditorViewSession["studioMenubarContentHandlers"], "changeMobileImmersiveMode" | "persistStudioWorkspaceState">
      & Partial<Pick<StudioCuttoonEditorViewSession["studioMenubarContentHandlers"],
        "openScrollPreview" | "openReaderPreview" | "openStoryboardGrid" | "openContinuityCheck" | "openTimelapse" | "toggleAnimationTimeline" | "zoomToFit">>;
  };

/**
 * 폰 상단은 `← 제목 ●저장 점 … 내보내기` 세 가지만 둔다. 저장·페이지·이름은 제목을 눌러 여는 '원고 정보' 시트,
 * 미리보기·공유·전체 화면·엄지 메뉴는 하단 독 더보기 시트 맨 위 한 줄, 모든 명령 검색은 그 시트 맨 끝 한 줄에 있다.
 */
export function StudioDrawingClarityMobileBar({
  session: s,
  onOpenExpandedTools,
  onOpenShare,
  onExportTrigger,
}: {
  readonly session: StudioDrawingClarityMobileSession;
  readonly onOpenExpandedTools: (trigger: HTMLElement, initialQuery?: string) => void;
  /** 공유 창을 닫으면 이 트리거(폰에서는 더보기)로 초점이 돌아간다. 초점만 쓰므로 단추가 아니어도 된다. */
  onOpenShare?(trigger: HTMLElement): void;
  readonly onExportTrigger?: (trigger: HTMLElement) => void;
}) {
  const clarity = useStudioDrawingClarity(), bt = useBilingual("studio.drawingClarity");
  const previewCtx = useStudioDrawingPreviewContext();
  const moreRef = useRef<HTMLElement>(null);
  const mobileProSearch = clarity?.mobileProSearch;
  useLayoutEffect(() => {
    if (!mobileProSearch) return;
    // 작업 패널이 닫혀도 남는 더보기 버튼에서 같은 전문 도구 창을 연다.
    mobileProSearch.current = (query) => {
      const trigger = moreRef.current;
      if (!trigger?.isConnected) return false;
      onOpenExpandedTools(trigger, query);
      return true;
    };
    return () => { mobileProSearch.current = null; };
  }, [mobileProSearch, onOpenExpandedTools]);
  const leftHanded = s.workspaceControlSide === "left";
  const toggleHandedness = () => {
    const side = leftHanded ? "right" : "left";
    const device = s.currentStudioWorkspaceDeviceKind();
    const next = updateStudioWorkspacePreferences(s.workspaceState, { mobileControlSide: side });
    // 도크는 기본값을, 엄지 메뉴는 기기별 손 위치를 우선한다. 이미 따로 정한 기기만 함께 바꾼다.
    const layout = next.liveLayout;
    s.studioMenubarContentHandlers.persistStudioWorkspaceState(
      device && layout.deviceOverrides[device]?.controlSide
        ? updateStudioWorkspaceLiveLayout(next, setStudioWorkspaceDeviceOverride(layout, device, { controlSide: side }))
        : next,
    );
  };
  const route = parseStudioWorkspaceRoute(s.location), guideSurface = route.valid ? route.surface : null;
  const [helpOpen, setHelpOpen] = useState(false);
  const poseCommand = s.studioMainMenuGroups.find((group) => group.id === "3d")?.items.find((item) => item.commandId === "insert.character-3d");
  const menuItems = s.studioMainMenuGroups.flatMap(group => group.items);
  const brushLibrary = menuItems.find(item => item.commandId === "brush.saved-library");
  const commandPresentation = useStudioDrawingCommandPresentation(s, true);
  const { setMenu, studioMobileEditingDockHandlers } = s;
  const openInspector = useCallback(() => {
    preloadStudioInspectorDrawingSurface();
    setMenu(null);
    const openTaskDialog = typeof document !== "undefined"
      ? document.querySelector<HTMLDialogElement>("dialog[open][data-studio-drawing-task]")
      : null;
    if (openTaskDialog) {
      if (typeof openTaskDialog.close === "function") openTaskDialog.close();
      else openTaskDialog.removeAttribute("open");
    }
    studioMobileEditingDockHandlers.openInspectorRoute({ primary: "layers" }, "props");
  }, [setMenu, studioMobileEditingDockHandlers]);
  // 옵션 줄 명령(손떨림·도형 스냅·화면 넓게 등)도 같은 설치에 넣어 검색 Enter가 도움말 대신 실행되게 한다.
  const optionBindings = useStudioMobileOptionCommandBindings(s, bt("ko", "en") === "en" ? "en" : "ko");
  useEffect(() => {
    if (!commandPresentation) return;
    return installStudioCommandExecutionBindings([
      ...createStudioDrawingClarityCommandBindings(s.studioMainMenuGroups, commandPresentation),
      ...optionBindings,
    ]);
  }, [s.studioMainMenuGroups, commandPresentation, optionBindings]);
  const searchReady = useSyncExternalStore(subscribeStudioCommandSearchHostReadiness, hasStudioCommandSearchHost, () => false);
  const [searchRequested, setSearchRequested] = useState(false);
  const toggleFill = s.studioLeftToolRailHandlers?.toggleAdvancedFill;
  const openSearch = () => {
    s.setMobileSheet("props");
    setSearchRequested(true);
  };
  useEffect(() => {
    if (!searchRequested) return;
    if (s.mobileSheet !== "props") setSearchRequested(false);
    else if (searchReady && requestStudioCommandSearch({ scope: "all" })) setSearchRequested(false);
  }, [s.mobileSheet, searchReady, searchRequested]);
  const closeHelp = () => { setHelpOpen(false); moreRef.current?.focus({ preventScroll: true }); };
  const pageLabel = s.studioMenubarActivePageLabel.trim() && s.studioMenubarActivePageLabel.trim() !== s.title.trim()
    ? s.studioMenubarActivePageLabel : `${bt("페이지", "Page")} ${s.activePageIndex + 1}`;
  const lassoing = useStudioObjectSelectShape() === "lasso";
  const quick: StudioDrawingClarityQuickAction[] = [
    { id: "preview", icon: Eye, label: bt("미리보기", "Preview"), dataAttributes: { "data-studio-clarity-preview-btn": "true" },
      run: (trigger) => { if (previewCtx) previewCtx.togglePreviewOverlay(trigger); else s.studioMenubarContentHandlers.openScrollPreview?.(); } },
    { id: "share", icon: Share2, label: bt("공유", "Share"), dataAttributes: { "data-studio-mobile-share-invite": "true" },
      run: (trigger) => { if (onOpenShare) onOpenShare(trigger); else s.setTeamPanelOpen(true); } },
    { id: "app-mode", icon: s.mobileImmersive ? Minimize2 : Maximize2, pressed: s.mobileImmersive, dataAttributes: { "data-studio-mobile-app-mode": "true" },
      label: s.mobileImmersive ? bt("전체 화면 끄기", "Exit full screen") : bt("전체 화면", "Full screen"),
      run: () => s.studioMenubarContentHandlers.changeMobileImmersiveMode(!s.mobileImmersive) },
    { id: "object-lasso", icon: Lasso, pressed: s.tool === "select" && lassoing, label: bt("올가미로 고르기", "Lasso select"), dataAttributes: { "data-studio-object-lasso": "true" },
      run: () => toggleStudioObjectLasso(s.tool === "select", () => s.activatePrimaryCanvasTool?.("select")) },
    { id: "handedness", icon: ArrowLeftRight, pressed: leftHanded, label: bt("왼손 배치", "Left-handed"), dataAttributes: { "data-studio-mobile-handedness": "true" },
      run: toggleHandedness },
  ];
  if (!clarity) return null;
  // 손가락 확대는 손을 뗀 뒤 한 번만 zoom에 반영되므로 확대 중이나 획을 긋는 동안에는 이 줄이 다시 그려지지 않는다.
  const { zoomToFit } = s.studioMenubarContentHandlers;
  const zoomPercent = Math.round((s.effScale ?? s.zoom ?? 1) * 100);
  const zoomLabel = `${bt("배율", "Zoom")} ${zoomPercent}%`;
  return <>
    <div id="studio-menubar" role="region" tabIndex={-1} aria-label={bt("원고와 저장", "Draft and save")}
      data-studio-app-menubar="true" data-studio-drawing-clarity-header="true" data-studio-drawing-clarity-mobile-header="true"
      data-studio-device-guide-entry={guideSurface ?? undefined}
      className="studio-drawing-clarity-header studio-drawing-clarity-mobile-header">
      <StudioEditorReturnButton variant="lane" onReturn={returnFromStudioEditorInBrowser} />
      <div className="studio-drawing-clarity-title flex-1 min-w-0 leading-tight" data-studio-has-mobile-document-trigger="true">
        <h1 className="sr-only" title={s.title}>{s.title.trim() || bt("제목 없는 원고", "Untitled draft")}</h1>
        <StudioDrawingMobileDocumentSheet session={s} pageLabel={pageLabel} onTroubleshoot={requestStudioDrawingReliability}
          onOpenPages={() => s.setMobileSheet("pages")} />
        <StudioDocumentChromeSlot />
      </div>
      <button
        type="button"
        data-studio-clarity-export-btn="true"
        className="studio-drawing-clarity-button studio-drawing-clarity-mobile-export"
        onClick={(event) => {
          s.setMobileSheet(null);
          onExportTrigger?.(event.currentTarget);
          s.setExportMenuOpen(true);
        }}
        title={bt("원고 내보내기 (PNG·PSD)", "Export draft (PNG·PSD)")}
      >
        <span>{bt("내보내기", "Export")}</span>
      </button>
      <StudioDrawingClarityMore id="studio-drawing-clarity-mobile-menu" hostId="studio-drawing-clarity-mobile-more-slot" purpose={bt("도구와 도움말", "Tools and help")} presentation="tasks" triggerRef={moreRef} filterItems={s.studioMainMenuGroups.find(group => group.id === "filter")?.items}
        selectionItems={menuItems} quick={quick} quickNode={s.mobileQuickActionsButton} quickModeSlot onSearchAll={openSearch} actions={[
        { id: "pages", label: bt("페이지 보기", "View pages"), run: () => s.setMobileSheet("pages") },
        { id: "layers", label: bt("레이어·속성 보기", "View layers and properties"), run: openInspector },
        ...(s.activatePrimaryCanvasTool && !s.activeSurfaceReviewLocked && !s.pageEditLocked ? [{
          id: "shape", label: bt("도형 그리기", "Draw shapes"), run: () => {
            s.setMenu(null);
            s.activatePrimaryCanvasTool?.("draw", "shape");
            s.setMobileSheet("draw");
          },
        }] : []),
        { id: "history", label: bt("저장 기록", "Save history"), run: () => { s.setMobileSheet(null); s.setHistoryPanelOpen?.(true); } },
        ...(toggleFill ? [{ id: "fill", label: s.advancedFillActive ? bt("채우기 끄기", "Turn off fill") : bt("채우기", "Fill"), run: () => { s.setMobileSheet(null); toggleFill(); } }] : []),
        { id: "cut", label: bt("컷 넣기·나누기", "Add and split cuts"), run: () => { s.setMobileSheet(null); preloadStudioCutToolPopoverBody(); s.setMenu("cut"); } },
        { id: "bubble", label: bt("말풍선·대사", "Speech bubbles and dialogue"), run: () => { s.setMobileSheet(null); s.setMenu("bubble"); } },
        { id: "assets", label: bt("소재 찾기", "Find assets"), run: () => { s.setMobileSheet(null); preloadStudioAssetToolPopoverBody(); s.setMenu("asset"); } },
        { id: "export", label: bt("원고 내보내기", "Export draft"), run: (trigger) => { s.setMobileSheet(null); onExportTrigger?.(trigger); s.setExportMenuOpen(true); } },
        ...(brushLibrary && !brushLibrary.disabled ? [{ id: "brush", label: bt("내 브러시 관리", "Manage my brushes"), run: () => { s.setMobileSheet(null); brushLibrary.onSelect(); } }] : []),
        ...(poseCommand && !poseCommand.disabled ? [{ id: "character3d", label: bt("3D 캐릭터 작업실", "3D Character Studio"), run: () => { s.setMobileSheet(null); poseCommand.onSelect(); } }] : []),
        { id: "all", label: bt("전체 도구", "All tools"), run: (trigger) => { s.setMobileSheet(null); requestStudioAllTools(trigger); } },
        { id: "expanded", label: bt("확장 전문 도구", "Expanded tools"), run: (trigger) => { if (trigger === moreRef.current) onOpenExpandedTools(trigger); } },
        { id: "team", label: bt("함께 작업", "Work together"), run: () => s.setTeamPanelOpen(true) },
        { id: "windows", label: bt("프로젝트·창 도구", "Project and window tools"), run: (trigger) => clarity.reveal("commands", trigger) },
        { id: "help", label: bt("그리기·손가락 안내", "Drawing and touch guide"), run: () => setHelpOpen(true) },
        { id: "device", label: bt("이 기기에서 할 수 있는 작업", "Tasks available on this device"), run: (trigger) => { if (guideSurface) requestStudioMobileDeviceGuide(`studio-editor-${guideSurface}`, trigger); } },
        { id: "view", label: bt("화면과 작업 환경", "Display and workspace"), run: requestStudioShellFloatingLayoutManagerOpen },
        { id: "engine", label: bt("엔진 상태", "Engine status"), run: (trigger) => {
          s.setMobileSheet(null);
          openStudioSupergapRuntimeHub(() => moreRef.current ?? trigger);
        } },
        { id: "status", label: bt("저장·화면 문제 해결", "Save and display troubleshooting"), run: requestStudioDrawingReliability },
        // 정상인 자가 진단 칩은 폰에서 숨어 있다. 같은 창을 여기서 연다(정적 의존을 늘리지 않게 지연 import).
        { id: "session", label: bt("세션 자가 진단", "Session self-check"), run: () => { s.setMobileSheet(null); void import("../session-endurance/StudioEnduranceGuardChip").then((module) => module.requestStudioSessionSelfCheck()); } },
      ]} />
    </div>
    {zoomToFit && (s.zoom ?? 1) > 1.01 ? <div className="studio-drawing-mobile-zoom-anchor">
      <button type="button" data-studio-mobile-zoom-pill="true" className="studio-drawing-mobile-zoom-pill"
        disabled={Boolean(s.zoomLocked || s.viewTransformSuppressed)}
        aria-label={`${zoomLabel} · ${bt("원고 전체 보기", "Fit draft")}`} onClick={() => zoomToFit()}>
        <Scan size={16} aria-hidden /><span>{zoomLabel}</span>
      </button>
    </div> : null}
    {helpOpen ? <StudioDrawingClarityMobileHelp touch={s.appSettings.touch} onClose={closeHelp} onTutorial={() => { setHelpOpen(false); s.setTutorialHubOpen(true); }} /> : null}
  </>;
}
