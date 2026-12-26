import { readFileSync } from "node:fs";
import { Box3, BoxGeometry, Group, Mesh, Object3D, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { studioBg3dPositionAtContact } from "./studio-bg3d-import-placement";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { planStageBundleLayout, stageBundleSupportId } from "./studio-stage-bundle-layout";
import { recoverStageBundle } from "./studio-stage-bundle-recovery";
import { captureStageBundleSelection } from "./studio-stage-catalog-selection";
import { resolveGenreStarterBundleSpawnPlan, STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES } from "./studio-stage-mcp-asset-packs";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { stageTabletopContacts } from "./studio-stage-tabletop-selection";

const laptop = "meshy-prop-open-laptop";
const coffee = "modern-cafe-creator";
const office = "noir-detective-nightshift";
const up = new Vector3(0, 1, 0);

async function fixture(id: string, remove: string[], profile: "desktop" | "mobile" = "desktop", cache = new Map<string, Group>()) {
  const full = resolveGenreStarterBundleSpawnPlan(id, [], profile);
  const layout = planStageBundleLayout(full);
  const objects = new Map<string, Object3D>();
  const attachments = new Map<string, { hash: string }>();
  const selected = new Set<string>();
  const models = [];
  const turn = 0.57, scale = 1.13;
  const world = (point: readonly number[]) => new Vector3().fromArray(point).applyAxisAngle(up, turn)
    .multiplyScalar(scale).add(new Vector3(2.53, 0.17, -0.53)).toArray();
  for (const { entry, positionOffset, rotationYRadians } of layout) {
    if (remove.includes(entry.id)) continue;
    if (!positionOffset || rotationYRadians === undefined) throw new Error(entry.id);
    let asset = cache.get(entry.sha256);
    if (!asset) {
      asset = (await loadStageMesh(entry.assetUrl)).root;
      cache.set(entry.sha256, asset);
    }
    const root = asset.clone();
    const { size, localInsertionPoint } = measureStudioBg3dPlacementAsset(root);
    const factor = (entry.furnitureHeightMeters ?? size[1]) * scale / size[1];
    const yaw = turn + rotationYRadians;
    const group = new Group();
    group.add(root);
    group.scale.setScalar(factor);
    group.rotation.y = yaw;
    group.position.set(...studioBg3dPositionAtContact(world(positionOffset), localInsertionPoint, yaw, factor));
    group.updateMatrixWorld();
    rememberStageModelFootprint(group, new Box3().setFromObject(root, true), root);
    const model = {
      id: entry.id, modelId: "storage-" + entry.id, visible: true, locked: true, position: group.position.toArray(),
      scale: group.scale.toArray(), rotation: [0, yaw, 0] as const,
    };
    models.push(model);
    objects.set(model.id, group);
    attachments.set(model.modelId, { hash: "sha256:" + entry.sha256 });
  }
  const host = {
    primitiveObjectsRef: { current: objects }, attachmentByStorageModelIdRef: { current: attachments },
    physicsRuntimeSourceRef: { current: { customModels: models } }, selectedIdsRef: { current: selected },
    open: true, isTransforming: false, cutDocumentKey: "page",
  };
  const selection = captureStageBundleSelection(host);
  const pending = resolveGenreStarterBundleSpawnPlan(id, selection.ids, profile);
  const recover = () => recoverStageBundle(host, full, pending);
  return { host, models, layout, objects, attachments, selected, pending, recover, selection, world, turn, scale };
}

describe("기존 받침에 묶음의 누락품 복원", () => {
  it.each([
    ["creator-studio-desk", "korean-school-desk", ["smartphone-tripod", "open-laptop"]],
    ["rooftop-afterschool-breeze", "rooftop-steel-bench", ["fantasy-lantern"]],
    ["korean-pocha-night", "korean-pocha-table", ["fantasy-lantern"]],
    ["seoul-oktap-starlight", "korean-pocha-table", []],
  ] as const)("%s의 회전·확대한 실제 가구 위 소품만 찾는다", async (id, furniture, expected) => {
    const { host, models } = await fixture(id, []);
    const table = "meshy-prop-" + furniture;
    expect(models.some(model => model.id === table)).toBe(true);
    const contacts = stageTabletopContacts(host, models.map(model => ({ ...model, locked: false })), [], table);
    expect(contacts).toEqual(new Map(expected.map(prop => ["meshy-prop-" + prop, table] as const)));
  });

  it.each(["desktop", "mobile"] as const)("%s에서 이동·회전·확대하고 잠근 GLB 상판마다 원래 자리를 되찾는다", async profile => {
    const cache = new Map<string, Group>();
    for (const { id } of STUDIO_STAGE_SELECTABLE_GENRE_STARTER_BUNDLES) {
      const full = resolveGenreStarterBundleSpawnPlan(id, [], profile);
      for (const item of full) {
        if (!stageBundleSupportId(full, item.id)) continue;
        const { recover, layout, world, turn, scale } = await fixture(id, [item.id], profile, cache);
        const spec = layout.find(part => part.entry.id === item.id);
        const result = recover();
        if (!result || !spec?.positionOffset || spec.rotationYRadians === undefined) throw new Error(id + " / " + item.id);
        expect(result.models).toHaveLength(1);
        expect(result.isCurrent()).toBe(true);
        const [restored] = result.models;
        expect(restored.entry).toBe(item);
        expect(restored.initialCamera).toBeUndefined();
        expect(restored.rotationYRadians).toBeCloseTo(spec.rotationYRadians + turn, 5);
        world(spec.positionOffset).forEach((v, axis) => expect(restored.positionOffset?.[axis]).toBeCloseTo(v, 5));
        expect(restored.surfaceHeightMeters).toBeCloseTo((item.furnitureHeightMeters ?? 0) * scale, 5);
      }
    }
  }, 30_000);
  it("상판만 남아도 같은 받침의 음료와 노트북을 한 번에 원래 자리에 놓는다", async () => {
    const { recover, models, layout, world } = await fixture(coffee, [laptop, "meshy-prop-iced-coffee-cup", "meshy-prop-cafe-bistro-table"]);
    expect(models).toHaveLength(1);
    const before = structuredClone(models);
    const result = recover();
    if (!result) throw new Error("카페의 받침을 찾지 못했습니다.");
    expect(result.models).toHaveLength(3);
    for (const restored of result.models) {
      const expected = layout.find(spec => spec.entry.id === restored.entry.id)?.positionOffset;
      if (!expected) throw new Error(restored.entry.id);
      world(expected).forEach((v, axis) => expect(restored.positionOffset?.[axis]).toBeCloseTo(v, 5));
    }
    expect(models).toEqual(before);
  });

  it("같은 책상이 둘이면 선택한 한 개만 쓰고 숨김·변환 중·서로 다른 원본은 거절한다", async () => {
    const { recover, host, models, objects, selected, pending } = await fixture(office, [laptop]);
    const first = models[0];
    expect(recover()?.models).toHaveLength(1);
    first.visible = false;
    expect(recover()).toBeNull();
    first.visible = true;
    host.isTransforming = true;
    expect(recover()).toBeNull();
    host.isTransforming = false;
    const conflict = { ...host, modelLibrary: [{ id: first.modelId, contentHash: "sha256:" + "0".repeat(64) }] };
    expect(recoverStageBundle(conflict, resolveGenreStarterBundleSpawnPlan(office, []), pending)).toBeNull();
    const root = objects.get(first.id);
    if (!root) throw new Error("책상 없음");
    const second = root.clone();
    second.position.x += 5;
    second.updateMatrixWorld();
    rememberStageModelFootprint(second, new Box3().setFromObject(second, true), second.children[0]);
    models.push({ ...first, id: "second", position: second.position.toArray() });
    objects.set("second", second);
    expect(recover()).toBeNull();
    selected.add(first.id);
    const left = recover();
    if (!left) throw new Error("첫 책상 없음");
    selected.clear();
    selected.add("second");
    expect(left.isCurrent()).toBe(false);
    const right = recover();
    expect(right?.models[0].positionOffset?.[0]).toBeCloseTo((left.models[0].positionOffset?.[0] ?? 0) + 5, 5);
    selected.add(first.id);
    expect(recover()).toBeNull();
  });

  it.each([
    [coffee, [laptop, "meshy-prop-iced-coffee-cup"]],
    ["rainy-school-commute", ["meshy-prop-handheld-smartphone", "meshy-prop-iced-coffee-cup"]],
    ["academy-hallway-locker-lunch", ["meshy-prop-convenience-bento-tray"]],
    ["rofan-arcane-archive", ["meshy-prop-fantasy-grimoire", "meshy-prop-atelier-desk-lamp"]],
  ] as const)("%s에서 한 자리라도 막히면 전체를 보류하고 비운 뒤에만 누락품을 추가한다", async (id, props) => {
    const { host, recover, objects, models, pending } = await fixture(id, [...props]);
    const origin = recover()?.models[0].positionOffset;
    if (!origin) throw new Error("상판 없음");
    const box = new Mesh(new BoxGeometry(0.05, 0.05, 0.05));
    box.position.set(...origin);
    box.position.y += 0.05;
    objects.set("blocker", box);
    const blocker = { ...models[0], id: "blocker", modelId: "unknown", position: box.position.toArray(),
      scale: box.scale.toArray(), rotation: [0, 0, 0] as const };
    models.push(blocker);
    expect(recover()).toBeNull();
    box.position.x += 4;
    blocker.position = box.position.toArray();
    const before = structuredClone(models);
    const safe = recover();
    expect(safe?.models.map(spec => spec.entry.id)).toEqual(props);
    expect(safe?.isCurrent()).toBe(true);
    expect(models).toEqual(before);
    box.position.x -= 4;
    expect(safe?.isCurrent()).toBe(false);
    expect(recoverStageBundle({ ...host, effectivelyVisibleLayerIds: new Set() },
      resolveGenreStarterBundleSpawnPlan(id, []), pending)).toBeNull();
  });

  it("실제 가져오기는 활성 원고와 위치가 그대로일 때만 높이·좌표를 한 번 전달한다", async () => {
    const { host, recover, models, selection, objects, scale } = await fixture(office, [laptop]);
    const placed = recover();
    if (!placed) throw new Error("상판 없음");
    const [spec] = placed.models;
    const files = readFileSync(new URL("../../../../public" + spec.entry.assetUrl, import.meta.url));
    const current = () => selection.isCurrent() && placed.isCurrent();
    let imports = 0;
    const importer: NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]> =
      async (_files, _rights, _signal, _mount, placements, camera, _replacement, valid) => {
        expect(valid?.()).toBe(true);
        expect(camera).toBeUndefined();
        expect(placements?.[0]?.position).toEqual(spec.positionOffset);
        expect(placements?.[0]?.heightMeters).toBeCloseTo(0.22 * scale);
        imports++;
        return false;
      };
    const h = { ...host, importMarketplaceModelFiles: importer };
    const fetchModel = async () => new Response(Uint8Array.from(files));
    await importStageActors(h, placed.models, fetchModel, current);
    expect(imports).toBe(1);
    const group = objects.get(models[0].id);
    if (!group) throw new Error("책상 없음");
    await importStageActors(h, placed.models, async () => {
      group.position.x += 0.5;
      return fetchModel();
    }, current);
    expect(imports).toBe(1);
    expect(current()).toBe(false);
    group.position.x -= 0.5;
    host.cutDocumentKey = "another";
    expect(current()).toBe(false);
    host.cutDocumentKey = "page";
    host.physicsRuntimeSourceRef.current = { customModels: [...models] };
    expect(current()).toBe(false);
  });
});
