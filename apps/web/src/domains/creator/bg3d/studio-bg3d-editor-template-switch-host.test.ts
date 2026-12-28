import { readFileSync } from "node:fs";
import { BoxGeometry, Group, Mesh, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance, duplicateBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createPrimitive, type BgPrimitive } from "../studio-background-3d-primitives";
import { BG_SCENE_TEMPLATES, instantiateSceneTemplate } from "../workspace/background-3d-scene-templates";
import { resolveStudioBg3dModelAttachmentSource } from "./bg3d-model-library";
import { attachStudioBg3dEditorTemplateSwitchHost } from "./studio-bg3d-editor-template-switch-host";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { createStudioBg3dHistorySnapshot, type StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { getStudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { commitStudioBg3dHistoryTransition, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import type { StudioBg3dPhysicsPhase } from "./studio-bg3d-physics-ui";
import { placeStudioBg3dImportedModel, type StudioBg3dImportPlacement } from "./studio-bg3d-import-placement";
import { studioBg3dModelCacheKey, studioBg3dModelRuntimeVariant } from "./studio-bg3d-model-material-variant";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument,
  type StudioBg3dModelAttachment, type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { stageImportScene } from "./studio-bg3d-selected-model-replacement";
import { commitStudioBg3dModelImport } from "./studio-bg3d-stage-import";
import { parseStudioBg3dTemplateInstanceNodeId } from "./studio-bg3d-template-instance";
import { captureStageTemplateSwitch } from "./studio-bg3d-template-switch-plan";
import { importStageActors, type StageSpawnSpec, type StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";
import { loadStageMesh } from "./studio-stage-actor.test-fixture";
import { studioStageBackdrop } from "./studio-stage-sky";
import { planWebtoonStageScene, WEBTOON_STAGE_SCENES, webtoonStageModel, type WebtoonStageCast } from "./studio-stage-webtoon-scenes";
import { WORKSHOP_SCENE } from "./studio-stage-workshop";
import type { StudioBg3dCanonicalDocumentMutation, StudioBg3dCanonicalDocumentSnapshot } from "./useStudioBg3dCanonicalDocumentState";

// Match the real host: module exports are NOT copied into its state bag.
function createHost() {
  const live = { current: {
    revision: 0, primitives: [], customModels: [],
    document: normalizeStudioBg3dSceneDocument(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT),
  } as StudioBg3dCanonicalDocumentSnapshot };
  const history: StudioBg3dHistoryCommandRefs = {
    historyRef: { current: [] }, historyIndexRef: { current: 0 },
    historyCommandTimelineRef: { current: null },
  };
  let seed = 0;
  const host = {
    open: true, modelRenderer: {} as object | null, isRestoringScene: false,
    physicsPhaseRef: { current: "idle" as StudioBg3dPhysicsPhase },
    physicsRuntimeSourceRef: live,
    attachmentByStorageModelIdRef: { current: new Map<string, StudioBg3dModelAttachment>() },
    storageModelIdByAttachmentIdRef: { current: new Map<string, string>() },
    genericModelClassifications: new Map<string, "character" | "prop">(),
    generateId: vi.fn(() => `template-test-${++seed}`),
    setSelectedIds: vi.fn<(ids: Set<string>) => void>(),
    setError: vi.fn<(error: string | null) => void>(),
    addSceneTemplate: (_templateId: string) => true,
    replaceCanonicalDocumentState: vi.fn((mutation: StudioBg3dCanonicalDocumentMutation) => {
      live.current = {
        revision: live.current.revision + 1,
        primitives: [...(mutation.primitives ?? live.current.primitives)],
        customModels: [...(mutation.customModels ?? live.current.customModels)],
        document: mutation.document ?? live.current.document,
      };
      return live.current;
    }),
    commitImmediateHistoryTransition: vi.fn((
      primitives: readonly BgPrimitive[], customModels: readonly BgCustomModelInstance[],
      document: StudioBg3dSceneDocument, before?: StudioBg3dHistorySnapshot,
    ) => {
      commitStudioBg3dHistoryTransition(history, {
        before: before ?? createStudioBg3dHistorySnapshot(live.current),
        after: createStudioBg3dHistorySnapshot({ primitives, customModels, document }),
      });
    }),
  };
  attachStudioBg3dEditorTemplateSwitchHost(host);
  return { host, live, history };
}

function asSetting(model: BgCustomModelInstance, sceneId: string): BgCustomModelInstance {
  return {
    ...model, stagePlacement: {
      ownerId: model.id, sceneId, position: [...model.position], rotation: [...model.rotation], scale: [...model.scale],
    },
  };
}

function cafeScene(profile: "desktop" | "mobile") {
  const context = createHost();
  const { host, live } = context;
  const files = host.attachmentByStorageModelIdRef.current;
  const storage = host.storageModelIdByAttachmentIdRef.current;
  function add(name: "coffeehouse" | "eunha" | "linden-stool" | "user" | "station" | "mint" | "riverside-promenade") {
    const entry = name === "user" ? null : webtoonStageModel(name, profile);
    const model = createBgCustomModelInstance("stored-" + name, files.size);
    model.name = name === "user" ? "창가의 카페" : "내가 붙인 이름";
    const classification = name === "eunha" ? "character" : "prop";
    const file: StudioBg3dModelAttachment = {
      id: "file-" + name, name: name + ".glb", source: "local-library", mime: "model/gltf-binary",
      hash: "sha256:" + (entry?.sha256 ?? "a".repeat(64)), byteSize: entry?.byteLength ?? 256,
      rights: { status: !entry ? "owned" : entry.rightsLicenseTier === "CC0-1.0" ? "public-domain" : "licensed", commercialUse: true, attributionRequired: false,
        ...(entry && { licenseName: entry.rightsLicenseTier }) },
      generic3dWorkflow: { version: 1, classification, sourceFormat: "glb" },
    };
    files.set(model.modelId, file);
    storage.set(file.id, model.modelId);
    host.genericModelClassifications.set(model.modelId, classification);
    return model;
  }
  const cafe = asSetting(add("coffeehouse"), "coffee-break"), actor = add("eunha"), stool = add("linden-stool"), user = add("user");
  actor.locked = true;
  user.parentId = actor.id;
  const customModels = [cafe, actor, stool, user];
  const save = () => adaptStudioBg3dRuntimeToDocument({
    ...live.current, baseDocument: live.current.document, attachmentByStorageModelId: files,
  });
  live.current = { ...live.current, customModels, document: {
    ...live.current.document, background: {
      ...live.current.document.background, ...studioStageBackdrop("sage", "room"), stageScenery: "room",
    },
  } };
  const stored = save();
  expect(stored.diagnostics).toEqual([]);
  live.current = { ...live.current, document: stored.document };
  return { ...context, cafe, actor, stool, user, files, storage, save, add };
}

function reopenWorkshop() {
  const context = createHost();
  const { host, live } = context;
  const files = host.attachmentByStorageModelIdRef.current;
  const storage = host.storageModelIdByAttachmentIdRef.current;
  const models = WORKSHOP_SCENE.models.map(({ entry, positionOffset, rotationYRadians }, index) => {
    const model = createBgCustomModelInstance(entry.id, index);
    const classification = entry.kind === "stage-prop" ? "prop" : "character";
    const file: StudioBg3dModelAttachment = {
      id: "file-" + entry.id, name: entry.id + ".glb", source: resolveStudioBg3dModelAttachmentSource(entry.id), mime: "model/gltf-binary",
      hash: "sha256:" + entry.sha256, byteSize: entry.byteLength,
      rights: { status: "licensed", commercialUse: true, attributionRequired: true,
        licenseName: entry.rightsLicenseTier, attribution: entry.attribution },
      generic3dWorkflow: { version: 1, classification, sourceFormat: "glb" },
    };
    files.set(model.modelId, file);
    storage.set(file.id, model.modelId);
    host.genericModelClassifications.set(model.modelId, classification);
    model.name = entry.labelKo;
    if (positionOffset) model.position = [...positionOffset];
    model.rotation[1] = rotationYRadians ?? 0;
    return index === 0 ? asSetting(model, WORKSHOP_SCENE.id) : model;
  });
  const { atmosphere, scenery } = WORKSHOP_SCENE;
  const saved = adaptStudioBg3dRuntimeToDocument({
    primitives: [], customModels: [...models, duplicateBgCustomModelInstance(models[0])],
    attachmentByStorageModelId: files, baseDocument: { ...live.current.document, background: {
      ...live.current.document.background, ...studioStageBackdrop(atmosphere, scenery), stageScenery: scenery,
    } },
  });
  expect(saved.diagnostics).toEqual([]);
  const document = parseStudioBg3dSceneDocument(saved.serialized);
  if (!document) throw new Error("공방을 다시 열 수 없어요.");
  const restored = hydrateStudioBg3dDocumentToRuntime({ document, storageModelIdByAttachmentId: storage });
  expect(restored.ok).toBe(true);
  live.current = { ...live.current, document, customModels: [...restored.customModels] };
  return { ...context, files, shelf: live.current.customModels[0] };
}

function placement(model: StageSpawnSpec): StudioBg3dImportPlacement {
  const { entry, positionOffset, rotationYRadians, poseId } = model;
  return {
    classification: entry.kind === "stage-prop" ? "prop" : "character",
    heightMeters: entry.defaultHeightMeters ?? entry.furnitureHeightMeters,
    position: positionOffset, rotationYRadians,
    ...(entry.kind !== "stage-prop" && { relaxedPose: true, poseId: poseId ?? "relaxed-stand" }),
  };
}

function importSource(host: ReturnType<typeof createHost>["host"], wall: BgPrimitive) {
  return {
    ...host, selectedIdsRef: { current: new Set([wall.id]) }, sharedStageUpdateBlockedReason: null as string | null,
    sceneRestoreAbortRef: { current: null }, captureInFlightRef: { current: false },
    destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() }, setRefTick: vi.fn(), setSelectedIds: vi.fn(),
  };
}

function classroomScene(profile: "desktop" | "mobile") {
  const context = cafeScene(profile);
  const { live, host, save } = context;
  const prop = createPrimitive("box", 0);
  live.current = { ...live.current, primitives: [prop] };
  expect(host.addSceneTemplate("classroom")).toBe(true);
  const wall = live.current.primitives[1];
  const group = parseStudioBg3dTemplateInstanceNodeId(wall.id);
  const location = WEBTOON_STAGE_SCENES.find(item => item.id === "coffee-break");
  if (!group || !location) throw new Error("교실과 카페가 필요합니다.");
  const models = planWebtoonStageScene(location, profile, false).map(item => ({ ...item, replaceTemplateInstance: group.instanceId }));
  live.current = { ...live.current, document: save().document };
  const source = importSource(host, wall);
  const capture = () => captureStageTemplateSwitch(() => source, group.instanceId, models);
  return { ...context, prop, wall, models, source, capture };
}

function busClassroom(profile: "desktop" | "mobile", root: Object3D = new Mesh(new BoxGeometry(1, 2, 0.7))) {
  const context = cafeScene(profile);
  const { host, live, add, save } = context;
  const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "last-bus");
  if (!scene) throw new Error("정류장 장면이 없습니다.");
  const station = asSetting(add("station"), scene.id), original = add("mint");
  const machine = planWebtoonStageScene(scene, profile, false)[1];
  const cached = {
    root, normalizationScale: 1, joints: [], runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
    record: { id: original.modelId, contentHash: `sha256:${machine.entry.sha256}` as const, byteSize: machine.entry.byteLength },
  };
  const mint = placeStudioBg3dImportedModel(original, cached, undefined, { ...placement(machine), stageSceneId: scene.id });
  expect(mint.stagePlacement?.ownerId).toBe(mint.id);
  mint.name = "내 자판기";
  mint.locked = true;
  live.current = { ...live.current, customModels: [station, mint] };
  live.current = { ...live.current, document: save().document };
  expect(host.addSceneTemplate("classroom")).toBe(true);
  expect(live.current.customModels).toEqual([mint]);
  live.current = { ...live.current, document: save().document };
  const wall = live.current.primitives[0];
  const group = parseStudioBg3dTemplateInstanceNodeId(wall.id);
  if (!group) throw new Error("교실을 찾을 수 없습니다.");
  const source = importSource(host, wall);
  const owner = {
    ...source, deviceQuality: { profile },
    modelRootCacheRef: { current: new Map([[studioBg3dModelCacheKey(mint.modelId, "webgl"), cached]]) },
  };
  const request = (withCast: boolean, cast?: WebtoonStageCast) => planWebtoonStageScene(scene, profile, withCast, cast).map((item, index) =>
    index === 0 ? { ...item, replaceTemplateInstance: group.instanceId } : item);
  const capture = (models: readonly StageSpawnSpec[]) => captureStageTemplateSwitch(() => owner, group.instanceId, models);
  const controller = new AbortController();
  const spawner = {
    physicsRuntimeSourceRef: live,
    captureStageTemplateSwitch: (id: string, models: readonly StageSpawnSpec[]) => id === group.instanceId ? capture(models) : null,
    beginStageImport: () => ({ signal: controller.signal, allowInitialCamera: false, isCurrent: () => !controller.signal.aborted }),
  };
  return { ...context, station, mint, source, owner, request, capture, spawner, controller, cached };
}

function fetchStageFile(input: Parameters<typeof fetch>[0]) {
  const path = new URL(String(input), "https://toonstudio.test").pathname;
  return new Response(Uint8Array.from(readFileSync(new URL("../../../../public" + path, import.meta.url))));
}

describe("교실에서 이전 정류장으로 돌아가기", () => {
  it.each(["desktop", "mobile"] as const)("%s 배경만 바꿀 때 기존 자판기를 재사용하고 저장과 이력을 보존한다", async profile => {
    const { root } = await loadStageMesh(webtoonStageModel("mint", profile).assetUrl);
    root.scale.multiplyScalar(0.7);
    const { source, live, station, mint, spawner, request, save, storage, history } = busClassroom(profile, root);
    const before = createStudioBg3dHistorySnapshot(live.current);
    const fetchFile = vi.fn<typeof fetch>(async input => fetchStageFile(input));
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>(
      async (files, _rights, _signal, _mount, placements, camera, replacement) => {
        expect(files.map(file => file.name)).toEqual(["webtoon-station.glb"]);
        expect(camera).toBeUndefined();
        if (!placements || !replacement || !("templateScene" in replacement)) throw new Error("교체 계획이 없습니다.");
        const preview = stageImportScene(source, replacement, placements, undefined, [
          { contentHash: replacement.destination.hash, byteSize: files[0].size },
        ]);
        commitStudioBg3dModelImport(source, preview, [station], undefined, live.current);
        return true;
      },
    );
    expect(await importStageActors({ ...spawner, importMarketplaceModelFiles: importer }, request(false), fetchFile)).toBe(true);
    expect(fetchFile).toHaveBeenCalledOnce();
    expect(importer).toHaveBeenCalledOnce();
    const after = createStudioBg3dHistorySnapshot(live.current);
    expect(after.customModels).toEqual([mint, station]);
    expect(after.primitives).toHaveLength(0);
    const stored = save();
    expect(stored.diagnostics).toEqual([]);
    const reopened = hydrateStudioBg3dDocumentToRuntime({ document: stored.document, storageModelIdByAttachmentId: storage });
    expect(reopened.customModels.map(model => model.id)).toEqual([mint.id, station.id]);
    expect(reopened.customModels[0]).toMatchObject({ name: mint.name, locked: true, position: mint.position });
    expect(stepStudioBg3dCommandHistory(history, "undo")?.state).toEqual(before);
    expect(stepStudioBg3dCommandHistory(history, "redo")?.state).toEqual(after);
  });

  it.each(["desktop", "mobile"] as const)("%s 빈자리에는 소품과 배역을 넣고 기존 인물과 겹치는 구도는 거절한다", profile => {
    const { capture, request, live, actor, mint, source, save } = busClassroom(profile);
    const withCast = request(true);
    const staged = capture(withCast);
    expect(staged?.imports.map(item => item.entry.id)).toEqual(["webtoon-station", "webtoon-dojin", "webtoon-seoyun"]);
    const custom = request(true, ["miryeo", "taeoh"]);
    expect(capture(custom)?.imports.map(item => item.entry.id)).toEqual(custom.filter((_, index) => index !== 1).map(item => item.entry.id));
    actor.position = [0.82, 0, 0.51];
    live.current = { ...live.current, customModels: [mint, actor] };
    expect(staged?.isCurrent()).toBe(false);
    expect(capture(withCast)).toBeNull();
    expect(capture(request(false))?.imports).toHaveLength(1);
    live.current = { ...live.current, customModels: [] };
    live.current = { ...live.current, document: save().document };
    const full = capture(request(false));
    if (!full) throw new Error("배경 교체 계획이 없습니다.");
    expect(full.imports.map(item => item.entry.id)).toEqual(["webtoon-station", "webtoon-mint"]);
    const items = full.imports.map(placement);
    const records = full.imports.map(({ entry }) => ({ contentHash: "sha256:" + entry.sha256, byteSize: entry.byteLength }));
    expect(() => stageImportScene(source, full, items, undefined, records)).not.toThrow();
    expect(() => stageImportScene(source, full, items, undefined, [records[0], records[0]])).toThrow(/선택한 배경/);
    expect(() => stageImportScene(source, full, [items[0], { ...items[1], rotationYRadians: 0 }], undefined, records)).toThrow(/선택한 배경/);
  });

  it.each(["이동", "크기", "회전", "원본", "저장본", "프로필", "기기 혼합", "누락"] as const)(
    "부속 소품의 %s 상태가 맞지 않으면 기존 편집을 그대로 둔다", reason => {
      const { capture, request, owner, mint, cached, live, source } = busClassroom("desktop");
      const models = request(false);
      if (reason === "이동") mint.position[0] += 0.5;
      if (reason === "크기") mint.scale[1] *= 2;
      if (reason === "회전") mint.rotation[1] += 0.5;
      if (reason === "원본") cached.record.contentHash = `sha256:${"f".repeat(64)}`;
      if (reason === "저장본") live.current = { ...live.current, document: {
        ...live.current.document,
        attachments: live.current.document.attachments.map(file => ({ ...file, hash: "sha256:" + "f".repeat(64) })),
      } };
      if (reason === "프로필") owner.deviceQuality.profile = "mobile";
      if (reason === "기기 혼합") models[1] = { ...models[1], entry: webtoonStageModel("mint", "mobile") };
      if (reason === "누락") models.pop();
      const before = createStudioBg3dHistorySnapshot(live.current);
      expect(capture(models)).toBeNull();
      expect(createStudioBg3dHistorySnapshot(live.current)).toEqual(before);
      expect(source.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    },
  );

  it.each(["이동", "잠금", "세션", "전환"] as const)("파일을 받는 동안 %s 변경 시 제출하지 않는다", async change => {
    const { request, spawner, controller, live, mint } = busClassroom("mobile");
    const importer = vi.fn();
    const fetchFile = vi.fn<typeof fetch>(async input => {
      if (change === "이동") mint.position[0] += 1;
      if (change === "잠금") mint.locked = false;
      if (change === "세션") controller.abort();
      if (change === "전환") live.current = { ...live.current };
      return fetchStageFile(input);
    });
    expect(await importStageActors({ ...spawner, importMarketplaceModelFiles: importer }, request(false), fetchFile)).toBe(false);
    expect(fetchFile).toHaveBeenCalledOnce();
    expect(importer).not.toHaveBeenCalled();
  });
});

describe("절차 교실에서 검증된 카페로 교체", () => {
  it.each(["fog", "transparent", "shot"])("%s 설정이 있으면 교실의 원경을 카페로 덮어쓰지 않는다", kind => {
    const { live, capture } = classroomScene("desktop");
    const base = live.current.document;
    const background = kind === "fog" ? { ...base.background, fogNear: 8, fogFar: 21 } : base.background;
    const document = { ...base, background,
      output: { ...base.output, transparentBackground: kind === "transparent" },
      ...(kind === "shot" ? { shots: [{ id: "scene", name: "전경" }] } : {}),
    };
    live.current = { ...live.current, document };
    const request = capture();
    if (!request) throw new Error("교실 교체 계획이 없습니다.");
    expect(request.templateScene(live.current)?.document.background).toEqual(background);
  });

  it.each(["desktop", "mobile"] as const)("%s 카페와 교실을 한 번에 바꾸고 다른 물체와 원본을 복원한다", profile => {
    const { source, capture, live, history, prop, actor, stool, user, cafe, storage, save } = classroomScene(profile);
    const before = createStudioBg3dHistorySnapshot(live.current);
    const request = capture();
    if (!request) throw new Error("교실 교체 계획이 없습니다.");
    const records = [{ contentHash: request.destination.hash, byteSize: request.destination.byteSize }];
    const items = request.imports.map(placement);
    expect(() => stageImportScene(source, request, items, undefined, [])).toThrow(/선택한 배경/);
    const preview = stageImportScene(source, request, items, undefined, records);
    expect(request.targets).toHaveLength(111);
    expect(preview.primitives).toEqual([prop]);
    expect(live.current.primitives).toHaveLength(112);
    commitStudioBg3dModelImport(source, preview, [cafe], undefined, live.current);
    const after = createStudioBg3dHistorySnapshot(live.current);
    expect(after.primitives).toEqual([prop]);
    expect(after.customModels).toEqual([actor, stool, user, cafe]);
    expect(after.document.background).toMatchObject({ ...studioStageBackdrop("sage", "room"), stageScenery: "room" });
    expect(after.document.camera).toEqual(before.document.camera);
    const restored = hydrateStudioBg3dDocumentToRuntime({ document: save().document, storageModelIdByAttachmentId: storage });
    expect(restored.ok).toBe(true);
    expect(restored.primitives.map(item => item.id)).toEqual([prop.id]);
    expect(restored.customModels.map(item => item.id)).toEqual([actor.id, stool.id, user.id, cafe.id]);
    expect(restored.customModels[2].parentId).toBe(actor.id);
    expect(source.commitImmediateHistoryTransition).toHaveBeenCalledTimes(2);
    expect(stepStudioBg3dCommandHistory(history, "undo")?.state).toEqual(before);
    expect(stepStudioBg3dCommandHistory(history, "redo")?.state).toEqual(after);
  });

  it.each(["잠금", "연결", "저장 구도", "공유 인물", "선택", "정본"] as const)(
    "가져오는 동안 %s 변경이 있으면 제출을 거절한다", reason => {
      const { live, capture, source, wall, user } = classroomScene("desktop");
      const request = capture();
      if (!request) throw new Error("교실 교체 계획이 없습니다.");
      if (reason === "잠금") wall.locked = true;
      if (reason === "연결") user.parentId = wall.id;
      if (reason === "공유 인물") source.sharedStageUpdateBlockedReason = "원고 연결 확인";
      if (reason === "선택") source.selectedIdsRef.current.clear();
      if (reason === "정본") live.current = { ...live.current };
      if (reason === "저장 구도") live.current = { ...live.current, document: { ...live.current.document,
        shots: [{ id: "cut", name: "교실", nodeVisibility: [{ nodeId: wall.id, visible: true }] }],
      } };
      expect(request.isCurrent()).toBe(false);
      expect(() => stageImportScene(source, request, request.imports.map(placement))).toThrow(/선택한 배경/);
      expect(source.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
      expect(source.replaceCanonicalDocumentState).toHaveBeenCalledOnce();
    },
  );

  it("교실이 잠겼으면 다운로드와 일반 추가를 모두 시작하지 않는다", async () => {
    const { wall, models, capture } = classroomScene("mobile");
    wall.locked = true;
    const fetchFile = vi.fn<typeof fetch>();
    const host = { beginStageImport: vi.fn(), captureStageTemplateSwitch: capture, importMarketplaceModelFiles: vi.fn() };
    expect(await importStageActors(host, models, fetchFile)).toBe(false);
    expect(fetchFile).not.toHaveBeenCalled();
    expect(host.importMarketplaceModelFiles).not.toHaveBeenCalled();
  });
});

describe("BG3D template insertion through the actual command host", () => {
  it.each(["desktop", "mobile"] as const)("%s 교실을 교체해도 직접 추가한 카페 소품은 원본과 함께 남긴다", profile => {
    const { host, live, save, storage, history, cafe: original, prop } = classroomScene(profile);
    const { stagePlacement, ...cafe } = original;
    expect(stagePlacement?.ownerId).toBe(cafe.id);
    cafe.name = "창가의 카페";
    cafe.position = [4, 0, -1];
    live.current = { ...live.current, customModels: [...live.current.customModels, cafe] };
    live.current = { ...live.current, document: save().document };
    const before = createStudioBg3dHistorySnapshot(live.current);
    expect(host.addSceneTemplate("office")).toBe(true);
    const after = createStudioBg3dHistorySnapshot(live.current);
    expect(after.primitives).toContainEqual(prop);
    expect(after.customModels).toEqual(before.customModels);
    const stored = save();
    expect(stored.diagnostics).toEqual([]);
    const reopened = hydrateStudioBg3dDocumentToRuntime({ document: stored.document, storageModelIdByAttachmentId: storage });
    expect(reopened.customModels.find(model => model.id === cafe.id)).toMatchObject({ modelId: cafe.modelId, position: cafe.position });
    expect(stepStudioBg3dCommandHistory(history, "undo")?.state).toEqual(before);
    expect(stepStudioBg3dCommandHistory(history, "redo")?.state).toEqual(after);
  });

  it.each(BG_SCENE_TEMPLATES.map((template) => [template.id, template] as const))(
    "inserts %s using module dependencies instead of nonexistent host exports", (_id, template) => {
      const { host, live } = createHost();
      expect(host.addSceneTemplate(template.id)).toBe(true);
      expect(live.current.primitives).toHaveLength(instantiateSceneTemplate(template, 0).length);
      expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
      expect(host.replaceCanonicalDocumentState).toHaveBeenCalledOnce();
      // 프리셋 적용은 추가된 노드 전부가 아니라 첫 번째 계층 루트 하나만 선택한다.
      // 전부를 선택하면 교실 템플릿처럼 111개가 한 번에 선택돼 방 전체가 선택 표시로 뒤덮인다.
      const inserted = live.current.primitives;
      expect(inserted.length).toBeGreaterThan(0);
      expect(host.setSelectedIds).toHaveBeenLastCalledWith(new Set([inserted[0].id]));
      expect(host.setError).toHaveBeenLastCalledWith(null);
    },
  );

  it("selects only the first root when applying the 111-part classroom template", () => {
    const { host, live } = createHost();
    expect(host.addSceneTemplate("classroom")).toBe(true);
    // 기본 12개 + 책상 9세트 × 11개 = 111개. 전부를 선택하던 기존 동작은 "선택 111개"로 방 전체를 뒤덮었다.
    expect(live.current.primitives).toHaveLength(111);
    expect(host.setSelectedIds).toHaveBeenCalledTimes(1);
    expect(host.setSelectedIds).toHaveBeenLastCalledWith(new Set([live.current.primitives[0].id]));
  });

  it("replaces the previous background, keeps independent props, and supports atomic undo/redo", () => {
    const { host, live, history } = createHost();
    const prop = createPrimitive("box", 0);
    host.replaceCanonicalDocumentState({ primitives: [prop] });
    host.addSceneTemplate(BG_SCENE_TEMPLATES[0].id);
    const first = createStudioBg3dHistorySnapshot(live.current);
    host.addSceneTemplate(BG_SCENE_TEMPLATES[1].id);
    const second = createStudioBg3dHistorySnapshot(live.current);
    expect(second.primitives).toHaveLength(1 + instantiateSceneTemplate(BG_SCENE_TEMPLATES[1], 0).length);
    expect(second.primitives).toContainEqual(prop);
    expect(second.primitives.slice(1).some((item) => first.primitives.some((old) => old.id === item.id))).toBe(false);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledTimes(2);
    expect(stepStudioBg3dCommandHistory(history, "undo")?.state).toEqual(first);
    expect(stepStudioBg3dCommandHistory(history, "redo")?.state).toEqual(second);
  });

  it.each(["loading", "running", "paused", "complete", "baking"] as const)(
    "does not mutate while physics is %s", (phase) => {
      const { host, live } = createHost();
      host.physicsPhaseRef.current = phase;
      expect(host.addSceneTemplate(BG_SCENE_TEMPLATES[0].id)).toBe(false);
      expect(live.current.primitives).toEqual([]);
      expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    },
  );

  it.each(["closed", "restoring", "renderer-unavailable"] as const)(
    "does not insert into an editor that is %s", (reason) => {
      const { host } = createHost();
      if (reason === "closed") host.open = false;
      if (reason === "restoring") host.isRestoringScene = true;
      if (reason === "renderer-unavailable") host.modelRenderer = null;
      expect(host.addSceneTemplate(BG_SCENE_TEMPLATES[0].id)).toBe(false);
      expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
      expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    },
  );

  it("leaves the scene unchanged for an unknown template", () => {
    const { host } = createHost();
    expect(host.addSceneTemplate("missing-template")).toBe(false);
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
  });

  it("rejects a background beyond the document node budget before history or state changes", () => {
    const { host, live } = createHost();
    live.current = { ...live.current, document: {
      ...live.current.document, budgets: { ...live.current.document.budgets,
        complexity: { ...live.current.document.budgets.complexity, maxNodes: 1 },
      },
    } };
    expect(host.addSceneTemplate(BG_SCENE_TEMPLATES[0].id)).toBe(false);
    expect(host.setError).toHaveBeenCalledWith(expect.stringContaining("최대 1개"));
    expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
    expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
  });

  it("preserves the old background when an independent object is parented to it", () => {
    const { host, live } = createHost();
    host.addSceneTemplate(BG_SCENE_TEMPLATES[0].id);
    const child = { ...createPrimitive("box", 0), parentId: live.current.primitives[0].id };
    host.replaceCanonicalDocumentState({ primitives: [...live.current.primitives, child] });
    const before = live.current;
    expect(host.addSceneTemplate(BG_SCENE_TEMPLATES[1].id)).toBe(false);
    expect(live.current).toBe(before);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(host.setError).toHaveBeenLastCalledWith(expect.stringContaining("외부 오브젝트"));
  });

  it("교실 벽 하나가 잠겨 있으면 템플릿 전체와 선택, 이력을 유지한다", () => {
    const { host, live } = createHost();
    expect(host.addSceneTemplate("classroom")).toBe(true);
    live.current.primitives[1].locked = true;
    const before = live.current;
    expect(host.addSceneTemplate(BG_SCENE_TEMPLATES[1].id)).toBe(false);
    expect(live.current).toBe(before);
    expect(host.setError).toHaveBeenLastCalledWith(expect.stringContaining("잠금"));
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(host.setSelectedIds).toHaveBeenCalledOnce();
  });

  it.each(["desktop", "mobile"] as const)("%s 같은 강변 원본을 쓰는 두 장면의 소품과 하늘을 구분한다", profile => {
    for (const sceneId of ["river-friends", "cherry-river"]) {
      const { host, live, actor, stool, user, add, save } = cafeScene(profile);
      const scene = WEBTOON_STAGE_SCENES.find(item => item.id === sceneId);
      if (!scene) throw new Error("강변 장면이 없습니다.");
      const river = asSetting(add("riverside-promenade"), scene.id);
      const sky = studioStageBackdrop(scene.atmosphere, scene.scenery);
      live.current = { ...live.current, customModels: [river, actor, stool, user], document: {
        ...live.current.document, background: { ...live.current.document.background, ...sky, stageScenery: scene.scenery },
      } };
      live.current = { ...live.current, document: save().document };
      expect(host.addSceneTemplate("classroom")).toBe(true);
      expect(live.current.customModels).toEqual([actor, stool, user]);
      const wall = live.current.primitives[0];
      const group = parseStudioBg3dTemplateInstanceNodeId(wall.id);
      if (!group) throw new Error("교실이 없습니다.");
      const source = importSource(host, wall);
      const request = planWebtoonStageScene(scene, profile, false).map((item, i) =>
        i === 0 ? { ...item, replaceTemplateInstance: group.instanceId } : item);
      const result = captureStageTemplateSwitch(() => source, group.instanceId, request);
      expect(result?.imports.map(item => item.entry.id)).toEqual(request.map(item => item.entry.id));
      expect(result?.templateScene(live.current)?.document.background).toMatchObject(sky);
    }
  });

  it.each(["desktop", "mobile"] as const)("%s 카페 복제본을 옮겨 둔 원고에서 교실을 원래 카페로 되돌린다", async profile => {
    const { live, host, save, cafe, actor, stool, user, storage } = cafeScene(profile);
    const scene = WEBTOON_STAGE_SCENES.find(item => item.id === "coffee-break");
    if (!scene) throw new Error("카페 장면이 없습니다.");
    const entry = webtoonStageModel("coffeehouse", profile);
    const { root, byteLength } = await loadStageMesh(entry.assetUrl);
    const miniature = duplicateBgCustomModelInstance(cafe);
    miniature.position = [8, 0, -1.47];
    miniature.scale = [0.12, 0.12, 0.12];
    expect(miniature.stagePlacement).toBeUndefined();
    live.current = { ...live.current, customModels: [...live.current.customModels, miniature] };
    live.current = { ...live.current, document: save().document };
    expect(host.addSceneTemplate("classroom")).toBe(true);
    live.current = { ...live.current, document: save().document };
    const wall = live.current.primitives[0];
    const group = parseStudioBg3dTemplateInstanceNodeId(wall.id);
    if (!group) throw new Error("교실이 없습니다.");
    const mesh = new Group().add(root.clone());
    mesh.scale.fromArray(miniature.scale);
    mesh.rotation.set(...miniature.rotation);
    mesh.position.fromArray(miniature.position);
    const source = importSource(host, wall);
    const cached = { root, runtimeVariant: studioBg3dModelRuntimeVariant("webgl"),
      record: { contentHash: "sha256:" + entry.sha256, id: cafe.modelId, byteSize: byteLength } };
    const owner = { ...source, primitiveObjectsRef: { current: new Map([[miniature.id, mesh]]) },
      modelRootCacheRef: { current: new Map([[studioBg3dModelCacheKey(cafe.modelId, "webgl"), cached]]) } };
    const models = planWebtoonStageScene(scene, profile, false).map(item => ({ ...item, replaceTemplateInstance: group.instanceId }));
    const capture = () => captureStageTemplateSwitch(() => owner, group.instanceId, models);
    const stale = capture();
    expect(stale?.isCurrent()).toBe(true);
    mesh.position.x = miniature.position[0] = 0;
    live.current = { ...live.current, document: save().document };
    expect(stale?.isCurrent()).toBe(false);
    expect(capture()).toBeNull();
    mesh.position.x = miniature.position[0] = 8;
    live.current = { ...live.current, document: save().document };
    const plan = capture();
    if (!plan) throw new Error("복제본과 떨어진 원래 카페로 돌아갈 수 없어요.");
    const preview = stageImportScene(source, plan, plan.imports.map(placement), undefined, [cached.record]);
    commitStudioBg3dModelImport(source, preview, [cafe], undefined, live.current);
    const restored = hydrateStudioBg3dDocumentToRuntime({ document: save().document, storageModelIdByAttachmentId: storage });
    expect(restored.ok).toBe(true);
    expect(restored.customModels.map(model => model.id)).toEqual([actor.id, stool.id, user.id, miniature.id, cafe.id]);
    expect(restored.customModels[3].position).toEqual(miniature.position);
    expect(restored.customModels[3].stagePlacement).toBeUndefined();
    expect(restored.customModels[4].stagePlacement?.sceneId).toBe(scene.id);
  });

  it.each(["desktop", "mobile"] as const)("%s 자동 배경과 원본이 같은 소품도 교실 전환·복원 뒤 제자리에 둔다", profile => {
    for (const autoPlaced of [false, true]) {
      const { host, live, history, cafe, actor, stool, user, files, storage, save } = cafeScene(profile);
      const { stagePlacement, ...manual } = cafe;
      expect(stagePlacement?.sceneId).toBe("coffee-break");
      const prop: BgCustomModelInstance = {
        ...manual, id: autoPlaced ? "placed-near-window" : cafe.id, position: [4, 0, -1], scale: [0.4, 0.4, 0.4],
      };
      const retained = [prop, actor, stool, user];
      live.current = { ...live.current, customModels: autoPlaced ? [cafe, ...retained] : retained };
      live.current = { ...live.current, document: save().document };
      const before = createStudioBg3dHistorySnapshot(live.current);
      expect(host.addSceneTemplate("classroom")).toBe(true);
      const after = createStudioBg3dHistorySnapshot(live.current);
      expect(after.primitives).toHaveLength(111);
      expect(after.customModels).toEqual(retained);
      const stored = save();
      expect(stored.diagnostics).toEqual([]);
      const document = parseStudioBg3dSceneDocument(stored.serialized);
      if (!document) throw new Error("소품이 포함된 교실을 열 수 없어요.");
      expect(document.attachments.map(item => item.id)).toContain(files.get(cafe.modelId)?.id);
      const reopened = hydrateStudioBg3dDocumentToRuntime({ document, storageModelIdByAttachmentId: storage });
      expect(reopened.ok).toBe(true);
      expect(reopened.customModels[0]).toMatchObject({ id: prop.id, modelId: prop.modelId, position: prop.position, scale: prop.scale });
      expect(reopened.customModels[0].stagePlacement).toBeUndefined();
      expect(stepStudioBg3dCommandHistory(history, "undo")?.state).toEqual(before);
      expect(stepStudioBg3dCommandHistory(history, "redo")?.state).toEqual(after);
    }
  });

  it.each(["desktop", "mobile"] as const)("%s 카페만 교실로 바꾸고 저장·재개방과 한 번의 취소·재실행을 지원한다", profile => {
    const { host, live, history, cafe, actor, stool, user, files, storage, save } = cafeScene(profile);
    const before = createStudioBg3dHistorySnapshot(live.current);
    const original = files.get(cafe.modelId);
    expect(host.addSceneTemplate("classroom")).toBe(true);
    const after = createStudioBg3dHistorySnapshot(live.current);
    expect(after.customModels).toEqual([actor, stool, user]);
    expect(after.document.nodes.some(node => node.id === cafe.id)).toBe(false);
    expect(after.document.background).toEqual(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background);
    expect(after.primitives).toHaveLength(111);
    const stored = save();
    expect(stored.diagnostics).toEqual([]);
    const document = parseStudioBg3dSceneDocument(stored.serialized);
    if (!document) throw new Error("교실 장면을 다시 열 수 없어요.");
    expect(document.attachments.map(item => item.id)).not.toContain(original?.id);
    const restored = hydrateStudioBg3dDocumentToRuntime({ document, storageModelIdByAttachmentId: storage });
    expect(restored.ok).toBe(true);
    expect(restored.customModels.map(model => model.id)).toEqual([actor.id, stool.id, user.id]);
    expect(restored.customModels[0].locked).toBe(true);
    expect(restored.customModels[2].parentId).toBe(actor.id);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(history, "undo")?.state).toEqual(before);
    expect(files.get(cafe.modelId)).toBe(original);
    expect(storage.get(original?.id ?? "")).toBe(cafe.modelId);
    expect(stepStudioBg3dCommandHistory(history, "redo")?.state).toEqual(after);
  });

  it("다시 연 공방에서 옥상으로 바꾸면 원래 선반만 빠지고 두 배역과 선반 복제본은 남는다", () => {
    const { host, live, history, shelf } = reopenWorkshop();
    const before = createStudioBg3dHistorySnapshot(live.current);
    const retained = live.current.customModels.slice(1);
    expect(shelf.stagePlacement?.sceneId).toBe(WORKSHOP_SCENE.id);
    expect(retained).toHaveLength(3);
    expect(retained[2].modelId).toBe(shelf.modelId);
    expect(retained[2].stagePlacement).toBeUndefined();
    expect(host.addSceneTemplate("rooftop")).toBe(true);
    const after = createStudioBg3dHistorySnapshot(live.current);
    expect(after.customModels).toEqual(retained);
    expect(after.document.nodes.some(node => node.id === shelf.id)).toBe(false);
    expect(after.document.background).toEqual(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.background);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(stepStudioBg3dCommandHistory(history, "undo")?.state).toEqual(before);
    expect(stepStudioBg3dCommandHistory(history, "redo")?.state).toEqual(after);
  });

  it.each(["잠금", "각도 변경", "크기 변경", "저작자 불일치"])("보호할 공방 선반은 교체하지 않는다 (%s)", reason => {
    const { host, live, files, shelf } = reopenWorkshop();
    if (reason === "잠금") shelf.locked = true;
    if (reason === "각도 변경") shelf.rotation[1] = 0.4;
    if (reason === "크기 변경") shelf.scale = [2, 2, 2];
    if (reason === "저작자 불일치") {
      const file = files.get(shelf.modelId);
      if (!file) throw new Error("공방 선반 원본이 없어요.");
      files.set(shelf.modelId, { ...file, rights: { ...file.rights, attribution: "다른 원본" } });
    }
    const before = createStudioBg3dHistorySnapshot(live.current);
    expect(host.addSceneTemplate("rooftop")).toBe(false);
    expect(createStudioBg3dHistorySnapshot(live.current)).toEqual(before);
    expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    const message = host.setError.mock.calls[0]?.[0];
    if (reason === "각도 변경" || reason === "크기 변경") expect(message).toContain("도예 공방 창가");
    else expect(message).toContain("잠금");
  });

  it("기본 제공 카페를 교실로 바꿔도 직접 조정한 안개는 유지한다", () => {
    const { host, live } = createHost();
    const asset = getStudioBg3dEnvironmentAsset("ts-bg3d-hero-v1-kr_atelier_cafe_interior-desktop");
    if (!asset) throw new Error("기본 제공 카페가 없어요.");
    const cafe = createBgCustomModelInstance(asset.id, 0);
    host.attachmentByStorageModelIdRef.current.set(asset.id, {
      id: "cafe", name: asset.fileName, mime: "model/gltf-binary", source: "bundled",
      hash: asset.sha256, byteSize: asset.byteSize,
      rights: { status: "owned", commercialUse: true, attributionRequired: false },
    });
    host.storageModelIdByAttachmentIdRef.current.set("cafe", asset.id);
    const background = { ...live.current.document.background, fogNear: 12, fogFar: 42 };
    live.current = { ...live.current, customModels: [cafe], document: { ...live.current.document, background } };
    expect(host.addSceneTemplate("classroom")).toBe(true);
    expect(live.current.customModels).toEqual([]);
    expect(live.current.document.background).toEqual(background);
  });

  it.each(["잠금", "다른 배경", "위치 변경", "잘못된 장면", "연결 복제", "부모", "사진", "용량", "첨부", "분류", "원본 누락", "원본 불일치"] as const)(
    "카페를 안전하게 교체할 수 없으면 아무것도 변경하지 않는다 (%s)", reason => {
      const { host, live, cafe, actor, files, storage } = cafeScene("desktop");
      const file = files.get(cafe.modelId);
      if (!file) throw new Error("카페 원본이 없어요.");
      if (reason === "잠금") cafe.locked = true;
      if (reason === "위치 변경") cafe.position = [2, 0, 0];
      if (reason === "잘못된 장면") live.current.customModels[0] = asSetting(cafe, "last-bus");
      if (reason === "다른 배경") live.current.customModels.push({ ...cafe, id: "another-cafe" });
      if (reason === "연결 복제") actor.linkedSourceId = cafe.id;
      if (reason === "부모") actor.parentId = cafe.id;
      if (reason === "사진") live.current = { ...live.current, document: { ...live.current.document,
        shots: [{ id: "shot", name: "첫 장면", nodeVisibility: [{ nodeId: cafe.id, visible: true }] }],
      } };
      if (reason === "용량") files.set(cafe.modelId, { ...file, byteSize: file.byteSize + 1 });
      if (reason === "원본 누락") files.delete(cafe.modelId);
      if (reason === "원본 불일치") files.set(cafe.modelId, { ...file, hash: `sha256:${"f".repeat(64)}` });
      if (reason === "첨부") storage.delete(file.id);
      if (reason === "분류") host.genericModelClassifications.set(cafe.modelId, "character");
      const before = live.current;
      expect(host.addSceneTemplate("classroom")).toBe(false);
      if (reason === "위치 변경") {
        expect(host.setError).toHaveBeenCalledWith(expect.stringMatching(/내가 붙인 이름.*실행 취소.*배치·포즈.*삭제/));
      }
      expect(live.current).toBe(before);
      expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
      expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
      expect(host.setSelectedIds).not.toHaveBeenCalled();
    },
  );
});
