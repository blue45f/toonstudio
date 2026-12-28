// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { subscribeStudioBg3dAssetRightsChanged } from "./studio-bg3d-asset-rights-refresh";
import { createStudioBg3dModelImportActions, type StudioBg3dModelImportActionsContext } from "./studio-bg3d-editor-model-import-actions";
import { studioBg3dModalOperationCoordinator as coordinator, type StudioBg3dModalSession } from "./studio-bg3d-modal-operation-coordinator";
import { createStudioBg3dCacheTestRecord } from "./studio-bg3d-model-cache.test-fixture";
import { createModelImportContext, file } from "./studio-bg3d-model-import.test-fixture";
import { STUDIO_STAGE_VRM_WEBTOON_CAST } from "./studio-stage-actor-catalog";
import { stageMascotPair } from "./studio-stage-mascot-pair";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

import type { Bg3dVerifiedStoredRecord } from "./studio-bg3d-model-library-loader";
import type { SessionFallbackPlacementParams } from "./studio-bg3d-session-model-fallback";

const storage = vi.hoisted(() => ({
  importVerified: vi.fn(), readBack: vi.fn(), list: vi.fn(), get: vi.fn(), put: vi.fn(),
  fallback: vi.fn<(params: SessionFallbackPlacementParams) => Promise<boolean>>(),
}));
vi.mock("./studio-bg3d-model-library-loader", async original => ({
  ...await original<typeof import("./studio-bg3d-model-library-loader")>(),
  importVerifiedBg3dModelsAtomicallyV12: storage.importVerified,
  getStoredBg3dModelV12: storage.readBack,
  listBg3dModelLibraryEntriesV12: storage.list,
}));
vi.mock("./studio-bg3d-asset-metadata-store", () => ({
  getStudioBg3dAssetMetadata: storage.get,
  putStudioBg3dAssetMetadataAtomically: storage.put,
}));
vi.mock("./studio-bg3d-session-model-fallback", () => ({
  tryPlaceVerifiedSessionMemoryModelsOnStorageDegrade: storage.fallback,
}));
vi.mock("./studio-bg3d-session-glb-policy", () => ({
  deriveStudioBg3dSessionGlbValidationPolicy: () => ({
    profile: "desktop", budgets: { desktop: { complexity: { maxModelBytes: 1e7 } } },
  }),
}));
// 실제 페어 등록과 해시별 표기 경로를 유지하고, VRM 정규화·GLB 변환과 저장소 경계만 대체한다.
vi.mock("./studio-stage-actor-spawner", async original => ({
  ...await original<typeof import("./studio-stage-actor-spawner")>(),
  prepareStageModelFilesWithVrmSupport: async ([actor]: readonly File[]) => {
    const companion = new File(["normalized"], "mochi.glb");
    return { files: [actor, companion], vrmFiles: new Set([companion]) };
  },
}));
vi.mock("./studio-bg3d-model-import", () => ({
  STUDIO_BG3D_IMPORT_MAX_FILES: 8, STUDIO_BG3D_IMPORT_MAX_MODELS: 8,
  StudioBg3dModelImportError: class extends Error {},
  planStudioBg3dModelImports: (files: readonly File[]) => ({
    items: files.map(primary => ({ primary, primaryPath: primary.name, format: "glb" })),
    resources: new Map(),
  }),
  convertStudioBg3dModelFilesToGlb: async (files: readonly File[]) => files,
}));

const changed = vi.fn();
let unsubscribe: () => void;
let session: StudioBg3dModalSession;
beforeEach(() => {
  vi.resetAllMocks();
  storage.get.mockResolvedValue(null);
  storage.put.mockResolvedValue([]);
  session = coordinator.beginSession();
  unsubscribe = subscribeStudioBg3dAssetRightsChanged(changed);
});
afterEach(() => {
  coordinator.endSession(session);
  unsubscribe();
});

function harness(profile: "desktop" | "mobile" = "desktop") {
  const actor = webtoonStageModel("seoyun", profile);
  const companion = STUDIO_STAGE_VRM_WEBTOON_CAST.find(item => item.id.endsWith("chibi-mascot"));
  if (!companion) throw new Error("모찌가 없습니다.");
  const register = stageMascotPair([{ entry: actor }, { entry: companion }]);
  if (!register) throw new Error("두 인물 등록에 실패했습니다.");
  const raw = [file(actor.id + ".glb"), file(companion.id + ".vrm")];
  register(raw);
  const lead: Bg3dVerifiedStoredRecord = {
    ...createStudioBg3dCacheTestRecord("lead", `sha256:${actor.sha256}`),
    rights: { status: "licensed", licenseName: "paid-api-commercial", commercialUse: true, attributionRequired: false },
  };
  // 저장 레코드의 순서와 파일명에 기대지 않는다.
  const friend = { ...createStudioBg3dCacheTestRecord("friend"), name: lead.name };
  const controller = new AbortController();
  const ctx = {
    ...createModelImportContext(), modalAssetSessionRef: { current: session },
    isModalAssetSessionCurrent: () => coordinator.isCurrent(session),
  };
  const actions = createStudioBg3dModelImportActions(ctx as unknown as StudioBg3dModelImportActionsContext);
  const run = (files = raw) => actions.importModelFiles(files, {}, controller.signal, undefined,
    [{ classification: "character" }, { classification: "character" }]);
  storage.importVerified.mockImplementation(async () => {
    controller.abort();
    return [friend, lead];
  });
  return { ctx, run, controller, raw, lead, friend };
}

