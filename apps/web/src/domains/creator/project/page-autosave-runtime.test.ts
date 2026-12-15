import { useI18n } from "@/shared/lib/i18n";
import * as bundleProduct from "../scene-3d/core-runtime/bg3d-six-pass/studio-bg3d-six-pass-bundle-product-authority";
import * as lineProduct from "../workspace/linked-3d-pass-product-authority";
import { createBg3dBundleProjectFixture, createBg3dBundleTestAuthority } from "../bg3d/studio-bg3d-bundle-project.test-fixture";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  hydrateStudioAiImageReferenceDocument,
  type StudioAiImageReferenceDocument,
} from "../ai/studio-ai-image-reference-roles";
import { createStudioDrawingPointerTransportController } from "../brush/studio-drawing-pointer-transport";
import { parseStudioAutosave, serializeStudioAutosave, studioAutosaveKey } from "../studio-autosave";
import { addStudioCommentThread, createEmptyStudioCommentsDocument } from "../review/comments";
import {
  restoreStudioAutosaveRecovery,
  type StudioAutosaveRestoreContext,
} from "./page-autosave-runtime";

import type { StudioAutosaveRecoveryCandidate } from "../storage/autosave-opfs-session";
import type { DrawEl } from "../studio-element-model";
import type { PageState } from "./page-state";

const SAVED_AT = "2026-09-07T12:00:00.000Z";
const REFERENCES = hydrateStudioAiImageReferenceDocument({
  version: 1,
  references: [{
    id: "style-reference",
    role: "style",
    asset: { assetId: "asset-1" },
    label: "스타일 참조",
    guidance: "선 질감만 참고",
  }],
});
const STROKE: DrawEl = {
  id: "kept-pen", type: "draw", brush: "pen", kind: "freehand", mode: "pen",
  stroke: "#7c5cfc", strokeWidth: 6, opacity: 1, points: [10, 20, 30, 40],
};

function recoveryFixture(options: {
  references?: StudioAiImageReferenceDocument | null;
  elements?: DrawEl[];
  authority?: StudioAutosaveRecoveryCandidate["authority"];
  otherContent?: boolean;
} = {}) {
  const page: PageState = {
    id: "saved-page", elements: options.elements ?? [], bg: "#ffffff", bgGrad: null, canvasH: 1080,
  };
  const comments = options.otherContent ? addStudioCommentThread(createEmptyStudioCommentsDocument(), {
    id: "comment-1", anchor: { type: "page", pageId: page.id },
    author: { displayName: "Artist" }, body: "복구할 댓글",
  }, new Date(SAVED_AT)) : createEmptyStudioCommentsDocument();
  const payload = parseStudioAutosave(serializeStudioAutosave({
    version: 2, savedAt: SAVED_AT, pagesList: [page], currentPageId: page.id,
    comments, master: { elements: options.otherContent ? [STROKE] : [] },
    ...(options.references === null ? {} : { aiImageReferences: options.references ?? REFERENCES }),
  }));
  if (!payload) throw new Error("Recovery fixture must pass the real autosave parser");
  const candidate: StudioAutosaveRecoveryCandidate = {
    key: studioAutosaveKey({}), authority: options.authority ?? "opfs-journal",
    savedAt: SAVED_AT, sequence: 2, revision: 2, payload,
  };
  let imageReferences = hydrateStudioAiImageReferenceDocument({
    version: 1,
    references: [{ id: "old-document-reference", role: "style", asset: { assetId: "old-asset" } }],
  });
  const context = {
    preserveCurrentDocument: vi.fn(async () => true),
    autosaveRecoveryCandidateRef: { current: candidate },
    canApplyStudioMutation: vi.fn(() => true),
    captureStudioMutationTicket: () => ({ authScopeKey: null, workId: null, accessGeneration: 0, documentGeneration: 0 }),
    collaborationDocumentLocked: false,
    collaborationLockMessage: () => "Locked",
    drawingPointerTransportRef: { current: createStudioDrawingPointerTransportController() },
    drawingRef: { current: null as DrawEl | null },
    hydrateStudioSidecarDocuments: vi.fn(),
    pages: [] as PageState[],
    pagesHiRef: { current: 0 },
    pagesHistoryCommandJournalRef: { current: null },
    pagesHistoryRef: { current: [[]] as PageState[][] },
    pendingStrokeCommitsRef: { current: null },
    prepareStudioDocumentReplacement: () => true,
    resetAdvancedFillForDocumentReplacement: vi.fn(),
    resetStudioHistoryJournal: vi.fn(),
    resetStudioHistoryRetention: vi.fn(),
    setAiProvenance: vi.fn(),
    setAutosaveRestoreBlockedReason: vi.fn(),
    setCurrentPageId: vi.fn(),
    setDescription: vi.fn(),
    setError: vi.fn(),
    setHasAutosave: vi.fn(),
    setMaster: vi.fn(),
    setPagesHi: vi.fn(),
    setPagesHistory: vi.fn(),
    setPanelGutter: vi.fn(),
    setPublicationAnalytics: vi.fn(),
    setPublishAiDisclosure: vi.fn(),
    setPublishAiUsage: vi.fn(),
    setPublishCompliance: vi.fn(),
    setPublishPackageCredits: vi.fn(),
    setPublishPackageSettings: vi.fn(),
    setPublishProfile: vi.fn(),
    setReferenceBoard: vi.fn(),
    setReleaseSchedule: vi.fn(),
    setScenarioImageReferenceDocumentState: vi.fn((next: StudioAiImageReferenceDocument) => {
      imageReferences = next;
    }),
    setStudioComments: vi.fn(),
    setTagsText: vi.fn(),
    setTitle: vi.fn(),
    setWebtoonTheme: vi.fn(),
    sharedDocument: null,
    workId: null,
  } satisfies StudioAutosaveRestoreContext;
  return { context, candidate, page, comments, readImageReferences: () => imageReferences };
}

