"use no memo";
import { useEffect, useState } from "react";
import { Crosshair, FlipHorizontal2, Hand, RotateCcw, Upload, UserPlus } from "lucide-react";

import { StudioUnifiedStageCastArrangePanel } from "./StudioUnifiedStageCastArrangePanel";

import {
  DEFAULT_ASYMMETRIC_EXPRESSION_STATE,
  buildAsymmetricExpressionMorphWeights,
  type StageAsymmetricExpressionState,
} from "./studio-bg3d-camera-matrix";
import { STUDIO_STAGE_PROP_GRIP_PRESETS, buildStagePropGripJointOverrides } from "./studio-stage-continuity";
import {
  HAND_QUICK_GRIP_PRESETS,
  applyMultiHandSyncToStageHost,
  type MultiHandGripPresetId,
  type MultiHandSyncMode,
} from "./studio-head-guide-and-hand-sync";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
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
  STUDIO_STAGE_EXPRESSION_PRESETS,
  type StageHumanoidBoneSlot,
  type StageJointDescriptorLike,
  type StudioStageActingPosePreset,
  type StudioStageExpressionPreset,
} from "./studio-stage-pose-presets";
import {
  type StageMorphTargetLike,
  type StudioUnifiedStageHostLike,
} from "./studio-unified-stage-inspector-types";

interface StudioUnifiedStageCastSectionProps {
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
  readonly activePosePresetId: string | null;
  readonly onApplyActingPose: (preset: StudioStageActingPosePreset) => void;
  readonly onResetPose: () => void;
  readonly selectedBoneSlot: StageHumanoidBoneSlot;
  readonly onSelectBoneSlot: (slot: StageHumanoidBoneSlot) => void;
  readonly onChangeJointAngle: (axis: 0 | 1 | 2, nextDeg: number) => void;
  readonly activeExpressionId: string;
  readonly onApplyExpression: (preset: StudioStageExpressionPreset) => void;
  readonly castTab: "vrm" | "mannequin";
  readonly onCastTabChange: (tab: "vrm" | "mannequin") => void;
  readonly onSpawnDuo: () => void;
  readonly onFaceEachOther: () => void;
  readonly onOpenFilePicker: () => void;
  readonly onSpawnCatalogEntry: (entry: StudioStageActorCatalogEntry) => void;
  readonly onAttachMeshySocket?: (meshyPropId: string) => void;
  readonly onNotice?: (message: string) => void;
}

