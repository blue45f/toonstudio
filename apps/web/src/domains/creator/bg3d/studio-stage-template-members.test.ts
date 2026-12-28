import { readFileSync } from "node:fs";
import { BoxGeometry, Group, Mesh, type Object3D } from "three";
import { describe, expect, it } from "vitest";

import { normalizedRotation } from "../contracts/studio-bg3d-scene-document-primitives";
import { createPrimitive } from "../studio-background-3d-primitives";
import { cloneBgCustomModelInstances, createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import {
  placeStudioBg3dImportedModel, planStudioBg3dImportPlacements, type StudioBg3dImportPlacement,
} from "./studio-bg3d-import-placement";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { stageImportScene } from "./studio-bg3d-selected-model-replacement";
import { allocateStudioBg3dTemplateInstanceNodeIds } from "./studio-bg3d-template-instance";
import { captureStageTemplateSwitch } from "./studio-bg3d-template-switch-plan";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import type { StageSpawnSpec } from "./studio-stage-actor-spawner";
import { captureStageImportLayout, placeStageSetBehindCast } from "./studio-stage-scene-offset";
import { matchesStagePlacement } from "./studio-stage-template-members";
import { planWebtoonStageScene, WEBTOON_STAGE_SCENES, webtoonStageModel } from "./studio-stage-webtoon-scenes";

function importPlacement({ entry, positionOffset, rotationYRadians, poseId }: StageSpawnSpec): StudioBg3dImportPlacement {
  const cast = entry.kind !== "stage-prop";
  return {
    classification: cast ? "character" : "prop",
    position: positionOffset, rotationYRadians, heightMeters: entry.defaultHeightMeters ?? entry.furnitureHeightMeters,
    ...(cast && { relaxedPose: true, poseId: poseId ?? "relaxed-stand" }),
  };
}

function setup(profile: "desktop" | "mobile", yaw: number, root: Object3D = new Mesh(new BoxGeometry(1, 2, 0.7))) {
  const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "last-bus");
  const classroom = allocateStudioBg3dTemplateInstanceNodeIds({
    sourceKind: "catalog", sourceId: "classroom", nodeCount: 1, insertionOffset: 0, occupiedNodeIds: new Set(),
  });
  if (!scene || !classroom) throw new Error("막차 장면과 교실이 필요합니다.");
  const actor = createBgCustomModelInstance("saved-actor", 0);
  actor.position = [4.7, 0, -2.3];
  const [x, , z] = actor.position;
  const person = new Group().add(new Mesh(new BoxGeometry(0.52, 1.7, 0.4)));
  person.position.fromArray(actor.position);
  const objects = new Map([[actor.id, person]]);
  const layout = captureStageImportLayout({ customModels: [actor], primitiveObjectsRef: { current: objects } }, "set", {
    position: [x + 6 * Math.sin(yaw), 1.6, z + 6 * Math.cos(yaw)], target: actor.position,
  }, () => "cast");
  const original = placeStageSetBehindCast(layout, planWebtoonStageScene(scene, profile, false));
  if (!original) throw new Error("인물 뒤에 정류장을 놓지 못했습니다.");
  const { entry } = original[1];
  const file: StudioBg3dModelAttachment = {
    id: "file-mint", name: "mint.glb", source: "local-library", mime: "model/gltf-binary",
    hash: "sha256:" + entry.sha256, byteSize: entry.byteLength,
    rights: { status: "licensed", commercialUse: true, attributionRequired: false, licenseName: entry.rightsLicenseTier },
    generic3dWorkflow: { version: 1, classification: "prop", sourceFormat: "glb" },
  };
  // GLB 원점이 바닥 중심에서 세 축 모두 어긋난 상태로 가져온다.
  root.position.set(0.33, 0.18, -0.26);
  root.scale.setScalar(0.7);
  const cached = {
    root, normalizationScale: 0.7, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"), joints: [],
    record: { id: "stored-mint", contentHash: `sha256:${entry.sha256}` as const, byteSize: file.byteSize },
  };
  const placed = placeStudioBg3dImportedModel(createBgCustomModelInstance(cached.record.id, 1), cached, undefined,
    { ...importPlacement(original[1]), stageSceneId: scene.id });
  const mark = placed.stagePlacement;
  if (!mark) throw new Error("자판기 초기 배치를 기록하지 못했습니다.");
  const mint: BgCustomModelInstance = { ...placed, name: "잠근 자판기", locked: true };
  const group = new Group().add(root.clone());
  group.position.fromArray(mint.position);
  group.rotation.set(...mint.rotation);
  group.scale.fromArray(mint.scale);
  objects.set(mint.id, group);
  const wall = { ...createPrimitive("box", 0), id: classroom.nodeIds[0] };
  const live = {
    revision: 1, customModels: [mint, actor], primitives: [wall], document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  };
  const host = {
    deviceQuality: { profile }, selectedIdsRef: { current: new Set([wall.id]) }, sharedStageUpdateBlockedReason: null,
    physicsRuntimeSourceRef: { current: live }, primitiveObjectsRef: { current: objects },
    modelRootCacheRef: { current: new Map([[studioBg3dModelCacheKey(mint.modelId, "webgl"), cached]]) },
    attachmentByStorageModelIdRef: { current: new Map([[mint.modelId, file]]) },
    storageModelIdByAttachmentIdRef: { current: new Map([[file.id, mint.modelId]]) },
    genericModelClassifications: new Map<string, "prop" | "character">([[mint.modelId, "prop"], [actor.modelId, "character"]]),
    captureInFlightRef: { current: false }, sceneRestoreAbortRef: { current: null },
    destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() },
  };
  const capture = (withCast = false) => {
    const request = planWebtoonStageScene(scene, host.deviceQuality.profile, withCast).map((member, i) =>
      i ? member : { ...member, replaceTemplateInstance: classroom.instanceId });
    return captureStageTemplateSwitch(() => host, classroom.instanceId, request);
  };
  return { capture, live, host, original, cached, mint, mark, actor, person, group, scene };
}

