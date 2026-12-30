import { useStudioImageToolInspectorWake } from "../inspector/useStudioImageToolInspectorWake";
import { MousePointer2, X } from "lucide-react";
import { Suspense, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useIsTablet } from "@/shared/hooks/use-media-query";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { StudioObjectLassoToggle } from "../selection/StudioObjectLassoToggle";
import { resolveStudioFocusActiveTool } from "../studio-shell/studio-focus-quick-controls-bridge";
import { focusToolIndicator } from "../studio-shell/studio-focus-tool-indicators";
import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";
import { StudioMainMenu } from "../workspace/StudioMainMenu";
import { projectStudioMainMenuToSevenStandardGroups } from "../studio-main-menu-group-spec";
import { StudioEditorReturnButton } from "../workspace/StudioEditorReturnButton";
import { returnFromStudioEditorInBrowser } from "../workspace/editor-return-navigation";
import { StudioDocumentChromeSlot } from "../studio-shell/StudioDocumentChromeSlot";
import { StudioMenubarStatusSlots } from "../studio-shell/StudioMenubarStatusSlots";
import { installStudioCommandExecutionBindings } from "../hardware/command-execution-registry";
import { StudioDocumentLayoutContext } from "../studio-router/studio-document-layout-context";
import { StudioMobileExpandedToolsDialog } from "./StudioMobileExpandedToolsDialog";
import { useStudioDrawingCommandPresentation } from "./useStudioDrawingCommandPresentation";
import { createStudioDrawingClarityCommandBindings, studioDrawingCommandDestination, studioDrawingCommandItem } from "./StudioDrawingClarityCommands";
import { hasStudioCommandSearchHost, openStudioHelpCenter, requestStudioCommandSearch, subscribeStudioCommandSearchHostReadiness } from "../studio-help-center-channel";
import { requestStudioAllTools } from "../inspector/toolbar-channel";
import { preloadStudioAssetToolPopoverBody, preloadStudioBubbleToolPopoverBody, preloadStudioCutToolPopoverBody } from "../workspace/tool-belt-lazy-ui";
import { StudioDrawingClaritySaveButton } from "./StudioDrawingClaritySaveButton";
import { StudioDrawingClarityMobileBar } from "./StudioDrawingClarityMobileBar";
import { StudioDrawingClarityCoreTools, StudioDrawingClarityHistory } from "./StudioDrawingClarityCoreTools";
import { StudioDrawingClarityMore } from "./StudioDrawingClarityMore";
import { requestStudioDrawingReliability } from "./studio-drawing-assistance-channel";
import { requestStudioShellFloatingLayoutManagerOpen } from "../studio-shell/studio-shell-floating-layout-events";
import { useStudioDrawingClarity, type DrawingClarityState, type StudioDrawingClarityPanel } from "./StudioDrawingClarityContext";
import { createStudioDrawingOptionCommandBindings, type StudioDrawingOptionActions } from "./studio-drawing-option-commands";
import { StudioDrawingDocumentPopover, type StudioDrawingDocumentStageAction } from "./StudioDrawingDocumentPopover";
import { studioUiDensityAllows } from "../studio-ui-density";
import { StudioDrawingClarityMenuPopover } from "./StudioDrawingClarityMenuPopover";
import type { StudioDrawingMenuQuickAction } from "./StudioDrawingClarityMenuPopover";
import { StudioWorkflowStageCompassPopover, type StudioHeaderWorkflowStageKey } from "./StudioWorkflowStageCompassPopover";
import { useStudioCanvasOnlyKey } from "./use-studio-canvas-only-key";
import { useStudioClarityTabletShell } from "./use-studio-clarity-tablet-shell";
import { parseStudioWorkspaceRoute } from "../project/workspace-route";
import { runStudioStageTransition as runStageViewTransition } from "./StudioDrawingClarityBarStageTransition";
import { useStudioManualSaveConfirm } from "./StudioDrawingClarityBarSaveConfirm";
import { useStudioLivePresence } from "../live/studio-live-collaboration-context";
import {
  StudioDrawingPreviewContext,
  useStudioDrawingPreviewContext,
} from "./studio-drawing-preview-context";
import type { LightingDnaPresetId } from "../toolchain/studio-lighting-dna-lookbook";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";
import { StudioActionButton } from "./StudioActionButton";
import { StudioStageLens } from "./StudioStageLens";
import { useStudioProgressiveDisclosure } from "./useStudioProgressiveDisclosure";

import "./StudioDrawingClarity.css";
import "./StudioDrawingClarityMenuPopover.css";
import "./StudioDrawingJewelChrome.css";
import "./StudioDrawingClarityBarLook.css";

const LazyStudioDrawingClarityPaneMenu = lazyRetry(
  () => import("./StudioDrawingClarityBarPaneMenu").then((module) => ({ default: module.StudioDrawingClarityPaneMenu })),
  "StudioDrawingClarityBarPaneMenu",
);
const LazyStudioDrawingClarityExport = lazyRetry(
  () => import("./StudioDrawingClarityExport").then((module) => ({ default: module.StudioDrawingClarityExport })),
  "StudioDrawingClarityExport",
);
const LazyStudioCanvasPreviewAndRhythmOverlay = lazyRetry(
  () =>
    import("./StudioCanvasPreviewAndRhythmOverlay").then((module) => ({
      default: module.StudioCanvasPreviewAndRhythmOverlay,
    })),
  "StudioCanvasPreviewAndRhythmOverlay",
);
const LazyStudioDrawingQuickErgonomicsBar = lazyRetry(
  () => import("./StudioDrawingQuickErgonomicsBar").then((module) => ({ default: module.StudioDrawingQuickErgonomicsBar })),
  "StudioDrawingQuickErgonomicsBar",
);
const LazySelectionOptions = lazyRetry(() => import("./StudioDrawingSelectionOptions"), "StudioDrawingSelectionOptions");

