import { Box3, BoxGeometry, Mesh, MeshBasicMaterial } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_STAGE_QUICK_PROP_CATALOG } from "./studio-stage-actor-catalog";
import { findStageActorSpace, importStageActors, readStageImportLayout, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { planStageBackdrop, stageBackdropForHash } from "./studio-stage-backdrop-placement";
import { placeBundleCast } from "./studio-stage-cast-placement";
import { CERAMIC_WORKSHOP, WORKSHOP_CAST, WORKSHOP_SCENE } from "./studio-stage-workshop";
import { placeStageImport } from "./studio-stage-scene-offset";
import { STAGE_BACKDROPS } from "./studio-stage-scenery";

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

function place(host: StudioStageSpawnerHostLike, selected = entry) {
  const [item] = planStageBackdrop([{ entry: selected }])?.(readStageImportLayout(host, "set")) ?? [];
  if (!item?.positionOffset || !item.footprintMeters || item.rotationYRadians === undefined || !selected.furnitureHeightMeters) {
    throw new Error("배경의 위치와 방향을 찾지 못했어요.");
  }
  const [x, y, z] = item.positionOffset;
  expect(y).toBe(0);
  const [width, depth] = item.footprintMeters;
  const mesh = box(width, selected.furnitureHeightMeters, depth, x, z);
  mesh.rotation.y = item.rotationYRadians;
  return { mesh, bounds: new Box3().setFromObject(mesh) };
}

describe("배경과 배우를 따로 배치하기", () => {
  it("단독 선반만 빈 무대의 추천 위치로 놓고 묶음·교체·사용자가 지정한 좌표는 지킨다", () => {
    const [shelf] = planStageBackdrop([{ entry }])?.() ?? [];
    expect(shelf).toMatchObject({ positionOffset: [0, 0, -1.02], rotationYRadians: 0, footprintMeters: [3.787775, 0.862052] });
    expect(planStageBackdrop(WORKSHOP_SCENE.models)).toBeUndefined();
    expect(planStageBackdrop([{ entry, positionOffset: [0, 0, 0] }])).toBeUndefined();
    expect(planStageBackdrop([{ entry, rotationYRadians: 0 }])).toBeUndefined();
    expect(planStageBackdrop([{ entry, replaceInstanceId: "old-shelf" }])).toBeUndefined();
    expect(planStageBackdrop([{ entry: WORKSHOP_CAST[0] }])).toBeUndefined();
    expect(planStageBackdrop([{ entry: { ...entry, sha256: "0".repeat(64) } }])).toBeUndefined();
    expect(stageBackdropForHash(hash)?.entry.id).toBe(entry.id);
    expect(stageBackdropForHash(entry.id)).toBeUndefined();
    expect(stageBackdropForHash(null)).toBeUndefined();
  });

  it.each(STAGE_BACKDROPS)("$entry.id 측면 구도에서 두 사람 가운데로 배경을 돌리고 뒷사람까지 피한다", ({ entry: selected }) => {
    const side = { ...view, position: [9, 1.4, 3], target: [2, 1, 3] } as const;
    const a = box(0.4, 1.72, 0.6, 2, 2.4), b = box(0.6, 1.85, 0.6, 1.5, 3.6);
    const { mesh, bounds } = place({
      customModels: [{ id: "a", modelId: "one" }, { id: "b", modelId: "two" }],
      genericModelClassifications: new Map([["one", "character"], ["two", "character"]]),
      primitiveObjectsRef: { current: new Map([["a", a], ["b", b]]) },
      viewportApiRef: { current: { readView: () => side } },
    }, selected);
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

  it.each(STAGE_BACKDROPS)("$entry.id 가져오기를 한 번만 반영하고 다운로드 도중 선택이 바뀌면 취소한다", async ({ asset, entry: selected }) => {
    const add = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const selectedIdsRef = { current: new Set<string>() };
    const host = { importMarketplaceModelFiles: add, selectedIdsRef };
    expect(await importStageActors(host, [{ entry: selected }])).toBe(true);
    const z = entry.id === selected.id ? -1.02 : -(asset.bounds[2] / 2 + 0.58);
    expect(add.mock.calls[0][4]).toMatchObject([{ classification: "prop", heightMeters: asset.bounds[1], position: [0, 0, z] }]);
    expect(add.mock.calls[0][5]).toBeUndefined();
    const next = importStageActors(host, [{ entry: selected }]);
    selectedIdsRef.current.add("other");
    expect(await next).toBe(false);
    expect(add).toHaveBeenCalledOnce();
  });
});

describe("검수한 배경과 개인 소품 구분", () => {
  it("공방과 새 배경 세 개만 등록하고 일반 가구는 뒷벽으로 삼지 않는다", () => {
    expect(STAGE_BACKDROPS.map(item => item.entry.id)).toEqual([
      CERAMIC_WORKSHOP.id, "moon-bookcase", "ceramic-market", "city-photo-kiosk", "teahouse-porch",
    ]);
    const bed = STUDIO_STAGE_QUICK_PROP_CATALOG.find(item => item.id === "stage-prop-bed");
    if (!bed) throw new Error("가구 카탈로그에 침대가 없습니다.");
    expect(planStageBackdrop([{ entry: bed }])).toBeUndefined();
    expect(placeBundleCast({
      customModels: [{ id: "bed", modelId: bed.id }],
      genericModelClassifications: new Map([[bed.id, "prop"]]),
      attachmentByStorageModelIdRef: { current: new Map([[bed.id, { hash: "sha256:" + bed.sha256 }]]) },
      primitiveObjectsRef: { current: new Map([["bed", box(2, 0.7, 1, 0, 0)]]) },
    }, [], [1.72])).toBeUndefined();
  });

  it.each(STAGE_BACKDROPS)("$entry.id 단독 기본 배치만 실측 규격을 쓰고 직접 지정한 위치·묶음은 보존한다", ({ asset, entry: selected }) => {
    const [width, height, depth] = asset.bounds;
    const plan = planStageBackdrop([{ entry: selected }])?.();
    expect(plan).toMatchObject([{
      footprintMeters: [width, depth], rotationYRadians: 0,
      positionOffset: [0, 0, selected.id === CERAMIC_WORKSHOP.id ? -1.02 : -(depth / 2 + 0.58)],
    }]);
    expect(planStageBackdrop([{ entry: selected }, { entry: WORKSHOP_CAST[0] }])).toBeUndefined();
    expect(planStageBackdrop([{ entry: selected, initialCamera: WORKSHOP_SCENE.models[0].initialCamera }])).toBeUndefined();
    expect(planStageBackdrop([{ entry: selected, footprintMeters: [width, depth] }])).toBeUndefined();
    expect(planStageBackdrop([{ entry: selected, positionOffset: [0, 0, 0] }])).toBeUndefined();
    expect(planStageBackdrop([{ entry: selected, rotationYRadians: 0 }])).toBeUndefined();
    expect(planStageBackdrop([{ entry: selected, replaceInstanceId: "keep-origin" }])).toBeUndefined();
    for (const edit of [{ id: "personal" }, { sha256: "0".repeat(64) }, { furnitureHeightMeters: height * 2 }]) {
      expect(planStageBackdrop([{ entry: { ...selected, ...edit } }])).toBeUndefined();
    }
    expect(stageBackdropForHash(asset.sha256)?.entry).toEqual(selected);
    expect(stageBackdropForHash(selected.sha256)).toBeUndefined();
  });

  it.each(STAGE_BACKDROPS)("$entry.id 이름과 ID가 같은 개인 파일, 충돌하는 첨부, 복제본과 숨긴 배경을 기준으로 삼지 않는다", ({ asset, entry: selected }) => {
    const personal = "sha256:" + "a".repeat(64);
    const model = { id: "instance", modelId: selected.id, name: selected.labelKo };
    const mesh = box(...asset.bounds, 0, 0);
    const mark = (extra: StudioStageSpawnerHostLike = {}) => placeBundleCast({
      customModels: [model], genericModelClassifications: new Map([[selected.id, "prop"]]),
      attachmentByStorageModelIdRef: { current: new Map([[selected.id, { hash: asset.sha256 }]]) },
      primitiveObjectsRef: { current: new Map([[model.id, mesh]]) },
      ...extra,
    }, [], [1.72]);
    expect(mark({ attachmentByStorageModelIdRef: { current: new Map([[selected.id, { hash: personal }]]) } })).toBeUndefined();
    expect(mark({ modelLibrary: [{ id: selected.id, contentHash: personal }] })).toBeUndefined();
    expect(mark({ attachmentByStorageModelIdRef: { current: new Map() } })).toBeUndefined();
    for (const changes of [{ parentId: "group" }, { linkedSourceId: "master" }, { visible: false }]) {
      expect(mark({ customModels: [{ ...model, ...changes }] })).toBeUndefined();
    }
    expect(mark({ readyCloneIds: new Set() })).toEqual([]);
    expect(mark({ failedCloneIds: new Set([model.id]) })).toEqual([]);
  });

  it.each(STAGE_BACKDROPS)("$entry.id 다시 연 사선 구도와 변경된 배율에서도 배우와 외부 GLB를 실제 앞면에 맞춘다", ({ asset, entry: selected }) => {
    const diagonal = { ...view, position: [6, 1.4, 6] } as const;
    const { mesh } = place({ viewportApiRef: { current: { readView: () => diagonal } } }, selected);
    expect(mesh.rotation.y).toBeCloseTo(Math.PI / 4);
    mesh.scale.set(1.18, 1, 1.25);
    const front = (mesh.position.x + mesh.position.z) / Math.SQRT2 + asset.bounds[2] * 1.25 / 2;
    const model = { id: "back", modelId: "reopened", name: "새 이름" };
    for (const viewportAspect of [375 / 812, 1440 / 900]) {
      const host = {
        viewportApiRef: { current: { readFramingState: () => ({ view: diagonal, viewportAspect }) } },
        customModels: [model], modelLibrary: [{ id: model.modelId, contentHash: asset.sha256 }],
        primitiveObjectsRef: { current: new Map([[model.id, mesh]]) },
      } satisfies StudioStageSpawnerHostLike;
      for (const heights of [[1.72], [1.72, 1.85]]) {
        const marks = placeBundleCast(host, [], heights);
        expect(marks).toHaveLength(heights.length);
        for (const { position: [x, y, z] } of marks ?? []) {
          expect(y).toBe(0);
          expect((x + z) / Math.SQRT2 - front).toBeCloseTo(0.32, 5);
        }
      }
      const layout = findStageActorSpace(host, 1.72)?.stageLayout;
      if (!layout) throw new Error("외부 인물의 발점을 계산하지 못했어요.");
      expect(layout.obstacles).toHaveLength(1);
      expect(layout.obstacles[0].halfDepth).toBeCloseTo(asset.bounds[2] * 1.25 / 2, 5);
      expect(layout.obstacles[0].halfWidth).toBeCloseTo(asset.bounds[0] * 1.18 / 2, 5);
      const { position: [x, , z] } = placeStageImport(layout, 0.72, 0.64, 1.72);
      expect((x + z) / Math.SQRT2 - front).toBeCloseTo(0.4, 5);
    }
  });
});
