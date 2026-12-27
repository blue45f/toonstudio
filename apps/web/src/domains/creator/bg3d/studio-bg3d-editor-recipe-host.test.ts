import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { rotateVectorEulerXyz } from "./studio-bg3d-object-ops";
import { commitStudioBg3dHistoryTransition, stepStudioBg3dCommandHistory } from "./studio-bg3d-history-command-adapter";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { createDefaultStudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import { attachStudioBg3dEditorRecipeHost } from "./studio-bg3d-editor-recipe-host";
import {
  STUDIO_BG3D_RECIPE_ATTACHMENT_MISSING_MESSAGE,
  STUDIO_BG3D_RECIPE_BOUNDS_UNAVAILABLE_MESSAGE,
  STUDIO_BG3D_RECIPE_BUSY_MESSAGES,
  STUDIO_BG3D_RECIPE_ENVIRONMENT_UNSUPPORTED_MESSAGE,
  STUDIO_BG3D_RECIPE_QUARANTINED_MESSAGE,
  STUDIO_BG3D_RECIPE_VERIFY_FAILED_MESSAGE,
  type StudioBg3dEditorRecipeHost,
} from "./studio-bg3d-editor-recipe-run";
import { STUDIO_BG3D_ASSET_PLACEMENT_INVALID_RECIPE_MESSAGE, STUDIO_BG3D_ASSET_PLACEMENT_WALL_NOT_FOUND_MESSAGE } from "./studio-bg3d-asset-placement-catalog";
import { STUDIO_BG3D_SCALE_GUIDE_HEIGHT_M } from "./studio-bg3d-scale-guide";
import { CUTAWAY_ROOM_INNER_FACE, buildCutawayRoomScene, hideEveryRoomObject } from "./studio-bg3d-room-cutaway.test-fixture";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dModelAttachment } from "./studio-bg3d-scene-document-types";
import { createStudioBg3dCacheTestEntry, createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";

// 번들 환경 판정은 카탈로그(정적 자산 매니페스트)에 기대므로, 호스트 시험은 같은 규칙의 가짜로 대체한다.
vi.mock("./studio-bg3d-environment-catalog", () => ({
  isStudioBg3dEnvironmentAssetId: (id: string) => id.startsWith("ts-bg3d-"),
  canSelectStudioBg3dBundledAsset: (id: string) => id !== "ts-bg3d-quarantined",
  getStudioBg3dBundledAssetKind: (id: string) => id === "ts-bg3d-reviewed-prop" ? "prop" : id.startsWith("ts-bg3d-") ? "environment" : null,
  getStudioBg3dEnvironmentAsset: (id: string) => id.startsWith("ts-bg3d-")
    ? { kind: id === "ts-bg3d-reviewed-prop" ? "prop" : "environment", name: "현대 오피스", camera: { position: [1, 1.5, 2], target: [0, 1, 0], fovDegrees: 64 } } : null,
}));

const MATERIAL = new THREE.MeshBasicMaterial();
const HASH = `sha256:${"a".repeat(64)}` as const;
const ATTACHMENT = {
  id: "attachment-1",
  name: "모델.glb",
  mime: "model/gltf-binary",
  byteSize: 1_024,
  hash: HASH,
  rights: { status: "unknown", commercialUse: false, attributionRequired: false },
  source: "local-library",
} as unknown as StudioBg3dModelAttachment;

/** 피벗이 한쪽 모서리에 있는 1×2×1 모델: 로컬 경계는 (0,0,0)~(1,2,1). */
function cornerPivotModel(): THREE.Group {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), MATERIAL);
  mesh.position.set(0.5, 1, 0.5);
  root.add(mesh);
  return root;
}

function worldBoundsOf(model: BgCustomModelInstance, min = [0, 0, 0], max = [1, 2, 1]) {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) {
    const rotated = rotateVectorEulerXyz([x * model.scale[0], y * model.scale[1], z * model.scale[2]], model.rotation);
    for (let axis = 0; axis < 3; axis += 1) {
      low[axis] = Math.min(low[axis], rotated[axis] + model.position[axis]);
      high[axis] = Math.max(high[axis], rotated[axis] + model.position[axis]);
    }
  }
  return { min: low, max: high, center: low.map((value, axis) => (value + high[axis]) / 2) };
}

