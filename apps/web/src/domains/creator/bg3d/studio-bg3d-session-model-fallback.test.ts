import { describe, expect, it, vi } from "vitest";
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";

import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, type StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import { DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES } from "./studio-bg3d-glb-validation";
import { studioBg3dModalOperationCoordinator } from "./studio-bg3d-modal-operation-coordinator";
import { tryPlaceVerifiedSessionMemoryModelsOnStorageDegrade } from "./studio-bg3d-session-model-fallback";
import { hasTemporaryStudioModels, persistTemporaryStudioModels } from "./studio-bg3d-session-model-storage";
import { createStudioBg3dBabylonDiagnosticDocument } from "./studio-bg3d-specialist-diagnostic-support";
import { STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";

import type { StudioBg3dResolvedDeviceQuality } from "./studio-bg3d-device-quality";

const mocks = vi.hoisted(() => ({
  prepare: vi.fn(),
  createAttachment: vi.fn(),
  admitCache: vi.fn(),
  writeRecords: vi.fn(),
  readMetadata: vi.fn(),
  writeMetadata: vi.fn(),
}));

vi.mock("./bg3d-model-library", async (original) => ({
  ...(await original<typeof import("./bg3d-model-library")>()),
  prepareVerifiedBg3dModelRecord: mocks.prepare,
}));

vi.mock("./studio-bg3d-model-library-loader", () => ({
  createStudioBg3dModelAttachment: mocks.createAttachment,
  importVerifiedBg3dModelsAtomicallyV12: mocks.writeRecords,
}));

vi.mock("./studio-bg3d-asset-metadata-store", () => ({
  getStudioBg3dAssetMetadata: mocks.readMetadata,
  putStudioBg3dAssetMetadataAtomically: mocks.writeMetadata,
}));

vi.mock("./studio-bg3d-model-runtime-admission", async (original) => ({
  ...(await original<typeof import("./studio-bg3d-model-runtime-admission")>()),
  admitAndCacheStudioBg3dModel: mocks.admitCache,
}));

const DESKTOP_QUALITY: StudioBg3dResolvedDeviceQuality = {
  mode: "edit",
  profile: "desktop",
  preference: "desktop",
  cssWidth: 1440,
  cssHeight: 900,
  effectiveDpr: 1,
  renderWidth: 1440,
  renderHeight: 900,
  renderPixels: 1440 * 900,
  maxRenderPixels: 4_000_000,
  antialias: true,
  shadows: true,
  shadowMapSize: 1024,
  textureScale: 1,
  lodBias: 0,
  targetFps: 60,
  reasons: [],
};

function buildMinimalGlbFile(name = "artist_desk.glb"): File {
  return new File([new Uint8Array([0x67, 0x6c, 0x54, 0x46])], name, { type: "model/gltf-binary" });
}

describe("tryPlaceVerifiedSessionMemoryModelsOnStorageDegrade", () => {
  it.each([
    { withCamera: false, generated: false, reviewed: false, artwork: true },
    { withCamera: false, generated: false, reviewed: false, artwork: false },
    { withCamera: false, generated: false, reviewed: true, artwork: false },
    { withCamera: true, generated: false, reviewed: true, artwork: false },
    { withCamera: true, generated: true, reviewed: false, artwork: false },
  ])("저장소가 잠겨도 원본 권한과 크기를 보존한다 (첫 구도 $withCamera, 생성물 $generated, 검수본 $reviewed, 원화 $artwork)", async ({ withCamera, generated, reviewed, artwork }) => {
    mocks.prepare.mockClear();
    const desk = reviewed && STUDIO_BG3D_REVIEWED_PROPS_MOBILE.find(item => item.fileName === "study-desk-mobile.glb");
    if (reviewed && !desk) throw new Error("책상 원본이 없습니다.");
    const hash = desk ? desk.sha256 : "sha256:" + "a".repeat(64);
    const name = desk ? "study-desk-mobile" : "artist_desk";
    const byteSize = desk ? desk.byteSize : 256;
    mocks.prepare.mockResolvedValueOnce({
      id: "session-desk-1",
      storageVersion: 2,
      name,
      format: "glb",
      blob: buildMinimalGlbFile(name + ".glb"),
      thumbnail: null,
      createdAt: 1,
      updatedAt: 1,
      contentHash: hash,
      byteSize,
      mime: "model/gltf-binary",
      validationVersion: 1,
      validatedAt: 1,
      validatorProfile: "desktop",
      validatorMetrics: {
        byteSize,
        jsonByteSize: 64,
        binByteSize: 64,
        nodes: 1,
        meshes: 1,
        meshPrimitives: 1,
        drawCalls: 1,
        triangles: 24,
        materials: 1,
        textures: 0,
        images: 0,
        imageBytes: 0,
        estimatedDecodedImageBytes: 0,
        maxImageDimension: 0,
        undeterminedImageDimensions: 0,
        lights: 0,
      },
      rights: { status: "licensed", commercialUse: true, attributionRequired: false },
    });
    mocks.createAttachment.mockResolvedValueOnce({
      id: "att-desk-1",
      name,
      source: "local-library",
      hash,
      byteSize,
      mime: "model/gltf-binary",
      rights: { status: "licensed", commercialUse: true, attributionRequired: false },
    });
    const root = new Group();
    if (artwork) {
      root.add(new Mesh(new BoxGeometry(0.25, 0.5, 0.2).translate(0, 0.25, 0), new MeshBasicMaterial()));
      root.scale.setScalar(4);
      root.userData.toonstudioArtworkProp = { version: 1, metricPolicy: "authored-metres", heightMetres: 0.5 };
    }
    mocks.admitCache.mockResolvedValueOnce({ root, normalizationScale: root.scale.x, dispose: vi.fn() });
    const attachments = new Map<string, StudioBg3dModelAttachment>();

    const sceneDocument = withCamera ? DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT : createStudioBg3dBabylonDiagnosticDocument();
    const initialCamera = { position: [0, 2, 6], target: [0, 1, 0], fovDegrees: 31 } as const;
    const applyView = vi.fn(() => true);
    const session = studioBg3dModalOperationCoordinator.beginSession();
    const commitImmediateHistoryTransition = vi.fn();
    const replaceCanonicalDocumentState = vi.fn();
    const setSelectedIds = vi.fn();
    const setSurfaceSnapStatus = vi.fn();

    const committed = await tryPlaceVerifiedSessionMemoryModelsOnStorageDegrade({
      cause: new Error("SqliteUnavailableError: Studio OPFS SQLite is already owned by another page"),
      canonicalInputs: [buildMinimalGlbFile(name + ".glb")],
      rights: { status: "licensed", commercialUse: true, attributionRequired: false },
      policy: { profile: "desktop", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES },
      session,
      importSignal: new AbortController().signal,
      plannedSourceFormats: ["glb"],
      ...(withCamera ? { initialCamera, plannedPlacements: [{
        label: "작업실 책상", ...(generated && { source: "studio-generated" as const }),
      }] } : {}),
      isImportCurrent: () => true,
      uploadOwnedCacheEntries: new Map(),
      ctx: {
        stageCamera: {
          isFresh: () => true, pendingInitialCameraRef: { current: null },
          viewportApiRef: { current: { applyView, readFramingState: () => ({ view: sceneDocument.camera, viewportAspect: 16 / 9 }) } },
        },
        attachmentByStorageModelIdRef: { current: attachments },
        storageModelIdByAttachmentIdRef: { current: new Map() },
        modelLoadPendingRef: { current: new Map() },
        modelRootCacheRef: { current: new Map() },
        modelRenderer: null,
        sceneBaseDocument: sceneDocument,
        deviceQuality: DESKTOP_QUALITY,
        genericModelClassifications: new Map(),
        physicsRuntimeSourceRef: {
          current: {
            primitives: [],
            customModels: [],
            document: sceneDocument,
          },
        },
        commitImmediateHistoryTransition,
        replaceCanonicalDocumentState,
        setGenericModelSourceFormats: vi.fn(),
        setGenericModelClassifications: vi.fn(),
        setSelectedIds,
        setRefTick: vi.fn(),
        setSurfaceSnapStatus,
      },
    });

    expect(committed).toBe(true);
    if (artwork) {
      expect(attachments.get("session-desk-1")?.metricPolicy).toBe("authored-metres");
      expect(hasTemporaryStudioModels([{ modelId: "session-desk-1" }], attachments)).toBe(true);
      expect(replaceCanonicalDocumentState.mock.calls[0]?.[0]?.customModels[0].scale).toEqual([0.25, 0.25, 0.25]);
    }
    expect(mocks.prepare).toHaveBeenCalledTimes(1);
    expect(mocks.prepare.mock.calls[0]?.[0]).toMatchObject({
      ingress: generated ? { kind: "studio-generated", modelFileExport: "unknown" } : { kind: "user-file", modelFileExport: "allowed" },
    });
    expect(commitImmediateHistoryTransition).toHaveBeenCalledTimes(1);
    expect(replaceCanonicalDocumentState).toHaveBeenCalledTimes(1);
    expect(setSelectedIds).toHaveBeenCalledTimes(1);
    if (withCamera) {
      expect(applyView).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(initialCamera));
      expect(replaceCanonicalDocumentState.mock.calls[0]?.[0]).toMatchObject({
        customModels: [{ name: "작업실 책상 1" }], document: { camera: initialCamera },
      });
    } else {
      expect(applyView).not.toHaveBeenCalled();
      expect(replaceCanonicalDocumentState.mock.calls[0]?.[0]).toMatchObject({
        customModels: [{ name: reviewed ? "원목 서랍 책상 1" : "artist_desk 1" }],
      });
    }
    expect(setSurfaceSnapStatus).toHaveBeenCalledWith(
      expect.objectContaining({ tone: "info" }),
    );
  });

  it("모찌와 인물의 저장 순서가 바뀌어도 인물의 해시에만 AI 생성과 학습 금지를 기록한다", async () => {
    const companion = createStudioBg3dCacheTestRecord("companion");
    const actor = {
      ...createStudioBg3dCacheTestRecord("actor", `sha256:${"b".repeat(64)}`),
      rights: { status: "licensed", commercialUse: true, attributionRequired: false, licenseName: "paid-api-commercial" } as const,
    };
    const pair = [companion, actor];
    mocks.prepare.mockReset();
    for (const record of pair) {
      mocks.prepare.mockResolvedValueOnce(record);
      mocks.createAttachment.mockResolvedValueOnce({
        id: "attachment-" + record.id, source: "local-library", name: record.name, rights: record.rights,
        mime: record.mime, hash: record.contentHash, byteSize: record.byteSize,
      });
      mocks.admitCache.mockResolvedValueOnce({ root: new Group(), dispose: vi.fn() });
    }
    const document = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
    const connections = { current: new Map<string, StudioBg3dModelAttachment>() };
    const models = pair.map(record => ({ modelId: record.id }));
    const committed = await tryPlaceVerifiedSessionMemoryModelsOnStorageDegrade({
      cause: new Error("SqliteUnavailableError: Studio OPFS SQLite is already owned by another page"),
      canonicalInputs: pair.map(record => buildMinimalGlbFile(record.name)),
      rightsByIndex: pair.map(record => record.rights), rights: actor.rights,
      aiUse: record => record.contentHash === actor.contentHash ? { aiGenerated: "yes", aiTraining: "prohibited" } : {},
      policy: { profile: "desktop", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES },
      session: studioBg3dModalOperationCoordinator.beginSession(), importSignal: new AbortController().signal,
      plannedSourceFormats: ["glb", "glb"], isImportCurrent: () => true, uploadOwnedCacheEntries: new Map(),
      ctx: {
        attachmentByStorageModelIdRef: connections, storageModelIdByAttachmentIdRef: { current: new Map() },
        modelLoadPendingRef: { current: new Map() }, modelRootCacheRef: { current: new Map() }, modelRenderer: null,
        sceneBaseDocument: document, deviceQuality: DESKTOP_QUALITY, genericModelClassifications: new Map(),
        physicsRuntimeSourceRef: { current: { primitives: [], customModels: [], document } },
        commitImmediateHistoryTransition: vi.fn(), replaceCanonicalDocumentState: vi.fn(),
        setGenericModelSourceFormats: vi.fn(), setGenericModelClassifications: vi.fn(), setSelectedIds: vi.fn(), setRefTick: vi.fn(),
      },
    });
    expect(committed).toBe(true);
    expect(mocks.writeMetadata).not.toHaveBeenCalled();
    mocks.writeRecords.mockResolvedValueOnce([{ ...actor, id: "stored-actor" }, { ...companion, id: "stored-companion" }]);
    mocks.readMetadata.mockResolvedValueOnce(null);
    mocks.writeMetadata.mockResolvedValueOnce(undefined);
    expect(await persistTemporaryStudioModels(models, connections.current)).toBe(true);
    expect(hasTemporaryStudioModels(models, connections.current)).toBe(false);
    expect(mocks.writeRecords.mock.calls[0]?.[0]).toMatchObject(pair.map(record => ({ rights: record.rights })));
    expect(mocks.writeMetadata).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({
      contentHash: actor.contentHash,
      rights: expect.objectContaining({ license: "paid-api-commercial", aiGenerated: "yes", aiTraining: "prohibited" }),
    })], expect.anything());
  });

  it.each(["일반 검증 오류", "조건 누락", "두 번째 파일 손상"])("%s 시 혼합 권리를 합치거나 첫 인물만 배치하지 않는다", async reason => {
    const sceneDocument = createStudioBg3dBabylonDiagnosticDocument();
    const session = studioBg3dModalOperationCoordinator.beginSession();
    const conditions = [
      { status: "public-domain", licenseName: "CC0-1.0" },
      { status: "licensed", licenseName: "paid-api-commercial" },
    ] as const;
    mocks.prepare.mockReset().mockResolvedValueOnce(createStudioBg3dCacheTestRecord("friend"))
      .mockRejectedValueOnce(new Error("invalid-glb-magic"));
    const commit = vi.fn();
    const attempt = tryPlaceVerifiedSessionMemoryModelsOnStorageDegrade({
      cause: new Error(reason === "일반 검증 오류" ? "invalid-glb-magic" : "SqliteUnavailableError: Studio OPFS SQLite is already owned by another page"),
      canonicalInputs: [buildMinimalGlbFile("friend.glb"), buildMinimalGlbFile("cast.glb")],
      rightsByIndex: reason === "조건 누락" ? conditions.slice(0, 1) : conditions,
      rights: { status: "licensed", commercialUse: true, attributionRequired: false },
      policy: { profile: "desktop", budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES },
      session,
      importSignal: new AbortController().signal,
      plannedSourceFormats: ["glb", "glb"],
      isImportCurrent: () => true,
      uploadOwnedCacheEntries: new Map(),
      ctx: {
        attachmentByStorageModelIdRef: { current: new Map() },
        storageModelIdByAttachmentIdRef: { current: new Map() },
        modelLoadPendingRef: { current: new Map() },
        modelRootCacheRef: { current: new Map() },
        modelRenderer: null,
        sceneBaseDocument: sceneDocument,
        deviceQuality: DESKTOP_QUALITY,
        genericModelClassifications: new Map(),
        physicsRuntimeSourceRef: {
          current: {
            primitives: [],
            customModels: [],
            document: sceneDocument,
          },
        },
        commitImmediateHistoryTransition: commit,
        replaceCanonicalDocumentState: vi.fn(),
        setGenericModelSourceFormats: vi.fn(),
        setGenericModelClassifications: vi.fn(),
        setSelectedIds: vi.fn(),
        setRefTick: vi.fn(),
      },
    });

    if (reason === "두 번째 파일 손상") {
      await expect(attempt).rejects.toThrow("invalid-glb-magic");
      expect(mocks.prepare.mock.calls.map(([input]) => input.rights)).toEqual(conditions);
    } else {
      await expect(attempt).resolves.toBe(false);
      expect(mocks.prepare).not.toHaveBeenCalled();
    }
    expect(commit).not.toHaveBeenCalled();
  });
});
