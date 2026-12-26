import { readFileSync } from "node:fs";
import { Box3, BoxGeometry, Group, Mesh, PerspectiveCamera, Scene, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT } from "./studio-bg3d-scene-document";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { importStageActors, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { STAGE_COMPANIONS_BY_MODEL } from "./studio-stage-character-props";
import { captureStageBundleSelection } from "./studio-stage-catalog-selection";
import { captureStageCompanionPlacement } from "./studio-stage-companion-placement";
import type { StudioStageModel } from "./studio-stage-dialogue-pair";
import { rememberStageModelFootprint } from "./studio-stage-model-contact";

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

describe("같은 바닥에 반려동물 배치", () => {
  const fetchAsset: typeof fetch = async input => {
    const path = new URL(String(input), "https://toonstudio.test").pathname;
    return new Response(Uint8Array.from(readFileSync(new URL("../../../../public" + path, import.meta.url))));
  };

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
