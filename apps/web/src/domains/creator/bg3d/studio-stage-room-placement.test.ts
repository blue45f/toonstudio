import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene as ThreeScene, Vector3, type Object3D } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_BUNDLED_SCENE_PROP_CATALOG, StudioMultiObjectLayoutManager, type Studio3DObjectInstance,
} from "../workspace/multi-object-layout";
import { studioRoomObjectSize } from "../workspace/studio-room-object-size";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { createStudioBg3dImportedInstances, planStudioBg3dImportPlacements } from "./studio-bg3d-import-placement";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { createStudioBg3dThreeStaticInstanceBatch } from "./studio-bg3d-three-instancing";
import { loadStageActor, loadStageMesh } from "./studio-stage-actor.test-fixture";
import { getStageLocationMarks } from "./studio-stage-actor-marks";
import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { illustratedStageEntry } from "./studio-stage-illustrated-models";
import { registerStudioStageFramingBatch } from "./studio-stage-instanced-framing";
import { resolveStageLayoutCatalog } from "./studio-stage-layout-catalog";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { arrangeStageRoom, createStageRoomHeightResolver, type StageRoomSpec } from "./studio-stage-room-clearance";
import { placeStageRoomLayout } from "./studio-stage-room-placement";
import { stageSupportRooms } from "./studio-stage-support-surface";

const publicDir = join(import.meta.dirname, "../../../../public");
type Importer = NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>;
type Scene = NonNullable<NonNullable<StudioStageSpawnerHostLike["physicsRuntimeSourceRef"]>["current"]>;

function item(id: string, change?: Partial<Studio3DObjectInstance>): Studio3DObjectInstance {
  return {
    id, name: "목록에서 바꾼 이름", modelUrl: "/assets/3d/round_table.glb",
    position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, ...change,
  };
}

function classroomWithTable() {
  return [...new StudioMultiObjectLayoutManager().loadPreset("classroom"), item("round")];
}