describe("autosave recovery hydrates AI references with the selected durable document", () => {
  it.each(["opfs-journal", "sqlite-fallback"] as const)("restores a document containing only AI references from %s", async (authority) => {
    const fixture = recoveryFixture({ authority });

    await restoreStudioAutosaveRecovery(fixture.context);

    expect(fixture.context.setError).not.toHaveBeenCalled();
    expect(fixture.readImageReferences()).toEqual(REFERENCES);
    expect(fixture.context.pagesHistoryRef.current[0]?.[0]?.elements).toEqual([]);
    expect(fixture.context.setMaster).toHaveBeenCalledExactlyOnceWith({ elements: [] });
    expect(fixture.context.setStudioComments).toHaveBeenCalledExactlyOnceWith({ version: 1, threads: [] });
    expect(fixture.context.autosaveRecoveryCandidateRef.current).toBeNull();
    expect(fixture.context.setHasAutosave).toHaveBeenLastCalledWith(false);
  });

  it("restores references, existing ink, master and comments from the same selected snapshot", async () => {
    const fixture = recoveryFixture({ elements: [STROKE], otherContent: true });

    await restoreStudioAutosaveRecovery(fixture.context);

    expect(fixture.readImageReferences()).toEqual(REFERENCES);
    expect(fixture.context.pagesHistoryRef.current[0]?.[0]?.elements).toEqual([STROKE]);
    expect(fixture.context.setStudioComments).toHaveBeenCalledExactlyOnceWith(fixture.comments);
    expect(fixture.context.setMaster).toHaveBeenCalledExactlyOnceWith({ elements: [STROKE] });
    expect(fixture.context.setCurrentPageId).toHaveBeenCalledExactlyOnceWith(fixture.page.id);
  });

  it("clears a previous document's references when the selected legacy snapshot has none", async () => {
    const fixture = recoveryFixture({ references: null });
    expect(fixture.readImageReferences().references).toHaveLength(1);

    await restoreStudioAutosaveRecovery(fixture.context);

    expect(fixture.readImageReferences()).toEqual({ version: 1, references: [] });
    expect(fixture.context.setHasAutosave).toHaveBeenLastCalledWith(false);
  });

  it.each(["document-changed", "drawing-started"] as const)("preserves references and the recovery candidate when %s during preparation", async (reason) => {
    const fixture = recoveryFixture();
    const before = fixture.readImageReferences();
    const recovery = restoreStudioAutosaveRecovery(fixture.context);
    if (reason === "document-changed") fixture.context.canApplyStudioMutation.mockReturnValue(false);
    else fixture.context.drawingRef.current = STROKE;

    await recovery;

    expect(fixture.context.setError).toHaveBeenCalledOnce();
    expect(fixture.readImageReferences()).toBe(before);
    expect(fixture.context.setScenarioImageReferenceDocumentState).not.toHaveBeenCalled();
    expect(fixture.context.setPagesHistory).not.toHaveBeenCalled();
    expect(fixture.context.autosaveRecoveryCandidateRef.current).toBe(fixture.candidate);
    expect(fixture.context.setHasAutosave).not.toHaveBeenCalled();
  });

  it("does not hydrate references from an untrusted browser compatibility snapshot", async () => {
    const fixture = recoveryFixture({ authority: "browser-storage-compatibility" });
    const before = fixture.readImageReferences();

    await restoreStudioAutosaveRecovery(fixture.context);

    expect(fixture.readImageReferences()).toBe(before);
    expect(fixture.context.setScenarioImageReferenceDocumentState).not.toHaveBeenCalled();
    expect(fixture.context.setAutosaveRestoreBlockedReason).toHaveBeenCalledExactlyOnceWith("legacy-unversioned");
    expect(fixture.context.autosaveRecoveryCandidateRef.current).toBe(fixture.candidate);
  });
});