const LazyStudioShareAndInviteDialog = lazyRetry(
  () => import("./StudioShareAndInviteDialog"),
  "StudioShareAndInviteDialog",
);

const LazyStudioDrawingProjectTools = lazyRetry(
  () => import("./StudioDrawingProjectTools").then((module) => ({ default: module.StudioDrawingProjectTools })),
  "StudioDrawingProjectTools",
);

const EDITOR_SELECTOR = '[data-studio-editor="true"]';
interface ExpandedToolsLaunch {
  readonly scope: string;
  readonly owner: HTMLElement;
  readonly trigger: HTMLElement;
  readonly initialQuery: string;
}

/** 메뉴와 같은 명령 바인딩과 저장 책임을 쓰는 기본 드로잉 화면이다. */
export function StudioDrawingClarityBar({ session: s, projectUtilities }: { readonly session: StudioCuttoonEditorViewSession; readonly projectUtilities?: ReactNode }) {
  useStudioImageToolInspectorWake(s.studioMobileEditingDockHandlers.openInspectorRoute);
  useStudioManualSaveConfirm();
  const clarity = useStudioDrawingClarity();
  const documentLayout = useContext(StudioDocumentLayoutContext);
  const expandedScope = JSON.stringify(documentLayout
    ? [s.studioAuthUserId, documentLayout.documentKey, documentLayout.liveRoomParam ?? documentLayout.instantWorkId]
    : [s.studioAuthUserId, s.location.pathname, s.location.search]);
  const expandedScopeRef = useRef(expandedScope);
  expandedScopeRef.current = expandedScope;
  const [expansion, setExpansion] = useState<{ scope: string; launch: ExpandedToolsLaunch | null }>(() => ({ scope: expandedScope, launch: null }));
  if (expansion.scope !== expandedScope) setExpansion({ scope: expandedScope, launch: null });
  const launch = expansion.scope === expandedScope ? expansion.launch : null;
  const pendingExpansion = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => pendingExpansion.current?.abort(), [expandedScope]);
  const openExpandedTools = (trigger: HTMLElement, initialQuery = ""): void => {
    const owner = trigger.closest<HTMLElement>(EDITOR_SELECTOR);
    if (expandedScopeRef.current !== expandedScope || !owner?.isConnected) return;
    s.setMobileSheet(null);
    pendingExpansion.current?.abort();
    const pending = new AbortController();
    pendingExpansion.current = pending;
    const listener = { signal: pending.signal, capture: true };
    owner.ownerDocument.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && !event.isComposing) pending.abort();
    }, listener);
    owner.ownerDocument.addEventListener("pointerdown", (event) => {
      if (event.target instanceof Node && !trigger.contains(event.target)) pending.abort();
    }, listener);
    // More's native dialog closes first. The existing Back owner must observe the empty
    // layer before the next dialog mounts, including a warm drawer module.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!pending.signal.aborted && expandedScopeRef.current === expandedScope
        && owner.isConnected && (!trigger.isConnected || trigger.closest(EDITOR_SELECTOR) === owner)) {
        // The native dialog restores focus here. The old sheet's fallback pen would open its coach over the canvas.
        if (initialQuery && trigger.isConnected) trigger.focus({ preventScroll: true });
        setExpansion({ scope: expandedScope, launch: { scope: expandedScope, owner, trigger, initialQuery } });
      }
      pending.abort();
    }));
  };
  const closeExpandedTools = (request: ExpandedToolsLaunch): void => {
    if (expandedScopeRef.current !== request.scope) return;
    setExpansion((current) => current.launch === request ? { ...current, launch: null } : current);
    requestAnimationFrame(() => {
      if (expandedScopeRef.current !== request.scope || !request.owner.isConnected) return;
      const doc = request.owner.ownerDocument;
      if (doc.activeElement && doc.activeElement !== doc.body) return;
      const invoker = request.trigger.isConnected ? request.trigger
        : request.owner.querySelector<HTMLElement>('[data-studio-clarity-more-trigger="true"][aria-controls="studio-drawing-clarity-mobile-menu"], [data-studio-clarity-more-trigger="true"][aria-controls="studio-drawing-clarity-more-menu"]');
      if (invoker?.closest(EDITOR_SELECTOR) === request.owner) invoker.focus({ preventScroll: true });
      if (doc.activeElement === doc.body) {
        request.owner.querySelector<HTMLElement>('[data-studio-drawing-clarity-header="true"]')?.focus({ preventScroll: true });
      }
    });
  };
  const outputRef = useRef<HTMLElement | null>(null);
  const shareTriggerRef = useRef<HTMLElement | null>(null);
  const previewTriggerRef = useRef<HTMLElement | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [previewOverlayOpen, setPreviewOverlayOpen] = useState(false);
  const [activeLightingPresetId, setActiveLightingPresetId] = useState<LightingDnaPresetId | null>(null);
  const rememberExportTrigger = (trigger: HTMLElement | null) => { outputRef.current = trigger; };
  const togglePreviewOverlay = (trigger?: HTMLElement | null) => {
    if (trigger) previewTriggerRef.current = trigger;
    setPreviewOverlayOpen((open) => !open);
  };
  const closePreviewOverlay = () => setPreviewOverlayOpen(false);
  const openShare = (trigger: HTMLElement) => {
    shareTriggerRef.current = trigger;
    setShareOpen(true);
  };
  const openComments = () => {
    if (s.openStudioCommentInbox) {
      s.openStudioCommentInbox();
      return;
    }
    s.setCommentsOpen?.(true);
  };
  const previewContextValue = useMemo(
    () => ({
      session: s,
      previewOverlayOpen,
      togglePreviewOverlay,
      closePreviewOverlay,
      activeLightingPresetId,
      setActiveLightingPresetId,
    }),
    [activeLightingPresetId, previewOverlayOpen, s],
  );
  const isTablet = useIsTablet();
  return <StudioDrawingPreviewContext.Provider value={previewContextValue}>
    {s.isMobile && !isTablet
      ? <StudioDrawingClarityMobileBar session={s} onOpenExpandedTools={openExpandedTools} onOpenShare={openShare} onExportTrigger={rememberExportTrigger} />
      : <StudioDrawingClarityDesktopBar session={s} shareOpen={shareOpen} onOpenShare={openShare} onExportTrigger={rememberExportTrigger} />}
    {launch ? <StudioMobileExpandedToolsDialog projectId={`mobile-expanded-tools:${launch.scope}`} initialQuery={launch.initialQuery} onClose={() => closeExpandedTools(launch)} /> : null}
    {clarity?.panel === "commands" ? (
      <Suspense fallback={null}><LazyStudioDrawingProjectTools session={s}>{projectUtilities}</LazyStudioDrawingProjectTools></Suspense>
    ) : s.projectActionsOpen ? <Suspense fallback={null}><div hidden>{projectUtilities}</div></Suspense> : null}
    {s.exportMenuOpen ? <Suspense fallback={null}><LazyStudioDrawingClarityExport session={s} triggerRef={outputRef} /></Suspense> : null}
    {previewOverlayOpen ? (
      <Suspense fallback={null}>
        <LazyStudioCanvasPreviewAndRhythmOverlay
          open={previewOverlayOpen}
          onClose={closePreviewOverlay}
          session={s}
          activeLightingPresetId={activeLightingPresetId}
          onChangeLightingPreset={setActiveLightingPresetId}
          returnFocus={() => previewTriggerRef.current}
        />
      </Suspense>
    ) : null}
    {shareOpen ? (
      <Suspense fallback={null}>
        <LazyStudioShareAndInviteDialog
          documentTitle={s.title ?? ""}
          instantDrawingSession={s}
          openCommentCount={s.openStudioCommentCount ?? 0}
          returnFocus={() => shareTriggerRef.current}
          onClose={() => setShareOpen(false)}
          onOpenTeamPanel={() => s.setTeamPanelOpen(true)}
          onOpenComments={openComments}
          onOpenExport={() => { rememberExportTrigger(shareTriggerRef.current); s.setExportMenuOpen(true); }}
        />
      </Suspense>
    ) : null}
  </StudioDrawingPreviewContext.Provider>;
}

