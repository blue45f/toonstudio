import "../studio-misc-i18n";
"use no memo";
import type { BgPanelTab } from "./StudioBackground3DTypes";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
// React Compiler 옵트아웃: 가변 호스트 백(h) 을 렌더마다 재대입해 공유하는 추출 패턴이라,
// 컴파일러가 h 참조 동일성만 보고 JSX/계산을 캐시하면 첫 렌더에서 UI 가 영구 동결된다
// (탭 전환 등 커밋된 상태 변경이 화면에 반영되지 않음).
import { lazy as createSidebarLazy, Suspense as SidebarSuspense, useState as useSidebarState } from "react";

import { DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS } from "../contracts/studio-bg3d-six-pass-settings";
import { readStudioBg3dEditorBindings } from "./studio-bg3d-editor-bindings";
import * as R from "./studio-bg3d-editor-runtime-bindings";
import { StudioMarketplaceModelImportMount } from "./StudioMarketplaceModelImportMount";
import { StudioBg3dSceneDirectorPanel } from "./StudioBg3dSceneDirectorPanel";

import type { StudioBg3dSceneGoal } from "./StudioBg3dSceneDirectorPanel";
import { isStudioBg3dSceneEditReady } from "./studio-bg3d-scene-edit-readiness";
import { StudioBg3dTaskNavigation } from "./StudioBg3dTaskNavigation";
import { StudioBg3dEditorSidebarExtras } from "./StudioBg3dEditorSidebarExtras";
import { StudioBg3dShapesPanel } from "./StudioBg3dShapesPanel";
import { StudioBg3dGlbTexturePaintMount } from "./StudioBg3dGlbTexturePaintMount";
import { StudioBg3dMissingTexturePanel } from "./StudioBg3dMissingTexturePanel";
import { StudioBg3dSkpInteractionPanel } from "./StudioBg3dSkpInteractionPanel";
import { StudioBg3dSidebarOutputTools } from "./StudioBg3dSidebarOutputTools";
import { StudioBg3dDesktopWindowOpacity } from "./StudioBg3dDesktopWindowOpacity";
import { useStudioBg3dWebglContextState } from "./useStudioBg3dWebglContextState";
import { listOfferedStudio3dCommands } from "./studio-bg3d-grade-plates";
import { StudioPanelLoading } from "../StudioLazySurfaceFallback";
import { bg3dPanelStatusText } from "../studio-bg3d-panel-status-i18n";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import "./studio-bg3d-template-disclosure-i18n";
import { hasStudioBg3dTemplateContent } from "./studio-bg3d-measurement-template";

const LazyVerifiedScenesPanel = createSidebarLazy(() =>
  import("./StudioBg3dVerifiedScenesPanel").then(module => ({ default: module.StudioBg3dVerifiedScenesPanel })),
);

const LazySidebarCharacterCompositePanel = createSidebarLazy(() =>
  import("./StudioBg3dCharacterCompositePanel").then((m) => ({
    default: m.StudioBg3dCharacterCompositePanel,
  })),
);
const LazySidebarModelingProDrawer = createSidebarLazy(() =>
  import("./StudioBg3dModelingProDrawer").then((m) => ({
    default: m.StudioBg3dModelingProDrawer,
  })),
);