interface HostOptions {
  readonly root?: THREE.Object3D;
  readonly modelId?: string;
  readonly sceneObjects?: Map<string, THREE.Object3D>;
  readonly patch?: Partial<StudioBg3dEditorRecipeHost>;
}

function createHost(options: HostOptions = {}) {
  const modelId = options.modelId ?? "model-1";
  const materialBackend = options.patch?.materialBackend ?? "webgl";
  const cached = { ...createStudioBg3dCacheTestEntry(createStudioBg3dCacheTestRecord(modelId), materialBackend), root: options.root ?? cornerPivotModel() };
  const session = studioBg3dModalOperationCoordinator.beginSession();
  const document = createDefaultStudioBg3dSceneDocument();
  const live = { revision: 0, primitives: [] as never[], customModels: [] as BgCustomModelInstance[], document };
  const refs = {
    historyRef: { current: [] },
    historyIndexRef: { current: -1 },
    historyCommandTimelineRef: { current: null },
  };
  const calls = { commit: vi.fn(), replace: vi.fn(), setError: vi.fn(), setSelectedIds: vi.fn(), setRefTick: vi.fn(), status: vi.fn() };
  const host = {
    open: true,
    modelRenderer: {},
    materialBackend,
    isRestoringScene: false,
    isCapturing: false,
    isUploadingModel: false,
    isBatchRenderingShots: false,
    isQuadView: false,
    applyingTemplateId: null,
    deletingModelId: null,
    physicsPhaseRef: { current: "idle" },
    physicsRuntimeSourceRef: { current: live },
    modalAssetSessionRef: { current: session },
    placementSessionRef: { current: { phase: "idle" } },
    modelRootCacheRef: { current: new Map([[studioBg3dModelCacheKey(modelId, materialBackend), cached]]) },
    primitiveObjectsRef: { current: options.sceneObjects ?? new Map<string, THREE.Object3D>() },
    attachmentByStorageModelIdRef: { current: new Map([[modelId, ATTACHMENT]]) },
    viewportApiRef: { current: { readView: () => ({ ...document.camera, target: [2, 0.6, 3] as const }), applyView: vi.fn(() => true) } },
    isModalAssetSessionCurrent: (candidate) => studioBg3dModalOperationCoordinator.isCurrent(candidate),
    canAdmitSceneNodes: vi.fn(() => true),
    cancelCustomModelPlacement: vi.fn(),
    ensureModelRootCached: vi.fn(async () => ({ id: modelId })),
    commitImmediateHistoryTransition: (primitives, customModels, nextDocument, before, commandOptions) => {
      calls.commit(primitives, customModels, nextDocument, before, commandOptions);
      commitStudioBg3dHistoryTransition(refs, {
        before: before ?? createStudioBg3dHistorySnapshot(live),
        after: createStudioBg3dHistorySnapshot({ primitives, customModels, document: nextDocument }),
        commandId: commandOptions?.commandId,
        label: commandOptions?.label,
        source: commandOptions?.source,
      });
    },
    replaceCanonicalDocumentState: (mutation) => {
      calls.replace(mutation);
      Object.assign(live, mutation, { revision: live.revision + 1 });
      return live as never;
    },
    setError: calls.setError,
    setSelectedIds: calls.setSelectedIds,
    setRefTick: calls.setRefTick,
    setSurfaceSnapStatus: calls.status,
    placeCustomModelWithRecipe: undefined as never,
    ...options.patch,
  } as StudioBg3dEditorRecipeHost;
  attachStudioBg3dEditorRecipeHost(host);
  return { host, live, refs, calls, session, modelId };
}

afterEach(() => vi.restoreAllMocks());

