import { StudioVrmStorageNotice } from "../storage-feedback/StudioDeviceStorageMessage";
import { StudioVrmPoseSave } from "./StudioVrmPoseSave";
import { StudioVrmPoseClipboard } from "./StudioVrmPoseClipboard";
import { StudioVrmPaintMaterialControls } from "./StudioVrmPaintMaterialControls";
import { frozenStatus4Text } from "../studio-media-poser-status-i18n";
/**
  type CustomPose,
  type ExpressionAction,
  type StudioVrmIkConstraint,
 * Studio VRM poser view slice extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 * The caller passes one host object; this component destructures the original local names.
 */
import { StudioVrmTextureExportButton } from "./StudioVrmTextureExportButton";
import {
  FlipHorizontal2,
  Sliders,
  Compass,
  UserRound,
} from "lucide-react";
import { useMemo } from "react";

import { EXPRESSION_PRESETS } from "../studio-pose-presets";

import {
  removeStudioVrmIkConstraint,
} from "./studio-vrm-ik-constraints";
import { hasExpressionName, useFaceNames, useFaceText } from "./studio-vrm-face-i18n";
import {
  CHARACTER_PANEL_SECTIONS,
} from "./studio-vrm-poser-catalogs";
import { useStudioVrmPoserFrameText } from "./studio-vrm-poser-frame-i18n";
import {
  cx,
  getExpressionCategory,
} from "./studio-vrm-poser-helpers";
import { applyExpressionWeightsToVrm } from "./studio-vrm-poser-utils";
import {
  StudioVrmAvatarForgePanel,
} from "./StudioVrmAvatarForgePanel";
import {
  StudioVrmExpressionPresetVisual,
} from "./StudioVrmSemanticVisual";
import {
  inspectStudioVrmSemanticFaceMorphProfile,
} from "./studio-vrm-semantic-face-morph";
import {
  StudioVrmAvatarReferenceRecommendationsPanel,
} from "./StudioVrmAvatarReferenceRecommendationsPanel";
import {
  StudioVrmCharacterLibraryPanel,
} from "./StudioVrmCharacterLibraryPanel";
import {
  StudioVrmPhotoPoseScanner,
} from "./StudioVrmPhotoPoseScanner";
import { StudioVrmJointHandleCard } from "./StudioVrmJointHandleCard";
import { StudioVrmPoseLibrarySection } from "./StudioVrmPoseLibrarySection";
import {
  StudioVrmPoseMaterialPanel,
} from "./StudioVrmPoseMaterialPanel";
import { useAvatarReferenceText } from "./studio-vrm-avatar-reference-i18n";
import { useStudioVrmSurfacePaintStatusText } from "./studio-vrm-surface-paint-status-i18n";
import {
  StudioVrmRigAssistPanel,
} from "./StudioVrmRigAssistPanel";
import {
  StudioVrmTexturePaintPanel,
} from "./StudioVrmTexturePaintPanel";
import {
  studioVrmAvatarReferenceCatalogueDiagnosticMessage,
} from "./useStudioVrmAvatarReferenceCatalogue";

import type { ExpressionAction } from "./studio-vrm-poser-catalogs";
import type { StudioVrmIkConstraint } from "./studio-vrm-scene-document";
import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";
import type { CustomPose } from "./StudioVrmPoserTypes";
import type {
  VRM,
} from "@pixiv/three-vrm";
import { reducedMotion } from "@/shared/hooks/use-in-view";

