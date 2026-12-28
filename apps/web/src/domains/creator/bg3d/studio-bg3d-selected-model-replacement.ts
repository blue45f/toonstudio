import { usesStudioBg3dSurfaceMaterialEditing } from "../contracts/studio-bg3d-material-dependencies";
import { stageLiveSelectionIssue } from "./studio-stage-selection";
import { parseStudioGeneric3dWorkflowMetadata } from "../workspace/generic-3d-workflow-metadata";
import { StudioBg3dModelPlacementAdmissionError } from "./studio-bg3d-model-placement-admission";
import { readStageRecastNames, readStageRecastRoot, type StageRecast, type StageRecastCache } from "./studio-stage-recast-target";
import { transferStageRecastExpression } from "./studio-stage-recast-expression";
import { planStudioBg3dSceneEntityRemoval } from "./studio-bg3d-scene-removal";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import type { StudioBg3dImportPlacements } from "./studio-bg3d-import-placement";
import type { StageSpawnSpec, StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { fitStudioStageBackdrop, type StudioStageSettingSky } from "./studio-stage-setting-backdrop";
import type { StageSettingFitCheck } from "./studio-stage-setting-fit";

interface ReplacementTarget {
  readonly instanceId: string;
  readonly modelId: string;
}

/** 첫 대상은 새 배경의 위치 기준이다. 원고나 첨부에는 교체 요청을 기록하지 않는다. */
export interface StudioStageReplacement extends ReplacementTarget {
  readonly targets: readonly ReplacementTarget[];
  readonly cast?: StageRecast;
  readonly assertSettingFit?: StageSettingFitCheck;
  readonly settingSky?: readonly [previous: StudioStageSettingSky, destination: StudioStageSettingSky];
  readonly isCurrent: (snapshot?: object) => boolean;
}

/** 절차 템플릿에는 모델 원본이나 단일 기준점이 없다. 제거할 도형은 정본에서 다시 확인한다. */
export interface StudioStageTemplateSwitch {
  readonly targets: readonly { readonly instanceId: string }[];
  readonly destination: { readonly hash: string; readonly byteSize: number };
  readonly imports: readonly StageSpawnSpec[];
  readonly isCurrent: (snapshot?: object) => boolean;
  readonly templateScene: (snapshot: object) => StudioBg3dModelImportActionsContext["physicsRuntimeSourceRef"]["current"] | null;
  readonly cast?: never;
  readonly assertSettingFit?: never;
}

export type StudioStageImportReplacement = StudioStageReplacement | StudioStageTemplateSwitch;

/** 목록을 읽은 시점의 인스턴스와 표시 정보가 일치하는지 다시 확인한다. */
export interface StudioStageSettingItem extends ReplacementTarget {
  readonly name: string;
  readonly ordinal: number;
  readonly position: readonly [number, number, number];
  readonly matches: (snapshot: object, model: object) => boolean;
}

interface Entity {
  readonly id: string;
  readonly parentId?: string | null;
  readonly linkedSourceId?: string;
}

interface Candidate extends Entity {
  readonly locked?: boolean;
  readonly visible?: boolean;
  readonly billboard?: unknown;
  readonly pose?: unknown;
  readonly morph?: unknown;
  readonly constraints?: unknown;
  readonly animation?: unknown;
  readonly componentRef?: unknown;
  readonly tags?: readonly string[];
  readonly materialSlots?: readonly unknown[];
  readonly skpInteractions?: unknown;
  readonly modelTexturePaint?: unknown;
  readonly materialOverride?: unknown;
}

type StageSnapshot = NonNullable<NonNullable<StudioStageSpawnerHostLike["physicsRuntimeSourceRef"]>["current"]>;

function protectedModel(item: Candidate, protectEdits: boolean) {
  return Boolean(item.locked || item.visible === false || item.parentId || item.linkedSourceId
    || item.billboard || item.pose || item.morph || item.constraints || item.animation
    || (protectEdits && (item.componentRef || item.tags?.length || item.materialSlots?.length
      || item.skpInteractions || item.modelTexturePaint || item.materialOverride)));
}

/** 장면과 문서 양쪽의 중복 ID, 연결 복제·부모, 저장 컷과 출력 범위의 참조를 한 번씩 확인한다. */
export function protectedStageReplacementIds(scene: StageSnapshot, protectEdits: boolean) {
  const blocked = new Set<string>();
  const seen = new Set<string>();
  const check = (item: Entity) => {
    if (seen.has(item.id)) blocked.add(item.id);
    seen.add(item.id);
    if (item.parentId) blocked.add(item.parentId);
    if (item.linkedSourceId) blocked.add(item.linkedSourceId);
  };
  for (const item of scene.primitives ?? []) check(item);
  for (const model of scene.customModels ?? []) {
    check(model);
    if (protectedModel(model, protectEdits)) blocked.add(model.id);
  }
  seen.clear();
  for (const node of scene.document?.nodes ?? []) {
    check(node);
    if (node.kind !== "model" || protectedModel(node, protectEdits)) blocked.add(node.id);
  }
  for (const id of scene.document?.output?.objectScope?.nodeIds ?? []) blocked.add(id);
  for (const shot of scene.document?.shots ?? []) {
    for (const item of shot.nodeVisibility ?? []) blocked.add(item.nodeId);
    for (const id of shot.output?.objectScope?.nodeIds ?? []) blocked.add(id);
  }
  return blocked;
}

function* settingCandidates(host: StudioStageSpawnerHostLike, scene: StageSnapshot) {
  const blocked = protectedStageReplacementIds(scene, true);
  for (const character of host.sharedCharacters ?? []) blocked.add(character.elementId);
  for (const [index, model] of (scene.customModels ?? []).entries()) {
    const { id, modelId, position } = model;
    const name = model.name?.trim();
    if (!id.trim() || blocked.has(id) || !name || !modelId || !modelId.trim()
      || host.genericModelClassifications?.get(modelId) !== "prop"
      || !position || position.length !== 3 || !position.every(Number.isFinite)) continue;
    yield { model, modelId, name, position, ordinal: index + 1 };
  }
}

/** 목록을 펼치기 전에는 첫 후보만 확인하고 변환 비교용 데이터는 만들지 않는다. */
export function hasStudioStageSettingItems(host: StudioStageSpawnerHostLike) {
  const scene = host.physicsRuntimeSourceRef?.current;
  return Boolean(scene?.document && !settingCandidates(host, scene).next().done);
}

/** 이름이나 원본 파일이 같아도 묶음을 추론하지 않는다. 사용자가 체크한 항목만 교체한다. */
export function readStudioStageSettingItems(host: StudioStageSpawnerHostLike): readonly StudioStageSettingItem[] {
  const scene = host.physicsRuntimeSourceRef?.current;
  if (!scene?.document) return [];
  return Array.from(settingCandidates(host, scene), ({ model, modelId, name, position, ordinal }) => {
    const transform = () => JSON.stringify([model.position, model.rotation, model.scale, model.name]);
    const initial = transform();
    return Object.freeze({
      instanceId: model.id, modelId, name, ordinal, position: [...position] as const,
      matches: (snapshot: object, current: object) => snapshot === scene && current === model && transform() === initial,
    });
  });
}

export function isStudioStageSettingCurrent(host: StudioStageSpawnerHostLike, items: readonly StudioStageSettingItem[]) {
  const scene = host.physicsRuntimeSourceRef?.current;
  if (!scene?.document || !items.length || new Set(items.map(item => item.instanceId)).size !== items.length) return false;
  const candidates = new Map(Array.from(settingCandidates(host, scene), item => [item.model.id, item] as const));
  return items.every(item => {
    const current = candidates.get(item.instanceId);
    return current && item.modelId === current.modelId && item.ordinal === current.ordinal
      && item.name === current.name && item.matches(scene, current.model);
  });
}

function selectedProp(host: StudioStageSpawnerHostLike, liveSelection: boolean) {
  const selected = liveSelection ? host.selectedIdsRef?.current ?? host.selectedIds : host.selectedIds ?? host.selectedIdsRef?.current;
  if (selected?.size !== 1) return null;
  const scene = host.physicsRuntimeSourceRef?.current;
  const models = scene?.customModels ?? host.getCustomModels?.() ?? host.customModels ?? [];
  const target = models.find(item => selected.has(item.id));
  if (!target?.id.trim() || !target.modelId || !target.modelId.trim() || host.genericModelClassifications?.get(target.modelId) !== "prop"
    || protectedStageReplacementIds({ ...scene, customModels: models }, false).has(target.id)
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
  host: StudioStageSpawnerHostLike, instanceId: string, setting?: readonly StudioStageSettingItem[],
): StudioStageReplacement | null {
  const scene = host.physicsRuntimeSourceRef?.current;
  if (setting !== undefined) {
    const anchor = setting[0];
    if (!anchor || anchor.instanceId !== instanceId || !isStudioStageSettingCurrent(host, setting)) return null;
    const items = [...setting];
    const selection = () => host.selectedIdsRef?.current ?? host.selectedIds;
    const previous = [...(selection() ?? [])];
    return {
      instanceId, modelId: anchor.modelId,
      targets: Object.freeze(items.map(item => Object.freeze({ instanceId: item.instanceId, modelId: item.modelId }))),
      isCurrent: snapshot => (snapshot === undefined || snapshot === scene)
        && (selection()?.size ?? 0) === previous.length && previous.every(id => selection()?.has(id))
        && isStudioStageSettingCurrent(host, items),
    };
  }
  const target = selectedProp(host, true);
  if (!scene || !target?.modelId || target.id !== instanceId) return null;
  const modelId = target.modelId;
  const transform = () => JSON.stringify([target.position, target.rotation, target.scale, target.name]);
  const initial = transform();
  return {
    instanceId, modelId, targets: [{ instanceId, modelId }],
    isCurrent: snapshot => (snapshot === undefined || snapshot === scene)
      && host.physicsRuntimeSourceRef?.current === scene && selectedProp(host, true) === target
      && target.id === instanceId && target.modelId === modelId && transform() === initial,
  };
}

type ImportContext = Pick<StudioBg3dModelImportActionsContext,
  "attachmentByStorageModelIdRef" | "storageModelIdByAttachmentIdRef" | "genericModelClassifications"
  | "physicsRuntimeSourceRef"> & Partial<Pick<StudioBg3dModelImportActionsContext,
    "captureInFlightRef" | "sceneRestoreAbortRef" | "destructiveMutationGuardRef">> & Partial<StageRecastCache>;

export function rejectStageRecast(): never {
  throw new StudioBg3dModelPlacementAdmissionError("cached-record-mismatch",
    "배역을 바꾸지 못했어요. 인물과 소품의 잠금, 재질 편집, 연결 상태를 확인해 주세요.");
}

function cannotRecast(item: Candidate) {
  return Boolean(item.locked || item.visible === false || item.parentId || item.linkedSourceId || item.billboard
    || item.constraints || item.animation || item.materialSlots?.length
    || item.skpInteractions || item.modelTexturePaint || item.materialOverride);
}

/** 예산 산정에만 출연자 한 명을 뺀다. 촬영 컷과 손 소품의 참조는 원래 ID를 계속 사용한다. */
function withoutCastForBudget(ctx: ImportContext, replacement: StudioStageReplacement, placements: StudioBg3dImportPlacements) {
  const scene = ctx.physicsRuntimeSourceRef.current;
  const { instanceId, modelId, targets, cast } = replacement;
  const requested = placements[0];
  const models = scene.customModels.filter(item => item.id === instanceId);
  const actor = models[0];
  const nodes = scene.document.nodes.filter(node => node.id === instanceId);
  const persisted = nodes[0];
  const attachment = ctx.attachmentByStorageModelIdRef.current.get(modelId);
  const root = attachment && readStageRecastRoot(ctx, modelId, attachment);
  const names = cast && readStageRecastNames(cast, root);
  if (!cast || !names || targets.length !== 1
    || placements.length !== 1 || requested?.classification !== "character"
    || requested.gripTarget || requested.additionalPlacements || requested.poseId !== "relaxed-stand"
    || models.length !== 1 || !actor || actor.modelId !== modelId || cannotRecast(actor) || actor.handGrip
    || !attachment || attachment.hash !== cast.sourceHash
    || (names.drawing && (actor.pose || actor.morph || scene.customModels.some(item => item.parentId === instanceId)))
    || (actor.morph && !transferStageRecastExpression(actor.morph, root, cast))
    || usesStudioBg3dSurfaceMaterialEditing(scene.document.materialEditing, actor, cast.sourceHash)
    || ctx.storageModelIdByAttachmentIdRef.current.get(attachment.id) !== modelId
    || ctx.genericModelClassifications.get(modelId) !== "character"
    || parseStudioGeneric3dWorkflowMetadata(attachment)?.classification !== "character"
    // 저장 노드에서는 원본 연결만 검사한다. 잠금·표시·부모는 마지막 저장 이후 바뀔 수 있다.
    || nodes.length > 1 || (persisted && (persisted.kind !== "model" || persisted.attachmentId !== attachment.id))) rejectStageRecast();
  const group = new Set([instanceId, ...scene.customModels.filter(item => item.parentId === instanceId).map(item => item.id)]);
  if (stageLiveSelectionIssue(scene, group)) rejectStageRecast();
  if (scene.primitives.some(item => item.id === instanceId || item.parentId === instanceId || item.linkedSourceId === instanceId)
    || scene.customModels.some(item => item.linkedSourceId === instanceId || item.parentId === instanceId
      && (!item.handGrip || item.locked || item.visible === false || item.linkedSourceId))
  ) rejectStageRecast();
  return { ...scene, customModels: scene.customModels.filter(item => item !== actor) };
}

function rejectReplacement(): never {
  throw new StudioBg3dModelPlacementAdmissionError("cached-record-mismatch",
    "선택한 배경이 바뀌었거나 다른 물체와 연결돼 있어요. 잠금과 연결을 확인하고 다시 골라 주세요.");
}

/** 실제 삭제 명령은 호출하지 않는다. 저장 원본·첨부·이력은 그대로 두고 교체 후 장면 예산만 계산한다. */
export function stageImportScene(
  ctx: ImportContext, replacement: StudioStageImportReplacement | undefined, placements: StudioBg3dImportPlacements,
  placementIsCurrent?: () => boolean,
  records?: readonly { readonly contentHash: string; readonly byteSize: number }[],
) {
  if (placementIsCurrent && !placementIsCurrent()) {
    throw new StudioBg3dModelPlacementAdmissionError("cached-record-mismatch",
      "장면이 바뀌었어요. 인물이나 가구의 새 위치를 확인한 뒤 다시 배치해 주세요.");
  }
  const scene = ctx.physicsRuntimeSourceRef.current;
  if (!replacement) return scene;
  if ("templateScene" in replacement) {
    const planned = replacement.imports;
    if (placementIsCurrent || placements[0]?.classification !== "prop" || ctx.captureInFlightRef?.current !== false
      || records && (records[0]?.contentHash !== replacement.destination.hash || records[0].byteSize !== replacement.destination.byteSize)
      || planned.length !== placements.length || records && records.length !== planned.length
      || planned.some(({ entry, positionOffset, rotationYRadians, poseId }, index) => {
        const item = placements[index], record = records?.[index];
        const actor = entry.kind !== "stage-prop";
        return !item || item.classification !== (actor ? "character" : "prop")
          || item.heightMeters !== (entry.defaultHeightMeters ?? entry.furnitureHeightMeters)
          || !Number.isFinite(rotationYRadians) || item.rotationYRadians !== rotationYRadians
          || !positionOffset || !Array.isArray(item.position) || item.position.length !== 3
          || positionOffset.some((value, i) => !Number.isFinite(value) || item.position?.[i] !== value)
          || item.poseId !== (actor ? poseId ?? "relaxed-stand" : undefined) || (item.relaxedPose ?? false) !== actor
          || item.source || item.guestGazeTarget || item.frameFirstActor || item.mutualGaze || item.relaxedHands
          || item.gripTarget || item.additionalPlacements || item.stageLayout || item.yawOffsetRadians !== undefined
          || records && (record?.contentHash !== "sha256:" + entry.sha256 || record.byteSize !== entry.byteLength);
      })
      || ctx.sceneRestoreAbortRef?.current !== null || ctx.destructiveMutationGuardRef?.current.blocksClose !== false) rejectReplacement();
    return replacement.templateScene(scene) ?? rejectReplacement();
  }
  const { targets } = replacement;
  const ids = new Set(targets.map(target => target.instanceId));
  if (!replacement.isCurrent(scene) || ctx.captureInFlightRef?.current !== false || ctx.sceneRestoreAbortRef?.current !== null
    || ctx.destructiveMutationGuardRef?.current.blocksClose !== false || !placements.length
    || targets[0]?.instanceId !== replacement.instanceId || targets[0]?.modelId !== replacement.modelId
    || ids.size !== targets.length) {
    if (replacement.cast) rejectStageRecast();
    rejectReplacement();
  }
  if (replacement.cast) {
    if (placementIsCurrent) rejectStageRecast();
    return withoutCastForBudget(ctx, replacement, placements);
  }
  if (placements.some(item => item?.classification !== "prop" || item.poseId)) rejectReplacement();

  const { document } = scene;
  const blocked = protectedStageReplacementIds(scene, targets.length > 1);
  const models = new Map(scene.customModels.map(model => [model.id, model]));
  const nodes = new Map(document.nodes.map(node => [node.id, node]));
  for (const { instanceId, modelId } of targets) {
    const node = nodes.get(instanceId);
    const attachment = ctx.attachmentByStorageModelIdRef.current.get(modelId);
    if (blocked.has(instanceId) || models.get(instanceId)?.modelId !== modelId || !attachment
      || ctx.genericModelClassifications?.get(modelId) !== "prop"
      || ctx.storageModelIdByAttachmentIdRef.current.get(attachment.id) !== modelId
      || parseStudioGeneric3dWorkflowMetadata(attachment)?.classification !== "prop"
      || (node && (node.kind !== "model" || node.attachmentId !== attachment.id))) rejectReplacement();
  }

  const plan = planStudioBg3dSceneEntityRemoval({ snapshot: scene, entityIds: ids });
  if (!plan.ok || plan.detachedEntityIds.size
    || plan.snapshot.primitives.length !== scene.primitives.length
    || plan.snapshot.customModels.length !== scene.customModels.length - ids.size
    || (plan.snapshot.document.materialEditing?.definitions.length ?? 0) !== (document.materialEditing?.definitions.length ?? 0)) {
    rejectReplacement();
  }
  const sky = replacement.settingSky;
  if (!sky || !replacement.assertSettingFit) return plan.snapshot;
  const background = fitStudioStageBackdrop(document, sky[0], sky[1]);
  if (background === document.background) return plan.snapshot;
  return { ...plan.snapshot, document: { ...plan.snapshot.document, background } };
}