describe("보관함에 저장된 웹툰 인물과 모찌의 AI 표기", () => {
  it("두 인물 파일이 도착하기 전에 시작한 다른 배치를 취소하지 않는다", async () => {
    const { ctx, run } = harness();
    const preview = { phase: "preview", placement: { yawDegrees: 30, scaleFactor: 1.2 } };
    ctx.placementSessionRef.current = preview;
    await expect(run()).resolves.toBe(false);
    expect(ctx.placementSessionRef.current).toBe(preview);
    expect(ctx.cancelCustomModelPlacement).not.toHaveBeenCalled();
    expect(ctx.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    expect(storage.importVerified).not.toHaveBeenCalled();
    expect(ctx.setIsUploadingModel).not.toHaveBeenCalled();
  });

  it.each(["desktop", "mobile"] as const)("%s 원본 저장 직후 취소해도 서윤의 표기만 확정하고 배치·알림을 중단한다", async profile => {
    const { ctx, run, lead } = harness(profile);
    await expect(run()).resolves.toBe(false);
    expect(storage.importVerified).toHaveBeenCalledOnce();
    expect(storage.get).toHaveBeenCalledOnce();
    expect(storage.put).toHaveBeenCalledOnce();
    expect(storage.put.mock.calls[0][0]).toMatchObject([{
      contentHash: lead.contentHash,
      rights: { status: "licensed", aiGenerated: "yes", aiTraining: "prohibited", teamShareAllowed: false },
    }]);
    expect(storage.readBack).not.toHaveBeenCalled();
    expect(storage.list).not.toHaveBeenCalled();
    expect(storage.fallback).not.toHaveBeenCalled();
    expect(ctx.commitImmediateHistoryTransition).not.toHaveBeenCalled();
    expect(ctx.replaceCanonicalDocumentState).not.toHaveBeenCalled();
    expect(ctx.setModelLibrary).not.toHaveBeenCalled();
    expect(ctx.startModelThumbnailCaptureBatch).not.toHaveBeenCalled();
    expect(ctx.setSurfaceSnapStatus).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    expect(ctx.modelImportAbortRef.current).toBeNull();
    expect(ctx.setIsUploadingModel).toHaveBeenLastCalledWith(false);
  });

  it("원본 재조회 중 취소하면 검증된 해시의 기존 표기를 그대로 둔다", async () => {
    const { run, controller, lead, friend } = harness();
    storage.importVerified.mockResolvedValue([friend, lead]);
    storage.readBack.mockImplementation(async () => { controller.abort(); return friend; });
    storage.get.mockResolvedValue({ contentHash: lead.contentHash, rights: { aiGenerated: "no" } });
    await expect(run()).resolves.toBe(false);
    expect(storage.readBack).toHaveBeenCalledOnce();
    expect(storage.get.mock.calls.map(([hash]) => hash)).toEqual([lead.contentHash]);
    expect(storage.put).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });

  it("표기 조회 중 원래 편집 세션이 종료되면 다음 세션에 기록하지 않는다", async () => {
    const { run } = harness();
    storage.get.mockImplementation(async () => { coordinator.endSession(session); return null; });
    await expect(run()).resolves.toBe(false);
    expect(storage.get).toHaveBeenCalledOnce();
    expect(storage.put).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });

  it("등록되지 않은 동명 파일은 취소 후 별도 표기를 시작하지 않는다", async () => {
    const { run, raw } = harness();
    await expect(run(raw.map(item => file(item.name)))).resolves.toBe(false);
    expect(storage.importVerified).toHaveBeenCalledOnce();
    expect(storage.get).not.toHaveBeenCalled();
    expect(storage.put).not.toHaveBeenCalled();
  });

  it("등록한 페어라도 저장 결과에 검증한 배우 해시가 없으면 모찌나 다른 모델에 권리를 옮기지 않는다", async () => {
    const { run, controller, lead, friend } = harness();
    storage.importVerified.mockImplementation(async () => {
      controller.abort();
      return [friend, { ...lead, contentHash: `sha256:${"c".repeat(64)}` }];
    });
    await expect(run()).resolves.toBe(false);
    expect(storage.importVerified).toHaveBeenCalledOnce();
    expect(storage.get).not.toHaveBeenCalled();
    expect(storage.put).not.toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
  });

  it("원본 저장에 실패한 임시 배치는 기존 해시별 표기 함수를 쓰고 보관함에는 기록하지 않는다", async () => {
    const { run, lead, friend } = harness();
    storage.importVerified.mockRejectedValue(new Error("storage-unavailable"));
    storage.fallback.mockResolvedValue(true);
    await expect(run()).resolves.toBe(true);
    const { aiUse } = storage.fallback.mock.calls[0][0];
    if (typeof aiUse !== "function") throw new Error("페어 표기 함수가 없습니다.");
    expect(aiUse(lead)).toEqual({ aiGenerated: "yes", aiTraining: "prohibited" });
    expect(aiUse(friend)).toEqual({});
    expect(storage.get).not.toHaveBeenCalled();
    expect(storage.put).not.toHaveBeenCalled();
  });
});
