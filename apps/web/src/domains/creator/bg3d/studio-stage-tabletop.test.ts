import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Box3, BoxGeometry, Group, Matrix4, Mesh, OrthographicCamera, PerspectiveCamera, Raycaster, Scene, Vector3, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";

import { POTTERY_WHEEL } from "../contracts/studio-bg3d-attributed-props";
import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { fitStudioBg3dCameraToBounds } from "./studio-bg3d-camera-framing";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { createStudioBg3dThreeStaticInstanceBatch } from "./studio-bg3d-three-instancing";
import { registerStudioStageFramingBatch } from "./studio-stage-instanced-framing";
import { potteryWheel, stagePotteryWheel } from "./studio-bg3d-pottery-wheel";
import { STUDIO_BG3D_REVIEWED_PROPS, STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { commitStudioBg3dModelImport } from "./studio-bg3d-stage-import";
import { bundledStageRecord } from "./studio-stage-bundled-records";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { findStageCatalogProp } from "./studio-stage-prop-search";
import { importStageActors } from "./studio-stage-actor-spawner";
import { loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { STUDIO_STAGE_MESHY_PROP_PACK } from "./studio-stage-mcp-prop-catalog";
import { isStageWearableProp, stageTabletop, tabletopChoices } from "./studio-stage-tabletop";
import { tableFrame, tabletopBounds } from "./studio-stage-tabletop-frame";
import { planStageTabletop, selectedTabletop, type StageTabletopHost } from "./studio-stage-tabletop-scene";
import { planTabletopSelection, selectedTabletopSupport, stageTabletopContacts } from "./studio-stage-tabletop-selection";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
const cup = "meshy-prop-iced-coffee-cup";
const teaSet = "original-3d-tea-set";
const bonsai = "original-3d-bonsai-tree";
const fetchAsset: typeof fetch = async url => new Response(Uint8Array.from(readFileSync(join(publicDir, new URL(String(url), "https://toonstudio.test").pathname))));

function prop(id: string) {
  const entry = STUDIO_STAGE_MESHY_PROP_PACK.find(item => item.id === "meshy-prop-" + id);
  if (!entry) throw new Error("소품을 확인하세요. " + id);
  return entry;
}

function hostFor(hash: string, table: Object3D) {
  const desk = createBgCustomModelInstance("storage-desk", 0);
  return {
    importMarketplaceModelFiles: vi.fn<NonNullable<StageTabletopHost["importMarketplaceModelFiles"]>>(),
    customModels: [desk],
    selectedIds: new Set([desk.id]),
    attachmentByStorageModelIdRef: { current: new Map([[desk.modelId, { hash }]]) },
    primitiveObjectsRef: { current: new Map([[desk.id, table]]) },
  };
}

function plan(h: StageTabletopHost, id = cup) {
  const result = planStageTabletop(h, id);
  if (typeof result === "string" || !result.spec.positionOffset) throw new Error("배치할 수 없어요. " + String(result));
  return { ...result, position: new Vector3(...result.spec.positionOffset) };
}

async function readModel(url: string) {
  return (await loadStageMesh(url)).root;
}

const classroomDesk = findStudioStageActorCatalogEntry("stage-prop-school-desk");
if (!classroomDesk) throw new Error("학교 책상 원본을 확인하세요.");
const classroomHash = "sha256:" + classroomDesk.sha256;
const catalogDesks = [classroomDesk, ...["original-3d-desk", "refined-v8-desk"].map(id => {
  const entry = findStageCatalogProp(id);
  if (!entry) throw new Error(id);
  return entry;
})];
const tables = [
  ...catalogDesks.map(entry => ({ hash: "sha256:" + entry.sha256, url: entry.assetUrl })),
  ...[webtoonStageModel("linden-tea", "desktop"), webtoonStageModel("linden-tea", "mobile"),
    prop("korean-school-desk"), prop("cafe-bistro-table"), prop("korean-pocha-table"), prop("convenience-counter")]
    .map(entry => ({ hash: "sha256:" + entry.sha256, url: entry.assetUrl })),
  ...[...STUDIO_BG3D_REVIEWED_PROPS, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE]
    .filter(entry => entry.fileName.startsWith("study-desk-")).map(entry => ({ hash: entry.sha256, url: entry.url })),
];

describe("상판에 소품 놓기", () => {
  it("가방을 상판에 놓을 때 정점 반올림만 무시하고 작가가 바꾼 책상 배율은 따른다", () => {
    const desk = STUDIO_BG3D_REVIEWED_PROPS_MOBILE.find(item => item.fileName === "study-desk-mobile.glb");
    if (!desk) throw new Error("원목 책상 검수 파일이 없어요.");
    const table = new Mesh(new BoxGeometry(1.125, 0.75, 0.659));
    const host = hostFor(desk.sha256, table);
    const height = () => plan(host, "ceramic-courier").spec.entry.furnitureHeightMeters;
    expect(height()).toBe(0.266);
    table.scale.set(1.2, 0.75, 1.5);
    expect(height()).toBeCloseTo(0.266 * 0.75, 9);
  });

  it("공방 소품 중 손잡이 위치와 손가락 자세를 검수한 공구 가방만 손에 든다", () => {
    expect(isStageWearableProp("ceramic-courier")).toBe(true);
    for (const id of ["clay-flower-vase", "caster-wheel-bench", "cafe-handled-cup", "eclipse-key", "album-camera"]) {
      expect(isStageWearableProp(id)).toBe(false);
    }
  });

  it("검수된 원목 서랍 책상 두 종류에만 물레의 실제 치수를 적용한다", () => {
    const { id } = POTTERY_WHEEL;
    expect(isStageWearableProp(id)).toBe(false);
    const desks: string[] = [];
    for (const { hash, url } of tables) {
      const surface = stageTabletop(hash);
      if (!surface) throw new Error("상판 실측값이 없습니다.");
      const item = tabletopChoices(surface).find(choice => choice.entry.id === id);
      if (url.includes("/study-desk-")) {
        expect(item?.entry).toBe(stagePotteryWheel);
        expect(item?.size).toEqual([0.45776318, 0.27, 0.4979493]);
        desks.push(url);
      } else {
        expect(item).toBeUndefined();
        expect(planStageTabletop(hostFor(hash, new Group()), id)).toBe("unavailable");
      }
    }
    expect(desks.map(url => url.split("/").pop())).toEqual(["study-desk-desktop.glb", "study-desk-mobile.glb"]);
    const h = hostFor("sha256:" + "0".repeat(64), new Group());
    h.customModels[0].name = "원목 서랍 책상";
    expect(planStageTabletop(h, id)).toBe("unavailable");
  });

  it("물레의 반 너비와 5mm 간격을 확보해 옆으로 옮기고 상판이 좁으면 추가하지 않는다", () => {
    const desk = tables.find(({ url }) => url.endsWith("study-desk-mobile.glb"));
    if (!desk) throw new Error("모바일 책상이 없습니다.");
    const table = new Mesh(new BoxGeometry(1.125, 0.75, 0.659));
    const h = hostFor(desk.hash, table);
    const blocker = new Mesh(new BoxGeometry(0.12, 0.1, 0.2));
    blocker.position.set(0.15, 0.43, 0);
    h.primitiveObjectsRef.current.set("item", blocker);
    const occupied = { ...h, primitives: [{ id: "item" }] };
    const { position } = plan(occupied, stagePotteryWheel.id);
    expect(position.x + potteryWheel.bounds[0] / 2).toBeCloseTo(0.15 - 0.06 - 0.005, 6);
    expect(position.z).toBeCloseTo(0);
    blocker.position.x = 0;
    expect(planStageTabletop(occupied, stagePotteryWheel.id)).toBe("full");
    expect(planStageTabletop(occupied, cup)).not.toBe("full");
  });

  it.each(tables)("실제 상판과 소품의 바닥 중심과 네 귀가 2mm 안에 맞는다 · $url", async ({ hash, url }) => {
    const surface = stageTabletop(hash);
    if (!surface) throw new Error("상판 실측값이 없습니다.");
    const table = await readModel(url);
    const height = new Box3().setFromObject(table, true).getSize(new Vector3()).y;
    const parent = new Group();
    parent.position.set(1.56, 0.19, -2.8);
    parent.rotation.y = 0.71;
    parent.scale.setScalar(1.25);
    parent.add(table);
    table.scale.setScalar(surface.size[1] / height);
    const host = hostFor(hash, table);
    const choices = tabletopChoices(surface);
    expect(choices.length).toBeGreaterThan(1);
    for (const { entry, size } of choices) {
      const { position, spec } = plan(host, entry.id);
      expect(spec.rotationYRadians).toBeCloseTo(parent.rotation.y);
      const scale = entry.mount === "free" ? 1 : 1.25;
      if (entry.mount === "free") expect(spec.entry).toBe(entry);
      else expect(spec.entry.furnitureHeightMeters).toBeCloseTo(size[1] * scale);
      const axis = new Vector3(0, 1, 0);
      for (const [u, v] of [[0, 0], [-1, -1], [-1, 1], [1, -1], [1, 1]]) {
        const probe = new Vector3(u * size[0] / 2, 0, v * size[2] / 2)
          .multiplyScalar(scale).applyAxisAngle(axis, parent.rotation.y).add(position);
        const ray = new Raycaster(probe.clone().add(axis), new Vector3(0, -1, 0));
        const [hit] = ray.intersectObject(table);
        expect(hit, entry.id).toBeDefined();
        expect(Math.abs(hit.point.y - probe.y), entry.id).toBeLessThan(0.002);
      }
    }
  });

  it("학교 책상을 줄여도 티 세트와 분재는 줄이지 않고 자리가 없는 소품만 거절한다", () => {
    const table = new Mesh(new BoxGeometry(1.1, 0.76, 0.65));
    const h = hostFor(classroomHash, table);
    table.scale.setScalar(0.33);
    expect(planStageTabletop(h, teaSet)).toBe("full");
    expect(plan(h, bonsai).spec.entry.furnitureHeightMeters).toBeUndefined();
    table.scale.setScalar(0.19);
    expect(planStageTabletop(h, bonsai)).toBe("full");
    expect(plan(h, cup).spec.entry.furnitureHeightMeters).toBeCloseTo(0.2 * 0.19);
    const other = hostFor("sha256:" + prop("korean-school-desk").sha256, table);
    expect(planStageTabletop(other, teaSet)).toBe("unavailable");
    expect(planStageTabletop(h, "meshy-prop-handheld-smartphone")).toBe("unavailable");
    expect(isStageWearableProp(teaSet)).toBe(false);
    expect(isStageWearableProp(bonsai)).toBe(false);
  });

  it("방 전체가 한 메시여도 실제 벽이 상판에 닿을 때만 막는다", () => {
    const table = new Mesh(new BoxGeometry(1.107, 0.72, 0.972));
    const h = hostFor("sha256:" + prop("korean-pocha-table").sha256, table);
    const initial = plan(h);
    expect(selectedTabletop({ ...h, effectivelyVisibleLayerIds: new Set() })).toBeNull();
    expect(planStageTabletop({ ...h, frozenCut: true }, cup)).toBe("unavailable");
    expect(planStageTabletop({ ...h, placementSession: { phase: "preview" } }, cup)).toBe("unavailable");
    const room = new Mesh(new BoxGeometry(5, 4, 5));
    const roomModel = createBgCustomModelInstance("room", 1);
    h.primitiveObjectsRef.current.set(roomModel.id, room);
    h.customModels.push(roomModel);
    expect(plan(h).key).toBe(initial.key);
    // 벽이 상판의 반만 가리면 컵 전체가 그 앞에 남는 빈자리를 골라야 한다.
    room.position.z = 2.5;
    expect(plan(h).position.z).toBeLessThan(-0.05);
    // 같은 메시의 천장이 상판 바로 위를 모두 덮으면 빈자리가 없다.
    room.position.set(0, -1.55, 0);
    expect(planStageTabletop(h, cup)).toBe("full");
  });

  it("책상에 연결한 자식의 높이·돌출은 상판 실측에서 빼되 빈자리의 장애물로 유지한다", () => {
    const entry = STUDIO_BG3D_REVIEWED_PROPS.find(item => item.fileName.startsWith("study-desk-"));
    if (!entry) throw new Error("검수한 책상이 없습니다.");
    const table = new Group();
    const tabletop = new Mesh(new BoxGeometry(1.125, 0.75, 0.659));
    tabletop.position.y = 0.375;
    table.add(tabletop);
    const h = hostFor(entry.sha256, table);
    table.userData.studioBg3dEntityId = h.customModels[0].id;
    const initial = plan(h);
    expect(initial.position.y).toBeCloseTo(0.75, 8);

    const child = createBgCustomModelInstance("attached-prop", 1);
    child.parentId = h.customModels[0].id;
    child.position = [0, 0.85, 0];
    child.rotation = [0, 0, 0];
    child.scale = [1, 1, 1];
    const attached = new Group();
    attached.userData.studioBg3dEntityId = child.id;
    attached.position.set(...child.position);
    // 엔티티 그룹 자체만 건너뛰고 더 깊은 메시를 재는 잘못된 순회도 잡는다.
    const nested = new Group();
    nested.add(new Mesh(new BoxGeometry(0.2, 0.2, 0.2)));
    attached.add(nested);
    table.add(attached);
    h.customModels.push(child);
    h.primitiveObjectsRef.current.set(child.id, attached);

    const occupied = plan(h);
    const obstacle = new Box3().setFromObject(attached, true);
    expect(obstacle.max.y).toBeCloseTo(0.95, 8);
    expect(occupied.position.y).toBeCloseTo(0.75, 8);
    expect(occupied.spec.entry.furnitureHeightMeters).toEqual(initial.spec.entry.furnitureHeightMeters);
    const halfCup = 0.099 / 2;
    expect(Math.abs(occupied.position.x) + halfCup).toBeLessThanOrEqual(0.52);
    expect(Math.abs(occupied.position.z) + halfCup).toBeLessThanOrEqual(0.31);
    const separated = occupied.position.x + halfCup <= obstacle.min.x || occupied.position.x - halfCup >= obstacle.max.x
      || occupied.position.z + halfCup <= obstacle.min.z || occupied.position.z - halfCup >= obstacle.max.z;
    expect(separated).toBe(true);

    child.position = [1.5, 0.85, 0];
    child.scale = [8, 3, 1];
    attached.position.set(...child.position);
    attached.scale.set(...child.scale);
    const outside = plan(h);
    expect(new Box3().setFromObject(attached, true).min.x).toBeGreaterThan(1.125 / 2);
    expect(outside.key).toBe(initial.key);
    expect(outside.position.toArray()).toEqual(initial.position.toArray());
  });

  it("책상이 다른 부모 모델 아래에 중첩돼도 자기 메시로 상판을 막지 않고 부모·형제 장애물은 반영한다", () => {
    const schoolDesk = prop("korean-school-desk");
    const parentModel = createBgCustomModelInstance("stage-parent", 1);
    const parentGroup = new Group();
    parentGroup.userData.studioBg3dEntityId = parentModel.id;

    // 한국 학교 책상은 상판 높이(0.6864m)보다 전체 높이(0.75m)가 높아 자기 메시가 상판 위 공간(0.001..0.2)과 겹친다.
    const table = new Group();
    const deskMesh = new Mesh(new BoxGeometry(0.997, 0.75, 0.574));
    deskMesh.position.y = 0.375;
    table.add(deskMesh);
    const h = hostFor("sha256:" + schoolDesk.sha256, table);
    h.customModels[0].parentId = parentModel.id;
    table.userData.studioBg3dEntityId = h.customModels[0].id;
    parentGroup.add(table);
    h.customModels.unshift(parentModel);
    h.primitiveObjectsRef.current.set(parentModel.id, parentGroup);

    const open = plan(h);
    expect(open.position.y).toBeCloseTo(0.6864, 4);

    // 부모 그룹의 자체 장애물은 여전히 상판 위 빈자리 계산에 반영된다.
    const parentBlocker = new Mesh(new BoxGeometry(0.2, 0.2, 0.2));
    parentBlocker.position.set(open.position.x, 0.7864, open.position.z);
    parentGroup.add(parentBlocker);
    const avoided = plan(h);
    const halfCup = 0.099 / 2;
    const blockerBox = new Box3().setFromObject(parentBlocker, true);
    expect(
      avoided.position.x + halfCup <= blockerBox.min.x
      || avoided.position.x - halfCup >= blockerBox.max.x
      || avoided.position.z + halfCup <= blockerBox.min.z
      || avoided.position.z - halfCup >= blockerBox.max.z,
    ).toBe(true);
  });

  it("다른 소품과 겹치지 않는 자리를 다시 찾고, 여유가 없을 때와 기울어진 상판은 막는다", () => {
    const table = new Mesh(new BoxGeometry(1.107, 0.72, 0.972));
    table.rotation.y = Math.PI / 4;
    table.scale.set(1.2, 1.3, 1.1);
    const h = hostFor("sha256:" + prop("korean-pocha-table").sha256, table);
    const first = plan(h);
    const neighbor = new Mesh(new BoxGeometry(0.1, 0.2, 0.1));
    neighbor.position.copy(first.position);
    neighbor.rotation.y = table.rotation.y;
    h.primitiveObjectsRef.current.set("neighbor", neighbor);
    const next = plan({ ...h, primitives: [{ id: "neighbor" }] });
    expect(first.position.distanceTo(next.position)).toBeGreaterThan(0.105);
    expect(first.position.y).toBeCloseTo(0.36 * 1.3);
    expect(next.spec.entry.furnitureHeightMeters).toBeCloseTo(0.22);
    neighbor.scale.setScalar(20);
    expect(planStageTabletop({ ...h, primitives: [{ id: "neighbor" }] }, cup)).toBe("full");
    neighbor.visible = false;
    expect(plan({ ...h, primitives: [{ id: "neighbor" }] }).key).toBe(first.key);
    table.rotation.x = 0.35;
    expect(planStageTabletop(h, cup)).toBe("tilted");
  });

  it("상판 위 반복 소품의 실측 인스턴스 경계를 피하고 미표시 상태는 배치를 보류한다", () => {
    const table = new Mesh(new BoxGeometry(1.107, 0.72, 0.972));
    const h = hostFor("sha256:" + prop("korean-pocha-table").sha256, table);
    const first = plan(h);
    const positions = [first.position.toArray(), [4, 0, 0], [8, 0, 0]] as const;
    const blockers = positions.map((position, index) => ({
      ...createBgCustomModelInstance("storage-obstacle", index + 1),
      position: [...position] as [number, number, number],
      rotation: [0, 0, 0] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    }));
    h.customModels.push(...blockers);
    expect(planStageTabletop(h, cup)).toBe("unavailable");
    const mesh = new Mesh(new BoxGeometry(0.12, 0.2, 0.12));
    mesh.position.y = 0.1;
    const batch = createStudioBg3dThreeStaticInstanceBatch(new Group().add(mesh), blockers);
    if (!batch.ok) throw new Error(batch.code);
    const parent = new Scene().add(batch.root);
    const unregister = registerStudioStageFramingBatch(h.primitiveObjectsRef, batch, blockers);
    try {
      const next = plan(h);
      expect(next.position.distanceTo(first.position)).toBeGreaterThan(0.105);
      expect(next.position.y).toBeCloseTo(first.position.y);
      parent.remove(batch.root);
      expect(planStageTabletop(h, cup)).toBe("unavailable");
    } finally {
      unregister();
      batch.dispose();
    }
  });

  it("바닥과 상판 소품은 인물 착용 목록에서 빼고, 이름·해시 충돌과 숨김·잠금은 거부한다", () => {
    expect(tables).toHaveLength(11);
    expect(isStageWearableProp(cup)).toBe(true);
    for (const entry of STUDIO_STAGE_MESHY_PROP_PACK) {
      if (["floorSnap", "deskSurface"].includes(entry.socketBinding?.slot ?? "")) expect(isStageWearableProp(entry.id)).toBe(false);
    }
    const h = hostFor("sha256:" + prop("korean-school-desk").sha256, new Group());
    const [model] = h.customModels;
    expect(selectedTabletop(h)).toBeTruthy();
    for (const flags of [{ visible: false }, { locked: true }, { linkedSourceId: "mirror" }]) {
      expect(selectedTabletop({ ...h, customModels: [{ ...model, ...flags }] })).toBeNull();
    }
    expect(selectedTabletop({ ...h, modelLibrary: [{ id: model.modelId, contentHash: prop("cafe-bistro-table").sha256 }] })).toBeNull();
    expect(selectedTabletop({ ...h, selectedIds: new Set([model.id, "another"]) })).toBeNull();
    h.attachmentByStorageModelIdRef.current.clear();
    expect(selectedTabletop({ ...h, customModels: [{ ...model, name: prop("korean-school-desk").labelKo }] })).toBeNull();
  });
});

describe("상판과 소품 함께 선택", () => {
  function setup() {
    const table = new Mesh(new BoxGeometry(1.107, 0.72, 0.972));
    const h = { ...hostFor("sha256:" + prop("korean-pocha-table").sha256, table), setSelectedIds: vi.fn() };
    const desk = h.customModels[0];
    const drink = createBgCustomModelInstance("drink", 0);
    const mug = new Mesh(new BoxGeometry(0.099, 0.2, 0.099));
    const move = (x: number, y: number, z: number) => {
      mug.position.set(x, y, z);
      drink.position = mug.position.toArray();
    };
    move(0, 0.46, 0);
    h.customModels.push(drink);
    h.primitiveObjectsRef.current.set(drink.id, mug);
    h.attachmentByStorageModelIdRef.current.set(drink.modelId, { hash: "sha256:" + prop("iced-coffee-cup").sha256 });
    const anchor = selectedTabletopSupport(h);
    if (!anchor) throw new Error("가구를 선택하지 못했습니다.");
    return { h, desk, table, mug, drink, move, anchor, plan: () => planTabletopSelection(h, anchor) };
  }

  it("학교 책상과 닿은 티 세트 하나만 묶음에서 골라내고 분재를 올릴 자리를 다시 검사한다", async () => {
    const table = await readModel(catalogDesks[0].assetUrl);
    const h = { ...hostFor(classroomHash, table), setSelectedIds: vi.fn() };
    const [desk] = h.customModels;
    desk.rotation[1] = table.rotation.y = Math.PI / 4;
    const anchor = selectedTabletopSupport(h);
    if (!anchor) throw new Error("학교 책상 선택이 필요합니다.");
    const empty = plan(h, bonsai);
    const tea = plan(h, teaSet);
    const { entry } = tea.spec;
    const source = await readModel(entry.assetUrl);
    const items = [0, 3, 6].map(dx => placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
      { root: source, joints: [], normalizationScale: 1 }, "free", {
        classification: "prop", position: [tea.position.x + dx, tea.position.y, tea.position.z], rotationYRadians: desk.rotation[1],
      }));
    h.customModels.push(...items);
    const hash = "sha256:" + entry.sha256;
    h.attachmentByStorageModelIdRef.current.set(entry.id, { hash });
    const batch = createStudioBg3dThreeStaticInstanceBatch(source, items, hash);
    if (!batch.ok) throw new Error(batch.code);
    const parent = new Scene().add(batch.root);
    const unregister = registerStudioStageFramingBatch(h.primitiveObjectsRef, batch, items);
    try {
      expect(batch.batchedDrawCalls).toBe(1);
      const next = plan(h, bonsai);
      expect(next.position.distanceTo(empty.position)).toBeGreaterThan(0.1);
      expect(plan(h, bonsai).key).toEqual(next.key);
      expect(planTabletopSelection(h, anchor)).toEqual(new Set([desk.id, items[0].id]));
      expect(h.primitiveObjectsRef.current.size).toBe(1);
      const y = items[0].position[1];
      items[0].position[1] = y + 0.25;
      expect(planStageTabletop(h, bonsai)).toBe("unavailable");
      items[0].position[1] = y;
      expect(plan(h, bonsai).key).toEqual(next.key);
      parent.remove(batch.root);
      expect(planStageTabletop(h, bonsai)).toBe("unavailable");
      expect(planTabletopSelection(h, anchor)).toBe("unavailable");
    } finally {
      unregister();
      batch.dispose();
    }
  });

  it("모바일 책상의 공방 소품과 아이스 커피를 함께 선택하고 재개방 후에도 같은 받침에 맞춘다", () => {
    const asset = STUDIO_BG3D_REVIEWED_PROPS_MOBILE.find(item => item.fileName === "study-desk-mobile.glb");
    const surface = asset && stageTabletop(asset.sha256);
    if (!asset || !surface) throw new Error("원목 책상 상판을 확인하세요.");
    const h = { ...hostFor(asset.sha256, new Mesh(new BoxGeometry(...surface.size))), setSelectedIds: vi.fn() };
    const [desk] = h.customModels;
    const requested = ["eclipse-key", "cafe-handled-cup", "album-camera", "clay-flower-vase", "ceramic-courier", cup];
    const items = tabletopChoices(surface).filter(({ entry }) => requested.includes(entry.id));
    expect(items).toHaveLength(requested.length);
    for (const [i, { entry, size }] of items.entries()) {
      const model = createBgCustomModelInstance(entry.id, 0);
      const mesh = new Mesh(new BoxGeometry(...size));
      mesh.position.set((i % 3 - 1) * 0.33, surface.top - surface.size[1] / 2 + size[1] / 2, i < 3 ? -0.12 : 0.12);
      model.position = mesh.position.toArray();
      model.name = "진열 소품 " + (i + 1);
      h.customModels.push(model);
      h.primitiveObjectsRef.current.set(model.id, mesh);
      h.attachmentByStorageModelIdRef.current.set(model.modelId, { hash: "sha256:" + entry.sha256 });
    }
    const ids = new Set(h.customModels.map(model => model.id));
    const anchor = selectedTabletopSupport(h);
    if (!anchor) throw new Error("책상을 선택하지 못했습니다.");
    expect(planTabletopSelection(h, anchor)).toEqual(ids);

    // 보관함에서 새 저장 ID를 받아도 장면의 별칭이나 이전 저장 키에 의존하지 않는다.
    const entries = [{ id: desk.modelId, sha256: asset.sha256.slice(7), byteLength: asset.byteSize },
      ...items.map(({ entry }) => entry)];
    const restored = reopenStageActors(h.customModels, entries);
    const reopened = {
      ...h, customModels: restored,
      attachmentByStorageModelIdRef: { current: new Map(entries.map((entry, i) =>
        [restored[i].modelId, { hash: "sha256:" + entry.sha256 }] as const)) },
    };
    const support = selectedTabletopSupport(reopened);
    if (!support) throw new Error("다시 연 책상을 선택하지 못했습니다.");
    expect(planTabletopSelection(reopened, support)).toEqual(ids);
    expect(stageTabletopContacts(reopened, restored, [], ids)).toEqual(
      new Map(restored.slice(1).map(item => [item.id, desk.id] as const)));
  });

  it("받침이 같은 원본의 복제본이어도 위치와 실제 지지면을 대조하고 중복할 때는 거절한다", () => {
    const { h, desk, drink, plan, move, table } = setup();
    const other = { ...desk, id: "neighbor", position: new Vector3(2, 0, 0).toArray() };
    const twin = table.clone();
    twin.position.fromArray(other.position);
    h.customModels.push(other);
    h.primitiveObjectsRef.current.set(other.id, twin);
    expect(plan()).toEqual(new Set([desk.id, drink.id]));
    move(2, 0.46, 0);
    expect(plan()).toBe("empty");
    move(0, 0.46, 0);
    twin.position.set(0, 0, 0);
    other.position = twin.position.toArray();
    expect(plan()).toBe("ambiguous");
    expect(h.setSelectedIds).not.toHaveBeenCalled();
  });

  it("테이블 아래·공중·밖의 물체와 상판 없는 빈 경계 상자를 제외한다", () => {
    const { h, desk, move, plan } = setup();
    for (const [x, y] of [[0, 0.1], [0, 0.48], [0.31, 0.46]]) {
      move(x, y, 0);
      expect(plan()).toBe("empty");
    }
    move(0, 0.46, 0);
    const frame = new Group();
    for (const side of [-1, 1]) {
      const rail = new Mesh(new BoxGeometry(0.1, 0.72, 0.972));
      rail.position.x = side * 0.5035;
      frame.add(rail);
    }
    h.primitiveObjectsRef.current.set(desk.id, frame);
    expect(plan()).toBe("empty");
  });

  it("잠금·숨김·다른 계층·손 소품·검증 실패·이름만 같은 모형을 선택하지 않는다", () => {
    const { h, drink, anchor, desk } = setup();
    for (const change of [{ locked: true }, { visible: false }, { parentId: "other" }, { linkedSourceId: "mirror" },
      { handGrip: { side: "left" as const } }]) {
      expect(planTabletopSelection({ ...h, customModels: [desk, { ...drink, ...change }] }, anchor)).toBe("empty");
    }
    expect(planTabletopSelection({ ...h, effectivelyVisibleLayerIds: new Set([desk.id]) }, anchor)).toBe("empty");
    expect(planTabletopSelection({ ...h, readyCloneIds: new Set([desk.id]) }, anchor)).toBe("empty");
    const ids = new Set([desk.id, drink.id]);
    expect(stageTabletopContacts(h, [{ ...desk, locked: true }, drink], [], ids)).toBe("unavailable");
    drink.name = prop("iced-coffee-cup").labelKo;
    h.attachmentByStorageModelIdRef.current.delete(drink.modelId);
    expect(planTabletopSelection(h, anchor)).toBe("empty");
  });

  it("포착한 가구와 현재 선택이 다르거나 화면 변환이 늦을 때, 캡처·복원 중에는 선택을 유지한다", () => {
    const { h, anchor, drink, mug, plan } = setup();
    for (const state of [{ selectedIdsRef: { current: new Set([drink.id]) } }, { frozenCut: true },
      { captureInFlightRef: { current: true } }, { isBatchRenderingShots: true }, { isRestoringScene: true },
      { isTransforming: true }, { placementActive: true }]) {
      expect(planTabletopSelection({ ...h, ...state }, anchor)).toBe("unavailable");
    }
    mug.position.z += 0.1;
    expect(plan()).toBe("unavailable");
    expect(h.setSelectedIds).not.toHaveBeenCalled();
  });
});

describe("상판 소품을 장면에 반영할 때", () => {
  it("학교 책상에 놓인 티 세트를 그대로 두고 첫 구도와 옆 구도에서 분재의 실제 윤곽을 좌우로 분리한다", async () => {
    const table = await readModel(classroomDesk.assetUrl);
    const h = hostFor(classroomHash, table);
    const surface = stageTabletop(classroomHash);
    const frame = surface && tableFrame(table, surface);
    if (!frame || !surface || typeof surface.outline === "number") throw new Error("학교 책상 실측값이 없습니다.");
    const bounds = new Box3().setFromObject(table, true);
    const first = fitStudioBg3dCameraToBounds({
      bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
      camera: { position: [0.65, 0.7, 1], target: [0, 0, 0], fovDegrees: 36 },
      viewportAspect: 948 / 722, padding: 1.45, minimumRadius: 0.02,
    });
    if (!first) throw new Error("첫 구도가 없습니다.");
    const front = new PerspectiveCamera(first.fovDegrees, 948 / 722, 0.1, 100);
    front.position.fromArray(first.position);
    const side = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    side.position.fromArray(first.target).add(new Vector3(2, 0.7, 0));
    const mount = (root: Object3D, proposal: ReturnType<typeof plan>) => {
      const item = placeStudioBg3dImportedModel(createBgCustomModelInstance(proposal.spec.entry.id, 1),
        { root, joints: [], normalizationScale: 1 }, "free", {
          classification: "prop", position: proposal.position.toArray(), rotationYRadians: proposal.spec.rotationYRadians,
        });
      root.position.fromArray(item.position);
      root.rotation.set(...item.rotation);
      root.scale.fromArray(item.scale);
      return item;
    };
    const initial = plan(h, teaSet);
    const tea = await readModel(initial.spec.entry.assetUrl);
    const placed = mount(tea, initial);
    h.customModels.push(placed);
    h.primitiveObjectsRef.current.set(placed.id, tea);
    h.attachmentByStorageModelIdRef.current.set(placed.modelId, { hash: "sha256:" + initial.spec.entry.sha256 });
    const fixed = tabletopBounds(tea, frame.project).bounds;
    const fallback = plan(h, bonsai);
    const tree = await readModel(fallback.spec.entry.assetUrl);
    const positions = new Set<string>();
    for (const camera of [front, side]) {
      camera.lookAt(...first.target);
      camera.updateMatrixWorld();
      const view = { ...h, captureRef: { current: { camera } } };
      const proposal = plan(view, bonsai);
      positions.add(proposal.key);
      expect(plan(view, bonsai).key).toBe(proposal.key);
      const plant = tree.clone();
      mount(plant, proposal);
      const screen = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const cups = tabletopBounds(tea, screen).bounds;
      const leaves = tabletopBounds(plant, screen).bounds;
      expect(Math.max(cups.min.x - leaves.max.x, leaves.min.x - cups.max.x)).toBeGreaterThan(0.01);
      const footprint = tabletopBounds(plant, frame.project).bounds;
      expect(footprint.min.y).toBeCloseTo(0, 5);
      expect(footprint.intersectsBox(fixed)).toBe(false);
      expect(Math.max(-footprint.min.x, footprint.max.x)).toBeLessThan(surface.outline[0] - 0.005);
      expect(Math.max(-footprint.min.z, footprint.max.z)).toBeLessThan(surface.outline[1] - 0.005);
      expect(tabletopBounds(tea, frame.project).bounds).toEqual(fixed);
    }
    expect(positions.size).toBe(2);
    front.projectionMatrix.makeScale(0, 0, 0);
    expect(plan({ ...h, captureRef: { current: { camera: front } } }, bonsai).key).toBe(fallback.key);
  });

  it("화면에서 잘 보이던 자리도 가려지면 다시 찾고 상판 전체가 차면 배치를 거절한다", () => {
    const table = new Mesh(new BoxGeometry(1.1, 0.76, 0.65));
    const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    camera.position.set(0, 1.2, 3);
    camera.lookAt(0, 0.38, 0);
    camera.updateMatrixWorld();
    const h = { ...hostFor(classroomHash, table), captureRef: { current: { camera } } };
    const tea = new Mesh(new BoxGeometry(0.37, 0.15, 0.22));
    tea.position.copy(plan(h, teaSet).position);
    tea.position.y += 0.075;
    h.primitiveObjectsRef.current.set("tray", tea);
    const first = plan({ ...h, primitives: [{ id: "tray" }] }, bonsai);
    const blocker = new Mesh(new BoxGeometry(0.1, 0.2, 0.1));
    blocker.position.copy(first.position);
    h.primitiveObjectsRef.current.set("blocker", blocker);
    const occupied = { ...h, primitives: [{ id: "tray" }, { id: "blocker" }] };
    const next = plan(occupied, bonsai);
    expect(next.key).not.toBe(first.key);
    expect(next.position.x * first.position.x).toBeLessThan(0);
    blocker.scale.setScalar(25);
    expect(planStageTabletop(occupied, bonsai)).toBe("full");
  });

  it.each(catalogDesks)("돌리고 늘린 $labelKo 위에 티 세트와 분재를 겹치지 않게 놓고 원고를 다시 열어 함께 선택한다", async furniture => {
    const surfaceHash = "sha256:" + furniture.sha256;
    const table = await readModel(furniture.assetUrl);
    table.position.set(1.3, 0.15, -2.7);
    table.rotation.y = 0.61;
    table.scale.set(1.2, 1.1, 0.85);
    const h = { ...hostFor(surfaceHash, table), setSelectedIds: vi.fn() };
    const [desk] = h.customModels;
    desk.position = table.position.toArray();
    desk.rotation = [0, table.rotation.y, 0];
    desk.scale = table.scale.toArray();
    const surface = stageTabletop(surfaceHash);
    const frame = surface && tableFrame(table, surface);
    if (!frame) throw new Error("책상 상판을 확인하세요.");
    const entries = [{ id: desk.modelId, sha256: furniture.sha256, byteLength: furniture.byteLength }];
    const footprints: Box3[] = [];
    h.importMarketplaceModelFiles.mockResolvedValue(true);
    for (const [id, width] of [[teaSet, 0.37], [bonsai, 0.236]] as const) {
      const { key, spec } = plan(h, id);
      const current = () => plan(h, id).key === key;
      await expect(importStageActors(h, [spec], fetchAsset, current)).resolves.toBe(true);
      const [, rights, , mount, placements, camera, , guard] = h.importMarketplaceModelFiles.mock.calls[footprints.length];
      expect(guard?.()).toBe(true);
      expect(rights?.licenseName).toBe("CC0-1.0");
      expect(camera).toBeUndefined();
      expect(mount).toBe("free");
      expect(placements?.[0]).toMatchObject({ classification: "prop", position: spec.positionOffset });
      expect(placements?.[0].rotationYRadians).toBeCloseTo(table.rotation.y);
      expect(placements?.[0]).not.toHaveProperty("heightMeters");
      const root = await readModel(spec.entry.assetUrl);
      const placed = placeStudioBg3dImportedModel(createBgCustomModelInstance(id, entries.length),
        { root, joints: [], normalizationScale: 1 }, mount, placements?.[0]);
      root.position.fromArray(placed.position);
      root.rotation.set(...placed.rotation);
      root.scale.fromArray(placed.scale);
      const { bounds } = tabletopBounds(root, frame.project);
      expect(bounds.getSize(new Vector3()).x * frame.scale.x).toBeCloseTo(width, 3);
      expect(bounds.min.y).toBeCloseTo(0, 5);
      expect(footprints.some(other => other.intersectsBox(bounds))).toBe(false);
      footprints.push(bounds);
      entries.push(spec.entry);
      h.customModels.push(placed);
      h.primitiveObjectsRef.current.set(placed.id, root);
      h.attachmentByStorageModelIdRef.current.set(placed.modelId, { hash: "sha256:" + spec.entry.sha256 });
    }
    const restored = reopenStageActors(h.customModels, entries);
    const reopened = {
      ...h, customModels: restored,
      attachmentByStorageModelIdRef: { current: new Map(entries.map((entry, i) =>
        [restored[i].modelId, { hash: "sha256:" + entry.sha256 }] as const)) },
    };
    const anchor = selectedTabletopSupport(reopened);
    if (!anchor) throw new Error("다시 연 책상을 선택하지 못했습니다.");
    expect(planTabletopSelection(reopened, anchor)).toEqual(new Set(restored.map(model => model.id)));
  });

  it("물레 한 대의 GLB와 출처를 보존하고 실제 책상과 함께 선택한다", async ({ onTestFinished }) => {
    const desk = tables.find(({ url }) => url.endsWith("study-desk-desktop.glb"));
    if (!desk) throw new Error("원목 서랍 책상이 없습니다.");
    const table = await readModel(desk.url);
    table.rotation.y = 0.61;
    table.position.set(1.3, 0, -2.7);
    const h = { ...hostFor(desk.hash, table), setSelectedIds: vi.fn() };
    const [model] = h.customModels;
    model.position = table.position.toArray();
    model.rotation = [0, table.rotation.y, 0];
    const { id, sha256, byteSize, provenance } = POTTERY_WHEEL;
    const { key, spec } = plan(h, id);
    const current = () => plan(h, id).key === key;
    await expect(importStageActors(h, [spec, plan(h, cup).spec], fetchAsset, current)).resolves.toBe(false);
    expect(h.importMarketplaceModelFiles).not.toHaveBeenCalled();

    // 테스트에서는 웹 워커 대신 같은 검증기를 직접 실행해 실제 배포 파일을 보관함에 준비한다.
    vi.stubGlobal("fetch", fetchAsset);
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const { getStoredBg3dModelV12, createStudioBg3dModelAttachment } = await import("./bg3d-model-library");
    const record = await getStoredBg3dModelV12(id, { executionBackend: "direct" });
    if (!record) throw new Error("물레의 배포 원본을 확인할 수 없습니다.");
    const expectedRights = { status: "licensed", commercialUse: true, licenseName: provenance.license,
      attributionRequired: true, attribution: provenance.attribution };
    expect(createStudioBg3dModelAttachment(record, { attachmentId: "wheel" })).toMatchObject({
      source: "bundled", hash: sha256, byteSize, rights: expectedRights,
    });
    h.importMarketplaceModelFiles.mockResolvedValue(true);
    await expect(importStageActors(h, [spec], fetchAsset, current)).resolves.toBe(true);
    expect(h.importMarketplaceModelFiles).toHaveBeenCalledOnce();
    const [files, rights, , mount, placements] = h.importMarketplaceModelFiles.mock.calls[0];
    expect(files).toHaveLength(1);
    expect(bundledStageRecord(files)).toBe(record);
    expect(rights).toMatchObject({ ...expectedRights, aiGenerated: "yes" });
    expect(placements).toHaveLength(1);
    const root = await readModel(spec.entry.assetUrl);
    const dimensions = new Box3().setFromObject(root, true).getSize(new Vector3());
    potteryWheel.bounds.forEach((length, i) => expect(dimensions.getComponent(i)).toBeCloseTo(length, 6));
    const wheel = placeStudioBg3dImportedModel(createBgCustomModelInstance(id, 1), { root, joints: [] }, mount, placements?.[0]);
    root.position.fromArray(wheel.position);
    root.rotation.set(...wheel.rotation);
    root.scale.fromArray(wheel.scale);
    const bounds = new Box3().setFromObject(root, true);
    expect(bounds.min.y).toBeCloseTo(new Box3().setFromObject(table, true).max.y, 5);
    expect(bounds.max.y - bounds.min.y).toBeCloseTo(0.27, 5);
    expect(wheel.rotation[1]).toBeCloseTo(table.rotation.y);
    h.customModels.push(wheel);
    h.primitiveObjectsRef.current.set(wheel.id, root);
    h.attachmentByStorageModelIdRef.current.set(wheel.modelId, { hash: sha256 });
    const anchor = selectedTabletopSupport(h);
    if (!anchor) throw new Error("책상을 선택하지 못했습니다.");
    const ids = new Set([model.id, wheel.id]);
    expect(planTabletopSelection(h, anchor)).toEqual(ids);
    expect(stageTabletopContacts(h, h.customModels, [], ids)).toEqual(new Map([[wheel.id, model.id]]));
    expect(planStageTabletop(h, id)).toBe("full");
    h.attachmentByStorageModelIdRef.current.set(wheel.modelId, { hash: provenance.sourceGlbSha256 });
    expect(planTabletopSelection(h, anchor)).toBe("empty");
  });

  it("원점이 중앙인 실제 노트북의 바닥을 맞추고 추가·취소·다시 실행을 한 번에 처리한다", async () => {
    const table = new Mesh(new BoxGeometry(1.107, 0.72, 0.972));
    table.position.set(3, 0.36, -2);
    table.rotation.y = 0.49;
    const h = hostFor("sha256:" + prop("korean-pocha-table").sha256, table);
    const { key, spec } = plan(h, "meshy-prop-open-laptop");
    const original = { primitives: [], customModels: h.customModels, document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT };
    const refs: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    resetStudioBg3dCommandHistory(refs, createStudioBg3dHistorySnapshot(original));
    const setSelectedIds = vi.fn();
    const commit = vi.fn<Parameters<typeof commitStudioBg3dModelImport>[0]["commitImmediateHistoryTransition"]>(
      (primitives, customModels, document, before, options) => {
        if (!before) throw new Error("기존 장면이 필요해요.");
        commitStudioBg3dHistoryTransition(refs, {
          before, after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }), commandId: options?.commandId,
        });
      });
    h.importMarketplaceModelFiles.mockImplementation(async (files, rights, _signal, mount, placements, camera, replacement, current) => {
      expect(files).toHaveLength(1);
      expect(placements).toHaveLength(1);
      expect(rights?.status).toBe("licensed");
      expect(camera).toBeUndefined();
      expect(replacement).toBeUndefined();
      if (!current?.()) return false;
      const root = await readModel(spec.entry.assetUrl);
      const placed = placeStudioBg3dImportedModel(createBgCustomModelInstance("laptop", 1), { root, joints: [] }, mount, placements?.[0]);
      root.position.set(...placed.position);
      root.rotation.set(...placed.rotation);
      root.scale.set(...placed.scale);
      const bounds = new Box3().setFromObject(root, true);
      expect(bounds.min.y).toBeCloseTo(0.72);
      expect(bounds.max.y).toBeCloseTo(0.94);
      expect(placed.rotation[1]).toBeCloseTo(table.rotation.y);
      commitStudioBg3dModelImport({
        commitImmediateHistoryTransition: commit, replaceCanonicalDocumentState: vi.fn(), setRefTick: vi.fn(), setSelectedIds,
      }, original, [placed]);
      expect(setSelectedIds).toHaveBeenCalledExactlyOnceWith(new Set([placed.id]));
      return true;
    });
    const current = () => plan(h, spec.entry.id).key === key;
    await expect(importStageActors(h, [spec], fetchAsset, current)).resolves.toBe(true);
    expect(commit).toHaveBeenCalledOnce();
    expect(refs.historyRef.current).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toMatchObject(original);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.customModels.map(model => model.modelId)).toEqual(["storage-desk", "laptop"]);
  });

  it("파일 오류나 취소된 장면의 요청은 저장에 진입하지 않는다", async () => {
    const h = hostFor("sha256:" + prop("korean-pocha-table").sha256, new Mesh(new BoxGeometry(1.107, 0.72, 0.972)));
    const { spec } = plan(h);
    const abort = new AbortController();
    const beginStageImport = () => ({ signal: abort.signal, isCurrent: () => !abort.signal.aborted, allowInitialCamera: false });
    await expect(importStageActors(h, [spec], async () => new Response("", { status: 500 }))).resolves.toBe(false);
    await expect(importStageActors({ ...h, beginStageImport }, [spec], async url => {
      abort.abort();
      return fetchAsset(url);
    })).resolves.toBe(false);
    expect(h.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });
});
