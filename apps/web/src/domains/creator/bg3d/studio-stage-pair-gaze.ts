import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dThreeJointDescriptor as Joint } from "./studio-background-3d-rig";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { isFiniteVec3, isWithinWorldBounds } from "./studio-bg3d-inference-math";
import { readStudioBg3dModelCacheEntry, type StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { normalizeStudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { planStageDialogueActing } from "./studio-stage-dialogue-acting";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { stageLiveSelectionIssue } from "./studio-stage-selection";

interface Participant {
  readonly id: string;
  readonly modelId: string;
  readonly contentHash: string;
}

export interface StagePairGazeRequest {
  readonly mode?: "dialogue";
  readonly actors: readonly [Participant, Participant];
}

export type StagePairGazeResult = "applied" | "unchanged" | "turn" | "distance" | "pose" | "blocked";
export type StagePairGazeCommand = (request: StagePairGazeRequest) => StagePairGazeResult;

type CacheEntry = Pick<StudioBg3dModelRootCacheEntry, "root" | "runtimeVariant" | "joints"> & {
  readonly record: Pick<StudioBg3dModelRootCacheEntry["record"], "id" | "contentHash">;
};

interface Host extends Pick<StudioBg3dModelImportActionsContext, "physicsRuntimeSourceRef" | "commitImmediateHistoryTransition"> {
  readonly replaceCanonicalDocumentState: (mutation: { customModels: BgCustomModelInstance[] }) => void;
  readonly modelRootCacheRef: { readonly current: ReadonlyMap<string, CacheEntry> };
  readonly backend?: StudioBg3dMaterialBackend | "webgl2";
  readonly readyCloneIds?: ReadonlySet<string>;
  readonly failedCloneIds?: ReadonlySet<string>;
  readonly effectivelyVisibleLayerIds?: ReadonlySet<string>;
  readonly blocked: boolean;
}

function basis(joint: Joint) {
  const rotation = joint.restWorldRotation;
  return rotation?.every(Number.isFinite) && Math.hypot(...rotation) > 1e-6
    ? new Quaternion(...rotation).normalize() : null;
}

function readSubject(h: Host, models: readonly BgCustomModelInstance[], { id, modelId, contentHash }: Participant) {
  const model = models.find(node => node.id === id);
  if (!model || !modelId?.trim() || modelId !== model.modelId
    || model.parentId != null || model.linkedSourceId || model.animation || model.handGrip
    || model.constraints?.enabled && (model.constraints.aims.length || model.constraints.twoBoneIks.length)
    || h.readyCloneIds?.has(id) === false || h.failedCloneIds?.has(id) || h.effectivelyVisibleLayerIds?.has(id) === false
    || !isFiniteVec3(model.position) || !isWithinWorldBounds(model.position) || !isFiniteVec3(model.rotation)
    || !isFiniteVec3(model.scale) || model.scale.some(value => value <= 0)) return null;
  const entry = readStudioBg3dModelCacheEntry(h.modelRootCacheRef.current, modelId, h.backend);
  if (!entry || entry.record.contentHash !== contentHash) return null;
  const { root, joints } = entry;
  if (!(root.scale.x > 0) || !Number.isFinite(root.scale.x) || root.scale.x !== root.scale.y || root.scale.x !== root.scale.z
    || root.position.lengthSq() > 1e-12 || Math.abs(root.quaternion.w) < 1 - 1e-8) return null;
  return { model, root, joints, contentHash };
}

type Subject = NonNullable<ReturnType<typeof readSubject>>;

/** 화면의 복제본이 이전 포즈를 그리고 있어도 현재 원고의 관절과 배치만으로 목까지 재구성한다. */
function readActor({ model, root, joints, contentHash }: Subject) {
  if (!stageWebtoonActorForHash(contentHash) || joints.length !== 65) return null;
  const byName = new Map(joints.map(joint => [joint.name.replace(/^mixamorig:?/u, ""), joint]));
  const neck = byName.get("Neck"), head = byName.get("Head");
  const crown = byName.get("TS_HeadCrown") ?? byName.get("TS_PortraitCrown");
  if (!neck || !head || !crown || head.parentKey !== neck.key || crown.parentKey !== head.key) return null;
  const neckBasis = basis(neck), headBasis = basis(head);
  if (!neckBasis || !headBasis) return null;
  const pose = model.pose;
  const weight = pose?.weight ?? 1;
  if (pose && (!pose.enabled || !Number.isFinite(weight) || weight <= 0 || weight > 1)) return "pose" as const;
  const offsets = new Map(pose?.joints.map(j => [j.jointKey, j.rotationOffset]));
  const origin = new Vector3(...neck.restPosition);
  const torso = new Quaternion();
  let child = neck;
  // 척추 중간 관절의 수동 편집도 포함한다. 각 피벗의 회전은 관절의 바인드 축에서 모델 축으로 옮긴다.
  for (const name of ["Spine2", "Spine1", "Spine", "Hips"]) {
    const parent = byName.get(name);
    if (!parent || child.parentKey !== parent.key) return null;
    child = parent;
    const saved = offsets.get(parent.key);
    if (!saved) continue;
    const rest = basis(parent);
    if (!rest || !saved.every(Number.isFinite) || Math.hypot(...saved) < 1e-6) return null;
    const local = new Quaternion().slerp(new Quaternion(...saved).normalize(), weight);
    const turn = rest.clone().multiply(local).multiply(rest.invert());
    const pivot = new Vector3(...parent.restPosition);
    origin.sub(pivot).applyQuaternion(turn).add(pivot);
    torso.premultiply(turn);
  }
  const world = new Matrix4().compose(new Vector3(...model.position), new Quaternion().setFromEuler(new Euler(...model.rotation)),
    new Vector3(...model.scale).multiplyScalar(root.scale.x)).multiply(new Matrix4().makeRotationFromQuaternion(torso).setPosition(origin));
  const offset = new Vector3(...head.restPosition).sub(new Vector3(...neck.restPosition));
  // 웹툰 배역은 눈 본이 없다. 머리 회전축과 정수리 사이에서 얼굴 중심을 잡고 손·머리카락 경계는 쓰지 않는다.
  const rise = (crown.restPosition[1] - head.restPosition[1]) * 0.4;
  if (!(rise > 0) || !Number.isFinite(rise) || !world.elements.every(Number.isFinite) || !(world.determinant() > 0)) return null;
  return { model, weight, neck, head, neckBasis, headBasis, offset, rise, world, inverse: world.clone().invert() };
}

type Actor = Exclude<ReturnType<typeof readActor>, null | "pose">;
const neckShare = 0.35;

function face(actor: Actor, turn: Quaternion) {
  const neck = new Quaternion().slerp(turn, neckShare);
  return actor.offset.clone().applyQuaternion(neck)
    .add(new Vector3(0, actor.rise, 0).applyQuaternion(turn)).applyMatrix4(actor.world);
}

function look(actor: Actor, target: Vector3): Quaternion | "turn" | "distance" {
  const local = target.clone().transformDirection(actor.inverse);
  const yaw = Math.atan2(local.x, local.z);
  const pitch = -Math.atan2(local.y, Math.hypot(local.x, local.z));
  if (Math.abs(yaw) > MathUtils.degToRad(65)) return "turn";
  if (Math.abs(pitch) > MathUtils.degToRad(38)) return "distance";
  return new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, "YXZ"));
}

