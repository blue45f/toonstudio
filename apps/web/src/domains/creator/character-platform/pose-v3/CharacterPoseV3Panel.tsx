import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { type CharacterPoseEffectorBone } from "./character-pose-runtime-adapter";
import {
  computeShaperBoneWeightHighlightColor,
  computeShaperGroundedBodyHeightCm,
  computeShaperMultiBonePivot,
  computeShaperMuscleFatBlendShapeAttenuation,
  cycleShaperBoneAiFixVector,
  mirrorShaperPoseEffectorOffset,
  type ShaperBoneAiFixVectorMode,
} from "./character-pose-v3";
import type { CharacterPoseRuntime } from "./use-character-pose-runtime";

import { cn } from "@/shared/lib/utils";
import { useT } from "@/shared/lib/i18n";

import "../character-platform-i18n";

const BUTTON = cn("min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg hover:bg-raised disabled:opacity-40 disabled:cursor-not-allowed", STUDIO_FOCUS_RING);
const LABELS: Record<CharacterPoseEffectorBone, string> = { leftHand: "왼손", rightHand: "오른손", leftFoot: "왼발", rightFoot: "오른발" };
const MIRROR_MAP: Record<CharacterPoseEffectorBone, CharacterPoseEffectorBone> = {
  leftHand: "rightHand",
  rightHand: "leftHand",
  leftFoot: "rightFoot",
  rightFoot: "leftFoot",
};