function fixture() {
  const caller = new AbortController(), modal = new AbortController();
  const selectedIdsRef = { current: new Set(["lead"]) };
  const placementTokenSequenceRef = { current: 0 };
  const original = {
    document: { nodes: [], shots: [] }, primitives: [{ id: "wall" }],
    customModels: [{ id: "lead", modelId: "character" }],
  };
  const source: { current: Scene } = { current: original };
  const isCurrent = vi.fn(() => true);
  const beginStageImport = vi.fn(() => ({ signal: modal.signal, isCurrent, allowInitialCamera: true }));
  const fetchAsset = vi.spyOn(globalThis, "fetch").mockImplementation(async input => {
    const url = new URL(String(input), "https://toonstudio.local");
    return new Response(Uint8Array.from(readFileSync(join(publicDir, url.pathname))));
  });
  const importer = vi.fn<Importer>(async (files, _rights, signal, mount, placements, _camera, _replacement, current) => {
    if (!current?.() || signal?.aborted) return false;
    const plan = planStudioBg3dImportPlacements(files, new Set<File>(), files.map(primary => ({
      primary, primaryPath: primary.name, format: "glb" as const,
    })), placements);
    // 1m 모형을 2m로 정규화한 캐시. 실제 가져오기 코드가 모든 복제본의 원래 단위와 접점을 돌려놓아야 한다.
    const mesh = new Mesh(new BoxGeometry().translate(0, 0.5, 0), new MeshBasicMaterial());
    const root = new Group().add(mesh);
    root.scale.setScalar(2);
    try {
      const models = files.flatMap((file, index) => createStudioBg3dImportedInstances(
        file.name, index, [1, 1, 1], { root, normalizationScale: 2, joints: [] }, mount, plan[index],
      ));
      source.current = { ...source.current, customModels: [...(source.current.customModels ?? []), ...models] };
      return true;
    } finally {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  });
  const host = {
    physicsRuntimeSourceRef: source, selectedIdsRef, placementTokenSequenceRef, beginStageImport,
    importMarketplaceModelFiles: importer,
  } satisfies StudioStageSpawnerHostLike;
  const place = (items: readonly Studio3DObjectInstance[]) => placeStageRoomLayout(host, items, caller.signal);
  return { host, caller, modal, original, source, place, isCurrent, beginStageImport, fetchAsset, importer };
}

afterEach(() => { vi.restoreAllMocks(); });

async function roomItem(url: string, positionOffset: StageRoomSpec["positionOffset"]): Promise<StageRoomSpec> {
  const catalog = await resolveStageLayoutCatalog([url], new AbortController().signal);
  const entry = catalog.get(url);
  if (!entry) throw new Error("소품의 제작 기록이 없습니다.");
  return { entry, positionOffset, rotationYRadians: 0 };
}

describe("세트와 배경의 바닥 맞춤", () => {
  const mug = "/assets/3d/everyday_mug.glb";
  const table = "/assets/3d/round_table.glb";

  for (const profile of ["desktop", "mobile"] as const) {
    it(profile + " 방향을 바꾸거나 바닥에 다시 붙여도 머그컵과 복제본의 높이 기준은 작업실 바닥이다", async () => {
      const f = fixture();
      const model = illustratedStageEntry("comic-loft", profile);
      const { root } = await loadStageMesh(model.assetUrl);
      const room = new Group().add(root);
      room.updateMatrixWorld(true);
      rememberStageModelFootprint(room, new Box3().setFromObject(root, true), root);
      f.source.current = { ...f.original, customModels: [{ id: "room", modelId: "loft" }] };
      f.host.selectedIdsRef.current = new Set(["room"]);
      const host = {
        ...f.host, primitiveObjectsRef: { current: new Map([["room", room]]) },
        attachmentByStorageModelIdRef: { current: new Map([["loft", { hash: "sha256:" + model.sha256 }]]) },
      };
      const list = new StudioMultiObjectLayoutManager();
      const first = list.addObject(item("first", { modelUrl: mug, position: [-0.75, .01, .18] }));
      list.snapToFloor(first.id);
      const yaw = Math.PI / 12;
      list.addObject(item("next", { modelUrl: mug, position: [-0.59, 0, .24], rotation: [0, yaw, 0] }));
      list.addObject(item("raised", { modelUrl: mug, position: [-0.45, .01, .18] }));
      const before = list.getAllObjects();
      expect(await placeStageRoomLayout(host, before, f.caller.signal)).toBe(true);
      const [plan] = f.importer.mock.calls[0][4] ?? [];
      const floor = expect.closeTo(.16345, 5);
      expect(plan).toMatchObject({
        position: [-.75, floor, .18],
        additionalPlacements: [
          { position: [-.59, floor, .24], rotationYRadians: yaw },
          { position: [-.45, expect.closeTo(.17345, 5), .18] },
        ],
      });
      expect(list.getAllObjects().map(obj => obj.position[1])).toEqual([0, 0, .01]);
    }, 20_000);

    it(profile + " 새벽 작업실 바닥 위로 컵을 올린 뒤 인물의 발을 피한다", async () => {
      const model = illustratedStageEntry("comic-loft", profile);
      const { root } = await loadStageMesh(model.assetUrl);
      const room = new Group().add(root);
      room.updateMatrixWorld(true);
      rememberStageModelFootprint(room, new Box3().setFromObject(root, true), root);
      const actor = new Mesh(new BoxGeometry(0.44, 1.6, 0.38).translate(0, 0.8, 0), new MeshBasicMaterial());
      actor.position.set(-0.59, 0.16345, 0.24);
      const host = {
        customModels: [{ id: "room", modelId: "loft" }, { id: "lead" }],
        attachmentByStorageModelIdRef: { current: new Map([["loft", { hash: "sha256:" + model.sha256 }]]) },
        primitiveObjectsRef: { current: new Map<string, Object3D>([["room", room], ["lead", actor]]) },
      };
      try {
        const cup = await roomItem(mug, [-0.75, 0, 0.18]);
        const [{ positionOffset: [x, y, z] }] = arrangeStageRoom(host, [cup]);
        expect(y).toBeCloseTo(0.16345, 5);
        expect(Math.abs(x + 0.59) > 0.3 || Math.abs(z - 0.24) > 0.27).toBe(true);
        expect(cup.positionOffset).toEqual([-0.75, 0, 0.18]);
      } finally { actor.geometry.dispose(); actor.material.dispose(); }
    }, 20_000);
  }

  it.each(["seoul_subway_platform", "classroom_art_studio", "coastal_signal_station"])(
    "%s를 돌리고 높인 장면에서 물건이 배우와 같은 면에 닿는다", async name => {
      const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === name + ".glb");
      const mark = asset && getStageLocationMarks(asset.fileName)?.wide.solo;
      if (!asset || !mark) throw new Error("장소와 첫 배역 자리가 필요합니다.");
      const { root } = await loadStageMesh(asset.url);
      const room = new Group().add(root);
      room.updateMatrixWorld(true);
      rememberStageModelFootprint(room, new Box3().setFromObject(root, true), root);
      room.position.set(0.3, 0.6, 0.7);
      room.scale.setScalar(1.25);
      room.rotation.y = -0.8;
      const host = {
        customModels: [{ id: "location", modelId: asset.id }],
        primitiveObjectsRef: { current: new Map([["location", room]]) },
      };
      const [support] = stageSupportRooms(host);
      const point = new Vector3(...mark).applyMatrix4(support.sourceToWorld);
      const cup = await roomItem(mug, [point.x, 0, point.z]);
      const [placed] = arrangeStageRoom(host, [cup]);
      expect(placed.positionOffset[1]).toBeGreaterThan(0.5);
      expect(placed.positionOffset[1]).toBeCloseTo(point.y, 3);
      const drone = await roomItem("/assets/3d/scifi_drone_bot.glb", [point.x, 1.6, point.z]);
      const manual = createStageRoomHeightResolver(host)(drone.positionOffset);
      expect(manual[1]).toBeCloseTo(point.y + 1.6, 3);
      for (const rotationYRadians of [0, Math.PI / 12]) {
        const [raised] = arrangeStageRoom(host, [{ ...drone, rotationYRadians }]);
        expect(raised.positionOffset).toEqual(manual);
      }
    }, 20_000,
  );

  it.each([-1, 1])("좁은 승강장 끝에서는 바닥 밖 후보를 버리고 열린 방향(%i)에 놓는다", async sign => {
    const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === "seoul_subway_platform.glb");
    if (!asset) throw new Error("승강장 배경이 없습니다.");
    const slab = new Mesh(new BoxGeometry(3.6, 0.12, 1.2).translate(sign * 1.2, 0.06, 0), new MeshBasicMaterial());
    const box = new Mesh(new BoxGeometry(1, 1, 1).translate(0, 0.62, 0), slab.material);
    const room = new Group().add(slab);
    room.updateMatrixWorld(true);
    rememberStageModelFootprint(room, new Box3(new Vector3(-3, 0, -1), new Vector3(3, asset.bounds[1], 1)), slab);
    const host = {
      customModels: [{ id: "room", modelId: asset.id }, { id: "chest", locked: true }],
      primitiveObjectsRef: { current: new Map<string, Object3D>([["room", room], ["chest", box]]) },
    };
    try {
      const desk = await roomItem(table, [0, 0, 0]);
      const [{ positionOffset: [x, y, z] }] = arrangeStageRoom(host, [desk]);
      expect(x * sign).toBeGreaterThan(1);
      expect(x * sign).toBeLessThan(1.2);
      expect(y).toBeCloseTo(0.12);
      expect(z).toBe(0);
    } finally {
      slab.geometry.dispose();
      box.geometry.dispose();
      slab.material.dispose();
    }
  });

  function steppedPlatform(seam = 0) {
    const f = fixture();
    const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === "seoul_subway_platform.glb");
    if (!asset) throw new Error("승강장 배경이 없습니다.");
    const a = new Mesh(new BoxGeometry(2, 0.12, 4).translate(seam - 1, 0.06, 0), new MeshBasicMaterial());
    const b = new Mesh(new BoxGeometry(2, 0.12, 4).translate(seam + 1, 0.09, 0), a.material);
    const root = new Group().add(a, b);
    const room = new Group().add(root);
    room.updateMatrixWorld(true);
    rememberStageModelFootprint(room, new Box3(new Vector3(seam - 2, 0, -2), new Vector3(seam + 2, asset.bounds[1], 2)), root);
    f.source.current = { ...f.original, customModels: [{ id: "room", modelId: asset.id }] };
    f.host.selectedIdsRef.current = new Set(["room"]);
    const host = { ...f.host, primitiveObjectsRef: { current: new Map([["room", room]]) } };
    return { f, host, dispose() {
      a.geometry.dispose();
      b.geometry.dispose();
      a.material.dispose();
    } };
  }

  it("디저트 찻상의 의자만 돌리면 단차 양쪽의 간식은 같은 테이블을 기준으로 배치한다", async () => {
    const { f, host, dispose } = steppedPlatform(0.08);
    const list = new StudioMultiObjectLayoutManager();
    try {
      const items = list.loadPreset("dessert_ramen_bar");
      const chair = items.find(item => item.modelUrl.endsWith("/chair.glb"));
      const cup = items.find(item => item.modelUrl.endsWith("/bubble_tea.glb"));
      if (!chair || !cup) throw new Error("디저트 찻상에 의자와 버블티가 필요합니다.");
      expect(list.updateTransform(chair.id, chair.position, Math.PI / 12)).toBeTruthy();
      // 버블티 바로 아래의 지반은 테이블 중심 아래의 지반보다 3cm 높다.
      expect(createStageRoomHeightResolver(host)(cup.position)[1]).toBeCloseTo(cup.position[1] + 0.15, 5);
      expect(await placeStageRoomLayout(host, list.getPlacementObjects(), f.caller.signal)).toBe(true);
      expect(f.importer).toHaveBeenCalledOnce();
      const placements = f.importer.mock.calls[0][4] ?? [];
      expect(placements).toHaveLength(5);
      for (const [index, item] of list.getAllObjects().entries()) {
        const placement = placements[index];
        expect(placement.position?.[1], item.name).toBeCloseTo(item.position[1] + 0.12, 5);
        expect(placement.rotationYRadians ?? 0).toBeCloseTo(item.rotation[1], 5);
        expect(placement).not.toHaveProperty("tablePosition");
      }
    } finally {
      dispose();
    }
  });

  it("단차 위의 수동 배치에서 원본과 복제한 컵은 연결을 푼 뒤에만 각자의 바닥을 따른다", async () => {
    const { f, host, dispose } = steppedPlatform();
    const list = new StudioMultiObjectLayoutManager();
    try {
      const desk = list.addCatalogProp("prop_round_table");
      const cup = list.addCatalogProp("prop_everyday_mug");
      if (!cup || !desk || !list.duplicateObject(cup.id)) throw new Error("테이블과 머그컵 두 개가 필요합니다.");
      list.updateTransform(desk.id, [-0.1, 0, 0], 0);
      const objects = list.getPlacementObjects();
      const [, left, right] = objects;
      expect(left.position[0] * right.position[0]).toBeLessThan(0);
      expect(left.tablePosition).toEqual([-0.1, 0, 0]);
      expect(right.tablePosition).toEqual(left.tablePosition);
      expect(await placeStageRoomLayout(host, objects, f.caller.signal)).toBe(true);
      const [placed, cups] = f.importer.mock.calls[0][4] ?? [];
      expect(placed.position?.[1]).toBeCloseTo(0.12);
      expect(cups.position?.[1]).toBeCloseTo(left.position[1] + 0.12, 5);
      expect(cups.additionalPlacements?.[0].position[1]).toBeCloseTo(right.position[1] + 0.12, 5);
      expect(cups.additionalPlacements?.[0]).not.toHaveProperty("tablePosition");
      list.releaseTabletopProps(desk.id);
      expect(list.getPlacementObjects().every(item => item.tablePosition === undefined)).toBe(true);
      const detached = list.getPlacementObjects().find(item => item.position[0] > 0);
      if (!detached) throw new Error("단차 위의 머그컵이 필요합니다.");
      expect(createStageRoomHeightResolver(host)(detached.position)[1]).toBeCloseTo(detached.position[1] + 0.15, 5);
    } finally {
      dispose();
    }
  });

  it("같은 높이에 있는 책상과 상판 위 모든 복제본을 함께 올리고 단차가 생기면 보류한다", async () => {
    const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(item => item.fileName === "seoul_subway_platform.glb");
    if (!asset) throw new Error("승강장 배경이 없습니다.");
    const left = new Mesh(new BoxGeometry(2, 0.12, 4).translate(-1, 0.06, 0), new MeshBasicMaterial());
    const right = new Mesh(new BoxGeometry(2, 0.12, 4).translate(1, 0.06, 0), left.material);
    const root = new Group().add(left, right);
    const room = new Group().add(root);
    room.updateMatrixWorld(true);
    rememberStageModelFootprint(room, new Box3(new Vector3(-2, 0, -2), new Vector3(2, asset.bounds[1], 2)), root);
    const host = {
      customModels: [{ id: "room", modelId: asset.id }],
      primitiveObjectsRef: { current: new Map([["room", room]]) },
    };
    try {
      const desk = await roomItem(table, [0, 0, 0]);
      const cups = { ...await roomItem(mug, [0.18, 0.75, 0]), additionalPlacements: [
        { position: [-0.18, 0.75, 0], rotationYRadians: 1.1 },
      ] } as const;
      const [base, placed] = arrangeStageRoom(host, [desk, cups]);
      expect(base.positionOffset[1]).toBeCloseTo(0.12);
      expect(placed.positionOffset[1]).toBeCloseTo(0.87);
      expect(placed.additionalPlacements?.[0].position[1]).toBeCloseTo(0.87);
      expect(placed.additionalPlacements?.[0].rotationYRadians).toBe(1.1);
      right.position.y = 0.15;
      expect(() => arrangeStageRoom(host, [desk, cups])).toThrow(expect.objectContaining({ name: "StageRoomClearanceError" }));
      expect(cups.positionOffset[1]).toBe(0.75);
    } finally {
      left.geometry.dispose();
      right.geometry.dispose();
      left.material.dispose();
    }
  });
});

