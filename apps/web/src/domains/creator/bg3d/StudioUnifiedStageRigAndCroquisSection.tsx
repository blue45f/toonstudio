"use no memo";
import { Activity, Hand, Pause, Play, Scale, SkipForward, Compass } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import {
  STUDIO_STAGE_DYNAMIC_CROQUIS_DECK,
  evaluatePoseCenterOfMassBalance,
  stepCroquisSessionState,
  type CroquisTimerSessionState,
  type DynamicCroquisPoseCard,
} from "./studio-stage-anatomy-croquis";
import {
  STUDIO_STAGE_TOON_AVATAR_LOOK_PRESETS,
  evaluateParametricHairCurveBundle,
  type HairBundleRegion,
  type ToonAvatarLookPreset,
} from "./studio-stage-avatar-groom-shader";
import {
  buildStagePoseJointOverrides,
  resolveStageHumanoidJointMap,
  type StageJointDescriptorLike,
} from "./studio-stage-pose-presets";
import {
  DEFAULT_BODY_PROPORTION_TAG_SPEC,
  STUDIO_STAGE_HAND_POSE_PRESETS,
  STUDIO_STAGE_PROPORTION_PRESETS,
  buildStageHandFingerJointOverrides,
  evaluateBodyProportionPlan,
  solveFootPinnedPelvisIkPose,
  type BodyProportionTagSpec,
  type HandPosePresetId,
} from "./studio-stage-proportion-ik-rig";
import {
  applyStagePose, editableStageCharacter, resolveStageHandSupport, stageBodyPosePatch,
} from "./studio-stage-character-controls";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

export interface StudioUnifiedStageRigAndCroquisSectionProps {
  readonly h: StudioUnifiedStageHostLike;
  readonly busy: boolean;
  readonly onNotice?: (message: string) => void;
}

function croquisOverrides(joints: readonly StageJointDescriptorLike[], card: DynamicCroquisPoseCard) {
  return buildStagePoseJointOverrides(joints, {
    id: card.id, labelKo: card.labelKo, labelEn: card.labelEn,
    summaryKo: card.focusMuscleGroupKo, summaryEn: card.labelEn, rotationsDeg: card.rotationsDeg,
  });
}

