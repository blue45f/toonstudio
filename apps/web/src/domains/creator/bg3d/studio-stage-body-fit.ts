import type { Object3D } from "three";
import { jsonStructuresEqual } from "../contracts/studio-bg3d-scene-document-primitives";
import { normalizeStageBodyProportions, type StageBodyProportions } from "../contracts/studio-stage-body-proportions";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { collectStudioBg3dEffectivelyVisibleEntityIds, readStudioBg3dHiddenTagSet } from "./studio-bg3d-hierarchy";
import { isWithinWorldBounds } from "./studio-bg3d-inference-math";
import { readStudioBg3dModelCacheEntry } from "./studio-bg3d-model-material-variant";
import { copyStudioBg3dMetricInstanceScale } from "./studio-bg3d-model-metric-policy";
import { stageActorUnitSoleY, stageSoleLift } from "./studio-bg3d-pose-grounding";
import { stageStandingHeight } from "./studio-stage-actor-height";
import { transferStageActorPose } from "./studio-stage-actor-pose-transfer";
import { stageBackrestSeatId } from "./studio-stage-backrest-seat";
import { stageBodyRig, stageBodyTransformIssue } from "./studio-stage-body-rig";
import { stageConstraintsBlockGrip } from "./studio-stage-grip-occupancy";
import { planStagePoseWithProps, type commitStageHandProp } from "./studio-stage-hand-prop";
import { highFiveShoulder } from "./studio-stage-high-five-shoulder";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { fitStageRecastSeat, restoreStageSeatPose } from "./studio-stage-recast-seat";
import { stageCafeFixtureKind } from "./studio-stage-seat-fixtures";
import { stageLiveSelectionIssue } from "./studio-stage-selection";

export interface StageBodyFitRequest {
  readonly actorId: string;
  readonly actorModelId: string;
  readonly proportions: StageBodyProportions | null;
  readonly heightMeters?: number;
}

type Host = Parameters<typeof commitStageHandProp>[0] & {
  readonly attachmentByStorageModelIdRef?: { readonly current: ReadonlyMap<string, { readonly hash: string }> };
};
type Model = BgCustomModelInstance;

function floorOffset(model: Model, root: Object3D) {
  const sole = stageActorUnitSoleY(root, model.pose);
  return sole === undefined ? NaN : sole * model.scale[1] - stageSoleLift(model);
}

/** 체형은 인물 하나에만 저장한다. 기본 키와 발밑 높이를 따로 재서 앉은 자세나 점프를 키로 사용하지 않는다. */
function fitBody(
  actor: Model, from: Object3D, to: Object3D, shape: StageBodyProportions | undefined, height: number | undefined,
  seats: Parameters<typeof fitStageRecastSeat>[4],
) {
  if (actor.pose?.enabled && highFiveShoulder(collectStudioBg3dThreeJoints(from), actor.pose.joints)) return null;
  const before = stageStandingHeight(from), after = stageStandingHeight(to);
  if (!(before > 0 && after > 0)) return null;
  const size = (height ?? before * actor.scale[1]) / after;
  const scale = copyStudioBg3dMetricInstanceScale([size, size, size]);
  // 같은 골격이므로 자유롭게 편집한 관절은 그대로 유효하다. 연기 프리셋은 새 길이로 다시 푼다.
  const original = seats.length ? restoreStageSeatPose(actor, from) : actor;
  const pose = from === to ? original.pose : transferStageActorPose(original.pose, from, to) ?? original.pose;
  const next: Model = { ...original, pose, bodyProportions: shape, scale };
  const [x, y, z] = actor.position;
  const dy = floorOffset(actor, from) - floorOffset(next, to);
  if (!Number.isFinite(dy)) return null;
  next.position = [x, y + dy, z];
  if (!isWithinWorldBounds(next.position)) return null;
  if (!seats.length) return next;
  // 효과가 없는 레이어를 좌판 측정용 몸에서만 제외한다. 사용자가 남긴 편집 설정은 유지한다.
  const { constraints, morph } = actor;
  const body = (model: Model) => ({
    ...model, constraints: undefined, morph: morph?.enabled && morph.weight > 0 && morph.targets.length ? morph : undefined,
  });
  const fitted = fitStageRecastSeat(body(actor), body(next), from, to, seats);
  return fitted ? { ...fitted, morph, constraints } : null;
}

