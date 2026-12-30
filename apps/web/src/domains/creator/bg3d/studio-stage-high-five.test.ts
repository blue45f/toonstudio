import { Group, Quaternion, SkinnedMesh, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STAGE_BODY_PROPORTIONS } from "../contracts/studio-stage-body-proportions";
import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { commitStageHighFive, type StageHighFiveRequest } from "./studio-stage-high-five";
import { planStagePairedPalms, type StagePalmSide } from "./studio-stage-paired-palm";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { stageBodyRig } from "./studio-stage-body-rig";
import { stageBodyPosePatch, stageMirrorPosePatch } from "./studio-stage-character-controls";
import { readStageHand, stageHandRig } from "./studio-stage-hand-values";
import { STAGE_VICTORY_HAND } from "./studio-stage-illustrated-hands";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";

const sides = ["left", "right"] as const;

async function readActor(name: "hajun" | "miryeo", profile: "desktop" | "mobile") {
  const { root, entry } = await loadStageActor(name, profile);
  const model = createBgCustomModelInstance(entry.id, 0);
  model.position[1] = 0.32;
  return { root, model, entry, contentHash: `sha256:${entry.sha256}` as const,
    iris: name === "hajun" ? new Vector3(0.0033, 0.1157, 0.103) : new Vector3(0, 0.0893, 0.121) };
}

function probe({ root, iris }: { root: Object3D; iris: Vector3 }, model: BgCustomModelInstance, hand: StagePalmSide) {
  const copy = clone(root);
  const pose = createStudioBg3dThreePoseController(copy);
  // 실제 머리뼈가 중립 위치에서 회전한 양을 정면 방향과 두 홍채의 중점에 적용한다.
  const head = copy.getObjectByName("mixamorigHead");
  if (!head) throw new Error("머리뼈를 찾지 못했습니다.");
  copy.updateMatrixWorld(true);
  const inverse = head.matrixWorld.clone().invert().multiply(copy.matrixWorld);
  const eye = head.getWorldPosition(new Vector3()).applyMatrix4(copy.matrixWorld.clone().invert()).add(iris);
  pose.applyFromRestPose(model.pose);
  const group = new Group();
  group.position.fromArray(model.position);
  group.rotation.set(...model.rotation);
  group.scale.fromArray(model.scale);
  group.add(copy);
  group.updateMatrixWorld(true);
  const meshes: SkinnedMesh[] = [];
  copy.traverse(node => { if (node instanceof SkinnedMesh) meshes.push(node); });
  const [mesh] = meshes;
  const prefix = hand === "left" ? "LeftHand" : "RightHand";
  const names = mesh.skeleton.bones.map(b => b.name.replace(/^mixamorig:?/u, ""));
  const joint = (name: string) => mesh.skeleton.bones[names.indexOf(name)].getWorldPosition(new Vector3());
  const wrist = joint(prefix);
  const middle = joint(prefix + "Middle1").sub(wrist);
  const across = joint(prefix + "Index1").sub(joint(prefix + "Pinky1"));
  const normal = middle.clone().cross(across).normalize().multiplyScalar(hand === "left" ? 1 : -1);
  const indices = mesh.geometry.getAttribute("skinIndex"), weights = mesh.geometry.getAttribute("skinWeight");
  const points: Vector3[] = [];
  const v = new Vector3();
  let floor = Infinity;
  for (let i = 0; i < indices.count; i++) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
    floor = Math.min(floor, v.y);
    if (v.y < wrist.y + 0.02 || v.y > wrist.y + middle.length()) continue;
    for (let j = 0; j < 4; j++) {
      if (weights.getComponent(i, j) > 0.45 && names[indices.getComponent(i, j)].startsWith(prefix)) {
        points.push(v.clone());
        break;
      }
    }
  }
  const motion = head.matrixWorld.clone().multiply(inverse);
  return { floor, normal, points, wrist, head: joint("Head"), tip: joint(prefix + "Middle4"),
    eye: eye.applyMatrix4(motion), direction: new Vector3(0, 0, 1).transformDirection(motion) };
}

