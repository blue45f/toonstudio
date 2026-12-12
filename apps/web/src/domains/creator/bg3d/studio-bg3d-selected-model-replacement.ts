import { parseStudioGeneric3dWorkflowMetadata } from "../studio-generic-3d-workflow-metadata";
import { StudioBg3dModelPlacementAdmissionError } from "./studio-bg3d-model-placement-admission";
import { planStudioBg3dSceneEntityRemoval } from "./studio-bg3d-scene-removal";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import type { StudioBg3dImportPlacements } from "./studio-bg3d-import-placement";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";

/** 선택한 인스턴스의 이번 요청에만 유효하다. 첨부나 원고에 저장하지 않는다. */
export interface StudioStageReplacement {
  readonly instanceId: string;
  readonly modelId: string;
  readonly isCurrent: (snapshot?: object) => boolean;
}

interface Entity {
  readonly id: string;
  readonly parentId?: string | null;
  readonly linkedSourceId?: string;
}

interface Candidate extends Entity {
  readonly modelId?: string;
  readonly locked?: boolean;
  readonly visible?: boolean;
  readonly billboard?: unknown;
  readonly pose?: unknown;
  readonly morph?: unknown;
  readonly constraints?: unknown;
  readonly animation?: unknown;
}

function independentProp(
  target: Candidate, models: readonly Entity[], primitives: readonly Entity[],
  classifications?: ReadonlyMap<string, string>,
) {
  if (!target.id.trim() || !target.modelId?.trim() || classifications?.get(target.modelId) !== "prop"
    || target.locked || target.visible === false || target.parentId || target.linkedSourceId
    || target.billboard || target.pose || target.morph || target.constraints || target.animation) return false;
  return ![...models, ...primitives].some(item =>
    (item.id === target.id && item !== target) || item.parentId === target.id || item.linkedSourceId === target.id);
}

function selectedProp(host: StudioStageSpawnerHostLike, liveSelection: boolean) {
  const selected = liveSelection ? host.selectedIdsRef?.current ?? host.selectedIds : host.selectedIds ?? host.selectedIdsRef?.current;
  if (selected?.size !== 1) return null;
  const scene = host.physicsRuntimeSourceRef?.current;
  const models = scene?.customModels ?? host.getCustomModels?.() ?? host.customModels ?? [];
  const target = models.find(item => selected.has(item.id));
  if (!target || !independentProp(target, models, scene?.primitives ?? [], host.genericModelClassifications)
    || host.sharedCharacters?.some(item => item.elementId === target.id)) return null;
  return target;
}

export function readStudioStageReplacementTarget(host: StudioStageSpawnerHostLike): {
  readonly id: string; readonly name: string;
} | null {
  const target = selectedProp(host, false);
  return target ? { id: target.id, name: target.name?.trim() ?? "" } : null;
}

/** 파일을 받기 전 선택과 정본을 고정한다. 같은 ID로 되돌린 뒤에도 요청을 되살리지 않는다. */
export function captureStudioStageReplacement(
  host: StudioStageSpawnerHostLike, instanceId: string,
): StudioStageReplacement | null {
  const scene = host.physicsRuntimeSourceRef?.current;
  const target = selectedProp(host, true);
  if (!scene || !target?.modelId || target.id !== instanceId) return null;
  const modelId = target.modelId;
  const transform = () => JSON.stringify([target.position, target.rotation, target.scale, target.name]);
  const initial = transform();
  return {
    instanceId, modelId,
    isCurrent: snapshot => (snapshot === undefined || snapshot === scene)
      && host.physicsRuntimeSourceRef?.current === scene && selectedProp(host, true) === target
      && target.id === instanceId && target.modelId === modelId && transform() === initial,
  };
}

type ImportContext = Pick<StudioBg3dModelImportActionsContext,
  "attachmentByStorageModelIdRef" | "storageModelIdByAttachmentIdRef" | "genericModelClassifications"
  | "physicsRuntimeSourceRef"> & Partial<Pick<StudioBg3dModelImportActionsContext,
    "captureInFlightRef" | "sceneRestoreAbortRef" | "destructiveMutationGuardRef">>;

function rejectReplacement(): never {
  throw new StudioBg3dModelPlacementAdmissionError("cached-record-mismatch",
    "선택한 배경이 바뀌었거나 다른 물체와 연결돼 있어요. 잠금이 풀린 배경 하나를 다시 선택해 주세요.");
}

/** 실제 삭제 명령은 호출하지 않는다. 저장 원본·첨부·이력은 그대로 두고 교체 후 장면 예산만 계산한다. */
export function stageImportScene(
  ctx: ImportContext, replacement: StudioStageReplacement | undefined, placements: StudioBg3dImportPlacements,
) {
  const scene = ctx.physicsRuntimeSourceRef.current;
  if (!replacement) return scene;
  const { instanceId, modelId } = replacement;
  if (!replacement.isCurrent(scene) || ctx.captureInFlightRef?.current !== false || ctx.sceneRestoreAbortRef?.current !== null
    || ctx.destructiveMutationGuardRef?.current.blocksClose !== false || !placements.length
    || placements.some(item => item?.classification !== "prop" || item.poseId)) rejectReplacement();

  const target = scene.customModels.find(model => model.id === instanceId);
  const attachment = ctx.attachmentByStorageModelIdRef.current.get(modelId);
  if (!target || target.modelId !== modelId || !attachment
    || ctx.storageModelIdByAttachmentIdRef.current.get(attachment.id) !== modelId
    || parseStudioGeneric3dWorkflowMetadata(attachment)?.classification !== "prop"
    || !independentProp(target, scene.customModels, scene.primitives, ctx.genericModelClassifications)) rejectReplacement();

  const { document } = scene;
  if (document.nodes.some(node => node.parentId === instanceId || node.linkedSourceId === instanceId
    || (node.id === instanceId && (node.kind !== "model" || node.attachmentId !== attachment.id
      || node.locked || node.parentId || node.linkedSourceId)))
    || document.shots?.some(shot => shot.nodeVisibility?.some(item => item.nodeId === instanceId))) rejectReplacement();

  const plan = planStudioBg3dSceneEntityRemoval({ snapshot: scene, entityIds: new Set([instanceId]) });
  if (!plan.ok || plan.detachedEntityIds.size
    || plan.snapshot.customModels.length !== scene.customModels.length - 1
    || (plan.snapshot.document.materialEditing?.definitions.length ?? 0) !== (document.materialEditing?.definitions.length ?? 0)) {
    rejectReplacement();
  }
  return plan.snapshot;
}
