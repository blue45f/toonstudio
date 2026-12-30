import type {
  StudioBg3dModelNode, StudioBg3dMorphLayer, StudioBg3dQuaternion, StudioBg3dSceneDocument,
} from "../bg3d/studio-bg3d-scene-document-types";
import { jsonStructuresEqual } from "./studio-bg3d-scene-document-primitives";
import { findLicensedStageModel } from "./studio-stage-licensed-models";

export const STAGE_CAST_PAIRS = [
  ["seoyun", "dojin"], ["miryeo", "hajun"], ["eunha", "taeoh"],
  ["seoha", "yugyeom"], ["haeri", "dohun"],
  ["hyeonju", "harim"], ["chaeon-ink", "kyohan-ink"],
  ["hyeon", "sian"], ["dahye", "taekyung"],
  ["hwayun", "minjun"], ["yeonhwa", "wonjae"],
] as const;

/** 저장소별 모델 ID 대신 원고의 배치 ID와 첨부 ID, 검증된 원본 지문을 함께 고정한다. */
export interface StageShotActor {
  readonly nodeId: string;
  readonly attachmentId: string;
  readonly hash: string;
  readonly face?: StudioBg3dMorphLayer;
  readonly neck?: StudioBg3dQuaternion;
  readonly head?: StudioBg3dQuaternion;
}
export type StageShotActing = readonly [StageShotActor, StageShotActor];

const cast = new Set(STAGE_CAST_PAIRS.flat().map(name => "webtoon-" + name));
// 두 해상도의 내장 배역 모두 단일 스킨의 38번이 목, 39번이 머리다. 원고에서는 관절 키를 받지 않는다.
export const STAGE_NECK = "skin-0:joint-38";
export const STAGE_HEAD = "skin-0:joint-39";

export function isStageShotFace(face: StudioBg3dMorphLayer) {
  return face.targets.every(target => /^mesh-0:target-[0-3]$/u.test(target.targetKey));
}

export function isStageShotSource(file: {
  readonly hash: string; readonly id?: string; readonly source?: string; readonly byteSize?: number;
} | undefined) {
  const verified = file && findLicensedStageModel(file.hash);
  return Boolean(file?.id && verified && verified.byteSize === file.byteSize && verified.source === file.source && cast.has(verified.id));
}

type ActingModel = Pick<StudioBg3dModelNode, "pose" | "morph">;

export function matchesStageShotPerformance(model: ActingModel, saved: StageShotActor) {
  const rotation = (key: string) => model.pose?.joints.find(joint => joint.jointKey === key)?.rotationOffset;
  return (!model.pose || (model.pose.enabled && model.pose.weight === 1))
    && jsonStructuresEqual(model.morph, saved.face)
    && jsonStructuresEqual(rotation(STAGE_NECK), saved.neck)
    && jsonStructuresEqual(rotation(STAGE_HEAD), saved.head);
}

function readActor(scene: StudioBg3dSceneDocument, id: string): StageShotActor | null {
  const node = scene.nodes.find(item => item.id === id);
  if (node?.kind !== "model" || node.locked || !node.visible || node.parentId || node.handGrip || node.linkedSourceId || node.billboard
    || node.tags?.some(tag => scene.meta?.hiddenTags?.includes(tag)) || node.animation
    || node.constraints?.enabled && (node.constraints.aims.length || node.constraints.twoBoneIks.length)
    || node.pose && (!node.pose.enabled || node.pose.weight !== 1) || node.morph && !isStageShotFace(node.morph)) return null;
  const file = scene.attachments.find(item => item.id === node.attachmentId);
  if (!file || file.rights.status === "unknown" || !isStageShotSource(file)) return null;
  const neck = node.pose?.joints.find(joint => joint.jointKey === STAGE_NECK)?.rotationOffset;
  const head = node.pose?.joints.find(joint => joint.jointKey === STAGE_HEAD)?.rotationOffset;
  return {
    nodeId: node.id, attachmentId: node.attachmentId, hash: file.hash,
    ...(node.morph && { face: node.morph }), ...(neck && { neck }), ...(head && { head }),
  };
}

export function readStageShotActing(scene: StudioBg3dSceneDocument, ids: readonly [string, string]): StageShotActing | null {
  if (ids[0] === ids[1]) return null;
  const first = readActor(scene, ids[0]), second = readActor(scene, ids[1]);
  return first && second ? [first, second] : null;
}

/** 둘 중 한 사람만 맞는 경우도 두 사람 모두 유지한다. 손·몸통·체형·접지와 다른 레이어는 현재 장면을 따른다. */
export function applyStageShotActing(scene: StudioBg3dSceneDocument, saved: StageShotActing) {
  const current = readStageShotActing(scene, [saved[0].nodeId, saved[1].nodeId]);
  if (!current || current.some((person, i) => person.attachmentId !== saved[i].attachmentId || person.hash !== saved[i].hash)) return null;
  if (jsonStructuresEqual(saved, current)) return scene;
  const nodes = scene.nodes.map(node => {
    const actor = saved.find(person => person.nodeId === node.id);
    if (node.kind !== "model" || !actor || matchesStageShotPerformance(node, actor)) return node;
    const joints = node.pose?.joints.filter(j => j.jointKey !== STAGE_NECK && j.jointKey !== STAGE_HEAD) ?? [];
    if (actor.neck) joints.push({ jointKey: STAGE_NECK, rotationOffset: actor.neck });
    if (actor.head) joints.push({ jointKey: STAGE_HEAD, rotationOffset: actor.head });
    const { morph: _previous, ...rest } = node;
    return {
      ...rest,
      ...(actor.face && { morph: actor.face }),
      ...(node.pose || joints.length ? { pose: { enabled: true, weight: 1, ...node.pose, joints } } : {}),
    };
  });
  if (nodes.some(node => node.kind === "model" && (node.pose?.joints.length ?? 0) > 256)) return null;
  return { ...scene, nodes };
}