function expectPalmAndGazeContact(left: ReturnType<typeof probe>, right: ReturnType<typeof probe>) {
  const line = right.eye.clone().sub(left.eye);
  expect(left.direction.angleTo(line)).toBeLessThan(0.001);
  expect(right.direction.angleTo(line.negate())).toBeLessThan(0.001);
  expect(left.normal.dot(right.normal)).toBeLessThan(-0.89);
  let closest = Infinity;
  for (const p of left.points) for (const q of right.points) closest = Math.min(closest, p.distanceToSquared(q));
  expect(Math.sqrt(closest)).toBeLessThan(0.01);
}

describe("두 배역의 하이파이브", () => {
  it.each(["desktop", "mobile"] as const)("%s에서 맞대지 않은 손의 브이와 직접 돌린 마디를 보존한다", async profile => {
    const a = await readActor("hajun", profile), b = await readActor("miryeo", profile);
    const left = stageHandRig(createStudioBg3dThreePoseController(a.root).joints, "left", true);
    const right = stageHandRig(createStudioBg3dThreePoseController(b.root).joints, "right", true);
    if (!left || !right) throw new Error("두 배역의 손가락이 필요합니다.");
    const victory = { ...STAGE_VICTORY_HAND, spread01: 0.61 };
    a.model = applyBgCustomModelPoseUpdate(a.model, { joints: left.pose(victory) });
    b.model = applyBgCustomModelPoseUpdate(b.model, {
      weight: 0.4, joints: [{ jointKey: right.keys[0], rotationOffset: [0, 0, Math.sin(0.5), Math.cos(0.5)] }],
    });
    const actors = [{ ...a, hand: "right" }, { ...b, hand: "left" }] as const;
    const result = planStagePairedPalms(actors, [0, 0], 0);
    if (!result) throw new Error("두 배역의 손을 맞출 수 없습니다.");
    const [first, second] = reopenStageActors(result, [a.entry, b.entry]);
    expect(first.pose?.joints.filter(j => left.keys.includes(j.jointKey))).toEqual(a.model.pose?.joints);
    expect(readStageHand(left, first.pose?.joints ?? []).values).toEqual({ ...victory, keepIndexExtended: false });
    const thumb = second.pose?.joints.find(joint => joint.jointKey === right.keys[0]);
    expect(thumb?.rotationOffset[2]).toBeCloseTo(Math.sin(0.2), 7);
    expect(second.pose?.weight).toBe(1);
    expect(b.model.pose?.weight).toBe(0.4);
    for (const inactive of [{ enabled: false, weight: 1 }, { enabled: true, weight: 0 }]) {
      const model = applyBgCustomModelPoseUpdate(a.model, { ...inactive, joints: left.pose(victory) });
      const pair = planStagePairedPalms([{ ...actors[0], model }, actors[1]], [0, 0], 0);
      expect(pair?.[0].pose?.joints.some(j => left.keys.includes(j.jointKey))).toBe(false);
    }
  });

  it.each(["desktop", "mobile"] as const)("%s에서 반전·재개방 뒤에도 자동으로 들어 올린 쇄골만 전신 자세와 함께 교체한다", async profile => {
    const a = await readActor("hajun", profile), b = await readActor("miryeo", profile);
    const rest = STUDIO_STAGE_ACTING_POSE_PRESETS.find(p => p.id === "relaxed-stand");
    if (!rest) throw new Error("자연 서기 자세가 필요합니다.");
    for (const side of sides) {
      const result = planStagePairedPalms([{ ...a, hand: side }, { ...b, hand: "right" }], [2, -1], 0.73);
      if (!result) throw new Error("하이파이브 자세가 필요합니다.");
      const { joints } = createStudioBg3dThreePoseController(a.root);
      const shoulder = joints.find(j => j.name.endsWith(side === "left" ? "LeftShoulder" : "RightShoulder"));
      const other = joints.find(j => j.name.endsWith(side === "right" ? "LeftShoulder" : "RightShoulder"));
      if (!shoulder || !other) throw new Error("양쪽 쇄골이 필요합니다.");
      const rotation = (actor: BgCustomModelInstance, key: string) => actor.pose?.joints.find(t => t.jointKey === key)?.rotationOffset;
      const actor = result[0], before = rotation(actor, shoulder.key);
      if (!before) throw new Error("들어 올린 쇄골의 회전이 필요합니다.");
      const stand = stageBodyPosePatch(joints, buildStagePoseJointOverrides(joints, rest));
      expect(rotation(applyBgCustomModelPoseUpdate(actor, stand), shoulder.key)).toBeUndefined();
      const mirror = stageMirrorPosePatch(joints);
      const [turned] = reopenStageActors([applyBgCustomModelPoseUpdate(actor, mirror)], [a.entry]);
      expect(rotation(turned, shoulder.key)).toBeUndefined();
      expect(rotation(turned, other.key)).toBeDefined();
      expect(rotation(applyBgCustomModelPoseUpdate(turned, stand), other.key)).toBeUndefined();
      const back = rotation(applyBgCustomModelPoseUpdate(turned, mirror), shoulder.key);
      if (!back) throw new Error("반전을 두 번 하면 원래 쇄골에 회전이 있어야 합니다.");
      expect(new Quaternion(...back).angleTo(new Quaternion(...before))).toBeLessThan(1e-6);
      const manual = applyBgCustomModelPoseUpdate(actor, { joints: actor.pose?.joints.map(joint =>
        joint.jointKey !== shoulder.key ? joint : { ...joint, rotationOffset: [0, Math.sin(0.2), 0, Math.cos(0.2)] }) ?? [] });
      const adjusted = rotation(manual, shoulder.key);
      expect(rotation(applyBgCustomModelPoseUpdate(manual, stand), shoulder.key)).toEqual(adjusted);
      expect(rotation(applyBgCustomModelPoseUpdate(manual, mirror), shoulder.key)).toEqual(adjusted);
      const switched = side === "left" ? "right" : "left";
      const retry = (model: BgCustomModelInstance, hand: StagePalmSide) =>
        planStagePairedPalms([{ ...a, hand, model }, { ...b, hand: "right" }], [2, -1], 0.73)?.[0];
      const automatic = retry(actor, switched);
      if (!automatic) throw new Error("반대 손으로 하이파이브를 할 수 없습니다.");
      expect(rotation(automatic, shoulder.key)).toBeUndefined();
      expect(rotation(automatic, other.key)).toBeDefined();
      for (const hand of sides) {
        const reapplied = retry(manual, hand);
        if (!reapplied) throw new Error("직접 조절한 쇄골에서 하이파이브를 할 수 없습니다.");
        expect(rotation(reapplied, shoulder.key)).toEqual(adjusted);
      }
      const alone = applyBgCustomModelPoseUpdate(actor, { joints: [{ jointKey: shoulder.key, rotationOffset: before }] });
      expect(rotation(applyBgCustomModelPoseUpdate(alone, stand), shoulder.key)).toEqual(before);
    }
  });

  it.each(["desktop", "mobile"] as const)("%s의 키가 다른 실제 스킨에서 네 조합 모두 손바닥과 발바닥, 양쪽 시선을 맞춘다", async profile => {
    const a = await readActor("hajun", profile), b = await readActor("miryeo", profile);
    const source = a.root.toJSON().object;
    for (const first of sides) for (const second of sides) {
      const result = planStagePairedPalms([{ ...a, hand: first }, { ...b, hand: second }], [2, -1], 0.73);
      if (!result) throw new Error("하이파이브 자세를 만들 수 없습니다.");
      const shifted = planStagePairedPalms(
        [{ ...a, hand: first }, { ...b, hand: second }], [-5.2, 6.4], -2.07,
      );
      expect(shifted?.map(item => item.pose)).toEqual(result.map(item => item.pose));
      const restored = reopenStageActors(result, [a.entry, b.entry]);
      const left = probe(a, restored[0], first), right = probe(b, restored[1], second);
      expectPalmAndGazeContact(left, right);
      expect(left.floor).toBeCloseTo(0.32, 4);
      expect(right.floor).toBeCloseTo(0.32, 4);
      expect(left.tip.y - left.wrist.y).toBeGreaterThan(0.12);
      expect(right.tip.y - right.wrist.y).toBeGreaterThan(0.12);
      expect(left.head.distanceTo(right.head)).toBeGreaterThan(0.5);
      expect(result[0].position[0] + result[1].position[0]).toBeCloseTo(4);
      expect(result[0].position[2] + result[1].position[2]).toBeCloseTo(-2);
    }
    expect(a.root.toJSON().object).toEqual(source);
    expect(a.model.pose).toBeUndefined();
  });

  it("원본을 공유하는 두 배역도 각자의 팔 길이와 눈높이로 손과 시선을 맞춘다", async () => {
    const actor = await readActor("hajun", "mobile");
    const { model, root, contentHash } = actor;
    const source = root.toJSON().object;
    const other = createBgCustomModelInstance(model.modelId, 1);
    other.position[1] = model.position[1];
    model.bodyProportions = { ...DEFAULT_STAGE_BODY_PROPORTIONS, headScale: 1.16, armRatio: 1.1 };
    other.bodyProportions = { ...DEFAULT_STAGE_BODY_PROPORTIONS, headScale: 0.92, armRatio: 0.94 };
    const live = { current: { customModels: [model, other], primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } };
    const record = { id: model.modelId, contentHash: "sha256:" + "0".repeat(64) };
    const cache = new Map([[studioBg3dModelCacheKey(model.modelId, "webgl"), {
      root, record, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    }]]);
    const host = {
      blocked: false, physicsRuntimeSourceRef: live, modelRootCacheRef: { current: cache },
      commitImmediateHistoryTransition: vi.fn(),
      replaceCanonicalDocumentState: ({ customModels }: { customModels: BgCustomModelInstance[] }) => {
        live.current = { ...live.current, customModels };
      },
    };
    const request: StageHighFiveRequest = {
      actors: [{ id: model.id, modelId: model.modelId, hand: "right" }, { id: other.id, modelId: other.modelId, hand: "left" }],
      center: [1, -0.5], yaw: 0.7,
    };
    expect(commitStageHighFive(host, request)).toBe(false);
    expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    expect(live.current.customModels).toEqual([model, other]);
    record.contentHash = contentHash;
    expect(commitStageHighFive(host, request)).toBe(true);
    const placed = reopenStageActors(live.current.customModels, [actor.entry]);
    const [a, b] = placed.map((item, i) => {
      expect(item.bodyProportions).toEqual([model, other][i].bodyProportions);
      const rig = stageBodyRig(root, contentHash, item.bodyProportions);
      if (!rig || !item.bodyProportions) throw new Error("저장한 체형을 읽지 못했습니다.");
      const iris = actor.iris.clone().multiplyScalar(item.bodyProportions.headScale);
      return probe({ root: rig, iris }, item, request.actors[i].hand);
    });
    expectPalmAndGazeContact(a, b);
    expect(commitStageHighFive(host, request)).toBe(true);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(root.toJSON().object).toEqual(source);
  });

  it("같은 모델의 두 인스턴스를 한 번만 기록하고 손가락과 위치를 함께 취소·재실행한다", async () => {
    const { root, model } = await readActor("hajun", "mobile");
    const { joints } = createStudioBg3dThreePoseController(root);
    const finger = joints.find(j => j.name.endsWith("LeftHandIndex1"));
    const tip = joints.find(j => j.name.endsWith("RightHandIndex4"));
    if (!finger || !tip) throw new Error("검지 관절이 필요합니다.");
    model.pose = { enabled: true, weight: 1, joints: [
      { jointKey: finger.key, rotationOffset: [0, 0, Math.sin(0.4), Math.cos(0.4)] },
      { jointKey: tip.key, rotationOffset: [0, Math.sin(0.15), 0, Math.cos(0.15)] },
    ] };
    const other = createBgCustomModelInstance(model.modelId, 1, [0.94, 0.94, 0.94]);
    other.position[1] = model.position[1];
    const prop = createBgCustomModelInstance("desk", 2);
    const original = { customModels: [model, prop, other], primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT };
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(original));
    const commit = vi.fn<Parameters<typeof commitStageHighFive>[0]["commitImmediateHistoryTransition"]>(
      (primitives, customModels, document, before, options) => {
        if (!before) throw new Error("기존 장면이 필요해요.");
        commitStudioBg3dHistoryTransition(refs, {
          before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), commandId: options?.commandId,
        });
      });
    const cache = new Map([[studioBg3dModelCacheKey(model.modelId, "webgl"), {
      root, record: { id: model.modelId }, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    }]]);
    const physicsRuntimeSourceRef = { current: original };
    const host = {
      blocked: false, physicsRuntimeSourceRef, modelRootCacheRef: { current: cache },
      commitImmediateHistoryTransition: commit,
      replaceCanonicalDocumentState: vi.fn(({ customModels }: { customModels: BgCustomModelInstance[] }) => {
        physicsRuntimeSourceRef.current = { ...original, customModels };
      }),
    };
    const request: StageHighFiveRequest = {
      actors: [{ id: model.id, modelId: model.modelId, hand: "left" }, { id: other.id, modelId: other.modelId, hand: "right" }],
      center: [2, -1], yaw: 1.2,
    };
    expect(commitStageHighFive({ ...host, blocked: true }, request)).toBe(false);
    expect(commitStageHighFive({ ...host, readyCloneIds: new Set([model.id]) }, request)).toBe(false);
    expect(commitStageHighFive({ ...host, failedCloneIds: new Set([other.id]) }, request)).toBe(false);
    expect(commitStageHighFive({ ...host, backend: "webgpu" }, request)).toBe(false);
    expect(commitStageHighFive(host, { ...request, actors: [request.actors[0], request.actors[0]] })).toBe(false);
    const invalid: Partial<BgCustomModelInstance>[] = [
      { locked: true }, { parentId: prop.id }, { visible: false }, { modelId: "different" },
      { scale: [1, 2, 1] }, { linkedSourceId: model.id }, { animation: DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK },
      { position: [1, 3, 1] }, { rotation: [0.1, 0, 0] },
    ];
    for (const change of invalid) {
      physicsRuntimeSourceRef.current = { ...original, customModels: [model, prop, { ...other, ...change }] };
      expect(commitStageHighFive(host, request)).toBe(false);
    }
    physicsRuntimeSourceRef.current = {
      ...original, customModels: [model, prop, { ...other, tags: ["장면 밖"] }],
      document: { ...original.document, meta: { hiddenTags: ["장면 밖"] } },
    };
    expect(commitStageHighFive(host, request)).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
    physicsRuntimeSourceRef.current = original;
    expect(commitStageHighFive(host, request)).toBe(true);
    const placed = physicsRuntimeSourceRef.current.customModels;
    expect(placed[1]).toBe(prop);
    expect(placed[0].pose?.joints.find(j => j.jointKey === finger.key)).not.toEqual(model.pose.joints[0]);
    expect(placed[0].pose?.joints.find(j => j.jointKey === tip.key)).toEqual(model.pose.joints[1]);
    expect(placed[0].pose?.joints.length).toBeGreaterThan(18);
    expect(placed[2].pose?.joints.length).toBeGreaterThan(18);
    expect(commitStageHighFive(host, request)).toBe(true);
    expect(commit).toHaveBeenCalledOnce();
    expect(host.replaceCanonicalDocumentState).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(original.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(placed);
  });
});