describe("배치 방식의 renderer variant cache 경계", () => {
  it("WebGPU 요청은 WebGL root의 다른 경계를 빌리지 않고 해당 variant를 배치한다", async () => {
    const context = createHost({ patch: { materialBackend: "webgpu" } });
    const unrelated = createStudioBg3dCacheTestEntry(createStudioBg3dCacheTestRecord(context.modelId));
    unrelated.root.add(new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100), MATERIAL));
    const cache = new Map(context.host.modelRootCacheRef.current);
    cache.set(studioBg3dModelCacheKey(context.modelId, "webgl"), unrelated);
    Object.assign(context.host.modelRootCacheRef, { current: cache });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(true);
    const bounds = worldBoundsOf(context.live.customModels[0]);
    expect(bounds.min[1]).toBeCloseTo(0); expect(bounds.center[0]).toBeCloseTo(2); expect(bounds.center[2]).toBeCloseTo(3);
    expect(unrelated.dispose).not.toHaveBeenCalled();
  });

  it.each(["backend", "renderer", "lease"] as const)("모델 준비 중 %s 변경은 새 장면·이력을 쓰지 않는다", async (boundary) => {
    const context = createHost(); let current = true;
    const ensure: StudioBg3dEditorRecipeHost["ensureModelRootCached"] = async (_modelId, _session, isCurrent) => {
      expect(isCurrent()).toBe(true);
      if (boundary === "backend") Object.assign(context.host, { materialBackend: "webgpu" });
      else if (boundary === "renderer") Object.assign(context.host, { modelRenderer: {} });
      else current = false;
      expect(isCurrent()).toBe(false);
      return { id: context.modelId };
    };
    Object.assign(context.host, { ensureModelRootCached: vi.fn(ensure), isMaterialBackendCurrent: () => current });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(false);
    expect(context.calls.commit).not.toHaveBeenCalled(); expect(context.calls.replace).not.toHaveBeenCalled(); expect(context.live.customModels).toEqual([]);
  });
});

