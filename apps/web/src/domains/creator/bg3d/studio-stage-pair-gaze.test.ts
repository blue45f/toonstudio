import { Group, MathUtils, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  normalizeStudioBg3dPoseLayer } from "./studio-bg3d-scene-document";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { loadStageActor, loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";
import { commitStagePairGaze, type StagePairGazeRequest } from "./studio-stage-pair-gaze";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { findStageWebtoonSkin, measureStageSeatSupport, measureStageWebtoonSoleY } from "./studio-stage-seat-support";

async function actor(name: Parameters<typeof loadStageActor>[0], profile: "desktop" | "mobile",
  index: number, seated: boolean, weight = 1) {
  const { root, entry } = await loadStageActor(name, profile);
  root.scale.setScalar(1.18);
  const joints = collectStudioBg3dThreeJoints(root);
  const model = createBgCustomModelInstance(entry.id, index, [0.85, 0.85, 0.85]);
  const sign = index ? -1 : 1;
  model.position = [-0.73 * sign, seated ? -0.4 : 0, 0];
  model.rotation[1] = sign * 1.25;
  const preset = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === (seated ? "chair-seated" : "dialogue-explain"));
  if (!preset) throw new Error("배역 포즈를 읽지 못했습니다.");
  const changes = buildStagePoseJointOverrides(joints, preset);
  const pose = normalizeStudioBg3dPoseLayer({
    enabled: true, weight, joints: changes.map(item => ({ jointKey: item.jointKey, rotationOffset: item.rotation })),
  });
  if (!pose) throw new Error("배역 포즈를 적용할 수 없습니다.");
  model.pose = pose;
  const contentHash = `sha256:${entry.sha256}` as const;
  return { root, entry, model, joints, contentHash };
}
type Actor = Awaited<ReturnType<typeof actor>>;

/** 원고의 관절을 실제 Three 복제본에 입히고 바인드 자세에서 얼굴이 향하던 +Z 방향의 변화를 잰다. */
function measure({ root, joints }: Actor, model: BgCustomModelInstance) {
  const copy = clone(root);
  const skin = findStageWebtoonSkin(copy);
  if (!skin) throw new Error("웹툰 스킨이 없습니다.");
  const controller = createStudioBg3dThreePoseController(copy);
  const head = joints.find(joint => joint.name.endsWith("Head"));
  const crown = joints.find(joint => joint.name.endsWith("Crown"));
  if (!head || !crown) throw new Error("배역의 머리 관절이 없습니다.");
  const bone = skin.body.skeleton.bones[head.jointIndex];
  const inverseRest = bone.matrixWorld.clone().invert().multiply(copy.matrixWorld);
  controller.applyFromRestPose(model.pose);
  const group = new Group();
  group.position.fromArray(model.position);
  group.rotation.set(...model.rotation);
  group.scale.fromArray(model.scale);
  group.add(copy);
  group.updateMatrixWorld(true);
  const deformation = bone.matrixWorld.clone().multiply(inverseRest);
  const center = new Vector3(...head.restPosition);
  center.y += (crown.restPosition[1] - head.restPosition[1]) * 0.4;
  const body = skin.body.skeleton.bones.filter(item => !/(?:Neck|Head|Crown)$/u.test(item.name));
  const result = {
    center: center.applyMatrix4(deformation),
    forward: new Vector3(0, 0, 1).transformDirection(deformation),
    unchanged: {
      body: body.map(item => item.matrixWorld.toArray()),
      seat: measureStageSeatSupport(copy), floor: measureStageWebtoonSoleY(skin),
    },
  };
  skin.body.skeleton.dispose();
  return result;
}

type Subject = Pick<Actor, "model" | "root" | "contentHash" | "joints">;

