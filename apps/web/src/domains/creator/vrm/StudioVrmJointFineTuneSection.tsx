"use no memo";

/**
 * 포즈 탭의 접는 관절 미세 조정 구역: 관절마다의 회전 슬라이더, 잠금, 자세 다듬기, 캐릭터 높이.
 *
 * 맨 위 지시문은 늦게 도착한 기계 번역이 화면에 닿게 한다(`StudioVrmPoseLibrarySection`과 같은 까닭).
 */
import { ChevronDown, Compass, PersonStanding, Sliders } from "lucide-react";
import * as THREE from "three";

import { useT } from "@/shared/lib/i18n";

import { POSER_FINGER_BONES } from "../studio-pose-presets";
import { studioVrmJointCategoryKey, studioVrmJointNameKey } from "./studio-vrm-joint-i18n";
import { getStudioVrmJointLimit } from "./studio-vrm-joint-limits";
import { BONE_CATEGORIES, BONE_LABELS } from "./studio-vrm-poser-catalogs";
import { cx, findPoseById, resolveStudioVrmJointHandleBone } from "./studio-vrm-poser-helpers";
import { getPoseBoneRotation, ZERO_ROTATION } from "./studio-vrm-poser-utils";
import { restingStudioVrmAuthoredFinger } from "./studio-vrm-rendered-fingers";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

import type { FingerRotationMap, PoseBoneMap } from "./studio-vrm-poser-utils";
import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";
import type { CustomPose } from "./StudioVrmPoserTypes";

