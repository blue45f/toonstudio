"use no memo";
import { CircleUserRound, Copy, Cuboid, Focus, Layers3, Maximize2, Move3d, Rotate3d, Scaling, Trash2 } from "lucide-react";

import { useState } from "react";
import { StudioStageDialoguePairPicker } from "./StudioStageDialoguePairPicker";
import type { StageDialoguePair } from "./useStageDialoguePair";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioStageDialogueLayout } from "./StudioStageDialogueLayout";
import { StudioStageLinkedPlacement } from "./StudioStageLinkedPlacement";
import { StudioStageTabletopTools } from "./StudioStageTabletopTools";
import { StudioStageHandControls } from "./StudioStageHandControls";
import { StudioStageGripTools } from "./StudioStageGripTools";
import { StudioStageSeatTools, type AddStageFurniture } from "./StudioStageSeatTools";
import { StudioStageNudgeControls } from "./StudioStageNudgeControls";
import { stageSelectionIssue, stageSelectionNotice } from "./studio-stage-selection";
import { StudioStageObjectPicker } from "./StudioStageObjectPicker";
import { editableStageCharacter, stageBodyPosePatch } from "./studio-stage-character-controls";
import { canArrangeStudioStageCharacters } from "./studio-stage-actor-spawner";
import { STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS, type StudioBg3dAssistantGoal } from "./studio-bg3d-scene-assistant";
import { STUDIO_STAGE_ACTING_POSE_PRESETS, buildStagePoseJointOverrides } from "./studio-stage-pose-presets";

import type { StudioBg3dSceneAssistantHost } from "./StudioBg3dSceneAssistantWorkspace";

const TRANSFORM_ACTIONS = Object.freeze([
  { id: "translate", label: STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS.translate, icon: Move3d },
  { id: "rotate", label: STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS.rotate, icon: Rotate3d },
  { id: "scale", label: STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS.scale, icon: Scaling },
] as const);

interface SceneAssistantArrangeStepProps {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly dialoguePair?: StageDialoguePair;
  readonly selectedCount: number;
  readonly objectCount: number;
  readonly placementActive: boolean;
  readonly busy: boolean;
  readonly onAddFurniture?: AddStageFurniture;
  readonly onReturnToChoose: (goal: StudioBg3dAssistantGoal) => void;
}

