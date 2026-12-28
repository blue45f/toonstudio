/**
  type LightingParams,
  type StudioVrmCostumeMeshEntry,
  type VrmMaterialFx,
 * Studio VRM poser view slice extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 * The caller passes one host object; this component destructures the original local names.
 */
import {
  Camera,
  Hand,
  ChevronDown,
  Info,
  Paintbrush,
  RotateCcw,
  Sliders,
  Compass,
  Trash2,
  Layers,
} from "lucide-react";
import * as THREE from "three";

import { useT } from "@/shared/lib/i18n";
import "../studio-vrm-panel-status-i18n";

import {
  COSTUME_SLOT_LABELS,
  COSTUME_PALETTES,
  type CostumeSlot,
} from "./studio-vrm-costume";
import {
  STUDIO_VRM_FULL_STATE_MAX_NAME_LENGTH,
} from "./studio-vrm-creative-sqlite-repository";
import {
  STUDIO_VRM_FINGER_NAMES,
  type StudioVrmFingerName,
  readStudioVrmFingerCurlDegrees,
} from "./studio-vrm-finger-curl";
import { studioVrmFingerAccess } from "./studio-vrm-finger-access";
import {
  resolveStudioVrmPropInspectionPreset,
} from "./studio-vrm-inspection-framing";
import {
  CAMERA_PRESETS,
  ENV_VARIANTS,
  HAND_SHAPE_PRESETS,
} from "./studio-vrm-poser-catalogs";
import {
  cx,
} from "./studio-vrm-poser-helpers";
import {
  applyVrmMaterialFx,
  DEFAULT_VRM_MATERIAL_FX,
} from "./studio-vrm-poser-utils";
import {
  STUDIO_VRM_LIGHTING_QUICK_PRESETS,
} from "./studio-vrm-poser-ux";
import { useSceneStagingName, useSceneStagingText } from "./studio-vrm-scene-staging-i18n";
import {
  StudioVrmBroadcastPreviewPanel,
} from "./StudioVrmBroadcastPreview";
import {
  CONTROL_BUTTON,
} from "./StudioVrmPoserTypes";
import {
  StudioVrmMotionClipSection,
} from "./StudioVrmMotionClipSection";
import { createStudioVrmPropActions } from "./studio-vrm-prop-actions";
import {
  StudioVrmPropPanel,
} from "./StudioVrmPropPanel";

import type { StudioVrmCostumeMeshEntry } from "./studio-vrm-costume-runtime";
import type { LightingParams, VrmMaterialFx  } from "./studio-vrm-poser-utils";
import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