describe("좌표를 손대지 않은 세트의 자동 배치", () => {
  it("원점의 시안에게 찻상과 교실을 차례로 놓아도 인물과 먼저 놓인 세트를 침범하지 않는다", async () => {
    const f = fixture();
    const { root, entry } = await loadStageActor("sian", "mobile");
    if (!entry.defaultHeightMeters) throw new Error("시안의 신장이 필요해요.");
    const [lead] = createStudioBg3dImportedInstances(entry.id, 0, [1, 1, 1],
      { root, joints: collectStudioBg3dThreeJoints(root), normalizationScale: 1 }, undefined, {
        classification: "character", heightMeters: entry.defaultHeightMeters, position: [0, 0, 0],
        relaxedPose: true, poseId: "relaxed-stand",
      });
    createStudioBg3dThreePoseController(root).applyFromRestPose(lead.pose);
    const body = new Group().add(root);
    body.position.set(...lead.position);
    body.scale.set(...lead.scale);
    body.rotation.set(...lead.rotation);
    body.updateMatrixWorld(true);
    const locked = { ...lead, locked: true };
    f.source.current = { ...f.original, primitives: [], customModels: [locked] };
    f.host.selectedIdsRef.current = new Set([lead.id]);
    const roots = new Map<string, Object3D>([[lead.id, body]]);
    const host = { ...f.host, primitiveObjectsRef: { current: roots } };
    const geometry = new BoxGeometry().translate(0, 0.5, 0), material = new MeshBasicMaterial();
    const committed = vi.fn();
    try {
      for (const preset of ["dessert_ramen_bar", "classroom", "classroom"]) {
        const items = new StudioMultiObjectLayoutManager().loadPreset(preset);
        const original = structuredClone(items);
        const previous = f.source.current.customModels ?? [];
        const occupied = [...roots.values()].map(object => new Box3().setFromObject(object));
        expect(await placeStageRoomLayout(host, items, f.caller.signal, committed, true)).toBe(true);
        const after = f.source.current.customModels ?? [];
        expect(after.slice(0, previous.length)).toEqual(previous);
        expect(after[0]).toBe(locked);
        expect(items).toEqual(original);
        const added = after.slice(previous.length);
        expect(added).toHaveLength(5);
        const first = added[0].position;
        if (!first) throw new Error("세트의 첫 자리가 없어요.");
        const dx = first[0] - items[0].position[0], dz = first[2] - items[0].position[2];
        if (preset === "dessert_ramen_bar" || previous.length > 6) expect(Math.hypot(dx, dz)).toBeGreaterThan(0);
        expect(Math.hypot(dx, dz)).toBeLessThanOrEqual(3);
        const order = preset === "classroom" ? [0, 1, 3, 2, 4] : [0, 1, 2, 3, 4];
        for (const [index, model] of added.entries()) {
          const object = items[order[index]];
          const size = studioRoomObjectSize(object.modelUrl);
          if (!size || !model.position || !model.rotation) throw new Error("소품의 실측 경계가 없어요.");
          const [x, y, z] = object.position;
          expect(model.position[0]).toBeCloseTo(x + dx, 7);
          expect(model.position[1]).toBe(y);
          expect(model.position[2]).toBeCloseTo(z + dz, 7);
          expect(model.rotation).toEqual(object.rotation);
          const mesh = new Mesh(geometry, material);
          mesh.position.set(...model.position);
          mesh.rotation.set(...model.rotation);
          mesh.scale.set(...size);
          const bounds = new Box3().setFromObject(mesh);
          for (const box of occupied) expect(bounds.intersectsBox(box), object.name).toBe(false);
          roots.set(model.id, mesh);
        }
      }
      expect(f.importer).toHaveBeenCalledTimes(3);
      expect(committed).toHaveBeenCalledTimes(3);
      expect(f.importer.mock.calls.every(args => !args[5] && !args[6])).toBe(true);
    } finally { geometry.dispose(); material.dispose(); }
  });

  it("한 번에 렌더하는 잠긴 물체가 두 번째 의자 자리에만 있어도 교실 전체가 옮겨진다", async () => {
    const f = fixture();
    const items = new StudioMultiObjectLayoutManager().loadPreset("classroom");
    const models = [items[4].position, [8, 0, 8] as const].map((position, i) => ({
      id: "fixed-" + i, modelId: "prop-stand", locked: true, position, rotation: [0, 0, 0], scale: [1, 1, 1],
    } as const));
    f.source.current = { ...f.original, primitives: [], customModels: models };
    const host = { ...f.host, primitiveObjectsRef: { current: new Map<string, Object3D>() } };
    const stand = new Mesh(new BoxGeometry(.05, 1, .05).translate(0, .5, 0), new MeshBasicMaterial());
    const batch = createStudioBg3dThreeStaticInstanceBatch(new Group().add(stand), models);
    if (!batch.ok) throw new Error(batch.code);
    new ThreeScene().add(batch.root);
    const release = registerStudioStageFramingBatch(host.primitiveObjectsRef, batch, models);
    try {
      expect(await placeStageRoomLayout(host, items, f.caller.signal, undefined, true)).toBe(true);
      const placements = f.importer.mock.calls[0][4];
      const shifted = placements?.[2].additionalPlacements?.[0].position;
      if (!shifted) throw new Error("추가 의자 위치가 없어요.");
      const dx = shifted[0] - items[4].position[0], dz = shifted[2] - items[4].position[2];
      expect(Math.hypot(dx, dz)).toBeGreaterThan(.2);
      expect(placements?.[0].position?.[0]).toBeCloseTo(dx);
      expect(placements?.[0].position?.[2]).toBeCloseTo(items[0].position[2] + dz);
    } finally {
      release();
      batch.dispose();
      stand.geometry.dispose();
      stand.material.dispose();
    }
  });

  it("높이 맞춤과 회전을 함께 반영하고 상판보다 높은 천장 장식은 피하지 않는다", async () => {
    const url = "/assets/3d/refined-v8/desk.glb";
    const entry = (await resolveStageLayoutCatalog([url], new AbortController().signal)).get(url);
    const size = studioRoomObjectSize(url);
    if (!entry || !size) throw new Error("책상 카탈로그가 필요해요.");
    const [width, height, depth] = size;
    expect(width).toBeGreaterThan(depth);
    const spec = {
      entry: { ...entry, defaultHeightMeters: null, furnitureHeightMeters: height * 2 },
      positionOffset: [0, 0, 0], rotationYRadians: Math.PI / 2,
    } as const;
    const obstacle = new Mesh(new BoxGeometry(.02, .02, .02), new MeshBasicMaterial());
    const host = { customModels: [{ id: "locked", locked: true }], primitiveObjectsRef: { current: new Map([["locked", obstacle]]) } };
    try {
      obstacle.position.set(0, height * 1.5, (width + depth) / 2);
      const [moved] = arrangeStageRoom(host, [spec]);
      expect(moved.positionOffset).not.toEqual(spec.positionOffset);
      expect(arrangeStageRoom(host, [{ ...spec, rotationYRadians: 0 }])[0].positionOffset).toEqual(spec.positionOffset);
      obstacle.position.y = 2 * height + .1;
      expect(arrangeStageRoom(host, [spec])[0].positionOffset).toEqual(spec.positionOffset);
    } finally { obstacle.geometry.dispose(); obstacle.material.dispose(); }
  });

  it("드론 아래 바닥의 머그컵은 라운지를 밀지 않고 비행 높이와 겹칠 때만 피한다", async () => {
    const items = new StudioMultiObjectLayoutManager().loadPreset("scifi_cyber_lounge");
    const catalog = await resolveStageLayoutCatalog(items.map(item => item.modelUrl), new AbortController().signal);
    const specs = items.map(item => {
      const entry = catalog.get(item.modelUrl);
      if (!entry) throw new Error("라운지 소품이 필요해요.");
      return { entry, positionOffset: item.position, rotationYRadians: item.rotation[1] };
    });
    const size = studioRoomObjectSize("/assets/3d/everyday_mug.glb");
    if (!size) throw new Error("머그컵 실측값이 필요해요.");
    const cup = new Mesh(new BoxGeometry(...size).translate(0, size[1] / 2, 0), new MeshBasicMaterial());
    const host = { customModels: [{ id: "cup", locked: true }], primitiveObjectsRef: { current: new Map([["cup", cup]]) } };
    try {
      cup.position.set(1.2, 0, -1);
      expect(arrangeStageRoom(host, specs)).toEqual(specs);
      cup.position.y = 1.6 - size[1] / 2;
      expect(arrangeStageRoom(host, specs)[0].positionOffset).not.toEqual(specs[0].positionOffset);
    } finally { cup.geometry.dispose(); cup.material.dispose(); }
  });

  it("원고 배우가 뻗은 팔까지 실측하며 이전 구도의 배우만 남으면 자동 배치를 보류한다", async () => {
    const actor = { elementId: "lead", runtimeKey: "lead", label: "주연", locked: true, sourceHash: "sha256:source",
      placementHash: "sha256:place", stageTransform: { position: [0, 0, 0], rotationY: 0 } } as const;
    const camera = new PerspectiveCamera();
    const arm = new Mesh(new BoxGeometry(.9, .15, .15).translate(.55, .65, 0), new MeshBasicMaterial());
    new ThreeScene().add(camera, arm);
    const host = { sharedCharacters: [actor], captureRef: { current: { camera } } };
    const unregister = registerStudioSixPassActor(arm, actor);
    try {
      const url = "/assets/3d/round_table.glb";
      const entry = (await resolveStageLayoutCatalog([url], new AbortController().signal)).get(url);
      if (!entry) throw new Error("찻상 카탈로그가 필요해요.");
      const spec = { entry, positionOffset: [1, 0, 0], rotationYRadians: 0 } as const;
      expect(arrangeStageRoom(host, [spec])[0].positionOffset).not.toEqual(spec.positionOffset);
      const moved = { ...actor, placementHash: "sha256:moved" } as const;
      expect(() => arrangeStageRoom({ ...host, sharedCharacters: [moved] }, [spec]))
        .toThrowError(expect.objectContaining({ name: "StageRoomClearanceError" }));
    } finally { unregister?.(); arm.geometry.dispose(); arm.material.dispose(); }
  });

  it.each(["다시 렌더", "이동", "연결 해제", "원본 교체", "준비 중", "확정 직전 이동"])(
    "선택과 배경이 그대로여도 실측한 원고 인물을 재확인한다 (%s)", async change => {
      const f = fixture();
      const scene = { ...f.original, primitives: [], customModels: [] };
      f.source.current = scene;
      f.host.selectedIdsRef.current.clear();
      const actor = { elementId: "lead", runtimeKey: "lead", label: "주연", locked: false, sourceHash: "sha256:source",
        placementHash: "sha256:before", stageTransform: { position: [2, 0, 0], rotationY: 0 } } as const;
      const moved = { ...actor, placementHash: "sha256:after", stageTransform: { position: [0, 0, 0], rotationY: 0 } } as const;
      const camera = new PerspectiveCamera();
      const body = new Mesh(new BoxGeometry(.4, 1.6, .4), new MeshBasicMaterial());
      body.position.set(2, .8, 0);
      new ThreeScene().add(camera, body);
      const release = registerStudioSixPassActor(body, actor);
      let cast: StudioStageSpawnerHostLike["sharedCharacters"] = [actor];
      const statuses: { lead: "ready" | "loading" } = { lead: "ready" };
      const host = {
        ...f.host, captureRef: { current: { camera } }, effectiveSelectedSharedCharacterElementId: actor.elementId,
        get sharedCharacters() { return cast; }, sharedCharacterStatuses: statuses,
      };
      const committed = vi.fn();
      const table = item("table");
      f.fetchAsset.mockImplementationOnce(async () => {
        cast = [{ ...actor }];
        if (change === "이동") cast = [moved];
        if (change === "연결 해제") cast = [];
        if (change === "원본 교체") cast = [{ ...actor, sourceHash: "sha256:other" }];
        if (change === "준비 중") statuses.lead = "loading";
        return new Response(Uint8Array.from(readFileSync(join(publicDir, table.modelUrl))));
      });
      if (change === "확정 직전 이동") f.importer.mockImplementationOnce(async (...args) => {
        expect(args[7]?.()).toBe(true);
        cast = [moved];
        return args[7]?.() ?? false;
      });
      try {
        const same = change === "다시 렌더";
        expect(await placeStageRoomLayout(host, [table], f.caller.signal, committed, true)).toBe(same);
        expect(f.fetchAsset).toHaveBeenCalledOnce();
        expect(f.importer).toHaveBeenCalledTimes(same || change === "확정 직전 이동" ? 1 : 0);
        expect(committed).toHaveBeenCalledTimes(same ? 1 : 0);
        if (!same) expect(f.source.current).toBe(scene);
      } finally { release?.(); body.geometry.dispose(); body.material.dispose(); }
    },
  );

  it("실측 대기 중이거나 멀리 밀려나는 자동 배치는 중단하고 직접 고친 위치는 허용한다", async () => {
    const f = fixture();
    const desk = new StudioMultiObjectLayoutManager();
    const items = desk.loadPreset("classroom");
    const committed = vi.fn();
    const wall = new Mesh(new BoxGeometry(12, 2, 12), new MeshBasicMaterial());
    const roots = new Map<string, Object3D>();
    const host = { ...f.host, primitiveObjectsRef: { current: roots } };
    const place = () => placeStageRoomLayout(host, items, f.caller.signal, committed, true);
    try {
      await expect(place()).rejects.toMatchObject({ name: "StageRoomClearanceError" });
      roots.set("wall", wall);
      roots.set("lead", wall.clone());
      await expect(place()).rejects.toMatchObject({ name: "StageRoomClearanceError" });
      expect(f.fetchAsset).not.toHaveBeenCalled();
      expect(committed).not.toHaveBeenCalled();
      expect(f.source.current).toBe(f.original);
      const position = [.17, 0, -.28] as const;
      desk.updateTransform(items[0].id, position, Math.PI / 2);
      expect(await placeStageRoomLayout(host, desk.getAllObjects(), f.caller.signal, committed)).toBe(true);
      expect(f.importer.mock.calls[0][4]?.[0]).toMatchObject({ position, rotationYRadians: Math.PI / 2 });
      expect(committed).toHaveBeenCalledOnce();
    } finally { wall.geometry.dispose(); wall.material.dispose(); }
  });
});

