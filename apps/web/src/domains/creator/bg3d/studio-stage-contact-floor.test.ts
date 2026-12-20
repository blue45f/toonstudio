import {
  Box3, BoxGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Vector3,
} from "three";
import { describe, expect, it, vi } from "vitest";

import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { getStageLocationMarks } from "./studio-stage-actor-marks";
import { createStageContactFloor } from "./studio-stage-contact-floor";
import { createStageContactBatch, forgetStageModelFootprint, rememberStageModelFootprint } from "./studio-stage-model-contact";
import { stageFloorAt, stageSupportRooms } from "./studio-stage-support-surface";

function environment(name: string) {
  const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === name + ".glb");
  if (!asset) throw new Error("배경을 찾을 수 없습니다.");
  return asset;
}

function measure(root: Group) {
  const group = new Group().add(root);
  group.updateMatrixWorld(true);
  rememberStageModelFootprint(group, new Box3().setFromObject(root, true), root);
  return group;
}

describe("배경 GLB와 접촉 그림자의 월드 높이", () => {
  it.each(["seoul_subway_platform", "classroom_art_studio"])("%s의 실제 표면과 두 발을 따르고 드래그해도 원본은 보존한다", async name => {
    const asset = environment(name);
    const mark = getStageLocationMarks(asset.fileName)?.detail?.solo;
    if (!mark) throw new Error("세부 구도 위치가 없습니다.");
    const { root } = await loadStageMesh(asset.url);
    const room = measure(root);
    const actor = measure((await loadStageActor("seoyun", "mobile")).root);
    const models = [{ id: "room", modelId: "storage" }];
    const objects = { current: new Map([["room", room]]) };
    const attachments = { current: new Map([["storage", { hash: asset.sha256 }]]) };
    const scene = { models, objects, attachments, stagePlane: false };
    const host = { customModels: models, primitiveObjectsRef: objects, attachmentByStorageModelIdRef: attachments };
    const floor = createStageContactFloor();
    const batch = createStageContactBatch(1);
    const mesh = new InstancedMesh(new PlaneGeometry(), new MeshBasicMaterial(), batch.capacity);
    const matrix = new Matrix4();
    const sources = stageSupportRooms(host)[0].parts.map(({ geometry }) => ({
      geometry, index: geometry.index, range: { ...geometry.drawRange },
    }));
    const frame = () => {
      floor.begin(scene);
      return batch.append(mesh, 0, actor, true, false, floor.read);
    };

    for (const moved of [false, true]) {
      if (moved) {
        room.position.set(5, 1.5, -3);
        room.rotation.y = 0.9;
        room.scale.set(1.1, 1.4, 0.9);
      }
      const [reference] = stageSupportRooms(host);
      actor.position.set(...mark).applyMatrix4(reference.sourceToWorld);
      expect(frame()).toBe(2);
      for (const index of [0, 1]) {
        mesh.getMatrixAt(index, matrix);
        expect(matrix.elements[13]).toBeCloseTo(actor.position.y + 0.002, 5);
      }
      const rays = vi.spyOn(Raycaster.prototype, "intersectObjects");
      try {
        expect(frame()).toBe(2);
        expect(rays).not.toHaveBeenCalled();
        actor.position.x += 0.025;
        expect(frame()).toBe(2);
        expect(rays).toHaveBeenCalled();
      } finally { rays.mockRestore(); }

      actor.position.y += 0.25;
      expect(frame()).toBe(0);
      for (const [dx, dz] of [[0, 0], [0.2, -0.2], [1, 0], [-2, 0.4], [0, 1], [-0.04, 0.08], [0, -0.25], [32, 32]]) {
        const p = new Vector3(mark[0] + dx, mark[1], mark[2] + dz).applyMatrix4(reference.sourceToWorld);
        const height = floor.read(p.x, p.y, p.z);
        const exact = stageFloorAt(reference, p.x, p.z);
        if (exact === null) expect(height).toBeNull();
        else expect(height).toBeCloseTo(exact, 6);
      }
    }
    for (const { geometry, index, range } of sources) {
      expect(geometry.index).toBe(index);
      expect(geometry.drawRange).toEqual(range);
    }
  }, 20_000);

  it("같은 자리에서 바로 옆 단차, 상위 그룹 가시성, 방 교체와 제거를 구분한다", () => {
    const asset = environment("seoul_subway_platform");
    const room = new Group(), parent = new Group().add(room);
    const models = [{ id: "loc", modelId: asset.id }];
    const objects = { current: new Map([["loc", room]]) };
    const floor = createStageContactFloor();
    const mount = (y: number) => {
      const base = new Mesh(new BoxGeometry(4, y, 4, 16, 1, 16));
      const step = new Mesh(new BoxGeometry(1, 0.04, 1, 16, 1, 16));
      base.position.y = y / 2;
      step.position.set(0.5, y + 0.02, 0);
      const root = new Group().add(base, step);
      room.add(root);
      room.updateWorldMatrix(true, true);
      const bounds = new Box3(new Vector3(-2, 0, -2), new Vector3(2, asset.bounds[1], 2));
      rememberStageModelFootprint(room, bounds, root);
    };
    const read = (x: number, stagePlane = false, visible = true) => {
      floor.begin({ models, objects, stagePlane, visibleIds: new Set(visible ? ["loc"] : []) });
      return floor.read(x, 0.2, 0);
    };

    mount(0.12);
    expect(read(-0.0001)).toBeCloseTo(0.12);
    expect(read(0.0001)).toBeCloseTo(0.16);
    expect(read(0.0001, false, false)).toBeNull();
    expect(read(0.0001, true, false)).toBe(-0.003);
    parent.visible = false;
    expect(read(0.0001)).toBeNull();
    parent.visible = true;
    expect(read(0.0001)).toBeCloseTo(0.16);
    parent.position.y = 0.2;
    expect(read(0.0001)).toBeCloseTo(0.36);
    parent.position.y = 0;
    forgetStageModelFootprint(room);
    room.clear();
    mount(0.28);
    expect(read(0.0001)).toBeCloseTo(0.32);
    objects.current.delete("loc");
    expect(read(0.0001)).toBeNull();
    expect(read(0.0001, true)).toBe(-0.003);
  });
});