export function StudioVrmPoserPanelBodyC({ h }: { h: StudioVrmPoserHost }) {
  const t = useT();
  const text = useSceneStagingText();
  const nameOf = useSceneStagingName();
  const {
    error,
    vrm,
    activeCameraId,
    setActiveCameraId,
    bodyRotation,
    broadcastBackgroundId,
    setBroadcastBackgroundId,
    broadcastPreviewError,
    setBroadcastPreviewError,
    isCapturing,
    isThumbnailCapturing,
    fingerEdits,
    resetEditableFingers,
    lighting,
    setLighting,
    envVariant,
    setEnvVariant,
    transparentBackground,
    setTransparentBackground,
    insertBackgroundColor,
    setInsertBackgroundColor,
    fullStateName,
    setFullStateName,
    savedFullStates,
    materialFx,
    setMaterialFx,
    isSharingPose,
    lightingTone,
    setLightingTone,
    vrmCreativePersistenceStatus,
    vrmPropItems,
    selectedVrmPropUid,
    setSelectedVrmPropUid,
    costumeState,
    costumeMeshes,
    selectedCostumeKey,
    setSelectedCostumeKey,
    effectivePropRigMetrics,
    idleAnimation,
    setIdleAnimation,
    webcamActive,
    vrmRef,
    broadcastPreviewDisabledReason,
    handleBroadcastPreviewStart,
    hideOnTab,
    hideOnCharacterSection,
    hasMToonMaterial,
    vrmCreativeReadOnly,
    handleCopyFullState,
    handlePasteFullState,
    handleSaveFullLocal,
    handleDeleteFullLocal,
    handleLoadFullLocal,
    applyLightingQuickPreset,
    updateFingerCurl,
    applyHandPosePreset,
    handleBodyRotationChange,
    isCostumeAutoHidden,
    toggleCostumeMesh,
    recolorCostumeMesh,
    recolorCostumeSlot,
    resetCostume,
    handleMotionClipSelect,
  } = h;
  const { addVrmProp, updateVrmProp, removeVrmProp, clearVrmProps } = createStudioVrmPropActions(h);
  const handBusy = !vrm || webcamActive || isCapturing || isSharingPose || isThumbnailCapturing;
  const handAccess = (side: "left" | "right", finger: StudioVrmFingerName) =>
    studioVrmFingerAccess(vrm?.humanoid, side, finger, h.lockedPoseBones, h.documentLockedBonesRef?.current);
  const hasFreeFinger = (side: "left" | "right") =>
    STUDIO_VRM_FINGER_NAMES.some(finger => handAccess(side, finger).free.length > 0);
  const canResetFingers = Object.keys(fingerEdits ?? {}).some(name =>
    !h.lockedPoseBones?.some(bone => bone === name) && !h.documentLockedBonesRef?.current.includes(name));
  return (
              <>
              <section hidden={hideOnTab("scene")}>
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-fg">
                  <Camera size={15} className="text-accent" aria-hidden />
                  {text("camera")}
                </h3>
                <div className="grid grid-cols-4 gap-2">
                  {CAMERA_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={cx(
                        CONTROL_BUTTON,
                        activeCameraId === preset.id
                          ? "border-accent/55 bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                      )}
                      onClick={() => setActiveCameraId(preset.id)}
                    >
                      {nameOf(`camera.${preset.id}`)}
                    </button>
                  ))}
                </div>
                <label className="mt-4 block rounded-xl border border-line bg-card/65 px-3 py-3">
                  <span className="flex items-center justify-between gap-3 text-xs font-semibold text-fg-2">
                    <span className="flex items-center gap-1.5">
                      <RotateCcw size={14} className="text-accent" aria-hidden />
                      {text("characterRotation")}
                    </span>
                    <span className="numeral text-fg-3">{Math.round(THREE.MathUtils.radToDeg(bodyRotation))}°</span>
                  </span>
                  <input
                    className="mt-3 w-full accent-accent"
                    aria-label={text("characterRotation")}
                    disabled={!vrm}
                    max="180"
                    min="-180"
                    step="1"
                    type="range"
                    value={Math.round(THREE.MathUtils.radToDeg(bodyRotation))}
                    onChange={handleBodyRotationChange}
                  />
                </label>
              </section>

              <section hidden={hideOnTab("scene")} className="mt-4">
                <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-fg">
                  <Layers size={15} className="text-accent" aria-hidden />
                  {text("lighting")}
                </h3>
                <div className="grid grid-cols-4 gap-2">
                  {(["morning", "sunset", "night", "studio"] as const).map((tone) => (
                    <button
                      key={tone}
                      type="button"
                      className={cx(
                        CONTROL_BUTTON,
                        lightingTone === tone
                          ? "border-accent/55 bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                      )}
                      onClick={() => setLightingTone(tone)}
                    >
                      {text(`tone_${tone}`)}
                    </button>
                  ))}
                </div>
                <p className="mb-1.5 mt-3 text-xs font-semibold text-fg-3">{text("quickLighting")}</p>
                <div className="grid grid-cols-2 gap-2">
                  {STUDIO_VRM_LIGHTING_QUICK_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      title={nameOf(`quickLightHint.${preset.id}`)}
                      className="min-h-[3rem] rounded-xl border border-line bg-card px-3 py-2 text-left transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      onClick={() => applyLightingQuickPreset(preset.id)}
                    >
                      <span className="block text-xs font-bold text-fg">{nameOf(`quickLight.${preset.id}`)}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-fg-3">{nameOf(`quickLightHint.${preset.id}`)}</span>
                    </button>
                  ))}
                </div>
              </section>

              <div hidden={hideOnTab("scene")}>
                <StudioVrmBroadcastPreviewPanel
                  backgroundId={broadcastBackgroundId}
                  disabledReason={broadcastPreviewDisabledReason}
                  error={broadcastPreviewError || null}
                  onBackgroundChange={(backgroundId) => {
                    setBroadcastBackgroundId(backgroundId);
                    setBroadcastPreviewError("");
                  }}
                  onStart={handleBroadcastPreviewStart}
                />
              </div>

              {/* ── 고도화 컨트롤 (body scale, lighting+, env, full state) ── */}
              <details hidden={hideOnTab("scene")} className="group mt-4 rounded-xl border border-line bg-card/45 p-3">
                <summary className="mb-3 flex cursor-pointer list-none items-center gap-1.5 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
                  <Sliders size={15} className="text-accent" aria-hidden />
                  {text("details")}
                  <ChevronDown size={14} className="ml-auto text-fg-3 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <div className="space-y-3.5">
                  {/* 조명 미세 조정 */}
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-fg-3">{text("lightingFine")}</p>
                    <label className="flex items-center gap-2 text-xs text-fg-2">
                      <span className="min-w-12 shrink-0 font-medium">{text("brightness")}</span>
                      <input type="range" min="0.2" max="3" step="0.05" value={lighting.intensity} onChange={e => setLighting((l: LightingParams) => ({...l, intensity: parseFloat(e.target.value)}))} className="h-2 flex-1 accent-accent" />
                      <span className="w-11 shrink-0 text-right tabular-nums text-fg-3">{lighting.intensity.toFixed(1)}</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-fg-2">
                      <span className="min-w-12 shrink-0 font-medium">{text("colorTemperature")}</span>
                      <input type="range" min="0" max="1" step="0.05" value={lighting.colorTemp} onChange={e => setLighting((l: LightingParams) => ({...l, colorTemp: parseFloat(e.target.value)}))} className="h-2 flex-1 accent-accent" />
                      <span className="w-11 shrink-0 text-right tabular-nums text-fg-3">{text(lighting.colorTemp < 0.45 ? "cool" : lighting.colorTemp > 0.55 ? "warm" : "neutral")}</span>
                    </label>
                    <label className="flex items-center gap-2 text-xs text-fg-2">
                      <span className="min-w-12 shrink-0 font-medium">{text("direction")}</span>
                      <input type="range" min="-180" max="180" step="5" value={lighting.directionDeg} onChange={e => setLighting((l: LightingParams) => ({...l, directionDeg: parseFloat(e.target.value)}))} className="h-2 flex-1 accent-accent" />
                      <span className="w-11 shrink-0 text-right tabular-nums text-fg-3">{Math.round(lighting.directionDeg)}°</span>
                    </label>
                  </div>

                  {/* 배경 환경 */}
                  <div className="space-y-1.5 border-t border-line/45 pt-3">
                    <p className="text-xs font-semibold text-fg-3">{text("environment")}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {ENV_VARIANTS.map(({ id }) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setEnvVariant(id)}
                          className={cx(
                            "rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                            envVariant === id ? "border-accent/55 bg-accent-soft text-accent" : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg"
                          )}
                        >
                          {nameOf(`environment.${id}`)}
                        </button>
                      ))}
                    </div>
                    <label className="mt-2 flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={transparentBackground}
                        disabled={isCapturing || isSharingPose || isThumbnailCapturing}
                        onChange={(event) => setTransparentBackground(event.target.checked)}
                        className="mt-0.5 size-4 accent-accent"
                      />
                      <span className="block text-xs font-bold text-fg">
                        {text("transparent")}
                        <span className="mt-0.5 block text-xs font-normal leading-relaxed text-fg-3">
                          {text("transparentHint")}
                        </span>
                      </span>
                    </label>
                    {!transparentBackground && (
                      <label className="mt-1.5 flex items-center gap-2 text-xs text-fg-2">
                        <span className="min-w-14 shrink-0 font-medium">{text("backgroundColor")}</span>
                        <input
                          type="color"
                          value={insertBackgroundColor}
                          disabled={isCapturing || isSharingPose || isThumbnailCapturing}
                          onChange={(event) => setInsertBackgroundColor(event.target.value)}
                          className="h-8 w-12 cursor-pointer rounded border border-line bg-card p-0.5"
                          aria-label={text("insertBackgroundColor")}
                        />
                        <span className="tabular-nums text-fg-3">{insertBackgroundColor}</span>
                      </label>
                    )}
                  </div>


                  {/* 전체 상태 저장 · 불러오기 */}
                  <div className="space-y-2 border-t border-line/45 pt-3">
                    <p className="text-xs font-semibold text-fg-3">{text("fullState")}</p>
                    <p className="text-xs leading-relaxed text-fg-3">{text("fullStateHint")}</p>
                    {vrmCreativePersistenceStatus === "memory" ? (
                      <p className="text-xs leading-relaxed text-warn">
                        {text("memoryOnly")}
                      </p>
                    ) : null}
                    <div className="flex gap-1.5">
                      <input
                        value={fullStateName}
                        onChange={(event) => setFullStateName(event.target.value)}
                        placeholder={text("stateName")}
                        aria-label={text("stateNameLabel")}
                        maxLength={STUDIO_VRM_FULL_STATE_MAX_NAME_LENGTH}
                        disabled={vrmCreativeReadOnly}
                        className="min-w-0 flex-1 rounded-lg border border-line bg-card px-2 py-1 text-xs text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      />
                      <button
                        type="button"
                        onClick={handleSaveFullLocal}
                        disabled={vrmCreativeReadOnly}
                        className="shrink-0 rounded-lg border border-accent/30 bg-accent-soft/40 px-3 py-1 text-xs font-bold text-accent transition-colors hover:bg-accent-soft disabled:opacity-45"
                      >
                        {text("save")}
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      <button type="button" onClick={handleCopyFullState} className="flex-1 rounded-lg border border-line bg-card px-2 py-1 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg">{text("copy")}</button>
                      <button type="button" onClick={handlePasteFullState} className="flex-1 rounded-lg border border-line bg-card px-2 py-1 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg">{text("paste")}</button>
                    </div>
                    {Object.keys(savedFullStates).length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        {Object.keys(savedFullStates).map((name) => (
                          <span key={name} className="inline-flex items-center rounded-lg border border-line bg-card">
                            <button
                              type="button"
                              onClick={() => handleLoadFullLocal(name)}
                              className="px-2 py-0.5 text-xs font-medium text-fg-2 transition-colors hover:bg-raised hover:text-fg"
                            >
                              {name}
                            </button>
                            <button
                              type="button"
                              disabled={vrmCreativeReadOnly}
                              onClick={() => handleDeleteFullLocal(name)}
                              className="grid size-7 place-items-center border-l border-line text-fg-3 hover:text-bad disabled:opacity-45"
                              aria-label={text("deleteState", { name })}
                            >
                              <Trash2 size={11} aria-hidden />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </details>

              <details hidden={hideOnTab("pose")} data-vrm-finger-controls=""
                onToggle={(event) => {
                  const section = event.currentTarget;
                  if (section.open && !section.hidden) section.scrollIntoView?.({ block: "start", inline: "nearest" });
                }}
                className="group mt-4 space-y-3 rounded-xl border border-line bg-card/45 px-3 pb-2 pt-1 [word-break:keep-all]">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
                  <Hand size={15} className="text-accent" aria-hidden />
                  {text("handShape")}
                  <ChevronDown size={14} className="ml-auto text-fg-2 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="text-xs leading-relaxed text-fg-2">{text("handShapeHint")}</p>
                <div className="grid grid-cols-3 gap-1">
                  <button
                    type="button"
                    disabled={!vrm || isCapturing || isThumbnailCapturing}
                    aria-pressed={activeCameraId === "inspectLeftHand"}
                    onClick={() => setActiveCameraId("inspectLeftHand")}
                    className={cx(
                      CONTROL_BUTTON,
                      "min-h-11 min-w-11 px-2 text-xs font-bold",
                      activeCameraId === "inspectLeftHand"
                        ? "border-accent/55 bg-accent-soft text-accent"
                        : "border-line bg-card text-fg-2 hover:bg-accent-soft hover:text-accent",
                    )}
                  >
                    {text("zoomLeftHand")}
                  </button>
                  <button
                    type="button"
                    disabled={!vrm || isCapturing || isThumbnailCapturing}
                    aria-pressed={activeCameraId === "inspectRightHand"}
                    onClick={() => setActiveCameraId("inspectRightHand")}
                    className={cx(
                      CONTROL_BUTTON,
                      "min-h-11 min-w-11 px-2 text-xs font-bold",
                      activeCameraId === "inspectRightHand"
                        ? "border-accent/55 bg-accent-soft text-accent"
                        : "border-line bg-card text-fg-2 hover:bg-accent-soft hover:text-accent",
                    )}
                  >
                    {text("zoomRightHand")}
                  </button>
                  <button
                    type="button"
                    disabled={!vrm || isCapturing || isThumbnailCapturing}
                    aria-pressed={activeCameraId === "fullBody"}
                    onClick={() => setActiveCameraId("fullBody")}
                    className={cx(
                      CONTROL_BUTTON,
                      "min-h-11 min-w-11 px-1 text-xs font-bold",
                      activeCameraId === "fullBody"
                        ? "border-accent/55 bg-accent-soft text-accent"
                        : "border-line bg-card text-fg-2 hover:bg-accent-soft hover:text-accent",
                    )}
                  >
                    {text("showBody")}
                  </button>
                </div>
                {(["left", "right"] as const).map((side) => (
                  <div key={side} role="group" aria-label={text(`hand_${side}`)} className="rounded-xl border border-line/70 bg-panel/35 p-2.5">
                    <p className="text-xs font-bold text-fg-2">
                      {text(`hand_${side}`)}
                    </p>
                    <div className="mt-2 space-y-1">
                      {STUDIO_VRM_FINGER_NAMES.map((finger) => {
                        const degrees = readStudioVrmFingerCurlDegrees(fingerEdits, side, finger);
                        const access = handAccess(side, finger);
                        const note = !access.present.length ? text("fingerMissing")
                          : !access.canRead ? text("fingerLocked")
                            : access.free.length < access.present.length ? text("fingerPartial") : "";
                        return (
                          <label key={finger} className="flex min-h-11 items-center gap-2 text-xs text-fg-2">
                            <span className="w-14 shrink-0 font-medium">
                              {nameOf(`finger.${finger}`)}
                              {note && <span className="block text-xs text-fg-2">{note}</span>}
                            </span>
                            <input
                              type="range"
                              min="0"
                              max="90"
                              step="1"
                              value={degrees}
                              disabled={handBusy || !access.canRead}
                              aria-valuetext={note ? `${degrees}° · ${note}` : `${degrees}°`}
                              aria-label={text("fingerBend", { hand: text(`hand_${side}`), finger: nameOf(`finger.${finger}`) })}
                              onChange={(event) => updateFingerCurl(side, Number(event.target.value), finger)}
                              className="h-11 min-w-11 flex-1 accent-accent disabled:opacity-55"
                            />
                            <span className="w-9 shrink-0 text-right tabular-nums text-fg-2">{degrees}°</span>
                          </label>
                        );
                      })}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {HAND_SHAPE_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={handBusy || !hasFreeFinger(side)}
                          onClick={() => applyHandPosePreset(side, preset.id, "card")}
                          className={cx(
                            CONTROL_BUTTON,
                            "min-h-11 min-w-11 border-line bg-card px-2 py-1 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg",
                          )}
                        >
                          {nameOf(`handShape.${preset.id}`)}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <button
                  type="button"
                  disabled={handBusy || !canResetFingers}
                  onClick={() => resetEditableFingers()}
                  className={cx(
                    CONTROL_BUTTON,
                    "min-h-11 w-full border-line bg-card px-2 text-xs font-medium text-fg-2 hover:bg-raised hover:text-accent",
                  )}
                >
                  {text("resetFingers")}
                </button>
              </details>

              {/* ── 자연스러운 애니메이션 효과 ─────────────────────────── */}
              <details hidden={hideOnTab("pose")} className="group mt-4 rounded-xl border border-line bg-card/45 p-3">
                <summary className="mb-2 flex cursor-pointer list-none items-center gap-1.5 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
                  <Compass size={15} className="text-accent" aria-hidden />
                  {text("idleMotion")}
                  <ChevronDown size={14} className="ml-auto text-fg-3 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="mb-2.5 text-xs leading-relaxed text-fg-3">
                  {text("idleMotionHint")}
                </p>
                <div className="flex items-center justify-between text-xs text-fg-2 bg-card/40 border border-line/60 rounded-lg p-2.5">
                  <span className="font-semibold">{text("idleMotionToggle")}</span>
                  <input
                    type="checkbox"
                    className="accent-accent size-4 cursor-pointer"
                    checked={idleAnimation}
                    disabled={webcamActive}
                    onChange={(e) => setIdleAnimation(e.target.checked)}
                    title={text(webcamActive ? "idleMotionLocked" : "idleMotionToggleHint")}
                  />
                </div>
                {webcamActive && (
                  <p className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold leading-relaxed text-accent">
                    <Info size={16} strokeWidth={1.5} className="mt-0.5 shrink-0" aria-hidden />
                    <span>{text("idleMotionPaused")}</span>
                  </p>
                )}
                <StudioVrmMotionClipSection
                  disabled={!vrm || webcamActive}
                  onApplyVrmaPreset={handleMotionClipSelect}
                />
              </details>

              {/* ── 본 부착 소품(손/머리/몸) ───────────────────────────── */}
              <div hidden={hideOnTab("props")} className="mt-4">
                <StudioVrmPropPanel
                  vrmReady={Boolean(vrm) && !isCapturing && !isThumbnailCapturing && !h.persistentIkReconciling}
                  rigMetrics={effectivePropRigMetrics}
                  items={vrmPropItems}
                  selectedUid={selectedVrmPropUid}
                  onSelect={setSelectedVrmPropUid}
                  onAdd={addVrmProp}
                  onUpdate={updateVrmProp}
                  onRemove={removeVrmProp}
                  onInspect={(item) => setActiveCameraId(resolveStudioVrmPropInspectionPreset(item.bone))}
                  onClear={clearVrmProps}
                />
              </div>

              {/* ── 의상 분리 토글 / 리컬러 ─────────────────────────────── */}
              <details hidden={hideOnCharacterSection("appearance")} className="group mt-4 rounded-xl border border-line bg-card/45 p-3">
                <summary className="mb-2 flex cursor-pointer list-none items-center gap-1.5 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
                  <Sliders size={15} className="text-accent" aria-hidden />
                  {text("outfitParts")}
                  <ChevronDown size={14} className="ml-auto text-fg-3 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                {costumeMeshes.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-line/70 bg-card/40 px-2.5 py-2 text-xs text-fg-3">
                    {vrm ? t("studio.vrmPanelStatus.poserBody.noCostumeSeparation", "이 모델은 의상 분리 정보가 없어요.") : t("studio.vrmPanelStatus.poserBody.loadModelFirst", "모델을 먼저 불러오세요.")}
                  </p>
                ) : (
                  <>
                    <p className="mb-2.5 text-xs leading-relaxed text-fg-3">
                      {text("outfitPartsHint")}
                    </p>
                    {(Object.keys(COSTUME_SLOT_LABELS) as CostumeSlot[]).map((slot) => {
                      const meshesInSlot = costumeMeshes.filter((m: StudioVrmCostumeMeshEntry) => m.slot === slot);
                      if (meshesInSlot.length === 0) return null;
                      return (
                        <div key={slot} className="mb-3 border-b border-line/35 pb-2.5 last:border-0">
                          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-bold text-fg-2">{nameOf(`slot.${slot}`)}</p>
                            <div className="flex items-center gap-1">
                              {COSTUME_PALETTES.slice(0, 6).map((pal) => (
                                <button
                                  key={pal.id}
                                  type="button"
                                  title={text("colorWholeSlot", { color: nameOf(`palette.${pal.id}`), slot: nameOf(`slot.${slot}`) })}
                                  className="size-4 rounded-full border border-line/70"
                                  style={{ backgroundColor: pal.color }}
                                  onClick={() => recolorCostumeSlot(slot, pal.color)}
                                />
                              ))}
                            </div>
                          </div>
                          <div className="space-y-1">
                            {meshesInSlot.map((entry: StudioVrmCostumeMeshEntry) => {
                              const hidden = costumeState.hidden.includes(entry.key);
                              const autoHidden = isCostumeAutoHidden(entry.key);
                              const recolor = costumeState.recolor[entry.key];
                              const isOpen = selectedCostumeKey === entry.key;
                              return (
                                <div key={entry.key} className="rounded-lg border border-line bg-card/60 px-2 py-1.5">
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={autoHidden}
                                      title={autoHidden ? text("autoHiddenHint") : undefined}
                                      className={cx(
                                        "rounded px-1.5 py-0.5 text-xs font-semibold transition-colors disabled:cursor-help",
                                        hidden || autoHidden ? "bg-card text-fg-3 line-through" : "bg-accent-soft text-accent"
                                      )}
                                      onClick={() => toggleCostumeMesh(entry.key)}
                                    >
                                      {text(autoHidden ? "autoHidden" : hidden ? "hidden" : "shown")}
                                    </button>
                                    <span className="flex-1 truncate text-xs text-fg-2" title={entry.label}>
                                      {entry.label}
                                    </span>
                                    <button
                                      type="button"
                                      className="text-xs text-fg-3 hover:underline"
                                      onClick={() => setSelectedCostumeKey(isOpen ? null : entry.key)}
                                    >
                                      {text("color")}
                                    </button>
                                  </div>
                                  {isOpen && (
                                    <div className="mt-1.5 flex items-center gap-2">
                                      <input
                                        type="color"
                                        value={recolor ?? "#ffffff"}
                                        aria-label={text("partColor", { part: entry.label })}
                                        onChange={(e) => recolorCostumeMesh(entry.key, e.target.value)}
                                        className="size-6 cursor-pointer rounded border border-line bg-transparent p-0"
                                      />
                                      <button
                                        type="button"
                                        className="rounded border border-line bg-card px-2 py-0.5 text-xs text-fg-2 hover:bg-raised"
                                        onClick={() => recolorCostumeMesh(entry.key, null)}
                                      >
                                        {text("originalColor")}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      className="mt-1 w-full rounded-lg border border-line bg-card py-1.5 text-xs text-fg hover:bg-raised"
                      onClick={resetCostume}
                    >
                      {text("resetOutfit")}
                    </button>
                  </>
                )}
              </details>

              {/* ── 재질 효과(MToon 셰이딩/외곽선/림라이트) ─────────────────── */}
              <details hidden={hideOnCharacterSection("appearance")} className="group mt-4 rounded-xl border border-line bg-card/45 p-3">
                <summary className="mb-2 flex cursor-pointer list-none items-center gap-1.5 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden">
                  <Paintbrush size={15} className="text-accent" aria-hidden />
                  {text("material")}
                  <ChevronDown size={14} className="ml-auto text-fg-3 transition-transform group-open:rotate-180" aria-hidden />
                </summary>
                <p className="mb-3 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                  {text("materialHint")}
                </p>
                {!hasMToonMaterial ? (
                  <p className="rounded-lg border border-dashed border-line/70 bg-card/40 px-2.5 py-2 text-xs text-fg-3">
                    {vrm ? t("studio.vrmPanelStatus.poserBody.noMToonSupport", "이 모델은 만화 재질(MToon)이 아니라 명암·외곽선 효과를 바꿀 수 없어요.") : t("studio.vrmPanelStatus.poserBody.loadModelFirst", "모델을 먼저 불러오세요.")}
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-4 gap-1.5" role="group" aria-label={text("moods")}>
                      {([
                        { id: "crisp", light: "#fff8f2", shade: "#8b98b8", rim: "#ffffff", outline: "#27272a", rimInt: 0.25 },
                        { id: "soft", light: "#fef6ee", shade: "#c4b5b0", rim: "#ffe4cc", outline: "#52525b", rimInt: 0.15 },
                        { id: "rim", light: "#dbeafe", shade: "#334155", rim: "#38bdf8", outline: "#0f172a", rimInt: 0.8 },
                        { id: "sunset", light: "#ffedd5", shade: "#7c5878", rim: "#fb923c", outline: "#431407", rimInt: 0.6 },
                      ] as const).map((mood) => (
                        <button
                          key={mood.id}
                          type="button"
                          disabled={!vrm}
                          onClick={() =>
                            setMaterialFx((prev: VrmMaterialFx) => ({
                              ...prev,
                              shadeColor: mood.shade,
                              outlineColor: mood.outline,
                              rimColor: mood.rim,
                              rimIntensity: mood.rimInt,
                            }))
                          }
                          className="flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg border border-line bg-card px-1 py-1 text-[11px] font-medium text-fg-2 hover:border-accent/50 hover:text-fg disabled:opacity-45"
                        >
                          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 shrink-0">
                            <defs>
                              <radialGradient id={`mood-sphere-${mood.id}`} cx="35%" cy="30%" r="65%">
                                <stop offset="0%" stopColor={mood.light} />
                                <stop offset="70%" stopColor={mood.shade} />
                                <stop offset="100%" stopColor={mood.rim} />
                              </radialGradient>
                            </defs>
                            <circle cx="12" cy="12" r="9.5" fill={`url(#mood-sphere-${mood.id})`} stroke={mood.outline} strokeWidth="1.3" />
                          </svg>
                          <span className="line-clamp-2 text-center">{text(`mood_${mood.id}`)}</span>
                        </button>
                      ))}
                    </div>
                    {(["shadeColor", "outlineColor", "rimColor", "emissiveColor"] as const).map((colorKey) => (
                      <div key={colorKey} className="flex items-center gap-2">
                        <span className="w-16 shrink-0 text-xs font-semibold text-fg-2">{text(colorKey)}</span>
                        <input
                          type="color"
                          value={materialFx[colorKey] ?? "#ffffff"}
                          disabled={!vrm}
                          aria-label={text(colorKey)}
                          onChange={(e) => {
                            const hex = e.target.value;
                            setMaterialFx((prev: VrmMaterialFx) => ({ ...prev, [colorKey]: hex }));
                          }}
                          className="size-6 cursor-pointer rounded border border-line bg-transparent p-0"
                        />
                        <button
                          type="button"
                          disabled={!vrm || !materialFx[colorKey]}
                          onClick={() => setMaterialFx((prev: VrmMaterialFx) => ({ ...prev, [colorKey]: null }))}
                          className="rounded border border-line bg-card px-2 py-0.5 text-xs text-fg-2 hover:bg-raised disabled:opacity-40"
                        >
                          {text("turnOff")}
                        </button>
                      </div>
                    ))}
                    <label className="flex items-center gap-2 text-xs text-fg-3">
                      <span className="w-16 shrink-0 font-semibold text-fg-2">{text("rimIntensity")}</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={materialFx.rimIntensity}
                        disabled={!vrm || !materialFx.rimColor}
                        onChange={(e) => setMaterialFx((prev: VrmMaterialFx) => ({ ...prev, rimIntensity: Number(e.target.value) }))}
                        className="h-2 flex-1 accent-accent"
                      />
                    </label>
                    <label className="flex items-center gap-2 text-xs text-fg-3">
                      <span className="w-16 shrink-0 font-semibold text-fg-2">{text("emissiveIntensity")}</span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={materialFx.emissiveIntensity}
                        disabled={!vrm || !materialFx.emissiveColor}
                        onChange={(e) => setMaterialFx((prev: VrmMaterialFx) => ({ ...prev, emissiveIntensity: Number(e.target.value) }))}
                        className="h-2 flex-1 accent-accent"
                      />
                    </label>
                  </div>
                )}
                <button
                  type="button"
                  className="mt-3 w-full rounded-lg border border-line bg-card py-1.5 text-xs text-fg hover:bg-raised disabled:opacity-45"
                  disabled={!vrm}
                  onClick={() => {
                    setMaterialFx(DEFAULT_VRM_MATERIAL_FX);
                    if (vrmRef.current) applyVrmMaterialFx(vrmRef.current, DEFAULT_VRM_MATERIAL_FX);
                  }}
                >
                  {text("resetMaterial")}
                </button>
              </details>

              </>
  );
}