function StudioDrawingClarityDesktopBar({
  session: s,
  shareOpen,
  onOpenShare,
  onExportTrigger,
}: {
  readonly session: StudioCuttoonEditorViewSession;
  readonly shareOpen: boolean;
  readonly onOpenShare: (trigger: HTMLElement) => void;
  readonly onExportTrigger: (trigger: HTMLElement | null) => void;
}) {
  // 태블릿 셸: 기기 안내는 메뉴에서 연다. 진입 표시가 있으면 떠 있는 '기기 안내' 알약을 숨긴다(StudioDrawingClarity.css).
  const tabletShell = useStudioClarityTabletShell();
  const tabletRoute = parseStudioWorkspaceRoute(s.location), tabletGuideSurface = tabletShell && tabletRoute.valid ? tabletRoute.surface : undefined;
  const clarity = useStudioDrawingClarity(), bt = useBilingual("studio.drawingClarity");
  const peerCount = useStudioLivePresence().peers.length;
  // `캔버스만 보기`(기본 `) — 메뉴의 같은 항목을 불러 페이지 단축키·메뉴와 같은 길로 들어간다.
  const canvasOnlyItem = s.studioMainMenuGroups.flatMap((group) => group.items).find((menuItem) => menuItem.id === "canvas-only" && !menuItem.disabled);
  useStudioCanvasOnlyKey(s.appSettings?.shortcuts?.["toggle-chrome"], canvasOnlyItem ? () => canvasOnlyItem.onSelect() : () => s.setCanvasOnlyMode(true));
  const previewCtx = useStudioDrawingPreviewContext();
  const searchReady = useSyncExternalStore(subscribeStudioCommandSearchHostReadiness, hasStudioCommandSearchHost, () => false);
  const [searchOrigin, setSearchOrigin] = useState<string | null>(null);
  const documentScope = JSON.stringify([s.currentWorkspaceOwnerScope, s.location.pathname, s.workId, s.remixId]);
  const inspectorVisible = clarity?.active && clarity.panel === "layers";
  useEffect(() => {
    if (searchOrigin === null) return;
    if (!inspectorVisible || searchOrigin !== documentScope) setSearchOrigin(null);
    else if (searchReady && requestStudioCommandSearch({ scope: "all" })) setSearchOrigin(null);
  }, [documentScope, inspectorVisible, searchOrigin, searchReady]);
  const moreRef = useRef<HTMLElement>(null);
  const commandPresentation = useStudioDrawingCommandPresentation(s, false);
  const langCode = bt("ko", "en") === "en" ? "en" : "ko";
  const standardSevenGroups = useMemo(() => {
    const revealed = s.studioMainMenuGroups.map((group) => ({
      ...group,
      items: group.items.map((item) => {
        const reveal = commandPresentation && studioDrawingCommandDestination(item.commandId, commandPresentation);
        return reveal && !item.disabled ? { ...studioDrawingCommandItem(item), onSelect: () => { reveal(); item.onSelect(); } } : item;
      }),
    }));
    return projectStudioMainMenuToSevenStandardGroups(revealed, { lang: langCode });
  }, [s.studioMainMenuGroups, commandPresentation, langCode]);
  const filterItems = useMemo(() => {
    const filterGroup = s.studioMainMenuGroups.find((group) => group.id === "filter");
    if (!filterGroup) return undefined;
    return filterGroup.items.map((item) => {
      const reveal = commandPresentation && studioDrawingCommandDestination(item.commandId, commandPresentation);
      return reveal && !item.disabled ? { ...item, onSelect: () => { reveal(); item.onSelect(); } } : item;
    });
  }, [s.studioMainMenuGroups, commandPresentation]);
  const openSearch = (trigger?: HTMLElement) => {
    if (requestStudioCommandSearch({ scope: "all" })) return;
    const fallbackTrigger =
      trigger && trigger.isConnected
        ? trigger
        : (typeof document !== "undefined"
            ? (document.querySelector<HTMLElement>('[data-studio-clarity-omnibox="true"]') ?? document.body)
            : undefined);
    if (fallbackTrigger) clarity?.reveal("layers", fallbackTrigger);
    setSearchOrigin(documentScope);
  };
  // 행2에서 옮긴 옵션 토글도 검색(F1·⌘K)에서 바로 실행되도록 같은 설치에 붙인다.
  const { isProExpanded, toggleProDisclosure } = useStudioProgressiveDisclosure({
    uiDensityMode: s.uiDensityMode,
    isDrawingStroke: Boolean(s.drawingRef?.current),
    isDrawingStrokeRef: s.drawingRef,
    disclosureShortcut: "Alt+Backquote",
    onChangeDensity: (next) => s.studioMenubarContentHandlers.setStudioUiDensity?.(next),
    onOpenCommandSearch: openSearch,
  });
  const [optionActions, setOptionActions] = useState<StudioDrawingOptionActions | null>(null);
  useEffect(() => {
    if (!commandPresentation) return;
    return installStudioCommandExecutionBindings([
      ...createStudioDrawingClarityCommandBindings(s.studioMainMenuGroups, commandPresentation),
      ...createStudioDrawingOptionCommandBindings(optionActions, langCode),
    ]);
  }, [s.studioMainMenuGroups, commandPresentation, optionActions, langCode]);
  if (!clarity) return null;
  const openHistory = () => {
    s.setHistoryPanelOpen?.(true);
  };
  const drawingBlocked = s.activeSurfaceReviewLocked || s.pageEditLocked || (s.canvasInteractionBlocked && s.scopedCanvasDrawingAvailable !== true);
  // 간단히: 상시 보조 버튼(미리보기·수정이력·저장·더보기·페이지 칩)은 제목 팝오버·메뉴·검색으로. 집중: 메뉴·검색·옵션 줄까지 접는다.
  const extras = studioUiDensityAllows(s.uiDensityMode, "chrome-extras");
  const working = studioUiDensityAllows(s.uiDensityMode, "working-rows");
  // 도구를 고른 직후에는 다음 입력에서 대상 그림을 찾는다. 그때도 지금 쥔 도구를 보인다.
  const selection = s.tool === "select" && s.pixelTool
    ? focusToolIndicator(resolveStudioFocusActiveTool({
        tool: s.tool, drawMode: s.drawMode, pixelTool: s.pixelTool, pixelForceCircle: s.pixelForceCircle, pixelToolArmed: true,
      }))
    : null;
  const selectionButton = selection && (
    <button type="button" data-studio-active-selection={s.pixelTool}
      className={working ? "studio-drawing-ergonomics-chip" : "studio-drawing-clarity-button"}
      aria-pressed="true" aria-label={bt(`${selection[1]} 끝내기`, `Exit ${selection[2]}`)}
      title={bt("일반 선택으로 돌아가기", "Return to object selection")}
      onClick={() => s.activatePrimaryCanvasTool("select")}>
      <ActionIcon icon={MousePointer2} glyph={selection[0]} size={19} />
      <span>{bt(selection[1], selection[2])}</span><X aria-hidden size={13} />
    </button>
  );
  const stagesInHeader = studioUiDensityAllows(s.uiDensityMode, "workflow-stages");
  // 7메뉴 펼침은 '전체'만. 간단히는 `메뉴` 하나(같은 메뉴를 팝오버로), 집중은 메뉴 없음.
  const menusInline = working && studioUiDensityAllows(s.uiDensityMode, "header-menus-inline");
  const pageLabel = s.studioMenubarActivePageLabel.trim() && s.studioMenubarActivePageLabel.trim() !== s.title.trim()
    ? s.studioMenubarActivePageLabel : `${bt("페이지", "Page")} ${s.activePageIndex + 1}`;
  const layersButton = studioLayersButton(clarity, s);
  const documentStages: readonly StudioDrawingDocumentStageAction[] = stagesInHeader ? [] : [
    { id: "story", label: pageLabel, pressed: clarity.panel === "pages", run: (trigger) => clarity.open("pages", trigger) },
    { id: "bg3d", label: bt("3D 배경", "3D background"), pressed: Boolean(s.bg3dOpen), run: () => s.studioLeftToolRailHandlers?.toggleBg3dEditor?.() },
    { id: "draw", label: bt("그리기", "Draw"), pressed: s.tool === "draw", disabled: drawingBlocked, run: () => s.activatePrimaryCanvasTool?.("draw", "pen") },
    { id: "lettering", label: bt("말풍선·식자", "Bubbles and text"), pressed: s.menu === "bubble", run: () => { preloadStudioBubbleToolPopoverBody(); s.setMenu("bubble"); } },
  ];
  // 간단히: 첫 화면은 뒤로·제목·되돌리기·다시·⋯·레이어·내보내기만. 찾기·함께·전문 도구·모든 도구는 ⋯ 서랍 맨 위 줄로.
  const drawerQuick = working && !extras;
  const isMacPlatform = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/iu.test(navigator.platform || navigator.userAgent);
  const quickKey = isMacPlatform ? "⌘K" : "Ctrl+K";
  const shareName = `${bt("함께", "Together")}${peerCount > 0 ? ` ${peerCount}` : ""} · ${bt("공유·초대", "Share & Invite")}${peerCount > 0 ? ` · ${bt(`동료 ${peerCount}명 접속 중`, `${peerCount} collaborators here`)}` : ""}`;
  const menuQuick: readonly StudioDrawingMenuQuickAction[] | undefined = drawerQuick ? [
    { id: "search", label: bt("찾기", "Find"), shortcut: `${quickKey} · F1`, ariaLabel: `${bt("도구나 기능 찾기", "Find a tool or feature")} ${quickKey}`,
      icon: <StudioToolArtwork tool="search" />, dataAttributes: { "data-studio-clarity-omnibox": "true", "data-studio-clarity-find-tools": "true" }, run: (trigger) => openSearch(trigger) },
    { id: "share", label: bt("함께", "Together"), ariaLabel: shareName, icon: <StudioToolArtwork tool="share" />,
      dataAttributes: { "data-studio-share-invite-trigger": "true", "data-studio-peer-count": String(peerCount) }, run: (trigger) => onOpenShare(trigger) },
    { id: "all-tools", label: bt("모든 도구", "All tools"), icon: <StudioToolArtwork tool="tools" />, run: requestStudioAllTools },
    { id: "pro", label: isProExpanded ? bt("기본 도구만", "Simple tools") : bt("전문 도구", "Pro tools"), pressed: isProExpanded, shortcut: "Alt+`",
      icon: <StudioToolArtwork tool="brush" />, dataAttributes: { "data-studio-pro-disclosure-toggle": "true" }, run: () => toggleProDisclosure() },
  ] : undefined;
  const densityMenuItem = (id: string) => s.studioMainMenuGroups.flatMap((group) => group.items).find((menuItem) => menuItem.id === id && !menuItem.disabled)?.onSelect;
  const densityFocus = densityMenuItem("density-focus"), densityFull = densityMenuItem("density-full");
  const hasUtilityButtons = Boolean((working && !drawerQuick) || extras);
  return <>
    <div id="studio-menubar" role="region" tabIndex={-1} aria-label={bt("드로잉 도구와 저장", "Drawing tools and save")}
      data-studio-app-menubar="true" data-studio-drawing-clarity-header="true" data-studio-single-bar-height="44" data-studio-device-guide-entry={tabletGuideSurface} data-studio-has-document-trigger="true" data-studio-header-has-utilities={hasUtilityButtons ? "true" : "false"} className="studio-drawing-clarity-header">
      <div className="studio-drawing-header-zone studio-drawing-header-zone--brand" data-studio-header-zone="identity">
        <StudioEditorReturnButton variant="lane" onReturn={returnFromStudioEditorInBrowser} />
        <div className="studio-drawing-clarity-title" data-studio-has-document-trigger="true">
          <h1 className="sr-only" title={s.title}>{s.title.trim() || bt("제목 없는 원고", "Untitled draft")}</h1>
          <StudioDrawingDocumentPopover session={s} stages={documentStages} onTroubleshoot={requestStudioDrawingReliability}
            densityFallback={{ focus: densityFocus ? () => densityFocus() : undefined, full: densityFull ? () => densityFull() : undefined }} />
          <StudioDocumentChromeSlot />
        </div>
        {/* 되돌리기·다시는 모든 화면 구성에서 제목 오른쪽 같은 자리 */}
        <StudioDrawingClarityHistory session={s} />
      </div>
      {/* 1240px 아래 및 1280~1999px(5단계 스위처 우선 노출 구간)에서는 같은 `메뉴` 단추가 7대 메뉴 입구가 된다(CSS로만 드러남). */}
      {working ? <StudioDrawingClarityMenuPopover groups={standardSevenGroups} ariaLabel={bt("표준 7대 메뉴", "Standard 7 menus")} onFocusFileTrigger={onExportTrigger} narrowOnly={menusInline} quick={menuQuick} /> : null}
      {menusInline ? <nav className="studio-drawing-classic-menubar" data-studio-standard-seven-menu="true" data-studio-header-zone="menubar" onFocusCapture={(event) => {
        if (event.target instanceof HTMLElement && event.target.dataset.studioMainMenuTrigger === "file") onExportTrigger(event.target);
      }} aria-label={bt("표준 7대 메뉴", "Standard 7 menus")}>
        <StudioMainMenu groups={standardSevenGroups} presentation="quick" surface="action" ariaLabel={bt("표준 7대 메뉴", "Standard 7 menus")} />
      </nav> : null}
      {stagesInHeader ? <div className="studio-drawing-workflow-switcher" role="group" data-studio-workflow-switcher="true" aria-label={bt("5단계 제작 공정", "5-stage production workflow")}>
        <StudioStageLens
          workMode={s.workMode ?? "draw"}
          locale={langCode}
          isDrawingStroke={Boolean(s.drawingRef?.current)}
          saveSyncStore={s.saveSyncStore}
          saving={s.saving}
          readOnly={Boolean(s.collaborationDocumentLocked)}
          rejectedStrokeCount={s.rejectedStrokeCount}
          onSelectWorkMode={(mode) => runStageViewTransition(() => s.setWorkMode?.(mode))}
          onRequestSave={() => {
            if (s.requestSaveFlush) s.requestSaveFlush();
            else void s.studioMenubarContentHandlers.handleSave("draft");
          }}
        />
        <StudioWorkflowStageCompassPopover
          activeStageKey={
            s.exportMenuOpen
              ? "export"
              : shareOpen
                ? "review"
                : s.bg3dOpen
                  ? "bg3d"
                  : clarity.panel === "pages"
                    ? "story"
                    : "draw"
          }
          activeToolCommandId={s.tool === "draw" ? "tool.pen" : s.menu === "bubble" ? "workflow.lettering" : undefined}
          onActivateStage={(stageKey: StudioHeaderWorkflowStageKey, trigger: HTMLElement) => {
            runStageViewTransition(() => {
              if (stageKey === "story") clarity.open("pages", trigger);
              else if (stageKey === "bg3d") s.studioLeftToolRailHandlers?.toggleBg3dEditor?.();
              else if (stageKey === "draw" && !drawingBlocked) s.activatePrimaryCanvasTool?.("draw", "pen");
              else if (stageKey === "review") onOpenShare(trigger);
              else if (stageKey === "export") { onExportTrigger(trigger); s.setExportMenuOpen(true); }
            });
          }}
        />
      </div> : null}
      <div className="studio-drawing-header-utility-cluster" role="group" data-studio-header-zone="utilities" data-studio-utility-empty={hasUtilityButtons ? undefined : "true"} aria-label={bt("빠른 검색과 미리보기", "Quick search and preview")}>
        {working && !drawerQuick ? (() => {
          return (
            <button type="button" data-studio-clarity-omnibox="true" data-studio-clarity-find-tools="true" className="studio-drawing-omnibox"
              aria-label={`${bt("도구나 기능 찾기", "Find a tool or feature")} ${quickKey}`} aria-keyshortcuts="Control+K Meta+K F1" aria-haspopup="dialog"
              data-tooltip={bt("도구나 기능 찾기", "Find a tool or feature")} data-tooltip-shortcut={`${quickKey} · F1`}
              onClick={(event) => openSearch(event.currentTarget)}>
              <StudioToolArtwork tool="search" /><span className="studio-drawing-omnibox-placeholder">{bt("도구나 기능 찾기", "Find a tool or feature")}</span><kbd aria-hidden="true">{quickKey}</kbd>
            </button>
          );
        })() : null}
        {extras ? <button
          type="button"
          data-studio-clarity-preview-btn="true"
          aria-expanded={Boolean(previewCtx?.previewOverlayOpen)}
          aria-haspopup="dialog"
          className="studio-drawing-clarity-button studio-drawing-clarity-compact-btn studio-drawing-clarity-preview-btn"
          onClick={(event) => {
            if (previewCtx) {
              previewCtx.togglePreviewOverlay(event.currentTarget);
              return;
            }
            s.studioMenubarContentHandlers?.openScrollPreview?.();
          }}
          data-tooltip={bt("미리보기", "Preview")}
        >
          <StudioToolArtwork tool="frame" /><span>{bt("미리보기", "Preview")}</span>
        </button> : null}
        {extras ? <button type="button" data-studio-clarity-history-btn="true" className="studio-drawing-clarity-button studio-drawing-clarity-compact-btn" onClick={openHistory} data-tooltip={bt("수정이력", "History")}>
          <StudioToolArtwork tool="history" /><span>{bt("수정이력", "History")}</span>
        </button> : null}
        {working && !drawerQuick ? (
          <StudioActionButton
            active={isProExpanded}
            pressed={isProExpanded}
            data-studio-pro-disclosure-toggle="true"
            onClick={toggleProDisclosure}
            aria-label={isProExpanded ? bt("기본 도구만 보기", "Use simple tools") : bt("전문 도구 펼치기", "Show pro tools")}
            className="px-2.5 text-xs"
          >
            <span>{isProExpanded ? bt("전문가", "Pro") : bt("기본", "Simple")}</span>
          </StudioActionButton>
        ) : null}
      </div>
      <span role="separator" aria-orientation="vertical" className="studio-drawing-header-divider" aria-hidden="true" />
      <div className="studio-drawing-header-action-cluster" role="group" data-studio-header-zone="actions" aria-label={bt("저장, 공유 및 출고", "Save, share, and export")}>
        {extras && !stagesInHeader ? <StudioDrawingClaritySaveButton session={s} /> : null}
        <StudioMenubarStatusSlots ids={["endurance"]} />
        {working && !extras ? <button type="button" data-studio-clarity-layers-btn="true" className="studio-drawing-clarity-button studio-drawing-clarity-compact-btn" aria-expanded={layersButton.shown} onClick={(event) => layersButton.press(event.currentTarget)} data-tooltip={bt("레이어", "Layers")}>
          <StudioToolArtwork tool="layers" /><span>{bt("레이어", "Layers")}</span>
        </button> : null}
        {working && !drawerQuick ? <button type="button" data-studio-share-invite-trigger="true" className="studio-drawing-clarity-button studio-drawing-clarity-share" aria-label={shareName} onClick={(event) => onOpenShare(event.currentTarget)} data-studio-peer-count={peerCount}
          data-tooltip={bt("함께", "Together")}>
          <StudioToolArtwork tool="share" /><span>{bt("함께", "Together")}</span>{peerCount > 0 ? <span className="studio-drawing-share-peers" aria-hidden="true">{peerCount}</span> : null}
        </button> : null}
        {/* 집중 화면은 옵션 줄이 접히므로, 일반 모드로 돌아가는 단추는 늘 보이는 머리줄에 둔다. */}
        {working ? null : <span id="studio-document-quick-mode-slot" className="shrink-0 empty:hidden" />}
        {/* 옵션 줄이 접힌 화면에서도 켜 둔 올가미를 끌 수 있게 한다. 줄이 펴져 있으면 CSS가 숨긴다. */}
        {selection ? !working && selectionButton : s.tool === "select" && <StudioObjectLassoToggle whileOn className="studio-drawing-clarity-button studio-lasso-while-on" />}
        <button type="button" data-studio-clarity-export-btn="true" className="studio-drawing-clarity-button studio-drawing-clarity-export" onClick={(event) => { onExportTrigger(event.currentTarget); s.setExportMenuOpen(true); }}
          data-tooltip={bt("내보내기", "Export")}>
          <StudioToolArtwork tool="export" /><span>{bt("내보내기", "Export")}</span>
        </button>
        {extras ? <StudioDrawingClarityMore id="studio-drawing-clarity-more-menu" hostId="studio-drawing-clarity-desktop-more-slot" purpose={bt("작업 설정과 도움말", "Work settings and help")} presentation="tasks" triggerRef={moreRef} filterItems={filterItems} panel={clarity.panel} actions={[
          { id: "layers", label: bt("레이어·속성 보기", "View layers and properties"), run: (trigger) => { clarity.reveal("layers", trigger); s.studioMobileEditingDockHandlers.openInspectorRoute({ primary: "layers" }); } },
          { id: "brush", label: bt("펜·브러시 설정", "Pen and brush settings"), run: (trigger) => clarity.reveal("brush", trigger) },
          { id: "pages", label: bt("페이지 보기", "View pages"), run: (trigger) => clarity.reveal("pages", trigger) },
          { id: "preview", label: bt("미리보기 · 독자 뷰", "Previews & reader view"), run: (trigger) => previewCtx ? previewCtx.togglePreviewOverlay(trigger) : s.studioMenubarContentHandlers?.openScrollPreview?.() },
          { id: "assets", label: bt("소재 찾기", "Find assets"), run: () => { clarity.close(); preloadStudioAssetToolPopoverBody(); s.setMenu("asset"); } },
          { id: "export", label: bt("원고 내보내기", "Export draft"), run: (trigger) => { clarity.close(); onExportTrigger(trigger); s.setExportMenuOpen(true); } },
          { id: "team", label: bt("함께 작업", "Work together"), run: () => s.setTeamPanelOpen(true) },
          { id: "all", label: bt("전체 도구", "All tools"), run: requestStudioAllTools },
          { id: "search", label: bt("도구·기능 검색", "Search tools and features"), run: (trigger) => openSearch(trigger) },
          { id: "windows", label: bt("프로젝트·창 도구", "Project and window tools"), run: (trigger) => clarity.reveal("commands", trigger) },
          { id: "help", label: bt("사용 방법", "How to use"), run: () => openStudioHelpCenter({ section: "current-tool" }) },
          { id: "view", label: bt("화면과 작업 환경", "Display and workspace"), run: requestStudioShellFloatingLayoutManagerOpen },
          { id: "status", label: bt("저장·화면 문제 해결", "Save and display troubleshooting"), run: requestStudioDrawingReliability },
        ]} /> : null}
      </div>
    </div>
    {/* 집중: 옵션 줄은 비우되 선택 작업 자리는 남긴다. 고른 그림이 없으면 CSS가 접고, 있으면 캔버스 위에 띄운다. */}
    <div tabIndex={-1} className="studio-drawing-clarity-context-row" data-studio-floating-context-strip="true" data-studio-context-row-quiet={working ? undefined : "true"}>
      {extras ? <button type="button" className="studio-drawing-page-position" data-studio-instrument-pod="page" onClick={(event) => clarity.open("pages", event.currentTarget)}>
        {pageLabel}<span aria-hidden>⌄</span>
      </button> : null}
      {working ? <span id="studio-document-quick-mode-slot" className="shrink-0 empty:hidden" /> : null}
      {working && s.tool === "select" ? selectionButton ?? <StudioObjectLassoToggle className="studio-drawing-ergonomics-chip" /> : null}
      <div className="studio-drawing-selected-tools">
        <button type="button" className="studio-drawing-ergonomics-chip" onClick={event => clarity.open("brush", event.currentTarget)}>
          <StudioToolArtwork tool="brush" /><span>{bt("브러시", "Brushes")}</span>
        </button>
      </div>
      <div ref={selection ? null : clarity.setSelectionHost} className="studio-drawing-selection-slot">
        {working && selection && <Suspense fallback={null}><LazySelectionOptions session={s} /></Suspense>}
      </div>
      {working ? <Suspense fallback={null}><LazyStudioDrawingQuickErgonomicsBar session={s} onOptionActions={setOptionActions} hidePreviewToggle={extras} /></Suspense> : null}
    </div>
    {searchOrigin === documentScope && inspectorVisible ? <p role="status" className="px-3 py-1 text-xs text-fg-2">{bt("검색을 여는 중", "Opening search")}</p> : null}
  </>;
}

