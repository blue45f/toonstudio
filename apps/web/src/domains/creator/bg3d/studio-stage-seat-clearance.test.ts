import { BoxGeometry, Group, Matrix4, Mesh, Scene, type Object3D } from "three";
import { describe, expect, it } from "vitest";

import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { createStudioBg3dThreeStaticInstanceBatch } from "./studio-bg3d-three-instancing";
import { readStageInstanceBounds, registerStudioStageFramingBatch } from "./studio-stage-instanced-framing";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { measureStageBackrestSeat } from "./studio-stage-backrest-seat";
import { planStageCafeSeating } from "./studio-stage-cafe-seating";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { readStageSeatClearance } from "./studio-stage-seat-clearance";
import type { StageCafeFixture } from "./studio-stage-seat-fixtures";

const bench = "original-3d-neom-bench-prop";
const seat: StageCafeFixture = { kind: "linden-stool", heightMeters: 0.44, position: [0, 0, 0] };

function catalog(id: string) {
  const entry = findStageCatalogProp(id);
  if (!entry) throw new Error("장면 가구가 목록에 없습니다. " + id);
  return entry;
}

function scene(root: Object3D, id = bench) {
  const group = new Group().add(root);
  const host = {
    primitiveObjectsRef: { current: new Map([[group.uuid, group]]) },
    attachmentByStorageModelIdRef: { current: new Map([["source", { hash: "sha256:" + catalog(id).sha256 }]]) },
  };
  const model = (): StudioStageModel => ({
    id: group.uuid, modelId: "source", name: "작가가 바꾼 이름", position: group.position.toArray(),
    scale: group.scale.toArray(), rotation: [group.rotation.x, group.rotation.y, group.rotation.z],
  });
  return { group, host, model, read: () => readStageSeatClearance(host, [model()]) };
}