describe("인물 뒤에 배치했던 정류장으로 돌아가기", () => {
  it("복제·저장 시 정규화한 회전은 허용하고 비정상 각도를 0으로 간주하지 않는다", () => {
    const model = createBgCustomModelInstance("stored-cafe", 0);
    model.rotation[1] = -0.045;
    const mark = {
      ownerId: model.id, sceneId: "coffee-break",
      position: [...model.position], rotation: normalizedRotation(model.rotation), scale: [...model.scale],
    } as const;
    const cafe = { ...model, stagePlacement: mark };
    expect(matchesStagePlacement(cafe, mark.sceneId)).toBe(true);
    expect(matchesStagePlacement(cloneBgCustomModelInstances([cafe])[0], mark.sceneId)).toBe(true);
    expect(matchesStagePlacement({ ...cafe, rotation: [NaN, -0.045, 0] }, mark.sceneId)).toBe(false);
    expect(matchesStagePlacement({ ...cafe, stagePlacement: { ...mark, rotation: [0, -0.045, NaN] } }, mark.sceneId)).toBe(false);
  });

  it("파일과 접점이 카탈로그와 완전히 같아도 자동 배치 표시가 없는 자판기를 쓰지 않는다", () => {
    const { live, host, mint, cached, capture, scene } = setup("desktop", 0);
    const member = planWebtoonStageScene(scene, "desktop", false)[1];
    const manual = placeStudioBg3dImportedModel(createBgCustomModelInstance(mint.modelId, 0), cached, undefined,
      importPlacement(member));
    live.customModels = [manual];
    expect(capture()).toBeNull();
    expect(live.customModels[0]).toBe(manual);
    live.customModels = [{ ...manual, stagePlacement: {
      sceneId: scene.id, ownerId: manual.id, position: [...manual.position], rotation: [...manual.rotation], scale: [...manual.scale],
    } }];
    expect(capture()?.imports.map(item => item.entry.id)).toEqual(["webtoon-station"]);
    host.attachmentByStorageModelIdRef.current.clear();
    expect(capture()).toBeNull();
  });

  it.each(["desktop", "mobile"] as const)("%s에서 교실과 저장본을 거쳐도 정류장의 접점과 방향을 유지한다", async profile => {
    const { root } = await loadStageMesh(webtoonStageModel("mint", profile).assetUrl);
    const yaw = profile === "desktop" ? Math.PI / 4 : -Math.PI + 0.05;
    const { live, host, original, mint, actor, capture, scene } = setup(profile, yaw, root);
    const stored = adaptStudioBg3dRuntimeToDocument({
      primitives: live.primitives, customModels: [mint], attachmentByStorageModelId: host.attachmentByStorageModelIdRef.current,
    });
    expect(stored.diagnostics).toEqual([]);
    const reopened = hydrateStudioBg3dDocumentToRuntime({
      document: stored.document, storageModelIdByAttachmentId: host.storageModelIdByAttachmentIdRef.current,
    });
    expect(reopened.diagnostics).toEqual([]);
    const [restored] = reopened.customModels;
    expect(matchesStagePlacement(restored, scene.id)).toBe(true);
    const target = original[0];
    const bytes = readFileSync(new URL("../../../../public" + target.entry.assetUrl, import.meta.url));
    const file = new File([Uint8Array.from(bytes)], "station.glb", { type: "model/gltf-binary" });
    if (!target.positionOffset || target.rotationYRadians === undefined) throw new Error("정류장 위치가 없습니다.");
    for (const machine of [mint, restored]) {
      live.document = stored.document;
      live.customModels = [machine, actor];
      const before = JSON.stringify(live);
      const plan = capture();
      if (!plan) throw new Error("자동 배치한 자판기를 찾을 수 없습니다.");
      expect(plan.imports.map(item => item.entry.id)).toEqual(["webtoon-station"]);
      const [station] = plan.imports;
      target.positionOffset.forEach((value, i) => expect(station.positionOffset?.[i]).toBeCloseTo(value, 8));
      expect(station.rotationYRadians).toBeCloseTo(target.rotationYRadians, 8);
      const placements = planStudioBg3dImportPlacements([file], new Set(), [
        { primary: file, primaryPath: file.name, format: "glb" },
      ], [importPlacement(station)]);
      const preview = stageImportScene(host, plan, placements, undefined, [{ contentHash: plan.destination.hash, byteSize: file.size }]);
      expect(preview.primitives).toHaveLength(0);
      expect(preview.customModels[0]).toBe(machine);
      expect(preview.customModels[1]).toBe(actor);
      expect(JSON.stringify(live)).toBe(before);
      expect(() => stageImportScene(host, plan, [{ ...placements[0], position: scene.members[0].positionOffset }]))
        .toThrow(/선택한 배경/);
      expect(() => stageImportScene(host, plan, [{ ...placements[0], source: "user-file" }])).toThrow(/선택한 배경/);
    }
  });

  it.each(["desktop", "mobile"] as const)("%s에서 배역도 같은 구도로 옮기고 겹치는 배역이나 건물은 거절한다", profile => {
    const { capture, live, mint, actor, person, original, scene } = setup(profile, Math.PI / 2);
    live.customModels = [mint];
    const cast = capture(true);
    if (!cast) throw new Error("배역을 배치하지 못했습니다.");
    expect(cast.imports.map(item => item.entry.id)).toEqual(["webtoon-station", "webtoon-dojin", "webtoon-seoyun"]);
    const station = original[0].positionOffset;
    if (!station) throw new Error("정류장 좌표가 없습니다.");
    const [sx, , sz] = scene.members[0].positionOffset;
    for (const [index, item] of cast.imports.slice(1).entries()) {
      const { positionOffset: [x, , z], rotationYRadians } = scene.members[index + 2];
      expect(item.positionOffset?.[0]).toBeCloseTo(station[0] + z - sz, 8);
      expect(item.positionOffset?.[2]).toBeCloseTo(station[2] - x + sx, 8);
      expect(item.rotationYRadians).toBeCloseTo(rotationYRadians + Math.PI / 2, 8);
    }
    live.customModels.push(actor);
    const seat = cast.imports[1].positionOffset;
    if (!seat) throw new Error("배역 좌표가 없습니다.");
    actor.position = [...seat];
    person.position.fromArray(seat);
    expect(capture(true)).toBeNull();
    expect(capture(false)?.imports).toHaveLength(1);
    actor.position = [...station];
    person.position.fromArray(station);
    expect(capture(false)).toBeNull();
  });

  it.each(["수동 추가", "복제", "다른 장면", "위치", "회전", "배율", "중복", "다른 기기", "캐시", "드래그"] as const)(
    "%s 상태이면 남은 자판기를 변경하지 않고 거절한다", change => {
      const { capture, live, host, mint, mark, cached, group } = setup("desktop", -0.72);
      const plan = capture();
      expect(plan?.isCurrent()).toBe(true);
      if (change === "수동 추가") live.customModels[0] = { ...mint, stagePlacement: undefined };
      if (change === "복제") live.customModels[0] = { ...mint, id: "copied" };
      if (change === "다른 장면") live.customModels[0] = { ...mint, stagePlacement: { ...mark, sceneId: "coffee-break" } };
      if (change === "위치") mint.position[0] += 1e-8;
      if (change === "회전") mint.rotation[1] += 1e-8;
      if (change === "배율") mint.scale[0] += 1e-8;
      if (change === "중복") live.customModels.push({ ...mint, id: "second", stagePlacement: { ...mark, ownerId: "second" } });
      if (change === "다른 기기") host.deviceQuality.profile = "mobile";
      if (change === "캐시") cached.record.contentHash = `sha256:${"a".repeat(64)}`;
      if (change === "드래그") group.position.x += 0.2;
      const before = JSON.stringify(live);
      expect(plan?.isCurrent()).toBe(false);
      expect(capture()).toBeNull();
      expect(JSON.stringify(live)).toBe(before);
    },
  );

  it("다운로드 중 보정에 쓰는 원본의 바닥 중심이 달라지면 이전 계획을 폐기한다", () => {
    const { capture, cached } = setup("desktop", -0.65);
    const plan = capture();
    expect(plan?.isCurrent()).toBe(true);
    cached.root.position.x += 0.12;
    expect(plan?.isCurrent()).toBe(false);
  });
});