function setup(a: Subject, b: Subject, extra: BgCustomModelInstance[] = []) {
  const original = { primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, customModels: [a.model, ...extra, b.model] };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(original));
  const physicsRuntimeSourceRef = { current: original };
  const commit = vi.fn<Parameters<typeof commitStagePairGaze>[0]["commitImmediateHistoryTransition"]>(
    (primitives, customModels, document, before, options) => {
      if (!before) throw new Error("이전 장면이 필요합니다.");
      commitStudioBg3dHistoryTransition(refs, {
        before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), commandId: options?.commandId,
      });
    });
  const cache = new Map([a, b].map(item => [studioBg3dModelCacheKey(item.model.modelId, "webgl"), {
    root: item.root, joints: item.joints, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    record: { id: item.model.modelId, contentHash: item.contentHash },
  }] as const));
  const host = {
    blocked: false, physicsRuntimeSourceRef, modelRootCacheRef: { current: cache }, commitImmediateHistoryTransition: commit,
    replaceCanonicalDocumentState: vi.fn(({ customModels }: { customModels: BgCustomModelInstance[] }) => {
      physicsRuntimeSourceRef.current = { ...original, customModels };
    }),
  };
  const subject = ({ model, contentHash }: Subject) => ({ id: model.id, modelId: model.modelId, contentHash });
  const request: StagePairGazeRequest = { actors: [subject(a), subject(b)] };
  return { host, request, original, refs, commit, live: physicsRuntimeSourceRef };
}

async function dialogueActor(name: string, index: 0 | 1) {
  const entry = findStudioStageActorCatalogEntry("ts-vrm-hero-v1-" + name);
  if (!entry?.defaultHeightMeters) throw new Error(name);
  const { root } = await loadStageMesh(entry.assetUrl);
  const joints = createStudioBg3dThreePoseController(root).joints;
  const model = placeStudioBg3dImportedModel(
    createBgCustomModelInstance(entry.id, index), { root, joints }, undefined, {
      classification: "character", position: [index ? 0.65 : -0.65, 0, 0], heightMeters: entry.defaultHeightMeters,
      rotationYRadians: (index ? -1 : 1) * Math.PI / 2, relaxedPose: true,
    },
  );
  return { root, joints, model, contentHash: `sha256:${entry.sha256}` as const };
}

describe("대화 역할을 함께 바꾸는 명령", () => {
  it("인물 두 명의 팔·손끝·시선을 한 번에 기록하고 배역을 바꿔도 배경과 발 위치를 지킨다", async () => {
    const a = await dialogueActor("romance-female", 0), b = await dialogueActor("romance-male", 1);
    const room = createBgCustomModelInstance("room", 2);
    const { host, request, original, refs, commit, live } = setup(a, b, [room]);
    const scene = structuredClone(original.customModels);
    const speak: StagePairGazeRequest = { ...request, mode: "dialogue" };
    const reply: StagePairGazeRequest = { mode: "dialogue", actors: [request.actors[1], request.actors[0]] };
    expect(commitStagePairGaze(host, request)).toBe("blocked");
    expect(commitStagePairGaze({ ...host, failedCloneIds: new Set([a.model.id]) }, speak)).toBe("blocked");
    expect(commitStagePairGaze(host, { ...speak, actors: [request.actors[0], { ...request.actors[1], contentHash: a.contentHash }] })).toBe("blocked");
    expect(commit).not.toHaveBeenCalled();
    expect(commitStagePairGaze(host, speak)).toBe("applied");
    const first = live.current.customModels;
    expect(commitStagePairGaze(host, speak)).toBe("unchanged");
    expect(commitStagePairGaze(host, reply)).toBe("applied");
    const second = live.current.customModels;
    expect(commitStagePairGaze(host, reply)).toBe("unchanged");
    expect(commit).toHaveBeenCalledTimes(2);
    expect(commit.mock.calls[1][4]?.commandId).toBe("studio.bg3d.pair.dialogue");
    expect(first[1]).toBe(room);
    expect(second[1]).toBe(room);
    for (const i of [0, 2]) {
      expect(first[i].pose).not.toEqual(scene[i].pose);
      expect(second[i].pose).not.toEqual(first[i].pose);
      expect({ ...second[i], pose: scene[i].pose }).toEqual(scene[i]);
    }
    expect(original.customModels).toEqual(scene);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(first);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(scene);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(first);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(second);
  });
});