export function StudioVrmPoserPanelBodyA({ h }: { h: StudioVrmPoserHost }) {
  const frame = useStudioVrmPoserFrameText();
  const text = useFaceText();
  const names = useFaceNames();
  const paintStatus = useStudioVrmSurfacePaintStatusText();
  const referenceText = useAvatarReferenceText();
  const {
    status,
    vrm,
    activePoseId,
    customYOffset,
    poseTranslations,
    ikConstraints,
    rigJointProfile,
    setRigJointProfile,
    fullBodyIkEnabled,
    setFullBodyIkEnabled,
    footPlantEnabled,
    setFootPlantEnabled,
    rigFloorHeight,
    setRigFloorHeight,
    activeExpressionId,
    setActiveExpressionId,
    expressionWeights,
    setExpressionWeights,
    activeExpressionCategory,
    setActiveExpressionCategory,
    activePanelTab,
    activeCharacterSection,
    avatarForgeReferenceSurfaceActive,
    avatarForgeReferenceCatalogue,
    texturePaintSettings,
    texturePaintEyedropperActive,
    setTexturePaintEyedropperActive,
    texturePaintRuntime,
    texturePaintSnapshot,
    texturePaintPersistenceStatus,
    setTexturePaintPersistenceStatus,
    texturePaintPersistenceError,
    setTexturePaintPersistenceError,
    setTexturePaintRestoreRetryToken,
    poseQuery,
    setPoseQuery,
    poseBucket,
    setPoseBucket,
    recentPoseState,
    recentCharacterState,
    selectedIkPole,
    setSelectedIkPole,
    setJointHandleStatus,
    canUndo,
    canRedo,
    isCapturing,
    isThumbnailCapturing,
    libraryEntries,
    libraryNextCursor,
    isLoadingLibraryPage,
    libraryStatus,
    libraryError,
    activeModelId,
    isUploading,
    deletingModelId,
    avatarForgeState,
    setAvatarForgeReferencePreview,
    avatarForgeReferencePreviewActive,
    proportionRigStatus,
    proportionRigMessage,
    proportionRigReceipt,
    proportionHeadMeasurement,
    detectedOriginalHairCount,
    fingerEdits,
    isSharingPose,
    savedPoses,
    vrmCreativePersistenceStatus,
    vrmCreativePersistenceMessage,
    preserveExpression,
    setPreserveExpression,
    idleAnimation,
    webcamActive,
    vrmRef,
    texturePaintRestoreAbortRef,
    panelScrollRef,
    persistentIkReconciling,
    handleCharacterSectionChange,
    handleCharacterTabKeyDown,
    handleTexturePaintSettingsChange,
    handleTexturePaintUndo,
    handleTexturePaintRedo,
    handleTexturePaintReset,
    cancelJointIkTransaction,
    texturePaintDisabledReason,
    texturePaintStrokeActive,
    texturePaintTargetLabel,
    texturePaintStatus,
    poseMaterialRuntimeDisabled,
    portableLockedPoseBones,
    handleCapturePoseMaterial,
    handleApplyPoseMaterial,
    handlePoseMaterialProvenanceInvalidated,
    handleResetPoseTranslations,
    avatarForgeReferenceInteractionBlocked,
    handleAvatarForgeReferencePreview,
    handleAvatarForgeReferenceApply,
    handleAvatarForgeChange,
    hideOnTab,
    hideOnCharacterSection,
    availableExpressionActions,
    vrmCreativeReadOnly,
    handleSavePose,
    handleDeletePose,
    handleCustomPoseSelect,
    handleCopyPose,
    handlePastePose,
    handleExportPoses,
    handleImportPoses,
    handleDeleteEntry,
    handleFileChange,
    handleGeneratedVrmFile,
    loadModelFromLibraryEntry,
    handleLoadMoreVrmLibrary,
    handleRetryVrmLibraryRefresh,
    handleVisibleVrmThumbnailWindow,
    handlePoseSelect,
    handlePhotoPoseApply,
    handleMirrorPose,
    commitIkConstraintSettings,
    handleExpressionSelect,
    handleExpressionPresetSelect,
    updateExpressionWeight,
  } = h;
  const semanticFaceMorphProfile = useMemo(
    () => inspectStudioVrmSemanticFaceMorphProfile(vrm),
    [vrm],
  );
  return (
              <>
              {!h.cutPaintSession && activePanelTab === "character" ? (
                <div className="sticky -top-4 z-20 -mx-4 -mt-4 border-b border-line bg-panel/95 px-4 py-2 sm:-mx-5 sm:px-5">
                  <div role="tablist" aria-label={text("sections")} className="grid grid-cols-5 gap-1">
                    {CHARACTER_PANEL_SECTIONS.map((section) => {
                      const SectionIcon = section.icon;
                      const selected = activeCharacterSection === section.id;
                      return (
                        <button
                          key={section.id}
                          id={`vrm-character-subtab-${section.id}`}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          aria-controls={`vrm-character-section-${section.id}`}
                          tabIndex={selected ? 0 : -1}
                          onKeyDown={handleCharacterTabKeyDown}
                          className={cx(
                            "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-lg border px-1 py-1 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                            selected
                              ? "border-accent/55 bg-accent-soft text-accent"
                              : "border-transparent text-fg-3 hover:bg-raised hover:text-fg"
                          )}
                          onClick={() => handleCharacterSectionChange(section.id)}
                        >
                          <SectionIcon size={14} aria-hidden />
                          <span className="line-clamp-2 break-words text-center">{names.section(section.id)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <StudioVrmCharacterLibraryPanel
                hidden={hideOnCharacterSection("library")}
                entries={libraryEntries}
                recentCharacterIds={recentCharacterState.ids}
                libraryStatus={libraryStatus}
                libraryError={libraryError}
                activeModelId={activeModelId}
                deletingModelId={deletingModelId}
                modelStatus={status}
                isUploading={isUploading}
                hasMoreEntries={libraryNextCursor !== null}
                isLoadingMore={isLoadingLibraryPage}
                onFileChange={handleFileChange}
                onLoadMore={handleLoadMoreVrmLibrary}
                onRetry={handleRetryVrmLibraryRefresh}
                onSelect={loadModelFromLibraryEntry}
                onDelete={handleDeleteEntry}
                onVisibleWindowChange={handleVisibleVrmThumbnailWindow}
                onCollapse={() => {
                  panelScrollRef.current?.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
                }}
              />

              <section
                id="vrm-character-section-forge"
                role="tabpanel"
                aria-labelledby="vrm-character-subtab-forge"
                hidden={hideOnCharacterSection("forge")}
              >
                <StudioVrmAvatarForgePanel
                  state={avatarForgeState}
                  sculptSessionId={activeModelId}
                  disabled={
                    isCapturing
                    || isSharingPose
                    || isThumbnailCapturing
                    || proportionRigStatus === "applying"
                    || proportionRigStatus === "reload-required"
                  }
                  onGeneratedFile={(file) => {
                    void handleGeneratedVrmFile(file);
                  }}
                  detectedOriginalHairCount={detectedOriginalHairCount}
                  proportionMetrics={proportionRigReceipt?.metrics ?? null}
                  proportionMetricsLabel={
                    (
                      proportionRigReceipt?.headMeasurement?.source
                      ?? proportionHeadMeasurement?.source
                    ) === "eye-landmarks"
                      ? text("eyeLandmarkEstimate")
                      : text("modelBoundsEstimate")
                  }
                  proportionPresetNote={
                    proportionRigReceipt?.presetResolution?.clamped
                      ? text("proportionClamped", {
                        target: proportionRigReceipt.presetResolution.targetHeadUnits,
                        achieved: (Math.round(proportionRigReceipt.presetResolution.achievedHeadUnits * 10) / 10).toFixed(1),
                      })
                      : null
                  }
                  proportionUnavailableReason={
                    proportionRigStatus === "unavailable" || proportionRigStatus === "reload-required"
                      ? proportionRigMessage || frozenStatus4Text("studio.frozenStatus4.vrmA.rigStatusUnknown", "리그 준비 상태를 확인할 수 없어요.")
                      : null
                  }
                  semanticFaceMorphProfile={semanticFaceMorphProfile}
                  onChange={handleAvatarForgeChange}
                />
                <div className="mt-3">
                  <StudioVrmAvatarReferenceRecommendationsPanel
                    catalogue={
                      avatarForgeReferenceSurfaceActive
                        ? avatarForgeReferenceCatalogue.catalogue
                        : null
                    }
                    catalogueStatus={
                      avatarForgeReferenceSurfaceActive
                        ? avatarForgeReferenceCatalogue.status
                        : "idle"
                    }
                    catalogueUnavailableReason={
                      avatarForgeReferenceCatalogue.status === "unavailable"
                        ? studioVrmAvatarReferenceCatalogueDiagnosticMessage(
                            avatarForgeReferenceCatalogue.diagnosticCode,
                            referenceText,
                          )
                        : undefined
                    }
                    disabled={avatarForgeReferenceInteractionBlocked()}
                    previewingPresetId={avatarForgeReferencePreviewActive?.presetId ?? null}
                    onCatalogueRetry={avatarForgeReferenceCatalogue.retry}
                    onPreview={handleAvatarForgeReferencePreview}
                    onPreviewClear={() => setAvatarForgeReferencePreview(null)}
                    onApply={handleAvatarForgeReferenceApply}
                  />
                </div>
              </section>

              {!h.cutPaintSession && !hideOnCharacterSection("surface") ? <StudioVrmTextureExportButton runtime={texturePaintRuntime}
                disabled={texturePaintDisabledReason.length > 0 || texturePaintStrokeActive || !texturePaintRuntime?.hasExportablePaintSurface()} /> : null}
              {!hideOnCharacterSection("surface") ? <StudioVrmPaintMaterialControls runtime={texturePaintRuntime}
                snapshot={texturePaintSnapshot} disabled={texturePaintDisabledReason.length > 0 || texturePaintStrokeActive} /> : null}
              <StudioVrmTexturePaintPanel
                channel={texturePaintSnapshot?.channel ?? "baseColor"}
                supportedChannels={texturePaintSnapshot?.supportedChannels ?? ["baseColor"]}
                onChannelChange={(channel) => {
                  if (texturePaintDisabledReason.length > 0 || texturePaintStrokeActive) return;
                  if (texturePaintRuntime?.setChannel(channel).ok) setTexturePaintEyedropperActive(false);
                }}
                hidden={hideOnCharacterSection("surface")}
                disabled={!texturePaintRuntime || texturePaintDisabledReason.length > 0}
                settings={texturePaintSettings}
                activeTargetId={texturePaintSnapshot?.activeTargetId ?? null}
                activeTextureLabel={texturePaintTargetLabel}
                surfaceBrushUnavailableReason={paintStatus("brushScope")}
                status={texturePaintStatus}
                restoreError={
                  texturePaintPersistenceStatus === "error"
                    ? texturePaintPersistenceError || frozenStatus4Text("studio.frozenStatus4.vrmA.paintRestoreFailed", "저장된 표면 페인팅을 복원하지 못했어요.")
                    : null
                }
                strokeActive={texturePaintStrokeActive}
                targetCount={texturePaintSnapshot?.targets.length ?? 0}
                canUndo={(texturePaintSnapshot?.history.undoCount ?? 0) > 0}
                canRedo={(texturePaintSnapshot?.history.redoCount ?? 0) > 0}
                eyedropperActive={texturePaintEyedropperActive}
                onSettingsChange={handleTexturePaintSettingsChange}
                onUndo={handleTexturePaintUndo}
                onRedo={handleTexturePaintRedo}
                onEyedropperToggle={() =>
                  setTexturePaintEyedropperActive((active: boolean) => !active)}
                onResetActiveTexture={handleTexturePaintReset}
                onRetryRestore={() => {
                  texturePaintRestoreAbortRef.current?.abort();
                  setTexturePaintPersistenceError("");
                  setTexturePaintPersistenceStatus("restoring");
                  setTexturePaintRestoreRetryToken((token: number) => token + 1);
                }}
              />

              <section hidden={hideOnTab("face")}>
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
                  <Compass size={15} className="text-accent" aria-hidden />
                  {text("title")}
                </h3>
                {availableExpressionActions.length > 0 ? (
                  <div className="grid grid-cols-2 gap-2">
                    {availableExpressionActions.map((action: ExpressionAction) => (
                      <button
                        key={action.id}
                        type="button"
                        className={cx(
                          "min-h-[3rem] rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45",
                          activeExpressionId === action.id
                            ? "border-accent/55 bg-accent-soft text-accent"
                            : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                        )}
                        disabled={!vrm}
                        onClick={() => handleExpressionSelect(action)}
                      >
                        <span className="block truncate text-xs font-bold">{names.expression(action)}</span>
                        <span className="mt-0.5 block text-xs text-fg-3">{names.tone(action)}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-line bg-card/45 px-3 py-4 text-xs leading-relaxed text-fg-3">{frozenStatus4Text("studio.frozenStatus4.vrmA.emptyNoExpressions", "이 VRM에는 사용할 수 있는 표정 프리셋이 없어요.")}</p>
                )}

                {/* 표정 조합 프리셋(studio-pose-presets) — 여러 blendshape를 섞은 만화식 표정을 원클릭 적용 */}
                <div className="mt-3 border-t border-line/45 pt-3">
                  <p className="mb-2 text-xs font-bold uppercase tracking-wider text-fg-3">{text("presets", { count: EXPRESSION_PRESETS.length })}</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {EXPRESSION_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        title={names.preset(preset, "mood")}
                        className={cx(
                          "flex min-h-[3.4rem] flex-col items-center justify-center gap-0.5 rounded-xl border px-1.5 py-1.5 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45",
                          activeExpressionId === `preset:${preset.id}`
                            ? "border-accent/55 bg-accent-soft text-accent"
                            : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                        )}
                        disabled={!vrm}
                        onClick={() => handleExpressionPresetSelect(preset)}
                      >
                        <StudioVrmExpressionPresetVisual preset={preset} label={text("presetPreview", { name: names.preset(preset, "name") })} className="size-8" />
                        <span className="line-clamp-2 w-full break-words text-xs font-bold">{names.preset(preset, "name")}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section hidden={hideOnTab("face")} className="rounded-xl border border-line bg-card/45 p-3">
                <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-bold text-fg [word-break:keep-all]">
                  <Sliders size={14} className="text-accent" aria-hidden />
                  {text("mixTitle")}
                </h3>
                <p className="mb-3 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                  {text("mixHint")}
                </p>

                <div className="mb-3 flex flex-wrap gap-1">
                  {[
                    { id: "emotion", label: text("categoryEmotion") },
                    { id: "eye", label: text("categoryEye") },
                    { id: "mouth", label: text("categoryMouth") },
                    { id: "custom", label: text("categoryCustom") },
                  ].map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      className={cx(
                        "min-h-11 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors motion-reduce:transition-none [word-break:keep-all]",
                        activeExpressionCategory === cat.id
                          ? "border-accent/60 bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:bg-raised"
                      )}
                      onClick={() => setActiveExpressionCategory(cat.id)}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {(() => {
                  const filteredActions = availableExpressionActions.filter(
                    (action: ExpressionAction) => action.name !== null && getExpressionCategory(action) === activeExpressionCategory
                  );

                  if (filteredActions.length > 0) {
                    return (
                      <div className="space-y-2.5">
                        {filteredActions.map((action: ExpressionAction) => {
                          const name = action.name!;
                          const label = names.expression(action);
                          const weight = expressionWeights[name] ?? 0;
                          // "기타/커스텀" 카테고리엔 제작자가 스냅(0/1)으로 표시해 둔 표정(isBinary)이
                          // 섞여 있을 수 있어, 슬라이더 대신 켜기/끄기 토글로 보여준다.
                          const isBinary = vrm?.expressionManager?.getExpression(name)?.isBinary ?? false;
                          return (
                            <div key={name} className="flex items-center gap-2 text-xs text-fg-3">
                              <span
                                className={cx("w-20 shrink-0 font-semibold text-fg-2", hasExpressionName(name) ? "line-clamp-2 break-words" : "truncate")}
                                title={label}
                              >
                                {label}:
                              </span>
                              {isBinary ? (
                                <button
                                  type="button"
                                  disabled={!vrm}
                                  onClick={() => updateExpressionWeight(name, weight > 0 ? 0 : 1)}
                                  className="flex min-h-11 flex-1 items-center rounded-lg px-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-45"
                                  aria-pressed={weight > 0}
                                  aria-label={text("toggle", { name: label })}
                                >
                                  <span
                                    aria-hidden="true"
                                    className={cx(
                                      "block h-2 w-full rounded-full border transition-colors motion-reduce:transition-none",
                                      weight > 0 ? "border-accent bg-accent" : "border-line bg-card"
                                    )}
                                  />
                                </button>
                              ) : (
                                <input
                                  type="range"
                                  min="0"
                                  max="1"
                                  step="0.05"
                                  value={weight}
                                  disabled={!vrm}
                                  aria-label={text("strength", { name: label })}
                                  className="h-2 flex-1 accent-accent"
                                  onChange={(e) => updateExpressionWeight(name, Number(e.target.value))}
                                />
                              )}
                              <span className="w-9 text-right numeral tabular-nums">{Math.round(weight * 100)}%</span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  }

                  return (
                    <p className="text-center py-2 text-xs text-fg-3">{text("emptyCategory")}</p>
                  );
                })()}

                <button
                  type="button"
                  className="mt-3 min-h-11 w-full rounded-lg border border-line bg-card py-1.5 text-xs text-fg hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
                  disabled={!vrm || Object.keys(expressionWeights).length === 0}
                  onClick={() => {
                    setExpressionWeights({});
                    setActiveExpressionId("neutral");
                    if (vrmRef.current) {
                      applyExpressionWeightsToVrm(vrmRef.current, {});
                    }
                  }}
                >
                  {text("resetMix")}
                </button>
              </section>

              <section hidden={hideOnTab("pose")}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-fg">
                    <UserRound size={15} className="text-accent" aria-hidden />
                    {frame.text("poseTitle")}
                  </h3>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={!vrm}
                      onClick={() => handleMirrorPose("all")}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-card px-2 py-1 text-xs font-bold text-fg-2 hover:bg-raised disabled:opacity-45"
                      title={frame.text("mirrorHint")}
                    >
                      <FlipHorizontal2 size={11} aria-hidden /> {frame.text("mirror")}
                    </button>
                    <StudioVrmPoseSave key={activeModelId} count={savedPoses.length} label={frame.text("save")}
                      disabled={!vrm || vrmCreativeReadOnly || poseMaterialRuntimeDisabled || status !== "ready" || vrmCreativePersistenceStatus === "saving"}
                      onSave={handleSavePose} />
                  </div>
                </div>

                <StudioVrmPoseClipboard key={activeModelId} disabled={poseMaterialRuntimeDisabled || status !== "ready"}
                  onCopy={handleCopyPose} onPaste={handlePastePose} />

                <StudioVrmJointHandleCard h={h} />

                <StudioVrmRigAssistPanel
                  disabled={!vrm || webcamActive || idleAnimation || isCapturing || persistentIkReconciling}
                  jointProfile={rigJointProfile}
                  fullBodyIk={fullBodyIkEnabled}
                  footPlant={footPlantEnabled}
                  floorHeight={rigFloorHeight}
                  rootYOffset={customYOffset}
                  translations={poseTranslations}
                  ikConstraints={ikConstraints}
                  onJointProfileChange={(profile) => {
                    cancelJointIkTransaction();
                    setRigJointProfile(profile);
                    setJointHandleStatus("");
                  }}
                  onFullBodyIkChange={(enabled) => {
                    cancelJointIkTransaction();
                    setFullBodyIkEnabled(enabled);
                    setJointHandleStatus("");
                  }}
                  onFootPlantChange={(enabled) => {
                    cancelJointIkTransaction();
                    setFootPlantEnabled(enabled);
                    setJointHandleStatus("");
                  }}
                  onFloorHeightChange={(height) => {
                    cancelJointIkTransaction();
                    setRigFloorHeight(height);
                    setJointHandleStatus("");
                  }}
                  onResetTranslations={() => {
                    cancelJointIkTransaction({ restoreBaseline: false });
                    handleResetPoseTranslations();
                    setJointHandleStatus(frozenStatus4Text("studio.frozenStatus4.vrmA.rootReset", "저장된 root·골반·척추 이동을 초기화했어요."));
                  }}
                  onConstraintEnabledChange={(effector, enabled) => {
                    commitIkConstraintSettings(
                      ikConstraints.map((constraint: StudioVrmIkConstraint) => (
                        constraint.effector === effector ? { ...constraint, enabled } : constraint
                      )),
                      enabled ? frozenStatus4Text("studio.frozenStatus4.vrmA.pinEnabled", "고정점을 다시 활성화했어요.") : frozenStatus4Text("studio.frozenStatus4.vrmA.pinDisabled", "고정점을 계산과 화면에서 제외했어요."),
                    );
                  }}
                  onConstraintLockedChange={(effector, locked) => {
                    commitIkConstraintSettings(
                      ikConstraints.map((constraint: StudioVrmIkConstraint) => (
                        constraint.effector === effector ? { ...constraint, locked } : constraint
                      )),
                      locked ? frozenStatus4Text("studio.frozenStatus4.vrmA.pinLockKept", "다른 포즈 편집 중에도 고정점을 유지해요.") : frozenStatus4Text("studio.frozenStatus4.vrmA.pinLockReleased", "고정점 유지 잠금을 해제했어요."),
                    );
                  }}
                  onConstraintRemove={(effector) => {
                    if (selectedIkPole === effector) setSelectedIkPole(null);
                    commitIkConstraintSettings(
                      removeStudioVrmIkConstraint(ikConstraints, effector),
                      frozenStatus4Text("studio.frozenStatus4.vrmA.pinRemoved", "손·발 고정점을 삭제했어요."),
                    );
                  }}
                />

                <label className="mb-3 flex min-h-11 items-center gap-2 text-xs text-fg-2 cursor-pointer bg-card/30 border border-line/50 p-2 rounded-lg hover:bg-raised/40 transition-colors motion-reduce:transition-none [word-break:keep-all]">
                  <input
                    type="checkbox"
                    checked={preserveExpression}
                    onChange={(e) => setPreserveExpression(e.target.checked)}
                    className="size-3.5 accent-accent cursor-pointer"
                  />
                  <span className="font-medium">{frame.text("keepExpression")}</span>
                </label>

                <StudioVrmPhotoPoseScanner
                  disabled={poseMaterialRuntimeDisabled}
                  onApply={handlePhotoPoseApply}
                />

                <StudioVrmPoseMaterialPanel
                  hostAccount={h.poseMaterialAccount}
                  disabled={poseMaterialRuntimeDisabled}
                  activeMaterialId={
                    activePoseId.startsWith("pose-material:")
                      ? activePoseId.slice("pose-material:".length)
                      : null
                  }
                  lockedBoneCount={portableLockedPoseBones().length}
                  onCapture={handleCapturePoseMaterial}
                  onApply={handleApplyPoseMaterial}
                  onMaterialDeleted={handlePoseMaterialProvenanceInvalidated}
                  onMaterialReplaced={handlePoseMaterialProvenanceInvalidated}
                />

                <StudioVrmPoseLibrarySection
                  ready={Boolean(vrm)}
                  activePoseId={activePoseId}
                  bucket={poseBucket}
                  query={poseQuery}
                  recentIds={recentPoseState.ids}
                  savedPoses={savedPoses}
                  savedPosesReady={!poseMaterialRuntimeDisabled && status === "ready"}
                  readOnly={vrmCreativeReadOnly}
                  storageNotice={vrmCreativePersistenceMessage ? (
                    <StudioVrmStorageNotice message={vrmCreativePersistenceMessage} authority={vrmCreativePersistenceStatus} />
                  ) : null}
                  onBucketChange={setPoseBucket}
                  onQueryChange={setPoseQuery}
                  onSelect={handlePoseSelect}
                  onSelectSaved={handleCustomPoseSelect}
                  onDeleteSaved={handleDeletePose}
                  onExport={handleExportPoses}
                  onImport={handleImportPoses}
                />
              </section>
              </>
  );
}
