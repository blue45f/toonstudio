import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  runStudioPageSavePipeline,
  type StudioPageSavePipelineDeps,
} from "../studio-page-save-pipeline";
import { STUDIO_WORK_TITLE_REQUIRED_ERROR } from "../project/work-metadata";
import { STUDIO_API_MAX_JSON_BYTES, studioApiJsonByteLength } from "../workspace/api-payload-safety";
import { studioEmbeddedDataBytes } from "../workspace/save-size-limit";
import { withStudioDraftExportScope, type StudioDraftExportScope } from "./studio-draft-export";

const server = vi.hoisted(() => ({ create: vi.fn(), sharedUpdate: vi.fn(), sharedMeta: vi.fn() }));
vi.mock("@/platform/creator-client", () => ({ createWork: server.create, updateWork: vi.fn() }));
vi.mock("../workspace/shared-document-client", () => ({
  getStudioSharedDocumentMeta: server.sharedMeta,
  isStudioSharedDocumentScopeCurrent: () => true,
  updateStudioSharedDocument: server.sharedUpdate,
}));
vi.mock("../studio-legacy-editor-runtime-helpers", () => ({ downscaleStudioCanvasDataUrl: vi.fn(async () => "data:image/png;base64,AA==") }));
vi.mock("../workspace/publication-integrity", () => ({ writeStudioPublicationIntegrity: vi.fn(async () => ({})) }));
vi.mock("../studio-publish-preflight", async (original) => ({
  ...await original<typeof import("../studio-publish-preflight")>(),
  validateStudioPublishPreflight: () => ({ canPublish: true, errors: [] }),
}));

function validationDeps(
  overrides: Partial<StudioPageSavePipelineDeps> = {},
): StudioPageSavePipelineDeps {
  return {
    loggedIn: true,
    collaborationDocumentLocked: false,
    documentSaveInFlightRef: { current: false },
    sharedDocument: null,
    title: "",
    description: "",
    tagsText: "",
    setError: vi.fn(),
    openWorkMetadataStep: vi.fn(),
    clearPendingSaveIntent: vi.fn(),
    ...overrides,
  } as unknown as StudioPageSavePipelineDeps;
}