describe("앉은 인물에 추가할 의자와 찻상의 빈자리", () => {
  it.each([
    bench, "original-3d-chair", "refined-v8-chair", "original-3d-sofa", "original-3d-school-desk",
    "original-3d-desk", "refined-v8-desk", "original-3d-vending-machine", "original-3d-fantasy-magic-chest",
  ])("원본 GLB를 회전하고 표시명을 바꿔도 같은 자리에 의자를 쌓지 않는다 · %s", async id => {
    const entry = catalog(id);
    const { root, byteLength } = await loadStageMesh(entry.assetUrl);
    expect(byteLength).toBe(entry.byteLength);
    const { group, read } = scene(root, id);
    group.position.set(2.2, 1.45, -1.3);
    group.rotation.y = 0.68;
    group.updateMatrixWorld(true);
    const { min, max } = measureStudioBg3dModelBounds(root);
    const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2;
    const clearance = read();
    expect(clearance?.blocksPlacement({ ...seat, position: [x, min.y, z] })).toBe(true);
    expect(clearance?.blocksPlacement({ ...seat, position: [x, 0, z] })).toBe(false);
    expect(clearance?.blocksPlacement({ ...seat, position: [x + 5, min.y, z] })).toBe(false);
  });

  it("묶어서 그린 같은 벤치 세 개도 각각의 방향과 위치를 확인하며 화면에서 사라지면 배치를 보류한다", () => {
    const { host } = scene(new Group());
    const items = [0, 4, 8].map(x => ({
      id: "bench-" + x, modelId: "source", position: [x, 0, 0], scale: [1, 1, 1], rotation: [0, Math.PI / 4, 0],
    } as const));
    const source = new Group().add(new Mesh(new BoxGeometry(2, 1, 0.4)));
    const result = createStudioBg3dThreeStaticInstanceBatch(source, items);
    if (!result.ok) throw new Error(result.code);
    const parent = new Scene().add(result.root);
    const unregister = registerStudioStageFramingBatch(host.primitiveObjectsRef, result, items);
    try {
      const read = () => readStageSeatClearance(host, items);
      const layout = read();
      for (const x of [0, 4, 8]) {
        expect(layout?.blocksPlacement({ ...seat, position: [x + 0.6, 0, -0.6] })).toBe(true);
        expect(layout?.blocksPlacement({ ...seat, position: [x + 0.6, 0, 0.6] })).toBe(false);
      }
      parent.remove(result.root);
      expect(read()).toBeNull();
    } finally {
      unregister();
      result.dispose();
    }
  });

  it.each(["original-3d-chair", "refined-v8-chair"] as const)("%s 묶음의 월드 행렬과 실제 좌판을 개별 의자와 대조한다", async id => {
    const entry = catalog(id);
    const { root } = await loadStageMesh(entry.assetUrl);
    root.position.set(0.1, -0.14, 0.06);
    root.scale.setScalar(0.5);
    const models = [1, 2, 3].map(x => ({
      id: "chair-" + x, modelId: id, position: [x, 0.45, -2 * x],
      rotation: [0, x * 0.39, 0], scale: [2.1, 2.1, 2.1],
    } as const));
    const result = createStudioBg3dThreeStaticInstanceBatch(root, models, "sha256:" + entry.sha256);
    if (!result.ok) throw new Error(result.code);
    const owner = new Scene().add(result.root);
    const unregister = registerStudioStageFramingBatch(owner, result, models);
    try {
      for (const [i, model] of models.entries()) {
        const surface = readStageInstanceBounds(owner, model)?.contactSurface();
        if (!surface) throw new Error("묶음의 의자가 없습니다.");
        const original = new Group().add(root.clone());
        original.position.fromArray(model.position);
        original.rotation.set(...model.rotation);
        original.scale.fromArray(model.scale);
        original.updateMatrixWorld(true);
        expect(surface.position.toArray()).toEqual(model.position);
        expect(surface.rotation.y).toBe(model.rotation[1]);
        expect(surface.scale.toArray()).toEqual(model.scale);
        expect(surface.parent).toBeNull();
        expect(surface.matrixWorld.elements).toEqual(original.matrixWorld.elements);
        expect(surface.children).toHaveLength(result.meshes.length);
        for (const [j, mesh] of result.meshes.entries()) {
          const rendered = new Matrix4();
          mesh.getMatrixAt(i, rendered);
          rendered.premultiply(mesh.matrixWorld);
          rendered.elements.forEach((value, k) => expect(surface.children[j].matrixWorld.elements[k]).toBeCloseTo(value, 9));
        }
        const seat = measureStageBackrestSeat(surface, id), reference = measureStageBackrestSeat(original, id);
        if (!seat || !reference) throw new Error("좌판에 닿지 않습니다.");
        seat.position.forEach((value, k) => expect(value).toBeCloseTo(reference.position[k], 5));
        expect(seat.heightMeters).toBeCloseTo(reference.heightMeters, 5);
        expect(seat.rotationYRadians).toBeCloseTo(reference.rotationYRadians, 5);
      }
      expect(root.parent).toBeNull();
    } finally {
      unregister();
      result.dispose();
    }
  });

  it("비스듬한 벤치 옆 빈 모서리는 허용하고 좌판 끝과 겹치는 원형 의자는 막는다", () => {
    const { group, read } = scene(new Mesh(new BoxGeometry(1.9, 1, 0.4)));
    group.position.y = 0.5;
    group.rotation.y = Math.PI / 4;
    const clearance = read();
    expect(clearance?.blocksPlacement({ ...seat, position: [0.55, 0, 0.55] })).toBe(false);
    expect(clearance?.blocksPlacement({ ...seat, position: [0.77, 0, -0.77] })).toBe(true);
    group.scale.setScalar(0.05);
    group.position.y = 0.025;
    expect(read()?.blocksPlacement(seat)).toBe(false);
  });

  it("숨김·손 소품·상판 소품·연결한 자식의 경계는 기존 좌석 추가를 막지 않는다", () => {
    const shape = () => new Mesh(new BoxGeometry(1, 1, 1));
    const { group, host, model, read } = scene(shape());
    expect(readStageSeatClearance(host, [{ ...model(), visible: false }])?.blocksPlacement(seat)).toBe(false);
    expect(readStageSeatClearance({ ...host, effectivelyVisibleLayerIds: new Set() }, [model()])?.blocksPlacement(seat)).toBe(false);
    expect(readStageSeatClearance(host, [{ ...model(), handGrip: { side: "left" } }])?.blocksPlacement(seat)).toBe(false);
    expect(scene(shape(), "original-3d-tea-set").read()?.blocksPlacement(seat)).toBe(false);
    group.position.x = 3;
    const child = shape();
    child.userData.studioBg3dEntityId = "prop";
    child.position.x = -3;
    group.add(child);
    expect(read()?.blocksPlacement(seat)).toBe(false);
  });

  it("보이는 가구를 아직 불러오지 못했거나 화면과 원고의 방향이 다르면 자리를 확정하지 않는다", () => {
    const { host, group, model, read } = scene(new Mesh(new BoxGeometry()));
    expect(readStageSeatClearance({ ...host, readyCloneIds: new Set() }, [model()])).toBeNull();
    const previous = model();
    group.rotation.y = Math.PI / 2;
    expect(readStageSeatClearance(host, [previous])).toBeNull();
    expect(read()?.blocksPlacement(seat)).toBe(true);
  });

  it("두 번째 의자나 찻상에만 걸쳐도 일부만 추가하지 않는다", () => {
    const { group, read } = scene(new Mesh(new BoxGeometry(0.4, 0.7, 0.4)));
    const seats = [-0.7, 0.7].map(x => ({
      center: [x, 0.44, 0] as const, floorY: 0, rotationY: x < 0 ? Math.PI / 2 : -Math.PI / 2, width: 0.4, depth: 0.4,
    }));
    const plan = (table: boolean) => planStageCafeSeating({
      seats, table, existing: [], profile: "mobile", blocksPlacement: read()?.blocksPlacement,
    });
    expect(plan(false).models?.[0]?.additionalPlacements).toHaveLength(1);
    expect(plan(true)).toEqual({ reason: "occupied" });
    group.position.x = 0.7;
    expect(plan(false)).toEqual({ reason: "occupied" });
  });
});
