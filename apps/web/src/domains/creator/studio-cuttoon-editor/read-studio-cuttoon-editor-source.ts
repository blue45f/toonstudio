import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const baseDir = import.meta.dirname ?? dirname(fileURLToPath(import.meta.url));

/** 훅 호출 순서대로 읽어 슬라이스 사이의 배선과 생명주기 순서까지 검사한다. */
export const CUTTOON_EDITOR_SLICE_FILES_IN_ORDER = [
  "../cuttoon-editor/slices/useEditorNavigationCrdtSlice.ts",
  "../cuttoon-editor/slices/useArtboardMacroSlice.ts",
  "../cuttoon-editor/slices/useWorkspacePanelsSlice.ts",
  "../cuttoon-editor/slices/useWorkspacePersistenceSlice.ts",
  "../cuttoon-editor/slices/useFilterBrushStateSlice.ts",
  "../cuttoon-editor/slices/useBrushSymmetrySlice.ts",
  "../cuttoon-editor/slices/useBrushMenuAndSceneAdmissionSlice.ts",
  "../cuttoon-editor/slices/useSceneRecoveryTimelineSlice.ts",
  "../cuttoon-editor/slices/useQuickStartViewportSlice.ts",
  "../cuttoon-editor/slices/useDocumentAutosaveSlice.ts",
  "../cuttoon-editor/slices/useDocumentDropSlice.ts",
  "../cuttoon-editor/slices/useLiveInkOverlaySlice.ts",
  "../cuttoon-editor/slices/useGpuStrokeFallbackSlice.ts",
  "../cuttoon-editor/slices/useViewportGesturesSlice.ts",
  "../cuttoon-editor/slices/useInkSurfaceHandoffSlice.ts",
  "../cuttoon-editor/slices/useWebGpuRecoverySlice.ts",
  "../cuttoon-editor/slices/useLiveDraftFlushSlice.ts",
  "../cuttoon-editor/slices/useDeferredStrokeCommitSlice.ts",
  "../cuttoon-editor/slices/useFillSelectionStateSlice.ts",
  "../cuttoon-editor/slices/useRasterRetouchGestureSlice.ts",
  "../cuttoon-editor/slices/useCanvasToolsAndExportSlice.ts",
  "../cuttoon-editor/slices/useCompanionLayerSelectionSlice.ts",
  "../cuttoon-editor/slices/useCommentAndPixelTargetSlice.ts",
  "../cuttoon-editor/slices/useSourceHydrationSlice.ts",
  "../cuttoon-editor/slices/useAssetGenerationSlice.ts",
  "../cuttoon-editor/slices/usePageCommitAndSharingSlice.ts",
  "../cuttoon-editor/slices/useElementMutationSlice.ts",
  "../cuttoon-editor/slices/useLayerAndSceneInsertionSlice.ts",
  "../cuttoon-editor/slices/useAuthoringHistorySlice.ts",
  "../cuttoon-editor/slices/useCanvasInsertionSlice.ts",
  "../cuttoon-editor/slices/useImageAiAndDialogueSlice.ts",
  "../cuttoon-editor/slices/usePixelSelectionSlice.ts",
  "../cuttoon-editor/slices/usePixelRetouchSlice.ts",
  "../cuttoon-editor/slices/useLayerMaskSlice.ts",
  "../cuttoon-editor/slices/useDrawingSessionSlice.ts",
  "../cuttoon-editor/slices/useStageGestureSlice.ts",
  "../cuttoon-editor/slices/useStagePointerBindingSlice.ts",
  "../cuttoon-editor/slices/useDocumentAndLayerToolsSlice.ts",
  "../cuttoon-editor/slices/useRasterFilterDialogSlice.ts",
  "../cuttoon-editor/slices/useMainMenuSlice.ts",
  "../cuttoon-editor/slices/useQuickActionsAndExportSlice.tsx",
  "../cuttoon-editor/slices/useProjectRestoreSlice.ts",
  "../cuttoon-editor/slices/useRasterHandoffSlice.ts",
  "../cuttoon-editor/slices/useLayerCompSlice.ts",
  "../cuttoon-editor/slices/usePanelHandlersSlice.ts",
  "../cuttoon-editor/slices/useOptionsBarsSlice.ts",
  "../cuttoon-editor/slices/useLiveOverlayRenderersSlice.ts",
  "../cuttoon-editor/slices/useCanvasEditHandlesSlice.ts",
  "../cuttoon-editor/slices/useCanvasViewportHandlersSlice.ts",
  "../cuttoon-editor/slices/useEditorSurfaceRenderSlice.tsx",
] as const;