describe("배치 목록을 현재 장면에 추가", () => {
  it("교실 GLB 세 개를 한 번씩만 받아 기존 인물과 벽을 유지하며 다섯 자리를 한꺼번에 추가한다", async () => {
    const f = fixture();
    const items = new StudioMultiObjectLayoutManager().loadPreset("classroom");
    expect(await f.place(items)).toBe(true);
    expect(f.beginStageImport).toHaveBeenCalledOnce();
    expect(f.fetchAsset).toHaveBeenCalledTimes(3);
    expect(f.importer).toHaveBeenCalledOnce();
    const [files, rights, , , placements, camera, replacement] = f.importer.mock.calls[0];
    expect(files).toHaveLength(3);
    expect(rights).toMatchObject({ status: "public-domain", licenseName: "CC0-1.0" });
    expect(camera).toBeUndefined();
    expect(replacement).toBeUndefined();
    expect(placements?.map(p => p.additionalPlacements?.length ?? 0)).toEqual([0, 1, 1]);
    const models = f.source.current.customModels ?? [];
    expect(f.source.current.primitives).toBe(f.original.primitives);
    expect(models[0]).toBe(f.original.customModels[0]);
    expect(new Set(models.map(m => m.id)).size).toBe(6);
    expect(models.slice(1).map(m => [m.position, m.rotation, m.scale])).toEqual(
      [0, 1, 3, 2, 4].map(i => [items[i].position, items[i].rotation, [0.5, 0.5, 0.5]]),
    );
  });

  it("세 곳의 상판 높이와 방향을 다운로드 전에 복사하고 원고에는 등록된 이름을 사용한다", async () => {
    const f = fixture();
    const url = "/assets/3d/tea_set.glb";
    const point: [number, number, number] = [0.2, 0.75125, -0.08];
    const request = f.place([
      item("a", { modelUrl: url, position: [0, 0.75125, -0.08] }),
      item("b", { modelUrl: url, position: point, rotation: [0, -0.4, 0] }),
      item("c", { modelUrl: url, position: [1, 0.65, 2], rotation: [0, 1.2, 0] }),
    ]);
    point[1] = NaN;
    expect(await request).toBe(true);
    expect(f.fetchAsset).toHaveBeenCalledOnce();
    const placement = f.importer.mock.calls[0][4]?.[0];
    expect(placement?.label).toBeTruthy();
    expect(placement?.label).not.toBe(item("a").name);
    expect(placement?.heightMeters).toBeUndefined();
    expect(placement?.additionalPlacements).toEqual([
      { position: [0.2, 0.75125, -0.08], rotationYRadians: -0.4 },
      { position: [1, 0.65, 2], rotationYRadians: 1.2 },
    ]);
    expect(f.source.current.customModels?.[2]?.position).toEqual([0.2, 0.75125, -0.08]);
  });

  it("제작 기록에 물체 높이가 지정된 숄더백은 처음과 추가 자리의 높이가 같다", async () => {
    const f = fixture();
    const modelUrl = "/assets/3d/atelier_shoulder_bag.glb";
    expect(await f.place([item("a", { modelUrl }), item("b", { modelUrl, position: [1, 0, 0] })])).toBe(true);
    const first = f.importer.mock.calls[0][4]?.[0];
    expect(first?.heightMeters).toBeCloseTo(0.24095, 5);
    expect(first?.additionalPlacements?.[0]?.heightMeters).toBe(first?.heightMeters);
  });

  it("목록의 한 자리라도 승인되지 않았거나 배치 한도를 벗어나면 정상 소품도 받지 않는다", async () => {
    const f = fixture();
    const invalid: Partial<Studio3DObjectInstance>[] = [
      { id: "" }, { id: "a" }, { visible: false }, { position: [0, NaN, 0] }, { position: [10_001, 0, 0] },
      { rotation: [0.1, 0, 0] }, { rotation: [0, Infinity, 0] }, { rotation: [0, 0, 0.1] }, { scale: [1, 2, 1] },
      { modelUrl: "/assets/3d/potted_monstera.glb" }, { modelUrl: "/assets/3d/ramen_bowl.glb" },
      { modelUrl: "/assets/3d/round_table.glb?copy" }, { modelUrl: "https://example.invalid/table.glb" },
    ];
    expect(await f.place([])).toBe(false);
    for (const change of invalid) expect(await f.place([item("a"), item("b", change)])).toBe(false);
    expect(await f.place(["a", "b", "c", "d"].map(id => item(id)))).toBe(false);
    expect(await f.place(STUDIO_BUNDLED_SCENE_PROP_CATALOG.slice(0, 33).map(p => item(p.id, p)))).toBe(false);
    expect(f.fetchAsset).not.toHaveBeenCalled();
    expect(f.importer).not.toHaveBeenCalled();
    expect(f.source.current).toBe(f.original);
  });

  it("세션을 열기 전 취소·잠금과 카탈로그를 읽는 도중의 문서 교체를 모두 막는다", async () => {
    const f = fixture();
    const items = [item("a")];
    expect(await placeStageRoomLayout({ ...f.host, frozenCut: true }, items, f.caller.signal)).toBe(false);
    expect(await placeStageRoomLayout(f.host, items, AbortSignal.abort())).toBe(false);
    expect(f.beginStageImport).not.toHaveBeenCalled();
    const pending = f.place(items);
    f.source.current = { ...f.original, document: { nodes: [], shots: [] } };
    expect(await pending).toBe(false);
    expect(f.fetchAsset).not.toHaveBeenCalled();
    expect(f.importer).not.toHaveBeenCalled();
  });

  it("한 파일의 원본이 달라도 나머지만 따로 반영하지 않는다", async () => {
    const f = fixture();
    const altered = Uint8Array.from(readFileSync(join(publicDir, item("a").modelUrl)));
    altered[altered.length - 1] ^= 1;
    f.fetchAsset.mockResolvedValueOnce(new Response(altered));
    expect(await f.place([item("a"), item("b", { modelUrl: "/assets/3d/tea_set.glb" })])).toBe(false);
    expect(f.importer).not.toHaveBeenCalled();
    expect(f.source.current).toBe(f.original);
  });

  it("교실 원본 세 개의 응답 헤더만 받았을 때는 대기하고 본문 하나가 끝나면 다음 소품을 받는다", async () => {
    const f = fixture();
    const finish: (() => void)[] = [];
    f.fetchAsset.mockImplementation(async input => {
      const url = new URL(String(input), "https://toonstudio.local");
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) {
          finish.push(() => {
            controller.enqueue(Uint8Array.from(readFileSync(join(publicDir, url.pathname))));
            controller.close();
          });
        },
      }));
    });
    const pending = f.place(classroomWithTable());
    await vi.waitFor(() => expect(finish).toHaveLength(3));
    finish[1]();
    await vi.waitFor(() => expect(finish).toHaveLength(4));
    expect(f.importer).not.toHaveBeenCalled();
    for (const index of [3, 2, 0]) finish[index]();
    expect(await pending).toBe(true);
    expect(f.importer).toHaveBeenCalledOnce();
    expect(f.importer.mock.calls[0][0].map(file => file.name)).toEqual([
      "refined-v8-blackboard.glb", "refined-v8-desk.glb", "refined-v8-chair.glb", "original-3d-round-table.glb",
    ]);
  });

  it.each(["원본 오류", "목록 취소", "세션 종료"])("%s 시 진행 중인 전송과 대기 중인 네 번째 파일을 모두 중단한다", async reason => {
    const f = fixture();
    const stopped = vi.fn();
    f.fetchAsset.mockImplementation((_input, init) => new Promise<Response>((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) throw new Error("배치 요청의 취소 신호가 필요합니다.");
      signal.addEventListener("abort", () => { stopped(); reject(signal.reason); }, { once: true });
    }));
    if (reason === "원본 오류") f.fetchAsset.mockResolvedValueOnce(new Response(null, { status: 404 }));
    const pending = f.place(classroomWithTable());
    if (reason !== "원본 오류") {
      await vi.waitFor(() => expect(f.fetchAsset).toHaveBeenCalledTimes(3));
      (reason === "목록 취소" ? f.caller : f.modal).abort();
    }
    expect(await pending).toBe(false);
    expect(stopped).toHaveBeenCalledTimes(reason === "원본 오류" ? 2 : 3);
    expect(f.fetchAsset).toHaveBeenCalledTimes(3);
    expect(f.importer).not.toHaveBeenCalled();
    expect(f.source.current).toBe(f.original);
  });

  it.each(["목록 취소", "세션 종료", "다른 원고", "선택 변경", "다른 배치 요청"])("%s 시 내려받던 목록은 가져오지 않는다", async reason => {
    const f = fixture();
    f.fetchAsset.mockImplementationOnce(async () => {
      if (reason === "목록 취소") f.caller.abort();
      if (reason === "세션 종료") f.isCurrent.mockReturnValue(false);
      if (reason === "다른 원고") f.source.current = { ...f.original };
      if (reason === "선택 변경") f.host.selectedIdsRef.current.clear();
      if (reason === "다른 배치 요청") f.host.placementTokenSequenceRef.current++;
      return new Response(Uint8Array.from(readFileSync(join(publicDir, item("a").modelUrl))));
    });
    expect(await f.place([item("a")])).toBe(false);
    expect(f.fetchAsset).toHaveBeenCalledOnce();
    expect(f.importer).not.toHaveBeenCalled();
  });

  it("가져오기 중 원고가 바뀌거나 모달이 닫히면 확정 직전에도 보호한다", async () => {
    const f = fixture();
    f.importer.mockImplementationOnce(async (...args) => {
      expect(args[7]?.()).toBe(true);
      f.source.current = { ...f.original, document: { nodes: [], shots: [] } };
      expect(args[7]?.()).toBe(false);
      f.modal.abort();
      expect(args[2]?.aborted).toBe(true);
      return false;
    });
    expect(await f.place([item("a")])).toBe(false);
    expect(f.source.current.customModels).toBe(f.original.customModels);
  });

  it("보관함 표기를 기다리지 않고 이력 확정 시 한 번만 알리며 패널 종료로 표기를 중단하지 않는다", async () => {
    const f = fixture();
    const committed = vi.fn();
    const metadata = Promise.withResolvers<void>();
    f.importer.mockImplementationOnce(async (...args) => {
      args[8]?.();
      await metadata.promise;
      args[8]?.();
      return true;
    });
    const result = placeStageRoomLayout(f.host, [item("a")], f.caller.signal, committed);
    await vi.waitFor(() => expect(committed).toHaveBeenCalledOnce());
    f.caller.abort();
    expect(f.importer.mock.calls[0][2]?.aborted).toBe(false);
    metadata.resolve();
    expect(await result).toBe(true);
    expect(committed).toHaveBeenCalledOnce();
    expect(f.importer).toHaveBeenCalledOnce();
  });

  it("이미 이력에 반영된 묶음은 이후 취소나 보관함 오류가 나도 재시도하지 않는다", async () => {
    const f = fixture();
    f.importer.mockImplementationOnce(async (...args) => {
      args[8]?.();
      f.caller.abort();
      throw new Error("보관함 알림 실패");
    });
    expect(await f.place([item("a")])).toBe(true);
    expect(f.importer).toHaveBeenCalledOnce();
  });
});
