"use no memo";
import { CircleUserRound, Copy, Cuboid, Focus, Layers3, Maximize2, Move3d, Rotate3d, Scaling, Trash2 } from "lucide-react";

import { useState, type ReactNode } from "react";
import { StudioStageDialoguePairPicker } from "./StudioStageDialoguePairPicker";
import type { StageDialoguePair } from "./useStageDialoguePair";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioStageDialogueLayout } from "./StudioStageDialogueLayout";
import { StudioStageCharacterEdit } from "./StudioStageCharacterEdit";
import { StudioStageFloorPlacement } from "./StudioStageFloorPlacement";
import { stageFloorActorSelection } from "./studio-stage-floor-contact";
import type { StageFloorViewport } from "./studio-stage-floor-frame";
import { StudioStageLinkedPlacement } from "./StudioStageLinkedPlacement";
import { StudioStageTabletopTools } from "./StudioStageTabletopTools";
import { StudioStageFaceControls } from "./StudioStageFaceControls";
import { reloadingStageBodyKey } from "./studio-stage-body-target";
import { StudioStageBodyControls } from "./StudioStageBodyControls";
import { StudioStageHandControls } from "./StudioStageHandControls";
import { StudioStageGripTools } from "./StudioStageGripTools";
import { isStagePoseTarget, readStageHeldProps } from "./studio-stage-grip-occupancy";
import { StudioStageSeatTools, type AddStageFurniture } from "./StudioStageSeatTools";
import { StudioStageActorSteps, StudioStageNudgeControls } from "./StudioStageNudgeControls";
import { stageHeldPropNudgeIssue, stageSelectionIssue, stageSelectionNotice } from "./studio-stage-selection";
import { readStageObjectChoices } from "./studio-stage-object-choices";
import { StudioStagePropTemplates } from "./StudioStagePropTemplates";
import { StudioStageObjectPicker } from "./StudioStageObjectPicker";
import { applyStageActingPose, editableStageCharacter } from "./studio-stage-character-controls";
import { canArrangeStudioStageCharacters, type StageSpawnSpec } from "./studio-stage-actor-spawner";
import { STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS, type StudioBg3dAssistantGoal } from "./studio-bg3d-scene-assistant";
import { StageActorDetailTools } from "./StudioStageActorDetailView";
import { type StageActorDetailView } from "./useStageActorDetailView";
import { createStageModelResolver, stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { chooseStageAssetProfile } from "./studio-stage-asset-profile";
import { useStageToolAnchor } from "./useStageToolAnchor";
import { useStageHandSelection } from "./useStageHandSelection";
import { StudioStageRecastPicker } from "./StudioStageRecastPicker";
import { StudioStageMotionPosePicker } from "./StudioStageMotionPosePicker";
import { StudioStageActingPoses } from "./StudioStageActingPoses";
import { useStageActingPoses } from "./useStageActingPoses";

import type { StudioBg3dSceneAssistantHost } from "./StudioBg3dSceneAssistantWorkspace";

const TRANSFORM_ACTIONS = Object.freeze([
  { id: "translate", label: STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS.translate, english: "Move", icon: Move3d },
  { id: "rotate", label: STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS.rotate, english: "Rotate", icon: Rotate3d },
  { id: "scale", label: STUDIO_BG3D_ASSISTANT_TRANSFORM_LABELS.scale, english: "Scale", icon: Scaling },
] as const);

interface SceneAssistantArrangeStepProps {
  readonly h: StudioBg3dSceneAssistantHost;
  readonly dialoguePair?: StageDialoguePair;
  readonly detail?: StageActorDetailView;
  readonly shotIntents?: ReactNode;
  readonly floor?: StageFloorViewport;
  readonly selectedCount: number;
  readonly objectCount: number;
  readonly placementActive: boolean;
  readonly busy: boolean;
  readonly onExpressionChange?: () => void;
  readonly onFocusSelection?: (trigger: HTMLButtonElement) => void;
  readonly onFrameAll?: () => void;
  readonly onRecast?: (models: readonly StageSpawnSpec[]) => void;
  readonly onAddFurniture?: AddStageFurniture;
  readonly onReturnToChoose: (goal: StudioBg3dAssistantGoal) => void;
}

/** 장면 도우미 2단계: 선택한 오브젝트·캐릭터 위치·방향·크기·빠른 연기 포즈 조정. */
export function SceneAssistantArrangeStep({
  h,
  dialoguePair,
  shotIntents,
  detail,
  floor,
  selectedCount,
  objectCount,
  placementActive,
  busy,
  onExpressionChange,
  onFocusSelection,
  onFrameAll,
  onRecast,
  onAddFurniture,
  onReturnToChoose,
}: SceneAssistantArrangeStepProps) {
  const bt = useBilingual("SceneAssistantArrangeStep");
  const pickerText = useBilingual("StudioStageObjectPicker");
  const poseAnchor = useStageToolAnchor("pose");
  const [unchanged, setUnchanged] = useState<string | null>(null);
  const joints = h.selectedModelJoints ?? [];
  const canPickCast = Boolean(h.sharedCharacters?.length && h.setSelectedSharedCharacterElementId && h.setSelectedIds);
  const showObjectPicker = !placementActive && (canPickCast || Boolean(h.selectSceneEntity
    && (h.customModels?.length || h.primitives?.length)));
  const choices = showObjectPicker ? readStageObjectChoices(h, pickerText) : undefined;
  const actor = !placementActive && !selectedCount ? h.effectiveSelectedSharedCharacter : null;
  const movementLocked = busy || Boolean(h.physicsInteractionLocked || h.immersiveSceneActive || h.isTransforming);
  const nodes = [...(h.customModels ?? []), ...(h.primitives ?? [])];
  const issue = stageSelectionIssue(nodes, h.selectedIds, h.effectivelyVisibleLayerIds);
  const nudgeIssue = stageHeldPropNudgeIssue(h.customModels, h.selectedIds);
  const editBlocked = movementLocked || placementActive || Boolean(issue || h.frozenCut);
  const carrying = selectedCount > 1 ? stageFloorActorSelection(h, h.customModels, h.selectedIds) : null;
  const subject = selectedCount === 1 ? nodes.find(node => h.selectedIds?.has(node.id)) : carrying?.actor;
  const placement = subject?.position && subject.rotation && !subject.parentId
    ? { position: subject.position, rotationY: subject.rotation[1] } : undefined;
  const current = choices?.nodes.filter(node => node.active) ?? [];
  const showSelection = issue !== "hidden" && issue !== "stale" && !placementActive;
  const names = showSelection && current.length === selectedCount ? current.map(node => node.name) : [];
  const singleName = selectedCount === 1 && showSelection ? names[0] ?? subject?.name?.trim() : undefined;
  const editTitle = singleName
    ? bt("{name} 조정", "Adjust {name}").replace("{name}", () => singleName)
    : selectedCount > 1 ? bt("{n}개 함께 조정", "Adjust {n} together").replace("{n}", String(selectedCount))
      : bt("선택 항목 조정", "Adjust selection");
  // 부모가 있는 소품의 로컬 좌표를 장면 가로·깊이로 표시하지 않는다.
  const position = !showSelection ? undefined : actor && actor.elementId === h.effectiveSelectedSharedCharacterElementId
    ? actor.stageTransform.position : selectedCount === 1 && !subject?.parentId ? subject?.position : undefined;
  const floorControl = floor && !placementActive ? <StudioStageFloorPlacement h={h} busy={movementLocked} viewport={floor} /> : null;
  const alignable = canArrangeStudioStageCharacters(h, dialoguePair?.cast);
  const model = selectedCount === 1 ? editableStageCharacter(h) : null;
  const stepActor = carrying?.actor ?? (placement ? model : null);
  // 물체 잠금은 자세와 배치 변경에만 적용한다. 카메라로 살펴볼 때는 보이는 배역을 유지한다.
  const framed = model ?? (issue === "locked" && subject && h.selectedCustomModel?.id === subject.id
    && !h.selectedPrimitive && subject.visible !== false ? h.selectedCustomModel : null);
  const hash = framed && createStageModelResolver(h)(framed).contentHash;
  const bodyPanelKey = model && h.commitStageBodyProportions && stageWebtoonActorForHash(hash) && isStagePoseTarget(h, model)
    ? "body:" + model.id + ":" + model.modelId : selectedCount === 1 ? reloadingStageBodyKey(h) : null;
  const handSelection = useStageHandSelection(h, framed, hash);
  const canFrameActor = !placementActive && issue !== "hidden" && issue !== "stale"
    && h.updateCameraLens && h.viewportApiRef && stageWebtoonActorForHash(hash);
  const linkedDetail = actor && h.viewportApiRef && h.updateCameraLens && actor.elementId === h.effectiveSelectedSharedCharacterElementId
    && h.sharedCharacterStatuses?.[actor.runtimeKey] === "ready" && h.includeSharedCharactersInCapture !== false
    && h.sharedCharacterCaptureElementIds?.includes(actor.elementId) && !actor.compatibility?.previewOmissions.length;
  const poses = useStageActingPoses(joints, !!model && !!h.updateCustomModelPose);
  return (
    <div className="scene-assistant__step-body" data-step="arrange">
      {choices ? (
        <section data-stage-placement-card aria-label={bt("장면 선택과 위치", "Scene selection and position")}
          className="grid min-w-0 grid-cols-1 gap-1.5 rounded-xl border border-line bg-card p-1.5 [word-break:keep-all] [overflow-wrap:anywhere]">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 px-1 text-xs font-semibold text-fg-2">
            <span className="inline-flex items-center gap-1"><Layers3 size={14} aria-hidden />
              {bt("항목 {n}개", "{n} objects").replace("{n}", String(objectCount))}
            </span>
            {choices.nodes.length > 1 && h.updateCameraLens && h.viewportApiRef && onFrameAll && (
              <button type="button" onClick={onFrameAll}
                disabled={movementLocked || h.cameraFrameLocked || h.frozenCut || Boolean(detail?.restore)}
                aria-label={bt("장면 전체 보기", "Fit entire scene")}
                title={h.cameraFrameLocked ? bt("구도 고정을 먼저 풀어 주세요.", "Unlock framing first.")
                  : bt("현재 각도에서 보이는 모든 항목을 한 화면에 담아요.", "Fit all visible objects at the current angle.")}
                className="inline-flex min-h-11 min-w-11 shrink-0 items-center gap-1 rounded-lg border border-line bg-panel px-2 text-fg hover:bg-raised focus-visible:outline-accent disabled:opacity-50">
                <Maximize2 size={14} aria-hidden />{bt("전체 보기", "Fit all")}
              </button>
            )}
            {position?.every(Number.isFinite) && (
              <span data-stage-selection-position className="flex flex-wrap gap-x-2 tabular-nums text-fg">
                <span>{bt("가로", "Across")} {Math.round(position[0] * 100)} cm</span>
                <span>{bt("깊이", "Depth")} {Math.round(position[2] * 100)} cm</span>
              </span>
            )}
          </div>
          <StudioStageObjectPicker h={h} busy={movementLocked} choices={choices}>{floorControl}</StudioStageObjectPicker>
          {issue && <p role="status" className="px-1 text-xs leading-relaxed text-fg">{stageSelectionNotice(issue)}</p>}
        </section>
      ) : (
        <>
          <section className="scene-assistant__status-card" data-active={placementActive || undefined}>
            <span className="scene-assistant__status-icon">
              {placementActive ? <Move3d size={20} aria-hidden /> : <Layers3 size={20} aria-hidden />}
            </span>
            <div className="min-w-0 flex-1">
              <p>{placementActive ? "배치 위치를 정하는 중" : `${objectCount}개 항목으로 장면 구성됨`}</p>
              <strong>{placementActive
                ? "화면에서 원하는 바닥이나 표면을 누르세요."
                : selectedCount > 0 ? `${selectedCount}개 항목을 선택했어요.` : "화면의 물체를 눌러 바로 조정하세요."}</strong>
              {!placementActive && issue && <p role="status" className="leading-relaxed [word-break:keep-all]">
                {stageSelectionNotice(issue)}
              </p>}
            </div>
          </section>
          {floorControl}
        </>
      )}
      {!placementActive && <StudioStagePropTemplates h={h} busy={movementLocked} />}
      {actor && h.commitSharedCharacterTransform && (
        <StudioStageLinkedPlacement key={actor.elementId} h={h} actor={actor} busy={movementLocked}
          selectedName={current.find(node => "linkedId" in node && node.linkedId === actor.elementId)?.name} />
      )}
      {detail && linkedDetail && actor && (
        <StageActorDetailTools key={"detail:" + actor.runtimeKey} detail={detail} locked={Boolean(h.cameraFrameLocked)} />
      )}
      {actor && <StudioStageCharacterEdit key={actor.runtimeKey} actor={actor} busy={movementLocked} />}
      {onRecast && model && hash && !placementActive && (
        <StudioStageRecastPicker h={h} onExpressionChange={onExpressionChange}
          currentHash={hash} instanceId={model.id} disabled={editBlocked}
          profile={chooseStageAssetProfile(h)} onSpawn={onRecast} />
      )}
      {detail && canFrameActor && framed && (
        <StageActorDetailTools key={framed.id + ":" + hash} detail={detail} locked={Boolean(h.cameraFrameLocked)}
          handSelection={handSelection} />
      )}
      {selectedCount > 0 ? (
        <section aria-labelledby="scene-assistant-transform-title">
          <div className="scene-assistant__section-title compact">
            <h4 data-stage-transform-target id="scene-assistant-transform-title"
              className="min-w-0 [word-break:keep-all] [overflow-wrap:anywhere]">{editTitle}
              {names.length > 1 && <span className="ml-2 text-xs font-medium text-fg-2">{names.slice(0, 2).join(" · ")}
                {names.length > 2 && bt(" 외 {n}개", " and {n} more").replace("{n}", String(names.length - 2))}
              </span>}
            </h4>
          </div>
          <div className="scene-assistant__action-grid three">
            {TRANSFORM_ACTIONS.map((action) => {
              const Icon = action.icon;
              return (
                <button
                  key={action.id}
                  type="button"
                  className={detail && canFrameActor ? "max-sm:min-h-15!" : undefined}
                  aria-pressed={h.transformMode === action.id}
                  disabled={editBlocked}
                  onClick={() => h.setTransformMode(action.id)}
                >
                  <Icon size={18} aria-hidden /><span>{bt(action.label, action.english)}</span>
                </button>
              );
            })}
          </div>
          {h.nudgeSceneSelection && !placementActive && !issue && (
            <details className="mt-2 rounded-xl border border-line bg-card px-2">
              <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-fg focus-visible:outline-accent [word-break:keep-all]">
                {bt("조금씩 이동 · 10 cm / 15°", "Fine placement · 10 cm / 15°")}
              </summary>
              {nudgeIssue && <p role="status" className="pb-2 text-xs leading-relaxed text-fg [word-break:keep-all]">
                {stageSelectionNotice(nudgeIssue)}
              </p>}
              {stepActor ? (
                <StudioStageActorSteps key={stepActor.id} h={h} placement={placement} busy={editBlocked || Boolean(nudgeIssue || carrying?.blocked)} />
              ) : (
                <StudioStageNudgeControls placement={placement} disabled={editBlocked || Boolean(nudgeIssue)} onNudge={h.nudgeSceneSelection} />
              )}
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
          {!(detail && canFrameActor) && !h.focusSelectionDisabledReason ? (
            <button type="button" disabled={movementLocked || placementActive}
              onClick={event => onFocusSelection ? onFocusSelection(event.currentTarget) : h.focusSelectedEntity()}>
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

      {shotIntents}
      {model && poses.length ? (
        <section {...poseAnchor} tabIndex={-1} aria-label="선택 캐릭터 빠른 연기 포즈" className="space-y-1.5">
          <div className="scene-assistant__section-title compact">
            <h4>선택 인물 빠른 포즈</h4>
            <span>배경 위에서 즉시 변경</span>
          </div>
          <StudioStageActingPoses
            actor={model}
            hash={hash}
            models={h.customModels}
            choices={poses}
            disabled={editBlocked}
            onApply={(preset, overrides) => {
              if (editBlocked) return;
              const changed = applyStageActingPose(h, model.id, preset, overrides);
              setUnchanged(changed ? null : model.id);
            }}
          />
          <StudioStageMotionPosePicker h={h} busy={editBlocked} />
          {unchanged === model.id ? <p role="status" className="text-xs text-fg-2 [word-break:keep-all]">
            포즈가 바뀌지 않았어요. 현재 자세와 잠금을 확인해 주세요.
          </p> : null}
        </section>
      ) : null}
      {!placementActive && model && h.selectedModelMorphTargets?.length ? (
        <StudioStageFaceControls key={"face:" + model.id + ":" + model.modelId} h={h} busy={editBlocked}
          hash={hash} targets={h.selectedModelMorphTargets} onChange={onExpressionChange} />
      ) : null}
      {!placementActive && model && h.updateCustomModelPose && (
        <StudioStageHandControls key={"hands:" + model.id} h={h} joints={joints}
          held={readStageHeldProps(h, model.id)} handSelection={handSelection} busy={editBlocked} collapsible />
      )}
      {!placementActive && bodyPanelKey && (
          <details key={bodyPanelKey} data-testid="stage-body-disclosure"
            className="min-w-0 rounded-xl border border-line bg-card px-2 open:pb-2">
            <summary className="min-h-11 cursor-pointer py-3 text-xs font-semibold text-fg focus-visible:outline-accent [word-break:keep-all]">
              {bt("체형과 키", "Body & height")}
            </summary>
            <StudioStageBodyControls h={h} busy={editBlocked} />
          </details>
        )}
      {!placementActive && model && onAddFurniture && h.commitStageHandProp && (
        <StudioStageGripTools key={"grip:" + model.id} actorId={model.id} h={h} busy={editBlocked}
          handSelection={handSelection} onAdd={onAddFurniture} />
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