function planBody(h: Host, request: StageBodyFitRequest) {
  const { actorId: id, actorModelId, heightMeters } = request;
  const live = h.physicsRuntimeSourceRef.current;
  const actor = live.customModels.find(item => item.id === id);
  const cache = h.modelRootCacheRef?.current;
  const shape = normalizeStageBodyProportions(request.proportions);
  if (h.blocked || !cache || !actor || actor.modelId !== actorModelId || !actorModelId.trim()
    || !actor.rotation || !actor.scale || stageBodyTransformIssue(actor) || actor.handGrip || actor.animation || actor.billboard
    || !isWithinWorldBounds(actor.position) || stageConstraintsBlockGrip(actor.constraints)
    || h.readyCloneIds?.has(id) === false || h.failedCloneIds?.has(id) || h.effectivelyVisibleLayerIds?.has(id) === false
    || (heightMeters !== undefined && !(Number.isFinite(heightMeters) && heightMeters >= 1 && heightMeters <= 2.2))
    || (request.proportions !== null && !shape) || stageLiveSelectionIssue(live, new Set([id]))
    || live.primitives.some(item => item.parentId === id)
    || live.customModels.some(item => item.parentId === id && !item.handGrip)) return null;
  const read = (key: string) => readStudioBg3dModelCacheEntry(cache, key, h.backend);
  if (h.editingHost && h.editingHost.physicsRuntimeSourceRef.current !== live) return null;
  const attachments = h.editingHost?.attachmentByStorageModelIdRef?.current ?? h.attachmentByStorageModelIdRef?.current;
  const source = read(actorModelId);
  if (attachments && attachments.get(actorModelId)?.hash !== source?.record.contentHash) return null;
  if (!source?.root || source.root.parent || source.record.id !== actorModelId || !stageWebtoonActorForHash(source.record.contentHash)) return null;
  const from = stageBodyRig(source.root, source.record.contentHash, actor.bodyProportions);
  const to = stageBodyRig(source.root, source.record.contentHash, shape);
  if (!from || !to) return null;
  if (jsonStructuresEqual(actor.bodyProportions, shape) &&
    (heightMeters === undefined || Math.abs(stageStandingHeight(from) * actor.scale[1] - heightMeters) < 1e-7)) {
    return { unchanged: true } as const;
  }

  const visible = collectStudioBg3dEffectivelyVisibleEntityIds(
    [...live.primitives, ...live.customModels], readStudioBg3dHiddenTagSet(live.document),
  );
  const seats = live.customModels.flatMap(model => {
    if (!visible.has(model.id) || model === actor) return [];
    const entry = read(model.modelId);
    const hash = attachments?.get(model.modelId)?.hash ?? entry?.record.contentHash;
    const kind = stageCafeFixtureKind(hash) ?? stageBackrestSeatId(hash);
    if (!kind || kind === "linden-tea") return [];
    // 서 있는 인물은 의자가 복구 중이어도 편집한다. 착석을 판정할 때만 실제 의자를 요구한다.
    return [{ model, kind, get root() {
      if (!entry?.root || entry.record.contentHash !== hash || h.failedCloneIds?.has(model.id)
        || h.readyCloneIds?.has(model.id) === false) throw new Error("기존 좌석을 확인할 수 없어요.");
      return entry.root;
    } }];
  });
  return planStagePoseWithProps(h, id, models => {
    const original = models.find(item => item.id === id);
    const next = original && fitBody(original, from, to, shape, heightMeters, seats);
    if (!next) return null;
    return {
      customModels: models.map(model => model === original ? next : model),
      command: { commandId: "studio.bg3d.model.proportions", label: shape ? "배역 체형 변경" : "기본 체형 복원" },
    };
  });
}

export function commitStageBodyProportions(h: Host, request: StageBodyFitRequest): boolean {
  if (!h.commitImmediateHistoryTransition || !h.replaceCanonicalDocumentState) return false;
  const live = h.physicsRuntimeSourceRef.current;
  let plan: ReturnType<typeof planBody>;
  try {
    plan = planBody(h, request);
  } catch {
    // 허용 배율을 벗어나거나 불완전한 골격이면 소품과 배역 모두 이전 상태로 남긴다.
    return false;
  }
  if (!plan || h.physicsRuntimeSourceRef.current !== live) return false;
  if ("unchanged" in plan) return true;
  h.commitImmediateHistoryTransition(live.primitives, plan.customModels, live.document, createStudioBg3dHistorySnapshot(live), plan.command);
  h.replaceCanonicalDocumentState({ customModels: plan.customModels });
  return true;
}
