/**
 * 24종 `ui-ready` 확장 전문 도구 인터랙티브 마운트 스테이지.
 *
 * 동적 로드된 `loadedModule[primaryExportName]` 컴포넌트를 실스토어 라이브 어댑터
 * (`localStorage` + `toonstudio:expanded-tool-commit` + `studio-planning-store`)와
 * 양방향 동기화해 마운트한다(`import type` 전용으로 정적 번들 영향 0바이트).
 */
import { ArrowRightLeft, Layers } from "lucide-react";
import { createElement, useEffect, useState, type ComponentType, type ReactElement } from "react";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";
import type { StudioAnimCanvasOverlayProps } from "../animation/StudioAnimCanvasOverlay";
import type { StudioBg3dWallCutawayToggleProps } from "../bg3d/StudioBg3dWallCutawayToggle";
import type { Studio3dHeadMixerPanelProps } from "../character-platform/sculpt-workspace/Studio3dHeadMixerPanel";
import type { StudioBodyRatioMatrixPadProps } from "../character-platform/sculpt-workspace/StudioBodyRatioMatrixPad";
import type { StudioCharacterInlineQuickBarProps } from "../comic/StudioCharacterInlineQuickBar";
import { StudioExpandedKnife } from "./StudioExpandedKnife";
import type { StudioFreshIdeasV2WorkbenchCardProps } from "../editorial-remix/EditorialRemixWorkbenchCard";
import type { FreshIdeasThreeCutStoryboardPacket } from "../editorial-remix/storyboard/cut-seed-packet";
import type { StudioAdjustmentLayerInspectorProps } from "../layer/StudioAdjustmentLayerInspector";
import type { StudioBlendIfPanelProps } from "../layer/StudioBlendIfPanel";
import type { StudioParametricEmotionBubblePanelProps } from "../lettering/StudioParametricEmotionBubblePanel";
import type { StudioStoryEditorFindReplaceProps } from "../lettering/StudioStoryEditorFindReplace";
import type { StudioAiProposalDiffGateProps } from "../planning/StudioAiProposalDiffGate";
import type { StudioSixPerspectiveReviewDrawerProps } from "../planning/StudioSixPerspectiveReviewDrawer";
import type { StudioStoryThreeViewWorkspaceProps } from "../planning/StudioStoryThreeViewWorkspace";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useStudioDocumentGuide } from "../reader-preview/StudioDocumentGuideContext";
import { requestStudioShadingAssistOpen, studioShadingAssistRouteNoticeKey } from "../shading/studio-shading-assist-open-request";
import "../shading/studio-shading-depth-i18n";
import type { StudioShadingLightBallOverlayProps } from "../shading/StudioShadingLightBallOverlay";
import type { Studio3dRadialPieMenuProps } from "../scene-3d/viewport-ui/Studio3dRadialPieMenu";
import type { StudioUnified3dStageShellProps } from "../scene-3d/viewport-ui/StudioUnified3dStageShell";
import type { StudioOnCanvasMeshWarpOverlayProps } from "../transform/StudioOnCanvasMeshWarpOverlay";
import type { StudioHandPoseTrianglePadProps } from "../vrm/StudioHandPoseTrianglePad";
import type { StudioSurfaceBoundStrokeControlsProps } from "../vrm/StudioSurfaceBoundStrokeControls";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { StudioCanvasConsistencyDockProps } from "./StudioCanvasConsistencyDock";
import {
  buildUnderpaintingCanvasImageElements,
  mergeUnderpaintingLayersIntoPages,
} from "../fill/studio-underpainting-canvas-bridge";
import type { StudioUnderpaintingColorizePanelProps } from "../fill/StudioUnderpaintingColorizePanel";
import type { StudioSelectionContextPromptBarProps } from "./StudioSelectionContextPromptBar";
import type { StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";
import { useStudioLiveCanvasBridge } from "./studio-live-canvas-bridge-context";
import { mergeSeededDialoguePagesIntoLiveCanvasPages } from "./studio-seeded-canvas-pages-merge";
import {
  STUDIO_CANVAS_ZONES,
  STUDIO_STORY_LIVING_SPEC_UPDATED_EVENT,
  commitDialoguePagesToLivePlanning,
  commitExpandedLiveWorkspace,
  commitUnderpaintingJob,
  dispatchCanvasZoneDragTransfer,
  readDialoguePagesFromLivePlanning,
  readExpandedLiveWorkspace,
  readProjectStoryLivingSpecRecord,
  resolveActiveExpandedProjectId,
  subscribeExpandedToolCommits,
  writeProjectStoryLivingSpecRecord,
  type StudioCanvasZoneId,
  type StudioExpandedLiveWorkspaceState,
} from "./studio-expanded-tool-live-adapters";
import {
  createSampleAnimCamera,
  createSampleBodyAndHairState,
  createSampleCharacterInlineState,
  createSampleCornerQuad,
  createSampleHandFingerLocks,
  createSampleHeadMixerState,
  createSampleLightBallState,
  createSampleLightTableState,
  createSampleMeshLattice,
  createSampleSelectionPromptItems,
  createSampleSurfaceStrokeConfig,
  createSampleSurfaceStrokes,
  createSampleWallCutawayConfig,
} from "./studio-expanded-tool-ui-samples";

function renderModuleComponent<P extends object>(mod: Record<string, unknown>, exportName: string, props: P, instanceKey?: string): ReactElement | null {
  const candidate = mod[exportName];
  if (typeof candidate !== "function") return null;
  return createElement(candidate as ComponentType<P>, instanceKey ? { ...props, key: instanceKey } : props);
}

export interface StudioExpandedToolUiStageProps {
  readonly loaderId: StudioEcosystemLoaderId;
  readonly primaryExportName: string;
  readonly loadedModule: Record<string, unknown>;
  readonly projectId?: string;
  readonly onBack: () => void;
  readonly onCloseDrawer?: () => void;
  readonly onActivity: (message: string) => void;
  /** 열린 2D Konva 캔버스 페이지에 시드·수정된 프레임 및 다중 꼬리 말풍선을 실행취소 지원 단일 커밋으로 반영한다. */
  readonly onCommitSeededCanvasPages?: (pages: readonly PageState[], summary: string) => boolean | void;
}

const CHIP_BTN = "min-h-11 rounded-lg border px-2.5 text-xs font-medium transition-colors";
const CHIP_IDLE = "border-line bg-card text-fg-2 hover:bg-raised";
const CHIP_ACTIVE = "border-accent bg-accent/10 text-accent";

export function StudioExpandedToolUiStage({
  loaderId,
  primaryExportName,
  loadedModule,
  projectId,
  onBack,
  onActivity,
  onCloseDrawer,
  onCommitSeededCanvasPages,
}: StudioExpandedToolUiStageProps): ReactElement | null {
  const documentGuide = useStudioDocumentGuide();
  const liveCanvas = useStudioLiveCanvasBridge();
  const bt = useBilingual("StudioExpandedToolUiStage");
  const t = useT();
  // A mounted canvas owns its document identity; the drawer may only carry a project or fallback id.
  const resolvedProjectId = resolveActiveExpandedProjectId(
    loaderId === "story-find-replace-panel" ? liveCanvas?.projectId ?? projectId : projectId ?? liveCanvas?.projectId,
  );
  const [workspace, setWorkspace] = useState<StudioExpandedLiveWorkspaceState>(() => readExpandedLiveWorkspace(resolvedProjectId));
  const [dialoguePages, setDialoguePages] = useState(() => readDialoguePagesFromLivePlanning(resolvedProjectId));
  const [storyRecord, setStoryRecord] = useState(() => readProjectStoryLivingSpecRecord(resolvedProjectId));
  const [latestFreshIdeasPacket, setLatestFreshIdeasPacket] = useState<FreshIdeasThreeCutStoryboardPacket | null>(null);

  const [lightBall, setLightBall] = useState(createSampleLightBallState);
  const [headMixer, setHeadMixer] = useState(createSampleHeadMixerState);
  const [bodyHair, setBodyHair] = useState(createSampleBodyAndHairState);
  const [handSide, setHandSide] = useState<"left" | "right">("right");
  const [handPoint, setHandPoint] = useState({ x: 0.5, y: 0.25 });
  const [handLocks, setHandLocks] = useState(createSampleHandFingerLocks);
  const [strokeConfig, setStrokeConfig] = useState(createSampleSurfaceStrokeConfig);
  const [strokes, setStrokes] = useState(createSampleSurfaceStrokes);
  const [cutawayConfig, setCutawayConfig] = useState(createSampleWallCutawayConfig);
  const [pieMenuId, setPieMenuId] = useState<"mode" | "shading" | "snap" | "favorites">("mode");
  const [pieOpen, setPieOpen] = useState(true);
  const [stage3dId, setStage3dId] = useState<"build" | "pose" | "shot" | "live-ink">("build");
  const [animFrame, setAnimFrame] = useState(1);
  const [lightTable, setLightTable] = useState(createSampleLightTableState);
  const [animCamera, setAnimCamera] = useState(createSampleAnimCamera);
  const [showSafeZones, setShowSafeZones] = useState(true);

  useEffect(() => {
    setWorkspace(readExpandedLiveWorkspace(resolvedProjectId));
    setDialoguePages(readDialoguePagesFromLivePlanning(resolvedProjectId));
    setStoryRecord(readProjectStoryLivingSpecRecord(resolvedProjectId));
    const unsubscribeCommits = subscribeExpandedToolCommits((envelope) => {
      if (envelope.projectId !== resolvedProjectId) return;
      setWorkspace(readExpandedLiveWorkspace(resolvedProjectId));
      setDialoguePages(readDialoguePagesFromLivePlanning(resolvedProjectId));
    });
    const onStoryUpdated = () => setStoryRecord(readProjectStoryLivingSpecRecord(resolvedProjectId));
    window.addEventListener(STUDIO_STORY_LIVING_SPEC_UPDATED_EVENT, onStoryUpdated);
    return () => {
      unsubscribeCommits();
      window.removeEventListener(STUDIO_STORY_LIVING_SPEC_UPDATED_EVENT, onStoryUpdated);
    };
  }, [resolvedProjectId]);

  const commitWorkspace = (
    targetLoader: StudioEcosystemLoaderId,
    summaryKo: string,
    updater: (prev: StudioExpandedLiveWorkspaceState, now: string) => StudioExpandedLiveWorkspaceState,
    payload?: Readonly<Record<string, unknown>>,
  ) => {
    const { state } = commitExpandedLiveWorkspace(resolvedProjectId, targetLoader, summaryKo, updater, { payload });
    setWorkspace(state);
    onActivity(summaryKo);
  };

  const commitStorySpec = (summaryKo: string, updater: (prev: StorySpecState) => StorySpecState) => {
    setStoryRecord(writeProjectStoryLivingSpecRecord(resolvedProjectId, { ...storyRecord, state: updater(storyRecord.state) }));
    onActivity(summaryKo);
  };

  const handleZoneTransfer = (
    fromZone: StudioCanvasZoneId,
    toZone: StudioCanvasZoneId,
    item: { readonly itemId: string; readonly label: string; readonly kind: "layer" | "cut" | "character" | "background" | "prop" },
  ) => {
    setWorkspace(dispatchCanvasZoneDragTransfer(resolvedProjectId, { ...item, fromZone, toZone }));
    onActivity(`${item.label} 항목을 4구역 드래그 브리지로 전송했어요.`);
  };

  /** 화면을 다시 그리기 전에 확정된 편집까지 든 원고. */
  const readCanvasPages = (): readonly PageState[] => liveCanvas?.readPages?.() ?? liveCanvas?.pages ?? [];

  const commitSeededPagesToCanvas = (
    incomingPages: StudioStoryEditorFindReplaceProps["pages"],
    summaryKo: string,
  ): boolean => {
    const baseCanvasPages = readCanvasPages();
    const targetPageId = liveCanvas?.currentPageId ?? baseCanvasPages[0]?.id ?? "page-1";
    const mergedPages = mergeSeededDialoguePagesIntoLiveCanvasPages(
      baseCanvasPages,
      targetPageId,
      incomingPages,
    );
    if (onCommitSeededCanvasPages) {
      return onCommitSeededCanvasPages(mergedPages, summaryKo) !== false;
    }
    if (liveCanvas) {
      return liveCanvas.commitPages(mergedPages);
    }
    return false;
  };

  switch (loaderId) {
    case "shading-assist-panel":
      // 예제 그림 무대에서 "레이어를 만들었어요"라고 알리던 거짓 경로 대신, 선택한 그림 레이어의 실제 자동 명암을 연다(REA 9회차).
      return (
        <div className="space-y-2 rounded-xl border border-line bg-card p-3 text-xs" data-studio-expanded-shading-assist="true">
          <p className="leading-relaxed text-fg-2">{t("studio.shadingDepth.expanded.body", "자동 음영 보조는 선택한 그림 레이어에서 실제로 동작해요.")}</p>
          <button type="button" className={cn(CHIP_BTN, CHIP_IDLE, "font-semibold")} onClick={() => {
            const routed = requestStudioShadingAssistOpen("depth");
            const [noticeKey, noticeKo] = studioShadingAssistRouteNoticeKey(routed.outcome);
            onActivity(t(noticeKey, { reason: routed.reason ?? "" }, noticeKo));
            if (routed.outcome === "opened" || routed.outcome === "opening") onCloseDrawer?.();
          }}>
            {t("studio.shadingDepth.expanded.open", "선택한 그림에서 열기")}
          </button>
        </div>
      );
    case "shading-light-ball-overlay":
      return renderModuleComponent<StudioShadingLightBallOverlayProps>(loadedModule, primaryExportName, {
        variant: "embedded", value: lightBall,
        onChange: (patch) => { setLightBall((prev) => ({ ...prev, ...patch })); onActivity("광원 볼 각도와 림라이트 강도를 조정했어요."); },
      });
    case "panel-knife-section":
      return <StudioExpandedKnife
        key={JSON.stringify([liveCanvas?.projectId, liveCanvas?.currentPageId])}
        target={liveCanvas?.knife}
        onCloseDrawer={onCloseDrawer}
      />;
    case "parametric-emotion-bubble-panel":
      return renderModuleComponent<StudioParametricEmotionBubblePanelProps>(loadedModule, primaryExportName, {
        onInsertBalloon: liveCanvas?.addShapedBubble && ((balloon) => {
          if (!liveCanvas.addShapedBubble?.(balloon)) return;
          onActivity(bt("말풍선을 원고에 넣었어요.", "Added the balloon to your page."));
          onCloseDrawer?.();
        }),
      });
    case "head-mixer-3d-panel":
      return renderModuleComponent<Studio3dHeadMixerPanelProps>(loadedModule, primaryExportName, {
        state: headMixer, onChange: (next) => { setHeadMixer(next); onActivity("3D 두상 스타일 혼합 비율을 조정했어요."); },
      });
    case "body-ratio-matrix-pad":
      return renderModuleComponent<StudioBodyRatioMatrixPadProps>(loadedModule, primaryExportName, {
        state: bodyHair, onChange: (next) => { setBodyHair(next); onActivity("체형 비율과 헤어 구성을 변경했어요."); },
      });
    case "hand-pose-triangle-pad":
      return renderModuleComponent<StudioHandPoseTrianglePadProps>(loadedModule, primaryExportName, {
        side: handSide, point: handPoint, lockedFingers: handLocks,
        onChangeSide: (nextSide) => { setHandSide(nextSide); onActivity(nextSide === "left" ? "왼손 포즈로 전환했어요." : "오른손 포즈로 전환했어요."); },
        onChangePoint: (pt) => { setHandPoint(pt); onActivity("손 포즈 삼각형 좌표를 조정했어요."); },
        onToggleFingerLock: (finger) => { setHandLocks((prev) => ({ ...prev, [finger]: !prev[finger] })); onActivity("손가락 개별 잠금을 전환했어요."); },
      });
    case "surface-bound-stroke-controls":
      return renderModuleComponent<StudioSurfaceBoundStrokeControlsProps>(loadedModule, primaryExportName, {
        config: strokeConfig, strokes, lastBuildTimeMs: 1.4,
        onChangeConfig: (next) => { setStrokeConfig(next); onActivity("3D 표면 직드로잉 설정을 변경했어요."); },
        onUndoStroke: () => { setStrokes((prev) => prev.slice(0, -1)); onActivity("마지막 표면 획을 되돌렸어요."); },
        onClearStrokes: () => { setStrokes([]); onActivity("표면 획 목록을 비웠어요."); },
      });
    case "bg3d-wall-cutaway-toggle":
      return renderModuleComponent<StudioBg3dWallCutawayToggleProps>(loadedModule, primaryExportName, {
        config: cutawayConfig,
        onChange: (next) => { setCutawayConfig(next); onActivity(next.enabled ? "앞벽 자동 숨김을 켰어요." : "모든 벽을 고정 표시해요."); },
        onResetOverrides: () => { setCutawayConfig(createSampleWallCutawayConfig()); onActivity("벽 표시 설정을 초기화했어요."); },
      });
    case "radial-pie-3d-menu": {
      const menuTabs = [["mode", "모드"], ["shading", "음영"], ["snap", "스냅"], ["favorites", "즐겨찾기"]] as const;
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {menuTabs.map(([id, label]) => (
              <button key={id} type="button" onClick={() => { setPieMenuId(id); setPieOpen(true); }} className={cn(CHIP_BTN, pieMenuId === id ? CHIP_ACTIVE : CHIP_IDLE)}>
                {label}
              </button>
            ))}
          </div>
          <div className="relative mx-auto h-[300px] w-full max-w-[320px] overflow-hidden rounded-xl border border-line bg-panel">
            {pieOpen ? (
              renderModuleComponent<Studio3dRadialPieMenuProps>(loadedModule, primaryExportName, {
                open: true, menuId: pieMenuId, origin: { x: 150, y: 150 }, radiusPx: 82, className: "!absolute",
                onSelectAction: (item) => onActivity(`파이 메뉴 동작 선택: ${item.labelKo}`),
                onClose: () => { setPieOpen(false); onActivity("파이 메뉴를 닫았어요."); },
              })
            ) : (
              <div className="flex h-full items-center justify-center">
                <button type="button" onClick={() => setPieOpen(true)} className="min-h-11 rounded-lg border border-accent bg-accent/10 px-4 text-xs font-semibold text-accent hover:bg-raised">
                  파이 메뉴 다시 열기
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }
    case "unified-3d-stage-shell":
      return renderModuleComponent<StudioUnified3dStageShellProps>(loadedModule, primaryExportName, {
        activeStage: stage3dId,
        onStageChange: (nextStage) => { setStage3dId(nextStage); onActivity(`3D 작업 단계를 전환했어요 (${nextStage}).`); },
        onBakeToCut: () => onActivity("현재 3D 구도를 2D 컷에 반영했어요."),
        onReturnTo2d: onBack,
        viewport: (
          <div className="flex min-h-[160px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line bg-panel p-4 text-center">
            <Layers className="h-5 w-5 text-accent" aria-hidden />
            <p className="text-xs font-semibold text-fg">통합 3D 스테이지 미리보기 ({stage3dId})</p>
            <p className="text-xs text-fg-2">상단 단계 탭을 눌러 4단계 작업 흐름을 바로 전환할 수 있어요.</p>
          </div>
        ),
      });
    case "selection-context-prompt-bar":
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => commitWorkspace("selection-context-prompt-bar", "선택 대상을 비워 새로 생성 모드로 전환했어요.", (prev) => ({ ...prev, selectionItems: [] }))} className={cn(CHIP_BTN, CHIP_IDLE)}>
              0개 선택(생성)
            </button>
            <button type="button" onClick={() => commitWorkspace("selection-context-prompt-bar", "단일 캐릭터 레이어를 선택해 수정 모드로 전환했어요.", (prev) => ({ ...prev, selectionItems: createSampleSelectionPromptItems() }))} className={cn(CHIP_BTN, CHIP_IDLE)}>
              1개 선택(수정)
            </button>
            <button type="button" onClick={() => commitWorkspace("selection-context-prompt-bar", "2개 항목을 선택해 번호순 합성 모드로 전환했어요.", (prev) => ({ ...prev, selectionItems: [{ id: "sel-char-1", label: "주인공 서연 레이어", kind: "character" }, { id: "sel-bg-1", label: "옥상 노을 배경", kind: "background" }] }))} className={cn(CHIP_BTN, CHIP_IDLE)}>
              2개 선택(합성)
            </button>
            <button
              type="button" data-testid="zone-drag-to-consistency-btn"
              onClick={() => handleZoneTransfer("canvas-stage", "consistency-strip", { itemId: workspace.selectionItems[0]?.id ?? "sel-char-1", label: workspace.selectionItems[0]?.label ?? "주인공 서연 레이어", kind: workspace.selectionItems[0]?.kind ?? "character" })}
              className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent/50 bg-accent-soft px-3 text-xs font-semibold text-accent hover:bg-raised"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden />
              소재 스트립으로 보내기
            </button>
          </div>
          {renderModuleComponent<StudioSelectionContextPromptBarProps>(loadedModule, primaryExportName, {
            selectedItems: workspace.selectionItems,
            activeRefinementTool: workspace.activeRefinementTool,
            onSubmitCreate: (p) => commitWorkspace("selection-context-prompt-bar", `새 생성 요청을 작업공간에 기록했어요: ${p.prompt || "기본 스타일"}`, (prev, now) => ({ ...prev, lastPromptSubmission: { mode: "create", prompt: p.prompt, targetIds: [], at: now } }), { mode: "create", prompt: p.prompt }),
            onSubmitEdit: (p) => commitWorkspace("selection-context-prompt-bar", `선택 대상 수정 요청을 작업공간에 반영했어요: ${p.prompt || p.subMode}`, (prev, now) => ({ ...prev, lastPromptSubmission: { mode: "edit", prompt: p.prompt || p.subMode, targetIds: [p.targetId], at: now } }), { mode: "edit", targetId: p.targetId }),
            onSubmitComposite: (p) => commitWorkspace("selection-context-prompt-bar", `${p.orderedTargetIds.length}개 항목 참조 합성 요청을 기록했어요.`, (prev, now) => ({ ...prev, lastPromptSubmission: { mode: "composite", prompt: p.prompt, targetIds: p.orderedTargetIds, at: now } }), { mode: "composite", targetCount: p.orderedTargetIds.length }),
            onSelectRefinementTool: (tool) => commitWorkspace("selection-context-prompt-bar", `세부 보정 도구를 실스토어에 선택했어요: ${tool}`, (prev) => ({ ...prev, activeRefinementTool: tool }), { tool }),
            onRemoveFromSelection: (id) => commitWorkspace("selection-context-prompt-bar", "선택 항목을 해제했어요.", (prev) => ({ ...prev, selectionItems: prev.selectionItems.filter((item) => item.id !== id) })),
            onClearSelection: () => commitWorkspace("selection-context-prompt-bar", "선택 항목을 모두 비웠어요.", (prev) => ({ ...prev, selectionItems: [] })),
          })}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-2 text-xs text-fg-2">
            <span className="font-semibold text-fg">4구역 양방향 동기화:</span>
            {STUDIO_CANVAS_ZONES.map((zone) => (
              <span key={zone.id} className="rounded border border-line bg-panel px-2 py-0.5 tabular-nums">
                {zone.labelKo} ({workspace.canvasZoneDrag.zoneItemIds[zone.id].length})
              </span>
            ))}
          </div>
        </div>
      );
    case "consistency-asset-strip":
      return renderModuleComponent<StudioCanvasConsistencyDockProps>(loadedModule, primaryExportName, {
        projectId: resolvedProjectId,
        slots: workspace.consistencySlots,
        activeCutId: workspace.activeCutId,
        onChangeSlots: (next) => commitWorkspace("consistency-asset-strip", `참고 소재 슬롯 ${next.length}건을 실스토어에 저장했어요.`, (prev) => ({ ...prev, consistencySlots: next }), { slotCount: next.length, activeCutId: workspace.activeCutId }),
        onEmitCanonicalPayload: (payload) => onActivity(`정규 일관성 참조(${payload.charAnchors.length}/${payload.bgAnchors.length}/${payload.propAnchors.length} · ${payload.styleDna.labelKo})를 반영했어요.`),
        onActivity,
      });
    case "underpainting-panel": {
      const targetPage =
        liveCanvas?.pages.find((p) => p.id === liveCanvas.currentPageId) ?? liveCanvas?.pages[0];
      const pageElements: readonly El[] = targetPage?.elements ?? [];
      const imageEls = pageElements.filter(
        (el): el is Extract<El, { type: "image" }> => el.type === "image",
      );
      const lineartEl = imageEls.find((el) => el.fillReference || el.layerRole === "lineart") ?? imageEls[0];
      return renderModuleComponent<StudioUnderpaintingColorizePanelProps>(loadedModule, primaryExportName, {
        cutId: workspace.underpainting.cutId,
        savedJob: {
          cutId: workspace.underpainting.cutId,
          lineartLayerId: lineartEl?.id ?? workspace.underpainting.lineartLayerId,
          markingStrokes: workspace.underpainting.markingStrokes,
        },
        activeCanvasLineartSrc: lineartEl?.src ?? null,
        activeCanvasLineartLayerId: lineartEl?.id ?? null,
        activeCanvasLineartLabel: lineartEl?.name ?? null,
        onCommit: onCommitSeededCanvasPages || liveCanvas ? (result, job) => {
          const canvasPages = liveCanvas?.pages ?? [];
          const pageWidth = 1080;
          const pageHeight = targetPage?.canvasH ?? 1350;
          const imageElements = buildUnderpaintingCanvasImageElements(result, { width: pageWidth, height: pageHeight });
          const merged = mergeUnderpaintingLayersIntoPages(canvasPages, targetPage?.id, imageElements);
          const summaryKo = `3층 분리 레이어(${imageElements.length}장: 선화 Multiply + 기본색 + 음영 + 하이라이트)를 캔버스에 넣었어요.`;
          const committed = onCommitSeededCanvasPages
            ? onCommitSeededCanvasPages(merged.nextPages, summaryKo)
            : liveCanvas?.commitPages(merged.nextPages);
          if (committed === false) return false;
          setWorkspace(commitUnderpaintingJob(resolvedProjectId, job));
          return true;
        } : undefined,
        onActivity,
        ...(onCloseDrawer ? { onCloseDrawer } : {}),
      });
    }
    case "story-find-replace-panel": {
      const activeDialoguePages =
        liveCanvas && liveCanvas.pages.length > 0 ? liveCanvas.pages : dialoguePages;
      const activePageId = liveCanvas?.currentPageId ?? activeDialoguePages[0]?.id ?? "page-1";
      return renderModuleComponent<StudioStoryEditorFindReplaceProps>(loadedModule, primaryExportName, {
        pages: activeDialoguePages,
        currentPageId: activePageId,
        projectId: resolvedProjectId,
        readLatestPages: () => {
          liveCanvas?.settlePendingFill?.();
          const latest = readCanvasPages();
          return latest.length > 0 ? latest : activeDialoguePages;
        },
        captureExactUndo: () => {
          const canvasSnapshot = liveCanvas ? readCanvasPages() : undefined;
          const snapshot = canvasSnapshot?.length ? canvasSnapshot : activeDialoguePages;
          return () => {
            const summaryKo = "직전 작업을 되돌렸어요.";
            if (canvasSnapshot && liveCanvas) {
              // Restore the original PageState objects, including heights, raster layers and frames.
              const restored = onCommitSeededCanvasPages
                ? onCommitSeededCanvasPages(canvasSnapshot, summaryKo) !== false
                : liveCanvas.commitPages([...canvasSnapshot]);
              if (!restored) return false;
            }
            setWorkspace(commitDialoguePagesToLivePlanning(resolvedProjectId, snapshot, 0));
            setDialoguePages(snapshot);
            onActivity(summaryKo);
            return true;
          };
        },
        onApplyPages: (nextPages, summary) => {
          const summaryKo = `대사 ${summary.replacedCount}건을 열린 캔버스와 기획 스토어에 반영했어요.`;
          const committedLive = commitSeededPagesToCanvas(nextPages, summaryKo);
          setWorkspace(commitDialoguePagesToLivePlanning(resolvedProjectId, nextPages, summary.replacedCount));
          setDialoguePages(nextPages);
          onActivity(
            committedLive
              ? summaryKo
              : `대사 ${summary.replacedCount}건을 에피소드 기획·대사 실스토어에 반영했어요.`,
          );
        },
        onSeedFromScript: (seeded) => {
          const summaryKo = `대본에서 ${seeded.totalCutCount}컷 프레임·Konva 꼬리 스냅 말풍선 ${seeded.totalDialogueCount}개를 열린 캔버스에 주입했어요.`;
          const committedLive = commitSeededPagesToCanvas(seeded.pages, summaryKo);
          setWorkspace(commitDialoguePagesToLivePlanning(resolvedProjectId, seeded.pages, seeded.totalDialogueCount));
          setDialoguePages(seeded.pages);
          onActivity(
            committedLive
              ? summaryKo
              : `대본에서 ${seeded.totalCutCount}컷 프레임·Konva 꼬리 스냅 말풍선 ${seeded.totalDialogueCount}건을 실스토어에 시드했어요.`,
          );
        },
        onCanvasReverseSync: (report) => {
          onActivity(report.statusMessageKo);
        },
      }, resolvedProjectId);
    }
    case "fresh-ideas-workbench": {
      const liveTitleKo = liveCanvas?.documentTitleKo?.trim() || "현재 열린 원고";
      const hasLivePages = Boolean(liveCanvas && liveCanvas.pages.length > 0);
      const telemetrySource = hasLivePages
        ? { episodeTitleKo: liveTitleKo, pages: liveCanvas!.pages }
        : { episodeTitleKo: liveTitleKo, pages: [] };
      return (
        <div className="space-y-3" data-testid="expanded-fresh-ideas-workbench-stage">
          {renderModuleComponent<StudioFreshIdeasV2WorkbenchCardProps>(loadedModule, primaryExportName, {
            sourceTitle: liveTitleKo,
            sourceSummaryKo: hasLivePages
              ? `열린 2D 캔버스 ${liveCanvas!.pages.length}페이지의 실제 컷·대사 밀도·3D 배경 비율을 바탕으로 5대 각도 장면과 3·4컷 콘티를 설계해요.`
              : "현재 열린 원고에서 5대 각도 장면 리믹스와 3·4컷 Konva 말풍선 콘티를 바로 설계해요.",
            episodeTelemetrySource: telemetrySource,
            onCreateStoryboardSeedPacket: (packet) => {
              setLatestFreshIdeasPacket(packet);
              onActivity(packet.summaryKo);
            },
          })}
          {latestFreshIdeasPacket ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent bg-raised px-3 py-2 text-xs text-fg">
              <span className="min-w-0 flex-1 font-medium">
                생성된 {latestFreshIdeasPacket.cutCountOption}컷 콘티 ({latestFreshIdeasPacket.lensIndexTag} ·{" "}
                {latestFreshIdeasPacket.v3LensAngleKo})를 열린 2D 캔버스에 바로 반영할 수 있어요.
              </span>
              <button
                type="button"
                data-testid="expanded-fresh-ideas-commit-canvas-btn"
                onClick={() => {
                  const summaryKo = `${latestFreshIdeasPacket.cutCountOption}컷 콘티 프레임·말풍선 레이어(${latestFreshIdeasPacket.canvasSeed.totalDialogueCount}개)를 열린 캔버스에 주입했어요.`;
                  const committed = commitSeededPagesToCanvas(latestFreshIdeasPacket.canvasSeed.pages, summaryKo);
                  onActivity(
                    committed
                      ? summaryKo
                      : `${latestFreshIdeasPacket.cutCountOption}컷 콘티를 작업 사본에 보관했어요.`,
                  );
                }}
                className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-accent px-3 text-xs font-semibold text-on-accent transition-[background-color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                캔버스 말풍선 레이어 즉시 주입
              </button>
            </div>
          ) : null}
        </div>
      );
    }
    case "story-three-view-workspace":
      return renderModuleComponent<StudioStoryThreeViewWorkspaceProps>(loadedModule, primaryExportName, {
        state: storyRecord.state,
        onChangeView: (nextView) => commitStorySpec(`스토리 화면을 전환했어요 (${nextView}).`, (prev) => ({ ...prev, activeView: nextView })),
        onSelectNode: (nodeKey) => commitStorySpec(`${nodeKey} 노드를 선택했어요.`, (prev) => ({ ...prev, selectedNodeKey: nodeKey })),
        onUpdateCutSlot: (nodeKey, slotKey, value) => commitStorySpec(`${nodeKey} 연출 슬롯을 실스토어에 저장했어요.`, (prev) => ({
          ...prev,
          nodes: prev.nodes.map((node) => {
            if (node.key !== nodeKey || !node.cutSlots) return node;
            const nextSlots = slotKey === "actors" ? { ...node.cutSlots, actors: value.split(",").map((s) => s.trim()).filter(Boolean) } : { ...node.cutSlots, [slotKey]: value };
            return { ...node, cutSlots: nextSlots };
          }),
        })),
      });
    case "ai-proposal-diff-gate":
      return renderModuleComponent<StudioAiProposalDiffGateProps>(loadedModule, primaryExportName, {
        state: storyRecord.state,
        onApprove: (proposalId) => commitStorySpec("AI 변경 제안을 승인해 프로젝트 스펙에 저장했어요.", (prev) => ({ ...prev, proposals: prev.proposals.map((p) => (p.id === proposalId ? { ...p, status: "approved" } : p)) })),
        onEditAndApprove: (proposalId, edited) => commitStorySpec("내용을 직접 다듬어 승인하고 저장했어요.", (prev) => ({ ...prev, proposals: prev.proposals.map((p) => (p.id === proposalId ? { ...p, status: "approved", userEdited: true, userEditedSnapshot: edited } : p)) })),
        onReject: (proposalId) => commitStorySpec("AI 변경 제안을 거절하고 기록했어요.", (prev) => ({ ...prev, proposals: prev.proposals.map((p) => (p.id === proposalId ? { ...p, status: "rejected" } : p)) })),
      });
    case "six-perspective-review-drawer":
      return renderModuleComponent<StudioSixPerspectiveReviewDrawerProps>(loadedModule, primaryExportName, {
        state: storyRecord.state,
        onRunIncrementalReview: () => onActivity("6관점 증분 원고 검수를 다시 확인했어요."),
        onTriageFinding: (findingId, status) => commitStorySpec(`검수 항목 상태를 실스토어에 저장했어요 (${status}).`, (prev) => ({ ...prev, reviewFindings: prev.reviewFindings.map((f) => (f.id === findingId ? { ...f, status } : f)) })),
      });
    case "webtoon-view-area-overlay":
      return (
        <button
          type="button" disabled={!documentGuide} className={cn(CHIP_BTN, CHIP_IDLE)}
          onClick={() => {
            if (!documentGuide) return;
            documentGuide.select(liveCanvas?.projectId ?? resolvedProjectId);
            onCloseDrawer?.();
          }}
        >
          {bt("원고에서 휴대폰 한 화면 보기", "Show one phone screen on the canvas")}
        </button>
      );
    case "mesh-warp-overlay":
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => commitWorkspace("mesh-warp-overlay", "메쉬 격자 변형 모드로 전환했어요.", (prev) => ({ ...prev, meshWarp: { ...prev.meshWarp, mode: "mesh" } }))} className={cn(CHIP_BTN, workspace.meshWarp.mode === "mesh" ? CHIP_ACTIVE : CHIP_IDLE)}>
              메쉬 격자 변형
            </button>
            <button type="button" onClick={() => commitWorkspace("mesh-warp-overlay", "4점 원근 변형 모드로 전환했어요.", (prev) => ({ ...prev, meshWarp: { ...prev.meshWarp, mode: "corner-pin" } }))} className={cn(CHIP_BTN, workspace.meshWarp.mode === "corner-pin" ? CHIP_ACTIVE : CHIP_IDLE)}>
              4점 원근 변형
            </button>
            <span className="ml-auto rounded border border-line bg-card px-2 py-1 text-xs tabular-nums text-fg-2">확정 {workspace.meshWarp.appliedCount}회</span>
          </div>
          <div className="relative h-[320px] w-full overflow-hidden rounded-xl border border-line bg-panel">
            {renderModuleComponent<StudioOnCanvasMeshWarpOverlayProps>(loadedModule, primaryExportName, {
              mode: workspace.meshWarp.mode, frame: { leftPx: 20, topPx: 120, widthPx: 240, heightPx: 160, zoomScale: 1 },
              targetLayerCount: workspace.meshWarp.targetLayerCount, lattice: workspace.meshWarp.lattice, cornerQuad: workspace.meshWarp.cornerQuad, className: "!absolute",
              onLatticeChange: (lattice) => commitWorkspace("mesh-warp-overlay", "메쉬 변형 격자 좌표를 저장했어요.", (prev) => ({ ...prev, meshWarp: { ...prev.meshWarp, lattice } })),
              onCornerQuadChange: (cornerQuad) => commitWorkspace("mesh-warp-overlay", "4점 원근 모서리 좌표를 저장했어요.", (prev) => ({ ...prev, meshWarp: { ...prev.meshWarp, cornerQuad } })),
              onReset: () => commitWorkspace("mesh-warp-overlay", "다중 레이어 변형 격자를 초기화했어요.", (prev) => ({ ...prev, meshWarp: { ...prev.meshWarp, lattice: createSampleMeshLattice(240, 160, 3, 3), cornerQuad: createSampleCornerQuad(240, 160) } })),
              onApply: () => commitWorkspace("mesh-warp-overlay", `${workspace.meshWarp.targetLayerCount}개 레이어 변형 패치를 실스토어에 확정했어요.`, (prev, now) => ({ ...prev, meshWarp: { ...prev.meshWarp, appliedCount: prev.meshWarp.appliedCount + 1, lastAppliedAt: now } }), { mode: workspace.meshWarp.mode, targetLayerCount: workspace.meshWarp.targetLayerCount }),
              onCancel: onBack,
            })}
          </div>
        </div>
      );
    case "adjustment-layer-inspector":
      return renderModuleComponent<StudioAdjustmentLayerInspectorProps>(loadedModule, primaryExportName, {
        layers: workspace.adjustmentLayers.layers, selectedLayerId: workspace.adjustmentLayers.selectedLayerId,
        onSelectLayer: (selectedLayerId) => commitWorkspace("adjustment-layer-inspector", "보정 레이어를 선택했어요.", (prev) => ({ ...prev, adjustmentLayers: { ...prev.adjustmentLayers, selectedLayerId } })),
        onAddLayer: (layer) => commitWorkspace("adjustment-layer-inspector", `${layer.name} 연습 보정 레이어를 추가했어요. 원고에는 적용되지 않아요.`, (prev) => ({ ...prev, adjustmentLayers: { layers: [...prev.adjustmentLayers.layers, layer], selectedLayerId: layer.id } }), { layerId: layer.id, kind: layer.adjustment }),
        onUpdateLayer: (layerId, next) => commitWorkspace("adjustment-layer-inspector", `${next.name} 연습 보정 값을 바꿨어요. 원고에는 적용되지 않아요.`, (prev) => ({ ...prev, adjustmentLayers: { ...prev.adjustmentLayers, layers: prev.adjustmentLayers.layers.map((item) => (item.id === layerId ? next : item)) } }), { layerId }),
        onRemoveLayer: (layerId) => commitWorkspace("adjustment-layer-inspector", "보정 레이어를 제거했어요.", (prev) => ({ ...prev, adjustmentLayers: { ...prev.adjustmentLayers, layers: prev.adjustmentLayers.layers.filter((item) => item.id !== layerId) } })),
      });
    case "blend-if-panel":
      return renderModuleComponent<StudioBlendIfPanelProps>(loadedModule, primaryExportName, {
        config: workspace.blendIf,
        previewOnly: true,
        onChange: (next) => commitWorkspace("blend-if-panel", `휘도·채널 Blend-If(${next.activeChannel}) 연습 설정을 바꿨어요. 원고에는 적용되지 않아요.`, (prev) => ({ ...prev, blendIf: next }), { activeChannel: next.activeChannel, enabled: next.enabled }),
      });
    case "character-inline-quick-bar":
      return (
        <div className="space-y-3">
          {renderModuleComponent<StudioCharacterInlineQuickBarProps>(loadedModule, primaryExportName, {
            state: workspace.characterInline, anchor: null,
            onChangeExpression: (expressionId) => commitWorkspace("character-inline-quick-bar", `캐릭터 표정을 실스토어에 저장했어요 (${expressionId}).`, (prev) => ({ ...prev, characterInline: { ...prev.characterInline, expressionId } })),
            onChangePose: (poseId) => commitWorkspace("character-inline-quick-bar", `캐릭터 포즈를 실스토어에 저장했어요 (${poseId}).`, (prev) => ({ ...prev, characterInline: { ...prev.characterInline, poseId } })),
            onChangeOutfit: (outfitId) => commitWorkspace("character-inline-quick-bar", `캐릭터 의상을 실스토어에 저장했어요 (${outfitId}).`, (prev) => ({ ...prev, characterInline: { ...prev.characterInline, outfitId } })),
            onToggleFlipX: (flipX) => commitWorkspace("character-inline-quick-bar", flipX ? "캐릭터를 좌우 반전해 저장했어요." : "좌우 반전을 해제했어요.", (prev) => ({ ...prev, characterInline: { ...prev.characterInline, flipX } })),
            onReset: () => commitWorkspace("character-inline-quick-bar", "캐릭터 빠른 편집 상태를 초기화했어요.", (prev) => ({ ...prev, characterInline: createSampleCharacterInlineState() })),
          })}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-card p-2.5 text-xs">
            <span className="font-semibold text-fg">4구역 양방향 전송:</span>
            <button type="button" data-testid="char-zone-drag-to-canvas" onClick={() => handleZoneTransfer("character-dock", "canvas-stage", { itemId: workspace.characterInline.characterId, label: `${workspace.characterInline.characterName} (${workspace.characterInline.expressionId})`, kind: "character" })} className="min-h-11 rounded-lg border border-accent/50 bg-accent-soft px-3 font-semibold text-accent hover:bg-raised">
              캔버스 선택으로 배치
            </button>
            <button type="button" data-testid="char-zone-drag-to-strip" onClick={() => handleZoneTransfer("character-dock", "consistency-strip", { itemId: workspace.characterInline.characterId, label: workspace.characterInline.characterName, kind: "character" })} className="min-h-11 rounded-lg border border-line bg-panel px-3 font-semibold text-fg-2 hover:bg-raised hover:text-fg">
              일관성 소재 스트립 등록
            </button>
          </div>
        </div>
      );
    case "anim-canvas-overlay":
      return (
        <div className="space-y-3">
          {liveCanvas?.openAnimationTimeline && (
            <section className="space-y-2 rounded-xl border border-line bg-card p-3">
              <button type="button" className="min-h-11 w-full rounded-lg border border-accent/40 bg-accent/10 px-3 text-sm font-semibold text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                onClick={() => { liveCanvas.openAnimationTimeline?.(); onCloseDrawer?.(); }}>
                {bt("현재 원고 타임라인 열기", "Open this page’s timeline")}
              </button>
              <p className="text-xs leading-relaxed text-fg-2">{bt("열기만 해서는 프레임이 추가되지 않아요.", "Opening the timeline does not add frames.")}</p>
            </section>
          )}
          <details className="space-y-2 rounded-xl border border-line bg-card p-3" open={liveCanvas?.openAnimationTimeline ? undefined : true}>
            <summary className="min-h-11 cursor-pointer py-2 font-semibold text-fg">{bt("예시 애니메이션으로 연습하기", "Practice with a sample animation")}</summary>
            <p className="text-xs text-fg-2">{bt("이 예시는 원고를 바꾸지 않아요.", "This example does not change your page.")}</p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-fg tabular-nums">{bt("예시 프레임", "Sample frame")} {animFrame} / 12</span>
              <input type="range" aria-label={bt("예시 프레임 선택", "Select a sample frame")} min={1} max={12} value={animFrame} onChange={(event) => setAnimFrame(event.currentTarget.valueAsNumber)} className="h-11 w-40 cursor-pointer accent-accent" />
            </div>
          <div className="flex justify-center overflow-hidden rounded-xl border border-line bg-panel p-2">
            {renderModuleComponent<StudioAnimCanvasOverlayProps>(loadedModule, primaryExportName, {
              viewport: { width: 280, height: 180, zoomScale: 1 }, currentFrame: animFrame, totalFrames: 12, activeCelId: "cel-1",
              lightTable, camera: animCamera, showSafeZones,
              onToggleLightTable: (enabled) => setLightTable((prev) => ({ ...prev, enabled })),
              onToggleCameraLocus: (showLocus) => setAnimCamera((prev) => ({ ...prev, showLocus })),
              onToggleSafeZones: setShowSafeZones, onSelectFrame: setAnimFrame,
            })}
          </div>
          </details>
        </div>
      );
    default:
      return null;
  }
}

type StorySpecState = StudioStoryThreeViewWorkspaceProps["state"];
