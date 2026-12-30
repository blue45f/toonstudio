import { beforeEach, describe, expect, it, vi } from "vitest";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";

import { createStudioBg3dModelImportActions, type StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { studioBg3dSkpImportSession } from "./studio-bg3d-skp-import-session";
import { createSkpReportFixture } from "./studio-bg3d-skp.test-fixture";

import type { StudioBg3dSkpImportOptions } from "./studio-bg3d-skp-import";
import type { StudioBg3dCanonicalDocumentMutation } from "./useStudioBg3dCanonicalDocumentState";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";

// .skp 가져오기가 에디터 액션에서 결과 화면·자산 메타데이터와 이어지는 배선만 확인한다.
// 변환·검증·장면 배치 자체는 각자의 테스트가 다루므로 여기서는 경계를 가짜로 둔다.

const runtime = vi.hoisted(() => {
  class FakeImportError extends Error {
    constructor(readonly code: string, message = code) {
      super(message);
    }
  }
  return {
    FakeImportError,
    plan: vi.fn(),
    convert: vi.fn(),
    importVerified: vi.fn(),
    getStored: vi.fn(),
    list: vi.fn(),
    runScene: vi.fn(),
    commit: vi.fn(),
    persist: vi.fn(),
    createAttachment: vi.fn(),
    admit: vi.fn(),
  };
});

vi.mock("./studio-bg3d-model-import", () => ({
  StudioBg3dModelImportError: runtime.FakeImportError,
  planStudioBg3dModelImports: runtime.plan,
  convertStudioBg3dModelFilesToGlb: runtime.convert,
}));
vi.mock("./studio-bg3d-model-library-loader", () => ({
  createStudioBg3dModelAttachment: runtime.createAttachment,
  deleteStoredBg3dModelV12: vi.fn(),
  getStoredBg3dModelV12: runtime.getStored,
  importVerifiedBg3dModelsAtomicallyV12: runtime.importVerified,
  listBg3dModelLibraryEntriesV12: runtime.list,
}));
vi.mock("./studio-bg3d-modal-operation-coordinator", () => ({
  StudioBg3dStaleModalOperationError: class extends Error {},
  studioBg3dModalOperationCoordinator: { runSceneMutation: runtime.runScene, commitIfCurrent: runtime.commit },
}));
vi.mock("./studio-bg3d-session-glb-policy", () => ({
  deriveStudioBg3dSessionGlbValidationPolicy: () => ({ profile: "desktop", budgets: {} }),
}));
vi.mock("./studio-bg3d-model-placement-admission", () => ({
  StudioBg3dModelPlacementAdmissionError: class extends Error {},
  assertStudioBg3dModelAttachmentAdmission: vi.fn(),
  calculateStudioBg3dPlacedModelBytes: () => 0,
}));
vi.mock("./studio-bg3d-model-runtime-admission", async importOriginal => ({
  ...await importOriginal<typeof import("./studio-bg3d-model-runtime-admission")>(),
  admitAndCacheStudioBg3dModel: runtime.admit,
  withStudioGeneric3dWorkflowMetadata: (attachment: unknown) => attachment,
}));
vi.mock("./studio-bg3d-skp-asset-metadata", () => ({
  persistStudioBg3dSkpAssetMetadata: runtime.persist,
}));

const HASH = `sha256:${"f".repeat(64)}`;
const RIGHTS = { status: "owned", commercialUse: true, attributionRequired: false } as const;

function storedRecord(id: string) {
  return {
    id,
    name: "방",
    mime: "model/gltf-binary",
    contentHash: HASH,
    byteSize: 2_000,
    validatorMetrics: { triangles: 80, textures: 0 },
    rights: RIGHTS,
  };
}

function attachmentFor(record: ReturnType<typeof storedRecord>) {
  return {
    id: "attachment-" + record.id, hash: record.contentHash, byteSize: record.byteSize,
    mime: record.mime, source: "local", rights: record.rights,
  };
}

function harness() {
  const initialModels: BgCustomModelInstance[] = [];
  const context = {
    attachmentByStorageModelIdRef: { current: new Map() },
    storageModelIdByAttachmentIdRef: { current: new Map() },
    modelRootCacheRef: { current: new Map() },
    modelLoadPendingRef: { current: new Map() },
    physicsRuntimeSourceRef: {
      current: {
        primitives: [],
        customModels: initialModels,
        document: { budgets: { complexity: { maxNodes: 1_000, maxModelBytes: 1e9 } } },
      },
    },
    modalAssetSessionRef: { current: { id: "session" } },
    captureInFlightRef: { current: false },
    modelImportAbortRef: { current: null as AbortController | null },
    sceneRestoreAbortRef: { current: null as AbortController | null },
    placementSessionRef: { current: { phase: "idle" } },
    destructiveMutationGuardRef: { current: { begin: vi.fn(), finish: vi.fn() } },
    deviceQuality: { profile: "desktop" },
    genericModelClassifications: new Map(),
    isRestoringScene: false,
    modelRenderer: null,
    sceneBaseDocument: {},
    invalidateModelThumbnailCaptures: vi.fn(() => null),
    isModalAssetSessionCurrent: vi.fn(() => true),
    canAdmitSceneNodes: vi.fn(() => true),
    cancelCustomModelPlacement: vi.fn(),
    commitSceneEntityRemoval: vi.fn(),
    startModelThumbnailCaptureBatch: vi.fn(),
    commitImmediateHistoryTransition: vi.fn(),
    replaceCanonicalDocumentState: vi.fn(),
    setDeletingModelId: vi.fn(),
    setError: vi.fn(),
    setGenericModelClassifications: vi.fn(),
    setGenericModelSourceFormats: vi.fn(),
    setIsUploadingModel: vi.fn(),
    setModelImportProgress: vi.fn(),
    setModelLibrary: vi.fn(),
    setModelLibraryStatus: vi.fn(),
    setRefTick: vi.fn(),
    setSelectedIds: vi.fn(),
    setCustomModels: vi.fn(),
  };
  // 정본 setter가 동기 live ref도 게시한다. 실제 React 상태·revision은 통합 회귀가 검사한다.
  context.replaceCanonicalDocumentState.mockImplementation((mutation: StudioBg3dCanonicalDocumentMutation) => {
    if (mutation.customModels) context.physicsRuntimeSourceRef.current.customModels = [...mutation.customModels];
  });
  return {
    context,
    actions: () => createStudioBg3dModelImportActions(context as unknown as StudioBg3dModelImportActionsContext),
  };
}

function planOf(...items: readonly { format: string; primaryPath: string }[]) {
  return { items, resources: new Map(), ignoredFiles: [], totalBytes: 0 };
}

function file(name: string): File {
  return new File([new Uint8Array([1])], name);
}

beforeEach(() => {
  vi.resetAllMocks();
  studioBg3dSkpImportSession.clearResults();
  studioBg3dSkpImportSession.setActivity(null);
  runtime.list.mockResolvedValue([]);
  runtime.persist.mockResolvedValue("saved");
  runtime.createAttachment.mockImplementation(async (record: ReturnType<typeof storedRecord>) => attachmentFor(record));
  runtime.admit.mockImplementation(async () => {
    const root = new Group();
    root.add(new Mesh(new BoxGeometry(20, 12, 8), new MeshBasicMaterial()));
    root.scale.setScalar(0.1);
    return { root, normalizationScale: 0.1 };
  });
  runtime.importVerified.mockResolvedValue([{ id: "model-1", contentHash: HASH, byteSize: 2_000 }]);
  runtime.getStored.mockImplementation(async (id: string) => storedRecord(id));
  runtime.runScene.mockImplementation(async (_session: unknown, work: (lease: unknown) => Promise<unknown>, commit: (value: unknown) => void) => {
    commit(await work({ signal: new AbortController().signal, throwIfRevoked: () => undefined, isCurrent: () => true }));
    return { status: "committed" };
  });
  runtime.commit.mockImplementation((_session: unknown, commit: () => void) => {
    commit();
    return true;
  });
  runtime.convert.mockResolvedValue([new Blob([new Uint8Array([1])])]);
});

describe("importModelFiles with a SketchUp file", () => {
  it("gives the pipeline the skp options, then publishes the report and records it once the model is placed", async () => {
    const h = harness();
    runtime.plan.mockReturnValue(planOf({ format: "skp", primaryPath: "set/room.skp" }));
    runtime.convert.mockImplementation(async (_files: unknown, options: { skp?: StudioBg3dSkpImportOptions }) => {
      options.skp?.onStage?.({
        sourcePath: "set/room.skp",
        sourceName: "room.skp",
        progress: { stage: "building-scene", fraction: null, execution: "worker" },
      });
      options.skp?.onReport?.({ sourcePath: "set/room.skp", sourceName: "room.skp", report: createSkpReportFixture() });
      return [new Blob([new Uint8Array([1])])];
    });

    const committed = await h.actions().importModelFiles([file("room.skp")], RIGHTS);

    expect(committed).toBe(true);
    expect(h.context.setError).toHaveBeenCalledTimes(1);
    expect(h.context.setError).toHaveBeenCalledWith(null);
    expect(runtime.persist).toHaveBeenCalledTimes(1);
    expect(runtime.persist.mock.calls[0]?.[0]).toMatchObject({
      sourcePath: "set/room.skp",
      name: "방",
      contentHash: HASH,
      triangles: 80,
      rights: RIGHTS,
    });
    expect(studioBg3dSkpImportSession.getSnapshot().results).toMatchObject([
      { sourceName: "room.skp", status: "imported", reason: null, metadata: "saved" },
    ]);
    expect(studioBg3dSkpImportSession.getSnapshot().activity).toBeNull();
  });

  it("shows the converted report as not imported, with the reason, when the model cannot be admitted", async () => {
    const h = harness();
    runtime.plan.mockReturnValue(planOf({ format: "skp", primaryPath: "room.skp" }));
    runtime.convert.mockImplementation(async (_files: unknown, options: { skp?: StudioBg3dSkpImportOptions }) => {
      options.skp?.onReport?.({ sourcePath: "room.skp", sourceName: "room.skp", report: createSkpReportFixture() });
      throw new runtime.FakeImportError("triangle-budget-exceeded", "삼각형 예산을 넘었습니다.");
    });

    const committed = await h.actions().importModelFiles([file("room.skp")], RIGHTS);

    expect(committed).toBe(false);
    expect(h.context.setError).toHaveBeenLastCalledWith("삼각형 예산을 넘었습니다.");
    expect(runtime.persist).not.toHaveBeenCalled();
    expect(studioBg3dSkpImportSession.getSnapshot().results).toMatchObject([
      { sourceName: "room.skp", status: "not-imported", reason: "삼각형 예산을 넘었습니다.", metadata: "skipped" },
    ]);
  });

  it("shows the converter's own refusal as the import error and leaves no result card", async () => {
    const h = harness();
    runtime.plan.mockReturnValue(planOf({ format: "skp", primaryPath: "room.skp" }));
    runtime.convert.mockRejectedValue(new runtime.FakeImportError("skp-timeout", "SKP 변환이 제한 시간을 넘겼습니다."));

    await h.actions().importModelFiles([file("room.skp")], RIGHTS);

    expect(h.context.setError).toHaveBeenLastCalledWith("SKP 변환이 제한 시간을 넘겼습니다.");
    expect(studioBg3dSkpImportSession.getSnapshot().results).toEqual([]);
    expect(studioBg3dSkpImportSession.getSnapshot().activity).toBeNull();
  });

  it("records only the .skp files of a mixed selection, matched by their position in the plan", async () => {
    const h = harness();
    runtime.plan.mockReturnValue(planOf(
      { format: "glb", primaryPath: "prop.glb" },
      { format: "skp", primaryPath: "room.skp" },
    ));
    runtime.convert.mockImplementation(async (_files: unknown, options: { skp?: StudioBg3dSkpImportOptions }) => {
      options.skp?.onReport?.({ sourcePath: "room.skp", sourceName: "room.skp", report: createSkpReportFixture() });
      return [new Blob([new Uint8Array([1])]), new Blob([new Uint8Array([2])])];
    });
    runtime.importVerified.mockResolvedValue([
      { id: "glb-model", contentHash: `sha256:${"1".repeat(64)}`, byteSize: 10 },
      { id: "skp-model", contentHash: HASH, byteSize: 2_000 },
    ]);
    runtime.getStored.mockImplementation(async (id: string) => ({
      ...storedRecord(id),
      name: id === "skp-model" ? "방" : "소품",
      contentHash: id === "skp-model" ? HASH : `sha256:${"1".repeat(64)}`,
      byteSize: id === "skp-model" ? 2_000 : 10,
    }));

    await h.actions().importModelFiles([file("prop.glb"), file("room.skp")], RIGHTS);

    expect(runtime.persist).toHaveBeenCalledTimes(1);
    expect(runtime.persist.mock.calls[0]?.[0]).toMatchObject({ sourcePath: "room.skp", name: "방", contentHash: HASH });
    expect(studioBg3dSkpImportSession.getSnapshot().results).toHaveLength(1);
  });

  it("links only the placed .skp to a component group derived from its hash, and leaves other formats alone", async () => {
    const h = harness();
    runtime.plan.mockReturnValue(planOf(
      { format: "glb", primaryPath: "prop.glb" },
      { format: "skp", primaryPath: "room.skp" },
    ));
    runtime.convert.mockImplementation(async (_files: unknown, options: { skp?: StudioBg3dSkpImportOptions }) => {
      options.skp?.onReport?.({ sourcePath: "room.skp", sourceName: "room.skp", report: createSkpReportFixture() });
      return [new Blob([new Uint8Array([1])]), new Blob([new Uint8Array([2])])];
    });
    runtime.importVerified.mockResolvedValue([
      { id: "glb-model", contentHash: `sha256:${"1".repeat(64)}`, byteSize: 10 },
      { id: "skp-model", contentHash: HASH, byteSize: 2_000 },
    ]);
    runtime.getStored.mockImplementation(async (id: string) => ({
      ...storedRecord(id),
      name: id === "skp-model" ? "방" : "소품",
      contentHash: id === "skp-model" ? HASH : `sha256:${"1".repeat(64)}`,
      byteSize: id === "skp-model" ? 2_000 : 10,
    }));

    await h.actions().importModelFiles([file("prop.glb"), file("room.skp")], RIGHTS);

    expect(h.context.replaceCanonicalDocumentState).toHaveBeenCalledTimes(1);
    const placed: readonly { modelId: string; scale: readonly number[]; componentRef?: { id: string; name: string } }[] =
      h.context.replaceCanonicalDocumentState.mock.calls[0]?.[0]?.customModels ?? [];
    expect(placed.map((instance) => instance.modelId)).toEqual(["glb-model", "skp-model"]);
    expect(placed[0]).not.toHaveProperty("componentRef");
    expect(placed[0]?.scale).toEqual([1, 1, 1]);
    expect(placed[1]?.scale).toEqual([10, 10, 10]);
    expect(h.context.attachmentByStorageModelIdRef.current.get("skp-model")?.metricPolicy).toBe("authored-metres");
    expect(placed[1]?.componentRef).toEqual({ id: `skp-${"f".repeat(16)}`, name: "방" });
  });

  it.each([undefined, 0.74])("원고 소품 GLB를 다시 가져올 때 지정한 높이 %s가 있으면 우선한다", async heightMeters => {
    const h = harness();
    const input = file("button.glb");
    runtime.plan.mockReturnValue({ ...planOf(), items: [{ primary: input, format: "glb", primaryPath: input.name }] });
    const mesh = new Mesh(new BoxGeometry(0.4, 0.2, 0.1).translate(0, 0.1, 0), new MeshBasicMaterial());
    const root = new Group().add(mesh);
    root.userData.toonstudioArtworkProp = { version: 1, metricPolicy: "authored-metres", heightMetres: 0.2 };
    root.scale.setScalar(5);
    runtime.admit.mockResolvedValue({ root, normalizationScale: 5, joints: [] });
    const requested = heightMeters === undefined ? undefined
      : [{ classification: "prop", heightMeters, position: [2, 0.8, -1], rotationYRadians: 0.45 }] as const;
    expect(await h.actions().importModelFiles([input], RIGHTS, undefined, undefined, requested)).toBe(true);
    const placed = h.context.physicsRuntimeSourceRef.current.customModels[0];
    expect(placed?.scale[1]).toBeCloseTo(heightMeters ?? 0.2, 6);
    expect(placed?.position).toEqual(heightMeters ? [2, expect.closeTo(0.8, 6), -1] : [0, 0, 0]);
    expect(placed?.rotation[1]).toBeCloseTo(heightMeters ? 0.45 : 0);
    expect(h.context.attachmentByStorageModelIdRef.current.get("model-1")?.metricPolicy).toBe("authored-metres");
    expect(h.context.commitImmediateHistoryTransition).toHaveBeenCalledOnce();
    expect(root.scale.toArray()).toEqual([5, 5, 5]);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it("추천 가구의 좌표에만 원본 미터 치수와 바닥 접점을 기록한다", async () => {
    const h = harness();
    runtime.plan.mockReturnValue(planOf({ format: "glb", primaryPath: "chair.glb" }));
    const root = new Group();
    const mesh = new Mesh(new BoxGeometry(0.4, 1, 0.6));
    mesh.position.set(0.25, 0.6, -0.2);
    root.add(mesh);
    root.scale.setScalar(2);
    runtime.admit.mockResolvedValue({ root, normalizationScale: 2 });
    expect(await h.actions().importModelFiles([file("chair.glb")], RIGHTS, undefined, "floor")).toBe(true);
    const model = h.context.replaceCanonicalDocumentState.mock.calls[0]?.[0]?.customModels[0];
    expect(model.scale).toEqual([0.5, 0.5, 0.5]);
    expect(model.position[0]).toBeCloseTo(-0.25);
    expect(model.position[1]).toBeCloseTo(-0.1);
    expect(model.position[2]).toBeCloseTo(0.2);
    expect(h.context.attachmentByStorageModelIdRef.current.get("model-1")?.metricPolicy).toBe("authored-metres");
    expect(root.scale.toArray()).toEqual([2, 2, 2]);

    expect(await h.actions().importModelFiles([file("chair.glb")], RIGHTS)).toBe(true);
    const upload = h.context.replaceCanonicalDocumentState.mock.calls[1]?.[0]?.customModels[1];
    expect(upload).toMatchObject({ position: [0.8, 0, 0], scale: [1, 1, 1] });
  });

  it.each([false, true])("자유 배치 소품의 실측 크기와 원본 기준점만 복원한다 (기존 연결 %s)", async existing => {
    const h = harness();
    const input = file("tea_set.glb");
    runtime.plan.mockReturnValue({ ...planOf(), items: [{ primary: input, format: "glb", primaryPath: input.name }] });
    const mesh = new Mesh(new BoxGeometry(0.4, 0.2, 0.25), new MeshBasicMaterial());
    mesh.position.set(0.05, 0.3, -0.1);
    const root = new Group().add(mesh);
    root.scale.setScalar(5);
    runtime.admit.mockResolvedValue({ root, normalizationScale: 5, joints: [] });
    if (existing) {
      const prior = attachmentFor(storedRecord("model-1"));
      h.context.attachmentByStorageModelIdRef.current.set("model-1", prior);
      h.context.storageModelIdByAttachmentIdRef.current.set(prior.id, "model-1");
      h.context.genericModelClassifications.set("model-1", "prop");
    }

    const placement = [{ classification: "prop", label: "찻주전자 티 세트" }] as const;
    expect(await h.actions().importModelFiles([input], RIGHTS, undefined, "free", placement)).toBe(true);
    const source = h.context.attachmentByStorageModelIdRef.current.get("model-1");
    expect(source.metricPolicy).toBe(existing ? undefined : "authored-metres");
    const first = h.context.physicsRuntimeSourceRef.current.customModels[0];
    expect(first).toMatchObject({ position: [0, 0, 0], scale: [0.2, 0.2, 0.2] });

    // 같은 파일의 수동 가져오기는 이 소품에 적용한 배율이나 접지 규칙을 물려받지 않는다.
    expect(await h.actions().importModelFiles([input], RIGHTS)).toBe(true);
    expect(h.context.physicsRuntimeSourceRef.current.customModels).toMatchObject([
      first, { position: [0.8, 0, 0], scale: [1, 1, 1] },
    ]);
    expect(h.context.attachmentByStorageModelIdRef.current.size).toBe(1);
    expect(root.scale.toArray()).toEqual([5, 5, 5]);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it("기존 연결 정책을 유지하며 새 천장등의 상단만 설치 높이에 맞춘다", async () => {
    const h = harness();
    const prior = attachmentFor(storedRecord("model-1"));
    h.context.attachmentByStorageModelIdRef.current.set("model-1", prior);
    h.context.storageModelIdByAttachmentIdRef.current.set(prior.id, "model-1");
    runtime.plan.mockReturnValue(planOf({ format: "glb", primaryPath: "light.glb" }));
    expect(await h.actions().importModelFiles([file("light.glb")], RIGHTS, undefined, { ceilingHeightMetres: 2.4 })).toBe(true);
    const mounted = h.context.replaceCanonicalDocumentState.mock.calls[0]?.[0]?.customModels[0];
    expect(mounted.scale).toEqual([10, 10, 10]);
    expect(mounted.position[1] + 6).toBeCloseTo(2.4);
    expect(h.context.attachmentByStorageModelIdRef.current.get("model-1")).not.toHaveProperty("metricPolicy");
  });

  it.each(["source-restriction-conflict", "rights-conflict"])("다른 출처로 이미 저장된 GLB는 원본을 쓰도록 안내한다 (%s)", async code => {
    const h = harness();
    runtime.plan.mockReturnValue(planOf({ format: "glb", primaryPath: "prop.glb" }));
    runtime.importVerified.mockRejectedValueOnce(Object.assign(new Error("conflicting source"), { code }));
    expect(await h.actions().importModelFiles([file("prop.glb")], RIGHTS)).toBe(false);
    expect(h.context.setError).toHaveBeenLastCalledWith(expect.stringMatching(/보관함.*원본.*장면에 추가/u));
    expect(runtime.admit).not.toHaveBeenCalled();
    expect(runtime.persist).not.toHaveBeenCalled();
  });

  it("does not load or involve the SketchUp wiring for other formats", async () => {
    const h = harness();
    runtime.plan.mockReturnValue(planOf({ format: "glb", primaryPath: "prop.glb" }));

    await h.actions().importModelFiles([file("prop.glb")], RIGHTS);

    const options: unknown = runtime.convert.mock.calls[0]?.[1];
    expect(options).toMatchObject({ skp: undefined });
    expect(runtime.persist).not.toHaveBeenCalled();
    expect(studioBg3dSkpImportSession.getSnapshot().results).toEqual([]);
  });

  it("SKP 역배율이 문서 한도를 넘으면 혼합 업로드 전체를 장면에 배치하지 않는다", async () => {
    const h = harness();
    runtime.plan.mockReturnValue(planOf({ format: "skp", primaryPath: "room.skp" }));
    const root = new Group();
    root.add(new Mesh(new BoxGeometry(20, 12, 8), new MeshBasicMaterial()));
    root.scale.setScalar(1 / 1001);
    runtime.admit.mockResolvedValue({ root, normalizationScale: 1 / 1001 });
    expect(await h.actions().importModelFiles([file("room.skp")], RIGHTS)).toBe(false);
    expect(h.context.replaceCanonicalDocumentState).not.toHaveBeenCalled();
    expect(h.context.setError).toHaveBeenCalledWith(expect.stringContaining("배율 범위"));
  });

  it("publishes nothing when the editing session went away during the import", async () => {
    const h = harness();
    runtime.plan.mockReturnValue(planOf({ format: "skp", primaryPath: "room.skp" }));
    runtime.convert.mockImplementation(async (_files: unknown, options: { skp?: StudioBg3dSkpImportOptions }) => {
      options.skp?.onReport?.({ sourcePath: "room.skp", sourceName: "room.skp", report: createSkpReportFixture() });
      h.context.isModalAssetSessionCurrent.mockReturnValue(false);
      return [new Blob([new Uint8Array([1])])];
    });

    const committed = await h.actions().importModelFiles([file("room.skp")], RIGHTS);

    expect(committed).toBe(false);
    expect(runtime.persist).not.toHaveBeenCalled();
    expect(studioBg3dSkpImportSession.getSnapshot().results).toEqual([]);
    expect(studioBg3dSkpImportSession.getSnapshot().activity).toBeNull();
  });
});
