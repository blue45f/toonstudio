// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import {
  Bone, Box3, BufferGeometry, Float32BufferAttribute, Group, MeshBasicMaterial,
  Skeleton, SkinnedMesh, Uint16BufferAttribute, type Object3D,
} from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { planBgCustomModelPoseUpdate, type CustomModelPoseUpdateInput } from "./studio-bg3d-custom-model-updaters";
import { createStudioBg3dHistorySnapshot, type StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { attachStudioBg3dEditorTransformHost } from "./studio-bg3d-editor-transform-host";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { useStudioBg3dCanonicalDocumentState } from "./useStudioBg3dCanonicalDocumentState";

vi.mock("./studio-bg3d-editor-runtime-bindings", async () => {
  const { createStudioBg3dHistorySnapshot } = await import("./studio-bg3d-editor-derivations");
  return { createStudioBg3dHistorySnapshot };
});

function actorRig() {
  const root = new Group();
  const bones: Bone[] = [];
  function joint(parent: Object3D, name: string, x = 0, y = 0, z = 0) {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    bones.push(bone);
    parent.add(bone);
    return bone;
  }
  const hips = joint(root, "Hips", 0, 1);
  const waist = joint(hips, "Spine02", 0, 0.1);
  const chest = joint(joint(waist, "Spine01", 0, 0.1), "Spine", 0, 0.12);
  const head = joint(joint(chest, "neck", 0, 0.14), "Head", 0, 0.1);
  joint(head, "head_end", 0, 0.17);
  joint(head, "headfront", 0, 0, 0.14);
  const positions = [0, 1.7, 0], indices = [bones.indexOf(head), 0, 0, 0], weights = [65535, 0, 0, 0];
  for (const side of ["Left", "Right"]) {
    const direction = side === "Left" ? 1 : -1;
    const shoulder = joint(chest, side + "Shoulder", direction * 0.12);
    const arm = joint(shoulder, side + "Arm", direction * 0.09);
    const elbow = joint(arm, side + "ForeArm", direction * 0.27);
    joint(elbow, side + "Hand", direction * 0.24);
    const x = direction * 0.15;
    const thigh = joint(hips, side + "UpLeg", x);
    const leg = joint(thigh, side + "Leg", 0, -0.45);
    const foot = joint(leg, side + "Foot", 0, -0.45);
    const toe = joint(foot, side + "ToeBase", 0, -0.1, 0.17);
    positions.push(x, 0, -0.07, x, 0, 0.19);
    indices.push(bones.indexOf(leg), bones.indexOf(foot), 0, 0, bones.indexOf(toe), bones.indexOf(foot), 0, 0);
    weights.push(20000, 45535, 0, 0, 30000, 35535, 0, 0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(indices, 4));
  geometry.setAttribute("skinWeight", new Uint16BufferAttribute(weights, 4, true));
  const skin = new SkinnedMesh(geometry, new MeshBasicMaterial());
  root.add(skin);
  root.updateMatrixWorld(true);
  skin.bind(new Skeleton(bones));
  root.scale.setScalar(1.25);
  return root;
}

// 접지의 일부 정점 캐시와 독립적으로 렌더 자세의 전체 정점을 검사한다.
function actualFloor(root: Object3D, instance: BgCustomModelInstance) {
  const copy = clone(root);
  const frame = new Group().add(copy);
  frame.position.set(...instance.position);
  frame.rotation.set(...instance.rotation);
  frame.scale.set(...instance.scale);
  createStudioBg3dThreePoseController(copy).applyFromRestPose(instance.pose);
  frame.updateMatrixWorld(true);
  return new Box3().setFromObject(frame, true).min.y;
}

function fixture(root = actorRig()) {
  const record = createStudioBg3dCacheTestRecord("actor");
  const entry = { ...createStudioBg3dCacheTestEntry(record), root, joints: collectStudioBg3dThreeJoints(root) };
  const cache = new Map([[studioBg3dModelCacheKey(record.id, "webgl"), entry]]);
  const actor: BgCustomModelInstance = {
    id: "first", modelId: record.id, position: [1.2, 0.42, -2], rotation: [0, 0.64, 0], scale: [1.1, 0.9, 0.7],
  };
  function preset(id: string) {
    const target = STUDIO_STAGE_ACTING_POSE_PRESETS.find(item => item.id === id);
    if (!target) throw new Error("프리셋 누락");
    return () => ({ joints: buildStagePoseJointOverrides(entry.joints, target) });
  }
  function apply(model: BgCustomModelInstance, update: CustomModelPoseUpdateInput) {
    const plan = planBgCustomModelPoseUpdate([model], model.id, update, cache, "webgl2");
    const next = plan?.customModels[0];
    if (!next) throw new Error("포즈 적용 누락");
    return next;
  }
  return { actor, cache, root, preset, apply };
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("인물의 스킨 정점 기준 접지", () => {
  it("실제 연기 프리셋을 반복 전환하고 원고를 다시 열어도 원래 단상 높이를 유지한다", () => {
    const f = fixture();
    let actor = f.actor;
    const original = collectStudioBg3dThreeJoints(f.root);
    const floor = actualFloor(f.root, actor);
    expect(floor).toBeCloseTo(0.42, 6);
    for (const preset of STUDIO_STAGE_ACTING_POSE_PRESETS) {
      actor = f.apply(actor, f.preset(preset.id));
      expect(actualFloor(f.root, actor)).toBeCloseTo(floor, 6);
      if (preset.id === "chair-seated") expect(actor.position[1]).toBeLessThan(0.25);
    }
    const reopened = fixture();
    actor = structuredClone(actor);
    for (let index = 0; index < 20; index++) {
      actor = reopened.apply(actor, reopened.preset("chair-seated"));
      actor = reopened.apply(actor, current => ({ ...current, weight: 0.4 }));
      expect(actualFloor(reopened.root, actor)).toBeCloseTo(floor, 6);
      actor = reopened.apply(actor, null);
    }
    expect(actor.position[0]).toBe(1.2);
    expect(actor.position[2]).toBe(-2);
    expect(actor.position[1]).toBeCloseTo(0.42, 10);
    expect(collectStudioBg3dThreeJoints(f.root)).toEqual(original);
  });

  it("손만 바꿀 때는 발 정점을 다시 계산하지 않고 연속 조절 이력을 유지한다", () => {
    const f = fixture();
    const spy = vi.spyOn(SkinnedMesh.prototype, "getVertexPosition");
    const seated = f.apply(f.actor, f.preset("chair-seated"));
    expect(spy).toHaveBeenCalled();
    spy.mockClear();
    const plan = planBgCustomModelPoseUpdate([seated], seated.id,
      current => ({ ...current, joints: [
        ...current.joints.filter(joint => joint.jointKey !== "skin-0:joint-11"),
        { jointKey: "skin-0:joint-11", rotation: [1, 0, 0, 0] },
      ] }), f.cache);
    expect(plan?.command).toBeNull();
    expect(plan?.customModels[0]?.position).toEqual(seated.position);
    expect(spy).not.toHaveBeenCalled();
  });

  it("재생·계층·알 수 없는 리그는 좌표를 바꾸지 않고 잠금 모델은 편집을 막는다", () => {
    const f = fixture();
    const update = f.preset("chair-seated");
    const sameKey = { enabled: true, weight: 1, targets: [{ targetKey: "mesh-0:target-0", weightOffset: 0.6 }] };
    for (const model of [{ ...f.actor, parentId: "group" }, { ...f.actor, animation: DEFAULT_STUDIO_BG3D_ANIMATION_PLAYBACK },
      { ...f.actor, morph: sameKey }]) {
      expect(f.apply(model, update).position).toEqual(f.actor.position);
    }
    expect(fixture(new Group()).apply(f.actor, update).position).toEqual(f.actor.position);
    expect(planBgCustomModelPoseUpdate([{ ...f.actor, locked: true }], f.actor.id, update, f.cache)).toBeNull();
    expect(planBgCustomModelPoseUpdate([f.actor], f.actor.id, update, f.cache, "webgpu")?.customModels[0]?.position)
      .toEqual(f.actor.position);
  });
});

it("정본 호스트는 포즈와 높이를 한 번에 실행 취소·다시 실행하고 같은 원본의 다른 인물을 보존한다", () => {
  const f = fixture();
  const second: BgCustomModelInstance = { ...f.actor, id: "second", position: [0, 1.2, 2] };
  const refs: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
  };
  const commit = vi.fn((
    primitives: StudioBg3dHistorySnapshot["primitives"],
    customModels: StudioBg3dHistorySnapshot["customModels"],
    document: StudioBg3dHistorySnapshot["document"],
    before: StudioBg3dHistorySnapshot,
  ) => commitStudioBg3dHistoryTransition(refs, {
    before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }),
  }));
  const { result } = renderHook(() => {
    const canonical = useStudioBg3dCanonicalDocumentState({ initialDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT });
    const host: Record<string, unknown> & {
      updateCustomModelPose?: (id: string, update: CustomModelPoseUpdateInput) => void;
    } = {
      ...canonical, open: true, modelRenderer: {}, isRestoringScene: false, physicsRuntimeSourceRef: canonical.liveSceneRef,
      modelRootCacheRef: { current: f.cache }, primitiveObjectsRef: { current: new Map() }, setRefTick: vi.fn(),
      commitImmediateHistoryTransition: commit,
    };
    attachStudioBg3dEditorTransformHost(host as unknown as StudioBg3dEditorHostBag);
    return { canonical, host };
  });
  act(() => { result.current.canonical.replaceCanonicalDocumentState({ customModels: [f.actor, second] }); });
  resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(result.current.canonical.liveSceneRef.current));
  const revision = result.current.canonical.canonicalRevision;
  act(() => { result.current.host.updateCustomModelPose?.(f.actor.id, f.preset("chair-seated")); });
  const seated = result.current.canonical.customModels[0];
  if (!seated) throw new Error("착석한 인물이 없습니다.");
  expect(seated.position[1]).toBeLessThan(0.25);
  expect(seated.pose?.joints.length).toBeGreaterThan(0);
  expect(result.current.canonical.canonicalRevision).toBe(revision + 1);
  expect(result.current.canonical.customModels[1]).toEqual(second);
  expect(commit).toHaveBeenCalledOnce();
  const undo = stepStudioBg3dCommandHistory(refs, "undo");
  if (!undo) throw new Error("포즈 실행 취소 이력이 없습니다.");
  act(() => { result.current.canonical.replaceCanonicalDocumentState(undo.state); });
  expect(result.current.canonical.customModels[0]?.position).toEqual(f.actor.position);
  expect(result.current.canonical.customModels[0]?.pose).toBeUndefined();
  expect(refs.historyCommandTimelineRef.current?.canUndo).toBe(false);
  const redo = stepStudioBg3dCommandHistory(refs, "redo");
  if (!redo) throw new Error("포즈 다시 실행 이력이 없습니다.");
  act(() => { result.current.canonical.replaceCanonicalDocumentState(redo.state); });
  expect(result.current.canonical.customModels[0]?.position).toEqual(seated.position);
  expect(result.current.canonical.customModels[0]?.pose).toEqual(seated.pose);
});
