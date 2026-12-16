// Template organization is not needed to paint the first BG3D editor frame. Keep the heavier
// arrangement/reset/delete planners behind the organizer action boundary so opening BG3D does not
// pay for them before the artist uses the Templates tab.
import type { BgPrimitive } from "../studio-background-3d-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgSceneTemplate } from "../workspace/background-3d-scene-templates";
import type { StudioBg3dEditorHostBag, StudioBg3dTemplateOrganizerHost } from "./studio-bg3d-editor-host-bag";
import type { StudioBg3dTemplateInstance } from "./studio-bg3d-template-instance";
import type { Bg3dTemplateLibraryEntry } from "./studio-bg3d-template-library-loader";
import {
  planStudioBg3dTemplateInstanceArrangement,
  planStudioBg3dTemplateInstanceReset,
  type StudioBg3dTemplateArrangePlan,
  type StudioBg3dTemplateResetPlan,
  type StudioBg3dTemplateResetUpdate,
  type StudioBg3dTemplateRuntimeEntity,
  type StudioBg3dTemplateSourceNodeLayout,
  type StudioBg3dTemplateWorldBounds,
} from "./studio-bg3d-template-organizer-plans";

export type StudioBg3dTemplateOrganizerCommand =
  | "arrange-one"
  | "arrange-all"
  | "reset-one"
  | "reset-all"
  | "delete-one"
  | "delete-all";

export interface StudioBg3dTemplateOrganizerCommandRequest {
  readonly command: StudioBg3dTemplateOrganizerCommand;
  readonly targetInstanceIds: readonly string[];
  /** Complete, sorted membership at the confirmation/click boundary. */
  readonly membershipInstanceIds: readonly string[];
  /** Exact modal-session ticket; object identity, not only its numeric epoch, is authoritative. */
  readonly session: object;
  /** Incremented after every committed primitives/models/document transition. */
  readonly sceneEpoch: number;
}

const STALE_ORGANIZER_COMMAND_MESSAGE =
  "장면 또는 템플릿 구성이 변경되어 정리 작업을 취소했어요. 현재 상태를 확인한 뒤 다시 시도해 주세요.";

function isCatalogTemplateSource(
  instance: StudioBg3dTemplateInstance,
  source: BgSceneTemplate | Bg3dTemplateLibraryEntry,
): source is BgSceneTemplate {
  return instance.sourceKind === "catalog" && "placements" in source;
}

function sameStringList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function currentMembershipInstanceIds(h: StudioBg3dTemplateOrganizerHost): readonly string[] {
  const instances = h.templateInstances ?? [];
  return instances.map((instance) => instance.id).sort();
}

function requestOwnsCurrentSession(
  h: StudioBg3dTemplateOrganizerHost,
  request: StudioBg3dTemplateOrganizerCommandRequest,
): boolean {
  const currentSession = h.modalAssetSessionRef?.current;
  return currentSession === request.session &&
    currentSession !== null &&
    h.isModalAssetSessionCurrent?.(currentSession) === true;
}

function requestMatchesCurrentScene(
  h: StudioBg3dTemplateOrganizerHost,
  request: StudioBg3dTemplateOrganizerCommandRequest,
): boolean {
  return h.ltInsertSceneEpochRef?.current === request.sceneEpoch &&
    sameStringList(currentMembershipInstanceIds(h), request.membershipInstanceIds);
}

function resolveInstances(
  h: StudioBg3dTemplateOrganizerHost,
  targetInstanceIds: readonly string[],
): readonly StudioBg3dTemplateInstance[] | null {
  const instances = h.templateInstances ?? [];
  const instanceById = new Map(instances.map((instance) => [instance.id, instance] as const));
  const resolved: StudioBg3dTemplateInstance[] = [];
  for (const id of targetInstanceIds) {
    const match = instanceById.get(id);
    if (!match) return null;
    resolved.push(match);
  }
  return resolved;
}