describe("attachStudioBg3dEditorRecipeHost — 성공 경로", () => {
  it("번들 소품의 일반 모델 배치 방식도 미리보기와 같은 표시 이름을 쓴다", async () => {
    const modelId = "ts-bg3d-reviewed-prop";
    const modelPlacementName = vi.fn(() => "원목 서랍 책상");
    const context = createHost({ modelId, patch: {
      ensureModelRootCached: vi.fn(async () => ({ id: modelId, name: "study-desk-desktop" })),
      modelPlacementName,
    } });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "human-scale")).resolves.toBe(true);
    expect(context.host.ensureModelRootCached).toHaveBeenCalledOnce();
    expect(context.live.customModels).toHaveLength(1);
    expect(modelPlacementName).toHaveBeenCalledWith(modelId, "study-desk-desktop", ATTACHMENT);
    expect(context.live.customModels[0]?.name).toBe("원목 서랍 책상 1");
  });

  it("빈 장면의 소품 배치는 배경 카메라·실내 조명 설정을 덮어쓰지 않는다", async () => {
    const { host, live, modelId } = createHost({ modelId: "ts-bg3d-reviewed-prop" });
    const originalDocument = live.document;
    const readPreset = vi.spyOn(await import("./studio-bg3d-hdri-lighting-presets"), "getStudioBg3dHdriLightingPreset");
    await expect(host.placeCustomModelWithRecipe(modelId, "floor", { frameEmptyScene: true, indoorLighting: true })).resolves.toBe(true);
    expect(live.customModels).toHaveLength(1);
    expect(live.document.camera).toEqual(originalDocument.camera);
    expect(live.document.lighting).toEqual(originalDocument.lighting);
    expect(live.document.render.exposure).toBe(originalDocument.render.exposure);
    expect(host.viewportApiRef.current?.applyView).not.toHaveBeenCalled();
    expect(readPreset).not.toHaveBeenCalled();
  });

  it("바닥에 놓기: 피벗이 모서리인 모델도 경계 아래면이 바닥에, 경계 중심이 카메라 대상 X/Z 에 놓이고 선택된다", async () => {
    const { host, live, calls, modelId } = createHost();
    await expect(host.placeCustomModelWithRecipe(modelId, "floor")).resolves.toBe(true);

    expect(live.customModels).toHaveLength(1);
    const [placed] = live.customModels;
    expect(placed.modelId).toBe(modelId);
    const bounds = worldBoundsOf(placed);
    expect(bounds.min[1]).toBeCloseTo(0, 9);
    expect(bounds.center[0]).toBeCloseTo(2, 9);
    expect(bounds.center[2]).toBeCloseTo(3, 9);
    expect(calls.setSelectedIds).toHaveBeenCalledWith(new Set([placed.id]));
    expect(calls.setRefTick).toHaveBeenCalledOnce();
    expect(calls.status).toHaveBeenCalledWith(expect.objectContaining({ tone: "success", message: expect.stringContaining("바닥에 놓기") }));
    expect(calls.setError).toHaveBeenLastCalledWith(null);
    expect(host.ensureModelRootCached).toHaveBeenCalledOnce();
  });

  it("빈 장면에 고른 공간은 원래 실내 구도와 한 번에 배치하고 다음 공간은 현재 시점을 유지한다", async () => {
    const { host, live, refs, calls, modelId } = createHost({ modelId: "ts-bg3d-office" });
    const viewport = host.viewportApiRef.current;
    if (!viewport) throw new Error("카메라가 필요해요.");
    const before = viewport.readView();
    const originalLighting = live.document.lighting;
    const lighting = vi.spyOn(await import("./studio-bg3d-hdri-lighting-presets"), "getStudioBg3dHdriLightingPreset");
    await expect(host.placeCustomModelWithRecipe(modelId, "floor", { frameEmptyScene: true, indoorLighting: true })).resolves.toBe(true);
    const firstView = live.document.camera;
    expect(live.customModels[0].name).toBe("현대 오피스 1");
    expect(live.document.lighting.environment?.assetId).toBe("combination-room");
    expect(firstView).toMatchObject({ fovDegrees: 64, position: [2.5, 1.5, 4.5], target: [1.5, 1, 2.5] });
    expect(viewport.applyView).toHaveBeenCalledExactlyOnceWith(firstView);
    expect(calls.commit.mock.lastCall?.[4]).toMatchObject({ preserveBeforeCamera: true });
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state).toMatchObject({ customModels: [], document: { camera: before, lighting: originalLighting } });
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state).toMatchObject({ customModels: live.customModels, document: { camera: firstView, lighting: live.document.lighting } });
    await expect(host.placeCustomModelWithRecipe(modelId, "floor", { frameEmptyScene: true, indoorLighting: true })).resolves.toBe(true);
    expect(lighting).toHaveBeenCalledExactlyOnceWith("studio");
    expect(viewport.applyView).toHaveBeenCalledOnce();
    expect(live.document.camera).toEqual(firstView);
  });

  it("빈 실내의 사용자 조명과 노출은 첫 공간 배치 후에도 보존한다", async () => {
    const { host, live, modelId } = createHost({ modelId: "ts-bg3d-office" });
    const readPreset = vi.spyOn(await import("./studio-bg3d-hdri-lighting-presets"), "getStudioBg3dHdriLightingPreset");
    const lighting = { ...live.document.lighting, ambientIntensity: 1.37 };
    live.document = { ...live.document, lighting, render: { ...live.document.render, exposure: 1.22 } };
    await expect(host.placeCustomModelWithRecipe(modelId, "floor", { frameEmptyScene: true, indoorLighting: true })).resolves.toBe(true);
    expect(readPreset).not.toHaveBeenCalled();
    expect(live.document.lighting).toEqual(lighting);
    expect(live.document.render.exposure).toBe(1.22);
  });

  it("실내 조명 로드가 실패하면 빈 장면과 이력을 보존하고 다시 배치할 수 있다", async () => {
    const { host, live, calls, modelId } = createHost({ modelId: "ts-bg3d-office" });
    vi.spyOn(await import("./studio-bg3d-hdri-lighting-presets"), "getStudioBg3dHdriLightingPreset")
      .mockImplementationOnce(() => { throw new Error("조명 모듈 초기화 실패"); });
    const options = { frameEmptyScene: true, indoorLighting: true };
    await expect(host.placeCustomModelWithRecipe(modelId, "floor", options)).resolves.toBe(false);
    expect(calls.commit).not.toHaveBeenCalled();
    expect(live.customModels).toHaveLength(0);
    expect(calls.status).toHaveBeenLastCalledWith({ tone: "error", message: expect.stringContaining("실내 조명 프리셋") });
    await expect(host.placeCustomModelWithRecipe(modelId, "floor", options)).resolves.toBe(true);
  });

  it("기존 편집 이력에 명령 하나로 들어가 실행 취소 한 번으로 되돌아가고 다시 실행할 수 있다", async () => {
    const { host, live, refs, calls, modelId } = createHost();
    await host.placeCustomModelWithRecipe(modelId, "floor");

    expect(calls.commit).toHaveBeenCalledOnce();
    const [, committedModels, , before, options] = calls.commit.mock.calls[0] as [unknown, BgCustomModelInstance[], unknown, { customModels: unknown[] }, Record<string, unknown>];
    expect(committedModels).toHaveLength(1);
    expect(before.customModels).toEqual([]);
    expect(options).toMatchObject({ commandId: "bg3d.asset.place-recipe", source: "menu" });

    const undo = stepStudioBg3dCommandHistory(refs, "undo");
    expect(undo?.status).toBe("applied");
    expect(undo?.state.customModels).toEqual([]);
    live.customModels = [...(undo?.state.customModels ?? [])];
    expect(live.customModels).toHaveLength(0);

    const redo = stepStudioBg3dCommandHistory(refs, "redo");
    expect(redo?.state.customModels).toHaveLength(1);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.status).toBe("applied");
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.status).toBe("empty");
  });

  it("사람 키에 맞춤: 뷰포트 사람 눈금(1.6m)과 같은 높이로 맞춰 바닥에 놓는다", async () => {
    const { host, live, modelId } = createHost();
    await host.placeCustomModelWithRecipe(modelId, "human-scale");
    const bounds = worldBoundsOf(live.customModels[0]);
    expect(STUDIO_BG3D_SCALE_GUIDE_HEIGHT_M).toBe(1.6);
    expect(bounds.max[1] - bounds.min[1]).toBeCloseTo(STUDIO_BG3D_SCALE_GUIDE_HEIGHT_M, 9);
    expect(bounds.min[1]).toBeCloseTo(0, 9);
  });

  it("장면 중앙 정렬: 기존 오브젝트가 모인 장면의 가운데에 놓는다", async () => {
    const left = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), MATERIAL);
    left.position.set(-6, 1, 0);
    const right = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), MATERIAL);
    right.position.set(2, 1, 8);
    const { host, live, modelId } = createHost({ sceneObjects: new Map([["a", left], ["b", right]]) });
    await host.placeCustomModelWithRecipe(modelId, "scene-center");
    const bounds = worldBoundsOf(live.customModels[0]);
    expect(bounds.center[0]).toBeCloseTo(-2, 5);
    expect(bounds.center[2]).toBeCloseTo(4, 5);
  });

  it("벽에 붙이기: 가까운 벽을 찾아 뒷면을 붙이고 정면을 방 안쪽으로 돌린다", async () => {
    const back = new THREE.Mesh(new THREE.BoxGeometry(20, 3, 0.2), MATERIAL);
    back.position.set(0, 1.5, -5);
    const { host, live, modelId } = createHost({ sceneObjects: new Map([["wall", back]]) });
    await expect(host.placeCustomModelWithRecipe(modelId, "wall")).resolves.toBe(true);
    const placed = live.customModels[0];
    const bounds = worldBoundsOf(placed);
    expect(bounds.min[2]).toBeCloseTo(-4.9 + 0.005, 4);
    const front = rotateVectorEulerXyz([0, 0, 1], placed.rotation);
    expect(front[2]).toBeCloseTo(1, 9);
    expect(bounds.min[1]).toBeCloseTo(0, 9);
  });
});