/** 장면 도우미 2단계: 선택한 오브젝트·캐릭터 위치·방향·크기·빠른 연기 포즈 조정. */
export function SceneAssistantArrangeStep({
  h,
  dialoguePair,
  selectedCount,
  objectCount,
  placementActive,
  busy,
  onAddFurniture,
  onReturnToChoose,
}: SceneAssistantArrangeStepProps) {
  const bt = useBilingual("SceneAssistantArrangeStep");
  const [unchanged, setUnchanged] = useState<string | null>(null);
  const joints = h.selectedModelJoints ?? [];
  const canPickCast = Boolean(h.sharedCharacters?.length && h.setSelectedSharedCharacterElementId && h.setSelectedIds);
  const showObjectPicker = !placementActive && (canPickCast || Boolean(h.selectSceneEntity
    && (h.customModels?.length || h.primitives?.length)));
  const actor = !placementActive && !selectedCount ? h.effectiveSelectedSharedCharacter : null;
  const movementLocked = busy || Boolean(h.physicsInteractionLocked || h.immersiveSceneActive || h.isTransforming);
  const nodes = [...(h.customModels ?? []), ...(h.primitives ?? [])];
  const issue = stageSelectionIssue(nodes, h.selectedIds, h.effectivelyVisibleLayerIds);
  const editBlocked = movementLocked || placementActive || Boolean(issue || h.frozenCut);
  const subject = selectedCount === 1 ? nodes.find(node => h.selectedIds?.has(node.id)) : null;
  const placement = subject?.position && subject.rotation && !subject.parentId
    ? { position: subject.position, rotationY: subject.rotation[1] } : undefined;
  const alignable = canArrangeStudioStageCharacters(h, dialoguePair?.cast);
  const model = selectedCount === 1 ? editableStageCharacter({
    selectedCustomModel: h.selectedCustomModel, selectedIds: h.selectedIds,
    customModels: h.customModels, genericModelClassifications: h.genericModelClassifications,
    selectedModelJoints: joints,
  }) : null;
  const poses = model && h.updateCustomModelPose ? STUDIO_STAGE_ACTING_POSE_PRESETS.slice(0, 6).flatMap(preset => {
    const overrides = buildStagePoseJointOverrides(joints, preset);
    return overrides.length ? [{ preset, overrides }] : [];
  }) : [];
  return (
    <div className="scene-assistant__step-body" data-step="arrange">
      <section className="scene-assistant__status-card" data-active={placementActive || undefined}>
        <span className="scene-assistant__status-icon">
          {placementActive ? <Move3d size={20} aria-hidden /> : <Layers3 size={20} aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <p>{placementActive ? "배치 위치를 정하는 중" : `${objectCount}개 항목으로 장면 구성됨`}</p>
          <strong className={showObjectPicker ? "sr-only" : undefined}>
            {placementActive
              ? "화면에서 원하는 바닥이나 표면을 누르세요."
              : selectedCount > 0
                ? `${selectedCount}개 항목을 선택했어요.`
                : "화면의 물체를 눌러 바로 조정하세요."}
          </strong>
          {showObjectPicker && <StudioStageObjectPicker h={h} busy={movementLocked} />}
          {!placementActive && issue && <p role="status" className="leading-relaxed [word-break:keep-all]">
            {stageSelectionNotice(issue)}
          </p>}
        </div>
      </section>

      {actor && h.commitSharedCharacterTransform && (
        <StudioStageLinkedPlacement key={actor.elementId} h={h} actor={actor} busy={movementLocked} />
      )}
      {selectedCount > 0 ? (
        <section aria-labelledby="scene-assistant-transform-title">
          <div className="scene-assistant__section-title compact">
            <h4 id="scene-assistant-transform-title">선택 항목 조정</h4>
          </div>
          <div className="scene-assistant__action-grid three">
            {TRANSFORM_ACTIONS.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  aria-pressed={h.transformMode === action.id}
                  disabled={editBlocked}
                  onClick={() => h.setTransformMode(action.id)}
                >
                  <Icon size={18} aria-hidden /><span>{action.label}</span>
                </button>
              );
            })}
          </div>
          {h.nudgeSceneSelection && !placementActive && !issue && (
            <details className="mt-2 rounded-xl border border-line bg-card px-2">
              <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-fg focus-visible:outline-accent [word-break:keep-all]">
                {bt("조금씩 이동 · 10 cm / 15°", "Fine placement · 10 cm / 15°")}
              </summary>
              <StudioStageNudgeControls placement={placement} disabled={editBlocked} onNudge={h.nudgeSceneSelection} />
            </details>
          )}
        </section>
      ) : null}
      {selectedCount > 0 ? (
        <div className="scene-assistant__quick-actions">
          {!h.groundSelectionDisabledReason ? (
            <button type="button" disabled={editBlocked} onClick={h.groundSelectedEntity}>
              <Maximize2 size={15} aria-hidden /> 바닥에 놓기
            </button>
          ) : null}
          {!h.focusSelectionDisabledReason ? (
            <button type="button" disabled={movementLocked || placementActive} onClick={h.focusSelectedEntity}>
              <Focus size={15} aria-hidden /> 선택 항목 보기
            </button>
          ) : null}
          <button type="button" disabled={editBlocked} onClick={h.duplicateSelected}>
            <Copy size={15} aria-hidden /> 복제
          </button>
          <button className="danger" type="button" disabled={editBlocked} onClick={h.deleteSelected}>
            <Trash2 size={15} aria-hidden /> 삭제
          </button>
        </div>
      ) : null}

      {model && poses.length ? (
        <section aria-label="선택 캐릭터 빠른 연기 포즈" className="space-y-1.5">
          <div className="scene-assistant__section-title compact">
            <h4>선택 인물 빠른 포즈</h4>
            <span>배경 위에서 즉시 변경</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {poses.map(({ preset, overrides }) => (
              <button
                key={preset.id}
                type="button"
                disabled={editBlocked}
                onClick={() => {
                  if (editBlocked || !h.updateCustomModelPose) return;
                  const changed: unknown = h.updateCustomModelPose(model.id, stageBodyPosePatch(joints, overrides));
                  setUnchanged(changed === false ? model.id : null);
                }}
                className="min-h-11 rounded-lg border border-line bg-card px-2.5 py-1.5 text-left text-xs font-semibold text-fg transition-colors hover:border-accent/55 hover:bg-raised [word-break:keep-all]"
              >
                {preset.labelKo}
              </button>
            ))}
          </div>
          {unchanged === model.id ? <p role="status" className="text-xs text-fg-2 [word-break:keep-all]">
            포즈가 바뀌지 않았어요. 현재 자세와 잠금을 확인해 주세요.
          </p> : null}
        </section>
      ) : null}
      {!placementActive && model && h.updateCustomModelPose && (
        <StudioStageHandControls key={"hands:" + model.id} h={h} joints={joints} busy={editBlocked} collapsible />
      )}
      {!placementActive && model && onAddFurniture && h.commitStageHandProp && (
        <StudioStageGripTools key={"grip:" + model.id} actorId={model.id} h={h} busy={editBlocked} onAdd={onAddFurniture} />
      )}
      {!placementActive && (alignable || (dialoguePair?.cast.actors.length ?? 0) > 1) && (
        <section aria-label={bt("대화 배치", "Dialogue placement")}>
          {dialoguePair && <StudioStageDialoguePairPicker dialoguePair={dialoguePair} busy={movementLocked} arrange />}
          <StudioStageDialogueLayout key={JSON.stringify(dialoguePair?.keys ?? [])}
            h={h} pair={dialoguePair} disabled={movementLocked || !alignable} />
        </section>
      )}

      {!placementActive && dialoguePair && onAddFurniture && (
        <StudioStageSeatTools key={JSON.stringify(dialoguePair.keys ?? dialoguePair.cast.actors.map(actor => actor.key))}
          h={h} pair={dialoguePair} busy={movementLocked} onAdd={onAddFurniture} />
      )}
      {!placementActive && onAddFurniture && (
        <StudioStageTabletopTools h={h} busy={movementLocked} onAdd={onAddFurniture} />
      )}
      <section aria-labelledby="scene-assistant-add-title">
        <div className="scene-assistant__section-title compact">
          <h4 id="scene-assistant-add-title">장면에 더하기</h4>
          <span>필요한 것만 추가하세요</span>
        </div>
        <div className="scene-assistant__add-grid">
          <button type="button" onClick={() => onReturnToChoose("background")}>
            <Layers3 size={20} aria-hidden /><span><strong>배경 바꾸기</strong><small>장소 프리셋 선택</small></span>
          </button>
          <button type="button" onClick={() => onReturnToChoose("character")}>
            <CircleUserRound size={20} aria-hidden /><span><strong>인물·포즈</strong><small>캐릭터 소재 선택</small></span>
          </button>
          <button type="button" onClick={() => onReturnToChoose("props")}>
            <Cuboid size={20} aria-hidden /><span><strong>소품</strong><small>가구·물건 선택</small></span>
          </button>
        </div>
      </section>

      <details className="scene-assistant__details">
        <summary>간단한 도형 직접 추가</summary>
        <div className="scene-assistant__primitive-row">
          <button type="button" disabled={busy} onClick={() => h.addPrimitive("box")}>상자</button>
          <button type="button" disabled={busy} onClick={() => h.addPrimitive("cylinder")}>원기둥</button>
          <button type="button" disabled={busy} onClick={() => h.addPrimitive("plane")}>평면</button>
          <button type="button" disabled={busy} onClick={() => h.addPrimitive("sphere")}>구</button>
        </div>
      </details>
    </div>
  );
}