describe("preserve the current drawing before continuing an older one", () => {
  it("does not replace pages until the safety copy has been acknowledged", async () => {
    const fixture = recoveryFixture({ elements: [STROKE] });
    let complete!: (ok: boolean) => void;
    fixture.context.preserveCurrentDocument.mockImplementation(() => new Promise((resolve) => { complete = resolve; }));
    const restoring = restoreStudioAutosaveRecovery(fixture.context);
    await vi.waitFor(() => expect(fixture.context.preserveCurrentDocument).toHaveBeenCalledOnce());
    expect(fixture.context.setPagesHistory).not.toHaveBeenCalled();
    expect(fixture.context.autosaveRecoveryCandidateRef.current).toBe(fixture.candidate);
    complete(true);
    await restoring;
    expect(fixture.context.setPagesHistory).toHaveBeenCalledOnce();
  });
  it.each(["ko", "en"] as const)("보관 확인이 거절되면 %s로 다른 탭의 저장 완료 후 재시도를 안내한다", async (lang) => {
    const previous = useI18n.getState().lang;
    try {
      useI18n.setState({ lang });
      const fixture = recoveryFixture();
      fixture.context.preserveCurrentDocument.mockResolvedValue(false);
      await restoreStudioAutosaveRecovery(fixture.context);
      expect(fixture.context.setError).toHaveBeenCalledWith(expect.stringMatching(
        lang === "ko" ? /다른 스튜디오 탭이 있다면.*저장을 마치고 닫은 뒤 다시/ : /If another Studio tab is open, finish saving there, close it, and retry here/u,
      ));
      expect(fixture.context.setPagesHistory).not.toHaveBeenCalled();
      expect(fixture.context.autosaveRecoveryCandidateRef.current).toBe(fixture.candidate);
    } finally { useI18n.setState({ lang: previous }); }
  });
  it.each(["refused", "failed"])("keeps both drawings when the safety copy is %s", async (reason) => {
    const fixture = recoveryFixture();
    if (reason === "failed") fixture.context.preserveCurrentDocument.mockRejectedValue(new Error("quota"));
    else fixture.context.preserveCurrentDocument.mockResolvedValue(false);
    await restoreStudioAutosaveRecovery(fixture.context);
    expect(fixture.context.setPagesHistory).not.toHaveBeenCalled();
    expect(fixture.context.setTitle).not.toHaveBeenCalled();
    expect(fixture.context.setMaster).not.toHaveBeenCalled();
    expect(fixture.context.autosaveRecoveryCandidateRef.current).toBe(fixture.candidate);
    expect(fixture.context.setError).toHaveBeenCalledOnce();
  });
  it.each(["candidate", "document", "stroke"])("does not apply an outdated restore when %s changes during the safety copy", async (reason) => {
    const fixture = recoveryFixture();
    fixture.context.preserveCurrentDocument.mockImplementation(async () => {
      if (reason === "candidate") fixture.context.autosaveRecoveryCandidateRef.current = { ...fixture.candidate };
      if (reason === "document") fixture.context.canApplyStudioMutation.mockReturnValue(false);
      if (reason === "stroke") fixture.context.drawingRef.current = STROKE;
      return true;
    });
    await restoreStudioAutosaveRecovery(fixture.context);
    expect(fixture.context.setPagesHistory).not.toHaveBeenCalled();
    expect(fixture.context.setHasAutosave).not.toHaveBeenCalled();
    expect(fixture.context.setError).toHaveBeenCalledOnce();
  });
});


