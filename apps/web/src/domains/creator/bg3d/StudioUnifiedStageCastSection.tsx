"use no memo";
import { Crosshair, FlipHorizontal2, Hand, RotateCcw, Upload, UserPlus } from "lucide-react";

import { StudioStageMotionPosePicker } from "./StudioStageMotionPosePicker";
import { StudioStageActingPoses } from "./StudioStageActingPoses";
import { useStageActingPoses } from "./useStageActingPoses";
import { StudioStageDialoguePairPicker } from "./StudioStageDialoguePairPicker";
import { StudioStageFaceInPlace } from "./StudioStageDialogueLayout";
import { StudioStagePairGaze } from "./StudioStagePairGaze";
import type { StageDialoguePair } from "./useStageDialoguePair";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { StudioStageRecastPicker } from "./StudioStageRecastPicker";
import { canArrangeStudioStageCharacters, measureStageActorHeight, type StageSpawnSpec } from "./studio-stage-actor-spawner";
import { planStageCastSeparation } from "./studio-stage-cast-separation";
import { commitStageFormationOnHost } from "./studio-stage-formation";
import { StudioUnifiedStageCastArrangePanel } from "./StudioUnifiedStageCastArrangePanel";
import { describeStudioBg3dGroundResult } from "./studio-bg3d-ground-command";

import { StudioStageFaceControls } from "./StudioStageFaceControls";
import {
  applyStagePose,
  stageMirrorPosePatch,
  resolveStageFaceSupport,
  resolveStageHandSupport,
} from "./studio-stage-character-controls";
import { STUDIO_STAGE_PROP_GRIP_PRESETS, buildStagePropGripJointOverrides } from "./studio-stage-continuity";
import { StudioStageHandControls } from "./StudioStageHandControls";
import { hasDrawingPalmContact } from "./studio-stage-drawing-palm-contact";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { useStageHandSelection } from "./useStageHandSelection";
import { canEditStageHands, isStagePoseTarget, readStageHeldProps, stageArmSide, stageFreeArmPreset } from "./studio-stage-grip-occupancy";
import { isStageArtworkGripId } from "./studio-stage-artwork-grip";
import { isStageWearableProp } from "./studio-stage-tabletop";
import { gripStageHandProp, isStageGripNode, isStageReleaseOnlyNode, type UnifiedSceneGraphNode } from "./studio-unified-scene-graph-controller";
import { createStageModelResolver, supportsStageHandGrip } from "./studio-stage-model-identity";
import { StudioStageHandProp } from "./StudioStageHandProp";
import { Bg3dCharacterEditorLink } from "./Bg3dCharacterHandoffNotice";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { StudioStageCharacterEdit } from "./StudioStageCharacterEdit";
import { StudioBg3dSharedCharacterPlacementPanel } from "./StudioBg3dSharedCharacterPlacementPanel";
import {
  STUDIO_STAGE_POSE_MANNEQUIN_CATALOG,
  STUDIO_STAGE_VRM_CHARACTER_CATALOG,
  type StudioStageActorCatalogEntry,
} from "./studio-stage-actor-catalog";
import {
  STUDIO_STAGE_BODY_PART_CONTROLS,
  type StageHumanoidBoneSlot,
  type StageJointDescriptorLike,
  type StudioStageActingPosePreset,
} from "./studio-stage-pose-presets";
import {
  type StageMorphTargetLike,
  type StudioUnifiedStageHostLike,
} from "./studio-unified-stage-inspector-types";

const CHARACTER_TOOL_CLASS = "justify-center border border-line bg-card px-2.5 py-2 text-center text-xs text-fg-2 hover:border-accent/60 hover:bg-raised hover:text-fg [word-break:keep-all]";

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
  readonly onApplyHeightCm: (cm: number) => void;
  readonly onApplyActingPose: (preset: StudioStageActingPosePreset) => void;
  readonly onResetPose: () => void;
  readonly selectedBoneSlot: StageHumanoidBoneSlot;
  readonly onSelectBoneSlot: (slot: StageHumanoidBoneSlot) => void;
  readonly onChangeJointAngle: (axis: 0 | 1 | 2, nextDeg: number) => void;
  readonly castTab: "vrm" | "mannequin";
  readonly onCastTabChange: (tab: "vrm" | "mannequin") => void;
  readonly onRecast?: (models: readonly StageSpawnSpec[]) => void;
  readonly onSpawnDuo: () => void;
  readonly onFaceEachOther: (mode: "align" | "inPlace") => void;
  readonly onOpenFilePicker: () => void;
  readonly onSpawnCatalogEntry: (entry: StudioStageActorCatalogEntry) => void;
  readonly socketProps?: readonly UnifiedSceneGraphNode[];
  readonly attachedActorIds: readonly string[];
  readonly onAttachProp?: (propModelId: string) => void;
  readonly onChooseProps?: () => void;
  readonly onNotice?: (message: string) => void;
}

