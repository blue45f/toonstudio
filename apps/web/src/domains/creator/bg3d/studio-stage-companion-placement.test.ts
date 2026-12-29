import { readFileSync } from "node:fs";
import { Bone, Box3, BoxGeometry, Float32BufferAttribute, Group, Mesh, PerspectiveCamera, Scene, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { createStudioBg3dImportedInstances, planStudioBg3dImportPlacements } from "./studio-bg3d-import-placement";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { importStageActors, spawnStageActorOnHost, stagePlacementHint, type StageSpawnSpec, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { planStageBackrestSeat } from "./studio-stage-backrest-seat";
import { STAGE_COMPANIONS_BY_MODEL } from "./studio-stage-character-props";
import { captureStageBundleSelection } from "./studio-stage-catalog-selection";
import { captureStageCompanionPlacement, captureStageFloorPropImport } from "./studio-stage-companion-placement";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
import { STAGE_SEARCH_PROPS } from "./studio-stage-prop-search";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";
import { measureStageSeatSupport } from "./studio-stage-seat-support";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";
import { createStudioBg3dThreeStaticInstanceBatch } from "./studio-bg3d-three-instancing";
import { registerStudioStageFramingBatch } from "./studio-stage-instanced-framing";

type Point = readonly [number, number, number];

function item(id: string, modelId: string, position: Point, group = new Group(), yaw = 0) {
  group.position.set(...position);
  group.rotation.y = yaw;
  const model: StudioStageModel = { id, modelId, position, rotation: [0, yaw, 0], locked: true };
  return { model, group };
}

function box(width: number, height: number, depth: number) {
  const mesh = new Mesh(new BoxGeometry(width, height, depth));
  mesh.position.y = height / 2;
  return mesh;
}

function scene(...items: ReturnType<typeof item>[]) {
  return {
    customModels: items.map(({ model }) => model),
    primitiveObjectsRef: { current: new Map(items.map(({ model, group }) => [model.id, group])) },
    genericModelClassifications: new Map([["person", "character"]]),
    selectedIdsRef: { current: new Set<string>() },
  };
}

function room() {
  const asset = STUDIO_BG3D_ENVIRONMENT_ASSETS.find(entry => entry.fileName === "seoul_subway_platform.glb");
  if (!asset) throw new Error("승강장 배경 누락");
  const root = new Group().add(box(4, 0.12, 4));
  const group = new Group().add(root);
  group.updateMatrixWorld(true);
  rememberStageModelFootprint(group, new Box3(new Vector3(-2, 0, -2), new Vector3(2, asset.bounds[1], 2)), root);
  return { room: item("room", asset.id, [4, 1, -3], group, Math.PI / 2), root };
}

type Host = Parameters<typeof captureStageCompanionPlacement>[0];

function plan(h: Host, radius = 0.18, height = 0.375) {
  const result = captureStageCompanionPlacement(h, radius, height);
  if (!result) throw new Error("반려동물 자리 누락");
  expect(result.isCurrent()).toBe(true);
  return result;
}

function floorProp(name: string) {
  const entry = findStudioStageActorCatalogEntry("stage-prop-" + name);
  if (!entry?.besideCast) throw new Error("인물 옆에 놓을 소품이 없습니다. " + name);
  return { entry, size: entry.besideCast };
}

function furniture(h: Host, name = "vending-machine") {
  const { entry, size } = floorProp(name);
  const result = captureStageFloorPropImport(h, [{ entry }], true);
  if (!result?.positionOffset) throw new Error("가구를 놓을 자리가 없습니다. " + name);
  expect(result.isCurrent()).toBe(true);
  return { position: result.positionOffset, isCurrent: result.isCurrent, size };
}

describe("같은 바닥에 반려동물과 독립 소품 배치", () => {
  const fetchAsset: typeof fetch = async input => {
    const path = new URL(String(input), "https://toonstudio.test").pathname;
    return new Response(Uint8Array.from(readFileSync(new URL("../../../../public" + path, import.meta.url))));
  };

  it.each(["school-desk", "vending-machine", "neon-bench", "rune-chest"])("%s는 가구를 피해 선택한 인물 옆에 독립 소품으로 놓는다", async name => {
    const { entry, size } = floorProp(name);
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const h = { ...scene(item("other", "person", [-2, 0, 0]), item("lead", "person", [2, 0, 0]),
      item("shelf", "shelf", [2.9, 0, 0], new Group().add(box(0.3, 0.8, 0.3)))), importMarketplaceModelFiles: importer };
    h.selectedIdsRef.current.add("lead");
    const before = JSON.stringify(h.customModels);
    await expect(importStageActors(h, [{ entry }], fetchAsset)).resolves.toBe(true);
    const call = importer.mock.calls[0];
    expect(call[3]).toBe("floor");
    const primary = call[0][0];
    const [placement] = planStudioBg3dImportPlacements(call[0], new Set<File>(), [
      { format: "glb", primary, primaryPath: primary.name },
    ], call[4]);
    if (!placement) throw new Error("가구 배치 정보 누락");
    expect(placement.classification).toBe("prop");
    expect(placement.gripTarget).toBeUndefined();
    expect(placement.heightMeters).toBeUndefined();
    expect(placement.position?.[0]).toBeCloseTo(2 - size.radiusMeters - 0.35);
    expect(placement.position?.[1]).toBe(0);
    expect(placement.position?.[2]).toBeCloseTo(0.1);
    expect(placement.rotationYRadians).toBeCloseTo(0);
    expect(call[5]).toBeUndefined();
    expect(call[7]?.()).toBe(true);
    expect(JSON.stringify(h.customModels)).toBe(before);
    expect([...h.selectedIdsRef.current]).toEqual(["lead"]);
    h.selectedIdsRef.current.clear();
    expect(call[7]?.()).toBe(false);
  });

  it("같은 네온 벤치 세 개를 묶어 그려도 가까운 벤치만 피하고 다운로드 중 변화를 감지한다", async () => {
    const h = scene(item("lead", "person", [0, 0, 0]));
    const before = furniture(h).position;
    const { entry } = floorProp("neon-bench");
    const { root } = await loadStageMesh(entry.assetUrl);
    const models = [0, 4, 8].map(dx => ({
      id: "bench-" + dx, modelId: entry.id, position: [before[0] + dx, 0, before[2]],
      scale: [1, 1, 1], rotation: [0, Math.PI / 3, 0],
    } as const));
    const batch = createStudioBg3dThreeStaticInstanceBatch(root, models, "sha256:" + entry.sha256);
    if (!batch.ok) throw new Error(batch.code);
    new Scene().add(batch.root);
    h.customModels.push(...models);
    const unregister = registerStudioStageFramingBatch(h.primitiveObjectsRef, batch, models);
    try {
      const after = furniture(h);
      expect(after.position[0]).toBeCloseTo(-before[0]);
      expect(after.isCurrent()).toBe(true);
      expect(h.primitiveObjectsRef.current.size).toBe(1);
      h.customModels[1] = { ...models[0], rotation: [0, 0, 0] };
      expect(after.isCurrent()).toBe(false);
      expect(captureStageCompanionPlacement(h, 0.2, 0.4)).toBeNull();
      h.customModels[1] = { ...models[0], visible: false };
      expect(furniture(h).position).toEqual(before);
      h.customModels[1] = models[0];
      const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
      const fetcher = vi.fn(fetchAsset);
      const pending = importStageActors({ ...h, importMarketplaceModelFiles: importer }, [{ entry: floorProp("school-desk").entry }], fetcher);
      expect(fetcher).toHaveBeenCalledOnce();
      unregister();
      await expect(pending).resolves.toBe(false);
      expect(importer).not.toHaveBeenCalled();
      expect(after.isCurrent()).toBe(false);
    } finally {
      unregister();
      batch.dispose();
    }
  });

  it("묶어서 그린 기존 소품의 실제 자리를 피하고 아직 표시되지 않거나 해제된 묶음은 기다린다", () => {
    const { entry, size } = floorProp("school-desk");
    const h = scene(item("lead", "person", [0, 0, 0]));
    h.selectedIdsRef.current.add("lead");
    const placements = [size.radiusMeters + 0.35, 4, 8].map((x, i) => ({
      id: `bench-${i}`, modelId: "bench-source", position: [x, 0, 0.1] as const,
      rotation: [0, 0, 0] as const, scale: [1, 1, 1] as const,
    }));
    h.customModels.push(...placements);
    const read = () => captureStageFloorPropImport(h, [{ entry }], true);
    expect(read()).toBeNull();
    const batch = createStudioBg3dThreeStaticInstanceBatch(new Group().add(box(0.4, 0.8, 0.4)), placements);
    if (!batch.ok) throw new Error(batch.code);
    const parent = new Scene().add(batch.root);
    const unregister = registerStudioStageFramingBatch(h.primitiveObjectsRef, batch, placements);
    try {
      const current = read();
      expect(current?.positionOffset?.[0]).toBeCloseTo(-size.radiusMeters - 0.35);
      expect(current?.isCurrent()).toBe(true);
      parent.remove(batch.root);
      expect(current?.isCurrent()).toBe(false);
      expect(read()).toBeNull();
    } finally {
      unregister();
      batch.dispose();
    }
  });

  it("높은 바닥에 자판기를 놓을 때 가구 가져오기가 원본 크기와 밑면 중심, 정면 방향을 보존한다", async () => {
    const { entry, size } = floorProp("vending-machine");
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const view = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, position: [7, 2, -3] as const, target: [4, 2, -3] as const };
    const h = { ...scene(room().room, item("lead", "person", [4, 1.12, -3])),
      viewportApiRef: { current: { readView: () => view } }, importMarketplaceModelFiles: importer };
    await expect(importStageActors(h, [{ entry }], fetchAsset)).resolves.toBe(true);
    const [, , , mount, placements] = importer.mock.calls[0];
    const { root } = await loadStageMesh(entry.assetUrl);
    root.scale.setScalar(0.5);
    root.position.set(0.1, -0.15, 0.2);
    const [model] = createStudioBg3dImportedInstances(entry.id, 2, [1, 1, 1],
      { root, normalizationScale: 0.5, joints: [] }, mount, placements?.[0]);
    const placed = new Group().add(root);
    placed.position.fromArray(model.position);
    placed.scale.fromArray(model.scale);
    placed.rotation.y = model.rotation[1];
    const bounds = new Box3().setFromObject(placed, true), center = bounds.getCenter(new Vector3());
    expect(bounds.min.y).toBeCloseTo(1.12);
    expect(bounds.max.y - bounds.min.y).toBeCloseTo(size.heightMeters);
    expect(center.x).toBeCloseTo(4.1);
    expect(center.z).toBeCloseTo(-3 - size.radiusMeters - 0.35);
    expect(placed.rotation.y).toBeCloseTo(Math.PI / 2);
  });

  it("사선 카메라에서도 긴 벤치를 인물의 바로 옆에 놓고 새 배치 요청이 생기면 자리를 폐기한다", async () => {
    const { entry, size } = floorProp("neon-bench");
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const view = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, position: [3, 2, 3] as const, target: [0, 1, 0] as const };
    const h = { ...scene(item("lead", "person", [0, 0, 0])), placementTokenSequenceRef: { current: 0 },
      viewportApiRef: { current: { readView: () => view } }, importMarketplaceModelFiles: importer };
    await expect(importStageActors(h, [{ entry }], fetchAsset)).resolves.toBe(true);
    const call = importer.mock.calls[0];
    const point = call[4]?.[0]?.position;
    if (!point) throw new Error("벤치 위치 누락");
    expect((point[0] - point[2]) / Math.SQRT2).toBeCloseTo(size.radiusMeters + 0.35);
    expect((point[0] + point[2]) / Math.SQRT2).toBeCloseTo(0.1);
    expect(call[4]?.[0].rotationYRadians).toBeCloseTo(Math.PI / 4);
    expect(call[7]?.()).toBe(true);
    h.placementTokenSequenceRef.current++;
    expect(call[7]?.()).toBe(false);
  });

  it("발차기 중 뜬 발과 무릎만큼 자판기를 피하고 발 아래에는 낮은 가구를 허용한다", () => {
    const thigh = new Group(), knee = new Group(), foot = new Group(), toe = new Group();
    thigh.position.set(0.11, 1.1, 0.1);
    knee.position.set(0.51, 1.14, 0.1);
    foot.position.set(0.92, 1.12, 0.1);
    toe.position.set(1.05, 1.14, 0.1);
    const rig = new Map([["rightUpperLeg", thigh], ["rightLowerLeg", knee], ["rightFoot", foot], ["rightToes", toe]]);
    const body = new Group().add(...rig.values());
    rememberStagePortraitRig(body, { getRawBoneNode: name => rig.get(name) ?? null });
    const h = scene(item("lead", "person", [0, 0, 0], body));
    const machine = furniture(h), desk = furniture(h, "school-desk");
    expect(machine.position[0]).toBeLessThan(0);
    expect(desk.position[0]).toBeCloseTo(desk.size.radiusMeters + 0.35);
    foot.position.y = 0.61;
    expect(desk.isCurrent()).toBe(false);
    expect(machine.isCurrent()).toBe(true);
  });

  it("기울인 몸과 머리를 보호하고 다운로드 중 상체가 이동하면 위치를 다시 확인한다", () => {
    const hips = new Group(), neck = new Group(), head = new Group();
    hips.position.y = 0.93;
    neck.position.set(0, 1.4, 0);
    head.position.set(0, 1.57, 0);
    const body = new Group().add(hips, neck, head);
    const rig = new Map([["hips", hips], ["neck", neck], ["head", head]]);
    rememberStagePortraitRig(body, { getRawBoneNode: name => rig.get(name) ?? null });
    const h = scene(item("lead", "person", [0, 0, 0], body));
    const before = furniture(h);
    expect(before.position[0]).toBeGreaterThan(0);
    neck.position.set(0.35, 1.27, 0);
    head.position.set(0.46, 1.41, 0);
    expect(before.isCurrent()).toBe(false);
    expect(furniture(h).position[0]).toBeLessThan(0);
  });

  it("양팔을 펼친 원고 인물은 자판기를 손끝 밖으로 옮기고 낮은 가구와 반려동물의 자리는 유지한다", () => {
    const joints = new Map<string, Group>();
    for (const side of ["left", "right"]) {
      for (const [name, distance] of [["UpperArm", 0.18], ["LowerArm", 0.45], ["Hand", 0.72], ["MiddleDistal", 0.87]] as const) {
        const node = new Group();
        node.position.set(side === "left" ? distance : -distance, 1.42, 0);
        joints.set(side + name, node);
      }
    }
    const body = new Group().add(...joints.values());
    rememberStagePortraitRig(body, { getRawBoneNode: name => joints.get(name) ?? null });
    const h = scene(item("lead", "person", [0, 0, 0], body));
    const { position, size } = furniture(h);
    expect(Math.abs(position[0]) - size.radiusMeters).toBeGreaterThan(0.87);
    expect(position[2]).toBeCloseTo(0.1);
    for (const name of ["neon-bench", "school-desk", "rune-chest"]) {
      const low = furniture(h, name);
      expect(low.position[0]).toBeCloseTo(low.size.radiusMeters + 0.35);
    }
    expect(plan(h).positionOffset[0]).toBeCloseTo(0.53);
  });

  it("가구 옆의 같은 인물에서 스키닝된 긴 옷이 내려오면 빈자리를 다시 찾고 다운로드 대기 중 교체도 검증한다", async () => {
    const body = new Group(), wardrobe = new Group(), bone = new Bone();
    body.add(bone, wardrobe);
    const { entry, size } = floorProp("school-desk");
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const h = { ...scene(item("lead", "person", [0, 0, 0], body)), importMarketplaceModelFiles: importer };
    const before = furniture(h, "school-desk");
    const [x, , z] = before.position;
    const helper = box(0.5, 1.15, 0.5);
    helper.position.set(x, 0.68, z);
    body.add(helper);
    registerStudioBg3dCaptureExcludedObject(helper);
    expect(furniture(h, "school-desk").position).toEqual(before.position);
    const makeCoat = () => {
      const geometry = new BoxGeometry(0.5, 1.15, 0.5).translate(x, 0.68, z);
      const count = geometry.getAttribute("position").count;
      geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(count * 4), 4));
      const weights = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) weights[i * 4] = 1;
      geometry.setAttribute("skinWeight", new Float32BufferAttribute(weights, 4));
      const coat = new SkinnedMesh(geometry);
      wardrobe.add(coat);
      body.updateMatrixWorld(true);
      coat.bind(new Skeleton([bone]));
      return coat;
    };
    const coat = makeCoat();
    bone.position.y = 2;
    const high = furniture(h, "school-desk");
    expect(high.position).toEqual(before.position);
    // No logical actor/pose edit: garment skin alone now covers the original desk footprint.
    bone.position.y = 0;
    expect(high.isCurrent()).toBe(false);
    const outside = furniture(h, "school-desk");
    expect(Math.hypot(outside.position[0] - x, outside.position[2] - z)).toBeGreaterThan(size.radiusMeters + 0.25);
    expect(outside.isCurrent()).toBe(true);
    const models = JSON.stringify(h.customModels);
    await expect(importStageActors(h, [{ entry }], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[0][4]?.[0].position).toEqual(outside.position);
    const current = importer.mock.calls[0][7];
    expect(current?.()).toBe(true);
    wardrobe.visible = false;
    const hidden = furniture(h, "school-desk");
    expect(hidden.position).toEqual(before.position);
    wardrobe.visible = true;
    expect(hidden.isCurrent()).toBe(false);
    const material = Array.isArray(coat.material) ? coat.material[0]! : coat.material;
    material.visible = false;
    const invisible = furniture(h, "school-desk");
    expect(invisible.position).toEqual(before.position);
    wardrobe.remove(coat);
    const replacement = makeCoat();
    expect(invisible.isCurrent()).toBe(false);
    expect(JSON.stringify(h.customModels)).toBe(models);
    // A visible replacement without usable skin data is not admitted as an empty obstacle.
    replacement.geometry.deleteAttribute("skinWeight");
    expect(captureStageFloorPropImport(h, [{ entry }], true)).toBeNull();
    expect(current?.()).toBe(false);
  });

  it("높은 바닥에서 사선 카메라와 다르게 회전한 배역도 스킨 관절의 월드 좌표로 빈 쪽을 고른다", () => {
    const wrist = new Bone(), elbow = new Bone(), skin = new SkinnedMesh();
    wrist.name = "mixamorig:LeftHand";
    elbow.name = "mixamorig:LeftForeArm";
    elbow.position.set(0.36, 1.12, 0.14);
    wrist.position.set(0.22, 0, 0.1);
    elbow.add(wrist);
    skin.bind(new Skeleton([elbow, wrist]));
    const root = new Group().add(elbow, skin);
    root.scale.setScalar(1.25);
    const lead = item("lead", "person", [4, 1.12, -3], new Group().add(root), Math.PI / 2);
    const view = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, position: [7, 2, 0] as const, target: [4, 1, -3] as const };
    const h = { ...scene(room().room, lead), viewportApiRef: { current: { readView: () => view } } };
    const measure = vi.spyOn(skin, "computeBoundingBox");
    const { position: [x, y, z], size } = furniture(h);
    expect((x - 4 - (z + 3)) / Math.SQRT2).toBeCloseTo(-size.radiusMeters - 0.35);
    expect(y).toBeCloseTo(1.12);
    expect(measure).not.toHaveBeenCalled();
  });

  it("다운로드 중 옆 인물이 손을 뻗어도 실제 손 높이에 걸리는 가구만 취소한다", () => {
    const hand = new Group(), actor = new Group().add(hand);
    hand.position.set(-0.2, 1.42, 0);
    rememberStagePortraitRig(actor, { getRawBoneNode: name => name === "rightHand" ? hand : null });
    const h = scene(item("lead", "person", [0, 0, 0]), item("extra", "person", [2, 0, 0], actor));
    h.selectedIdsRef.current.add("lead");
    const machine = furniture(h), desk = furniture(h, "school-desk");
    hand.position.x = -0.72;
    expect(machine.isCurrent()).toBe(false);
    expect(desk.isCurrent()).toBe(true);
    hand.position.y = 0.6;
    expect(desk.isCurrent()).toBe(false);
  });

  it("원고 인물과 같은 그룹에서 손을 따라가는 소품의 위치와 가시성을 반영한다", () => {
    const { characters: [lead] } = createStudioShared3dSceneSession([{
      elementId: "hero", label: "서윤", scene: createStudioVrmSceneDocument(),
      stageTransform: { position: [0, 0, 0], rotationY: 0 },
    }]);
    if (!lead) throw new Error("원고 인물 누락");
    const camera = new PerspectiveCamera(), root = new Group(), held = box(0.45, 0.15, 0.12);
    root.userData.studioShared3dCharacterElementId = lead.elementId;
    held.position.set(0.6, 1.1, 0);
    const actor = new Group().add(root, held);
    new Scene().add(camera, actor);
    const remove = registerStudioSixPassActor(actor, lead);
    try {
      const h = { ...scene(), captureRef: { current: { camera } }, sharedCharacters: [lead] };
      expect(furniture(h).position[0]).toBeLessThan(0);
      held.visible = false;
      const clear = furniture(h);
      expect(clear.position[0]).toBeGreaterThan(0);
      held.visible = true;
      expect(clear.isCurrent()).toBe(false);
    } finally {
      remove?.();
    }
  });

  it.each([
    ["original-3d-mailbox", "floor", 0],
    ["refined-v8-mailbox", "floor", 0],
    ["original-3d-scifi-drone-bot", "free", 1.18],
    ["original-3d-tea-set", "free", 0],
    ["refined-v8-hanging-sign", "free", 1.73],
  ] as const)("인물이 원점에 있어도 %s를 겹치지 않게 놓고 높이는 원본 용도에 맞춘다", async (id, mount, lift) => {
    const entry = STAGE_SEARCH_PROPS.find(item => item.id === id);
    if (!entry?.besideCast) throw new Error("실측 소품이 없습니다. " + id);
    const { characters: [lead] } = createStudioShared3dSceneSession([{
      elementId: "hero", label: "서윤", scene: createStudioVrmSceneDocument(),
      stageTransform: { position: [0, 0, 0], rotationY: 0 },
    }]);
    if (!lead) throw new Error("원고 인물 누락");
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const h = { ...scene(), sharedCharacters: [lead], importMarketplaceModelFiles: importer };
    await expect(importStageActors(h, [{ entry }], fetchAsset)).resolves.toBe(true);
    const call = importer.mock.calls[0];
    expect(call[3]).toBe(mount);
    const position = call[4]?.[0].position;
    if (!position) throw new Error("소품의 자리가 없습니다.");
    expect(Math.hypot(position[0], position[2])).toBeGreaterThan(entry.besideCast.radiusMeters + 0.22);
    expect(position[1]).toBeCloseTo(lift);
    expect(call[7]?.()).toBe(true);
    h.sharedCharacters.length = 0;
    expect(call[7]?.()).toBe(false);
    const forged = { ...entry, besideCast: { ...entry.besideCast, liftMeters: 2 } };
    await expect(importStageActors(h, [{ entry: forged }], fetchAsset)).resolves.toBe(false);
    expect(importer).toHaveBeenCalledOnce();
  });

  it("인물 곁에 놓은 실제 게임기는 옆에서 촬영해도 화면과 조작판이 카메라를 향한다", async () => {
    const entry = STAGE_SEARCH_PROPS.find(item => item.id === "original-3d-arcade-game-cabinet");
    if (!entry?.besideCast) throw new Error("아케이드 게임기가 없습니다.");
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const view = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, position: [-3, 2, 0] as const, target: [0, 1, 0] as const };
    const h = { ...scene(item("lead", "person", [0, 0, 0])),
      viewportApiRef: { current: { readView: () => view } }, importMarketplaceModelFiles: importer };
    await expect(importStageActors(h, [{ entry }], fetchAsset)).resolves.toBe(true);
    const [, , , mount, placements] = importer.mock.calls[0];
    const { root } = await loadStageMesh(entry.assetUrl);
    const [model] = createStudioBg3dImportedInstances(entry.id, 1, [1, 1, 1],
      { root, normalizationScale: 1, joints: [] }, mount, placements?.[0]);
    const placed = new Group().add(root);
    placed.position.fromArray(model.position);
    placed.scale.fromArray(model.scale);
    placed.rotation.y = model.rotation[1];
    const bounds = new Box3().setFromObject(placed, true), center = bounds.getCenter(new Vector3());
    expect(bounds.min.y).toBeCloseTo(0);
    expect(bounds.max.y).toBeCloseTo(entry.besideCast.heightMeters);
    expect(center.z).toBeCloseTo(entry.besideCast.radiusMeters + 0.35);
    for (const part of ["Arcade_CRTGlass", "Arcade_ControlDeck"]) {
      expect(placed.getObjectByName(part)?.getWorldPosition(new Vector3()).x).toBeLessThan(center.x - 0.2);
    }
    expect(root.rotation.y).toBe(0);
    await expect(importStageActors(h, [{ entry, rotationYRadians: 0 }], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[1][4]).toMatchObject([{ rotationYRadians: 0 }]);
    expect(captureStageFloorPropImport(h, [{ entry: { ...entry, sha256: "a".repeat(64) } }], true)).toBeNull();
  });

  it("빈 무대는 가구 기본 배치를 따르며 직접 지정한 자리와 방향도 유지한다", async () => {
    const { entry } = floorProp("school-desk");
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const h = { ...scene(), importMarketplaceModelFiles: importer };
    await expect(importStageActors(h, [{ entry }], fetchAsset)).resolves.toBe(true);
    const call = importer.mock.calls[0];
    expect(call[3]).toBe("floor");
    expect(call[4]?.[0]).not.toHaveProperty("position");
    expect(call[7]?.()).toBe(true);
    const arriving = item("lead", "person", [0, 0, 0]);
    h.customModels.push(arriving.model);
    h.primitiveObjectsRef.current.set("lead", arriving.group);
    expect(call[7]?.()).toBe(false);
    const positionOffset: Point = [2, 1, 0];
    await expect(importStageActors(h, [{ entry, positionOffset, rotationYRadians: 0.5 }], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[1][4]).toMatchObject([{ position: positionOffset, rotationYRadians: 0.5 }]);
  });

  it.each(["original-3d-chair", "refined-v8-chair"] as const)("%s 한 개만 실측한 접점에 맞춰 가져오고 배치 검사를 유지한다", async id => {
    const { root, model } = await dialogueActor(webtoonStageModel("dojin", "mobile"), 0, "chair-seated");
    const lead = item("lead", "person", model.position, new Group().add(root), model.rotation[1]);
    lead.group.scale.set(...model.scale);
    createStudioBg3dThreePoseController(root).applyFromRestPose(model.pose);
    const seat = measureStageSeatSupport(lead.group);
    const spec = seat && planStageBackrestSeat(lead.group, seat, id);
    if (!spec) throw new Error("의자의 실측 배치가 없습니다.");
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const h = { ...scene(lead), importMarketplaceModelFiles: importer };
    let current = true;
    const check = () => current;
    const pending = importStageActors(h, [spec], fetchAsset, check);
    current = false;
    await expect(pending).resolves.toBe(false);
    expect(importer).not.toHaveBeenCalled();
    current = true;
    await expect(importStageActors(h, [spec], fetchAsset, check)).resolves.toBe(true);
    const call = importer.mock.calls[0];
    expect(call[3]).toBe("floor");
    expect(call[4]).toMatchObject([{ classification: "prop", position: spec.positionOffset,
      rotationYRadians: spec.rotationYRadians, heightMeters: spec.surfaceHeightMeters }]);
    expect(call[5]).toBeUndefined();
    expect(call[7]?.()).toBe(true);
    current = false;
    expect(call[7]?.()).toBe(false);
    const empty = { ...scene(), importMarketplaceModelFiles: importer };
    await expect(importStageActors(empty, [{ entry: spec.entry }], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[1][4]?.[0]).not.toHaveProperty("heightMeters");
  });

  it("등받이 의자의 높이 보정으로 다른 파일·상판 소품·묶음·잘못된 위치를 가져오지 못한다", async () => {
    const entry = STAGE_SEARCH_PROPS.find(item => item.id === "original-3d-chair");
    const tea = STAGE_SEARCH_PROPS.find(item => item.id === "original-3d-tea-set");
    if (!entry?.besideCast || !tea?.besideCast) throw new Error("실측 소품이 없습니다.");
    const size = entry.besideCast;
    const positionOffset: Point = [1, 0, -2];
    const spec = { entry, positionOffset, rotationYRadians: 0.4, surfaceHeightMeters: size.heightMeters * 0.9 };
    const other = floorProp("school-desk");
    const fetcher = vi.fn(fetchAsset), importer = vi.fn();
    const h = { ...scene(), importMarketplaceModelFiles: importer };
    const invalid: StageSpawnSpec[] = [
      { ...spec, positionOffset: undefined }, { ...spec, positionOffset: [NaN, 0, 1] },
      { ...spec, rotationYRadians: undefined }, { ...spec, rotationYRadians: Infinity },
      { ...spec, surfaceHeightMeters: size.heightMeters * 0.82 }, { ...spec, surfaceHeightMeters: size.heightMeters * 1.18 },
      { ...spec, entry: { ...entry, sha256: "f".repeat(64) } },
      { ...spec, entry: { ...entry, id: "other", besideCast: undefined } },
      { ...spec, entry: { ...entry, furnitureHeightMeters: 0.9 } },
      { ...spec, entry: { ...entry, besideCast: { ...size, heightMeters: 0.9 } } },
      { ...spec, entry: tea, surfaceHeightMeters: tea.besideCast.heightMeters },
      { ...spec, entry: other.entry, surfaceHeightMeters: other.size.heightMeters },
      { ...spec, additionalPlacements: [{ position: positionOffset, rotationYRadians: 0, heightMeters: 0.9 }] },
    ];
    for (const request of invalid) {
      await expect(importStageActors(h, [request], fetcher, () => true)).resolves.toBe(false);
    }
    await expect(importStageActors(h, [spec], fetcher)).resolves.toBe(false);
    await expect(importStageActors(h, [spec], fetcher, () => false)).resolves.toBe(false);
    await expect(importStageActors(h, [spec, { entry: other.entry }], fetcher, () => true)).resolves.toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    expect(importer).not.toHaveBeenCalled();
  });

  it("잠금·충돌·같은 ID의 다른 파일이나 치수·손 장착 요청은 다운로드 전에 막고 소품 안내를 보인다", async () => {
    const { entry, size } = floorProp("neon-bench");
    const fetcher = vi.fn(fetchAsset), importer = vi.fn();
    const h = { ...scene(item("lead", "person", [0, 0, 0])), importMarketplaceModelFiles: importer };
    const blocked = scene(item("lead", "person", [0, 0, 0]), item("wall", "wall", [0, 0, 0], new Group().add(box(6, 2, 6))));
    for (const state of [{ frozenCut: true }, { physicsInteractionLocked: true }, blocked]) {
      await expect(importStageActors({ ...h, ...state }, [{ entry }], fetcher)).resolves.toBe(false);
    }
    for (const change of [{ assetUrl: "/other.glb" }, { byteLength: entry.byteLength + 1 }, { sha256: "a".repeat(64) },
      { besideCast: { ...size, radiusMeters: 0.1 } }, { besideCast: { ...size, heightMeters: 0.2 } },
      { furnitureHeightMeters: 0.3 }, { id: "stage-prop-bed" }]) {
      await expect(importStageActors(h, [{ entry: { ...entry, ...change } }], fetcher)).resolves.toBe(false);
    }
    const gripTarget = { assetId: entry.id, actorId: "lead", actorModelId: "person", hand: "left" } as const;
    await expect(importStageActors(h, [{ entry, gripTarget }], fetcher, () => true)).resolves.toBe(false);
    const addComposite = vi.fn();
    await expect(spawnStageActorOnHost({ addComposite }, { ...entry, compositePresetId: "prop_creator_workstation_desk" })).resolves.toBe(false);
    expect(addComposite).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
    expect(importer).not.toHaveBeenCalled();
    expect(stagePlacementHint({ entry }, ko => ko)).toContain("소품을 놓지 못했어요");
    expect(stagePlacementHint({ entry }, (_, en) => en)).toContain("place the prop");
  });

  it("소품을 읽는 동안 선택이 바뀌거나 모달 세션이 취소되면 가져오지 않는다", async () => {
    const { entry } = floorProp("rune-chest");
    const controller = new AbortController();
    const importer = vi.fn(), fetcher = vi.fn(fetchAsset);
    const h = { ...scene(item("lead", "person", [0, 0, 0])), importMarketplaceModelFiles: importer,
      beginStageImport: () => ({ signal: controller.signal, isCurrent: () => !controller.signal.aborted, allowInitialCamera: false }) };
    h.selectedIdsRef.current.add("lead");
    const pending = importStageActors(h, [{ entry }], fetcher);
    h.selectedIdsRef.current.clear();
    await expect(pending).resolves.toBe(false);
    const canceled = importStageActors(h, [{ entry }], fetcher);
    controller.abort();
    await expect(canceled).resolves.toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(fetcher.mock.calls[1][1]?.signal).toBe(controller.signal);
    expect(importer).not.toHaveBeenCalled();
  });

  it("배치 지점과 방향, 파일을 읽은 뒤 적용할 선택 검사를 한 번에 전달한다", async () => {
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const h = { ...scene(item("lead", "person", [2, 0, 0])), importMarketplaceModelFiles: importer };
    h.selectedIdsRef.current.add("lead");
    const { positionOffset, rotationYRadians } = plan(h);
    const entry = STAGE_COMPANIONS_BY_MODEL["ribbon-cat"];
    await expect(importStageActors(h, [{ entry }], fetchAsset)).resolves.toBe(true);
    expect(importer).toHaveBeenCalledTimes(1);
    const call = importer.mock.calls[0];
    expect(call[4]).toMatchObject([{
      classification: "prop", position: positionOffset, rotationYRadians, heightMeters: 0.375,
    }]);
    expect(call[5]).toBeUndefined();
    expect(call[7]?.()).toBe(true);
    h.selectedIdsRef.current.clear();
    expect(call[7]?.()).toBe(false);
  });

  it("카탈로그의 장면 검사와 높은 바닥의 반려동물 배치를 함께 적용한다", async () => {
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const { room: stage } = room();
    const h = { ...scene(stage, item("lead", "person", [4, 1.12, -3])), importMarketplaceModelFiles: importer, open: true };
    h.selectedIdsRef.current.add("lead");
    const entry = STAGE_COMPANIONS_BY_MODEL["scarf-corgi"];
    const expected = plan(h, 0.33, 0.44);
    const selection = captureStageBundleSelection(h);
    await expect(importStageActors(h, [{ entry }], fetchAsset, selection.isCurrent)).resolves.toBe(true);
    const call = importer.mock.calls[0];
    expect(call[4]).toMatchObject([{ position: expected.positionOffset, rotationYRadians: expected.rotationYRadians }]);
    expect(call[7]?.()).toBe(true);
    h.selectedIdsRef.current.clear();
    expect(selection.isCurrent()).toBe(true);
    expect(call[7]?.()).toBe(false);
    h.selectedIdsRef.current.add("lead");
    h.open = false;
    expect(call[7]?.()).toBe(false);
  });

  it("카탈로그의 외부 유효성 검사와 반려동물 자리 검사를 다운로드 후 모두 확인한다", async () => {
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const h = { ...scene(item("lead", "person", [2, 0, 0])), importMarketplaceModelFiles: importer };
    const entry = STAGE_COMPANIONS_BY_MODEL["ribbon-cat"];
    const fetcher = vi.fn(fetchAsset);
    let valid = true;
    const external = () => valid;
    const pending = importStageActors(h, [{ entry }], fetcher, external);
    valid = false;
    await expect(pending).resolves.toBe(false);
    expect(importer).not.toHaveBeenCalled();
    valid = true;
    h.selectedIdsRef.current.add("lead");
    const changed = importStageActors(h, [{ entry }], fetcher, external);
    h.selectedIdsRef.current.clear();
    await expect(changed).resolves.toBe(false);
    expect(importer).not.toHaveBeenCalled();
    const blocked = { ...h, readyCloneIds: new Set<string>() };
    await expect(importStageActors(blocked, [{ entry }], fetcher, external)).resolves.toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(2);
    await expect(importStageActors(h, [{ entry }], fetcher, external)).resolves.toBe(true);
    const current = importer.mock.calls[0][7];
    expect(current?.()).toBe(true);
    valid = false;
    expect(current?.()).toBe(false);
  });

  it("빈 장면은 바닥 배치를 따르고 위치를 명시한 묶음은 위치를 유지한다", async () => {
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const h = { importMarketplaceModelFiles: importer };
    const entry = STAGE_COMPANIONS_BY_MODEL["scarf-corgi"];
    await expect(importStageActors(h, [{ entry }], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[0][4]).toMatchObject([{ classification: "prop", heightMeters: 0.44 }]);
    expect(importer.mock.calls[0][4]?.[0]).not.toHaveProperty("position");
    const positionOffset: Point = [1, 2, -3];
    await expect(importStageActors(h, [{ entry, positionOffset, rotationYRadians: 1 }], fetchAsset)).resolves.toBe(true);
    expect(importer.mock.calls[1][4]).toMatchObject([{ position: positionOffset, rotationYRadians: 1 }]);
  });

  it("인물이 준비되지 않았거나 다운로드 중 선택이 바뀌면 가져오기를 중단한다", async () => {
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const h = { ...scene(item("lead", "person", [2, 0, 0])), importMarketplaceModelFiles: importer };
    const entry = STAGE_COMPANIONS_BY_MODEL["scarf-corgi"];
    const fetcher = vi.fn(fetchAsset);
    await expect(importStageActors({ ...h, readyCloneIds: new Set() }, [{ entry }], fetcher)).resolves.toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
    h.selectedIdsRef.current.add("lead");
    const pending = importStageActors(h, [{ entry }], fetcher);
    h.selectedIdsRef.current.clear();
    await expect(pending).resolves.toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(importer).not.toHaveBeenCalled();
  });

  it("장면이 비어 있을 때만 기본 가져오기에 맡기고 기존 동물이 다섯 마리여도 같은 위치를 피한다", () => {
    expect(captureStageCompanionPlacement({}, 0.18, 0.375)).toBeUndefined();
    const pets = Array.from({ length: 5 }, (_, i) =>
      item("pet-" + i, "cat", [i * 0.8, 0, 0], new Group().add(box(0.36, 0.375, 0.36))));
    const [x, y, z] = plan(scene(...pets), 0.33, 0.44).positionOffset;
    expect(y).toBe(0);
    for (const { group } of pets) expect(Math.hypot(x - group.position.x, z)).toBeGreaterThan(0.51);
  });

  it("선택한 인물 옆에서 먼저 다른 인물과 잠근 가구를 피하고 위쪽 물체는 그대로 둔다", () => {
    const lead = item("lead", "person", [2, 0, 0]);
    const h = scene(item("extra", "person", [2.6, 0, 0]), lead,
      item("stool", "stool", [1.4, 0, 0.1], new Group().add(box(0.4, 0.5, 0.4))),
      item("lamp", "lamp", [2, 1, 0.6], new Group().add(box(1, 0.5, 1))));
    h.selectedIdsRef.current.add("lead");
    const before = JSON.stringify(h.customModels);
    const [x, y, z] = plan(h).positionOffset;
    expect(x).toBeCloseTo(2);
    expect(y).toBe(0);
    expect(z).toBeGreaterThan(0.5);
    expect(JSON.stringify(h.customModels)).toBe(before);
  });

  it("같은 인물을 선택해 리본 고양이와 스카프 코기를 연달아 놓으면 양옆으로 나뉜다", () => {
    const h = scene(item("extra", "person", [-2, 0, 0]), item("lead", "person", [2, 0, 0]));
    h.selectedIdsRef.current.add("lead");
    const cat = plan(h, 0.18, 0.375);
    const kitten = item("pet", "webtoon-ribbon-cat", cat.positionOffset, new Group().add(box(0.36, 0.375, 0.36)));
    h.customModels.push(kitten.model);
    h.primitiveObjectsRef.current.set(kitten.model.id, kitten.group);
    expect(cat.isCurrent()).toBe(false);
    const corgi = plan(h, 0.33, 0.44);
    expect(cat.positionOffset[0]).toBeCloseTo(2.53);
    expect(corgi.positionOffset[0]).toBeCloseTo(1.32);
    expect(corgi.positionOffset[1]).toBe(cat.positionOffset[1]);
    expect(corgi.positionOffset[2]).toBe(cat.positionOffset[2]);
  });

  it("카메라에서 보는 오른쪽에 놓고 정면을 카메라로 향하게 하며 장면이 바뀌면 폐기한다", () => {
    const h = scene(item("lead", "person", [0, 0, 0]));
    const camera = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, position: [3, 1, 0] as const, target: [0, 1, 0] as const };
    const document = { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, camera };
    const physicsRuntimeSourceRef = { current: { document, customModels: h.customModels } };
    const result = plan({ ...h, physicsRuntimeSourceRef });
    expect(result.positionOffset[2]).toBeCloseTo(-0.53);
    expect(result.rotationYRadians).toBeCloseTo(Math.PI / 2);
    physicsRuntimeSourceRef.current = { ...physicsRuntimeSourceRef.current };
    expect(result.isCurrent()).toBe(false);
  });

  it("이동·회전한 배경의 높이를 유지하고, 실제 물체와 겹치지 않아도 얇은 벽 너머로 건너가지 않는다", () => {
    const { room: stage, root } = room();
    const wall = box(3, 1.5, 0.04);
    wall.position.z = 0.21;
    root.add(wall);
    const h = scene(stage, item("lead", "person", [4, 1.12, -3]));
    const placement = plan(h, 0.33, 0.44);
    const [x, y, z] = placement.positionOffset;
    expect(x).toBeLessThan(3.5);
    expect(y).toBeCloseTo(1.12);
    expect(z).toBeCloseTo(-2.9);
    stage.group.rotation.y += 0.1;
    expect(placement.isCurrent()).toBe(false);
  });

  it("앞발 또는 뒷발이 배경 가장자리 밖으로 나가면 반대쪽을 고른다", () => {
    const { room: stage } = room();
    const h = scene(stage, item("lead", "person", [5.2, 1.12, -3]));
    expect(plan(h, 0.33, 0.44).positionOffset[0]).toBeLessThan(5.2);
  });

  it("원고에 앉은 인물은 원점 대신 앞으로 내민 양발을 따르고 배역이 사라지면 폐기한다", () => {
    const { characters: [lead] } = createStudioShared3dSceneSession([{
      elementId: "hero", label: "서윤", scene: createStudioVrmSceneDocument(),
      stageTransform: { position: [3, 0, -2], rotationY: 0 },
    }]);
    if (!lead) throw new Error("원고 인물 누락");
    const left = new Group(), right = new Group();
    left.position.set(-0.1, 0.08, 0.48);
    right.position.set(0.1, 0.08, 0.48);
    const root = new Group().add(left, right);
    root.position.fromArray(lead.stageTransform.position);
    root.userData.studioShared3dCharacterElementId = lead.elementId;
    rememberStagePortraitRig(root, { getRawBoneNode: name => name === "leftFoot" ? left : name === "rightFoot" ? right : null });
    const camera = new PerspectiveCamera();
    new Scene().add(camera, root);
    const remove = registerStudioSixPassActor(root, lead);
    try {
      const h = {
        ...scene(item("extra", "person", [0, 0, 0]), item("seat", "stool", [3, 0, -2], new Group().add(box(0.5, 0.5, 0.5)))),
        captureRef: { current: { camera } }, sharedCharacters: [lead], effectiveSelectedSharedCharacterElementId: lead.elementId,
      };
      const placement = plan(h);
      expect(placement.positionOffset[0]).toBeGreaterThan(3.5);
      expect(placement.positionOffset[2]).toBeCloseTo(-1.42);
      root.removeFromParent();
      expect(placement.isCurrent()).toBe(false);
    } finally {
      remove?.();
    }
  });

  it("가져오기 전 선택 취소·다른 인물 선택·같은 ID의 모델 교체를 감지한다", () => {
    const h = scene(item("a", "person", [0, 0, 0]), item("b", "person", [4, 0, 0]));
    h.selectedIdsRef.current.add("a");
    const placement = plan(h);
    h.selectedIdsRef.current.clear();
    expect(placement.isCurrent()).toBe(false);
    h.selectedIdsRef.current.add("b");
    expect(placement.isCurrent()).toBe(false);
    h.selectedIdsRef.current = new Set(["a"]);
    const ready = plan(h);
    h.primitiveObjectsRef.current.set("a", new Group());
    expect(ready.isCurrent()).toBe(false);
  });

  it("편집 잠금·렌더 대기·허공·빈자리 없음·잘못된 치수에서는 임의 위치로 진행하지 않는다", () => {
    const h = scene(item("lead", "person", [0, 0, 0]));
    for (const blocked of [{ ...h, frozenCut: true }, { ...h, readyCloneIds: new Set<string>() },
      scene(item("lead", "person", [0, 1, 0])), scene(item("cabinet", "cabinet", [0, 0, 0], new Group().add(box(4, 1, 4))))]) {
      expect(captureStageCompanionPlacement(blocked, 0.18, 0.375)).toBeNull();
    }
    expect(captureStageCompanionPlacement(h, NaN, 0.375)).toBeNull();
  });
});
