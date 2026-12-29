import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { Box3, Matrix4, Mesh, Raycaster, Texture, Vector3, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { describe, expect, it } from "vitest";

import {
  STUDIO_BLENDER_HERO_V12_PROP_CATALOG,
  STUDIO_BLENDER_LUMIERE_V16_PROP_CATALOG,
  STUDIO_BLENDER_PRECISION_BG_V14_PROP_CATALOG,
  STUDIO_BLENDER_ARTISAN_V15_PROP_CATALOG,
  STUDIO_BUNDLED_SCENE_PROP_CATALOG,
  STUDIO_KENNEY_BLOCKOUT_PROP_CATALOG,
  STUDIO_POLYHAVEN_PBR_PROP_CATALOG,
  STUDIO_REFINED_V8_PROP_CATALOG,
  STUDIO_ROOM_LAYOUT_PRESETS,
  STUDIO_SCENE_PROP_LAYOUT_PRESETS,
  StudioMultiObjectLayoutManager,
  findStudio3DPropCatalogEntry,
  type Studio3DObjectInstance,
} from "./multi-object-layout";
import { parseStudioCc0Catalog } from "../assets/cc0-asset-delivery";
import { isStudioPropModelSelectable } from "../vrm/studio-vrm-prop-quality-policy";

function modelIn(items: readonly Studio3DObjectInstance[], model: string) {
  const item = items.find(candidate => candidate.modelUrl.endsWith("/" + model + ".glb"));
  if (!item) throw new Error(model + " 모델이 세트에 없습니다.");
  return item;
}

// 배치기의 position은 회전 전 원본의 바닥 중심이 닿을 곳이다. 표면만 검사하고 텍스처는 디코딩하지 않는다.
async function placedModel(item: Studio3DObjectInstance) {
  const bytes = readFileSync(join(process.cwd(), "apps/web/public", item.modelUrl));
  const loader = new GLTFLoader().register(() => ({ name: "layout", loadTexture: async () => new Texture() }));
  const { scene } = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  const bounds = new Box3().setFromObject(scene, true);
  const base = bounds.getCenter(new Vector3()).setY(bounds.min.y);
  scene.rotation.y = item.rotation[1];
  scene.position.fromArray(item.position).sub(base.applyQuaternion(scene.quaternion));
  scene.updateMatrixWorld(true);
  return { scene, bounds: item.rotation[1] ? bounds.setFromObject(scene, true) : bounds.translate(scene.position) };
}

// 등받이와 몸통을 같은 방향에서 재야 회전된 경계 상자 모서리끼리의 겹침을 실제 침범으로 오인하지 않는다.
function partBounds(scene: Object3D, include: (mesh: Mesh, point: Vector3) => boolean, yaw = 0) {
  const bounds = new Box3(), point = new Vector3();
  const axes = new Matrix4().makeRotationY(-yaw);
  scene.traverse(mesh => {
    if (!(mesh instanceof Mesh)) return;
    const transform = new Matrix4().multiplyMatrices(axes, mesh.matrixWorld);
    const positions = mesh.geometry.getAttribute("position");
    for (let i = 0; i < positions.count; i++) {
      point.fromBufferAttribute(positions, i).applyMatrix4(transform);
      if (include(mesh, point)) bounds.expandByPoint(point);
    }
  });
  expect(bounds.isEmpty()).toBe(false);
  return bounds;
}

describe("StudioMultiObjectLayoutManager", () => {
  it("adds and duplicates 3D object instances", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const obj1 = manager.addObject({
      modelUrl: "/desk.glb",
      name: "책상",
      position: [0, 1, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
    });

    expect(obj1.id).toBeDefined();
    expect(manager.getAllObjects()).toHaveLength(1);

    const dup = manager.duplicateObject(obj1.id);
    expect(dup).toBeDefined();
    expect(dup?.name).toContain("복사본");
    // 치수 기록이 없는 외부 파일도 중심을 포개지 않는다.
    expect(dup?.position).not.toEqual(obj1.position);
    expect(dup?.position[1]).toBe(1);
    expect(manager.getAllObjects()).toHaveLength(2);
  });

  it("같은 행을 두 번 복제해도 높이와 방향을 유지하고 회전한 의자 세 개가 서로 떨어진다", async () => {
    const manager = new StudioMultiObjectLayoutManager();
    const item = manager.addCatalogProp("v8_chair");
    if (!item) throw new Error("교실 의자가 없습니다.");
    const original = manager.updateTransform(item.id, [0, 0.73125, 0], Math.PI / 3);
    const first = manager.duplicateObject(item.id);
    const second = manager.duplicateObject(item.id);
    expect(manager.getAllObjects()).toEqual([original, first, second]);
    if (!original || !first || !second) throw new Error("의자를 두 번 복제하지 못했습니다.");
    const size = (await placedModel(item)).bounds.getSize(new Vector3());
    for (const chair of [first, second]) {
      expect(chair.position[1]).toBe(0.73125);
      expect(chair.rotation).toEqual([0, Math.PI / 3, 0]);
    }
    for (const [a, b] of [[original, first], [original, second], [first, second]]) {
      const delta = new Vector3().fromArray(a.position).sub(new Vector3().fromArray(b.position))
        .applyAxisAngle(new Vector3(0, 1, 0), -Math.PI / 3);
      expect(Math.max(Math.abs(delta.x) - size.x, Math.abs(delta.z) - size.z)).toBeGreaterThan(0.05);
    }
  });

  it("책상을 연달아 담거나 한 행을 지우고 다시 담아도 실측한 상판이 겹치지 않는다", async () => {
    const manager = new StudioMultiObjectLayoutManager();
    const first = manager.addCatalogProp("v8_desk");
    const second = manager.addCatalogProp("v8_desk");
    if (!first || !second) throw new Error("교실 책상이 없습니다.");
    const bounds = (await placedModel(second)).bounds;
    const firstBounds = (await placedModel(first)).bounds;
    const gap = Math.max(bounds.min.z - firstBounds.max.z, firstBounds.min.z - bounds.max.z);
    expect(gap).toBeGreaterThan(0.05);
    expect(gap).toBeLessThan(0.08);
    const retained = [...second.position];
    manager.removeObject(first.id);
    const added = manager.addCatalogProp("v8_desk");
    if (!added) throw new Error("책상을 다시 담을 수 없습니다.");
    expect((await placedModel(added)).bounds.intersectsBox(bounds)).toBe(false);
    expect(manager.getAllObjects()).toEqual([second, added]);
    expect(second.position).toEqual(retained);
    expect(added.position).toEqual([-0.25, 0, 0]);
  });

  it("회전과 배율을 바꾼 다른 책상이 겹치는 높이에서만 자리를 비운다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const desk = manager.addObject({
      name: "수동 책상", modelUrl: "/assets/3d/refined-v8/desk.glb", position: [-0.25, -0.9, 0],
      rotation: [0, Math.PI / 2, 0], scale: [0.5, 1.5, 2], visible: true,
    });
    const school = manager.addCatalogProp("prop_school_desk");
    if (!school) throw new Error("학교 책상을 추가할 수 없습니다.");
    expect(school.position[0]).toBeCloseTo(-0.25);
    // 회전한 책상의 폭 1.2m에 0.5배를 적용하면 앞뒤 깊이가 0.6m가 된다.
    expect(Math.abs(school.position[2])).toBeCloseTo((0.6 + 0.65) / 2 + 0.06, 2);
    expect(manager.getAllObjects()[0]).toBe(desk);
    manager.removeObject(school.id);
    manager.updateTransform(desk.id, [-0.25, 1, 0], Math.PI / 2);
    expect(manager.addCatalogProp("prop_school_desk")?.position).toEqual([-0.25, 0, 0]);
  });

  it("두 책상 모서리 사이의 가까운 빈자리를 쓰고 숨긴 소품은 무시한다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const template = {
      name: "책상", modelUrl: "/assets/3d/refined-v8/desk.glb", rotation: [0, 0, 0], scale: [1, 1, 1], visible: true,
    } as const;
    manager.addObject({ ...template, position: [-0.9, 0, 0] });
    manager.addObject({ ...template, position: [0, 0, -0.32] });
    const added = manager.addCatalogProp("v8_desk");
    expect(added?.position[0]).toBeCloseTo(0.36, 2);
    expect(added?.position[2]).toBeCloseTo(0.34, 2);
    const hidden = new StudioMultiObjectLayoutManager();
    hidden.addObject({ ...template, position: [-0.25, 0, 0], visible: false });
    expect(hidden.addCatalogProp("v8_desk")?.position).toEqual([-0.25, 0, 0]);
  });

  it("둥근 상판에 닿은 다기를 복제할 때 받침과 원본을 밀지 않는다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const table = manager.addCatalogProp("prop_round_table");
    if (!table) throw new Error("원형 테이블이 없습니다.");
    manager.updateTransform(table.id, [0, 0, 0], 0);
    const tea = manager.addCatalogProp("prop_tea_set");
    if (!tea) throw new Error("티 세트를 올리지 못했습니다.");
    expect(tea.position).toEqual([0.15, 0.75, 0.2]);
    const original = manager.getAllObjects();
    const copy = manager.duplicateObject(tea.id);
    if (!copy) throw new Error("티 세트 복사본이 없습니다.");
    expect(manager.getAllObjects().slice(0, 2)).toEqual(original);
    expect(copy.position).toEqual([0.22, 0.7489, -0.115]);
    expect(Math.abs(copy.position[2] - tea.position[2])).toBeGreaterThanOrEqual(0.22 + 0.06);
    manager.updateTransform(table.id, [2, 0, 0], Math.PI / 2);
    const [, first, second] = manager.getAllObjects();
    expect(first?.position[0]).toBeCloseTo(2.2);
    expect(second?.position[0]).toBeCloseTo(2 - 0.115);
    expect(second?.position[2]).toBeCloseTo(-0.22);
    expect(second?.rotation[1]).toBeCloseTo(Math.PI / 2);
  });

  it("회전한 받침에 복제한 소품은 그 받침만 따라가고 자리가 없으면 복제를 보류한다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const table = manager.addCatalogProp("prop_round_table");
    if (!table) throw new Error("테이블이 없습니다.");
    manager.updateTransform(table.id, [3, 0.1, 2], Math.PI / 3);
    const tea = manager.addCatalogProp("prop_tea_set");
    const other = manager.addCatalogProp("v8_desk");
    if (!tea || !other) throw new Error("테이블 위 다기와 별도 책상이 필요합니다.");
    const copy = manager.duplicateObject(tea.id);
    if (!copy) throw new Error("회전한 상판에 다기를 복제할 수 없습니다.");
    expect(copy.rotation).toEqual(tea.rotation);
    expect(copy.position[1]).toBeCloseTo(0.8489);
    expect(manager.hasTabletopProps(other.id)).toBe(false);
    manager.addObject({
      ...tea, name: "남은 자리를 덮는 쟁반", position: [3, 0.85, 2], scale: [5, 1, 5],
    });
    const snapshot = manager.getAllObjects();
    expect(manager.duplicateObject(copy.id)).toBeNull();
    expect(manager.getAllObjects()).toEqual(snapshot);
    expect(manager.hasTabletopProps(other.id)).toBe(false);
  });

  it.each([
    { id: "prop_round_table", first: "prop_bonsai_tree", second: "prop_tea_set", z: 0 },
    { id: "ph_coffee_table_round", first: "ph_tea_set", second: "ph_croissant", z: -0.4 },
  ])("$id를 처음 담은 위치에서 두 소품이 상판에 닿고 서로 겹치지 않는다", async ({ id, first, second, z: originZ }) => {
    const manager = new StudioMultiObjectLayoutManager();
    const table = manager.addCatalogProp(id);
    const left = manager.addCatalogProp(first);
    const right = manager.addCatalogProp(second);
    if (!table || !left || !right) throw new Error("찻상을 차릴 수 없습니다.");
    expect(table.position).toEqual([-0.5, 0, originZ]);
    const { scene } = await placedModel(table);
    const a = (await placedModel(left)).bounds;
    const b = (await placedModel(right)).bounds;
    expect(a.intersectsBox(b)).toBe(false);
    for (const bounds of [a, b]) {
      const center = bounds.getCenter(new Vector3());
      const heights: number[] = [];
      for (const x of [bounds.min.x, center.x, bounds.max.x]) {
        for (const z of [bounds.min.z, center.z, bounds.max.z]) {
          const hit = new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0)).intersectObject(scene)[0];
          if (!hit) throw new Error("소품이 원형 상판을 벗어났습니다.");
          heights.push(hit.point.y);
        }
      }
      expect(Math.abs(Math.max(...heights) - bounds.min.y)).toBeLessThan(0.0025);
    }
  });

  it.each(["v8_desk", "prop_school_desk"])("%s의 수동 이동과 회전을 반영해 머그컵만 상판에 올린다", async id => {
    const manager = new StudioMultiObjectLayoutManager();
    const desk = manager.addCatalogProp(id);
    if (!desk) throw new Error("책상을 추가할 수 없습니다.");
    const moved = manager.updateTransform(desk.id, [1, 0.25, -2], Math.PI / 2);
    const cup = manager.addCatalogProp("prop_everyday_mug");
    if (!moved || !cup) throw new Error("머그컵을 놓을 수 없습니다.");
    expect(manager.getAllObjects()[0]).toBe(moved);
    expect(cup.rotation[1]).toBeCloseTo(Math.PI / 2 + 0.4);
    const { scene } = await placedModel(moved);
    const [x, y, z] = cup.position;
    const hit = new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0)).intersectObject(scene)[0];
    if (!hit) throw new Error("머그컵이 상판을 벗어났습니다.");
    expect(hit.point.y).toBeCloseTo(y, 3);
  });

  it("두 책상 중 실제로 소품을 올린 책상만 이동·회전·바닥 스냅에 함께 반응한다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const other = manager.addCatalogProp("v8_desk");
    const desk = manager.addCatalogProp("v8_desk");
    const mug = manager.addCatalogProp("prop_everyday_mug");
    const plant = manager.addCatalogProp("prop_bonsai_tree");
    if (!other || !desk || !mug || !plant) throw new Error("책상에 소품을 올리지 못했습니다.");
    expect(manager.hasTabletopProps(other.id)).toBe(false);
    expect(manager.hasTabletopProps(desk.id)).toBe(true);
    const moved = manager.updateTransform(desk.id, [1, 0.25, -2], Math.PI / 2);
    expect(manager.getAllObjects().slice(0, 2)).toEqual([other, moved]);
    for (const prop of [mug, plant]) {
      const current = manager.getAllObjects().find(item => item.id === prop.id);
      if (!current) throw new Error("상판 소품이 사라졌습니다.");
      expect(current.position[0]).toBeCloseTo(1 + prop.position[2] - desk.position[2], 8);
      expect(current.position[1]).toBeCloseTo(0.25 + prop.position[1], 8);
      expect(current.position[2]).toBeCloseTo(-2 - prop.position[0] + desk.position[0], 8);
      expect(current.rotation[1]).toBeCloseTo(prop.rotation[1] + Math.PI / 2, 8);
      expect(Object.keys(current).sort()).toEqual(["id", "modelUrl", "name", "position", "rotation", "scale", "visible"]);
    }
    manager.snapToFloor(desk.id);
    expect(manager.getAllObjects().slice(2).map(item => item.position[1])).toEqual([mug.position[1], plant.position[1]]);
    manager.updateTransform(desk.id, desk.position, 0);
    expect(manager.getAllObjects()).toEqual([other, desk, mug, plant]);
  });

  it("직접 조절한 소품만 분리하고 남은 소품도 바닥에 내려놓으면 연결을 지운다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const table = manager.addCatalogProp("prop_round_table");
    const tea = manager.addCatalogProp("prop_tea_set");
    const plant = manager.addCatalogProp("prop_bonsai_tree");
    if (!table || !tea || !plant) throw new Error("찻상을 차릴 수 없습니다.");
    const manual = manager.updateTransform(tea.id, [2, 1.25, 0], -0.5);
    manager.updateTransform(plant.id, plant.position, plant.rotation[1]);
    manager.updateTransform(table.id, [1, 0, -1], Math.PI);
    expect(manager.getAllObjects()[1]).toBe(manual);
    expect(manager.getAllObjects()[2].rotation[1]).toBeCloseTo(Math.PI);
    expect(manager.hasTabletopProps(table.id)).toBe(true);
    const onFloor = manager.snapToFloor(plant.id);
    expect(manager.hasTabletopProps(table.id)).toBe(false);
    manager.updateTransform(table.id, [3, 0, 1], 0);
    expect(manager.getAllObjects().slice(1)).toEqual([manual, onFloor]);
  });

  it("연결된 한 소품이라도 범위를 넘으면 모두 그대로 두고, 분리한 뒤에는 받침만 움직인다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const desk = manager.addCatalogProp("v8_desk");
    const mug = manager.addCatalogProp("prop_everyday_mug");
    const plant = manager.addCatalogProp("prop_bonsai_tree");
    if (!desk || !mug || !plant) throw new Error("상판에 놓인 소품이 필요합니다.");
    expect(manager.updateTransform(desk.id, [-10, 0, 0], 0)).toBeNull();
    expect(manager.getAllObjects()).toEqual([desk, mug, plant]);
    expect(manager.hasTabletopProps(desk.id)).toBe(true);
    manager.releaseTabletopProps(desk.id);
    const moved = manager.updateTransform(desk.id, [-10, 0, 0], 0);
    expect(moved?.position[0]).toBe(-10);
    expect(manager.getAllObjects()).toEqual([moved, mug, plant]);
  });

  it("삭제·세트 교체 시 연결을 정리하고 수동 항목과 세트의 같은 좌표에는 연결을 만들지 않는다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const table = manager.addCatalogProp("prop_round_table");
    const tea = manager.addCatalogProp("prop_tea_set");
    if (!table || !tea) throw new Error("찻상이 필요합니다.");
    manager.removeObject(tea.id);
    manager.addObject(tea);
    expect(manager.hasTabletopProps(table.id)).toBe(false);
    manager.addCatalogProp("prop_bonsai_tree");
    expect(manager.hasTabletopProps(table.id)).toBe(true);
    const items = manager.loadPreset("cozy_living_kitchen");
    expect(manager.hasTabletopProps(table.id)).toBe(false);
    const support = modelIn(items, "round_table");
    expect(manager.hasTabletopProps(support.id)).toBe(false);
    manager.updateTransform(support.id, [0, 1, 0], 1);
    expect(modelIn(manager.getAllObjects(), "tea_set")).toBe(modelIn(items, "tea_set"));
  });

  it("받침을 지우면 컵과 복제본만 같은 바닥의 빈자리에 내리고 수동 소품과 원본은 그대로 둔다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const table = manager.addCatalogProp("prop_round_table");
    const mug = manager.addCatalogProp("prop_everyday_mug");
    if (!table || !mug) throw new Error("테이블과 컵이 필요합니다.");
    const extra = manager.duplicateObject(mug.id);
    if (!extra) throw new Error("컵을 복제할 수 없습니다.");
    const [x, , z] = mug.position;
    const occupied = manager.addObject({ ...mug, position: [x, 0, z] });
    const manual = manager.addObject({ ...mug, position: [2, 1.2, 0] });
    expect(manager.removeObject(table.id)).toBe(true);
    const [cup, copy, same, floating] = manager.getAllObjects();
    expect(cup.position[1]).toBe(0);
    expect(copy.position[1]).toBe(0);
    expect(cup.position).not.toEqual(occupied.position);
    expect(cup.position).not.toEqual(copy.position);
    expect(copy.rotation).toEqual(extra.rotation);
    expect(same).toBe(occupied);
    expect(floating).toBe(manual);
    expect(mug.position[1]).toBeGreaterThan(0.7);
    expect(manager.getPlacementObjects().every(item => !item.tablePosition)).toBe(true);
  });

  it("내릴 자리가 없으면 원래 연결을 지키고 직접 분리한 소품의 높이는 유지한다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const table = manager.addCatalogProp("prop_round_table");
    const cup = manager.addCatalogProp("prop_everyday_mug");
    if (!table || !cup) throw new Error("테이블과 컵이 필요합니다.");
    const block = manager.addObject({ ...table, scale: [100, 1, 100] });
    expect(manager.removeObject(table.id)).toBe(false);
    expect(manager.getAllObjects()).toEqual([table, cup, block]);
    expect(manager.hasTabletopProps(table.id)).toBe(true);
    manager.releaseTabletopProps(table.id);
    expect(manager.removeObject(table.id)).toBe(true);
    expect(manager.getAllObjects()).toEqual([cup, block]);
  });

  it("찻상에 음료를 복제한 뒤에는 원본과 다른 디저트까지 함께 옮기고 돌린다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const items = manager.loadPreset("dessert_ramen_bar");
    const table = modelIn(items, "round_table"), cup = modelIn(items, "refined-v8/bubble_tea");
    manager.removeObject(modelIn(items, "tea_set").id);
    const copy = manager.duplicateObject(cup.id);
    if (!copy) throw new Error("빈자리에 버블티를 복제할 수 없습니다.");
    expect(manager.getPlacementObjects().find(item => item.id === copy.id)?.tablePosition).toEqual(table.position);
    expect(copy.position).not.toEqual(cup.position);
    expect(copy.position[1]).toBeGreaterThan(0.7);
    expect(manager.hasTabletopProps(table.id)).toBe(true);
    const next = manager.updateTransform(table.id, [1, 0.2, -1], Math.PI / 2);
    if (!next) throw new Error("찻상을 옮기지 못했습니다.");
    const placed = manager.getPlacementObjects();
    for (const prop of [cup, modelIn(items, "refined-v8/ice_cream_cone"), copy]) {
      const moved = placed.find(item => item.id === prop.id);
      expect(moved?.tablePosition).toEqual(next.position);
      expect(moved?.position[0]).toBeCloseTo(1 + prop.position[2]);
      expect(moved?.position[1]).toBeCloseTo(0.2 + prop.position[1]);
      expect(moved?.position[2]).toBeCloseTo(-1 - prop.position[0]);
      expect(moved?.rotation[1]).toBeCloseTo(Math.PI / 2 + prop.rotation[1]);
    }
  });

  it("직접 옮긴 소품은 받침과 분리하고 세트의 복제본도 상판의 빈자리에만 놓는다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const items = manager.loadPreset("dessert_ramen_bar");
    const table = modelIn(items, "round_table");
    const tea = modelIn(items, "tea_set");
    const cup = modelIn(items, "refined-v8/bubble_tea");
    const support = (id: string) => manager.getPlacementObjects().find(item => item.id === id)?.tablePosition;
    expect(manager.hasTabletopProps(table.id)).toBe(false);
    // 실제 찻상은 검증한 다섯 자리가 이미 찼다. 상판 바깥으로 밀어내면 허공에 놓인다.
    expect(manager.duplicateObject(cup.id)).toBeNull();
    expect(manager.hasTabletopProps(table.id)).toBe(false);
    expect(manager.getAllObjects()).toEqual(items);
    expect(support(cup.id)).toEqual(table.position);
    manager.updateTransform(cup.id, [0.22, 0.8, 0.14], 0);
    expect(support(cup.id)).toBeUndefined();
    expect(support(tea.id)).toEqual(table.position);
    manager.updateTransform(table.id, [1, 0, 0], 0);
    expect(support(tea.id)).toBeUndefined();
    expect(manager.getAllObjects().find(item => item.id === tea.id)).toBe(tea);
    manager.updateTransform(table.id, table.position, 0);
    expect(support(tea.id)).toEqual(table.position);
    expect(manager.removeObject(table.id)).toBe(true);
    expect(manager.getAllObjects().find(item => item.id === cup.id)?.position).toEqual([0.22, 0.8, 0.14]);
    expect(manager.getAllObjects().find(item => item.id === tea.id)?.position[1]).toBe(0);
    manager.addObject(table);
    expect(support(tea.id)).toBeUndefined();
  });

  it("상판이 없거나 모두 차면 기존 물체를 피해 바닥에 놓고 공중 소품은 높이를 유지한다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const table = manager.addCatalogProp("prop_round_table");
    if (!table) throw new Error("원형 테이블이 없습니다.");
    const moved = manager.updateTransform(table.id, [0, 0, 0], 0);
    const obstacle = manager.addObject({
      name: "상판을 덮은 물체", modelUrl: "/assets/3d/refined-v8/chair.glb",
      position: [0, 0.75, 0], rotation: [0, 0, 0], scale: [3, 1, 3], visible: true,
    });
    const cup = manager.addCatalogProp("prop_everyday_mug");
    if (!cup) throw new Error("바닥에 빈자리가 없습니다.");
    expect(manager.getAllObjects()).toEqual([moved, obstacle, cup]);
    expect(cup.position[1]).toBe(0);
    expect(cup.rotation).toEqual([0, 0.4, 0]);
    expect(Math.max(Math.abs(cup.position[0]), Math.abs(cup.position[2]))).toBeGreaterThan(0.59);
    const empty = new StudioMultiObjectLayoutManager();
    expect(empty.addCatalogProp("prop_tea_set")?.position[1]).toBe(0);
    expect(empty.addCatalogProp("prop_scifi_drone")?.position[1]).toBe(1.6);
    empty.addObject({ ...table, visible: false });
    empty.addObject({ ...table, position: [1, 0, 1], scale: [0.25, 1, 0.25] });
    expect(empty.addCatalogProp("prop_tea_set")?.position[1]).toBe(0);
  });

  it("빈자리가 전혀 없으면 목록을 바꾸지 않고 추가와 복제를 보류한다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const large = manager.addObject({
      name: "대형 책상", modelUrl: "/assets/3d/refined-v8/desk.glb", position: [0, 0, 0],
      rotation: [0, 0, 0], scale: [40, 1, 40], visible: true,
    });
    expect(manager.addCatalogProp("v8_desk")).toBeNull();
    expect(manager.duplicateObject(large.id)).toBeNull();
    expect(manager.getAllObjects()).toEqual([large]);
  });

  it("범위 끝의 복제본은 안쪽에 놓고 직접 맞춘 좌표는 겹쳐도 바꾸지 않는다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const item = manager.addCatalogProp("v8_chair");
    if (!item) throw new Error("교실 의자가 없습니다.");
    const position = [10, 1.25, -10] as const;
    manager.updateTransform(item.id, position, 0);
    const copy = manager.duplicateObject(item.id);
    if (!copy) throw new Error("의자 복사본이 없습니다.");
    expect(copy.position[1]).toBe(1.25);
    expect(Math.max(Math.abs(copy.position[0]), Math.abs(copy.position[2]))).toBeLessThanOrEqual(10);
    const distance = Math.hypot(copy.position[0] - 10, copy.position[2] + 10);
    expect(distance).toBeGreaterThan(0.4);
    expect(distance).toBeLessThan(0.8);
    manager.updateTransform(copy.id, position, Math.PI);
    expect(manager.getAllObjects().map(value => value.position)).toEqual([position, position]);
  });

  it("snaps object to floor level y=0", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const obj = manager.addObject({
      modelUrl: "/chair.glb",
      name: "의자",
      position: [1, 2.5, 3],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      visible: true,
    });

    const snapped = manager.snapToFloor(obj.id);
    expect(snapped?.position[1]).toBe(0);
  });

  it("loads room layout presets (classroom, cafe)", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const classroomObjs = manager.loadPreset("classroom");
    expect(classroomObjs.length).toBeGreaterThan(0);
    expect(STUDIO_ROOM_LAYOUT_PRESETS.length).toBeGreaterThanOrEqual(2);
  });

  it("교실 칠판은 바닥에 세우고 의자는 같은 열의 책상을 향하게 한다", () => {
    const manager = new StudioMultiObjectLayoutManager();
    const items = manager.loadPreset("classroom");
    expect(manager.addCatalogProp("v8_blackboard")?.position[1]).toBe(0);
    expect(items.find(item => item.name === "칠판")?.position).toEqual([0, 0, -4]);
    const chairs = items.filter(item => item.modelUrl.endsWith("/chair.glb"));
    expect(chairs).toHaveLength(2);
    for (const chair of chairs) {
      expect(chair.rotation[1]).toBeCloseTo(Math.PI);
      expect(items.some(item => item.modelUrl.endsWith("/desk.glb")
        && item.position[0] === chair.position[0] && item.position[2] < chair.position[2])).toBe(true);
    }
  });

  it("신규 세트의 품질·개수와 개별 모델의 원본 크기 및 수직축 회전 계약을 지킨다", () => {
    for (const preset of [...STUDIO_ROOM_LAYOUT_PRESETS, ...STUDIO_SCENE_PROP_LAYOUT_PRESETS]) {
      expect(preset.objects.length).toBeLessThanOrEqual(32);
      for (const item of preset.objects) {
        expect(isStudioPropModelSelectable(item.modelUrl), preset.id).toBe(true);
        expect(preset.objects.filter(other => other.modelUrl === item.modelUrl).length).toBeLessThanOrEqual(3);
        expect(item.scale).toEqual([1, 1, 1]);
        expect(item.rotation).toEqual([0, expect.any(Number), 0]);
      }
    }
    for (const entry of STUDIO_BUNDLED_SCENE_PROP_CATALOG) {
      expect(entry.defaultScale, entry.id).toEqual([1, 1, 1]);
      expect(entry.defaultRotation, entry.id).toEqual([0, expect.any(Number), 0]);
    }
  });

  it.each([
    { id: "cozy_living_kitchen", count: 6, tableName: "round_table", props: ["tea_set", "bonsai_tree"] },
    { id: "dessert_ramen_bar", count: 5, tableName: "round_table", props: ["tea_set", "refined-v8/bubble_tea", "refined-v8/ice_cream_cone"] },
    { id: "polyhaven_cafe_terrace", count: 5, tableName: "coffee_table_round_01", props: ["tea_set_01", "croissant"] },
  ])("$id 원형 상판 위에 실제 GLB가 서로 겹치거나 뜨지 않는다", async ({ id, count, tableName, props }) => {
    const manager = new StudioMultiObjectLayoutManager();
    const items = manager.loadPreset(id);
    expect(items).toHaveLength(count);
    const anchored = manager.getPlacementObjects().filter(item => item.tablePosition);
    expect(anchored.map(item => item.id).sort()).toEqual(props.map(model => modelIn(items, model).id).sort());
    for (const item of anchored) expect(item.tablePosition).toEqual(modelIn(items, tableName).position);
    expect(manager.getAllObjects().every(item => !("tablePosition" in item))).toBe(true);
    const table = await placedModel(modelIn(items, tableName));
    expect(table.bounds.min.y).toBeCloseTo(0, 5);
    const occupied: Box3[] = [];
    for (const model of props) {
      const { bounds } = await placedModel(modelIn(items, model));
      expect(occupied.some(other => other.intersectsBox(bounds)), model).toBe(false);
      occupied.push(bounds);
      const center = bounds.getCenter(new Vector3());
      const support = (x: number, z: number) => {
        const ray = new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0));
        const hit = ray.intersectObject(table.scene)[0];
        if (!hit) throw new Error(model + "의 받침이 없습니다.");
        return hit.point.y;
      };
      // 볼록한 상판에 내려놓을 때 가장 높은 접점에 맞추고 모서리까지 상판 안에 둔다.
      const surfaces = [support(center.x, center.z)];
      for (const x of [bounds.min.x, bounds.max.x]) {
        for (const z of [bounds.min.z, bounds.max.z]) surfaces.push(support(x, z));
      }
      expect(Math.max(...surfaces) - Math.min(...surfaces), model).toBeLessThan(0.01);
      expect(Math.abs(bounds.min.y - Math.max(...surfaces)), model).toBeLessThan(0.0025);
    }
  });

  it("디저트 찻상 뒤 실제 의자는 등받이가 바깥쪽이고 좌판과 상판이 떨어져 있다", async () => {
    const items = new StudioMultiObjectLayoutManager().loadPreset("dessert_ramen_bar");
    const seat = items.find(item => item.modelUrl === "/assets/3d/refined-v8/chair.glb");
    const table = items.find(item => item.modelUrl === "/assets/3d/round_table.glb");
    if (!seat || !table) throw new Error("디저트 찻상에 의자와 테이블이 필요합니다.");
    const chair = await placedModel(seat);
    const top = await placedModel(table);
    expect(chair.bounds.min.y).toBeCloseTo(0, 5);
    const gap = top.bounds.min.z - chair.bounds.max.z;
    expect(gap).toBeGreaterThan(0.02);
    expect(gap).toBeLessThan(0.05);
    const center = chair.bounds.getCenter(new Vector3());
    expect(center.x).toBeCloseTo(table.position[0], 5);
    const seatHit = new Raycaster(new Vector3(center.x, 1, center.z + 0.1), new Vector3(0, -1, 0))
      .intersectObject(chair.scene)[0];
    const backHit = new Raycaster(new Vector3(center.x, 0.86, table.position[2]), new Vector3(0, 0, -1))
      .intersectObject(chair.scene)[0];
    expect(seatHit?.point.y).toBeCloseTo(0.52108, 4);
    expect(backHit?.point.z).toBeCloseTo(center.z - 0.13922, 4);
  });

  it.each([
    ["modular_study_hall", "prop-chair", "prop-desk"],
    ["polyhaven_cafe_terrace", "painted_wooden_chair_01", "coffee_table_round_01"],
  ])("%s 의자는 등받이에서 좌판을 지나 탁자를 향한다", async (id, chairName, tableName) => {
    const items = new StudioMultiObjectLayoutManager().loadPreset(id);
    const chair = modelIn(items, chairName);
    const { scene, bounds } = await placedModel(chair);
    const top = bounds.max.y - bounds.getSize(new Vector3()).y * 0.15;
    const back = partBounds(scene, (_, point) => point.y >= top).getCenter(new Vector3());
    const center = new Vector3().fromArray(chair.position);
    const forward = center.clone().sub(back).setY(0);
    const towardTable = new Vector3().fromArray(modelIn(items, tableName).position).sub(center).setY(0);
    expect(forward.length()).toBeGreaterThan(0.1);
    expect(forward.normalize().dot(towardTable.normalize())).toBeGreaterThan(0.95);
  });

  it("착석 마네킹의 골반은 벤치에 닿고 몸통은 등받이를 통과하지 않는다", async () => {
    const items = new StudioMultiObjectLayoutManager().loadPreset("action_pose_staging");
    const bench = modelIn(items, "prop-bench");
    const { scene: seat } = await placedModel(bench);
    const { scene: actor } = await placedModel(modelIn(items, "pose-seated-3d"));
    const hips = partBounds(actor, mesh => mesh.name === "pelvis");
    const ray = new Raycaster(hips.getCenter(new Vector3()), new Vector3(0, -1, 0));
    const hit = ray.intersectObject(seat)[0];
    expect(hit?.object.name).toBe("seat");
    expect(Math.abs(hit.point.y - hips.min.y)).toBeLessThan(0.001);
    const slats = partBounds(seat, mesh => mesh.name.startsWith("back-slat-"), bench.rotation[1]);
    const torso = partBounds(actor, mesh => mesh.name === "rib-cage", bench.rotation[1]);
    expect(torso.min.z).toBeGreaterThan(slats.max.z);
  });

  it("가게 현판은 포장마차 지붕 아래에서 기둥에 붙는다", async () => {
    const items = new StudioMultiObjectLayoutManager().loadPreset("street_food_alley");
    const cart = await placedModel(modelIn(items, "street_food_cart"));
    const sign = await placedModel(modelIn(items, "refined-v8/hanging_sign"));
    const roof = partBounds(cart.scene, mesh => mesh.name === "Cart_Roof");
    expect(sign.bounds.max.y).toBeLessThan(roof.min.y);
    const mount = sign.bounds.getCenter(new Vector3()).setY(sign.bounds.max.y - 0.05);
    const hit = new Raycaster(mount, new Vector3(-1, 0, 0)).intersectObject(cart.scene)[0];
    expect(hit?.object.name).toMatch(/^Cart_Pole_/u);
    expect(Math.abs(hit.point.x - sign.bounds.min.x)).toBeLessThan(0.001);
  });

  it("작업대가 없는 공방은 도구를 모두 바닥에 놓는다", () => {
    const items = new StudioMultiObjectLayoutManager().loadPreset("polyhaven_workshop_garage");
    expect(items).toHaveLength(6);
    for (const item of items) expect(item.position[1], item.name).toBeCloseTo(0, 5);
  });

  it.each([
    { id: "polyhaven_vintage_living", stand: "vintage_cabinet_01", props: ["antique_ceramic_vase_01"] },
    { id: "polyhaven_gothic_bedroom", stand: "ClassicNightstand_01", props: ["desk_lamp_arm_01", "brass_vase_03"] },
  ])("$id 소품은 협탁이나 수납장 선반에 닿고 받침을 따라 움직인다", async ({ id, stand, props }) => {
    const manager = new StudioMultiObjectLayoutManager();
    const items = manager.loadPreset(id, { linkTabletop: true });
    const table = modelIn(items, stand);
    const { scene } = await placedModel(table);
    // 배치 위치가 이미 소품의 바닥 중심이므로 무거운 작업등과 화병 대신 받침만 읽는다.
    for (const prop of props) {
      const [x, y, z] = modelIn(items, prop).position;
      const ray = new Raycaster(new Vector3(x, y + 0.01, z), new Vector3(0, -1, 0));
      expect(ray.intersectObject(scene)[0]?.point.y, prop).toBeCloseTo(y, 3);
    }
    expect(manager.hasTabletopProps(table.id)).toBe(true);
    manager.updateTransform(table.id, [3, 0.2, 3], table.rotation[1] + Math.PI / 2);
    const attached = manager.getPlacementObjects().filter(item => item.tablePosition);
    expect(attached).toHaveLength(props.length);
    for (const name of props) {
      const before = modelIn(items, name), moved = modelIn(attached, name);
      expect(moved.position[0]).toBeCloseTo(3 + before.position[2] - table.position[2], 8);
      expect(moved.position[1]).toBeCloseTo(0.2 + before.position[1], 8);
      expect(moved.position[2]).toBeCloseTo(3 - before.position[0] + table.position[0], 8);
      expect(moved.rotation[1]).toBeCloseTo(before.rotation[1] + Math.PI / 2, 8);
    }
    expect(manager.removeObject(table.id)).toBe(true);
    for (const name of props) expect(modelIn(manager.getAllObjects(), name).position[1]).toBe(0);
  });

  it("항구의 텐트 바닥과 네 모서리 위로 하우스보트가 겹치지 않는다", async () => {
    const items = new StudioMultiObjectLayoutManager().loadPreset("kenney_harbor_survival_camp");
    const boat = await placedModel(modelIn(items, "boat-house-a"));
    const tent = await placedModel(modelIn(items, "tent-canvas"));
    expect(tent.bounds.min.y).toBeCloseTo(0, 5);
    const above = boat.bounds.max.y + 0.1;
    const points = [tent.bounds.getCenter(new Vector3()).setY(above)];
    for (const x of [tent.bounds.min.x, tent.bounds.max.x]) {
      for (const z of [tent.bounds.min.z, tent.bounds.max.z]) points.push(new Vector3(x, above, z));
    }
    for (const point of points) {
      const ray = new Raycaster(point, new Vector3(0, -1, 0));
      expect(ray.intersectObject(boat.scene)).toHaveLength(0);
    }
  });

  it("게임기 화면은 단독 배치에서 정면을 보고 라운지에서는 안쪽으로 돌아간다", async () => {
    const manager = new StudioMultiObjectLayoutManager();
    const single = manager.addCatalogProp("prop_arcade_cabinet");
    if (!single) throw new Error("게임기 모델이 없습니다.");
    const grouped = modelIn(manager.loadPreset("scifi_cyber_lounge"), "arcade_game_cabinet");
    expect(single.rotation[1]).toBeCloseTo(-Math.PI);
    expect(grouped.rotation[1]).toBeCloseTo(0.3 - Math.PI);
    const { scene } = await placedModel(grouped);
    const screen = partBounds(scene, mesh => mesh.name === "Arcade_CRTGlass").getCenter(new Vector3());
    const body = partBounds(scene, mesh => mesh.name === "Arcade_LowerCabinet").getCenter(new Vector3());
    const forward = screen.sub(body).setY(0).normalize();
    expect(forward.z).toBeGreaterThan(0.9);
    expect(forward.x).toBeGreaterThan(0);
  });

  it("backs every room preset URL with a real Blender GLB asset", () => {
    const urls = new Set(
      STUDIO_ROOM_LAYOUT_PRESETS.flatMap((preset) =>
        preset.objects.map((object) => object.modelUrl)),
    );
    expect(urls).toEqual(new Set([
      "/assets/3d/refined-v8/blackboard.glb",
      "/assets/3d/refined-v8/desk.glb",
      "/assets/3d/refined-v8/chair.glb",
      "/assets/3d/round_table.glb",
      "/assets/3d/refined-v8/sofa.glb",
    ]));

    for (const url of urls) {
      expect(url).toMatch(/^\/assets\/3d\/(?:refined-v8\/)?[a-z_]+\.glb$/);
      const file = statSync(join(process.cwd(), "apps/web/public", url));
      expect(file.isFile(), url).toBe(true);
      expect(file.size, url).toBeGreaterThan(10 * 1024);
    }
  });

  it("documents first-party source and redistribution rights for every bundled GLB", () => {
    const licensePath = join(process.cwd(), "apps/web/public", "assets", "3d", "LICENSES.md");
    const license = readFileSync(licensePath, "utf8");

    expect(license).toContain("generate_core_furniture_pack.py");
    expect(license).toContain("CC0 1.0");
    for (const filename of [
      "blackboard.glb",
      "desk.glb",
      "chair.glb",
      "round_table.glb",
      "sofa.glb",
    ]) {
      expect(license).toContain(`\`${filename}\``);
    }
  });

  it("wires all 11 refined-v8 GLBs and their 11 rendered PNG thumbnails in STUDIO_REFINED_V8_PROP_CATALOG", () => {
    expect(STUDIO_REFINED_V8_PROP_CATALOG).toHaveLength(11);
    for (const entry of STUDIO_REFINED_V8_PROP_CATALOG) {
      expect(findStudio3DPropCatalogEntry(entry.id)).toBe(entry);
      expect(entry.modelUrl).toMatch(/^\/assets\/3d\/refined-v8\/[a-z_]+\.glb$/u);
      expect(entry.thumbnailUrl).toMatch(/^\/assets\/3d\/refined-v8\/thumbnails\/[a-z_]+\.png$/u);
      const glbStat = statSync(join(process.cwd(), "apps/web/public", entry.modelUrl));
      expect(glbStat.isFile(), entry.modelUrl).toBe(true);
      expect(glbStat.size, entry.modelUrl).toBeGreaterThan(10 * 1024);
      const pngBytes = readFileSync(join(process.cwd(), "apps/web/public", entry.thumbnailUrl!));
      expect([...pngBytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    }
  });

  it("backs all STUDIO_BUNDLED_SCENE_PROP_CATALOG (290 items incl. 6 Blender Lumiere V16 + 6 Blender Precision BG V14 + 4 Blender Artisan V15 + 4 Blender Hero V12 + 141 Poly Haven 2K PBR + 45 Kenney Blockout) and STUDIO_SCENE_PROP_LAYOUT_PRESETS (16 presets) with real public GLBs and thumbnails", () => {
    expect(STUDIO_BLENDER_LUMIERE_V16_PROP_CATALOG).toHaveLength(6);
    expect(STUDIO_BLENDER_PRECISION_BG_V14_PROP_CATALOG).toHaveLength(6);
    expect(STUDIO_BLENDER_ARTISAN_V15_PROP_CATALOG).toHaveLength(4);
    expect(STUDIO_BLENDER_HERO_V12_PROP_CATALOG).toHaveLength(4);
    expect(STUDIO_POLYHAVEN_PBR_PROP_CATALOG).toHaveLength(141);
    expect(STUDIO_KENNEY_BLOCKOUT_PROP_CATALOG).toHaveLength(45);
    expect(STUDIO_BUNDLED_SCENE_PROP_CATALOG).toHaveLength(290);
    expect(STUDIO_SCENE_PROP_LAYOUT_PRESETS).toHaveLength(16);

    let thumbnailCount = 0;
    for (const entry of STUDIO_BUNDLED_SCENE_PROP_CATALOG) {
      const stat = statSync(join(process.cwd(), "apps/web/public", entry.modelUrl));
      expect(stat.isFile(), entry.modelUrl).toBe(true);
      expect(stat.size, entry.modelUrl).toBeGreaterThan(1024);
      if (entry.thumbnailUrl) {
        thumbnailCount += 1;
        const thumbStat = statSync(join(process.cwd(), "apps/web/public", entry.thumbnailUrl));
        expect(thumbStat.isFile(), entry.thumbnailUrl).toBe(true);
        expect(thumbStat.size, entry.thumbnailUrl).toBeGreaterThan(256);
      }
    }
    expect(thumbnailCount).toBe(233);

    const manager = new StudioMultiObjectLayoutManager();
    for (const preset of STUDIO_SCENE_PROP_LAYOUT_PRESETS) {
      const loaded = manager.loadPreset(preset.id);
      expect(loaded).toHaveLength(preset.objects.length);
      for (const obj of loaded) {
        const stat = statSync(join(process.cwd(), "apps/web/public", obj.modelUrl));
        expect(stat.isFile(), obj.modelUrl).toBe(true);
      }
    }

    const added = manager.addCatalogProp("v8_traffic_light");
    if (!added) throw new Error("신호등을 추가하지 못했습니다.");
    expect(added.modelUrl).toBe("/assets/3d/refined-v8/traffic_light.glb");
    const moved = manager.updateTransform(added.id, [1.5, 0.5, -2.0], Math.PI / 2);
    expect(moved).toEqual({ ...added, position: [1.5, 0.5, -2.0], rotation: [0, Math.PI / 2, 0] });
    expect(manager.updateTransform(added.id, [0, Number.NaN, 0], 0)).toBeNull();
    expect(manager.updateTransform(added.id, [0, 0, 0], Infinity)).toBeNull();
    expect(manager.updateTransform("missing_id", [0, 0, 0], Math.PI)).toBeNull();
    expect(manager.getAllObjects().find(item => item.id === added.id)).toEqual(moved);
    expect(manager.addCatalogProp("missing_prop")).toBeNull();
  });

  it("spawns any of the 1,139 CC0 3D models (141 Poly Haven + 998 Kenney) directly into the 3D scene via addCc0ModelAsset", () => {
    const manifestPath = join(
      process.cwd(),
      "apps/web/public/assets/studio/cc0-20260906/manifest.json",
    );
    const catalog = parseStudioCc0Catalog(JSON.parse(readFileSync(manifestPath, "utf8")));
    const models = catalog.filter((item) => item.kind === "model");
    expect(models).toHaveLength(1139);

    const manager = new StudioMultiObjectLayoutManager();
    for (const asset of models) {
      const instance = manager.addCc0ModelAsset(asset);
      expect(instance.modelUrl).toBe(`/assets/studio/cc0-20260906/${asset.path}`);
      expect(instance.visible).toBe(true);
    }
    expect(manager.getAllObjects()).toHaveLength(1139);
  });
});