/** 통합 3D 스테이지 2단계: 출연진 목록·2인 투샷 정렬·포즈/표정/신장·캐릭터 소환 섹션. */
export function StudioUnifiedStageCastSection({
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
  activePosePresetId,
  onApplyActingPose,
  onResetPose,
  selectedBoneSlot,
  onSelectBoneSlot,
  onChangeJointAngle,
  activeExpressionId,
  onApplyExpression,
  castTab,
  onCastTabChange,
  onSpawnDuo,
  onFaceEachOther,
  onOpenFilePicker,
  onSpawnCatalogEntry,
  onAttachMeshySocket,
  onNotice,
}: StudioUnifiedStageCastSectionProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const [handSyncMode, setHandSyncMode] = useState<MultiHandSyncMode>("mirrored");
  const [handSyncSide, setHandSyncSide] = useState<"both" | "left" | "right">("both");
  const [selectedSocketPropId, setSelectedSocketPropId] = useState<string>(
    STUDIO_STAGE_MESHY_PROP_PACK[0]?.id ?? "meshy-prop-handheld-smartphone",
  );
  const [handPosePresetId, setHandPosePresetId] = useState<MultiHandGripPresetId>("open-hand");
  const [asymExpression, setAsymExpression] = useState<StageAsymmetricExpressionState>(
    DEFAULT_ASYMMETRIC_EXPRESSION_STATE,
  );
  const [asymLeftEyebrow, asymRightEyebrow, asymLeftEye, asymRightEye, asymMouth] = [
    asymExpression.leftEyebrow,
    asymExpression.rightEyebrow,
    asymExpression.leftEye,
    asymExpression.rightEye,
    asymExpression.mouth,
  ];
  useEffect(() => {
    void asymLeftEyebrow; void asymRightEyebrow; void asymLeftEye; void asymRightEye; void asymMouth;
  }, [asymLeftEyebrow, asymRightEyebrow, asymLeftEye, asymRightEye, asymMouth]);

  const applyAsymmetricExpressionPatch = (patch: Partial<StageAsymmetricExpressionState>) => {
    const next = { ...asymExpression, ...patch };
    setAsymExpression(next);
    if (!selectedCustomModel || typeof h.updateCustomModelMorph !== "function") return;
    const weights = buildAsymmetricExpressionMorphWeights(selectedModelMorphTargets, next);
    h.updateCustomModelMorph(selectedCustomModel.id, () => ({ weights }));
  };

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
    if (!selectedCustomModel || typeof h.updateCustomModelPose !== "function") return;
    const swapKey = (key: string) =>
      key.includes("_L_") ? key.replace("_L_", "_R_")
      : key.includes("_R_") ? key.replace("_R_", "_L_")
      : key.includes("Left") ? key.replace("Left", "Right")
      : key.includes("Right") ? key.replace("Right", "Left")
      : key;
    h.updateCustomModelPose(selectedCustomModel.id, (current) => ({
      ...current,
      joints: (current?.joints ?? []).map((j) => ({
        ...j,
        jointKey: swapKey(j.jointKey),
        rotation: j.rotation ? [j.rotation[0], -j.rotation[1], -j.rotation[2], j.rotation[3]] as const : undefined,
      })),
    }));
    onNotice?.(bt("선택 인물 포즈를 좌우 대칭 반전했어요.", "Mirrored character pose L↔R."));
  };

  const handleSyncMultiHand = (presetId: MultiHandGripPresetId) => {
    const synced = applyMultiHandSyncToStageHost(h, presetId, handSyncSide, handSyncMode);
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
            disabled={busy || totalCastCount < 2}
            title={
              totalCastCount < 2
                ? bt("공간에 캐릭터가 2명 이상 있을 때 마주 보게 정렬할 수 있어요.", "Add at least 2 characters to align face-to-face.")
                : bt("최근 두 캐릭터를 1.3m 대화 거리로 마주 보게 정렬", "Align two characters face-to-face")
            }
            data-testid="unified-stage-face-each-other-btn"
            onClick={onFaceEachOther}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/55 hover:text-fg disabled:cursor-not-allowed disabled:opacity-45 [word-break:keep-all]"
          >
            <Crosshair size={13} aria-hidden />
            {bt("마주 보게 정렬", "Face Each Other")}
          </button>
        </div>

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
                    "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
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
                    "inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-accent bg-accent-soft text-accent"
                      : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                  )}
                >
                  <span>{sc.label}</span>
                  <span className="text-xs text-fg-3">{bt("컷 연결", "Linked")}</span>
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
                className="min-h-8 rounded-md px-2.5 text-xs font-semibold text-fg-2 aria-pressed:bg-accent-soft aria-pressed:text-accent"
              >
                {bt("포즈·표정", "Pose & Face")}
              </button>
              <button
                type="button"
                aria-pressed={characterSubMode === "arrange"}
                onClick={() => onCharacterSubModeChange("arrange")}
                className="min-h-8 rounded-md px-2.5 text-xs font-semibold text-fg-2 aria-pressed:bg-accent-soft aria-pressed:text-accent"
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
          ) : selectedModelJoints.length > 0 ? (
            <div className="space-y-3.5">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-xs font-semibold text-fg-2">
                    {bt("원클릭 웹툰 연기 포즈", "1-Click Acting Poses")}
                  </span>
                  <button
                    type="button"
                    data-testid="unified-cast-mirror-pose-btn"
                    onClick={handleMirrorSelectedPose}
                    className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg"
                  >
                    <FlipHorizontal2 size={12} aria-hidden />
                    {bt("좌우 반전", "Mirror")}
                  </button>
                  <button
                    type="button"
                    onClick={onResetPose}
                    className="inline-flex min-h-8 items-center gap-1 rounded-md px-2 text-xs font-medium text-fg-3 hover:bg-raised hover:text-fg"
                  >
                    <RotateCcw size={11} aria-hidden />
                    {bt("포즈 초기화", "Reset")}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {STUDIO_STAGE_ACTING_POSE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={activePosePresetId === preset.id}
                      data-testid={`unified-pose-preset-${preset.id}`}
                      onClick={() => onApplyActingPose(preset)}
                      className={cn(
                        "min-h-10 rounded-lg border px-2.5 py-1.5 text-left text-xs font-semibold transition-colors [word-break:keep-all]",
                        activePosePresetId === preset.id
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-card text-fg-2 hover:border-accent/50 hover:bg-raised hover:text-fg",
                      )}
                    >
                      {bt(preset.labelKo, preset.labelEn)}
                    </button>
                  ))}
                </div>
              </div>

              {h.updateCustomModelPose ? (
                <div className="space-y-1.5 border-t border-line pt-2.5" data-testid="unified-independent-hand-pose-panel">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-fg-2 [word-break:keep-all]">
                      {bt("손 포즈 (전신 포즈와 독립)", "Hand Pose (Independent)")}
                    </span>
                    <span className="text-xs text-fg-3">{bt("손가락만 적용", "Hands only")}</span>
                  </div>
                  <div role="group" className="flex flex-wrap gap-1.5" aria-label={bt("손 포즈 프리셋", "Hand pose presets")}>
                    {HAND_QUICK_GRIP_PRESETS.map((grip) => {
                      const active = handPosePresetId === grip.id;
                      return (
                        <button
                          key={grip.id}
                          type="button"
                          disabled={busy}
                          aria-pressed={active}
                          data-testid={`unified-hand-pose-chip-${grip.id}`}
                          onClick={() => {
                            setHandPosePresetId(grip.id);
                            handleSyncMultiHand(grip.id);
                          }}
                          className={cn(
                            "min-h-9 rounded-md border px-2 text-xs font-semibold transition-colors [word-break:keep-all]",
                            active
                              ? "border-accent bg-accent-soft text-accent"
                              : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                          )}
                        >
                          {bt(grip.labelKo, grip.labelEn)}
                        </button>
                      );
                    })}
                    {STUDIO_STAGE_PROP_GRIP_PRESETS.map((preset) => {
                      const joints = buildStagePropGripJointOverrides(selectedModelJoints, preset);
                      const keys = new Set(joints.map((joint) => joint.jointKey));
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={busy || joints.length === 0}
                          className="min-h-9 rounded-md border border-line bg-card px-2 text-xs text-fg-2 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
                          onClick={() => {
                            if (joints.length === 0) return;
                            h.updateCustomModelPose?.(selectedCustomModel.id, (current) => ({
                              ...current,
                              joints: [...(current?.joints ?? []).filter((joint) => !keys.has(joint.jointKey)), ...joints],
                            }));
                          }}
                        >
                          {bt(preset.labelKo, preset.labelEn)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="border-t border-line pt-3">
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
                        "min-h-8 rounded-md border px-2 text-xs font-medium transition-colors [word-break:keep-all]",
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
                            className="w-full accent-accent"
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>

              {selectedModelMorphTargets.length > 0 ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <span className="block text-xs font-semibold text-fg-2">
                    {bt("얼굴 감정 표정 · 좌우 비대칭 파츠", "Facial Expressions & Asymmetric Parts")}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {STUDIO_STAGE_EXPRESSION_PRESETS.map((exp) => (
                      <button
                        key={exp.id}
                        type="button"
                        aria-pressed={activeExpressionId === exp.id}
                        onClick={() => onApplyExpression(exp)}
                        className={cn(
                          "min-h-9 rounded-lg border px-2.5 text-xs font-semibold transition-colors [word-break:keep-all]",
                          activeExpressionId === exp.id
                            ? "border-accent bg-accent-soft text-accent"
                            : "border-line bg-card text-fg-2 hover:bg-raised hover:text-fg",
                        )}
                      >
                        {bt(exp.labelKo, exp.labelEn)}
                      </button>
                    ))}
                  </div>
                  <details data-testid="unified-asymmetric-expression-details" className="rounded-lg border border-line bg-card">
                    <summary className="min-h-11 cursor-pointer px-2.5 py-2 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
                      {bt("눈썹·눈(좌/우)·입 개별 조절", "Asymmetric Eyebrow · Eye · Mouth")}
                    </summary>
                    <div className="space-y-2 border-t border-line p-2.5">
                      {([
                        { field: "leftEyebrow" as const, ko: "왼쪽 눈썹", en: "Left Eyebrow", min: -1 },
                        { field: "rightEyebrow" as const, ko: "오른쪽 눈썹", en: "Right Eyebrow", min: -1 },
                        { field: "leftEye" as const, ko: "왼쪽 눈 감기", en: "Left Eye", min: 0 },
                        { field: "rightEye" as const, ko: "오른쪽 눈 감기", en: "Right Eye", min: 0 },
                        { field: "mouth" as const, ko: "입 표정", en: "Mouth", min: 0 },
                      ]).map((ctrl) => {
                        const inputId = `${controlIdPrefix}-expr-${ctrl.field}`;
                        return (
                          <div key={ctrl.field} className="block text-xs text-fg-2">
                            <label htmlFor={inputId} className="flex justify-between">
                              <span>{bt(ctrl.ko, ctrl.en)}</span>
                              <span className="font-semibold tabular-nums">{Math.round(asymExpression[ctrl.field] * 100)}%</span>
                            </label>
                            <input
                              id={inputId}
                              type="range"
                              min={ctrl.min}
                              max={1}
                              step={0.05}
                              data-testid={`unified-expr-slider-${ctrl.field}`}
                              value={asymExpression[ctrl.field]}
                              onChange={(event) =>
                                applyAsymmetricExpressionPatch({ [ctrl.field]: Number(event.currentTarget.value) })
                              }
                              className="w-full accent-accent"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </details>
                </div>
              ) : null}

              <details data-testid="unified-multi-hand-sync-details" className="rounded-lg border border-line bg-card">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
                  <span className="inline-flex items-center gap-1.5">
                    <Hand size={13} className="text-accent" aria-hidden />
                    {bt("다중 3D 손 동시 동기화 · Meshy 소켓 부착", "Multi-Hand Sync & Meshy Socket")}
                  </span>
                </summary>
                <div className="space-y-2.5 border-t border-line p-2.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {(["mirrored", "parallel"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={handSyncMode === mode}
                        onClick={() => setHandSyncMode(mode)}
                        className={cn("min-h-11 rounded-md border px-2 text-xs font-semibold", handSyncMode === mode ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2")}
                      >
                        {mode === "mirrored" ? bt("좌우 대칭 동기화", "Mirror Sync") : bt("동일 포즈 동시 적용", "Parallel Sync")}
                      </button>
                    ))}
                    {(["both", "left", "right"] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        aria-pressed={handSyncSide === side}
                        onClick={() => setHandSyncSide(side)}
                        className={cn("min-h-11 rounded-md border px-2 text-xs font-medium", handSyncSide === side ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel text-fg-2")}
                      >
                        {side === "both" ? bt("양손", "Both") : side === "left" ? bt("왼손", "L") : bt("오른손", "R")}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {HAND_QUICK_GRIP_PRESETS.map((grip) => (
                      <button
                        key={grip.id}
                        type="button"
                        disabled={busy}
                        data-testid={`unified-hand-grip-${grip.id}`}
                        onClick={() => handleSyncMultiHand(grip.id)}
                        className="min-h-11 rounded-lg border border-line bg-panel px-2 text-left text-xs font-semibold text-fg-2 transition-colors hover:border-accent/55 hover:text-fg [word-break:keep-all]"
                      >
                        {bt(grip.labelKo, grip.labelEn)}
                      </button>
                    ))}
                  </div>
                  {onAttachMeshySocket ? (
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
                      <select
                        aria-label={bt("연동할 Meshy 소품 선택", "Select Meshy prop socket")}
                        value={selectedSocketPropId}
                        onChange={(e) => setSelectedSocketPropId(e.currentTarget.value)}
                        className="min-h-11 flex-1 rounded-lg border border-line bg-panel px-2 text-xs text-fg"
                      >
                        {STUDIO_STAGE_MESHY_PROP_PACK.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.labelKo} ({item.socketBinding?.slot ?? "rightHand"})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy}
                        data-testid="unified-bind-meshy-socket-btn"
                        onClick={() => onAttachMeshySocket(selectedSocketPropId)}
                        className="min-h-11 rounded-lg border border-accent bg-accent-soft px-2.5 text-xs font-semibold text-accent hover:bg-accent hover:text-on-accent [word-break:keep-all]"
                      >
                        {bt("소켓 부착", "Attach Socket")}
                      </button>
                    </div>
                  ) : null}
                </div>
              </details>
            </div>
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
            className="inline-flex min-h-8 items-center gap-1 rounded-md border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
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
            className="min-h-9 rounded-md px-2 text-xs font-semibold text-fg-2 aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]"
          >
            {bt("전신 관절 캐릭터 (VRM)", "Rigged VRM Cast")}
          </button>
          <button
            type="button"
            aria-pressed={castTab === "mannequin"}
            onClick={() => onCastTabChange("mannequin")}
            className="min-h-9 rounded-md px-2 text-xs font-semibold text-fg-2 aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]"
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