/** 원화 소품은 착용용 소켓이 없다. 검증한 장면 개체에만 손 동작을 제공한다. */
export function isStageCastProp(prop: UnifiedSceneGraphNode) {
  if (prop.gripSide && isStageReleaseOnlyNode(prop)) return !prop.locked && prop.visible !== false;
  return !!prop.propAssetId && !prop.locked && prop.visible !== false
    && (isStageWearableProp(prop.propAssetId) || prop.kind === "prop" && prop.sourceType === "customModel" && isStageGripNode(prop));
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
  onApplyHeightCm,
  onApplyActingPose,
  onResetPose,
  selectedBoneSlot,
  onSelectBoneSlot,
  onChangeJointAngle,
  castTab,
  onCastTabChange,
  onRecast,
  onSpawnDuo,
  onFaceEachOther,
  onOpenFilePicker,
  onSpawnCatalogEntry,
  socketProps = [],
  attachedActorIds,
  onAttachProp,
  onChooseProps,
  onNotice,
}: StudioUnifiedStageCastSectionProps) {
  const bt = useBilingual("StudioUnifiedStageInspector");
  const moving = Boolean(busy || h.physicsInteractionLocked || h.isTransforming);
  const measurement = characterSubMode === "arrange" && selectedCustomModel
    ? measureStageActorHeight(h, selectedCustomModel)
    : null;
  const alignable = canArrangeStudioStageCharacters(h, dialoguePair.cast);
  const hands = resolveStageHandSupport(selectedModelJoints);
  const canPose = !!h.updateCustomModelPose && humanoidSlotMap.size > 0;
  const canPoseHands = !!h.updateCustomModelPose && (hands.left || hands.right);
  const canExpress = !!h.updateCustomModelMorph && resolveStageFaceSupport(selectedModelMorphTargets).keys.size > 0;
  const hash = selectedCustomModel ? createStageModelResolver(h)(selectedCustomModel).contentHash : null;
  const handSelection = useStageHandSelection(h, selectedCustomModel, hash);
  const canGrip = !!h.commitStageHandProp && supportsStageHandGrip(hash);
  const availableProps = socketProps.filter(prop => !prop.releaseAssetId && (!prop.gripSide || canGrip && prop.parentId === selectedCustomModel?.id)
    && (!isStageArtworkGripId(prop.propAssetId) || canGrip && isStageGripNode(prop)));
  const held = readStageHeldProps(h, selectedCustomModel?.id);
  const occupied = (["left", "right"] as const).filter(side => held[side]);
  const gripHint = controlIdPrefix + "-grip-hint";
  const armLocked = (slot: StageHumanoidBoneSlot) => {
    const side = stageArmSide(slot);
    return Boolean(side && held[side]);
  };
  const actingPresets = useStageActingPoses(selectedModelJoints, canPose);
  const pose = selectedCustomModel?.pose;
  const highFive = Boolean(characterSubMode === "pose" && actingPresets.length && pose?.enabled && pose.weight === 1
    && (highFiveShoulder(selectedModelJoints, pose.joints) || hasDrawingPalmContact(h)));
  const mirrorHint = controlIdPrefix + "-mirror-hint";
  const mirrorDisabled = moving || h.frozenCut || !pose?.joints.length || highFive;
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
    if (moving || !dialoguePair.keys || h.open === false || h.placementActive || h.immersiveSceneActive
      || h.physicsInteractionLocked || h.isTransforming
      || h.isCapturing || h.captureInFlightRef?.current || h.isRestoringScene || h.isBatchRenderingShots
      || h.isUploadingModel || h.applyingTemplateId || h.deletingModelId || h.dollyZoom?.isActive()) return;
    const models = h.getCustomModels?.() ?? h.physicsRuntimeSourceRef?.current?.customModels ?? h.customModels ?? [];
    const plan = planStageCastSeparation(h, dialoguePair.keys, models, attachedActorIds);
    if (plan.reason === "apart") {
      onNotice?.(bt("대화할 두 인물의 간격이 충분해요.", "The dialogue pair is already far enough apart."));
    } else if (plan.reason === "attached") {
      onNotice?.(bt("다른 물체와 연결된 인물은 자동으로 옮길 수 없어요.", "Characters attached to other objects cannot be moved automatically."));
    } else if (!plan.patches || !commitStageFormationOnHost(h, plan.patches, models)) {
      onNotice?.(bt("두 인물의 위치와 잠금을 확인한 뒤 다시 시도해 주세요.", "Check both characters’ positions and locks, then try again."));
    } else {
      dialoguePair.remember();
      onNotice?.(bt("높이와 방향을 유지해 대화할 두 인물을 띄웠어요.", "Separated the dialogue pair without changing their height or facing."));
    }
  };

  const handleMirrorSelectedPose = () => {
    if (mirrorDisabled || !selectedCustomModel || !isStagePoseTarget(h, selectedCustomModel)) return;
    // 같은 배역도 클릭 직전에 하이파이브나 손 편집이 적용되면 화면에 보인 자세와 달라진다.
    const live = h.getSelectedCustomModel?.() ?? h.selectedCustomModel;
    if (!live || !("pose" in live) || live.pose !== pose || hasDrawingPalmContact(h)) return unchanged();
    if (!applyStagePose(h, selectedCustomModel.id, stageMirrorPosePatch(selectedModelJoints, h))) return unchanged();
    onNotice?.(bt("선택한 인물의 몸 포즈를 좌우로 반전했어요.", "Mirrored this character’s body pose."));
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
        <StudioStagePairGaze h={h} pair={dialoguePair} disabled={moving || !alignable || Boolean(h.placementActive || h.immersiveSceneActive)} />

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
          <StudioStageCharacterEdit key={selectedSharedCharacter.runtimeKey} actor={selectedSharedCharacter} busy={moving} />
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

          {onRecast && hash && selectedIds.size === 1 && (
            <div className="mb-3">
              <StudioStageRecastPicker h={h} currentHash={hash} instanceId={selectedCustomModel.id}
                profile={chooseStageAssetProfile(h)} disabled={Boolean(moving || h.frozenCut || h.placementActive
                  || h.immersiveSceneActive || h.physicsInteractionLocked || h.isTransforming
                  || h.canRecastStageFamily?.([selectedCustomModel.id]) === false)} onSpawn={onRecast} />
            </div>
          )}
          {characterSubMode === "arrange" && dialoguePair.cast.actors.length > 2 ? (
            <p className="mb-2 text-xs text-fg-2 [word-break:keep-all]">
              {bt("겹침 자동 띄우기는 위에서 고른 대화 인물 두 명에게만 적용돼요.", "Separate Overlaps only moves the dialogue pair selected above.")}
            </p>
          ) : null}
          {characterSubMode === "arrange" ? (
            <StudioUnifiedStageCastArrangePanel
              busy={moving}
              totalCastCount={alignable ? dialoguePair.cast.pair.length : 0}
              heightCm={measurement ? Math.round(measurement.height * 100) : null}
              selectedModel={selectedCustomModel}
              onApplyHeightCm={onApplyHeightCm}
              onUpdateAxis={updateSelectedModelAxis}
              onGroundSnap={() => {
                const result = h.groundSelectedEntity?.();
                onNotice?.(describeStudioBg3dGroundResult(result));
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
                    disabled={mirrorDisabled}
                    aria-describedby={highFive ? mirrorHint : undefined}
                    onClick={handleMirrorSelectedPose}
                    className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 text-xs font-medium text-fg-2 enabled:hover:bg-raised enabled:hover:text-fg disabled:cursor-not-allowed disabled:bg-raised"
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
                {highFive && (
                  <p id={mirrorHint} className="mb-2 text-xs text-fg-2 [word-break:keep-all]">
                    {bt("한 사람만 반전하면 맞댄 손이 어긋나요. 장면 도우미(간편)의 ‘배치’에서 두 사람을 고르고 ‘인물별 손 선택’ 후 ‘하이파이브’를 눌러 자세를 다시 맞추세요.",
                      "Mirroring one character would break the high five. In Scene Assistant → Arrange, select both characters, open “Choose hands” and press “High five” to pose them together.")}
                  </p>
                )}
                <StudioStageActingPoses
                  actor={selectedCustomModel}
                  hash={hash}
                  models={h.customModels}
                  choices={actingPresets}
                  disabled={moving}
                  onApply={onApplyActingPose}
                />
                <StudioStageMotionPosePicker h={h} busy={moving} />
              </div> : null}

              {canPoseHands ? (
                <StudioStageHandControls
                  key={selectedCustomModel.id}
                  held={held}
                  handSelection={handSelection}
                  h={h} joints={selectedModelJoints} busy={moving} onNotice={onNotice}
                />
              ) : null}

              {canPose ? (
                <div className="space-y-2 border-t border-line pt-3">
                  <h4 className="text-xs font-semibold text-fg-2">{bt("팔과 손목 동작", "Arm and wrist poses")}</h4>
                  {occupied.length > 0 && (
                    <div className="space-y-1.5 rounded-lg bg-raised p-2 text-xs text-fg [word-break:keep-all]">
                      <p id={gripHint} className="leading-relaxed" role="status">
                        {occupied.length === 2
                          ? bt("소품을 분리한 쪽의 팔과 손목을 조절할 수 있어요.", "Detach a prop to adjust that arm and wrist.")
                          : held.left
                            ? bt("왼손 소품을 분리하면 왼팔과 손목을 조절할 수 있어요.", "Detach the prop to adjust the left arm and wrist.")
                            : bt("오른손 소품을 분리하면 오른팔과 손목을 조절할 수 있어요.", "Detach the prop to adjust the right arm and wrist.")}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {occupied.map(side => {
                          const item = held[side];
                          const prop = canGrip && socketProps.find(node => node.id === item?.id && node.gripSide === side
                            && node.parentId === selectedCustomModel.id && !node.locked && node.visible !== false);
                          const asset = prop && (isStageReleaseOnlyNode(prop) ? prop.releaseAssetId
                            : isStageGripNode(prop) ? prop.propAssetId : undefined);
                          if (!item || !prop || !asset) return (
                            <span key={side}>{side === "left"
                              ? bt("왼손 소품의 잠금과 표시 상태를 확인하세요.", "Check the left prop’s lock and visibility.")
                              : bt("오른손 소품의 잠금과 표시 상태를 확인하세요.", "Check the right prop’s lock and visibility.")}</span>
                          );
                          return (
                            <button key={side} type="button" disabled={moving || h.frozenCut} aria-describedby={gripHint}
                              className="min-h-11 min-w-11 rounded-md border border-line bg-card px-2 font-semibold hover:bg-panel focus-visible:outline-accent disabled:opacity-50"
                              onClick={() => {
                                const live = readStageHeldProps(h, selectedCustomModel.id)[side];
                                if (moving || !isStagePoseTarget(h, selectedCustomModel) || live?.id !== item.id
                                  || live.modelId !== item.modelId || !gripStageHandProp(h, selectedCustomModel.id, item.id, asset, side, true)) {
                                  onNotice?.(bt("소품을 분리하지 못했어요. 인물과 소품을 확인하세요.", "Could not detach the prop. Check the character and prop."));
                                }
                              }}>
                              {side === "left" ? bt("왼손 소품 분리", "Detach from left hand") : bt("오른손 소품 분리", "Detach from right hand")}
                              {prop.releaseAssetId && <span className="block font-normal">{bt("원화 확인 전에는 분리만 가능해요.", "Detach only until the artwork is verified.")}</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {STUDIO_STAGE_PROP_GRIP_PRESETS.map((preset) => {
                      const { free, preset: available } = stageFreeArmPreset(preset, held);
                      const joints = buildStagePropGripJointOverrides(selectedModelJoints, available);
                      const keys = new Set(joints.map((joint) => joint.jointKey));
                      const partial = available !== preset && free.length > 0;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={moving || !joints.length}
                          aria-describedby={available !== preset ? gripHint : undefined}
                          className="min-h-11 rounded-md border border-line bg-card px-2 text-xs text-fg-2 hover:bg-raised disabled:opacity-45 [word-break:keep-all]"
                          onClick={() => {
                            if (moving || !joints.length || !canEditStageHands(h, selectedCustomModel, free)) return;
                            if (!applyStagePose(h, selectedCustomModel.id, (current) => ({
                              joints: [...current.joints.filter((joint) => !keys.has(joint.jointKey)), ...joints],
                            }))) unchanged();
                          }}
                        >
                          {partial && preset.id === "grip-both-desk-laptop"
                            ? free[0] === "left" ? bt("왼손 타이핑", "Type with left hand") : bt("오른손 타이핑", "Type with right hand")
                            : bt(preset.labelKo, preset.labelEn)}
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
                      disabled={armLocked(part.slot)}
                      aria-describedby={armLocked(part.slot) ? gripHint : undefined}
                      onClick={() => onSelectBoneSlot(part.slot)}
                      className={cn(
                        "min-h-11 min-w-11 rounded-md border px-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 [word-break:keep-all]",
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
                            disabled={moving || armLocked(selectedBoneSlot)}
                            aria-describedby={armLocked(selectedBoneSlot) ? gripHint : undefined}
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

              {canExpress ? <StudioStageFaceControls key={"face:" + selectedCustomModel?.id + ":" + selectedCustomModel?.modelId}
                h={h} hash={hash} busy={moving} targets={selectedModelMorphTargets} onNotice={onNotice}
              /> : null}

              <details data-testid="unified-multi-hand-sync-details" className="rounded-lg border border-line bg-card">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-2.5 py-2 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
                  <span className="inline-flex items-center gap-1.5">
                    <Hand size={13} className="text-accent" aria-hidden />
                    {bt("인물에 소품 맞추기", "Attach props")}
                  </span>
                </summary>
                <div className="px-2.5 pb-2.5">
                  {onAttachProp ? (
                    <div className="space-y-2 border-t border-line pt-2">
                      <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                        {availableProps.length
                          ? canGrip && availableProps.some(isStageGripNode)
                            ? bt("손을 골라 소품을 쥐여 주세요. 자세를 바꿔도 소품은 손을 따라가요.",
                              "Choose a hand for the prop. It follows the hand when you change the pose.")
                            : bt("소품의 위치는 저장되고 연결은 지금 편집하는 동안 유지돼요.",
                              "The position is saved. The link lasts for this editing session.")
                          : bt("배경에서 휴대폰이나 가방을 추가하면 여기에 표시돼요.", "Add a phone or bag in the scene to see it here.")}
                      </p>
                      {availableProps.map(prop => {
                        if (canGrip && prop.propAssetId && isStageGripNode(prop)) return (
                          <StudioStageHandProp key={JSON.stringify([selectedCustomModel.id, prop.id, prop.propAssetId])} h={h}
                            actorId={selectedCustomModel.id} propId={prop.id} assetId={prop.propAssetId}
                            label={isStageArtworkGripId(prop.propAssetId) ? bt("원화 소품", "Artwork prop") + " · " + prop.label : prop.label}
                            busy={busy} gripSide={prop.gripSide} onChooseHand={handSelection.select} onNotice={onNotice} />
                        );
                        const linked = prop.socketBinding?.actorId === selectedCustomModel.id;
                        return (
                          <button
                            key={prop.id}
                            type="button"
                            disabled={busy}
                            data-testid="unified-bind-prop-socket-btn"
                            onClick={() => onAttachProp(prop.id)}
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
          aria-label={bt("인물 제작 도구", "Character tools")}
          className="mt-2.5 grid grid-cols-2 gap-1.5"
        >
          <Bg3dCharacterEditorLink testId="unified-stage-link-character" className={CHARACTER_TOOL_CLASS}>
            {bt("새 캐릭터 만들기", "Create a character")}
          </Bg3dCharacterEditorLink>
          <Bg3dCharacterEditorLink surface="poser" testId="unified-stage-link-poser" className={CHARACTER_TOOL_CLASS}>
            {bt("원고 인물 포즈 편집기", "Pose editor for page characters")}
          </Bg3dCharacterEditorLink>
        </nav>
      </section>
    </div>
  );
}