describe("runStudioPageSavePipeline metadata entry", () => {
  it("explains draft and publish authentication requirements separately", async () => {
    const draftError = vi.fn();
    await runStudioPageSavePipeline("draft", validationDeps({
      loggedIn: false,
      setError: draftError,
    }));
    expect(draftError).toHaveBeenCalledWith(
      "로그인 후 서버 초안으로 저장할 수 있어요.",
    );

    const publishError = vi.fn();
    await runStudioPageSavePipeline("published", validationDeps({
      loggedIn: false,
      setError: publishError,
    }));
    expect(publishError).toHaveBeenCalledWith("로그인 후 게시할 수 있어요.");
  });

  it.each(["draft", "published"] as const)(
    "preserves the %s save intent when required metadata is missing",
    async (status) => {
      const setError = vi.fn();
      const openWorkMetadataStep = vi.fn();
      const clearPendingSaveIntent = vi.fn();

      await runStudioPageSavePipeline(status, validationDeps({
        setError,
        openWorkMetadataStep,
        clearPendingSaveIntent,
      }));

      expect(setError).toHaveBeenCalledWith(STUDIO_WORK_TITLE_REQUIRED_ERROR);
      expect(openWorkMetadataStep).toHaveBeenCalledWith(status);
      expect(clearPendingSaveIntent).not.toHaveBeenCalled();
    },
  );

  describe("독자에게 보일 저장의 밑그림 물음", () => {
    const page = (id: string) => ({ id, elements: [] }) as never;
    const ready = (overrides: Partial<StudioPageSavePipelineDeps> = {}) => validationDeps({
      title: "1화",
      pendingStrokeCommitsRef: { current: null },
      pagesHistoryRef: { current: [[page("page-1")]] },
      pagesHiRef: { current: 0 },
      sharedDocumentSaveAbortRef: { current: null },
      // 여기까지 오면 저장이 시작된 것이다. 그 뒤는 보지 않는다.
      markStudioDocumentChanged: vi.fn(() => false),
      ...overrides,
    });

    it.each([
      ["로그인하지 않았으면", { loggedIn: false }],
      ["제목이 없으면", { title: "" }],
      ["마지막 획을 확정하지 못했으면", { pendingStrokeCommitsRef: { current: {} as never }, flushPendingStrokeCommitsRef: { current: vi.fn(() => false) } }],
      ["이미 저장하는 중이면", { documentSaveInFlightRef: { current: true } }],
    ])("%s 묻기 전에 멈춘다", async (_name, blocked) => {
      const askAboutDrafts = vi.fn(async () => {});
      await runStudioPageSavePipeline("draft", ready({ ...blocked, askAboutDrafts }));
      expect(askAboutDrafts).not.toHaveBeenCalled();
    });

    it("방금 그은 획까지 든 페이지로 묻고, 창을 닫으면 저장을 시작하지 않는다", async () => {
      const pagesHistoryRef = { current: [[page("before")]] };
      const pendingStrokeCommitsRef = { current: {} as never };
      const deps = ready({
        pagesHistoryRef, pendingStrokeCommitsRef,
        flushPendingStrokeCommitsRef: { current: vi.fn(() => { pagesHistoryRef.current = [[page("with-stroke")]]; pendingStrokeCommitsRef.current = null as never; return true; }) },
        askAboutDrafts: vi.fn(async () => {}),
      });
      await runStudioPageSavePipeline("draft", deps);
      expect(deps.askAboutDrafts).toHaveBeenCalledWith([page("with-stroke")], expect.any(Function));
      expect(deps.markStudioDocumentChanged).not.toHaveBeenCalled();
    });

    it("답을 들으면 그사이 바뀐 것까지 처음부터 다시 확인하고, 다시 묻지 않고 저장한다", async () => {
      const documentSaveInFlightRef = { current: false };
      const askAboutDrafts = vi.fn(async (_pages: unknown, save: (scope: StudioDraftExportScope) => Promise<void>) => withStudioDraftExportScope(undefined, save));
      const deps = ready({ documentSaveInFlightRef, askAboutDrafts });
      await runStudioPageSavePipeline("draft", deps);
      expect(askAboutDrafts).toHaveBeenCalledOnce();
      expect(deps.markStudioDocumentChanged).toHaveBeenCalledOnce();
      const busy = ready({ documentSaveInFlightRef, askAboutDrafts: async (_pages, save) => { documentSaveInFlightRef.current = true; await withStudioDraftExportScope(undefined, save); } });
      await runStudioPageSavePipeline("draft", busy);
      expect(busy.markStudioDocumentChanged).not.toHaveBeenCalled();
    });
  });

  it("keeps the pending intent when capture preparation cannot start", async () => {
    const clearPendingSaveIntent = vi.fn();
    const setError = vi.fn();
    const pendingStrokeCommitsRef = { current: {} };

    await runStudioPageSavePipeline("draft", validationDeps({
      title: "1화",
      clearPendingSaveIntent,
      setError,
      pendingStrokeCommitsRef,
      flushPendingStrokeCommitsRef: { current: vi.fn(() => false) },
    }));

    expect(clearPendingSaveIntent).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalledWith(
      expect.stringContaining("마지막 획을 원고에 확정하지 못해"),
    );
  });

  it("device-protects a direct draft instead of requiring a server ACK", async () => {
    const draftProtection = vi.fn().mockResolvedValue({
      protection: "device",
      serverSequence: null,
      acknowledgedAt: null,
      protectedUpdateIds: ["update-1"],
    });
    const acknowledgeDraftProtection = vi.fn();
    const authoritativeBarrier = vi.fn();
    const setError = vi.fn();
    const openWorkMetadataStep = vi.fn();
    const page = { id: "page-1", elements: [] } as never;

    await runStudioPageSavePipeline("draft", validationDeps({
      title: "1화",
      setError,
      openWorkMetadataStep,
      clearPendingSaveIntent: vi.fn(),
      pendingStrokeCommitsRef: { current: null },
      pagesHistoryRef: { current: [[page]] },
      pagesHiRef: { current: 0 },
      pages: [page],
      master: { elements: [] } as never,
      sharedDocumentSaveAbortRef: { current: null },
      markStudioDocumentChanged: vi.fn(() => true),
      captureStudioMutationTicket: vi.fn(() => ({
        accessGeneration: 0,
        authScopeKey: null,
        documentGeneration: 0,
        workId: null,
      })),
      canApplyStudioMutation: vi.fn(() => true),
      preserveStudioViewBeforeCapture: vi.fn(),
      setSaving: vi.fn(),
      setSharedDocumentNotice: vi.fn(),
      setSelectedId: vi.fn(),
      setMasterEditMode: vi.fn(),
      hideStrokeGuide: vi.fn(),
      setIsExporting: vi.fn(),
      currentPageId: "page-1",
      masterEditMode: false,
      collaborationOperationSyncRequired: true,
      studioCrdtAuthoritativeSaveBarrierRef: { current: authoritativeBarrier },
      studioCrdtSceneRuntimeRef: {
        current: {
          flushAndWaitForDraftProtection: draftProtection,
          acknowledgeDraftProtection,
        } as never,
      },
      studioCrdtDocumentRef: { current: null },
      captureReadyStageForPage: vi.fn(async () => {
        throw new Error("capture failed after device protection");
      }),
      studioAuthUserId: null,
      workId: null,
      currentStudioDocumentScopeRef: {
        current: { authScopeKey: null, workId: null },
      },
      editorMountedRef: { current: true },
      setCurrentPageId: vi.fn(() => true),
    }));

    expect(draftProtection).toHaveBeenCalledExactlyOnceWith(10_000);
    expect(authoritativeBarrier).not.toHaveBeenCalled();
    expect(acknowledgeDraftProtection).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalledWith("capture failed after device protection");
    expect(openWorkMetadataStep).toHaveBeenCalledWith("draft");
  });

  it("restores the exact pending intent after an attempted save fails", async () => {
    const clearPendingSaveIntent = vi.fn();
    const openWorkMetadataStep = vi.fn();
    const setError = vi.fn();

    await runStudioPageSavePipeline("draft", validationDeps({
      title: "1화",
      clearPendingSaveIntent,
      openWorkMetadataStep,
      setError,
      pendingStrokeCommitsRef: { current: null },
      pagesHistoryRef: { current: [[]] },
      pagesHiRef: { current: 0 },
      pages: [],
      sharedDocumentSaveAbortRef: { current: null },
      markStudioDocumentChanged: vi.fn(() => true),
      captureStudioMutationTicket: vi.fn(() => ({
        accessGeneration: 0,
        authScopeKey: null,
        documentGeneration: 0,
        workId: null,
      })),
      preserveStudioViewBeforeCapture: vi.fn(),
      setSaving: vi.fn(),
      setSharedDocumentNotice: vi.fn(),
      setSelectedId: vi.fn(),
      setMasterEditMode: vi.fn(),
      hideStrokeGuide: vi.fn(),
      setIsExporting: vi.fn(),
      currentPageId: "page-1",
      masterEditMode: false,
      collaborationOperationSyncRequired: true,
      sharedDocument: { role: "owner" } as never,
      studioCrdtAuthoritativeSaveBarrierRef: { current: null },
      studioCrdtSceneRuntimeRef: { current: null },
      studioAuthUserId: null,
      workId: null,
      currentStudioDocumentScopeRef: {
        current: { authScopeKey: null, workId: null },
      },
      editorMountedRef: { current: true },
      setCurrentPageId: vi.fn(),
    }));

    expect(clearPendingSaveIntent).toHaveBeenCalledTimes(1);
    expect(setError).toHaveBeenCalledWith(
      expect.stringContaining("서버가 확인할 준비가 되지 않아"),
    );
    expect(openWorkMetadataStep).toHaveBeenCalledWith("draft");
  });
});