export function CharacterPoseV3Panel({ runtime }: { readonly runtime: CharacterPoseRuntime }) {
  const t = useT();
  const id = useId();
  const [selected, setSelected] = useState<CharacterPoseEffectorBone>("leftHand");
  const [offset, setOffset] = useState<readonly [number, number, number]>([0, 0, 0]);
  const [fixVectorMode, setFixVectorMode] = useState<ShaperBoneAiFixVectorMode>(0);
  const [muscleSlider, setMuscleSlider] = useState(0.5);
  const [fatSlider, setFatSlider] = useState(0.2);
  const fixVectorInfo = cycleShaperBoneAiFixVector(((fixVectorMode + 2) % 3) as ShaperBoneAiFixVectorMode);
  const effector = runtime.effectors.includes(selected) ? selected : runtime.effectors[0];
  const disabled = !runtime.ready || runtime.blockedByPreview;
  const groundedHeight = computeShaperGroundedBodyHeightCm({
    headTopY: 1.72,
    leftAnkleY: effector === "leftFoot" ? 0.03 + offset[1] : 0.03,
    rightAnkleY: effector === "rightFoot" ? 0.03 + offset[1] : 0.03,
  });
  const blendAttenuation = computeShaperMuscleFatBlendShapeAttenuation(muscleSlider, fatSlider);
  const boneHeatmap = computeShaperBoneWeightHighlightColor({ slot: 1, secondaryWeight1: 0.35, state: "selected" });
  const multiBonePivot = computeShaperMultiBonePivot(
    [{ boneId: effector ?? "leftHand", position: offset, parentDepth: 2 }],
    "ik",
  );
  return <section className="space-y-3 rounded-2xl border border-line bg-card/70 p-3" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`} className="text-sm font-bold text-fg">{t("studio.character.poseV3.title", "포즈 · 관절과 발 고정")}</h3>
    <p className="text-xs leading-relaxed text-fg-3">{t("studio.character.poseV3.description", "선택한 부위만 실제 뼈대에서 보정해요. 관절 한계와 팔다리 길이를 유지하며, 미리보기 후 저장할 수 있어요.")}</p>
    {!runtime.supported ? <p role="status" className="text-xs text-fg-2">{runtime.reason}</p> : null}
    {runtime.pending ? <p role="status" aria-live="polite" className="text-xs text-fg-2">{t("studio.character.poseV3.pending", "포즈를 화면에 적용하는 중이에요.")}</p> : null}
    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs text-fg">
      <input type="checkbox" className={cn("size-5 accent-accent", STUDIO_FOCUS_RING)} checked={runtime.preserveFootPlant} disabled={runtime.blockedByPreview} onChange={(event) => runtime.setPreserveFootPlant(event.currentTarget.checked)} />
      {t("studio.character.poseV3.footPlant", "현재 발 위치 고정")}
    </label>
    <p className="text-xs text-fg-3">{t("studio.character.poseV3.footPlantHelp", "발 고정은 현재 발목 접점을 유지해요. 모델의 발바닥 형태를 자동 추정하지 않아요. 발을 이동하려면 고정을 해제하세요.")}</p>
    <button type="button" className={cn(BUTTON, "w-full")} disabled={disabled} onClick={runtime.previewStabilization}>{t("studio.character.poseV3.stabilize", "선택 부위 자연스럽게 보정 · 미리보기")}</button>
    <fieldset className="space-y-2" disabled={disabled}>
      <legend className="text-xs font-semibold text-fg">{t("studio.character.poseV3.target", "손·발 위치 수정")}</legend>
      <label htmlFor={`${id}-effector`} className="text-xs text-fg-2">{t("studio.character.poseV3.part", "끝 관절")}</label>
      <select id={`${id}-effector`} className={cn(BUTTON, "w-full")} value={effector ?? ""} onChange={(event) => {
        const value = runtime.effectors.find((bone) => bone === event.currentTarget.value);
        if (value) setSelected(value);
      }}>
        {runtime.effectors.map((bone) => <option key={bone} value={bone}>{t(`studio.character.poseV3.${bone}`, LABELS[bone])}</option>)}
      </select>
      {([0, 1, 2] as const).map((axis) => <label key={axis} className="block text-xs text-fg-2">
        {t(`studio.character.poseV3.offset${axis}`, ["좌우 이동", "높이 이동", "앞뒤 이동"][axis])}: {Math.round(offset[axis] * 100)} cm
        <input aria-label={t(`studio.character.poseV3.offset${axis}`, ["좌우 이동", "높이 이동", "앞뒤 이동"][axis])} type="range" className={cn("min-h-11 w-full accent-accent", STUDIO_FOCUS_RING)} min={-0.4} max={0.4} step={0.01} value={offset[axis]} onChange={(event) => {
          const next: [number, number, number] = [...offset];
          next[axis] = Number(event.currentTarget.value); setOffset(next);
        }} />
      </label>)}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={cn(BUTTON, "w-full")} disabled={!effector || (runtime.preserveFootPlant && Boolean(effector?.endsWith("Foot")))} onClick={() => { if (effector) runtime.previewTarget(effector, offset); }}>{t("studio.character.poseV3.previewTarget", "위치 수정 미리보기")}</button>
        <button type="button" data-testid="shaper-pose-mirror-btn" className={cn(BUTTON, "w-full")} disabled={!effector} onClick={() => {
          if (!effector) return;
          const mirrored = mirrorShaperPoseEffectorOffset(effector, offset, MIRROR_MAP);
          if (runtime.effectors.includes(mirrored.mirroredBone)) setSelected(mirrored.mirroredBone);
          setOffset(mirrored.mirroredOffset);
        }}>{t("studio.character.poseV3.mirrorPose", "Alt+클릭 좌우 반전")}</button>
      </div>
    </fieldset>
    {runtime.previewing ? <div className="grid grid-cols-2 gap-2">
      <button type="button" className={cn(BUTTON, "border-accent bg-accent text-on-accent")} disabled={runtime.pending || Boolean(runtime.runtimeError)} onClick={runtime.apply}>{t("studio.character.poseV3.apply", "포즈 적용")}</button>
      <button type="button" className={BUTTON} onClick={runtime.cancel}>{t("studio.character.poseV3.cancel", "미리보기 취소")}</button>
    </div> : null}
    <button type="button" className={cn(BUTTON, "w-full")} disabled={!runtime.canUndo || runtime.blockedByPreview} onClick={runtime.undo}>{t("studio.character.poseV3.undo", "실행 취소")}</button>
    <div data-testid="shaper-pose-fix-vector-bar" className="space-y-1.5 rounded-xl border border-line bg-panel/60 p-2 text-xs text-fg-2">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-fg">{t("studio.character.poseV3.shaperFixVector", "자연스러운 관절 비틀림 자동 보정")}</span>
        <span className="font-mono text-[11px] text-fg-3">{fixVectorInfo.label}</span>
      </div>
      <div data-testid="shaper-pose-rig-inspector" className="space-y-1 text-[11px] text-fg-3">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="font-mono font-semibold text-accent">{groundedHeight.formattedBadge} (Δy {groundedHeight.groundingOffsetY.toFixed(2)}m)</span>
          <span>바디 {blendAttenuation.bodyMuscleWeight}% · 의상 {blendAttenuation.costumeMuscleWeight}%</span>
        </div>
        <details className="rounded-lg border border-line/60 px-2 py-1">
          <summary className="cursor-pointer font-medium text-fg-2">전문가 기술 정보</summary>
          <p className="mt-1 font-mono">4w₁²={boneHeatmap.amplifiedWeight.toFixed(2)} · 기즈모 {multiBonePivot.activeGizmos.join("+")}</p>
        </details>
      </div>
      <label className="block text-[11px] text-fg-3">
        체형 블렌드쉐입 (100/90 감쇠) · 근육 {Math.round(muscleSlider * 100)}%
        <input aria-label="체형 근육 블렌드쉐입 비율" type="range" className={cn("h-8 w-full accent-accent", STUDIO_FOCUS_RING)} min={0} max={1} step={0.05} value={muscleSlider} disabled={disabled} onChange={(event) => {
          setMuscleSlider(Number(event.currentTarget.value));
          setFatSlider((prev) => prev);
        }} />
      </label>
      <button type="button" className={cn(BUTTON, "w-full")} disabled={disabled} onClick={() => setFixVectorMode((prev) => cycleShaperBoneAiFixVector(prev).nextMode)}>{t("studio.character.poseV3.cycleFixVector", "AI 관절 롤 보정 축 순환 (+90°)")}</button>
    </div>
    {runtime.runtimeError ? <div role="alert" className="space-y-2 text-xs text-danger"><p>{runtime.runtimeError}</p><button type="button" className={BUTTON} onClick={runtime.retryRuntime}>{t("studio.character.poseV3.retry", "포즈 연결 다시 시도")}</button></div> : null}
    {runtime.message ? <p role="status" aria-live="polite" className="text-xs leading-relaxed text-fg-2">{runtime.message}</p> : null}
    <p className="text-xs text-fg-3">{t("studio.character.poseV3.limits", "사람 형태의 VRM 캐릭터에서만 쓸 수 있어요. 손가락은 손 모양 편집에서 따로 다듬어 주세요.")}</p>
  </section>;
}