/** 선택한 리그에서 지원하는 자세 조절과 장면 전체에 적용할 선화 설정을 분리한다. */
export function StudioUnifiedStageRigAndCroquisSection({
  h,
  busy,
  onNotice,
}: StudioUnifiedStageRigAndCroquisSectionProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const uid = useId();

  const selectedCustomModel = editableStageCharacter(h);
  const rawJoints = h.selectedModelJoints;
  const selectedModelJoints = useMemo<readonly StageJointDescriptorLike[]>(
    () => rawJoints ?? [],
    [rawJoints],
  );
  const hands = resolveStageHandSupport(selectedModelJoints);
  const body = resolveStageHumanoidJointMap(selectedModelJoints);
  const canPose = !!(selectedCustomModel && h.updateCustomModelPose && body.size);
  const canPoseHands = !!(selectedCustomModel && h.updateCustomModelPose && (hands.left || hands.right));
  const canPoseLegs = canPose && (["hips", "leftUpperLeg", "leftLowerLeg", "leftFoot", "rightUpperLeg",
    "rightLowerLeg", "rightFoot"] as const).every(slot => body.has(slot));
  const canScale = !!(selectedCustomModel && h.updateCustomModelTransform);
  const canApplyLook = !!(h.updateLtLineSettings || h.updateLtToneSettings);

  const [proportionSpec, setProportionSpec] = useState<BodyProportionTagSpec>(DEFAULT_BODY_PROPORTION_TAG_SPEC);
  const [pelvisDropCm, setPelvisDropCm] = useState<number>(0);
  const [weightShiftCm, setWeightShiftCm] = useState<number>(0);
  const [torsoLeanDeg, setTorsoLeanDeg] = useState<number>(0);

  const [preferredHand, setHandSide] = useState<"both" | "left" | "right">("both");
  const handSide = hands[preferredHand] ? preferredHand : hands.left ? "left" : "right";
  const [activeHandPresetId, setActiveHandPresetId] = useState<HandPosePresetId | null>(null);
  const [fingerCurlPct, setFingerCurlPct] = useState<number>(22);
  const [fingerSpreadPct, setFingerSpreadPct] = useState<number>(12);

  const [croquisState, setCroquisState] = useState<CroquisTimerSessionState>({
    activeIndex: 0,
    durationSec: 60,
    remainingSec: 60,
    running: false,
    silhouetteContrastMode: false,
  });

  const [hairRegion, setHairRegion] = useState<HairBundleRegion>("bangs");
  const [hairLengthPct, setHairLengthPct] = useState<number>(48);
  const [hairVolumePct, setHairVolumePct] = useState<number>(35);
  const [hairCurlDeg, setHairCurlDeg] = useState<number>(-18);
  const [activeLookId, setActiveLookId] = useState<string | null>(null);

  const proportionEval = useMemo(
    () => evaluateBodyProportionPlan(proportionSpec),
    [proportionSpec],
  );

  const comBalance = useMemo(() => {
    const shiftM = weightShiftCm / 100;
    const leanOffsetZ = Math.sin((torsoLeanDeg * Math.PI) / 180) * 0.34;
    const pelvisY = Math.max(0.32, proportionEval.groundedPelvisHeightM - pelvisDropCm / 100);
    return evaluatePoseCenterOfMassBalance({
      pelvis: [shiftM, pelvisY, leanOffsetZ * 0.4],
      chest: [shiftM * 1.15, pelvisY + 0.28, leanOffsetZ],
      head: [shiftM * 1.2, pelvisY + 0.62, leanOffsetZ * 1.25],
      leftFoot: [-0.13, 0, 0],
      rightFoot: [0.13, 0, 0],
    });
  }, [pelvisDropCm, proportionEval.groundedPelvisHeightM, torsoLeanDeg, weightShiftCm]);

  const hairBundleEval = useMemo(
    () =>
      evaluateParametricHairCurveBundle({
        region: hairRegion,
        length01: hairLengthPct / 100,
        volume01: hairVolumePct / 100,
        tipCurlDeg: hairCurlDeg,
        taper01: 0.78,
        strandCount: hairRegion === "bangs" ? 7 : hairRegion === "side-locks" ? 4 : 9,
      }),
    [hairCurlDeg, hairLengthPct, hairRegion, hairVolumePct],
  );

  const activeCroquisCard: DynamicCroquisPoseCard =
    STUDIO_STAGE_DYNAMIC_CROQUIS_DECK[croquisState.activeIndex]
    ?? STUDIO_STAGE_DYNAMIC_CROQUIS_DECK[0]!;

  useEffect(() => {
    if (busy || !croquisState.running || !canPose || !selectedCustomModel) return;
    const timer = window.setTimeout(() => {
      const next = stepCroquisSessionState(croquisState, 1);
      setCroquisState(next);
      if (next.activeIndex === croquisState.activeIndex) return;
      const card = STUDIO_STAGE_DYNAMIC_CROQUIS_DECK[next.activeIndex];
      if (!card) return;
      const overrides = croquisOverrides(selectedModelJoints, card);
      if (overrides.length) applyStagePose(h, selectedCustomModel.id, stageBodyPosePatch(selectedModelJoints, overrides));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [busy, canPose, croquisState, h, selectedCustomModel, selectedModelJoints]);

  const applyProportionSpecToStage = (nextSpec: BodyProportionTagSpec, labelKo?: string) => {
    if (busy || !canScale) return;
    setProportionSpec(nextSpec);
    const plan = evaluateBodyProportionPlan(nextSpec);
    if (selectedCustomModel && typeof h.updateCustomModelTransform === "function") {
      h.updateCustomModelTransform(selectedCustomModel.id, "scale", 0, plan.rootScaleXYZ[0]);
      h.updateCustomModelTransform(selectedCustomModel.id, "scale", 1, plan.rootScaleXYZ[1]);
      h.updateCustomModelTransform(selectedCustomModel.id, "scale", 2, plan.rootScaleXYZ[2]);
      if (labelKo) onNotice?.(bt(`${labelKo} 비율에 맞춰 인물 크기를 조절했어요.`, "Adjusted the character’s overall scale."));
    }
  };

  const applyFootPinnedIkToStage = (dropCm: number, shiftCm: number, leanDeg: number) => {
    if (busy || !canPoseLegs || !selectedCustomModel) return;
    const solved = solveFootPinnedPelvisIkPose(selectedModelJoints, {
      pelvisDropMeters: dropCm / 100,
      weightShiftXMeters: shiftCm / 100,
      torsoForwardLeanDeg: leanDeg,
    });
    if (solved.jointOverrides.length > 0) {
      const updatedKeys = new Set(solved.jointOverrides.map((item) => item.jointKey));
      if (applyStagePose(h, selectedCustomModel.id, current => ({
        ...current, joints: [...current.joints.filter(item => !updatedKeys.has(item.jointKey)), ...solved.jointOverrides],
      }))) {
        setPelvisDropCm(dropCm);
        setWeightShiftCm(shiftCm);
        setTorsoLeanDeg(leanDeg);
      }
    }
  };

  const applyHandFingerPoseToStage = (
    curlPct: number,
    spreadPct: number,
    thumbOpp01 = curlPct / 100,
    keepIndexExtended = false,
  ) => {
    if (busy || !canPoseHands || !selectedCustomModel || !hands[handSide]) return false;
    const fingerOverrides = buildStageHandFingerJointOverrides(selectedModelJoints, {
      curl01: curlPct / 100,
      spread01: spreadPct / 100,
      thumbOpposition01: thumbOpp01,
      side: handSide,
      keepIndexExtended,
    });
    const fingerKeys = new Set(fingerOverrides.map(item => item.jointKey));
    if (!fingerOverrides.length || !applyStagePose(h, selectedCustomModel.id, current => ({
      ...current, joints: [...current.joints.filter(item => !fingerKeys.has(item.jointKey)), ...fingerOverrides],
    }))) return false;
    setFingerCurlPct(curlPct);
    setFingerSpreadPct(spreadPct);
    setActiveHandPresetId(null);
    return true;
  };

  const applyCroquisCard = (card: DynamicCroquisPoseCard, index: number) => {
    if (busy || !selectedCustomModel) return;
    const overrides = croquisOverrides(selectedModelJoints, card);
    if (!overrides.length || !applyStagePose(h, selectedCustomModel.id, stageBodyPosePatch(selectedModelJoints, overrides))) {
      onNotice?.(bt("자세가 바뀌지 않아 화각도 유지했어요.", "Pose unchanged. The camera was kept in place."));
      return;
    }
    setCroquisState(prev => ({ ...prev, activeIndex: index, remainingSec: prev.durationSec }));
    const framed = h.updateCameraLens && h.updateCameraLens(prev => ({ ...prev, fovDegrees: card.recommendedFovDeg })) !== false;
    onNotice?.(framed
      ? bt(`${card.labelKo} 자세와 추천 화각 ${card.recommendedFovDeg}°를 적용했어요.`, "Applied the pose and recommended field of view.")
      : bt(`${card.labelKo} 자세를 적용하고 기존 화각을 유지했어요.`, "Applied the pose and kept the current camera."));
  };

  const applyAvatarToonLook = (preset: ToonAvatarLookPreset) => {
    if (busy || !canApplyLook) return;
    h.setLineArtPreview?.(true);
    h.updateLtLineSettings?.({ enabled: true, widthPx: preset.contourWidthPx, depthEnabled: true });
    h.updateLtToneSettings?.({
      mode: preset.toneMode,
      type: preset.id === "look-noir-rim" ? "grayscale" : "color",
      opacity: preset.toneOpacity,
    });
    setActiveLookId(preset.id);
    onNotice?.(bt(`${preset.labelKo} 장면 스타일을 선택했어요. 인물 표정은 유지했어요.`, "Selected the scene style and preserved facial expressions."));
  };

  return (
    <div className="divide-y divide-line border-t border-line" data-testid="unified-stage-rig-croquis-root">
      {/* 1. 등신·부위 비례 태그 & 양발 바닥 고정 IK & 손가락 포저 */}
      {canScale || canPoseLegs || canPoseHands ? <details className="group" open>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-fg hover:bg-raised/60 [word-break:keep-all]">
          <span className="inline-flex items-center gap-1.5">
            <Scale size={13} className="text-accent" aria-hidden />
            {bt("인물 비율과 자세", "Character proportions and pose")}
          </span>
          <span
            data-testid="unified-stage-com-badge"
            className={cn(
              "rounded-md border px-1.5 py-0.5 text-xs font-semibold tabular-nums",
              comBalance.state === "balanced"
                ? "border-good/40 bg-good-soft/25 text-good"
                : comBalance.state === "dynamic-lean"
                  ? "border-accent/40 bg-accent-soft text-accent"
                  : "border-warn/45 bg-panel text-warn",
            )}
          >
            {comBalance.labelKo}
          </span>
        </summary>

        <fieldset disabled={busy} className="min-w-0 space-y-3.5 border-t border-line px-3.5 py-3">
          {canScale ? <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-fg-2">
                {bt("웹툰 체형·등신 비례 태그", "Body Proportion Tags")}
              </span>
              <span className="font-semibold tabular-nums text-accent">
                {proportionEval.clampedSpec.headUnits.toFixed(1)}등신 · {proportionEval.clampedSpec.heightCm}cm
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {STUDIO_STAGE_PROPORTION_PRESETS.map((preset) => {
                const active = Math.abs(proportionSpec.headUnits - preset.spec.headUnits) < 0.15;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={busy}
                    aria-pressed={active}
                    data-testid={`unified-proportion-preset-${preset.id}`}
                    onClick={() => applyProportionSpecToStage(preset.spec, preset.labelKo)}
                    className={cn(
                      "flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-colors [word-break:keep-all]",
                      active
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                    )}
                  >
                    <span className="text-xs font-semibold text-accent">{preset.badgeKo}</span>
                    <span className="text-xs font-semibold">{preset.labelKo}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor={`${uid}-head-units`} className="flex items-center justify-between text-xs text-fg-2">
                  <span>{bt("등신비", "Head Ratio")}</span>
                  <span className="font-semibold tabular-nums text-fg">{proportionSpec.headUnits.toFixed(1)}</span>
                </label>
                <input
                  id={`${uid}-head-units`}
                  type="range"
                  min={5.0}
                  max={9.0}
                  step={0.1}
                  value={proportionSpec.headUnits}
                  onChange={(e) =>
                    applyProportionSpecToStage({
                      ...proportionSpec,
                      headUnits: Number(e.currentTarget.value),
                    })
                  }
                  className="min-h-11 w-full accent-accent"
                />
              </div>
              <div>
                <label htmlFor={`${uid}-leg-ratio`} className="flex items-center justify-between text-xs text-fg-2">
                  <span>{bt("다리 길이 비율", "Leg Ratio")}</span>
                  <span className="font-semibold tabular-nums text-fg">×{proportionSpec.legRatio.toFixed(2)}</span>
                </label>
                <input
                  id={`${uid}-leg-ratio`}
                  type="range"
                  min={0.84}
                  max={1.24}
                  step={0.02}
                  value={proportionSpec.legRatio}
                  onChange={(e) =>
                    applyProportionSpecToStage({
                      ...proportionSpec,
                      legRatio: Number(e.currentTarget.value),
                    })
                  }
                  className="min-h-11 w-full accent-accent"
                />
              </div>
            </div>
          </div> : null}

          {canPoseLegs ? <div className="border-t border-line pt-3">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-fg-2">
                {bt("양발 바닥 고정 IK (골반·체중심)", "Foot-Pinned Full-Body IK")}
              </span>
              <button
                type="button"
                onClick={() => applyFootPinnedIkToStage(0, 0, 0)}
                className="min-h-11 min-w-11 rounded px-1.5 text-xs font-medium text-fg-3 hover:bg-raised hover:text-fg"
              >
                {bt("초기화", "Reset")}
              </button>
            </div>
            <div className="space-y-2">
              <div>
                <label htmlFor={`${uid}-ik-drop`} className="flex items-center justify-between text-xs text-fg-2">
                  <span>{bt("골반 낮추기 (무릎 자동 굽힘)", "Pelvis Squat Drop")}</span>
                  <span className="font-semibold tabular-nums text-fg">{pelvisDropCm}cm</span>
                </label>
                <input
                  id={`${uid}-ik-drop`}
                  type="range"
                  min={0}
                  max={50}
                  step={1}
                  value={pelvisDropCm}
                  onChange={(e) => applyFootPinnedIkToStage(Number(e.currentTarget.value), weightShiftCm, torsoLeanDeg)}
                  className="min-h-11 w-full accent-accent"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor={`${uid}-ik-shift`} className="flex items-center justify-between text-xs text-fg-2">
                    <span>{bt("좌우 체중심", "Weight Shift")}</span>
                    <span className="font-semibold tabular-nums text-fg">{weightShiftCm}cm</span>
                  </label>
                  <input
                    id={`${uid}-ik-shift`}
                    type="range"
                    min={-24}
                    max={24}
                    step={1}
                    value={weightShiftCm}
                    onChange={(e) => applyFootPinnedIkToStage(pelvisDropCm, Number(e.currentTarget.value), torsoLeanDeg)}
                    className="min-h-11 w-full accent-accent"
                  />
                </div>
                <div>
                  <label htmlFor={`${uid}-ik-lean`} className="flex items-center justify-between text-xs text-fg-2">
                    <span>{bt("상체 숙임", "Torso Lean")}</span>
                    <span className="font-semibold tabular-nums text-fg">{torsoLeanDeg}°</span>
                  </label>
                  <input
                    id={`${uid}-ik-lean`}
                    type="range"
                    min={-20}
                    max={40}
                    step={1}
                    value={torsoLeanDeg}
                    onChange={(e) => applyFootPinnedIkToStage(pelvisDropCm, weightShiftCm, Number(e.currentTarget.value))}
                    className="min-h-11 w-full accent-accent"
                  />
                </div>
              </div>
              <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">{comBalance.summaryKo}</p>
            </div>
          </div> : null}

          {canPoseHands ? <div className="border-t border-line pt-3">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-fg-2">
                <Hand size={12} className="text-accent" aria-hidden />
                {bt("손가락 통합 포저 (쥐기·벌림)", "Hand & Finger Poser")}
              </span>
              <div className="inline-flex rounded-md border border-line bg-card p-0.5 text-xs" role="group">
                {(["both", "left", "right"] as const).filter(side => hands[side]).map((side) => (
                  <button
                    key={side}
                    type="button"
                    aria-pressed={handSide === side}
                    onClick={() => { setHandSide(side); setActiveHandPresetId(null); }}
                    className="min-h-11 min-w-11 rounded px-1.5 font-semibold text-fg-2 aria-pressed:bg-accent-soft aria-pressed:text-accent"
                  >
                    {side === "both" ? bt("양손", "Both") : side === "left" ? bt("왼손", "L") : bt("오른손", "R")}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1">
              {STUDIO_STAGE_HAND_POSE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={activeHandPresetId === preset.id}
                  data-testid={`unified-hand-preset-${preset.id}`}
                  onClick={() => {
                    if (applyHandFingerPoseToStage(
                      Math.round(preset.spec.curl01 * 100),
                      Math.round(preset.spec.spread01 * 100),
                      preset.spec.thumbOpposition01,
                      preset.spec.keepIndexExtended,
                    )) setActiveHandPresetId(preset.id);
                  }}
                  className={cn(
                    "min-h-11 rounded-lg border px-1.5 text-xs font-semibold transition-colors [word-break:keep-all]",
                    activeHandPresetId === preset.id
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  {bt(preset.labelKo, preset.labelEn)}
                </button>
              ))}
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor={`${uid}-finger-curl`} className="flex items-center justify-between text-xs text-fg-2">
                  <span>{bt("손가락 쥐기", "Finger Curl")}</span>
                  <span className="font-semibold tabular-nums text-fg">{fingerCurlPct}%</span>
                </label>
                <input
                  id={`${uid}-finger-curl`}
                  type="range"
                  min={0}
                  max={100}
                  step={2}
                  value={fingerCurlPct}
                  onChange={(e) => applyHandFingerPoseToStage(Number(e.currentTarget.value), fingerSpreadPct)}
                  className="min-h-11 w-full accent-accent"
                />
              </div>
              <div>
                <label htmlFor={`${uid}-finger-spread`} className="flex items-center justify-between text-xs text-fg-2">
                  <span>{bt("손가락 벌림", "Spread")}</span>
                  <span className="font-semibold tabular-nums text-fg">{fingerSpreadPct}%</span>
                </label>
                <input
                  id={`${uid}-finger-spread`}
                  type="range"
                  min={-30}
                  max={100}
                  step={2}
                  value={fingerSpreadPct}
                  onChange={(e) => applyHandFingerPoseToStage(fingerCurlPct, Number(e.currentTarget.value))}
                  className="min-h-11 w-full accent-accent"
                />
              </div>
            </div>
          </div> : null}
        </fieldset>
      </details> : null}

      {canPose ? <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-fg hover:bg-raised/60 [word-break:keep-all]">
          <span className="inline-flex items-center gap-1.5">
            <Activity size={13} className="text-accent" aria-hidden />
            {bt("역동 동세 크로키 덱 · 타이머", "Dynamic Gesture Croquis Deck")}
          </span>
          <span className="font-mono text-xs font-semibold tabular-nums text-fg-2">
            {croquisState.running ? `${croquisState.remainingSec}s` : `${STUDIO_STAGE_DYNAMIC_CROQUIS_DECK.length}종`}
          </span>
        </summary>

        <div className="space-y-2.5 border-t border-line px-3.5 py-3">
          <div className="flex items-center justify-between gap-1.5">
            <div className="inline-flex rounded-lg border border-line bg-card p-0.5" role="group">
              {([30, 60, 90] as const).map((sec) => (
                <button
                  key={sec}
                  type="button"
                  aria-pressed={croquisState.durationSec === sec}
                  onClick={() =>
                    setCroquisState((prev) => ({ ...prev, durationSec: sec, remainingSec: sec }))
                  }
                  className="min-h-11 min-w-11 rounded-md px-2 text-xs font-semibold tabular-nums text-fg-2 aria-pressed:bg-accent-soft aria-pressed:text-accent"
                >
                  {sec}초
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="unified-croquis-play-toggle"
                onClick={() => setCroquisState((prev) => ({ ...prev, running: !prev.running }))}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent"
              >
                {croquisState.running ? <Pause size={12} aria-hidden /> : <Play size={12} aria-hidden />}
                {croquisState.running ? bt("일시정지", "Pause") : bt("타이머 시작", "Start")}
              </button>
              <button
                type="button"
                aria-label={bt("다음 동세 포즈", "Next gesture pose")}
                onClick={() => {
                  const nextIdx = (croquisState.activeIndex + 1) % STUDIO_STAGE_DYNAMIC_CROQUIS_DECK.length;
                  const nextCard = STUDIO_STAGE_DYNAMIC_CROQUIS_DECK[nextIdx];
                  if (nextCard) applyCroquisCard(nextCard, nextIdx);
                }}
                className="inline-flex min-h-11 items-center rounded-lg border border-line bg-card px-2 text-fg-2 hover:bg-raised hover:text-fg"
              >
                <SkipForward size={13} aria-hidden />
              </button>
            </div>
          </div>

          <p className="text-xs text-fg-3 [word-break:keep-all]">
            {bt("주동근 포인트:", "Key Muscle Focus:")}{" "}
            <strong className="text-fg-2">{activeCroquisCard.focusMuscleGroupKo}</strong>
          </p>

          <div className="grid grid-cols-2 gap-1.5">
            {STUDIO_STAGE_DYNAMIC_CROQUIS_DECK.map((card, idx) => {
              const active = croquisState.activeIndex === idx;
              return (
                <button
                  key={card.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  data-testid={`unified-croquis-card-${card.id}`}
                  onClick={() => applyCroquisCard(card, idx)}
                  className={cn(
                    "flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-colors [word-break:keep-all]",
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <span className="text-xs font-semibold">{bt(card.labelKo, card.labelEn)}</span>
                  <span className="text-xs tabular-nums text-fg-3">FOV {card.recommendedFovDeg}°</span>
                </button>
              );
            })}
          </div>
        </div>
      </details> : null}

      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-bold text-fg hover:bg-raised/60 [word-break:keep-all]">
          <span className="inline-flex items-center gap-1.5">
            <Compass size={13} className="text-accent" aria-hidden />
            {bt("장면 선화·음영과 헤어 설계 참고", "Scene ink, shading and hair guide")}
          </span>
          <span className="text-xs text-fg-3">{bt("선화·음영 연동", "Syncs Ink")}</span>
        </summary>

        <div className="space-y-3 border-t border-line px-3.5 py-3">
          {canApplyLook ? <div className="grid grid-cols-2 gap-1.5">
            {STUDIO_STAGE_TOON_AVATAR_LOOK_PRESETS.map((look) => {
              const active = activeLookId === look.id;
              return (
                <button
                  key={look.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  data-testid={`unified-toon-look-${look.id}`}
                  onClick={() => applyAvatarToonLook(look)}
                  className={cn(
                    "flex min-h-11 flex-col items-start justify-center rounded-lg border px-2.5 py-1.5 text-left transition-colors [word-break:keep-all]",
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <span className="text-xs font-semibold">{bt(look.labelKo, look.labelEn)}</span>
                  <span className="text-xs text-fg-2">{bt(`선 두께 ${look.contourWidthPx}px`, `Line width ${look.contourWidthPx}px`)}</span>
                </button>
              );
            })}
          </div> : null}

          <div className="border-t border-line pt-2.5">
            <p className="mb-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{bt(
              "헤어 길이와 탄성을 계산하는 참고 도구예요. 장면 속 인물의 헤어는 그대로 유지돼요.",
              "Estimate hair length and springiness here. This guide leaves the model’s hair unchanged.",
            )}</p>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-fg-2">{bt("파라메트릭 헤어 다발 설계", "Hair Strand Curve Guide")}</span>
              <span className="font-mono tabular-nums text-accent">
                {(hairBundleEval.totalArcLengthMeters * 100).toFixed(1)}cm · 탄성 {Math.round(hairBundleEval.springBoneStiffness01 * 100)}%
              </span>
            </div>

            <div className="mb-2 grid grid-cols-4 gap-1" role="group">
              {([
                { id: "bangs", ko: "앞머리" },
                { id: "side-locks", ko: "옆머리" },
                { id: "back-volume", ko: "뒷머리" },
                { id: "top-accent", ko: "포인트모" },
              ] as const).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={hairRegion === item.id}
                  onClick={() => setHairRegion(item.id)}
                  className="min-h-11 min-w-11 rounded-md border border-line bg-card px-1.5 text-xs font-semibold text-fg-2 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent"
                >
                  {item.ko}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label htmlFor={`${uid}-hair-len`} className="flex justify-between text-xs text-fg-2">
                  <span>길이</span>
                  <span className="tabular-nums">{hairLengthPct}%</span>
                </label>
                <input
                  id={`${uid}-hair-len`}
                  type="range"
                  min={15}
                  max={100}
                  value={hairLengthPct}
                  onChange={(e) => setHairLengthPct(Number(e.currentTarget.value))}
                  className="min-h-11 w-full accent-accent"
                />
              </div>
              <div>
                <label htmlFor={`${uid}-hair-vol`} className="flex justify-between text-xs text-fg-2">
                  <span>볼륨</span>
                  <span className="tabular-nums">{hairVolumePct}%</span>
                </label>
                <input
                  id={`${uid}-hair-vol`}
                  type="range"
                  min={0}
                  max={100}
                  value={hairVolumePct}
                  onChange={(e) => setHairVolumePct(Number(e.currentTarget.value))}
                  className="min-h-11 w-full accent-accent"
                />
              </div>
              <div>
                <label htmlFor={`${uid}-hair-curl`} className="flex justify-between text-xs text-fg-2">
                  <span>끝단 컬</span>
                  <span className="tabular-nums">{hairCurlDeg}°</span>
                </label>
                <input
                  id={`${uid}-hair-curl`}
                  type="range"
                  min={-70}
                  max={70}
                  value={hairCurlDeg}
                  onChange={(e) => setHairCurlDeg(Number(e.currentTarget.value))}
                  className="min-h-11 w-full accent-accent"
                />
              </div>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