const png = (length: number): string => `data:image/png;base64,${"A".repeat(length - 22)}`;

/** 그림 두 장이 든 한 쪽짜리 원고를 끝까지 저장할 수 있는 상태. `pictureBytes`는 그림을 적은 글의 크기다. */
function pictureSave(pictureBytes: number, overrides: Partial<StudioPageSavePipelineDeps> = {}) {
  const page = {
    id: "page-1", bg: "#ffffff", bgGrad: null, canvasH: 1_000,
    elements: [0, 1].map((index) => ({ id: `image-${index}`, type: "image", src: png(pictureBytes / 2), x: 0, y: 0, width: 10, height: 10, rotation: 0 })),
  };
  const spies = {
    captureReadyStageForPage: vi.fn(async () => ({ toDataURL: () => "data:image/png;base64,AA==" })),
    clearAutosaveDurableAuthority: vi.fn(),
    clearPendingSaveIntent: vi.fn(),
    openWorkMetadataStep: vi.fn(),
    setError: vi.fn(),
    setIsExporting: vi.fn(),
    setSaving: vi.fn(),
  };
  const deps = validationDeps({
    title: "1화", studioAuthUserId: "owner", workId: null, remixId: null, sourceProjectId: null, sourceDocumentId: null, autosaveKey: "draft",
    location: { state: null } as never, navigate: vi.fn(), linkedTitleId: null, linkedSeriesId: null, linkedChallengeId: null,
    currentStudioDocumentScopeRef: { current: { authScopeKey: "owner", workId: null } }, editorMountedRef: { current: true },
    pages: [page] as never, pagesHistoryRef: { current: [[page]] as never }, pagesHiRef: { current: 0 }, master: { elements: [] }, currentPageId: page.id,
    pendingStrokeCommitsRef: { current: null }, sharedDocumentSaveAbortRef: { current: null }, ownerDetailAbortRef: { current: null },
    collaborationOperationSyncRequired: false, studioCrdtAuthoritativeSaveBarrierRef: { current: null }, studioCrdtSceneRuntimeRef: { current: null },
    studioCrdtDocumentRef: { current: null }, masterEditMode: false, effScale: 1, webtoonTheme: "classic", panelGutter: 24, loadedWork: null,
    publishComplianceResult: { readyForDestinationReview: true, errors: [] },
    markStudioDocumentChanged: () => true, canApplyStudioMutation: () => true,
    captureStudioMutationTicket: () => ({ accessGeneration: 0, authScopeKey: "owner", documentGeneration: 0, workId: null }),
    collectPublishPreflightProvenance: () => [], buildPublishPreflightInput: vi.fn(),
    preserveStudioViewBeforeCapture: vi.fn(), hideStrokeGuide: vi.fn(), setCurrentPageId: () => true, setMasterEditMode: vi.fn(), setSelectedId: vi.fn(),
    setSharedDocumentNotice: vi.fn(), setSharedDocumentScope: vi.fn(), setLoadedWork: vi.fn(), setFxPanelOpen: vi.fn(),
    studioLifecycleDurableGenerationRef: { current: 0 }, studioRevisionProjectGenerationRef: { current: 0 }, studioLifecycleDurablePendingFingerprintRef: { current: "" },
    ...(spies as unknown as Partial<StudioPageSavePipelineDeps>),
    ...overrides,
  });
  return { deps, page, ...spies };
}

