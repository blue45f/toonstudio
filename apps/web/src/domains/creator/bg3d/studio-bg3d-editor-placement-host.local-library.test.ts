import { readFileSync } from "node:fs";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { openStudioLocalDatabase, type StudioLocalDatabase } from "../workspace/local-database";
import { createStudioOpfsAssetStore } from "../storage/opfs-asset-store";
import { createStudioOpfsMemoryFileSystem } from "../wasm64/core-runtime/studio-opfs-filesystem";
import { createBgCustomModelInstance, StudioBg3dThreeOperationError, type BgCustomModelInstance } from "../workspace/background-3d-model";
import type { BgPrimitive } from "../workspace/background-3d-metadata";
import {
  createStudioBg3dModelAttachment,
  getStoredBg3dModelV12,
  importVerifiedBg3dModelsAtomicallyV12,
  prepareVerifiedBg3dModelRecord,
  type Bg3dVerifiedStoredRecord,
} from "./bg3d-model-library";
import {
  mergeStudioGeneric3dWorkflowMaps, normalizeStudioGeneric3dClassification,
  normalizeStudioGeneric3dSourceFormat, parseStudioGeneric3dWorkflowMetadata,
} from "../workspace/generic-3d-workflow-metadata";
import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES } from "./studio-bg3d-glb-validation";
import {
  createStudioBg3dPlacementSession, transitionStudioBg3dPlacementSession,
  type StudioBg3dPlacementPointerTarget, type StudioBg3dPlacementSessionState,
} from "./studio-bg3d-placement-session";
import type { StudioBg3dPlacementPreviewAsset } from "./StudioBg3dSceneNodes";
import {
  hasTemporaryStudioModels, readSessionModelSource, rememberSessionModelSource, sessionUsesStudioModelStorage,
} from "./studio-bg3d-session-model-storage";
import { createStudioBg3dHistorySnapshot, studioBg3dHistoryDocumentAtView } from "./studio-bg3d-editor-derivations";
import {
  commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory,
  type StudioBg3dHistoryCommandRefs,
} from "./studio-bg3d-history-command-adapter";
import { applyOrDeferStudioBg3dHistoryCamera } from "./studio-bg3d-camera-history-transition";
import { instantiateBg3dTemplateDocument, type Bg3dTemplateLibraryEntry } from "./bg3d-template-library";
import { bindConsumerReleaseFixture, consumerReleaseFixture, isConsumerCatalogUrl } from "./studio-bg3d-bundle-release-consumer.test-fixture";
import { findStudioBg3dBundleAssetByHash, loadStudioBg3dBundleThemePacks, resetStudioBg3dBundleThemePacksCache } from "./studio-bg3d-bundle-theme-packs";
import { resolveStudioBg3dDeviceQuality } from "./studio-bg3d-device-quality";
import { STUDIO_BG3D_ENVIRONMENT_ASSETS } from "./studio-bg3d-environment-catalog";
import { STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";
import { attachStudioBg3dEditorPlacementHost } from "./studio-bg3d-editor-placement-host";
import { disposeSharedStudioBg3dValidationWorker } from "./studio-bg3d-glb-validation-worker-client";
import { StudioBg3dValidationWorkerTestFixture } from "./studio-bg3d-glb-validation-worker.test-fixture";
import { createStudioBg3dLibrariesAuthority, type StudioBg3dLibrariesAuthority } from "./studio-bg3d-libraries-sqlite-opfs-authority";
import { studioBg3dModalOperationCoordinator, StudioBg3dStaleModalOperationError, type StudioBg3dModalSession } from "./studio-bg3d-modal-operation-coordinator";
import { getStoredBg3dModelByHashV12, resolveBg3dModelHashV12 } from "./studio-bg3d-model-library-loader";
import { studioBg3dModelCacheKey } from "./studio-bg3d-model-material-variant";
import { assertStudioBg3dModelAttachmentAdmission, calculateStudioBg3dPlacedModelBytes, StudioBg3dModelPlacementAdmissionError } from "./studio-bg3d-model-placement-admission";
import { admitAndCacheStudioBg3dModel, attachmentMatchesRecord, bindModelAttachment, withStudioGeneric3dWorkflowMetadata, disposeStudioBg3dModelCache, type StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import { isStudioBg3dPhysicsTransientPhase } from "./studio-bg3d-physics-ui";
import { createSceneGlbFixture, disposeSceneGlbFixtures } from "./studio-bg3d-scene-glb.test-fixture";
import { createDefaultStudioBg3dSceneDocument, STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS, STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES, type StudioBg3dModelAttachment, type StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";
import type { StudioBg3dEditorHostBag } from "./studio-bg3d-editor-host-bag";
import { hydrateStudioBg3dDocumentToRuntime, tryAdaptStudioBg3dRuntimeToDocument } from "./studio-bg3d-scene-runtime";

const storage = vi.hoisted(
  (): { authority: StudioBg3dLibrariesAuthority | null } => ({ authority: null }),
);
vi.mock("./studio-bg3d-libraries-sqlite-opfs-authority", async (importOriginal) => ({
  ...await importOriginal<typeof import("./studio-bg3d-libraries-sqlite-opfs-authority")>(),
  getStudioBg3dLibrariesAuthority: () => {
    if (!storage.authority) throw new Error("실제 시험 저장소가 필요합니다.");
    return storage.authority;
  },
}));
vi.mock("./studio-bg3d-editor-runtime-bindings", async () => ({
  ...await import("./studio-bg3d-model-material-variant"),
}));

const databases: StudioLocalDatabase[] = [];
const caches: Map<string, StudioBg3dModelRootCacheEntry>[] = [];

beforeEach(() => {
  resetStudioBg3dBundleThemePacksCache();
  vi.stubGlobal("Worker", StudioBg3dValidationWorkerTestFixture);
});
afterEach(async () => {
  const cleanup = [
    ...caches.splice(0).map((cache) => () => disposeStudioBg3dModelCache(cache)),
    () => disposeSceneGlbFixtures(),
    () => disposeSharedStudioBg3dValidationWorker(),
    ...databases.splice(0).map((database) => () => database.close()),
  ];
  try {
    const results = await Promise.allSettled(cleanup.map((task) => Promise.resolve().then(task)));
    const failures = results.filter((result) => result.status === "rejected");
    if (failures.length > 0) {
      throw new AggregateError(failures.map((result) => result.reason), "시험 자원 정리에 실패했습니다.");
    }
  } finally {
    storage.authority = null;
    resetStudioBg3dBundleThemePacksCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

async function storedTemplateFixture() {
  const geometry = await createSceneGlbFixture();
  if (!geometry.record) throw new Error("실제 도형을 내보낸 GLB가 필요합니다.");
  const database = await openStudioLocalDatabase({
    vfs: "memory",
    memoryFilename: "template-local-" + crypto.randomUUID() + ".sqlite3",
  });
  databases.push(database);
  const assets = createStudioOpfsAssetStore({ fs: createStudioOpfsMemoryFileSystem(), now: () => 1_000 });
  let tail: Promise<unknown> = Promise.resolve();
  const authority = createStudioBg3dLibrariesAuthority({
    acquireDatabase: async () => database,
    acquireAssetStore: async () => assets,
    allowNonDurableAssetStoreForTests: true,
    now: () => 1_000,
    runExclusive: <T>(task: () => Promise<T>) => {
      const result = tail.then(task, task);
      tail = result.catch(() => undefined);
      return result;
    },
  });
  storage.authority = authority;
  const [imported] = await importVerifiedBg3dModelsAtomicallyV12([{
    file: new File([geometry.record.blob], "template-local.glb", { type: "model/gltf-binary" }),
    rights: geometry.record.rights,
    ingress: { kind: "user-file", modelFileExport: "allowed" },
  }], { authority, executionBackend: "direct", now: 1_000 });
  if (!imported) throw new Error("원자적으로 저장한 모델이 필요합니다.");
  const local = await getStoredBg3dModelV12(imported.id, { authority });
  if (!local) throw new Error("SQLite manifest와 CAS에서 다시 읽은 모델이 필요합니다.");
  const attachment = createStudioBg3dModelAttachment(local);
  const model = createBgCustomModelInstance(local.id, 0);
  const destination = createDefaultStudioBg3dSceneDocument();
  const adapted = tryAdaptStudioBg3dRuntimeToDocument({
    primitives: [],
    customModels: [model],
    baseDocument: destination,
    attachmentByStorageModelId: new Map([[local.id, attachment]]),
  });
  if (!adapted.ok) throw new Error("손실 없는 정본 템플릿이 필요합니다.");
  const entry: Bg3dTemplateLibraryEntry = {
    id: "template-local-regression",
    name: "로컬 원본 복원 회귀",
    createdAt: 1_000,
    document: adapted.value.document,
    commercialUse: attachment.rights.commercialUse,
  };
  return { geometry, local, attachment, model, destination, entry };
}

function rawThemePacks(record: Bg3dVerifiedStoredRecord, assetId: string) {
  return {
    schema: "toonstudio.bg3d-bundle-theme-packs.v1",
    version: 1,
    inServiceOnly: true,
    downloadable: false,
    rights: { holder: "시험 권리자", inServiceOnly: true, downloadable: false },
    assetRoot: "/assets/studio/bundle-v2/",
    themes: [{ id: "city", label: "도시" }],
    packs: [{
      catalogIds: ["cbv1-001-test"],
      title: "동일 해시 번들",
      creator: "시험 제작자",
      theme: "city",
      category: "environment",
      ingestPackIds: ["test-pack"],
      placeable: 1,
      twinCovered: 0,
      deferred: { fbx: 0, gltf: 0, blend: 0, overBudget: {} },
      rights: {
        serve: "allow",
        status: "licensed",
        commercialUse: true,
        attributionRequired: false,
        licenseName: "동일 해시 번들 시험 사용권",
      },
      note: null,
    }],
    assets: [{
      id: assetId,
      pack: 0,
      path: "test-pack/scene.glb",
      bytes: record.byteSize,
      sha256: record.contentHash.slice("sha256:".length),
      tris: record.validatorMetrics.triangles,
    }],
    presets: [],
    crowdPacks: [],
    pendingPacks: [],
    totals: { packs: 1, placeableAssets: 1, presets: 0, crowdGlbAssets: 0, deferredAssets: 0 },
  };
}

interface TemplateHost extends Record<string, unknown> {
  addCustomModelToScene?: (id: string) => Promise<boolean>;
  commitCustomModelPlacement?: (target?: StudioBg3dPlacementPointerTarget) => void;
  moveCustomModelPlacement?: (target: StudioBg3dPlacementPointerTarget, shiftKey: boolean) => void;
  applyUserTemplate?: (entry: Bg3dTemplateLibraryEntry, mode?: "verified-scene") => Promise<boolean>;
}
function templateHost(value: Awaited<ReturnType<typeof storedTemplateFixture>>) {
  const current: {
    primitives: BgPrimitive[];
    customModels: BgCustomModelInstance[];
    document: StudioBg3dSceneDocument;
  } = { primitives: [], customModels: [], document: value.destination };
  const cache = new Map<string, StudioBg3dModelRootCacheEntry>();
  caches.push(cache);
  const pending = new Map<string, Promise<StudioBg3dModelRootCacheEntry>>();
  const attachments = new Map<string, StudioBg3dModelAttachment>();
  const reverse = new Map<string, string>();
  const replacement = vi.fn<(next: Pick<typeof current, "primitives" | "customModels">) => void>(
    (next) => { Object.assign(current, next); },
  );
  const setError = vi.fn<(message: string | null) => void>();
  const commitImmediateHistoryTransition = vi.fn<StudioBg3dEditorHostBag["commitImmediateHistoryTransition"]>();
  const instantiate = vi.fn(instantiateBg3dTemplateDocument);
  const match = vi.fn(attachmentMatchesRecord);
  const admit = vi.fn(admitAndCacheStudioBg3dModel);
  const bind = vi.fn(bindModelAttachment);
  const hydrate = vi.fn(hydrateStudioBg3dDocumentToRuntime);
  const resolve = vi.fn(resolveBg3dModelHashV12);
  const pendingCamera = { current: null };
  const h: TemplateHost = {
    studioBg3dHistoryDocumentAtView,
    applyOrDeferStudioBg3dHistoryCamera,
    viewportApiRef: { current: null },
    pendingInitialCameraRef: pendingCamera,
    applyingTemplateId: null,
    isRestoringScene: false,
    isUploadingModel: false,
    captureInFlightRef: { current: false },
    commitImmediateHistoryTransition,
    physicsPhaseRef: { current: "idle" },
    isStudioBg3dPhysicsTransientPhase,
    modalAssetSessionRef: value.geometry.session,
    isModalAssetSessionCurrent: (session: StudioBg3dModalSession) =>
      studioBg3dModalOperationCoordinator.isCurrent(session),
    studioBg3dModalOperationCoordinator,
    StudioBg3dStaleModalOperationError,
    StudioBg3dThreeOperationError,
    StudioBg3dModelPlacementAdmissionError,
    materialBackend: "webgl",
    modelRenderer: null,
    isMaterialBackendCurrent: () => true,
    sceneBaseDocument: value.destination,
    physicsRuntimeSourceRef: { current },
    viewportHostRef: { current: null },
    modelRootCacheRef: { current: cache },
    modelLoadPendingRef: { current: pending },
    attachmentByStorageModelIdRef: { current: attachments },
    storageModelIdByAttachmentIdRef: { current: reverse },
    getStoredBg3dModelByHash: getStoredBg3dModelByHashV12,
    resolveBg3dModelHash: resolve,
    instantiateBg3dTemplateDocument: instantiate,
    attachmentMatchesRecord: match,
    admitAndCacheModel: admit,
    bindModelAttachment: bind,
    hydrateStudioBg3dDocumentToRuntime: hydrate,
    calculateStudioBg3dPlacedModelBytes,
    assertStudioBg3dModelAttachmentAdmission,
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_ATTACHMENTS,
    STUDIO_BG3D_SCENE_DOCUMENT_MAX_NODES,
    resolveDeviceQuality: (document: StudioBg3dSceneDocument) =>
      resolveStudioBg3dDeviceQuality({
        document,
        mode: "edit",
        preference: "desktop",
        signals: {
          cssWidth: 1600, cssHeight: 900, devicePixelRatio: 1,
          pointer: "fine", saveData: false, deviceMemoryGb: 8, hardwareConcurrency: 8,
        },
      }),
    generateId: () => crypto.randomUUID(),
    replaceCanonicalDocumentState: replacement,
    setSelectedIds: vi.fn<(ids: Set<string>) => void>(),
    setRefTick: vi.fn<(update: (previous: number) => number) => void>(),
    setApplyingTemplateId: vi.fn<(id: string | null) => void>(),
    setError,
  };
  attachStudioBg3dEditorPlacementHost(h as unknown as StudioBg3dEditorHostBag);
  return { h, current, cache, pending, pendingCamera, commitImmediateHistoryTransition, attachments, reverse, replacement, setError,
    instantiate, match, admit, bind, hydrate, resolve };
}

describe("실제 저장 모델을 사용하는 템플릿의 로컬 원본 복원", () => {
  function preparePlacement(host: ReturnType<typeof templateHost>) {
    const placementSessionRef: { current: StudioBg3dPlacementSessionState } = { current: createStudioBg3dPlacementSession() };
    const preview = vi.fn((asset: StudioBg3dPlacementPreviewAsset | null) => { host.h.placementPreviewAsset = asset; });
    Object.assign(host.h, {
      deletingModelId: null, canAdmitSceneNodes: () => true, getStoredBg3dModel: getStoredBg3dModelV12,
      createStudioBg3dModelAttachment, withStudioGeneric3dWorkflowMetadata,
      genericModelSourceFormats: new Map(), genericModelClassifications: host.h.genericModelClassifications ?? new Map(), mergeStudioGeneric3dWorkflowMaps,
      normalizeStudioGeneric3dSourceFormat, normalizeStudioGeneric3dClassification, parseStudioGeneric3dWorkflowMetadata,
      placementSessionRef, placementTokenSequenceRef: { current: 0 }, surfaceSnapArmedRef: { current: false },
      createStudioBg3dPlacementSession, transitionStudioBg3dPlacementSession, createBgCustomModelInstance,
      setGenericModelSourceFormats: vi.fn(), setPlacementSession: vi.fn(), setPlacementPreviewAsset: preview,
      setSurfaceSnapStatus: vi.fn(),
    });
    // 실제 편집기에서 미리보기 상태 갱신으로 새 호스트가 연결되는 순서다.
    const attach = () => attachStudioBg3dEditorPlacementHost(host.h as unknown as StudioBg3dEditorHostBag);
    attach();
    return {
      preview, placementSessionRef,
      move(target: StudioBg3dPlacementPointerTarget) { attach(); host.h.moveCustomModelPlacement?.(target, false); },
      confirm(target?: StudioBg3dPlacementPointerTarget) { attach(); host.h.commitCustomModelPlacement?.(target); },
    };
  }

  function bundledAsset(fileName: string) {
    const asset = [...STUDIO_BG3D_ENVIRONMENT_ASSETS, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE]
      .find(item => item.fileName === fileName);
    if (!asset) throw new Error(fileName + " 원본이 없습니다.");
    const bytes = readFileSync(new URL("../../../../public" + asset.url, import.meta.url));
    // 책상 GLB가 포함하는 텍스처는 브라우저의 비트맵 디코더만 대체한다.
    const readEmbedded = globalThis.fetch;
    vi.stubGlobal("self", globalThis);
    vi.stubGlobal("createImageBitmap", async () => ({ width: 1, height: 1, close: vi.fn() }));
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).startsWith("blob:")) return readEmbedded(url);
      expect(String(url)).toContain(asset.url);
      return new Response(Uint8Array.from(bytes));
    });
    return asset;
  }

  it.each([
    ["botanical_glasshouse.glb", "햇살 드는 유리온실"],
    ["study-desk-desktop.glb", "원목 서랍 책상"],
    ["study-desk-mobile.glb", "원목 서랍 책상"],
  ])("%s 미리보기와 배치에는 검수명을 쓰고 원본 파일명과 직접 붙인 이름은 유지한다", async (fileName, name) => {
    const host = templateHost(await storedTemplateFixture());
    const asset = bundledAsset(fileName);
    const { preview, confirm } = preparePlacement(host);
    expect(await host.h.addCustomModelToScene?.(asset.id), JSON.stringify(host.setError.mock.calls)).toBe(true);
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ modelId: asset.id, name }));
    confirm();
    expect(host.current.customModels[0]?.name).toBe(name + " 1");
    expect(host.attachments.get(asset.id)).toMatchObject({ source: "bundled", name: asset.fileName, hash: asset.sha256 });
    host.current.customModels[0].name = "어머니의 정원";
    expect(await host.h.addCustomModelToScene?.(asset.id)).toBe(true);
    confirm();
    expect(host.current.customModels.map(model => model.name)).toEqual(["어머니의 정원", name + " 1"]);
  });

  it.each(["desktop", "mobile"])("첫 책상과 구도를 한 번에 되돌리고 두 번째 책상은 기존 구도에 넣는다 (%s)", async tier => {
    const host = templateHost(await storedTemplateFixture());
    const asset = bundledAsset("study-desk-" + tier + ".glb");
    const initial = host.current.document;
    const document = {
      ...initial, output: { ...initial.output, exportAspectRatio: 9 / 16 },
      lighting: { ...initial.lighting, ambientIntensity: 0.72 },
    };
    host.current.document = document;
    const history: StudioBg3dHistoryCommandRefs = {
      historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null },
    };
    resetStudioBg3dCommandHistory(history, createStudioBg3dHistorySnapshot(host.current));
    const applyView = vi.fn(() => true);
    const readView = () => host.current.document.camera;
    const viewport = { applyView, readView, readFramingState: () => ({ view: readView(), viewportAspect: 948 / 722 }) };
    Object.assign(host.h, history, {
      operation: "insert", viewportApiRef: { current: viewport }, cutCopy: { previewAspectRatio: null },
    });
    const { confirm } = preparePlacement(host);
    expect(await host.h.addCustomModelToScene?.(asset.id)).toBe(true);
    expect(applyView).not.toHaveBeenCalled();
    confirm();
    const after = host.current.document;
    expect(after).toEqual({ ...document, camera: after.camera });
    expect(after.camera.fovDegrees).toBe(asset.camera.fovDegrees);
    // 복제 컷의 명시적 화면 맞춤이 원고의 좁은 비율보다 우선한다.
    expect(Math.hypot(...after.camera.position)).toBeLessThan(3);
    expect(applyView).toHaveBeenCalledWith(after.camera);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    const [, , , before, options] = host.commitImmediateHistoryTransition.mock.calls[0];
    if (!before) throw new Error("첫 배치 직전의 구도가 필요합니다.");
    expect(options).toMatchObject({
      commandId: "studio.bg3d.model.place", preserveBeforeCamera: true,
    });
    const receipt = commitStudioBg3dHistoryTransition(history, { before, after: createStudioBg3dHistorySnapshot(host.current) });
    expect(receipt.pendingCommit).toBeNull();
    expect(stepStudioBg3dCommandHistory(history, "undo")).toMatchObject({
      status: "applied", state: { customModels: [], document: { camera: document.camera } },
    });
    expect(stepStudioBg3dCommandHistory(history, "redo")).toMatchObject({
      status: "applied", state: { customModels: host.current.customModels, document: { camera: after.camera } },
    });
    expect(await host.h.addCustomModelToScene?.(asset.id)).toBe(true);
    confirm();
    expect(host.current.customModels).toHaveLength(2);
    expect(host.current.document).toBe(after);
    expect(applyView).toHaveBeenCalledOnce();
  });

  it.each(["정면", "측면", "인물 둘", "인물 준비 중", "인물 로딩 실패", "선택 변경", "목표점이 비어 있음", "원고 다시 열기", "직접 이동", "바닥 탭", "표면 탭"])(
    "책상 미리보기에서만 인물을 피하고 구도와 직접 지정한 접지점을 유지한다 (%s)", async scenario => {
      const value = await storedTemplateFixture();
      const host = templateHost(value);
      const side = scenario === "측면";
      const desk = bundledAsset(side ? "study-desk-mobile.glb" : "study-desk-desktop.glb");
      const document = host.current.document;
      const z = scenario === "목표점이 비어 있음" ? -1 : -3;
      const view = { ...document.camera, position: side ? [6, 0.9, z] : [2, 0.9, z + 4], target: [2, 0.9, z] };
      const applyView = vi.fn(() => true);
      const geometry = new BoxGeometry(0.6, 1.7, 0.44);
      const material = new MeshBasicMaterial();
      const groups = new Map<string, Group>();
      for (const x of scenario === "인물 둘" ? [2, 3] : [2]) {
        const actor = createBgCustomModelInstance(value.model.modelId, groups.size);
        actor.position = [x, 0, -3];
        actor.locked = true;
        const body = new Mesh(geometry, material);
        body.position.y = 0.85;
        const group = new Group().add(body);
        group.position.set(...actor.position);
        groups.set(actor.id, group);
        host.current.customModels.push(actor);
      }
      const before = structuredClone(host.current.customModels);
      host.attachments.set(value.local.id, value.attachment);
      host.reverse.set(value.attachment.id, value.local.id);
      Object.assign(host.h, {
        operation: "insert", initialScene: scenario === "원고 다시 열기" ? document : undefined,
        genericModelClassifications: new Map([[value.local.id, "character"]]),
        readyCloneIds: scenario === "인물 준비 중" ? new Set() : new Set(groups.keys()),
        failedCloneIds: scenario === "인물 로딩 실패" ? new Set(groups.keys()) : new Set(),
        primitiveObjectsRef: { current: groups },
        viewportApiRef: { current: { readView: () => view, applyView } },
      });
      try {
        const { preview, placementSessionRef, move, confirm } = preparePlacement(host);
        const selectedIdsRef = { current: new Set<string>() };
        host.h.selectedIdsRef = selectedIdsRef;
        const pending = host.h.addCustomModelToScene?.(desk.id);
        if (scenario === "선택 변경") selectedIdsRef.current = new Set(groups.keys());
        if (scenario === "인물 준비 중" || scenario === "인물 로딩 실패" || scenario === "선택 변경") {
          expect(await pending).toBe(false);
          expect(preview).not.toHaveBeenCalled();
          expect(placementSessionRef.current.phase).toBe("idle");
          expect(host.h.setSelectedIds).not.toHaveBeenCalled();
          expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
          expect(host.current.customModels).toEqual(before);
          return;
        }
        expect(await pending, JSON.stringify(host.setError.mock.calls)).toBe(true);
        const session = placementSessionRef.current, asset = preview.mock.calls[0][0];
        if (session.phase !== "preview" || !asset) throw new Error("책상 미리보기가 필요합니다.");
        expect(host.current.customModels).toEqual(before);
        expect(host.commitImmediateHistoryTransition).not.toHaveBeenCalled();
        const [x, y, depth] = session.placement.worldPosition;
        expect(y).toBe(0);
        expect(session.placement.yawDegrees).toBe(0);
        if (scenario === "목표점이 비어 있음" || scenario === "원고 다시 열기") {
          expect([x, depth]).toEqual([2, z]);
        } else if (side) {
          expect(x).toBe(2);
          expect(-3 - depth - asset.size[2] / 2).toBeGreaterThanOrEqual(0.22 + 0.08);
        } else {
          expect(depth).toBe(-3);
          const distance = scenario === "인물 둘" ? 2 - x : x - 2;
          expect(distance - asset.size[0] / 2).toBeGreaterThanOrEqual(0.3 + 0.08);
          expect(distance - asset.size[0] / 2).toBeLessThan(0.4);
        }
        if (scenario === "직접 이동") move({ floorPoint: [2.1, -3] });
        if (scenario === "바닥 탭") confirm({ floorPoint: [2, -3] });
        else if (scenario === "표면 탭") confirm({ surfaceHit: { point: [2, 0.75, -3], normal: [0, 1, 0] } });
        else confirm();
        expect(host.current.customModels.slice(0, before.length)).toEqual(before);
        const placed = host.current.customModels[before.length];
        const contact = placed.position.map((p, i) => p + asset.localInsertionPoint[i]);
        const expected = scenario === "직접 이동" ? [2.1, 0.01, -3] : scenario === "바닥 탭" ? [2, 0.01, -3]
          : scenario === "표면 탭" ? [2, 0.76, -3] : [x, 0.01, depth];
        expected.forEach((coordinate, i) => expect(contact[i]).toBeCloseTo(coordinate, 6));
        expect(host.current.document).toBe(document);
        expect(applyView).not.toHaveBeenCalled();
        expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
        expect(host.commitImmediateHistoryTransition.mock.calls[0][4]).toMatchObject({ preserveBeforeCamera: false });
      } finally {
        geometry.dispose();
        material.dispose();
      }
    },
  );

  it("같은 파일의 보관함 ID로 다시 배치할 때 임시 ID의 첨부와 렌더 캐시를 끝까지 공유한다", async () => {
    const value = await storedTemplateFixture();
    const host = templateHost(value);
    const temporary = await prepareVerifiedBg3dModelRecord({
      file: new File([value.local.blob], "임시.glb", { type: value.local.mime }),
      rights: value.local.rights,
      ingress: { kind: "user-file", modelFileExport: "allowed" },
    }, { executionBackend: "direct" });
    expect(temporary.id).not.toBe(value.local.id);
    const attachment = createStudioBg3dModelAttachment(temporary);
    rememberSessionModelSource(attachment, temporary, { profile: "desktop", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES });
    host.attachments.set(temporary.id, attachment);
    host.reverse.set(attachment.id, temporary.id);
    host.current.customModels = [createBgCustomModelInstance(temporary.id, 0)];
    const { preview, confirm } = preparePlacement(host);
    expect(await host.h.addCustomModelToScene?.(value.local.id), JSON.stringify(host.setError.mock.calls)).toBe(true);
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ modelId: temporary.id, name: temporary.name }));
    expect(host.admit).toHaveBeenCalledWith(expect.objectContaining({ record: temporary, cumulativeUsedBytes: 0 }));
    expect(host.cache.has(studioBg3dModelCacheKey(temporary.id, "webgl"))).toBe(true);
    expect(host.cache.has(studioBg3dModelCacheKey(value.local.id, "webgl"))).toBe(false);
    confirm();
    expect(host.current.customModels.map(model => model.modelId)).toEqual([temporary.id, temporary.id]);
    expect(host.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(host.attachments.size).toBe(1);
    expect(host.attachments.get(temporary.id)).toBe(attachment);
    expect(host.reverse).toEqual(new Map([[attachment.id, temporary.id]]));
    expect(readSessionModelSource(attachment, temporary.id)).toBe(temporary);
    expect(hasTemporaryStudioModels(host.current.customModels, host.attachments)).toBe(false);
    expect(sessionUsesStudioModelStorage(value.local.id, host.attachments, host.current.customModels, [])).toBe(true);
    const saved = tryAdaptStudioBg3dRuntimeToDocument({
      primitives: [], customModels: host.current.customModels, baseDocument: host.current.document,
      attachmentByStorageModelId: host.attachments,
    });
    if (!saved.ok) throw saved.error;
    expect(saved.value.diagnostics).toEqual([]);
    expect(saved.value.document.attachments).toHaveLength(1);
  });

  it.each(["같은 첨부 ID", "새 첨부 ID"])("%s로 다시 배치할 때 기존 시점과 기기 첨부를 유지한다", async (sameId) => {
    const value = await storedTemplateFixture();
    const host = templateHost(value);
    const apply = host.h.applyUserTemplate;
    if (!apply) throw new Error("템플릿 적용 호스트가 필요합니다.");
    const templateCamera = { ...value.entry.document.camera, fovDegrees: 41 };
    const entry = { ...value.entry, document: { ...value.entry.document, camera: templateCamera } };
    expect(await apply(entry, "verified-scene"), JSON.stringify(host.setError.mock.calls)).toBe(true);
    expect(host.commitImmediateHistoryTransition).toHaveBeenLastCalledWith(expect.anything(), expect.anything(),
      expect.objectContaining({ camera: templateCamera }), expect.objectContaining({ document: expect.objectContaining({ camera: value.destination.camera }) }),
      expect.objectContaining({ preserveBeforeCamera: true }));
    expect(host.current.document.camera).toEqual(templateCamera);
    expect(host.pendingCamera.current).toEqual(templateCamera);

    const originalNode = host.current.customModels[0];
    expect(originalNode).toBeDefined();
    const existing = { ...value.attachment, generic3dWorkflow: { sourceFormat: "glb", version: 1 } as const };
    host.attachments.set(value.local.id, existing);
    const originalCamera = { ...templateCamera, fovDegrees: 64 };
    host.current.document = { ...host.current.document, camera: originalCamera, attachments: [existing] };
    const incoming = { ...value.attachment, id: sameId === "같은 첨부 ID" ? existing.id : "another-attachment" };
    const incomingScene = { ...entry.document, attachments: [incoming],
      nodes: entry.document.nodes.map(node => node.kind === "model" ? { ...node, attachmentId: incoming.id } : node) };

    expect(await apply({ ...entry, document: incomingScene }, "verified-scene"), JSON.stringify(host.setError.mock.calls)).toBe(true);
    expect(host.current.document.camera).toEqual(originalCamera);
    expect(host.current.customModels).toHaveLength(2);
    expect(host.current.customModels[0]).toEqual(originalNode);
    expect(host.current.customModels[1]?.id).not.toBe(originalNode?.id);
    expect(host.current.customModels.map(model => model.modelId)).toEqual([value.local.id, value.local.id]);
    expect([...host.attachments.values()]).toEqual([existing]);
    expect([...host.reverse.entries()]).toEqual([[existing.id, value.local.id]]);
  });

  it("같은 해시의 번들 GLB가 503이어도 SQLite/CAS의 로컬 원본을 적용한다", async () => {
    const value = await storedTemplateFixture();
    const host = templateHost(value);
    const assetId = "cbv1-ingest-template-" + crypto.randomUUID();
    const raw = rawThemePacks(value.local, assetId);
    bindConsumerReleaseFixture(() => raw);
    const fetcher = vi.fn<typeof fetch>(async (input) => isConsumerCatalogUrl(String(input))
      ? consumerReleaseFixture(raw).catalogResponse()
      : new Response("", { status: 503 }));
    vi.stubGlobal("fetch", fetcher);
    await loadStudioBg3dBundleThemePacks();
    expect(findStudioBg3dBundleAssetByHash(value.local.contentHash)).toMatchObject({
      id: assetId,
      bytes: value.local.byteSize,
    });
    expect(value.attachment.source).toBe("local-library");
    expect(value.local.rights.attributionRequired).toBe(true);
    expect(value.local.validatorMetrics.triangles).toBeGreaterThan(0);
    expect(host.cache.size).toBe(0);
    fetcher.mockClear();
    const apply = host.h.applyUserTemplate;
    if (!apply) throw new Error("실제 템플릿 적용 호스트가 필요합니다.");
    await apply(value.entry);
    expect(host.replacement, JSON.stringify({
      errors: host.setError.mock.calls,
      requests: fetcher.mock.calls.map(([input]) => String(input)),
    })).toHaveBeenCalledOnce();
    expect(host.resolve).toHaveBeenCalledWith(value.local.contentHash, {
      source: "local-library",
      signal: expect.any(AbortSignal),
    });
    expect(host.instantiate).toHaveBeenCalledOnce();
    expect(host.match).toHaveReturnedWith(true);
    expect(host.admit).toHaveBeenCalledOnce();
    expect(host.bind).toHaveReturnedWith(true);
    expect(host.hydrate).toHaveReturnedWith(expect.objectContaining({
      ok: true,
      diagnostics: [],
      counts: expect.objectContaining({
        emittedPrimitives: 0, emittedCustomModels: 1,
        droppedPrimitives: 0, droppedCustomModels: 0,
      }),
    }));
    expect(host.current.customModels).toHaveLength(1);
    expect(host.current.customModels[0]?.modelId).toBe(value.local.id);
    expect(host.current.customModels[0]?.id).not.toBe(value.model.id);
    expect(host.attachments.get(value.local.id)).toEqual(value.attachment);
    expect(host.reverse.get(value.attachment.id)).toBe(value.local.id);
    expect(host.cache.get(studioBg3dModelCacheKey(value.local.id, "webgl"))?.record.rights)
      .toEqual(value.local.rights);
    expect(host.pending.size).toBe(0);
    expect(host.setError).toHaveBeenLastCalledWith(null);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