describe("6패스 자동저장 실제 복구 입구", () => {
  beforeEach(() => vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 1, height: 1, close: vi.fn() }))));
  afterEach(() => vi.unstubAllGlobals());
  it("retained 전체 본문 검증 뒤에만 실제 원고 history를 교체한다", async () => {
    const f = await createBg3dBundleProjectFixture(true); const r = recoveryFixture();
    r.context.autosaveRecoveryCandidateRef.current = { ...r.candidate, payload: { version: 5, savedAt: SAVED_AT, pagesList: f.project.pagesList } };
    const bundle = vi.spyOn(bundleProduct, "acquireStudioBg3dSixPassBundleProductAuthority").mockResolvedValue(f.authority);
    const line = vi.spyOn(lineProduct, "acquireStudioLinked3dPassProductAuthority").mockResolvedValue(f.authority);
    try {
      await restoreStudioAutosaveRecovery(r.context);
      expect(r.context.setError).not.toHaveBeenCalled();
      expect(r.context.setPagesHistory).toHaveBeenCalledOnce();
      expect(r.context.pagesHistoryRef.current[0][0].bg3dLtBundles).toEqual(f.state);
      expect(r.context.autosaveRecoveryCandidateRef.current).toBeNull();
    } finally { bundle.mockRestore(); line.mockRestore(); }
  });
  it("기존 기기 본문이 사라지면 복구 후보·현재 원고를 보존하고 적용하지 않는다", async () => {
    const f = await createBg3dBundleProjectFixture(); const r = recoveryFixture();
    const candidate = { ...r.candidate, payload: { version: 5 as const, savedAt: SAVED_AT, pagesList: f.project.pagesList } };
    r.context.autosaveRecoveryCandidateRef.current = candidate;
    const bundle = vi.spyOn(bundleProduct, "acquireStudioBg3dSixPassBundleProductAuthority").mockResolvedValue(createBg3dBundleTestAuthority());
    try {
      await restoreStudioAutosaveRecovery(r.context);
      expect(r.context.setError).toHaveBeenCalled(); expect(r.context.setPagesHistory).not.toHaveBeenCalled();
      expect(r.context.preserveCurrentDocument).not.toHaveBeenCalled(); expect(r.context.autosaveRecoveryCandidateRef.current).toBe(candidate);
    } finally { bundle.mockRestore(); }
  });
  it("동일 복구 후보에 대해 동시에 두 번 호출되면 중복 보존·적용을 막는다", async () => {
    const r = recoveryFixture();
    await Promise.all([
      restoreStudioAutosaveRecovery(r.context),
      restoreStudioAutosaveRecovery(r.context),
    ]);
    expect(r.context.preserveCurrentDocument).toHaveBeenCalledOnce();
    expect(r.context.setPagesHistory).toHaveBeenCalledOnce();
  });

  it("안전 사본 작성이 AbortError로 취소되면 실패 배너를 띄우지 않고 현재 원고·undo/redo·복구 후보를 보존한다", async () => {
    const fixture = recoveryFixture({ elements: [STROKE] });
    const activePage: PageState = { id: "active-page", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 };
    const undoStep: PageState = { id: "active-page", elements: [STROKE], bg: "#ffffff", bgGrad: null, canvasH: 1080 };
    fixture.context.pagesHistoryRef.current = [[activePage], [undoStep]];
    fixture.context.pagesHiRef.current = 1;
    fixture.context.preserveCurrentDocument.mockRejectedValue(
      new DOMException("사용자 취소", "AbortError"),
    );

    await restoreStudioAutosaveRecovery(fixture.context);

    expect(fixture.context.setError).toHaveBeenCalledExactlyOnceWith(null);
    expect(fixture.context.setPagesHistory).not.toHaveBeenCalled();
    expect(fixture.context.pagesHistoryRef.current).toEqual([[activePage], [undoStep]]);
    expect(fixture.context.pagesHiRef.current).toBe(1);
    expect(fixture.context.autosaveRecoveryCandidateRef.current).toBe(fixture.candidate);
  });

  it("복구 적용 도중 예외가 발생하면 undo/redo 히스토리와 복구 후보를 원래 상태로 보존한다", async () => {
    const fixture = recoveryFixture({ elements: [STROKE] });
    const activePage: PageState = { id: "active-page", elements: [], bg: "#ffffff", bgGrad: null, canvasH: 1080 };
    const undoStep: PageState = { id: "active-page", elements: [STROKE], bg: "#ffffff", bgGrad: null, canvasH: 1080 };
    fixture.context.pagesHistoryRef.current = [[activePage], [undoStep]];
    fixture.context.pagesHiRef.current = 1;
    fixture.context.setMaster.mockImplementation(() => {
      throw new Error("master apply failed");
    });

    await restoreStudioAutosaveRecovery(fixture.context);

    expect(fixture.context.setError).toHaveBeenCalledExactlyOnceWith("이전 그림을 열지 못했어요.");
    expect(fixture.context.pagesHistoryRef.current).toEqual([[activePage], [undoStep]]);
    expect(fixture.context.pagesHiRef.current).toBe(1);
    expect(fixture.context.autosaveRecoveryCandidateRef.current).toBe(fixture.candidate);
  });
});