function arrangementFailureMessage(reason: string): string {
  switch (reason) {
    case "locked-node":
      return "잠긴 템플릿 객체가 있어 정돈하지 않았어요. 잠금을 먼저 해제해 주세요.";
    case "external-parent":
      return "템플릿 최상위 객체가 다른 그룹에 연결되어 있어 정돈하지 않았어요.";
    case "cyclic-hierarchy":
      return "템플릿 내부 그룹 구조에 순환이 있어 정돈하지 않았어요.";
    case "missing-bounds":
    case "invalid-bounds":
      return "템플릿 지오메트리를 준비하는 중이에요. 장면이 표시된 뒤 다시 시도해 주세요.";
    case "duplicate-ordinal":
      return "템플릿 묶음 식별자가 충돌해 정돈하지 않았어요.";
    default:
      return "템플릿 배치를 정돈할 수 없어요.";
  }
}

function arrange(h: StudioBg3dTemplateOrganizerHost, instances: readonly StudioBg3dTemplateInstance[]): void {
  const boundsByNodeId = new Map<string, StudioBg3dTemplateWorldBounds>();
  for (const instance of instances) {
    for (const node of instance.nodes) {
      const bounds = h.readStudioBg3dTemplateNodeWorldBounds(node.id);
      if (bounds) boundsByNodeId.set(node.id, bounds);
    }
  }
  const plan: StudioBg3dTemplateArrangePlan = planStudioBg3dTemplateInstanceArrangement({
    instances,
    boundsByNodeId,
    gapMeters: 1,
  });
  if (!plan.ok) {
    h.setError(arrangementFailureMessage(plan.reason));
    return;
  }
  const live = h.physicsRuntimeSourceRef.current;
  const translationById = new Map<string, readonly [number, number, number]>(
    plan.translations.map((translation) => [translation.nodeId, translation.delta]),
  );
  const translateEntity = <T extends BgPrimitive | BgCustomModelInstance>(entity: T): T => {
    const delta = translationById.get(entity.id);
    if (!delta) return entity;
    return {
      ...entity,
      position: [
        entity.position[0] + delta[0],
        entity.position[1] + delta[1],
        entity.position[2] + delta[2],
      ],
    };
  };
  const nextPrimitives = live.primitives.map(translateEntity);
  const nextCustomModels = live.customModels.map(translateEntity);
  h.commitImmediateHistoryTransition(
    nextPrimitives,
    nextCustomModels,
    live.document,
    h.createStudioBg3dHistorySnapshot(live),
  );
  h.replaceCanonicalDocumentState({
    primitives: nextPrimitives,
    customModels: nextCustomModels,
  });
  h.selectTemplateInstances(instances);
}

function sourceLayouts(
  h: StudioBg3dTemplateOrganizerHost,
  instance: StudioBg3dTemplateInstance,
): readonly StudioBg3dTemplateSourceNodeLayout[] | null {
  const source = h.resolveTemplateInstanceSource(instance);
  if (!source) return null;
  if (isCatalogTemplateSource(instance, source)) {
    return h.instantiateSceneTemplate(source, instance.insertionOffset)
      .map((primitive, ordinal) => ({
        ordinal,
        kind: "primitive" as const,
        parentOrdinal: null,
        position: primitive.position,
        rotation: primitive.rotation,
        scale: primitive.scale,
      }));
  }
  if ("placements" in source) return null;
  const ordinalByNodeId = new Map<string, number>(
    source.document.nodes.map((node, ordinal) => [node.id, ordinal]),
  );
  return source.document.nodes.map((node, ordinal) => ({
    ordinal,
    kind: node.kind,
    parentOrdinal: node.parentId === null || node.parentId === undefined
      ? null
      : ordinalByNodeId.get(node.parentId) ?? null,
    position: node.transform.position,
    rotation: node.transform.rotation,
    scale: node.transform.scale,
  }));
}