export function StudioBg3dEditorSidebar({ h, experienceMode = "pro", onOpenPro = () => {} }: { h: StudioBg3dEditorHostBag; experienceMode?: "simple" | "pro"; onOpenPro?: () => void }) {
  const t = useT();
  const bt = useBilingual("StudioBg3dEditorSidebar");
  const webglContextState = useStudioBg3dWebglContextState();
  const {
    Boxes, Copy, Eye, Link2, EyeOff, Home, LayoutTemplate, LocateFixed, Lock, Magnet, MoveDown, ScanLine,
    Trash2, Unlock, Suspense, useState, COMPOSITE_CATEGORIES, COMPOSITE_CATEGORY_LABELS, COMPOSITE_PRESETS,
    PRIMITIVE_DEFS, BG_SCENE_TEMPLATE_CATEGORIES, BG_SCENE_TEMPLATE_CATEGORY_LABELS, BG_SCENE_TEMPLATES,
    BgAnimationPlayhead, Vec3Field, degToRad, eulerDegreesToQuaternion, radToDeg, canSetStudioBg3dParent,
    isBgObjectLocked, isBgObjectVisible, normalizeStudioBg3dSnapSettings, STUDIO_BG3D_ROTATE_STEP_OPTIONS_DEG,
    STUDIO_BG3D_TRANSLATE_STEP_OPTIONS, studioBg3dSnapSettingsSummary, DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK,
    DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER, DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE,
    DEFAULT_STUDIO_BG3D_POSE_LAYER, DEFAULT_STUDIO_BG3D_MORPH_LAYER, STUDIO_BG3D_MAX_TWO_BONE_IK_CONSTRAINTS,
    STUDIO_BG3D_SURFACE_PRESETS, ADD_BUTTONS, BG_PANEL_TABS, SEMANTIC_MATERIAL_CONFIDENCE_LABELS,
    SEMANTIC_MATERIAL_SLOT_LABELS, StudioBg3dActionFooter, StudioBg3dRoomBuilderPanel,
    StudioBg3dWebtoonBackgroundPicker, StudioBg3dSceneTemplatePanel, StudioBg3dUserTemplateLibraryPanel,
    open, initialScene, sharedStageSessionScopeKey, operation, onClose, onInsert,
    primitives, lineArtPreview, setLineArtPreview, isCapturing, error, librarySaveNotice, activePanelTab,
    setActivePanelTab, setModelsPanelActivated, setViewEditorSection, setLtEditorSection, compositeCategory,
    setCompositeCategory, sceneTemplateCategory, setSceneTemplateCategory, roomBuilderSpec, snapSettings,
    setSnapSettings, customModels, isUploadingModel, modelAnimationTimeReadersRef, setIkEndJointSelection,
    setMorphTargetSelection, deletingModelId, isRestoringScene, templateLibrary, templateLibraryStatus,
    templateLibraryNotice, setTemplateLibraryLoadRevision, isSavingTemplate, applyingTemplateId,
    handleSaveSceneAsTemplate, handleDeleteTemplate, sceneBaseDocument, savedShots, transparentInsert,
    panelScrollRef, hasCloneFailure, hasPendingClone, hasPendingSharedCharacter, physicsInteractionLocked,
    insertBlocked, addPrimitive, addComposite, proceduralStarterDisabledReason, addProceduralStarterAsset,
    addSceneTemplate, addRoomBuild, applyRoomBuilderPreset, handleRoomBuilderSpecChange, deleteSelected,
    deleteSelectedCustomModel, duplicateSelected, duplicateSelectedLinked, duplicateSelectedCustomModel,
    updateTransform, updateCustomModelTransform, updateCustomModelMaterial, updateCustomModelAnimation,
    updateCustomModelPose, updateCustomModelMorph, updateCustomModelConstraints, reparentSceneEntity,
    bakeCustomModelRigConstraints, updateColor, applySurfacePreset, togglePrimitiveFlag, toggleCustomModelFlag,
    groundSelectedEntity, placeSelectedModelRecipe, centerAndGroundSelectedEntity, focusSelectedEntity,
    applyUserTemplate, handlePanelTabChange, updateLtToneSettings, updateBackgroundTransparency,
    requestUserClose, handleSaveToLibrary, handleInsert, selectedPrimitive, selectedCustomModel,
    selectedSemanticMaterials, selectedSemanticAssignments, selectedCharacterPassPlan,
    selectedBackgroundPassPlan, selectedModelAnimations, selectedModelJoints, selectedPoseJointKey,
    selectedPoseJoint, selectedRigBakeDisabledReason, selectedAimConstraint, selectedAimSuppressedByIk,
    selectedIkEndCandidates, selectedIkEndJointKey, selectedIkEndJoint, selectedIkMiddleJoint,
    selectedIkUpperJoint, selectedTwoBoneIkConstraint, selectedIkHasOverlap, selectedIkLimitReached,
    selectedIkTransformSupported, selectedPoseEulerDegrees, selectedModelMorphTargets, selectedMorphTargetKey,
    selectedMorphOverride, selectedAnimationClip, selectedAnimationDuration, commitSelectedPoseOverride,
    commitSelectedAimConstraint, commitSelectedTwoBoneIkConstraint, selectedIsLocked, ltToneSettings,
    hasFilledOutput, hideOnTab, immersiveSceneActive, mayApplyEmptySharedStageMutation,
    sharedCharacterCaptureElementIds, sharedStageMaterializationKind, sharedStageMutationKind, placementActive,
    canPlaceSelectedModelRecipe, centerGroundSelectionDisabledReason, layerListItems, selectedAimConstraints,
    selectedIkDefaultPole, selectedIkDefaultTarget, selectedTwoBoneIkConstraints, setPoseJointSelection,
    sceneRecoveryError, sharedStageUpdateBlockedReason,
  } = readStudioBg3dEditorBindings(R, h);
  const simpleMode = experienceMode === "simple";
  // "자동 단면"(카메라 쪽 벽 숨김) 설정 — 문서에 저장하지 않는 입력 편의다. 원클릭 웹툰 배경은 기본 켜짐(켜면 숨긴 벽을
  // 안내하고 한 번에 되돌리는 버튼을 준다), 방 만들기는 기본 꺼짐(예전 "방 추가"와 같은 동작)이라 따로 둔다.
  const [webtoonAutoCutaway, setWebtoonAutoCutaway] = useState(true);
  const [roomPanelAutoCutaway, setRoomPanelAutoCutaway] = useState(false);
  const [sidebarModelingProOpen, setSidebarModelingProOpen] = useSidebarState(false);
  const [sidebarCompositeStageOpen, setSidebarCompositeStageOpen] = useSidebarState(false);
  // 템플릿 탭 보조 패널은 기본 접힘 — 씬 템플릿·방 만들기가 핵심이고, 검증 장면·내 템플릿은
  // 필요할 때 열어 쓴다. 닫힌 동안은 마운트하지 않아 지연 청크도 함께 미룬다.
  const [sidebarVerifiedScenesOpen, setSidebarVerifiedScenesOpen] = useSidebarState(false);
  const [sidebarUserTemplateLibraryOpen, setSidebarUserTemplateLibraryOpen] = useSidebarState(false);
  const simplePanelCopy: Record<string, { label: string; hint: string }> = {
    shapes: { label: "소품", hint: "가구와 물건, 기본 도형 놓기" },
    templates: { label: "배경", hint: "교실이나 거리, 카페 같은 장소 만들기" },
    layers: { label: "장면", hint: "장면 속 인물과 배경, 소품 관리" },
    view: { label: "구도", hint: "카메라 각도와 원근, 조명으로 장면 연출" },
    lt: { label: "웹툰", hint: "선화와 톤, 컬러 가이드로 작화 준비" },
    models: { label: "인물", hint: "캐릭터와 포즈, 3D 소재 놓기" },
  };
  const panelTabs = simpleMode
    ? BG_PANEL_TABS.map((tab) => ({ ...tab, ...simplePanelCopy[tab.id] }))
    : BG_PANEL_TABS;
  const activeSceneGoal: StudioBg3dSceneGoal | null = activePanelTab === "templates"
    ? "background"
    : activePanelTab === "view"
      ? "camera"
      : activePanelTab === "models"
        ? "character"
        : activePanelTab === "shapes"
          ? "props"
          : activePanelTab === "lt"
            ? "webtoon"
            : null;
  const selectSceneGoal = (goal: StudioBg3dSceneGoal) => {
    if (goal === "background") handlePanelTabChange("templates");
    else if (goal === "camera") { handlePanelTabChange("view"); setViewEditorSection("camera"); }
    else if (goal === "character") { handlePanelTabChange("models"); setModelsPanelActivated(true); }
    else if (goal === "props") handlePanelTabChange("shapes");
    else { handlePanelTabChange("lt"); setLtEditorSection("line"); setLineArtPreview(true); }
  };
  const offered3dCommands = listOfferedStudio3dCommands();
  return (
          <aside className="flex min-h-0 min-w-0 w-full flex-col border-t border-line bg-panel lg:border-l lg:border-t-0" data-offered-3d-commands={offered3dCommands.map((command) => command.id).join(" ")}>
            {simpleMode ? <details className="shrink-0 border-b border-line"><summary className="min-h-12 cursor-pointer px-4 py-3 text-xs font-medium break-keep text-fg-2">3D 작업 시작 안내</summary>
              <StudioBg3dSceneDirectorPanel
                activeGoal={activeSceneGoal}
                disabled={isCapturing || isRestoringScene || physicsInteractionLocked || immersiveSceneActive}
                lineArtPreview={lineArtPreview}
                savedShotCount={savedShots?.length ?? 0}
                sceneHasContent={primitives.length > 0 || customModels.length > 0 || sharedCharacterCaptureElementIds.length > 0}
                onSelectGoal={selectSceneGoal}
                onOpenPro={onOpenPro}
              />
            </details> : null}
            {!simpleMode || h.marketplaceModelId ? (
              <StudioMarketplaceModelImportMount
                modelId={h.marketplaceModelId ?? null}
                scopeKey={h.sharedStageSessionScopeKey}
                disabled={Boolean(h.isRestoringScene || h.isUploadingModel || h.physicsInteractionLocked || h.immersiveSceneActive || h.sceneRecoveryError)}
                onImport={h.importMarketplaceModelFiles}
              />
            ) : null}
            <StudioBg3dTaskNavigation tabs={panelTabs} active={activePanelTab} onSelect={(id) => handlePanelTabChange(id as BgPanelTab)}
              blocked={physicsInteractionLocked || immersiveSceneActive} />

            <div
              ref={panelScrollRef}
              id="bg3d-panel-body"
              role="tabpanel"
              aria-labelledby={`bg3d-tab-${activePanelTab}`}
              className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5"
            >
              <div inert={physicsInteractionLocked} className="space-y-5">
              {open ? <StudioBg3dMissingTexturePanel ports={h.missingTextures} /> : null}
              {open && activePanelTab === "models" ? <StudioBg3dSkpInteractionPanel ports={h.skpInteractions} /> : null}
              {open ? <StudioBg3dDesktopWindowOpacity /> : null}
              {open ? (
                <StudioBg3dShapesPanel
                  hidden={hideOnTab("shapes")}
                  disabled={!isStudioBg3dSceneEditReady(h as Parameters<typeof isStudioBg3dSceneEditReady>[0])}
                  context={{
                  Boxes,
                  ADD_BUTTONS,
                  addPrimitive,
                  PRIMITIVE_DEFS,
                  compositeCategory,
                  setCompositeCategory,
                  COMPOSITE_CATEGORIES,
                  COMPOSITE_CATEGORY_LABELS,
                  COMPOSITE_PRESETS,
                  addComposite,
                  addProceduralStarterAsset,
                  proceduralStarterDisabledReason,
                  snapSettings,
                  setSnapSettings,
                  normalizeStudioBg3dSnapSettings,
                  Magnet,
                  studioBg3dSnapSettingsSummary,
                  STUDIO_BG3D_TRANSLATE_STEP_OPTIONS,
                  STUDIO_BG3D_ROTATE_STEP_OPTIONS_DEG,
                  selectedPrimitive,
                  isBgObjectVisible,
                  togglePrimitiveFlag,
                  Eye,
                  EyeOff,
                  isBgObjectLocked,
                  Lock,
                  Unlock,
                  selectedIsLocked,
                  groundSelectedEntity,
                  MoveDown,
                  centerGroundSelectionDisabledReason: centerGroundSelectionDisabledReason ?? undefined,
                  centerAndGroundSelectedEntity,
                  LocateFixed,
                  focusSelectedEntity,
                  ScanLine,
                  duplicateSelected,
                  duplicateSelectedLinked,
                  Copy,
                  Link2,
                  deleteSelected,
                  Trash2,
                  reparentSceneEntity,
                  layerListItems,
                  customModels,
                  effectivelyVisibleLayerIds: h.effectivelyVisibleLayerIds,
                  canSetStudioBg3dParent,
                  Vec3Field,
                  updateTransform,
                  radToDeg,
                  degToRad,
                  updateColor,
                  applySurfacePreset,
                  surfacePresets: STUDIO_BG3D_SURFACE_PRESETS,
                  selectedCustomModel,
                  toggleCustomModelFlag,
                  canPlaceSelectedModelRecipe,
                  placeSelectedModelRecipe,
                  duplicateSelectedCustomModel,
                  deleteSelectedCustomModel,
                  updateCustomModelTransform,
                  updateCustomModelMaterial,
                  DEFAULT_STUDIO_BG3D_MATERIAL_OVERRIDE,
                  selectedSemanticMaterials,
                  selectedCharacterPassPlan,
                  selectedBackgroundPassPlan,
                  selectedSemanticAssignments,
                  SEMANTIC_MATERIAL_SLOT_LABELS,
                  SEMANTIC_MATERIAL_CONFIDENCE_LABELS,
                  selectedModelJoints,
                  updateCustomModelConstraints,
                  DEFAULT_STUDIO_BG3D_CONSTRAINT_LAYER,
                  selectedAimConstraints,
                  selectedTwoBoneIkConstraints,
                  selectedPoseJointKey,
                  setPoseJointSelection,
                  selectedAimConstraint,
                  commitSelectedAimConstraint,
                  selectedAimSuppressedByIk,
                  selectedIkEndCandidates,
                  selectedIkEndJointKey,
                  setIkEndJointSelection,
                  selectedIkUpperJoint,
                  selectedIkMiddleJoint,
                  selectedIkEndJoint,
                  selectedTwoBoneIkConstraint,
                  selectedIkLimitReached,
                  selectedIkHasOverlap,
                  selectedIkTransformSupported,
                  commitSelectedTwoBoneIkConstraint,
                  selectedIkDefaultTarget,
                  selectedIkDefaultPole,
                  STUDIO_BG3D_MAX_TWO_BONE_IK_CONSTRAINTS,
                  selectedRigBakeDisabledReason,
                  bakeCustomModelRigConstraints,
                  selectedModelAnimations,
                  updateCustomModelAnimation,
                  DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK,
                  selectedAnimationClip: selectedAnimationClip ?? undefined,
                  BgAnimationPlayhead,
                  open,
                  activePanelTab,
                  selectedAnimationDuration,
                  modelAnimationTimeReadersRef,
                  updateCustomModelPose,
                  DEFAULT_STUDIO_BG3D_POSE_LAYER,
                  selectedPoseJoint,
                  commitSelectedPoseOverride,
                  selectedPoseEulerDegrees,
                  eulerDegreesToQuaternion,
                  selectedModelMorphTargets,
                  updateCustomModelMorph,
                  DEFAULT_STUDIO_BG3D_MORPH_LAYER,
                  selectedMorphTargetKey: selectedMorphTargetKey ?? "",
                  setMorphTargetSelection,
                  selectedMorphOverride,
                  }}
                />
              ) : null}

              {open && activePanelTab === "shapes" ? (
                <details
                  data-testid="bg3d-sidebar-modeling-pro-disclosure"
                  className="rounded-xl border border-line bg-card [word-break:keep-all]"
                  onToggle={(event) => setSidebarModelingProOpen(event.currentTarget.open)}
                >
                  <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg">
                    <span>Blender · SketchUp 고급 3D 모델링</span>
                    <span className="text-xs text-fg-3">압출, 스윕, 베벨, 대칭</span>
                  </summary>
                  {sidebarModelingProOpen ? (
                    <div className="border-t border-line p-2.5">
                      <SidebarSuspense fallback={<p className="p-2 text-xs text-fg-3">{bg3dPanelStatusText("studio.bg3dPanelStatus.editorSidebar.modelingLoading", "고급 모델링 도구를 불러오는 중이에요…")}</p>}>
                        <LazySidebarModelingProDrawer disabled={isCapturing || isRestoringScene || physicsInteractionLocked} />
                      </SidebarSuspense>
                    </div>
                  ) : null}
                </details>
              ) : null}

              <section hidden={hideOnTab("templates")}>
                {activePanelTab === "templates" ? (
                  <div className="mb-5 border-b border-line pb-4">
                    <Suspense fallback={(
                      <StudioPanelLoading label={t("studio.canvas.panelLoading.webtoonBackgroundTools", "웹툰 배경 도구를 불러오는 중이에요…")} />
                    )}>
                      <StudioBg3dWebtoonBackgroundPicker
                        availableParts={Math.max(0, sceneBaseDocument.budgets.complexity.maxNodes - primitives.length - customModels.length)}
                        disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                        autoCutaway={webtoonAutoCutaway}
                        onAutoCutawayChange={setWebtoonAutoCutaway}
                        onBuild={h.addGeneratedParts}
                        onShowParts={h.showSceneParts}
                        onFocusBuilt={focusSelectedEntity}
                      />
                    </Suspense>
                  </div>
                ) : null}
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold break-keep text-fg">
                  <LayoutTemplate size={15} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                  씬 템플릿
                </h3>
                {activePanelTab === "templates" ? (
                  <Suspense fallback={(
                    <StudioPanelLoading label={t("studio.canvas.panelLoading.templateTools", "템플릿 도구를 불러오는 중이에요…")} />
                  )}>
                    <StudioBg3dSceneTemplatePanel
                      templates={BG_SCENE_TEMPLATES}
                      templateCategories={BG_SCENE_TEMPLATE_CATEGORIES}
                      templateCategoryLabels={BG_SCENE_TEMPLATE_CATEGORY_LABELS}
                      compositePresets={COMPOSITE_PRESETS}
                      activeCategory={sceneTemplateCategory}
                      onCategoryChange={setSceneTemplateCategory}
                      onAddTemplate={addSceneTemplate}
                      templateInstances={h.templateInstanceSummaries}
                      organizationDisabledReason={h.templateOrganizationBlockedReason}
                      onSelectTemplateInstance={h.selectTemplateInstance}
                      onSelectAllTemplateInstances={h.selectAllTemplateInstances}
                      onGroundTemplateInstance={h.groundTemplateInstance}
                      onArrangeAllTemplateInstances={h.arrangeAllTemplateInstances}
                      onResetTemplateInstance={h.resetTemplateInstance}
                      onResetAllTemplateInstances={h.resetAllTemplateInstances}
                      onDeleteTemplateInstance={h.deleteTemplateInstance}
                      onDeleteAllTemplateInstances={h.deleteAllTemplateInstances}
                    />
                    <details
                      data-testid="bg3d-sidebar-verified-scenes-disclosure"
                      className="mt-4 rounded-xl border border-line bg-card [word-break:keep-all]"
                      onToggle={(event) => setSidebarVerifiedScenesOpen(event.currentTarget.open)}
                    >
                      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg">
                        <span>{t("studio.bg3d.verified.title", "검증 모델 장면")}</span>
                        <span className="text-xs text-fg-3">{t("studio.bg3d.verified.disclosureHint", "검증된 GLB 장면")}</span>
                      </summary>
                      {sidebarVerifiedScenesOpen ? (
                        <div className="border-t border-line p-2.5">
                          <SidebarSuspense fallback={<p className="p-2 text-xs text-fg-3">{t("studio.bg3dPanelStatus.editorSidebar.verifiedScenesLoading", "검증 장면을 불러오는 중이에요…")}</p>}>
                            <LazyVerifiedScenesPanel
                              disabled={isRestoringScene || isUploadingModel || isSavingTemplate || applyingTemplateId !== null}
                              onApply={entry => applyUserTemplate(entry, "verified-scene")}
                              onLinked={() => setModelsPanelActivated(false)}
                            />
                          </SidebarSuspense>
                        </div>
                      ) : null}
                    </details>
                    <details
                      data-testid="bg3d-sidebar-user-template-library-disclosure"
                      className="mt-4 rounded-xl border border-line bg-card [word-break:keep-all]"
                      onToggle={(event) => setSidebarUserTemplateLibraryOpen(event.currentTarget.open)}
                    >
                      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg">
                        <span>{t("studio.bg3d.userTemplateLibrary.title", "내 템플릿")}</span>
                        <span className="text-xs text-fg-3">{formatI18nTemplate(t(templateLibrary.length === 1 ? "studio.bg3d.userTemplateLibrary.countOne" : "studio.bg3d.userTemplateLibrary.count", "{count}개"), { count: templateLibrary.length })}</span>
                      </summary>
                      {sidebarUserTemplateLibraryOpen ? (
                        <div className="border-t border-line p-2.5">
                          <StudioBg3dUserTemplateLibraryPanel
                            entries={templateLibrary}
                            status={templateLibraryStatus}
                            notice={templateLibraryNotice}
                            isSaving={isSavingTemplate}
                            applyingTemplateId={applyingTemplateId}
                            saveDisabled={
                              isRestoringScene || isUploadingModel ||
                              !hasStudioBg3dTemplateContent({ primitives, customModels, document: sceneBaseDocument })
                            }
                            applyDisabled={isRestoringScene || isUploadingModel}
                            onSave={() => void handleSaveSceneAsTemplate()}
                            onApply={(entry) => void applyUserTemplate(entry)}
                            onDelete={(id: string) => void handleDeleteTemplate(id)}
                            onRetry={() => {
                              setTemplateLibraryLoadRevision((revision: number) => revision + 1);
                            }}
                          />
                        </div>
                      ) : null}
                    </details>
                  </Suspense>
                ) : null}

                <div className="mt-5 border-t border-line pt-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <h3 className="flex items-center gap-2 text-sm font-semibold break-keep text-fg">
                      <Home size={15} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
                      방 만들기
                    </h3>
                    <span className="rounded-full border border-line bg-card px-2 py-0.5 text-xs font-medium text-fg-3">
                      파라메트릭
                    </span>
                  </div>
                  {activePanelTab === "templates" ? (
                    <Suspense fallback={(
                      <StudioPanelLoading label={t("studio.canvas.panelLoading.roomBuilderTools", "방 만들기 도구를 불러오는 중이에요…")} />
                    )}>
                      <StudioBg3dRoomBuilderPanel
                        spec={roomBuilderSpec}
                        disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                        onSpecChange={handleRoomBuilderSpecChange}
                        onApplyPreset={applyRoomBuilderPreset}
                        onInsert={() => addRoomBuild({ autoCutaway: roomPanelAutoCutaway })}
                        autoCutaway={roomPanelAutoCutaway}
                        onAutoCutawayChange={setRoomPanelAutoCutaway}
                        onShowParts={h.showSceneParts}
                      />
                    </Suspense>
                  ) : null}
                </div>

                {activePanelTab === "templates" ? (
                  <div className="mt-5 border-t border-line pt-4">
                    <details
                      data-testid="bg3d-sidebar-composite-stage-disclosure"
                      className="rounded-xl border border-line bg-card [word-break:keep-all]"
                      onToggle={(event) => setSidebarCompositeStageOpen(event.currentTarget.open)}
                    >
                      <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg">
                        <span>고밀도 웹툰 배경 · 캐릭터 실시간 합성</span>
                        <span className="text-xs text-fg-3">6종 세트 · VRM 동기화</span>
                      </summary>
                      {sidebarCompositeStageOpen ? (
                        <div className="border-t border-line p-2.5">
                          <SidebarSuspense fallback={<p className="p-2 text-xs text-fg-3">{bg3dPanelStatusText("studio.bg3dPanelStatus.editorSidebar.compositeLoading", "실시간 합성 스테이지를 불러오는 중이에요…")}</p>}>
                            <LazySidebarCharacterCompositePanel
                              disabled={isCapturing || isRestoringScene || physicsInteractionLocked}
                              activeAtmosphereId={h.activeWebtoonAtmosphereId ?? null}
                            />
                          </SidebarSuspense>
                        </div>
                      ) : null}
                    </details>
                  </div>
                ) : null}
              </section>

            <StudioBg3dEditorSidebarExtras h={h} />
            <StudioBg3dGlbTexturePaintMount h={h} />
              </div>
              {/* 배치가 잠겨도 복사한 객체의 배치 취소는 사용할 수 있다. */}
              {open ? <StudioBg3dSidebarOutputTools outputScope={h.outputScope} clipboard={h.objectClipboard} /> : null}
            </div>
            <StudioBg3dActionFooter
              webglContextState={webglContextState}
              onChooseSixPass={(enabled) => h.updateSixPassLt(enabled ? DEFAULT_STUDIO_BG3D_SIX_PASS_LT_SETTINGS : null)}
              outputFormatLocked={operation === "update" && Boolean(h.initialScene?.output.sixPassLt)}
              sixPassUnavailableReason={h.sixPassLtUnavailableReason}
              frozenCut={h.frozenCut} sixPass={Boolean(h.sceneBaseDocument.output.sixPassLt)} teamCut={Boolean(h.cutWorkId && h.frozenCut)}
              sceneRecoveryError={sceneRecoveryError}
              hasCloneFailure={hasCloneFailure}
              isRestoringScene={(isRestoringScene || h.readinessState?.phase === "initializing") && h.engineRuntime?.plan?.status === "available"}
              hasPendingClone={hasPendingClone}
              hasPendingSharedCharacter={hasPendingSharedCharacter}
              hasFilledOutput={hasFilledOutput}
              onEnableFilledOutput={() => {
                updateLtToneSettings({ mode: "flat", type: "color", opacity: 1 });
                setLtEditorSection("tone");
              }}
              sharedStageUpdateBlockedReason={sharedStageUpdateBlockedReason}
              onOpenSharedStage={() => setActivePanelTab("layers")}
              error={error} outputUnavailableReason={placementActive || h.objectClipboard?.busy || h.objectClipboard?.preview
                ? bt("장면에서 배치를 확정하거나 배치 도구에서 취소한 뒤 계속하세요.", "Finish the placement in the scene or cancel it from the placement controls to continue.")
                : h.sixPassLtInsertUnavailableReason}
              saveNotice={librarySaveNotice}
              isCapturing={isCapturing}
              deletingModelInProgress={deletingModelId !== null}
              saveDisabled={
                (primitives.length === 0 && customModels.length === 0)
                || isCapturing
                || placementActive || h.objectClipboard?.busy || Boolean(h.objectClipboard?.preview)
                || insertBlocked
                || immersiveSceneActive
              }
              onClose={requestUserClose}
              onSave={handleSaveToLibrary}
              insertDisabled={(
                primitives.length === 0 &&
                customModels.length === 0 &&
                sharedCharacterCaptureElementIds.length === 0 &&
                !mayApplyEmptySharedStageMutation
              ) || isCapturing
                || placementActive || h.objectClipboard?.busy || Boolean(h.objectClipboard?.preview)
                || insertBlocked
                || immersiveSceneActive
                || sharedStageUpdateBlockedReason !== null || Boolean(h.sixPassLtInsertUnavailableReason)}
              onInsert={handleInsert}
              operation={operation}
              mutationKind={sharedStageMutationKind}
              materializationKind={sharedStageMaterializationKind}
              captureElementCount={sharedCharacterCaptureElementIds.length}
              toneOutputType={ltToneSettings.type}
              transparentInsert={transparentInsert}
              onTransparentInsertChange={updateBackgroundTransparency}
              simpleMode={simpleMode}
            />
          </aside>
  );
}
