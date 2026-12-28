import { describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { createPrimitive, type BgPrimitive } from "../studio-background-3d-primitives";
import { BG_SCENE_TEMPLATES, instantiateSceneTemplate } from "../workspace/background-3d-scene-templates";
import { attachStudioBg3dEditorTemplateSwitchHost } from "./studio-bg3d-editor-template-switch-host";
import { StudioBg3dDestructiveMutationGuard } from "./studio-bg3d-destructive-mutation-guard";
import { createStudioBg3dHistorySnapshot, type StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { getStudioBg3dEnvironmentAsset } from "./studio-bg3d-environment-catalog";
import { commitStudioBg3dHistoryTransition, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import type { StudioBg3dPhysicsPhase } from "./studio-bg3d-physics-ui";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument,
  type StudioBg3dModelAttachment, type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { adaptStudioBg3dRuntimeToDocument, hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { stageImportScene } from "./studio-bg3d-selected-model-replacement";
import { commitStudioBg3dModelImport } from "./studio-bg3d-stage-import";
import { parseStudioBg3dTemplateInstanceNodeId } from "./studio-bg3d-template-instance";
import { captureStageTemplateSwitch } from "./studio-bg3d-template-switch-plan";
import { importStageActors } from "./studio-stage-actor-spawner";
import { studioStageBackdrop } from "./studio-stage-sky";
import { planWebtoonStageScene, WEBTOON_STAGE_SCENES, webtoonStageModel } from "./studio-stage-webtoon-scenes";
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

function cafeScene(profile: "desktop" | "mobile") {
  const context = createHost();
  const { host, live } = context;
  const files = host.attachmentByStorageModelIdRef.current;
  const storage = host.storageModelIdByAttachmentIdRef.current;
  function add(name: "coffeehouse" | "eunha" | "linden-stool" | "user") {
    const entry = name === "user" ? null : webtoonStageModel(name, profile);
    const model = createBgCustomModelInstance("stored-" + name, files.size);
    model.name = name === "user" ? "창가의 카페" : "내가 붙인 이름";
    const classification = name === "eunha" ? "character" : "prop";
    const file: StudioBg3dModelAttachment = {
      id: "file-" + name, name: name + ".glb", source: "local-library", mime: "model/gltf-binary",
      hash: "sha256:" + (entry?.sha256 ?? "a".repeat(64)), byteSize: entry?.byteLength ?? 256,
      rights: { status: entry ? "licensed" : "owned", commercialUse: true, attributionRequired: false,
        ...(entry && { licenseName: entry.rightsLicenseTier }) },
      generic3dWorkflow: { version: 1, classification, sourceFormat: "glb" },
    };
    files.set(model.modelId, file);
    storage.set(file.id, model.modelId);
    host.genericModelClassifications.set(model.modelId, classification);
    return model;
  }
  const cafe = add("coffeehouse"), actor = add("eunha"), stool = add("linden-stool"), user = add("user");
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
  return { ...context, cafe, actor, stool, user, files, storage, save };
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
  const source = {
    ...host, selectedIdsRef: { current: new Set([wall.id]) }, sharedStageUpdateBlockedReason: null as string | null,
    sceneRestoreAbortRef: { current: null }, captureInFlightRef: { current: false },
    destructiveMutationGuardRef: { current: new StudioBg3dDestructiveMutationGuard() }, setRefTick: vi.fn(), setSelectedIds: vi.fn(),
  };
  const capture = () => captureStageTemplateSwitch(() => source, group.instanceId, models);
  return { ...context, prop, wall, models, source, capture };
}

describe("절차 교실에서 검증된 카페로 교체", () => {
  it.each(["desktop", "mobile"] as const)("%s 카페와 교실을 한 번에 바꾸고 다른 물체와 원본을 복원한다", profile => {
    const { source, capture, live, history, prop, actor, stool, user, cafe, storage, save } = classroomScene(profile);
    const before = createStudioBg3dHistorySnapshot(live.current);
    const request = capture();
    if (!request) throw new Error("교실 교체 계획이 없습니다.");
    const records = [{ contentHash: request.destination.hash, byteSize: request.destination.byteSize }];
    expect(() => stageImportScene(source, request, [{ classification: "prop" }], undefined, [])).toThrow(/선택한 배경/);
    const preview = stageImportScene(source, request, [{ classification: "prop" }], undefined, records);
    expect(request.targets).toHaveLength(111);
    expect(preview.primitives).toEqual([prop]);
    expect(live.current.primitives).toHaveLength(112);
    commitStudioBg3dModelImport(source, preview, [cafe], undefined, live.current);
    const after = createStudioBg3dHistorySnapshot(live.current);
    expect(after.primitives).toEqual([prop]);
    expect(after.customModels).toEqual([actor, stool, user, cafe]);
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
      expect(() => stageImportScene(source, request, [{ classification: "prop" }])).toThrow(/선택한 배경/);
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

  it.each(["잠금", "다른 배경", "연결 복제", "부모", "사진", "용량", "첨부", "분류", "원본 누락", "원본 불일치"] as const)(
    "카페를 안전하게 교체할 수 없으면 아무것도 변경하지 않는다 (%s)", reason => {
      const { host, live, cafe, actor, files, storage } = cafeScene("desktop");
      const file = files.get(cafe.modelId);
      if (!file) throw new Error("카페 원본이 없어요.");
      if (reason === "잠금") cafe.locked = true;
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
      expect(live.current).toBe(before);
      expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
      expect(host.replaceCanonicalDocumentState).not.toHaveBeenCalled();
      expect(host.setSelectedIds).not.toHaveBeenCalled();
    },
  );
});
