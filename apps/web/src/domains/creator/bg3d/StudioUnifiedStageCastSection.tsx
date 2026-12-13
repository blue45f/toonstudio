"use no memo";
import { useState } from "react";
import { Crosshair, FlipHorizontal2, Hand, RotateCcw, Upload, UserPlus } from "lucide-react";

import { StudioStageDialoguePairPicker } from "./StudioStageDialoguePairPicker";
import { StudioStageFaceInPlace } from "./StudioStageDialogueLayout";
import type { StageDialoguePair } from "./useStageDialoguePair";
import { canArrangeStudioStageCharacters } from "./studio-stage-actor-spawner";
import { StudioUnifiedStageCastArrangePanel } from "./StudioUnifiedStageCastArrangePanel";

import { StudioStageFaceControls } from "./StudioStageFaceControls";
import {
  applyStagePose,
  mirrorStageBodyPose,
  resolveStageFaceSupport,
  resolveStageHandSupport,
} from "./studio-stage-character-controls";
import { STUDIO_STAGE_PROP_GRIP_PRESETS, buildStagePropGripJointOverrides } from "./studio-stage-continuity";
import {
  HAND_QUICK_GRIP_PRESETS,
  applyMultiHandSyncToStageHost,
  type MultiHandGripPresetId,
} from "./studio-head-guide-and-hand-sync";
import type { UnifiedSceneGraphNode } from "./studio-unified-scene-graph-controller";
import { StudioSafeRouterLink } from "../studio-3d-ui/StudioSafeRouterLink";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { StudioBg3dSharedCharacterPlacementPanel } from "./StudioBg3dSharedCharacterPlacementPanel";
import {
  STUDIO_STAGE_POSE_MANNEQUIN_CATALOG,
  STUDIO_STAGE_VRM_CHARACTER_CATALOG,
  type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import {
  STUDIO_STAGE_ACTING_POSE_PRESETS,
  STUDIO_STAGE_BODY_PART_CONTROLS,
  buildStagePoseJointOverrides,
  type StageHumanoidBoneSlot,
  type StageJointDescriptorLike,
  type StudioStageActingPosePreset,
} from "./studio-stage-pose-presets";
import {
  type StageMorphTargetLike,
  type StudioUnifiedStageHostLike,
} from "./studio-unified-stage-inspector-types";

interface StudioUnifiedStageCastSectionProps {
  readonly dialoguePair: StageDialoguePair;
  readonly h: StudioUnifiedStageHostLike;
  readonly busy: boolean;
  readonly controlIdPrefix: string;
  readonly totalCastCount: number;
  readonly sceneCastModels: StudioUnifiedStageHostLike["customModels"];
  readonly sharedCharacters: NonNullable<StudioUnifiedStageHostLike["sharedCharacters"]>;
  readonly selectedIds: ReadonlySet<string>;
  readonly selectedSharedCharacter: StudioUnifiedStageHostLike["effectiveSelectedSharedCharacter"];
  readonly selectedCustomModel: StudioUnifiedStageHostLike["selectedCustomModel"];
  readonly selectedModelJoints: readonly StageJointDescriptorLike[];
  readonly selectedModelMorphTargets: readonly StageMorphTargetLike[];
  readonly humanoidSlotMap: ReadonlyMap<StageHumanoidBoneSlot, StageJointDescriptorLike>;
  readonly activeJointEuler: readonly [number, number, number];
  readonly characterSubMode: "arrange" | "pose";
  readonly onCharacterSubModeChange: (mode: "arrange" | "pose") => void;
  readonly heightDraftCm: number;
  readonly onApplyHeightCm: (cm: number) => void;
  readonly onApplyActingPose: (preset: StudioStageActingPosePreset) => void;
  readonly onResetPose: () => void;
  readonly selectedBoneSlot: StageHumanoidBoneSlot;
  readonly onSelectBoneSlot: (slot: StageHumanoidBoneSlot) => void;
  readonly onChangeJointAngle: (axis: 0 | 1 | 2, nextDeg: number) => void;
  readonly castTab: "vrm" | "mannequin";
  readonly onCastTabChange: (tab: "vrm" | "mannequin") => void;
  readonly onSpawnDuo: () => void;
  readonly onFaceEachOther: (mode: "align" | "inPlace") => void;
  readonly onOpenFilePicker: () => void;
  readonly onSpawnCatalogEntry: (entry: StudioStageActorCatalogEntry) => void;
  readonly socketProps?: readonly UnifiedSceneGraphNode[];
  readonly onAttachMeshySocket?: (propModelId: string) => void;
  readonly onChooseProps?: () => void;
  readonly onNotice?: (message: string) => void;
}

/** 통합 3D 스테이지 2단계: 출연진 목록·2인 투샷 정렬·포즈/표정/신장·캐릭터 소환 섹션. */
export function StudioUnifiedStageCastSection({
  dialoguePair,
  h,
  busy,
  controlIdPrefix,
  totalCastCount,
  sceneCastModels = [],
  sharedCharacters,
  selectedIds,
  selectedSharedCharacter,
  selectedCustomModel,
  selectedModelJoints,
  selectedModelMorphTargets,
  humanoidSlotMap,
  activeJointEuler,
  characterSubMode,
  onCharacterSubModeChange,
  heightDraftCm,
  onApplyHeightCm,
  onApplyActingPose,
  onResetPose,
  selectedBoneSlot,
  onSelectBoneSlot,
  onChangeJointAngle,
  castTab,
  onCastTabChange,
  onSpawnDuo,
  onFaceEachOther,
  onOpenFilePicker,
  onSpawnCatalogEntry,
  socketProps = [],
  onAttachMeshySocket,
  onChooseProps,
  onNotice,
}: StudioUnifiedStageCastSectionProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [handPreference, setHandPreference] = useState<"both" | "left" | "right">("both");
  const moving = Boolean(busy || h.physicsInteractionLocked || h.isTransforming);
  const alignable = canArrangeStudioStageCharacters(h, dialoguePair.cast);
  const hands = resolveStageHandSupport(selectedModelJoints);
  const handSyncSide = hands[handPreference] ? handPreference : hands.left ? "left" : "right";
  const canPose = !!h.updateCustomModelPose && humanoidSlotMap.size > 0;
  const canPoseHands = !!h.updateCustomModelPose && (hands.left || hands.right);
  const canExpress = !!h.updateCustomModelMorph && resolveStageFaceSupport(selectedModelMorphTargets).keys.size > 0;
  const storedPose = selectedCustomModel?.pose;
  const actingPresets = canPose ? STUDIO_STAGE_ACTING_POSE_PRESETS.flatMap(preset => {
    const overrides = buildStagePoseJointOverrides(selectedModelJoints, preset);
    const active = !!storedPose?.enabled && overrides.every(({ jointKey, rotation }) => {
      const actual = storedPose.joints.find(item => item.jointKey === jointKey)?.rotationOffset;
      return actual && actual.every((value, axis) => Math.abs(value - (rotation[axis] ?? 0)) < 1e-5);
    });
    return overrides.length ? [{ preset, active }] : [];
  }) : [];
  const unchanged = () => onNotice?.(bt("포즈가 바뀌지 않았어요. 현재 값과 잠금을 확인해 주세요.",
    "Pose unchanged. Check its current value and lock."));

  const updateSelectedModelAxis = (
    field: "position" | "rotation" | "scale",
    axis: 0 | 1 | 2,
    value: number,
  ) => {
    if (!selectedCustomModel || typeof h.updateCustomModelTransform !== "function" || !Number.isFinite(value)) return;
    h.updateCustomModelTransform(selectedCustomModel.id, field, axis, value);
  };

  const handleSeparateStageOverlaps = () => {
    const actors = h.getCustomModels?.() ?? sceneCastModels ?? [];
    if (actors.length < 2 || typeof h.updateCustomModelTransform !== "function") {
      onNotice?.(bt("겹침을 해소할 캐릭터가 2명 이상 필요해요.", "Place at least 2 characters to separate overlaps."));
      return;
    }
    const minSep = 0.72;
    const sorted = [...actors].sort((a, b) => (a.position?.[0] ?? 0) - (b.position?.[0] ?? 0));
    let moved = 0;
    const nextPositions = sorted.map((actor) => [...(actor.position ?? [0, 0, 0])] as [number, number, number]);
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const dx = nextPositions[j]![0] - nextPositions[i]![0];
        const dz = nextPositions[j]![2] - nextPositions[i]![2];
        const dist = Math.hypot(dx, dz);
        if (dist < minSep) {
          const push = (minSep - dist + 0.08) * 0.5;
          const nx = dist > 1e-4 ? dx / dist : 1;
          const nz = dist > 1e-4 ? dz / dist : 0;
          nextPositions[i]![0] = Number((nextPositions[i]![0] - nx * push).toFixed(3));
          nextPositions[i]![2] = Number((nextPositions[i]![2] - nz * push).toFixed(3));
          nextPositions[j]![0] = Number((nextPositions[j]![0] + nx * push).toFixed(3));
          nextPositions[j]![2] = Number((nextPositions[j]![2] + nz * push).toFixed(3));
          moved += 1;
        }
      }
    }
    sorted.forEach((actor, idx) => {
      h.updateCustomModelTransform?.(actor.id, "position", 0, nextPositions[idx]![0]);
      h.updateCustomModelTransform?.(actor.id, "position", 1, 0);
      h.updateCustomModelTransform?.(actor.id, "position", 2, nextPositions[idx]![2]);
    });
    h.groundSelectedEntity?.();
    onNotice?.(bt(
      moved > 0 ? `캐릭터 ${moved}쌍의 겹침을 자동 간격으로 정리하고 바닥(Y=0)에 맞췄어요.` : "겹친 캐릭터 없이 깔끔한 간격이에요.",
      moved > 0 ? `Separated ${moved} character pairs and grounded to Y=0.` : "Characters already have clean spacing.",
    ));
  };

  const handleMirrorSelectedPose = () => {
    const pose = selectedCustomModel?.pose;
    if (busy || !selectedCustomModel || !pose?.joints.length) return;
    const joints = mirrorStageBodyPose(selectedModelJoints, pose.joints);
    if (!applyStagePose(h, selectedCustomModel.id, () => ({ joints }))) return unchanged();
    onNotice?.(bt("선택한 인물의 몸 포즈를 좌우로 반전했어요.", "Mirrored this character’s body pose."));
  };

  const handleSyncMultiHand = (presetId: MultiHandGripPresetId) => {
    if (busy || !canPoseHands) return;
    const synced = applyMultiHandSyncToStageHost(h, presetId, handSyncSide);
    onNotice?.(bt(synced.summaryKo, synced.summaryEn));
  };

  return (
    <div className="divide-y divide-line">
      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-cast-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-cast-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("현재 공간 출연진", "Characters in Current Stage")}
          </h3>
          <span className="text-xs font-semibold tabular-nums text-accent">
            {bt(`${totalCastCount}명 배치됨`, `${totalCastCount} in stage`)}
          </span>
        </div>

        <StudioStageDialoguePairPicker dialoguePair={dialoguePair} busy={moving} arrange />
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            disabled={busy}
            data-testid="unified-stage-spawn-duo-btn"
            onClick={onSpawnDuo}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-accent/45 bg-accent-soft/45 px-2.5 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-on-accent disabled:opacity-45 [word-break:keep-all]"
          >
            <UserPlus size={13} aria-hidden />
            {bt("2인 대화 투샷 추가", "Add 2-Shot Duo")}
          </button>
          <button
            type="button"
            disabled={moving || !alignable}
            title={
              !alignable
                ? bt("잠금이 풀린 인물 두 명이 필요해요.", "Add two unlocked characters to align face-to-face.")
                : bt("두 인물을 1.3m 간격으로 마주 보게 정렬", "Align two characters face-to-face")
            }
            data-testid="unified-stage-face-each-other-btn"
            onClick={() => onFaceEachOther("align")}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/55 hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 [word-break:keep-all]"
          >
            <Crosshair size={13} aria-hidden />
            {bt("마주 보게 정렬", "Face Each Other")}
          </button>
        </div>
        <StudioStageFaceInPlace pair={dialoguePair} disabled={moving || !alignable} onClick={() => onFaceEachOther("inPlace")} />

        {totalCastCount > 0 ? (
          <div className="mt-2.5 flex flex-wrap gap-1.5" role="list" aria-label={bt("배치된 캐릭터 선택", "Select placed character")}>
            {sceneCastModels.map((actor) => {
              const active = selectedIds.has(actor.id);
              return (
                <button
                  key={actor.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    h.setSelectedSharedCharacterElementId?.(null);
                    h.setSelectedIds?.(new Set([actor.id]));
                  }}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <span>{actor.name || bt("캐릭터", "Actor")}</span>
                </button>
              );
            })}
            {sharedCharacters.map((sc) => {
              const active = h.effectiveSelectedSharedCharacterElementId === sc.elementId && selectedIds.size === 0;
              return (
                <button
                  key={sc.elementId}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    h.setSelectedIds?.(new Set());
                    h.setSelectedSharedCharacterElementId?.(sc.elementId);
                  }}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <span>{sc.label}</span>
                  <span className="text-xs text-fg-3">{sc.locked ? bt("잠김", "Locked") : bt("컷 연결", "Linked")}</span>
                </button>
              );
            })}
          </div>
        ) : null}
      </section>

      {selectedSharedCharacter && selectedIds.size === 0 && h.commitSharedCharacterTransform ? (
        <div className="px-3.5 pt-3.5">
          <StudioBg3dSharedCharacterPlacementPanel
            characters={sharedCharacters}
            statuses={h.sharedCharacterStatuses ?? {}}
            selectedElementId={h.effectiveSelectedSharedCharacterElementId ?? null}
            disabled={busy}
            grounding={h.sharedCharacterGroundings?.[selectedSharedCharacter.runtimeKey]}
            onSelect={(elementId) => {
              h.setSelectedIds?.(new Set());
              h.setSelectedSharedCharacterElementId?.(elementId);
            }}
            onCommit={h.commitSharedCharacterTransform}
          />
        </div>
      ) : null}

      {selectedCustomModel ? (
        <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-pose-editor-heading">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h3 id="unified-stage-pose-editor-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
              {bt("선택 인물 연출", "Selected Character Controls")}
            </h3>
            <div className="inline-flex rounded-lg border border-line bg-card p-0.5" role="group">
              <button
                type="button"
                aria-pressed={characterSubMode === "pose"}
                onClick={() => onCharacterSubModeChange("pose")}
                className="min-h-11 rounded-md px-2.5 text-xs font-semibold text-fg-2 aria-pressed:bg-accent-soft aria-pressed:text-accent"
              >
                {canExpress ? bt("포즈·표정", "Pose & Face") : bt("포즈", "Pose")}
              </button>
              <button
                type="button"
                aria-pressed={characterSubMode === "arrange"}
                onClick={() => onCharacterSubModeChange("arrange")}
                className="min-h-11 rounded-md px-2.5 text-xs font-semibold text-fg-2 aria-pressed:bg-accent-soft aria-pressed:text-accent"
              >
                {bt("신장·배치", "Height & Place")}
              </button>
            </div>
          </div>

          {characterSubMode === "arrange" ? (
            <StudioUnifiedStageCastArrangePanel
              busy={busy}
              totalCastCount={totalCastCount}
              heightDraftCm={heightDraftCm}
              selectedModel={selectedCustomModel}
              onApplyHeightCm={onApplyHeightCm}
              onUpdateAxis={updateSelectedModelAxis}
              onGroundSnap={() => {
                updateSelectedModelAxis("position", 1, 0);
                h.groundSelectedEntity?.();
                onNotice?.(bt("선택 캐릭터의 발끝을 바닥(Y=0)에 딱 맞췄어요.", "Snapped character to floor Y=0."));
              }}
              onSeparateOverlaps={handleSeparateStageOverlaps}
            />
          ) : canPose || canPoseHands || canExpress ? (
            <fieldset disabled={busy} className="min-w-0 space-y-3.5">
              {actingPresets.length ? <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-fg-2">
                    {bt("원클릭 웹툰 연기 포즈", "1-Click Acting Poses")}
                  </span>
                  <button
                    type="button"
                    data-testid="unified-cast-mirror-pose-btn"
                    disabled={!selectedCustomModel.pose?.joints.length}
                    onClick={handleMirrorSelectedPose}
                    className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg"
                  >
                    <FlipHorizontal2 size={12} aria-hidden />
                    {bt("좌우 반전", "Mirror")}
                  </button>
                  <button
                    type="button"
                    onClick={onResetPose}
                    className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-medium text-fg-3 hover:bg-raised hover:text-fg"
                  >
                    <RotateCcw size={11} aria-hidden />
                    {bt("포즈 초기화", "Reset")}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {actingPresets.map(({ preset, active }) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`unified-pose-preset-${preset.id}`}
                      onClick={() => onApplyActingPose(preset)}
                      className={cn(
                        "min-h-11 rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold transition-colors [word-break:keep-all]",
                        active
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:border-accent/50 hover:bg-raised hover:text-fg",
                      )}
                    >
                      {bt(preset.labelKo, preset.labelEn)}
                    </button>
                  ))}
                </div>
              </div> : null}

              {canPoseHands ? (
                <div className="space-y-2 border-t border-line pt-3" data-testid="unified-independent-hand-pose-panel">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <h4 className="text-xs font-semibold text-fg-2">{bt("손가락 포즈", "Finger poses")}</h4>
                    <div className="flex gap-1" role="group" aria-label={bt("조절할 손", "Choose a hand")}>
                      {(["both", "left", "right"] as const).filter(side => hands[side]).map(side => (
                        <button
                          key={side}
                          type="button"
                          aria-pressed={handSyncSide === side}
                          onClick={() => setHandPreference(side)}
                          className="min-h-11 min-w-11 rounded-md border border-line bg-card px-2 text-xs font-semibold text-fg-2 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent"
                        >
                          {side === "both" ? bt("양손", "Both") : side === "left" ? bt("왼손", "Left") : bt("오른손", "Right")}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {HAND_QUICK_GRIP_PRESETS.map(grip => (
                      <button
                        key={grip.id}
                        type="button"
                        data-testid={`unified-hand-pose-chip-${grip.id}`}
                        onClick={() => handleSyncMultiHand(grip.id)}
                        className="min-h-11 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg-2 hover:border-accent/55 hover:text-fg [word-break:keep-all]"
                      >
                        {bt(grip.labelKo, grip.labelEn)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {canPose ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <h4 className="text-xs font-semibold text-fg-2">{bt("팔과 손목 동작", "Arm and wrist poses")}</h4>
                  <div className="flex flex-wrap gap-1.5">
                    {STUDIO_STAGE_PROP_GRIP_PRESETS.map((preset) => {
                      const joints = buildStagePropGripJointOverrides(selectedModelJoints, preset);
                      const keys = new Set(joints.map((joint) => joint.jointKey));
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={busy || joints.length === 0}
                          className="min-h-11 rounded-md border border-line bg-card px-2 text-xs text-fg-2 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
                          onClick={() => {
                            if (joints.length === 0) return;
                            if (!applyStagePose(h, selectedCustomModel.id, (current) => ({
                              joints: [...current.joints.filter((joint) => !keys.has(joint.jointKey)), ...joints],
                            }))) unchanged();
                          }}
                        >
                          {bt(preset.labelKo, preset.labelEn)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {canPose ? <div className="border-t border-line pt-3">
                <span className="mb-1.5 block text-xs font-semibold text-fg-2">
                  {bt("부위별 관절 미세 조절", "Fine-Tune Body Part")}
                </span>
                <div className="flex flex-wrap gap-1">
                  {STUDIO_STAGE_BODY_PART_CONTROLS.filter((part) => humanoidSlotMap.has(part.slot)).map((part) => (
                    <button
                      key={part.slot}
                      type="button"
                      aria-pressed={selectedBoneSlot === part.slot}
                      onClick={() => onSelectBoneSlot(part.slot)}
                      className={cn(
                        "min-h-11 rounded-md border px-2 text-xs font-medium transition-colors [word-break:keep-all]",
                        selectedBoneSlot === part.slot
                          ? "border-accent bg-accent-soft text-accent font-semibold"
                          : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                      )}
                    >
                      {bt(part.labelKo, part.labelEn)}
                    </button>
                  ))}
                </div>

                {humanoidSlotMap.has(selectedBoneSlot) ? (
                  <div className="mt-2.5 space-y-2">
                    {([
                      { axis: 0 as const, ko: "앞뒤 굽힘 (X)", en: "Bend (X)" },
                      { axis: 1 as const, ko: "좌우 회전 (Y)", en: "Turn (Y)" },
                      { axis: 2 as const, ko: "좌우 기울임 (Z)", en: "Tilt (Z)" },
                    ]).map((slider) => {
                      const val = Math.round(activeJointEuler[slider.axis] ?? 0);
                      const sliderId = `${controlIdPrefix}-joint-${slider.axis}`;
                      return (
                        <div key={slider.axis}>
                          <label htmlFor={sliderId} className="flex items-center justify-between text-xs text-fg-2">
                            <span>{bt(slider.ko, slider.en)}</span>
                            <span className="font-semibold tabular-nums text-fg">{val}°</span>
                          </label>
                          <input
                            id={sliderId}
                            type="range"
                            min={-110}
                            max={110}
                            step={1}
                            value={Math.max(-110, Math.min(110, val))}
                            onChange={(event) =>
                              onChangeJointAngle(slider.axis, Number(event.currentTarget.value))
                            }
                            className="min-h-11 w-full accent-accent"
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div> : null}

              {canExpress ? <StudioStageFaceControls
                h={h} busy={busy} targets={selectedModelMorphTargets} onNotice={onNotice}
              /> : null}

              <details data-testid="unified-multi-hand-sync-details" className="rounded-lg border border-line bg-card">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
                  <span className="inline-flex items-center gap-1.5">
                    <Hand size={13} className="text-accent" aria-hidden />
                    {bt("인물에 소품 맞추기", "Attach props")}
                  </span>
                </summary>
                <div className="px-2.5 pb-2.5">
                  {onAttachMeshySocket ? (
                    <div className="space-y-2 border-t border-line pt-2">
                      <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                        {socketProps.length
                          ? bt("이 인물에 맞춰 놓을 소품을 고르세요. 위치는 저장되고 연결은 지금 편집하는 동안 유지돼요.",
                            "Choose a prop to place by this character. Its position is saved. The link lasts for this editing session.")
                          : bt("배경에서 휴대폰이나 가방을 추가하면 여기에 표시돼요.", "Add a phone or bag in the scene to see it here.")}
                      </p>
                      {socketProps.map(prop => {
                        const linked = prop.socketBinding?.actorId === selectedCustomModel.id;
                        return (
                          <button
                            key={prop.id}
                            type="button"
                            disabled={busy}
                            data-testid="unified-bind-meshy-socket-btn"
                            onClick={() => onAttachMeshySocket(prop.id)}
                            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-line bg-panel px-2.5 py-2 text-left text-xs font-semibold text-fg hover:border-accent disabled:opacity-50"
                          >
                            <span className="min-w-0 [overflow-wrap:anywhere]">{prop.label}</span>
                            <span className="shrink-0 text-accent">
                              {linked ? bt("다시 맞추기", "Realign") : bt("위치 맞추기", "Align")}
                            </span>
                          </button>
                        );
                      })}
                      {onChooseProps && (
                        <button type="button" disabled={busy} onClick={onChooseProps}
                          className="min-h-11 w-full rounded-lg border border-line px-2.5 text-xs font-semibold text-fg hover:bg-raised">
                          {bt("배경에서 소품 고르기", "Choose props in Scene")}
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              </details>
            </fieldset>
          ) : (
            <p className="text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
              {bt(
                "현재 선택된 항목은 고정형 마네킹·소품이에요. 상단 이동·회전·크기 기즈모와 신장 조절로 책상이나 배경에 맞춰 배치하세요. 관절을 직접 꺾으려면 아래에서 ‘전신 VRM 캐릭터’를 추가하세요.",
                "This item is a static pose reference or prop. Use Move/Rotate/Scale gizmos or spawn a Full-Rig VRM Character below to pose individual joints.",
              )}
            </p>
          )}
        </section>
      ) : null}

      <section className="px-3.5 py-3.5" aria-labelledby="unified-stage-spawn-cast-heading">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id="unified-stage-spawn-cast-heading" className="text-xs font-bold text-fg [word-break:keep-all]">
            {bt("현재 배경 위에 캐릭터 추가", "Add Character into Current Room")}
          </h3>
          <button
            type="button"
            disabled={busy}
            onClick={onOpenFilePicker}
            className="inline-flex min-h-11 items-center gap-1 rounded-md border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
          >
            <Upload size={11} aria-hidden />
            .VRM/.GLB
          </button>
        </div>

        <div className="mb-2.5 grid grid-cols-2 gap-1 rounded-lg border border-line bg-card p-0.5" role="group">
          <button
            type="button"
            aria-pressed={castTab === "vrm"}
            onClick={() => onCastTabChange("vrm")}
            className="min-h-11 rounded-md px-2 text-xs font-semibold text-fg-2 aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]"
          >
            {bt("전신 관절 캐릭터 (VRM)", "Rigged VRM Cast")}
          </button>
          <button
            type="button"
            aria-pressed={castTab === "mannequin"}
            onClick={() => onCastTabChange("mannequin")}
            className="min-h-11 rounded-md px-2 text-xs font-semibold text-fg-2 aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]"
          >
            {bt("빠른 데생 포즈 인형", "Pose Mannequins")}
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {(castTab === "vrm" ? STUDIO_STAGE_VRM_CHARACTER_CATALOG : STUDIO_STAGE_POSE_MANNEQUIN_CATALOG).map(
            (actor) => (
              <button
                key={actor.id}
                type="button"
                disabled={busy}
                data-testid={`unified-cast-item-${actor.id}`}
                onClick={() => onSpawnCatalogEntry(actor)}
                className="flex min-h-14 flex-col items-start justify-between rounded-lg border border-line bg-card px-2.5 py-2 text-left transition-colors hover:border-accent/60 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
              >
                <span className="text-xs font-semibold text-accent">
                  {bt(actor.badgeKo, actor.badgeEn)}
                </span>
                <span className="mt-0.5 text-xs font-bold text-fg">
                  {bt(actor.labelKo, actor.labelEn)}
                </span>
              </button>
            ),
          )}
        </div>

        <nav
          aria-label={bt("캐릭터 작업실 바로가기", "Character workspace shortcuts")}
          className="mt-2.5 grid grid-cols-2 gap-1.5"
        >
          <StudioSafeRouterLink
            to="/studio/character"
            data-testid="unified-stage-link-character"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:bg-raised hover:text-fg [word-break:keep-all]"
          >
            {bt("3D 캐릭터 작업실", "Character Workshop")}
          </StudioSafeRouterLink>
          <StudioSafeRouterLink
            to="/studio/poser"
            data-testid="unified-stage-link-poser"
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:bg-raised hover:text-fg [word-break:keep-all]"
          >
            {bt("관절 포저", "Joint Poser")}
          </StudioSafeRouterLink>
        </nav>
      </section>
    </div>
  );
}