function withGaze(actor: Actor, turn: Quaternion) {
  const { model, weight, neck, head, neckBasis, headBasis } = actor;
  const kept = model.pose?.joints.filter(item => item.jointKey !== neck.key && item.jointKey !== head.key) ?? [];
  const joints = [...kept];
  for (const [joint, rest, share] of [[neck, neckBasis, neckShare], [head, headBasis, 1 - neckShare]] as const) {
    // 렌더러가 포즈 강도로 구면 보간한다. 역산 각도가 반 바퀴를 넘으면 다른 관절 강도를 바꾸지 않고 중단한다.
    if (2 * Math.acos(MathUtils.clamp(turn.w, -1, 1)) * share >= Math.PI * weight) return null;
    const target = new Quaternion().slerp(turn, share / weight);
    const rotationOffset = rest.clone().invert().multiply(target).multiply(rest).normalize().toArray();
    joints.push({ jointKey: joint.key, rotationOffset });
  }
  const pose = normalizeStudioBg3dPoseLayer({ enabled: true, weight, joints });
  if (!pose || pose.joints.length !== joints.length) return null;
  const same = pose.joints.slice(kept.length).every(j => {
    const prior = model.pose?.joints.find(item => item.jointKey === j.jointKey);
    return j.rotationOffset.every((v, i) => Math.abs(v - (prior?.rotationOffset[i] ?? (i === 3 ? 1 : 0))) < 1e-7);
  });
  return same ? model : { ...model, pose };
}

function planGaze(firstSubject: Subject, secondSubject: Subject) {
  const a = readActor(firstSubject), b = readActor(secondSubject);
  if (!a || !b) return "blocked";
  if (a === "pose" || b === "pose") return "pose";

  // 목을 돌리면 얼굴 중심도 움직인다. 양쪽을 같은 시점에서 갱신하고 매번 중립 자세에서 출발해 누적을 막는다.
  let left = new Quaternion(), right = new Quaternion();
  for (let i = 0; i < 6; i++) {
    const delta = face(b, right).sub(face(a, left));
    if (!delta.toArray().every(Number.isFinite) || delta.lengthSq() < 0.2 ** 2) return "distance";
    const first = look(a, delta), second = look(b, delta.negate());
    if (typeof first === "string") return first;
    if (typeof second === "string") return second;
    left = first;
    right = second;
  }
  const first = withGaze(a, left), second = withGaze(b, right);
  if (!first || !second) return "pose";
  return [first, second] as const;
}

/** 두 사람의 같은 시점에 맞춘 포즈를 한 번의 실행 취소 단위로 저장한다. */
export function commitStagePairGaze(h: Host, { actors, mode }: StagePairGazeRequest): StagePairGazeResult {
  if (h.blocked || actors.length !== 2 || !h.modelRootCacheRef?.current
    || !h.commitImmediateHistoryTransition || !h.replaceCanonicalDocumentState) return "blocked";
  const live = h.physicsRuntimeSourceRef.current;
  const ids = new Set(actors.map(a => a.id));
  if (ids.size !== 2 || stageLiveSelectionIssue(live, ids)) return "blocked";
  const a = readSubject(h, live.customModels, actors[0]), b = readSubject(h, live.customModels, actors[1]);
  if (!a || !b) return "blocked";
  const dialogue = mode === "dialogue";
  const plan = dialogue ? planStageDialogueActing(a, b) : planGaze(a, b);
  if (typeof plan === "string") return plan;
  const [first, second] = plan;
  if (live !== h.physicsRuntimeSourceRef.current) return "blocked";
  if (first === a.model && second === b.model) return "unchanged";
  const next = live.customModels.map(model => model === a.model ? first : model === b.model ? second : model);
  h.commitImmediateHistoryTransition(live.primitives, next, live.document, createStudioBg3dHistorySnapshot(live), dialogue
    ? { commandId: "studio.bg3d.pair.dialogue", label: "두 사람 대화 연기" }
    : { commandId: "studio.bg3d.pair.gaze", label: "두 사람 시선 맞추기" });
  h.replaceCanonicalDocumentState({ customModels: next });
  return "applied";
}
