import { Group, SkinnedMesh, Vector3, type Object3D } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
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

const sides = ["left", "right"] as const;

async function readActor(name: "hajun" | "miryeo", profile: "desktop" | "mobile") {
  const { root, entry } = await loadStageActor(name, profile);
  const model = createBgCustomModelInstance(entry.id, 0);
  model.position[1] = 0.32;
  return { root, model, entry };
}

function probe(root: Object3D, model: BgCustomModelInstance, hand: StagePalmSide) {
  const copy = clone(root);
  const pose = createStudioBg3dThreePoseController(copy);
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
  return { floor, normal, points, wrist, head: joint("Head"), tip: joint(prefix + "Middle4") };
}

describe("두 배역의 하이파이브", () => {
  it.each(["desktop", "mobile"] as const)("%s의 키가 다른 실제 스킨에서 네 조합 모두 손바닥과 지면을 맞춘다", async profile => {
    const a = await readActor("hajun", profile), b = await readActor("miryeo", profile);
    const source = a.root.toJSON().object;
    for (const first of sides) for (const second of sides) {
      const result = planStagePairedPalms([{ ...a, hand: first }, { ...b, hand: second }], [2, -1], 0.73);
      if (!result) throw new Error("하이파이브 자세를 만들 수 없습니다.");
      const restored = reopenStageActors(result, [a.entry, b.entry]);
      const left = probe(a.root, restored[0], first), right = probe(b.root, restored[1], second);
      expect(left.floor).toBeCloseTo(0.32, 4);
      expect(right.floor).toBeCloseTo(0.32, 4);
      expect(left.normal.dot(right.normal)).toBeLessThan(-0.89);
      expect(left.tip.y - left.wrist.y).toBeGreaterThan(0.12);
      expect(right.tip.y - right.wrist.y).toBeGreaterThan(0.12);
      expect(left.head.distanceTo(right.head)).toBeGreaterThan(0.5);
      let closest = Infinity;
      for (const p of left.points) for (const q of right.points) closest = Math.min(closest, p.distanceToSquared(q));
      expect(Math.sqrt(closest)).toBeLessThan(0.01);
      expect(result[0].position[0] + result[1].position[0]).toBeCloseTo(4);
      expect(result[0].position[2] + result[1].position[2]).toBeCloseTo(-2);
    }
    expect(a.root.toJSON().object).toEqual(source);
    expect(a.model.pose).toBeUndefined();
  });

  it("같은 모델의 두 인스턴스를 한 번만 기록하고 손가락과 위치를 함께 취소·재실행한다", async () => {
    const { root, model } = await readActor("hajun", "mobile");
    const finger = createStudioBg3dThreePoseController(root).joints.find(j => j.name.endsWith("LeftHandIndex1"));
    if (!finger) throw new Error("검지 관절이 필요합니다.");
    model.pose = { enabled: true, weight: 1, joints: [{
      jointKey: finger.key, rotationOffset: [0, 0, Math.sin(0.4), Math.cos(0.4)],
    }] };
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
    expect(placed[0].pose?.joints.length).toBeGreaterThan(18);
    expect(placed[2].pose?.joints.length).toBeGreaterThan(18);
    expect(commitStageHighFive(host, request)).toBe(true);
    expect(commit).toHaveBeenCalledOnce();
    expect(host.replaceCanonicalDocumentState).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.customModels).toEqual(original.customModels);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels).toEqual(placed);
  });
});