const hostFiles = [
  "../cuttoon-editor/host/bi.ts",
  "../cuttoon-editor/host/editorForwardSlots.ts",
  "../cuttoon-editor/host/useStudioMarketplaceApplyValue.ts",
  ...CUTTOON_EDITOR_SLICE_FILES_IN_ORDER,
  "../StudioCuttoonEditorHost.tsx",
].map((file) => resolve(baseDir, file));

// 모듈 경계 검사는 셸 기준의 상대 경로로 비교한다. 원문·행 번호가 필요한 분석은 그대로 읽는다.
function readCompositionFile(file: string): string {
  const source = readFileSync(file, "utf8");
  if (!hostFiles.includes(file) || file === hostFiles.at(-1)) return source;
  return source.replace(/(\b(?:from\s+|import\s*\(\s*)["'])\.\.\/\.\.\//gu, "$1./");
}

export function readStudioCuttoonEditorHostSource(paths: "original" | "host-relative" = "original"): string {
  return hostFiles.map((file) => paths === "original" ? readFileSync(file, "utf8") : readCompositionFile(file)).join("\n");
}

/** Pointer modules in original bindStudioCuttoonStagePointers function order. */
export const STUDIO_CUTTOON_STAGE_POINTER_FILES = [
  "./studio-cuttoon-stage-pointers-types.ts",
  "./studio-cuttoon-stage-pointers.ts",
  "./studio-cuttoon-stage-pointers-down.ts",
  "./studio-cuttoon-stage-pointers-down-armed.ts",
  "./studio-cuttoon-stage-pointers-down-pixel.ts",
  "./studio-cuttoon-stage-pointers-down-draw-helpers.ts",
  "./studio-cuttoon-stage-pointers-down-draw.ts",
  "./studio-cuttoon-stage-pointers-snap.ts",
  "./studio-cuttoon-stage-pointers-move.ts",
  "./studio-cuttoon-stage-pointers-move-handler.ts",
  "./studio-cuttoon-stage-pointers-move-retouch.ts",
  "./studio-cuttoon-stage-pointers-fixed-rate.ts",
  "./studio-cuttoon-stage-pointers-freehand.ts",
  "./studio-cuttoon-stage-pointers-batch.ts",
  "./studio-cuttoon-stage-pointers-publish.ts",
  "./studio-cuttoon-stage-pointers-queue.ts",
  "./studio-cuttoon-stage-pointers-release-specialist.ts",
  "./studio-cuttoon-stage-pointers-release.ts",
  "./studio-cuttoon-stage-pointers-finish.ts",
  "./studio-cuttoon-stage-pointers-finish-handler.ts",
  "./studio-cuttoon-stage-pointers-up-retouch.ts",
  "./studio-cuttoon-stage-pointers-up.ts",
  "./studio-cuttoon-stage-pointers-cursors.ts",
  "./studio-cuttoon-stage-pointers-drag.ts",
] as const;

export function readStudioCuttoonStagePointersSource(): string {
  return STUDIO_CUTTOON_STAGE_POINTER_FILES
    .map((rel) => readFileSync(resolve(baseDir, rel), "utf8"))
    .join("\n");
}

/**
 * Boundary tests used to source-scan StudioPage.tsx for editor-owned
 * handlers. Pointer/view extracts live beside the page, so tests should
 * read the composed editor surface instead of a single file.
 */
/** Page entry + extracted editor host. Boundary scans that used to read only StudioPage.tsx. */
export function readStudioPageCompositionSource(): string {
  return [
    resolve(baseDir, "../StudioPage.tsx"),
    // 래칫 2라운드로 분리된 삽입·채우기 어댑터 — 호스트 배선 단언이 닿도록 합성에 포함한다.
    resolve(baseDir, "./studio-cuttoon-bg3d-insert.ts"),
    resolve(baseDir, "./studio-cuttoon-advanced-fill-run.ts"),
    ...hostFiles,
    resolve(baseDir, "../canvas/studio-canvas-viewport-input.ts"),
    // The route-layering refactor (984251d8c) moved host wiring into these runtimes. A scan that
    // reads only the page and the host now stops short of the code it is asserting on.
    resolve(baseDir, "./runtime/useStudioCollaborationAccessRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioCommentDocumentsRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioCrdtRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioDocumentAccessRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioDocumentSidecarsRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioDraftCollaborationRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioHistoryDurability.ts"),
    resolve(baseDir, "./runtime/useStudioHistoryRetention.ts"),
    resolve(baseDir, "./runtime/useStudioHydrationRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioLayerLiftRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioLiveSessionRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioMutationAuthorityRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioPageHistorySnapshots.ts"),
    resolve(baseDir, "./runtime/useStudioPreferencesRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioRasterPublicationRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioSharedDocumentRevalidation.ts"),
    resolve(baseDir, "./runtime/useStudioTournamentPersistenceBoot.ts"),
    resolve(baseDir, "./runtime/useStudioUnifiedHistoryJournal.ts"),
    resolve(baseDir, "./runtime/useStudioVectorOperationRuntime.ts"),
    // Phase 5B(2026-11-22) 호스트 분리 도메인 헬퍼 7종 — 합성 경계 검사가 분리된 배선까지 읽도록 포함한다.
    resolve(baseDir, "../cuttoon-edit/studio-host-canvas-element-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-comment-projection-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-liquify-and-selection-pointer-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-liquify-session-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-options-and-menu-derivations.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-publish-continuity-helpers.ts"),
    // 연속성·게시 패키지·제작 인사이트 계산은 창을 열 때 불러오는 런타임으로 옮겼다 — 같은 검사 범위에 둔다.
    resolve(baseDir, "../cuttoon-edit/studio-host-publish-continuity-runtime.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-publish-continuity-runtime-loader.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-raster-edit-and-shape-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-view-and-resize-helpers.ts"),
    // Wave 2(2026-11-23) 호스트 2차 안전 분리 도메인 헬퍼 6종 — 합성 경계 검사에 포함한다.
    resolve(baseDir, "../cuttoon-edit/studio-host-ai-assist-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-draw-options-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-element-layout-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-live-ink-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-pixel-retouch-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-workspace-helpers.ts"),
    // Wave 5(2026-11-23) 호스트 3차 안전 분리 도메인 헬퍼 8종 — 합성 경계 검사에 포함한다.
    resolve(baseDir, "../cuttoon-edit/studio-host-assets-catalog-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-comments-companion-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-pixel-selection-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-pixel-stroke-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-released-retouch-stroke.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-project-save-export-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-server-revision-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-viewport-lifecycle-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-workspace-surface-helpers.ts"),
    // Wave 6(2026-11-23) 호스트 4차 안전 분리 도메인 헬퍼 11종 — 합성 경계 검사에 포함한다.
    resolve(baseDir, "../cuttoon-edit/studio-host-ai-generation-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-asset-and-authority-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-async-actions.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-content-insert-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-live-ink-and-gpu-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-pixel-and-retouch-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-redo-and-history-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-surface-and-comment-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-surface-handlers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-tool-memory-and-brush-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-ui-effects-and-resize-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-editor-view-session-builder.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-webgl-and-live-ink-lifecycle-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-workspace-layout-and-modal-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-comment-workflow-and-recovery-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-catalog-and-pixel-session-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-layer-and-canvas-sync-helpers.ts"),
  ]
    .map(readCompositionFile)
    .join("\n");
}

export function readStudioCuttoonEditorSource(): string {
  return [
    // Extracted pure helpers come first so source slices that start at an
    // extracted symbol still reach their StudioPage.tsx end boundary.
    // The save pipeline is intentionally FIRST: save-contract tests slice it
    // directly, and leading the concat keeps its tokens out of every
    // cross-file slice that starts in a later extracted file.
    resolve(baseDir, "../studio-page-save-pipeline.ts"),
    resolve(baseDir, "../canvas/studio-hokusai-gpu-plan-matchers.ts"),
    resolve(baseDir, "../export/studio-interchange-import.ts"),
    resolve(baseDir, "../layer/studio-layer-operations.ts"),
    resolve(baseDir, "../layer/studio-layer-lift-session.ts"),
    resolve(baseDir, "./studio-pixel-tool-sessions.ts"),
    resolve(baseDir, "../project/page-advanced-fill.ts"),
    resolve(baseDir, "../canvas/studio-zoom-gesture-engine.ts"),
    resolve(baseDir, "../project/page-menu-asset-loaders.ts"),
    resolve(baseDir, "../studio-page-companion-runtime.ts"),
    resolve(baseDir, "../export/studio-publish-package-export.ts"),
    resolve(baseDir, "../live/studio-collaboration-wiring.ts"),
    resolve(baseDir, "../live/collaboration-lock-copy.ts"),
    resolve(baseDir, "./studio-deferred-stroke-commit.ts"),
    // 분리된 라이브 표면의 입장·거절 조건도 기존 경계 검증에 포함한다.
    resolve(baseDir, "./studio-live-surface-start.ts"),
    // 래칫 2라운드 분리 — 3D 배경 삽입·고급 채우기 실행 어댑터도 합성 표면에 포함한다.
    resolve(baseDir, "./studio-cuttoon-bg3d-insert.ts"),
    resolve(baseDir, "./studio-cuttoon-advanced-fill-run.ts"),
    resolve(baseDir, "./studio-asset-library-mutations.ts"),
    resolve(baseDir, "../studio-page-shortcut-dispatcher.ts"),
    resolve(baseDir, "../project/page-comments-runtime.ts"),
    resolve(baseDir, "../project/page-autosave-runtime.ts"),
    resolve(baseDir, "../contracts/studio-hybrid-dcc-persistence.ts"),
    resolve(baseDir, "../hybrid-dcc/studio-hybrid-dcc-persistence.ts"),
    // DCC 라우트/내비게이션 절반. 지속성 절반 바로 뒤에 둬서 세 조각이 인접하게 읽힌다.
    resolve(baseDir, "../studio-router/studio-dcc-workbench-navigation.ts"),
    resolve(baseDir, "../studio-router/StudioDccWorkbenchRoute.tsx"),
    resolve(baseDir, "../project/page-workspace-persistence.ts"),
    resolve(baseDir, "../render/studio-hokusai-natural-media-replacement.ts"),
    resolve(baseDir, "../render/studio-live-stroke-gpu-audit.ts"),
    resolve(baseDir, "../render/studio-live-stroke-gpu-append.ts"),
    resolve(baseDir, "../workspace/auto-actions-controller.ts"),
    resolve(baseDir, "./studio-align-selected.ts"),
    resolve(baseDir, "../drawing/drawing-assist-handlers.ts"),
    resolve(baseDir, "../workspace/team-comment-read-marking.ts"),
    resolve(baseDir, "../project/page-clipboard-controller.ts"),
    resolve(baseDir, "../canvas/studio-page-view-controller.ts"),
    resolve(baseDir, "../page/studio-page-management-controller.ts"),
    resolve(baseDir, "../history/studio-page-sidecars-controller.ts"),
    resolve(baseDir, "../vector/studio-node-bubble-edit-controller.ts"),
    resolve(baseDir, "../contracts/studio-bg3d-lt-copy-remap.ts"),
    resolve(baseDir, "../filter/studio-retouch-mask-tools-controller.ts"),
    resolve(baseDir, "../canvas/studio-crop-panel-split-controller.ts"),
    resolve(baseDir, "../checkpoint/studio-checkpoints-controller.ts"),
    resolve(baseDir, "../template/studio-template-layout-controller.ts"),
    resolve(baseDir, "../selection/studio-selection-transform-controller.ts"),
    resolve(baseDir, "../quick-comic-stamps/studio-quick-comic-controller.ts"),
    // Host runtimes extracted by the route-layering refactor (984251d8c). They hold wiring
    // that used to sit in the host body, so a scan that stops at the host now misses it —
    // which is what reddened twenty-five boundary suites. Listed before the host for the
    // same reason as the helpers above: a slice starting at an extracted symbol has to be
    // able to run forward into StudioPage.tsx.
    resolve(baseDir, "./runtime/useStudioCollaborationAccessRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioCommentDocumentsRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioCrdtRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioDocumentAccessRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioDocumentSidecarsRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioDraftCollaborationRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioHistoryDurability.ts"),
    resolve(baseDir, "./runtime/useStudioHistoryRetention.ts"),
    resolve(baseDir, "./runtime/useStudioHydrationRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioLayerLiftRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioLiveSessionRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioMutationAuthorityRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioPageHistorySnapshots.ts"),
    resolve(baseDir, "./runtime/useStudioPreferencesRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioRasterPublicationRuntime.ts"),
    resolve(baseDir, "./runtime/useStudioSharedDocumentRevalidation.ts"),
    resolve(baseDir, "./runtime/useStudioTournamentPersistenceBoot.ts"),
    resolve(baseDir, "./runtime/useStudioUnifiedHistoryJournal.ts"),
    resolve(baseDir, "./runtime/useStudioVectorOperationRuntime.ts"),
    // Phase 5B(2026-11-22) 호스트 분리 도메인 헬퍼 7종 — 분리된 심볼에서 시작하는 슬라이스가 호스트 본문까지 이어지도록 호스트 앞에 배치한다.
    resolve(baseDir, "../cuttoon-edit/studio-host-canvas-element-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-comment-projection-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-liquify-and-selection-pointer-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-liquify-session-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-options-and-menu-derivations.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-publish-continuity-helpers.ts"),
    // 연속성·게시 패키지·제작 인사이트 계산은 창을 열 때 불러오는 런타임으로 옮겼다 — 같은 검사 범위에 둔다.
    resolve(baseDir, "../cuttoon-edit/studio-host-publish-continuity-runtime.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-publish-continuity-runtime-loader.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-raster-edit-and-shape-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-view-and-resize-helpers.ts"),
    // Wave 2(2026-11-23) 호스트 2차 안전 분리 도메인 헬퍼 6종 — 호스트 본문 앞에 배치한다.
    resolve(baseDir, "../cuttoon-edit/studio-host-ai-assist-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-draw-options-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-element-layout-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-live-ink-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-pixel-retouch-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-workspace-helpers.ts"),
    // Wave 5(2026-11-23) 호스트 3차 안전 분리 도메인 헬퍼 8종 — 호스트 본문 앞에 배치한다.
    resolve(baseDir, "../cuttoon-edit/studio-host-assets-catalog-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-comments-companion-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-pixel-selection-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-pixel-stroke-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-released-retouch-stroke.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-project-save-export-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-server-revision-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-viewport-lifecycle-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-workspace-surface-helpers.ts"),
    // Wave 6(2026-11-23) 호스트 4차 안전 분리 도메인 헬퍼 11종 — 호스트 본문 앞에 배치한다.
    resolve(baseDir, "../cuttoon-edit/studio-host-ai-generation-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-asset-and-authority-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-async-actions.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-content-insert-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-live-ink-and-gpu-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-pixel-and-retouch-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-redo-and-history-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-surface-and-comment-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-surface-handlers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-tool-memory-and-brush-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-ui-effects-and-resize-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-editor-view-session-builder.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-webgl-and-live-ink-lifecycle-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-workspace-layout-and-modal-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-comment-workflow-and-recovery-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-catalog-and-pixel-session-helpers.ts"),
    resolve(baseDir, "../cuttoon-edit/studio-host-layer-and-canvas-sync-helpers.ts"),
    ...hostFiles,
    resolve(baseDir, "../canvas/studio-canvas-viewport-input.ts"),
    resolve(baseDir, "../StudioPage.tsx"),
    resolve(baseDir, "../studio-page-vector-ops.ts"),
    resolve(baseDir, "../ai/studio-scenario-image-generation.ts"),
    resolve(baseDir, "../bg3d/studio-bg3d-lt-apply.ts"),
    resolve(baseDir, "../project/page-editor-ui-contracts.ts"),
    resolve(baseDir, "../project/page-shell-runtime.ts"),
    resolve(baseDir, "../project/page-editor-runtime-loaders.ts"),
    resolve(baseDir, "../studio-legacy-editor-runtime-helpers.ts"),
    ...STUDIO_CUTTOON_STAGE_POINTER_FILES.map((rel) => resolve(baseDir, rel)),
    resolve(baseDir, "./StudioCuttoonEditorView.tsx"),
    resolve(baseDir, "./StudioCuttoonEditorHosts.tsx"),
    resolve(baseDir, "./StudioCuttoonEditorDialogs.tsx"),
    resolve(baseDir, "./StudioCuttoonEditorChrome.tsx"),
    resolve(baseDir, "./StudioCuttoonBrushCatalogSlot.tsx"),
    resolve(baseDir, "./StudioCuttoonEditorWorkspace.tsx"),
    resolve(baseDir, "./StudioCuttoonEditorCanvasColumn.tsx"),
    resolve(baseDir, "./StudioCuttoonEditorInspectorColumn.tsx"),
    resolve(baseDir, "./StudioCuttoonEditorPanels.tsx"),
    resolve(baseDir, "./StudioCuttoonEditorSessionDialogs.tsx"),
    resolve(baseDir, "./StudioCuttoonEditorContextMenu.tsx"),
    resolve(baseDir, "../project/page-editor-types.ts"),
    resolve(baseDir, "../project/page-quick-comic-seeds.ts"),
  ]
    .map(readCompositionFile)
    .join("\n");
}