describe("attachStudioBg3dEditorRecipeHost — 방 빌더의 단면 방(숨긴 벽)", () => {
  const INSIDE_NEAR_SOUTH = { current: { readView: () => ({ ...createDefaultStudioBg3dSceneDocument().camera, target: [0, 0.6, 2.0] as const }), applyView: vi.fn(() => true) } };

  it("숨긴 앞벽 대신 보이는 가장 가까운 옆벽에 붙는다", async () => {
    const room = buildCutawayRoomScene();
    const { host, live, modelId } = createHost({ sceneObjects: room.objects, patch: { viewportApiRef: INSIDE_NEAR_SOUTH } });
    await expect(host.placeCustomModelWithRecipe(modelId, "wall")).resolves.toBe(true);
    const placed = live.customModels[0];
    const bounds = worldBoundsOf(placed);
    // 동쪽 벽 안쪽 면(x = 2.9)에서 0.005m 띄워 맞붙고 정면(+Z)은 방 안쪽(-X)을 향한다.
    expect(bounds.max[0]).toBeCloseTo(CUTAWAY_ROOM_INNER_FACE.x - 0.005, 4);
    const front = rotateVectorEulerXyz([0, 0, 1], placed.rotation);
    expect(front[0]).toBeCloseTo(-1, 9);
    expect(front[2]).toBeCloseTo(0, 9);
  });

  it("벽이 모두 숨겨져 있으면 장면을 바꾸지 않고, 숨긴 벽은 제외된다는 안내를 상태 줄로 낸다", async () => {
    const room = buildCutawayRoomScene();
    hideEveryRoomObject(room);
    const context = createHost({ sceneObjects: room.objects, patch: { viewportApiRef: INSIDE_NEAR_SOUTH } });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "wall")).resolves.toBe(false);
    expect(context.live.customModels).toEqual([]);
    expect(context.calls.commit).not.toHaveBeenCalled();
    expect(context.calls.status).toHaveBeenCalledWith({ tone: "error", message: STUDIO_BG3D_ASSET_PLACEMENT_WALL_NOT_FOUND_MESSAGE });
  });
});

