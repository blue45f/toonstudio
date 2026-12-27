import { Box3, DoubleSide, Euler, Matrix4, Mesh, Quaternion, Ray, Vector3, type Object3D } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { expect, it, vi } from "vitest";

import { LEATHER_SATCHEL } from "../contracts/studio-bg3d-attributed-props";
import { computeAutoFitScale, createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { calculateStudioBg3dThreeReparentTransform } from "./studio-bg3d-three-hierarchy";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { STAGE_GRIP_CATALOG } from "./studio-stage-grip-catalog";
import { readStageGripRig } from "./studio-stage-grip-rig";
import { commitStageHandProp, planStageHandProp, type StageHandPropRequest } from "./studio-stage-hand-prop";
import { planStageHandPropPose } from "./studio-stage-hand-prop-pose";
import { STUDIO_STAGE_VERIFIED_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { createStageModelResolver } from "./studio-stage-model-identity";
import { TABLE_PROP_MODELS } from "./studio-stage-table-props";
import { WEBTOON_STAGE_CAST, webtoonStageModel } from "./studio-stage-webtoon-scenes";

type Side = "left" | "right";
const entry = TABLE_PROP_MODELS["ceramic-courier"].entry;

it("CC BY 가방을 별도로 등록하고 이름만 같은 파일에는 손잡이를 연결하지 않는다", () => {
  expect(STUDIO_STAGE_VERIFIED_PROP_PACK.some(item => item.id === entry.id)).toBe(false);
  expect(STAGE_GRIP_CATALOG.filter(item => item.kind === "satchel")).toMatchObject([{
    entry: { id: entry.id, byteLength: LEATHER_SATCHEL.byteSize, attribution: LEATHER_SATCHEL.provenance.attribution },
    hash: LEATHER_SATCHEL.sha256,
  }]);
  const model = { id: "object", modelId: "bag", name: entry.labelKo };
  const resolve = (contentHash?: string) => createStageModelResolver({
    modelLibrary: [{ id: model.modelId, contentHash }],
  })(model);
  expect(resolve(LEATHER_SATCHEL.sha256)).toMatchObject({ locked: false, propAssetId: entry.id });
  for (const value of [undefined, "sha256:" + "3".repeat(64)]) {
    expect(resolve(value)).toMatchObject({ locked: true, propAssetId: undefined });
  }
});

async function cachedModel(id: string, file: { assetUrl: string; sha256: string }) {
  const { root, byteLength } = await loadStageMesh(file.assetUrl);
  const bounds = new Box3().setFromObject(root, true).getSize(new Vector3());
  const normalizationScale = computeAutoFitScale(bounds.toArray());
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const model = createBgCustomModelInstance(id, 0);
  model.scale.fill(1 / normalizationScale);
  const record = { id, contentHash: "sha256:" + file.sha256, byteSize: byteLength };
  return { root, model, record, normalizationScale, runtimeVariant: studioBg3dModelRuntimeVariant("webgl") };
}

async function scene(hand: Side) {
  const actor = await cachedModel("actor", webtoonStageModel("hajun", hand === "left" ? "desktop" : "mobile"));
  const bag = await cachedModel("bag", entry);
  actor.model.position = [1.1, 0.1, -0.4];
  actor.model.rotation = [0, 0.8, 0];
  const cache = new Map([actor, bag].map(item => [studioBg3dModelCacheKey(item.record.id, "webgl"), item]));
  const original = { customModels: [actor.model, bag.model], primitives: [], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT };
  const physicsRuntimeSourceRef = { current: original };
  const host = {
    blocked: false, backend: "webgl2" as const, physicsRuntimeSourceRef, modelRootCacheRef: { current: cache },
    commitImmediateHistoryTransition: vi.fn(),
    replaceCanonicalDocumentState: vi.fn(({ customModels }: { customModels: BgCustomModelInstance[] }) => {
      physicsRuntimeSourceRef.current = { ...original, customModels };
    }),
  };
  const request: StageHandPropRequest = {
    actorId: actor.model.id, actorModelId: actor.record.id,
    propId: bag.model.id, propModelId: bag.record.id, assetId: entry.id, hand,
  };
  return { actor, bag, host, request, original };
}

it.each(["left", "right"] as const)("%s 손에서 가방을 분리하면 팔을 복원하고 가방의 공간 좌표를 유지한다", async side => {
  const { actor, bag, host, request } = await scene(side);
  expect(commitStageHandProp(host, request)).toBe(true);
  const [posed, held] = host.physicsRuntimeSourceRef.current.customModels;
  expect(held.parentId).toBe(posed.id);
  expect(held.handGrip).toMatchObject({ side, before: [] });
  expect(posed.pose?.joints).toHaveLength(18);
  const world = calculateStudioBg3dThreeReparentTransform([posed, held], held.id, null);
  if (!world) throw new Error("가방의 공간 좌표를 계산할 수 없어요.");
  expect(world.scale[0] * bag.normalizationScale).toBeCloseTo(1, 6);
  expect(commitStageHandProp(host, { ...request, release: true })).toBe(true);
  const [restored, free] = host.physicsRuntimeSourceRef.current.customModels;
  expect(restored).toEqual(actor.model);
  expect(free).toMatchObject({ ...world, parentId: null, handGrip: undefined });
  expect(host.commitImmediateHistoryTransition).toHaveBeenCalledTimes(2);
});

it.each(["left", "right"] as const)("%s 손에 잘못된 파일을 연결하거나 분리할 때 자세와 기록을 보호한다", async side => {
  const { bag, host, request, original } = await scene(side);
  const valid = { ...bag.record };
  for (const bad of [{ contentHash: "sha256:" + "f".repeat(64) }, { byteSize: valid.byteSize - 1 }]) {
    Object.assign(bag.record, valid, bad);
    expect(commitStageHandProp(host, request)).toBe(false);
  }
  Object.assign(bag.record, valid);
  expect(commitStageHandProp(host, { ...request, assetId: "webtoon-peony-bouquet" })).toBe(false);
  expect(host.physicsRuntimeSourceRef.current).toBe(original);
  expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
  expect(commitStageHandProp(host, request)).toBe(true);
  const held = host.physicsRuntimeSourceRef.current;
  bag.record.byteSize++;
  expect(commitStageHandProp(host, { ...request, release: true })).toBe(false);
  expect(host.physicsRuntimeSourceRef.current).toBe(held);
  expect(host.commitImmediateHistoryTransition).toHaveBeenCalledTimes(1);
});

it("장면에 없는 새 가방도 검증한 WebGL 파일로만 미리 배치한다", async () => {
  const { bag, actor, host, request } = await scene("left");
  host.physicsRuntimeSourceRef.current.customModels = [actor.model];
  expect(planStageHandProp(host, request, bag.model)?.[1].handGrip?.side).toBe("left");
  expect(planStageHandProp({ ...host, backend: "webgpu" }, request, bag.model)).toBeNull();
  expect(planStageHandProp({ ...host, blocked: true }, request, bag.model)).toBeNull();
  expect(actor.model.pose).toBeUndefined();
  expect(bag.model.handGrip).toBeUndefined();
  expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
});

/** 계산식의 반경을 재사용하지 않고 실제 가방 GLB의 가죽 표면까지 광선을 쏜다. */
async function satchelSurface() {
  const { root, byteLength } = await loadStageMesh(entry.assetUrl);
  expect(byteLength).toBe(LEATHER_SATCHEL.byteSize);
  root.updateMatrixWorld(true);
  const shells: MeshBVH[] = [];
  root.traverseVisible(node => {
    if (!(node instanceof Mesh)) return;
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
    geometry.computeBoundingBox();
    if (geometry.boundingBox && geometry.boundingBox.max.y > 0.22) shells.push(new MeshBVH(geometry));
  });
  const ray = new Ray();
  return (point: Vector3) => {
    const t = point.x / 0.0875;
    ray.origin.set(point.x, 0.2560005 - 0.009 * t ** 2 - 0.03275 * t ** 4, -0.0018135);
    ray.direction.copy(point).sub(ray.origin);
    const distance = ray.direction.length();
    if (distance > 0.046 || Math.abs(point.x) > 0.071) return Infinity;
    ray.direction.normalize();
    let gap = Infinity;
    for (const shell of shells) {
      const hit = shell.raycastFirst(ray, DoubleSide, 0, 0.04);
      if (hit) gap = Math.min(gap, distance - hit.distance);
    }
    return gap;
  };
}

function matrix(model: BgCustomModelInstance) {
  return new Matrix4().compose(new Vector3(...model.position),
    new Quaternion().setFromEuler(new Euler(...model.rotation)), new Vector3(...model.scale));
}

function inspect(
  root: Object3D, actor: BgCustomModelInstance, bag: BgCustomModelInstance, side: Side,
  gap: (point: Vector3) => number,
) {
  const rig = readStageGripRig(root);
  if (!rig) throw new Error("손 관절을 확인할 수 없어요.");
  rig.controller.applyFromRestPose(actor.pose);
  rig.copy.updateMatrixWorld(true);
  const arm = rig[side];
  const wrist = arm.wrist.bone.getWorldPosition(new Vector3());
  const forearm = wrist.clone().sub(arm.elbow.bone.getWorldPosition(new Vector3())).normalize();
  const hand = arm.fingers[2][0].bone.getWorldPosition(new Vector3()).sub(wrist).normalize();
  const local = matrix(bag).invert().multiply(matrix(actor)).multiply(rig.skin.matrixWorld);
  const gaps = new Array<number>(6).fill(Infinity);
  const handPoints = new Set<number>();
  const point = new Vector3();
  let bottom = Infinity;
  for (const { vertex, digit } of arm.vertices) {
    handPoints.add(vertex);
    rig.skin.getVertexPosition(vertex, point).applyMatrix4(local);
    bottom = Math.min(bottom, point.y);
    gaps[digit + 1] = Math.min(gaps[digit + 1], gap(point));
  }
  const body = new Box3(new Vector3(-0.158, 0, -0.062), new Vector3(0.158, 0.201, 0.062));
  let bodyGap = Infinity;
  for (let i = 0; i < rig.skin.geometry.getAttribute("position").count; i++) {
    if (handPoints.has(i)) continue;
    rig.skin.getVertexPosition(i, point).applyMatrix4(local);
    bodyGap = Math.min(bodyGap, body.distanceToPoint(point));
  }
  return { gaps, bottom, bodyGap, wristAlignment: hand.dot(forearm) };
}

it.each(["desktop", "mobile"] as const)("%s 배역의 양손이 손잡이를 감싸고 팔과 옷은 본체에 닿지 않는다", async device => {
  const gap = await satchelSurface();
  for (const name of WEBTOON_STAGE_CAST) {
    const { root } = await loadStageActor(name, device);
    const actor = createBgCustomModelInstance(name, 0);
    actor.rotation = [0, 0.63, 0];
    actor.position = [1.1, 0.5, -1.2];
    for (const side of ["left", "right"] as const) {
      const bag = createBgCustomModelInstance(entry.id, 1);
      const pair = planStageHandPropPose(root, actor, bag, "satchel", side);
      if (!pair) throw new Error(name + " 가방을 들 수 없어요.");
      const sample = inspect(root, pair[0], pair[1], side, gap);
      const detail = JSON.stringify({ name, side, ...sample });
      const facing = new Vector3(0, 0, 1).applyEuler(new Euler(...pair[1].rotation))
        .applyAxisAngle(new Vector3(0, 1, 0), -actor.rotation[1]);
      expect(facing.x * (side === "left" ? 1 : -1), detail).toBeGreaterThan(0.9);
      expect(facing.y, detail).toBeCloseTo(0, 6);
      expect(sample.wristAlignment, detail).toBeGreaterThan(0.8);
      expect(Math.min(...sample.gaps), detail).toBeGreaterThan(-0.0015);
      expect(Math.max(...sample.gaps.slice(1)), detail).toBeLessThan(0.004);
      expect(sample.bottom, detail).toBeGreaterThan(0.206);
      expect(sample.bodyGap, detail).toBeGreaterThan(0.005);
    }
  }
}, 60_000);