describe("runStudioPageSavePipeline size limit", () => {
  const MiB = 1024 * 1024;

  beforeEach(() => {
    vi.clearAllMocks();
    server.create.mockResolvedValue({ id: "work-1", revision: 1 });
  });

  /** 저장하지 않고 멈췄고, 원고와 화면이 저장하기 전으로 돌아왔는지. */
  function expectRefused(save: ReturnType<typeof pictureSave>, size: string): void {
    expect(save.setError).toHaveBeenLastCalledWith(expect.stringContaining(`${size} 이상이라 서버 저장 한도 15MB`));
    expect(server.create).not.toHaveBeenCalled();
    expect(server.sharedUpdate).not.toHaveBeenCalled();
    expect(save.clearAutosaveDurableAuthority).not.toHaveBeenCalled();
    // 제목을 채워도 저장되지 않으므로 작품 정보를 다시 묻지 않는다.
    expect(save.openWorkMetadataStep).not.toHaveBeenCalled();
    expect(save.setSaving).toHaveBeenLastCalledWith(false);
    expect(save.setIsExporting).toHaveBeenLastCalledWith(false);
    expect(save.deps.documentSaveInFlightRef.current).toBe(false);
  }

  it.each(["draft", "published"] as const)("stops a %s save before rendering any page when the pictures alone are too big", async (status) => {
    const save = pictureSave(20 * MiB);
    await runStudioPageSavePipeline(status, save.deps);
    expectRefused(save, "20MB");
    expect(save.captureReadyStageForPage).not.toHaveBeenCalled();
  });

  it("does not make a shared document wait for the server when the pictures alone are too big", async () => {
    const barrier = vi.fn();
    const save = pictureSave(20 * MiB, {
      workId: "work-1", sharedDocument: { role: "owner", revision: 3, document: { doc: {} } } as never,
      currentStudioDocumentScopeRef: { current: { authScopeKey: "owner", workId: "work-1" } },
      collaborationOperationSyncRequired: true, studioCrdtAuthoritativeSaveBarrierRef: { current: barrier },
    });
    await runStudioPageSavePipeline("draft", save.deps);
    expectRefused(save, "20MB");
    expect(barrier).not.toHaveBeenCalled();
    expect(save.captureReadyStageForPage).not.toHaveBeenCalled();
    expect(server.sharedMeta).not.toHaveBeenCalled();
  });

  it("still measures the whole body before sending when the pictures alone fit", async () => {
    const save = pictureSave(STUDIO_API_MAX_JSON_BYTES);
    await runStudioPageSavePipeline("draft", save.deps);
    expect(save.captureReadyStageForPage).toHaveBeenCalledOnce();
    expectRefused(save, "15.1MB");
  });

  it("saves a page that fits, and never estimates more than the body it sends", async () => {
    const save = pictureSave(2 * MiB);
    await runStudioPageSavePipeline("draft", save.deps);
    expect(save.captureReadyStageForPage).toHaveBeenCalledOnce();
    expect(server.create).toHaveBeenCalledOnce();
    const body = server.create.mock.calls[0]?.[0];
    expect(body.doc.pagesList).toEqual([save.page]);
    const estimate = studioEmbeddedDataBytes([[save.page], save.deps.master]);
    expect(estimate).toBe(2 * MiB);
    expect(estimate).toBeLessThan(studioApiJsonByteLength(body));
    expect(save.setError.mock.calls).toEqual([[null]]);
    expect(save.clearAutosaveDurableAuthority).toHaveBeenCalledOnce();
  });
});