describe("attachStudioBg3dEditorRecipeHost — 실패해도 장면을 망가뜨리지 않고 상태 줄로 알린다", () => {
  /** 장면·이력·선택이 그대로이고, 안내는 오류 줄(역할 없음)이 아니라 상태 줄(role=status)로만 나갔는지 본다. */
  function expectUntouched(
    context: ReturnType<typeof createHost>,
    expected?: { readonly tone: "info" | "error"; readonly message: string | RegExp },
  ) {
    expect(context.live.customModels).toEqual([]);
    expect(context.calls.commit).not.toHaveBeenCalled();
    expect(context.calls.replace).not.toHaveBeenCalled();
    expect(context.calls.setSelectedIds).not.toHaveBeenCalled();
    expect(context.calls.setRefTick).not.toHaveBeenCalled();
    expect(context.refs.historyCommandTimelineRef.current).toBeNull();
    // 오류 줄에는 문구를 싣지 않는다(비우는 null 만 허용).
    for (const [argument] of context.calls.setError.mock.calls) expect(argument).toBeNull();
    if (!expected) return;
    expect(context.calls.status).toHaveBeenCalledTimes(1);
    const [status] = context.calls.status.mock.calls[0] as [{ tone: string; message: string }];
    expect(status.tone).toBe(expected.tone);
    if (typeof expected.message === "string") expect(status.message).toBe(expected.message);
    else expect(status.message).toMatch(expected.message);
  }

  it("검사에 실패한 번들은 원본 ID를 직접 넘겨도 새 배치와 모델 다운로드를 시작하지 않는다", async () => {
    const context = createHost({ modelId: "ts-bg3d-quarantined" });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(false);
    expect(context.host.ensureModelRootCached).not.toHaveBeenCalled();
    expectUntouched(context, { tone: "error", message: STUDIO_BG3D_RECIPE_QUARANTINED_MESSAGE });
  });

  it("경계가 비어 있는 모델(크기 0)은 배치하지 않고 이유를 알린다", async () => {
    const context = createHost({ root: new THREE.Group() });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(false);
    expectUntouched(context, { tone: "error", message: STUDIO_BG3D_RECIPE_BOUNDS_UNAVAILABLE_MESSAGE });
  });

  it("좌표가 NaN 인 모델은 배치하지 않는다", async () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([Number.NaN, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    const root = new THREE.Group();
    root.add(new THREE.Mesh(geometry, MATERIAL));
    const context = createHost({ root });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "human-scale")).resolves.toBe(false);
    expectUntouched(context, { tone: "error", message: STUDIO_BG3D_RECIPE_BOUNDS_UNAVAILABLE_MESSAGE });
  });

  it("높이가 0인 납작한 모델은 계획 단계에서 거부한다", async () => {
    const root = new THREE.Group();
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), MATERIAL);
    root.add(plane);
    const context = createHost({ root });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(false);
    expectUntouched(context, { tone: "error", message: /크기가 0/u });
  });

  it("붙일 벽이 없으면 벽에 붙이기를 거부하고, 숨긴 벽은 제외된다는 점과 되돌리는 방법을 알린다", async () => {
    const context = createHost();
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "wall")).resolves.toBe(false);
    expectUntouched(context, { tone: "error", message: STUDIO_BG3D_ASSET_PLACEMENT_WALL_NOT_FOUND_MESSAGE });
  });

  it("번들 환경에는 크기를 바꾸거나 벽에 붙이는 방식을 쓰지 않고 모델 준비도 시작하지 않는다", async () => {
    const context = createHost({ modelId: "ts-bg3d-classroom-v1" });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "wall")).resolves.toBe(false);
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "human-scale")).resolves.toBe(false);
    expect(context.calls.status).toHaveBeenCalledTimes(2);
    for (const [status] of context.calls.status.mock.calls) {
      expect(status).toEqual({ tone: "error", message: STUDIO_BG3D_RECIPE_ENVIRONMENT_UNSUPPORTED_MESSAGE });
    }
    context.calls.status.mockClear();
    expectUntouched(context);
    expect(context.host.ensureModelRootCached).not.toHaveBeenCalled();
  });

  it("번들 환경도 바닥에 놓기·장면 중앙은 쓸 수 있다", async () => {
    const context = createHost({ modelId: "ts-bg3d-classroom-v1" });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(true);
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "scene-center")).resolves.toBe(true);
    expect(context.live.customModels).toHaveLength(2);
  });

  it("알 수 없는 배치 방식 이름은 받지 않고 그때마다 안내한다", async () => {
    const context = createHost();
    const recipes = ["", "diagonal", "FLOOR", "__proto__"];
    for (const recipe of recipes) {
      await expect(context.host.placeCustomModelWithRecipe(context.modelId, recipe)).resolves.toBe(false);
    }
    expect(context.calls.status).toHaveBeenCalledTimes(recipes.length);
    for (const [status] of context.calls.status.mock.calls) {
      expect(status).toEqual({ tone: "error", message: STUDIO_BG3D_ASSET_PLACEMENT_INVALID_RECIPE_MESSAGE });
    }
    context.calls.status.mockClear();
    expectUntouched(context);
  });

  it.each([
    ["모델 가져오는 중", { isUploadingModel: true }, STUDIO_BG3D_RECIPE_BUSY_MESSAGES.uploadingModel],
    ["촬영 중", { isCapturing: true }, STUDIO_BG3D_RECIPE_BUSY_MESSAGES.capturing],
    ["장면 복원 중", { isRestoringScene: true }, STUDIO_BG3D_RECIPE_BUSY_MESSAGES.notReady],
    ["4분할 보기", { isQuadView: true }, STUDIO_BG3D_RECIPE_BUSY_MESSAGES.quadView],
    ["모델 지우는 중", { deletingModelId: "other" }, STUDIO_BG3D_RECIPE_BUSY_MESSAGES.deletingModel],
    ["템플릿 적용 중", { applyingTemplateId: "template" }, STUDIO_BG3D_RECIPE_BUSY_MESSAGES.applyingTemplate],
    ["물리 시뮬레이션 중", { physicsPhaseRef: { current: "running" as const } }, STUDIO_BG3D_RECIPE_BUSY_MESSAGES.physicsBusy],
    ["여러 컷 렌더링 중", { isBatchRenderingShots: true }, STUDIO_BG3D_RECIPE_BUSY_MESSAGES.batchRendering],
    ["편집기가 닫힘", { open: false }, STUDIO_BG3D_RECIPE_BUSY_MESSAGES.notReady],
    ["렌더러 준비 전", { modelRenderer: null }, STUDIO_BG3D_RECIPE_BUSY_MESSAGES.notReady],
  ] satisfies [string, Partial<StudioBg3dEditorRecipeHost>, string][])(
    "%s: 아무것도 하지 않고 무엇이 막았고 다음에 무엇을 하면 되는지 한 줄로 알린다",
    async (_name, patch, message) => {
      const context = createHost({ patch });
      await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(false);
      expectUntouched(context, { tone: "info", message });
      expect(context.host.ensureModelRootCached).not.toHaveBeenCalled();
    },
  );

  it("장면 노드 한도를 넘으면 장면을 바꾸지 않고 한도를 알린다", async () => {
    const context = createHost({ patch: { canAdmitSceneNodes: vi.fn(() => false) } });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(false);
    expectUntouched(context, { tone: "error", message: STUDIO_BG3D_RECIPE_BUSY_MESSAGES.nodeLimit });
  });

  it("장면에 반영하려는 순간 한도에 닿아도 같은 안내를 하고 장면은 그대로다", async () => {
    let calls = 0;
    const context = createHost({ patch: { canAdmitSceneNodes: vi.fn(() => (calls += 1) < 2) } });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(false);
    expectUntouched(context, { tone: "error", message: STUDIO_BG3D_RECIPE_BUSY_MESSAGES.nodeLimit });
  });

  it("장면 연결 정보가 없으면 배치하지 않는다", async () => {
    const context = createHost();
    (context.host.attachmentByStorageModelIdRef as { current: Map<string, StudioBg3dModelAttachment> }).current.clear();
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(false);
    expectUntouched(context, { tone: "error", message: STUDIO_BG3D_RECIPE_ATTACHMENT_MISSING_MESSAGE });
  });

  it("모델 준비가 실패하면 일반 안내만 남기고 장면은 그대로다", async () => {
    const context = createHost({ patch: { ensureModelRootCached: vi.fn(async () => { throw new Error("raw internal detail"); }) } });
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(false);
    expectUntouched(context, { tone: "error", message: STUDIO_BG3D_RECIPE_VERIFY_FAILED_MESSAGE });
    expect(context.calls.status).not.toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("raw internal detail") }));
  });

  it("편집 세션이 시작 전에 이미 끝나 있으면 한 줄로 알리고, 도중에 바뀌면 조용히 중단한다", async () => {
    const ended = createHost();
    studioBg3dModalOperationCoordinator.endSession(ended.session);
    await expect(ended.host.placeCustomModelWithRecipe(ended.modelId, "floor")).resolves.toBe(false);
    expectUntouched(ended, { tone: "info", message: STUDIO_BG3D_RECIPE_BUSY_MESSAGES.sessionChanged });

    const context = createHost();
    const ensure = vi.fn(async () => {
      studioBg3dModalOperationCoordinator.endSession(context.session);
      return { id: context.modelId };
    });
    (context.host as { ensureModelRootCached: unknown }).ensureModelRootCached = ensure;
    await expect(context.host.placeCustomModelWithRecipe(context.modelId, "floor")).resolves.toBe(false);
    expectUntouched(context);
    expect(context.calls.status).not.toHaveBeenCalled();
  });

  it("진행 중인 포인터 배치 미리보기는 먼저 취소한다", async () => {
    const context = createHost({ patch: { placementSessionRef: { current: { phase: "preview" } } } });
    await context.host.placeCustomModelWithRecipe(context.modelId, "floor");
    expect(context.host.cancelCustomModelPlacement).toHaveBeenCalledOnce();
  });
});