export function StudioDrawingClarityPaneHeading({ panel }: { readonly panel: StudioDrawingClarityPanel }) {
  const clarity = useStudioDrawingClarity(), bt = useBilingual("studio.drawingClarity");
  const title = panel === "layers" ? bt("레이어·속성", "Layers and properties") : panel === "brush" ? bt("펜·브러시", "Pens and brushes") : bt("페이지", "Pages");
  return <header className="studio-drawing-clarity-pane-heading" data-studio-shortcut-boundary="true"><h2 tabIndex={-1} data-clarity-pane-heading>{title}</h2>
    <span className="studio-drawing-clarity-pane-heading-actions">
      {panel === "layers" ? (
        <Suspense fallback={<span className="studio-drawing-clarity-button" data-studio-clarity-pane-more="true" aria-hidden="true" />}>
          <LazyStudioDrawingClarityPaneMenu paneLabel={title} />
        </Suspense>
      ) : null}
      <button type="button" className="studio-drawing-clarity-button" onClick={() => clarity?.close()} aria-label={`${title} · ${bt("닫기", "Close")}`}><X size={18} aria-hidden /></button>
    </span></header>;
}

/**
 * 머리 줄과 도구 줄의 레이어 단추. 레이어 목록을 보여 주고, 이미 보고 있으면 칸을 닫는다.
 * 같은 칸의 속성 탭을 보던 중이면 닫지 않고 탭만 바꾼다.
 */