function reset(h: StudioBg3dTemplateOrganizerHost, instances: readonly StudioBg3dTemplateInstance[]): void {
  const live = h.physicsRuntimeSourceRef.current;
  const entitiesById = new Map<string, StudioBg3dTemplateRuntimeEntity>([
    ...live.primitives.map((primitive): readonly [string, StudioBg3dTemplateRuntimeEntity] => [primitive.id, {
      id: primitive.id,
      kind: "primitive",
      parentId: primitive.parentId,
      locked: primitive.locked,
    }]),
    ...live.customModels.map((model): readonly [string, StudioBg3dTemplateRuntimeEntity] => [model.id, {
      id: model.id,
      kind: "model",
      parentId: model.parentId,
      locked: model.locked,
    }]),
  ]);
  const updates: StudioBg3dTemplateResetUpdate[] = [];
  for (const instance of instances) {
    const sourceNodes = sourceLayouts(h, instance);
    if (!sourceNodes) {
      h.setError("이 템플릿의 원본을 찾지 못해 초기화하지 않았어요. 내 템플릿 목록을 다시 불러와 주세요.");
      return;
    }
    const plan: StudioBg3dTemplateResetPlan = planStudioBg3dTemplateInstanceReset({
      instance,
      entitiesById,
      sourceNodes,
    });
    if (!plan.ok) {
      h.setError(plan.reason === "locked-node"
        ? "잠긴 템플릿 객체가 있어 초기화하지 않았어요. 잠금을 먼저 해제해 주세요."
        : "템플릿의 객체 종류 또는 그룹 구조가 달라져 원래 배치로 안전하게 초기화할 수 없어요.");
      return;
    }
    updates.push(...plan.updates);
  }
  const updateById = new Map<string, StudioBg3dTemplateResetUpdate>(
    updates.map((update) => [update.nodeId, update]),
  );
  const resetEntity = <T extends BgPrimitive | BgCustomModelInstance>(entity: T): T => {
    const update = updateById.get(entity.id);
    return update ? {
      ...entity,
      position: [...update.position] as [number, number, number],
      rotation: [...update.rotation] as [number, number, number],
      scale: [...update.scale] as [number, number, number],
    } : entity;
  };
  const nextPrimitives = live.primitives.map(resetEntity);
  const nextCustomModels = live.customModels.map(resetEntity);
  h.commitImmediateHistoryTransition(
    nextPrimitives,
    nextCustomModels,
    live.document,
    h.createStudioBg3dHistorySnapshot(live),
  );
  h.replaceCanonicalDocumentState({
    primitives: nextPrimitives,
    customModels: nextCustomModels,
  });
  h.selectTemplateInstances(instances);
}

function remove(h: StudioBg3dTemplateOrganizerHost, instances: readonly StudioBg3dTemplateInstance[]): void {
  const ids = new Set<string>(instances.flatMap((instance) =>
    instance.nodes.map((node) => node.id),
  ));
  if (ids.size === 0) return;
  const live = h.physicsRuntimeSourceRef.current;
  const plan = h.planStudioBg3dSceneEntityRemoval({
    snapshot: live,
    entityIds: ids,
  });
  if (!plan.ok) {
    h.setError("템플릿 객체의 자식 월드 변환을 보존할 수 없어 일괄 삭제를 취소했어요.");
    return;
  }
  h.commitImmediateHistoryTransition(
    plan.snapshot.primitives,
    plan.snapshot.customModels,
    plan.snapshot.document,
    h.createStudioBg3dHistorySnapshot(live),
  );
  h.commitSceneEntityRemoval(plan);
  h.setSelectedIds((current: Set<string>) =>
    new Set([...current].filter((id) => !ids.has(id))),
  );
  h.setIsTransforming(false);
  h.setError(null);
}

export function runStudioBg3dTemplateOrganizerCommand(
  h: StudioBg3dEditorHostBag | StudioBg3dTemplateOrganizerHost,
  request: StudioBg3dTemplateOrganizerCommandRequest,
): void {
  // A stale session must be completely silent: writing even an error into a reopened editor would
  // let a command from the previous scene mutate the new session. Within the same session, report a
  // scene/membership race but never reinterpret `-all` against the latest, unconfirmed membership.
  if (!requestOwnsCurrentSession(h, request)) return;
  if (!requestMatchesCurrentScene(h, request)) {
    h.setError(STALE_ORGANIZER_COMMAND_MESSAGE);
    return;
  }
  if (h.templateOrganizationBlockedReason) {
    h.setError(h.templateOrganizationBlockedReason);
    return;
  }
  const instances = resolveInstances(h, request.targetInstanceIds);
  if (!instances || instances.length === 0) {
    h.setError(STALE_ORGANIZER_COMMAND_MESSAGE);
    return;
  }
  if (request.command.startsWith("arrange-")) arrange(h, instances);
  else if (request.command.startsWith("reset-")) reset(h, instances);
  else remove(h, instances);
}