describe("웹툰 두 배역의 고개 맞추기", () => {
  it.each(["desktop", "mobile"] as const)("키가 다르고 한쪽만 앉은 두 사람의 얼굴을 맞추고 다른 관절과 소품을 보존한다 · %s", async profile => {
    const a = await actor("taeoh", profile, 0, true);
    const b = await actor("haeri", profile, 1, false, 0.6);
    const cup = createBgCustomModelInstance("cup", 2);
    const grip = planStageHandPropPose(a.root, a.model, cup, "cup", "right");
    if (!grip) throw new Error("오른손에 컵을 쥘 수 없습니다.");
    a.model = grip[0];
    const prop = { ...grip[1], parentId: a.model.id };
    const other = createBgCustomModelInstance(b.model.modelId, 3);
    const chair = createBgCustomModelInstance("chair", 4);
    b.model.scale = [0.81, 0.87, 0.83];
    const { host, request, original, refs, commit, live } = setup(a, b, [chair, prop, other]);
    const before = [measure(a, a.model), measure(b, b.model)];
    expect(before[0].unchanged.seat).not.toBeNull();
    expect(commitStagePairGaze(host, request)).toBe("applied");
    const placed = live.current.customModels;
    const after = [measure(a, placed[0]), measure(b, placed[4])];
    for (const i of [0, 1]) {
      const delta = after[1 - i].center.clone().sub(after[i].center);
      expect(MathUtils.radToDeg(after[i].forward.angleTo(delta))).toBeLessThan(0.1);
      expect(after[i].unchanged).toEqual(before[i].unchanged);
      expect(after[i].unchanged.body).toHaveLength(62);
      const index = i === 0 ? 0 : 4;
      expect({ ...placed[index], pose: original.customModels[index].pose }).toEqual(original.customModels[index]);
      expect(placed[index].pose?.weight).toBe(original.customModels[index].pose?.weight);
    }
    for (const i of [1, 2, 3]) expect(placed[i]).toBe(original.customModels[i]);
    for (let i = 0; i < 10; i++) expect(commitStagePairGaze(host, request)).toBe("unchanged");
    expect(commit).toHaveBeenCalledOnce();
    expect(host.replaceCanonicalDocumentState).toHaveBeenCalledOnce();
    expect(live.current.document.camera).toBe(original.document.camera);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(original.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(placed);
    reopenStageActors([placed[0], placed[4]], [a.entry, b.entry]);
  });

  it("한 명이라도 잠김·교체·미지원·불가능한 각도면 두 사람과 이력을 모두 보존한다", async () => {
    const a = await actor("seoyun", "mobile", 0, true);
    const b = await actor("hyeon", "mobile", 1, false);
    const { host, request, original, commit, live } = setup(a, b);
    expect(commitStagePairGaze({ ...host, blocked: true }, request)).toBe("blocked");
    expect(commitStagePairGaze({ ...host, backend: "webgpu" }, request)).toBe("blocked");
    expect(commitStagePairGaze({ ...host, readyCloneIds: new Set([a.model.id]) }, request)).toBe("blocked");
    expect(commitStagePairGaze({ ...host, failedCloneIds: new Set([b.model.id]) }, request)).toBe("blocked");
    const [left, right] = request.actors;
    expect(commitStagePairGaze(host, { actors: [left, left] })).toBe("blocked");
    expect(commitStagePairGaze(host, { actors: [left, { ...right, contentHash: left.contentHash }] })).toBe("blocked");
    expect(commitStagePairGaze(host, { actors: [left, { ...right, contentHash: "sha256:" + "a".repeat(64) }] })).toBe("blocked");
    for (const change of [
      { locked: true }, { linkedSourceId: "origin" }, { parentId: a.model.id }, { visible: false }, { modelId: "changed" },
      { animation: DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK }, { scale: [1, 0, 1] },
    ] satisfies Partial<BgCustomModelInstance>[]) {
      live.current = { ...original, customModels: [a.model, { ...b.model, ...change }] };
      expect(commitStagePairGaze(host, request)).toBe("blocked");
    }
    live.current = { ...original, customModels: [a.model, { ...b.model, rotation: [0, 0, 0] }] };
    expect(commitStagePairGaze(host, request)).toBe("turn");
    live.current = { ...original, customModels: [a.model, { ...b.model, position: [0.73, 2, 0] }] };
    expect(commitStagePairGaze(host, request)).toBe("distance");
    live.current = { ...original, customModels: [a.model, { ...b.model, pose: { enabled: false, weight: 1, joints: [] } }] };
    expect(commitStagePairGaze(host, request)).toBe("pose");
    expect(commit).not.toHaveBeenCalled();
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });
});