function studioLayersButton(clarity: DrawingClarityState, s: StudioCuttoonEditorViewSession) {
  const shown = clarity.panel === "layers" && s.inspectorLayout?.primary === "layers";
  const press = (trigger: HTMLElement) => {
    if (shown) {
      // 속성 경로는 열지 않는다. 그 요청이 방금 닫은 칸을 다시 편다.
      clarity.close({ preserveFocus: true });
      trigger.focus({ preventScroll: true });
      return;
    }
    clarity.reveal("layers", trigger);
    s.studioMobileEditingDockHandlers.openInspectorRoute({ primary: "layers" });
  };
  return { shown, press };
}

export function StudioDrawingClarityRail({ session: s, pinnedHostRef }: { readonly session: StudioCuttoonEditorViewSession; readonly pinnedHostRef?: (host: HTMLDivElement | null) => void }) {
  const clarity = useStudioDrawingClarity(), bt = useBilingual("studio.drawingClarity"), isTablet = useIsTablet();
  if (!clarity?.active || (s.isMobile && !isTablet)) return null;
  // 간단히·집중: 레일 7(선택·펜·지우개·채우기·컷·말풍선·모든 도구). 색은 옵션 줄, 레이어는 행1, 3D·핀 댓글은 메뉴·검색으로.
  const compactRail = !studioUiDensityAllows(s.uiDensityMode, "chrome-extras");
  const layersButton = studioLayersButton(clarity, s);
  return <nav tabIndex={-1} className="studio-drawing-clarity-rail" data-studio-rail-width="48" aria-label={bt("기본 그리기", "Basic drawing")}>
    <StudioDrawingClarityCoreTools
      session={{ ...s, clarityPanel: clarity.panel }} pinnedHostRef={pinnedHostRef} compact={compactRail}
      layersShown={layersButton.shown} onOpenLayers={layersButton.press}
      v4Actions={{
        onSelectTool: () => s.activatePrimaryCanvasTool?.("select"),
        onOpenFill: (trigger) => {
          const wasActive = Boolean(s.advancedFillActive || s.advancedFillArmed);
          s.studioLeftToolRailHandlers.toggleAdvancedFill();
          if (!wasActive) {
            clarity.reveal("layers", trigger);
            s.studioMobileEditingDockHandlers.openInspectorRoute({ primary: "properties", image: "fill" });
          }
        },
        onOpenCutSplit: () => {
          preloadStudioCutToolPopoverBody();
          s.setMenu("cut");
        },
        onOpenBubble: () => {
          preloadStudioBubbleToolPopoverBody();
          s.setMenu("bubble");
        },
        onToggleBg3d: () => s.studioLeftToolRailHandlers.toggleBg3dEditor(),
        onPlacePinComment: () => {
          if (s.startStudioCommentPlacementSession) {
            s.startStudioCommentPlacementSession();
            return;
          }
          s.setCommentsOpen?.(true);
        },
        onOpenAllTools: requestStudioAllTools,
      }}
    />
  </nav>;
}