export function StudioVrmJointFineTuneSection({ h }: { h: StudioVrmPoserHost }) {
  const t = useT();
  const {
    vrm,
    activePoseId,
    activeCategory,
    setActiveCategory,
    customBones,
    setCustomBones,
    customYOffset,
    fingerEdits,
    setFingerEdits,
    jointLimitsEnabled,
    setJointLimitsEnabled,
    lockedPoseBones,
    showPoseBoneOverlay,
    setShowPoseBoneOverlay,
    viewportHandIkEnabled,
    setViewportHandIkEnabled,
    setIsViewportHandIkDragging,
    selectedViewportPoseBone,
    setSelectedViewportPoseBone,
    selectedJointHandle,
    setSelectedJointHandle,
    savedPoses,
    isCapturing,
    idleAnimation,
    webcamActive,
    persistentIkReconciling,
    jointHandleStatus,
    manualPoseDetailsRef,
    hideOnTab,
    handleBakeCurrentPoseForManualEditing,
    handleNaturalizePose,
    handleGroundAndBalancePose,
    handleMirrorPose,
    handleStraightenUpperBody,
    togglePoseBoneLock,
    handleBoneRotationChange,
    handleYOffsetChange,
    handleResetActivePose,
  } = h;
  return (
    <details ref={manualPoseDetailsRef} hidden={hideOnTab("pose")} className="group rounded-xl border border-line bg-card/45 p-3">
      <summary className="mb-2.5 flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-xs font-bold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden">
        <Sliders size={14} className="text-accent" aria-hidden />
        {t("studio.vrmJoint.fine.title")}
        <ChevronDown size={13} className="ml-auto text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>

      <div className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-line/55 bg-panel/40 p-2">
        <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
          {t("studio.vrmJoint.fine.syncHint")}
        </p>
        <button
          type="button"
          disabled={!vrm || webcamActive || idleAnimation || isCapturing}
          onClick={handleBakeCurrentPoseForManualEditing}
          className="min-h-11 shrink-0 rounded-lg border border-line bg-card px-3 py-1 text-xs font-bold text-fg-2 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
        >
          {t("studio.vrmJoint.fine.sync")}
        </button>
      </div>

      <div className="mb-3 grid gap-2 rounded-lg border border-line/60 bg-panel/35 p-2.5">
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-xs font-semibold text-fg-2 [word-break:keep-all]">
          <span>
            {t("studio.vrmJoint.fine.limits")}
            <span className="ml-1 font-normal text-fg-3">{t("studio.vrmJoint.fine.limitsHint")}</span>
          </span>
          <input
            type="checkbox"
            checked={jointLimitsEnabled}
            onChange={(event) => setJointLimitsEnabled(event.target.checked)}
            className="size-4 accent-accent"
          />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-xs font-semibold text-fg-2 [word-break:keep-all]">
          <span>
            {t("studio.vrmJoint.fine.points")}
            <span className="ml-1 font-normal text-fg-3">{t("studio.vrmJoint.fine.pointsHint")}</span>
          </span>
          <input
            type="checkbox"
            disabled={!vrm || webcamActive}
            checked={showPoseBoneOverlay}
            onChange={(event) => {
              setShowPoseBoneOverlay(event.target.checked);
              if (!event.target.checked) {
                setViewportHandIkEnabled(false);
                setIsViewportHandIkDragging(false);
              }
            }}
            className="size-4 accent-accent"
          />
        </label>
        <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-xs font-semibold text-fg-2 [word-break:keep-all]">
          <span>
            {t("studio.vrmJoint.fine.wrists")}
            <span className="ml-1 font-normal text-fg-3">{t("studio.vrmJoint.fine.wristsHint")}</span>
          </span>
          <input
            type="checkbox"
            disabled={!vrm || webcamActive}
            checked={viewportHandIkEnabled}
            onChange={(event) => {
              setViewportHandIkEnabled(event.target.checked);
              if (event.target.checked) setShowPoseBoneOverlay(true);
              else setIsViewportHandIkDragging(false);
            }}
            className="size-4 accent-accent"
          />
        </label>
        {showPoseBoneOverlay ? (
          <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
            {t("studio.vrmJoint.fine.pointsGuide")}
          </p>
        ) : null}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={!vrm || webcamActive || idleAnimation || isCapturing || persistentIkReconciling}
            onClick={handleNaturalizePose}
            title={t("studio.vrmJoint.fine.naturalizeHint")}
            className="col-span-2 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-accent/50 bg-accent-soft px-2 py-1.5 text-xs font-bold text-accent hover:bg-accent/15 disabled:opacity-45 [word-break:keep-all]"
          >
            <Compass className="size-3.5" aria-hidden />
            {t("studio.vrmJoint.fine.naturalize")}
          </button>
          <button
            type="button"
            disabled={!vrm || webcamActive || idleAnimation || isCapturing || persistentIkReconciling}
            onClick={handleGroundAndBalancePose}
            title={t("studio.vrmJoint.fine.balanceHint")}
            className="col-span-2 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-line bg-card px-2 py-1.5 text-xs font-bold text-fg-2 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
          >
            <PersonStanding className="size-3.5" aria-hidden />
            {t("studio.vrmJoint.fine.balance")}
          </button>
          {/* 같은 말을 관절 핸들 카드가 소리로 읽지만 그 카드는 화면 밖이다. 누른 자리에서 눈으로도 보게 한다. */}
          {jointHandleStatus ? (
            <p className="col-span-2 px-1 text-xs leading-relaxed text-fg-2 [word-break:keep-all]" aria-hidden="true">{jointHandleStatus}</p>
          ) : null}
          <button
            type="button"
            disabled={!vrm}
            onClick={() => handleMirrorPose("arms")}
            className="min-h-11 rounded-md border border-line bg-card px-2 py-1 text-xs font-bold text-fg-2 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
          >
            {t("studio.vrmJoint.fine.mirrorArms")}
          </button>
          <button
            type="button"
            disabled={!vrm}
            onClick={() => handleMirrorPose("legs")}
            className="min-h-11 rounded-md border border-line bg-card px-2 py-1 text-xs font-bold text-fg-2 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
          >
            {t("studio.vrmJoint.fine.mirrorLegs")}
          </button>
          <button
            type="button"
            disabled={!vrm}
            onClick={handleStraightenUpperBody}
            className="col-span-2 min-h-11 rounded-md border border-line bg-card px-2 py-1 text-xs font-bold text-fg-2 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
          >
            {t("studio.vrmJoint.fine.straighten")}
          </button>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap gap-1">
        {BONE_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={cx(
              "min-h-11 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors motion-reduce:transition-none [word-break:keep-all]",
              activeCategory === cat.id
                ? "border-accent/60 bg-accent-soft text-accent"
                : "border-line bg-card text-fg-2 hover:bg-raised"
            )}
            onClick={() => setActiveCategory(cat.id)}
          >
            {t(studioVrmJointCategoryKey(cat.id), cat.label)}
          </button>
        ))}
      </div>

      <div className="space-y-3.5">
        {(() => {
          const cat = BONE_CATEGORIES.find((c) => c.id === activeCategory);
          if (!cat) return null;
          const modelFacesBack = vrmBonesFaceBack(vrm);
          return cat.bones.map((boneName) => {
            const joint = t(studioVrmJointNameKey(boneName), BONE_LABELS[boneName] ?? boneName);
            const isFinger = POSER_FINGER_BONES.includes(boneName);
            const rot = isFinger
              ? fingerEdits[boneName] ?? (vrm ? restingStudioVrmAuthoredFinger(vrm, boneName) : ZERO_ROTATION)
              : getPoseBoneRotation(customBones[boneName]);
            const [xRad, yRad, zRad] = rot as [number, number, number];
            const xDeg = Math.round(THREE.MathUtils.radToDeg(xRad));
            const yDeg = Math.round(THREE.MathUtils.radToDeg(yRad));
            const zDeg = Math.round(THREE.MathUtils.radToDeg(zRad));
            const locked = lockedPoseBones.includes(boneName);
            const focusJointHandle = () => {
              const handleBone = resolveStudioVrmJointHandleBone(boneName);
              if (handleBone) setSelectedJointHandle(handleBone);
            };
            const jointLimit = getStudioVrmJointLimit(boneName, { modelFacesBack });
            const axisBounds = jointLimitsEnabled
              ? [jointLimit.x, jointLimit.y, jointLimit.z].map((axis) => ({
                  min: Math.ceil(THREE.MathUtils.radToDeg(axis.hardMin)),
                  max: Math.floor(THREE.MathUtils.radToDeg(axis.hardMax)),
                }))
              : [0, 1, 2].map(() => ({ min: -180, max: 180 }));

            return (
              <div
                key={boneName}
                id={`vrm-manual-bone-${boneName}`}
                data-vrm-pose-bone={boneName}
                className={cx(
                  "rounded-lg border bg-panel/40 p-2.5 transition-colors",
                  selectedViewportPoseBone === boneName || selectedJointHandle === boneName
                    ? "border-accent/70 ring-1 ring-accent/25"
                    : "border-line/60",
                )}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="min-h-11 text-left text-xs font-bold text-fg-2 hover:text-accent [word-break:keep-all]"
                    onClick={() => setSelectedViewportPoseBone(boneName)}
                  >
                    {joint}
                  </button>
                  <span className="flex items-center gap-1">
                    <button
                      type="button"
                      className="min-h-11 px-2 text-xs text-fg-3 hover:text-accent [word-break:keep-all]"
                      disabled={!vrm}
                      aria-pressed={locked}
                      onClick={() => togglePoseBoneLock(boneName)}
                    >
                      {t(locked ? "studio.vrmJoint.fine.unlock" : "studio.vrmJoint.fine.lock")}
                    </button>
                    <button
                      type="button"
                      className="min-h-11 px-2 text-xs text-accent hover:underline animate-fade-in [word-break:keep-all]"
                      disabled={!vrm || locked}
                      onClick={() => {
                        if (isFinger) {
                          setFingerEdits((prev: FingerRotationMap) => {
                            const next = { ...prev };
                            delete next[boneName];
                            return next;
                          });
                        } else {
                          setCustomBones((prev: PoseBoneMap) => {
                            return { ...prev, [boneName]: { rotation: ZERO_ROTATION } };
                          });
                        }
                      }}
                    >
                      {t("studio.vrmJoint.fine.reset")}
                    </button>
                  </span>
                </div>

                <div className="grid grid-cols-[auto_1fr_2.5rem] items-center gap-x-2 gap-y-1.5 text-xs text-fg-3">
                  <span>{t("studio.vrmJoint.fine.bend")}</span>
                  <input
                    type="range"
                    min={axisBounds[0].min}
                    max={axisBounds[0].max}
                    value={xDeg}
                    disabled={!vrm || locked}
                    aria-label={t("studio.vrmJoint.fine.bendLabel", { joint })}
                    className="h-2 w-full min-w-0 accent-accent"
                    onFocus={focusJointHandle}
                    onChange={(event) => handleBoneRotationChange(boneName, 0, Number(event.target.value))}
                  />
                  <span className="numeral tabular-nums text-right">{xDeg}°</span>
                  <span>{t("studio.vrmJoint.fine.twist")}</span>
                  <input
                    type="range"
                    min={axisBounds[1].min}
                    max={axisBounds[1].max}
                    value={yDeg}
                    disabled={!vrm || locked}
                    aria-label={t("studio.vrmJoint.fine.twistLabel", { joint })}
                    className="h-2 w-full min-w-0 accent-accent"
                    onFocus={focusJointHandle}
                    onChange={(event) => handleBoneRotationChange(boneName, 1, Number(event.target.value))}
                  />
                  <span className="numeral tabular-nums text-right">{yDeg}°</span>
                  <span>{t("studio.vrmJoint.fine.side")}</span>
                  <input
                    type="range"
                    min={axisBounds[2].min}
                    max={axisBounds[2].max}
                    value={zDeg}
                    disabled={!vrm || locked}
                    aria-label={t("studio.vrmJoint.fine.sideLabel", { joint })}
                    className="h-2 w-full min-w-0 accent-accent"
                    onFocus={focusJointHandle}
                    onChange={(event) => handleBoneRotationChange(boneName, 2, Number(event.target.value))}
                  />
                  <span className="numeral tabular-nums text-right">{zDeg}°</span>
                </div>
              </div>
            );
          });
        })()}
      </div>

      <div className="mt-4 border-t border-line/60 pt-3">
        <label className="block">
          <span className="flex items-center justify-between text-xs font-semibold text-fg-2 [word-break:keep-all]">
            <span>{t("studio.vrmJoint.fine.height")}</span>
            <span className="numeral tabular-nums text-fg-3">{customYOffset.toFixed(2)}m</span>
          </span>
          <input
            type="range"
            min="-1.20"
            max="0.60"
            step="0.01"
            aria-label={t("studio.vrmJoint.fine.height")}
            value={customYOffset}
            disabled={!vrm}
            className="mt-2 w-full accent-accent"
            onChange={(e) => handleYOffsetChange(Number(e.target.value))}
          />
        </label>
        <button
          type="button"
          className="mt-3 min-h-11 w-full rounded-lg border border-line bg-card py-1.5 text-xs text-fg hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
          disabled={
            !vrm ||
            (activePoseId.startsWith("custom-")
              ? !savedPoses.some((pose: CustomPose) => pose.id === activePoseId)
              : findPoseById(activePoseId) === null)
          }
          onClick={handleResetActivePose}
        >
          {t(activePoseId.startsWith("pose-material:") ? "studio.vrmJoint.fine.resetMaterial" : "studio.vrmJoint.fine.resetPreset")}
        </button>
      </div>
    </details>
  );
}
