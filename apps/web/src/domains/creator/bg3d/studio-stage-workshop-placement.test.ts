import { Box3, BoxGeometry, Mesh, MeshBasicMaterial } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { importStageActors, readStageImportLayout, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { placeBundleCast } from "./studio-stage-cast-placement";
import { CERAMIC_WORKSHOP, WORKSHOP_CAST, WORKSHOP_SCENE } from "./studio-stage-workshop";
import { isWorkshopShelfHash, planWorkshopShelf } from "./studio-stage-workshop-placement";

// 배포본의 원본·권리 검사는 studio-stage-bundled-import.test.ts에서 실제 파일로 검증한다.
vi.mock("./studio-stage-bundled-records", () => ({
  fetchBundledStageFile: async () => new File([], "shelf.glb", { type: "model/gltf-binary" }),
}));

const entry = CERAMIC_WORKSHOP;
const hash = "sha256:" + entry.sha256;
const view = {
  projection: "perspective", position: [0, 1.4, 6], target: [0, 1, 0], up: [0, 1, 0], fovDegrees: 37,
} as const;
const meshes: Mesh<BoxGeometry, MeshBasicMaterial>[] = [];

function box(width: number, height: number, depth: number, x: number, z: number) {
  const mesh = new Mesh(new BoxGeometry(width, height, depth), new MeshBasicMaterial());
  mesh.position.set(x, height / 2, z);
  meshes.push(mesh);
  return mesh;
}

afterEach(() => {
  for (const mesh of meshes.splice(0)) {
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

function place(host: StudioStageSpawnerHostLike) {
  const [item] = planWorkshopShelf([{ entry }])?.(readStageImportLayout(host, "set")) ?? [];
  if (!item?.positionOffset || !item.footprintMeters || item.rotationYRadians === undefined) {
    throw new Error("선반의 위치와 방향을 찾지 못했어요.");
  }
  const [x, y, z] = item.positionOffset;
  expect(y).toBe(0);
  const [width, depth] = item.footprintMeters;
  const mesh = box(width, 2.21, depth, x, z);
  mesh.rotation.y = item.rotationYRadians;
  return { mesh, bounds: new Box3().setFromObject(mesh) };
}

describe("도예 공방의 선반과 배우를 따로 배치하기", () => {
  it("단독 선반만 빈 무대의 추천 위치로 놓고 묶음·교체·사용자가 지정한 좌표는 지킨다", () => {
    const [shelf] = planWorkshopShelf([{ entry }])?.() ?? [];
    expect(shelf).toMatchObject({ positionOffset: [0, 0, -1.02], rotationYRadians: 0, footprintMeters: [3.787775, 0.862052] });
    expect(planWorkshopShelf(WORKSHOP_SCENE.models)).toBeUndefined();
    expect(planWorkshopShelf([{ entry, positionOffset: [0, 0, 0] }])).toBeUndefined();
    expect(planWorkshopShelf([{ entry, rotationYRadians: 0 }])).toBeUndefined();
    expect(planWorkshopShelf([{ entry, replaceInstanceId: "old-shelf" }])).toBeUndefined();
    expect(planWorkshopShelf([{ entry: WORKSHOP_CAST[0] }])).toBeUndefined();
    expect(planWorkshopShelf([{ entry: { ...entry, sha256: "0".repeat(64) } }])).toBeUndefined();
    expect(isWorkshopShelfHash(hash)).toBe(true);
    expect(isWorkshopShelfHash(entry.id)).toBe(false);
    expect(isWorkshopShelfHash(null)).toBe(false);
  });

  it("측면 구도에서 두 사람의 가운데를 향해 선반을 돌리고 가장 뒤에 있는 사람까지 피한다", () => {
    const side = { ...view, position: [9, 1.4, 3], target: [2, 1, 3] } as const;
    const a = box(0.4, 1.72, 0.6, 2, 2.4), b = box(0.6, 1.85, 0.6, 1.5, 3.6);
    const { mesh, bounds } = place({
      customModels: [{ id: "a", modelId: "one" }, { id: "b", modelId: "two" }],
      genericModelClassifications: new Map([["one", "character"], ["two", "character"]]),
      primitiveObjectsRef: { current: new Map([["a", a], ["b", b]]) },
      viewportApiRef: { current: { readView: () => side } },
    });
    expect(mesh.rotation.y).toBeCloseTo(Math.PI / 2);
    expect(mesh.position.z).toBeCloseTo(3);
    expect(new Box3().setFromObject(b).min.x - bounds.max.x).toBeCloseTo(0.08);
    expect(a.position.x).toBe(2);
    expect(b.position.x).toBe(1.5);
  });

  it("배경이 있는 컷에서는 넓은 벽 앞과 배우 뒤의 여유 공간을 쓴다", () => {
    const actor = box(0.66, 1.8, 0.4, 0, 0), wall = box(6, 2.7, 0.5, 0, -1.675);
    const { bounds } = place({
      customModels: [{ id: "a", modelId: "person" }, { id: "w", modelId: "wall" }],
      genericModelClassifications: new Map([["person", "character"], ["wall", "prop"]]),
      primitiveObjectsRef: { current: new Map([["a", actor], ["w", wall]]) },
      viewportApiRef: { current: { readView: () => view } },
    });
    expect(bounds.min.z - new Box3().setFromObject(wall).max.z).toBeCloseTo(0.08);
    expect(new Box3().setFromObject(actor).min.z - bounds.max.z).toBeGreaterThan(0.08);
  });

  it("새 선반과 겹치는 다른 선반은 화면에서 가장 가까운 옆자리로 피한다", () => {
    const occupied = box(3.787775, 2.21, 0.862052, 3, -1.02);
    const { bounds } = place({
      customModels: [{ id: "existing", modelId: entry.id }],
      primitiveObjectsRef: { current: new Map([["existing", occupied]]) },
    });
    expect(new Box3().setFromObject(occupied).min.x - bounds.max.x).toBeCloseTo(0.08);
  });

  it.each([375 / 812, 1440 / 900])("화면비 %s에서 다시 연 선반 앞에 한 사람과 두 사람을 세운다", aspect => {
    const viewportApiRef = { current: { readFramingState: () => ({ view, viewportAspect: aspect }) } };
    const { mesh, bounds } = place({ viewportApiRef });
    const host = {
      viewportApiRef,
      customModels: [{ id: "shelves", modelId: "reopened", name: "작업대 옆 진열장" }],
      genericModelClassifications: new Map([["reopened", "prop"]]),
      primitiveObjectsRef: { current: new Map([["shelves", mesh]]) },
      attachmentByStorageModelIdRef: { current: new Map([["reopened", { hash }]]) },
    } satisfies StudioStageSpawnerHostLike;
    for (const heights of [[1.72], [1.72, 1.85]]) {
      const marks = placeBundleCast(host, [], heights);
      expect(marks).toHaveLength(heights.length);
      for (const { position: [x, y, z] } of marks ?? []) {
        expect(y).toBe(0);
        expect(z - bounds.max.z).toBeGreaterThanOrEqual(0.319);
        expect(Math.abs(x)).toBeLessThan(1.9);
      }
    }
  });

  it("가져오기 명령에 한 번만 반영하고 다운로드 도중 선택이 바뀌면 취소한다", async () => {
    const add = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const selectedIdsRef = { current: new Set<string>() };
    const host = { importMarketplaceModelFiles: add, selectedIdsRef };
    expect(await importStageActors(host, [{ entry }])).toBe(true);
    expect(add.mock.calls[0][4]).toMatchObject([{ classification: "prop", heightMeters: 2.21, position: [0, 0, -1.02] }]);
    expect(add.mock.calls[0][5]).toBeUndefined();
    const next = importStageActors(host, [{ entry }]);
    selectedIdsRef.current.add("other");
    expect(await next).toBe(false);
    expect(add).toHaveBeenCalledOnce();
  });
});
