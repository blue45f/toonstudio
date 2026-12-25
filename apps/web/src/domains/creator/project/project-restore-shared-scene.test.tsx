// @vitest-environment jsdom
/** 공유 원고를 연 채로 복원하면 그 내용이 공유 원고에도 들어가는지. 네트워크와 저장소, 화면 상태만 바꿔 끼운다. */
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useProjectRestoreSlice } from "../cuttoon-editor/slices/useProjectRestoreSlice";
import { bindStudioCrdtFrontierReconciliation } from "../live/studio-crdt-frontier-reconciliation-binding";
import { StudioCrdtDocument } from "../live/studio-crdt-document";
import { reconcileStudioCrdtSceneGraphHistory } from "../live/studio-crdt-history";
import { reconcileStudioCrdtSceneGraphPages } from "../live/studio-crdt-page-bridge";
import { assertStudioCrdtRestorableRemovals, publishStudioCrdtSceneGraphDiff } from "../live/studio-crdt-scene-publisher";
import { createStudioCrdtTransitionPublisher } from "../studio-cuttoon-editor/runtime/createStudioCrdtTransitionPublisher";
import { createStudioDeferredStrokeCommitEngine } from "../studio-cuttoon-editor/studio-deferred-stroke-commit";

import { serializeStudioProjectFile } from "./project-file";

import type { PageState } from "./page-state";
import type { DrawEl, El, TextEl } from "../studio-element-model";

const server = vi.hoisted(() => ({ revision: 2, works: new Map<number, unknown>() }));
vi.mock("@/platform/creator-client", async (original) => ({
  ...(await original<object>()),
  // 서버는 저장본만 그 버전으로 바꾸고, 함께 편집하는 문서는 건드리지 않는다.
  restoreWorkRevision: async (_workId: string, revision: number) => {
    server.revision += 1;
    server.works.set(server.revision, server.works.get(revision));
    return { id: "work-1", revision: server.revision };
  },
  getWork: async () => ({ id: "work-1", revision: server.revision, format: "cuttoon", title: "작품", description: "", tags: [], doc: server.works.get(server.revision) }),
  listWorkRevisions: async () => [],
}));
vi.mock("../workspace/shared-document-client", async (original) => ({
  ...(await original<object>()), getStudioSharedDocument: async () => ({ revision: server.revision, role: "owner" }),
}));
vi.mock("../workspace/checkpoint-loader", async (original) => ({ ...(await original<object>()), createDurableStudioCheckpoint: async () => [] }));
vi.mock("../workspace/destructive-action-preview", async (original) => ({ ...(await original<object>()), confirmStudioDestructiveAction: async () => true }));

const text = (x: number): TextEl => ({ id: "text", type: "text", text: "대사", x, y: 0, width: 80, fontSize: 20, fill: "#111111", rotation: 0 });
const ink = (id: string): DrawEl => ({ id, type: "draw", kind: "freehand", points: [10, 10, 30, 30], stroke: "#000000", strokeWidth: 10 });
const page = (id: string, elements: El[], extra: Partial<PageState> = {}): PageState => ({ id, bg: "#ffffff", bgGrad: null, canvasH: 1000, elements, ...extra });

/** 이 흐름과 상관없는 화면 상태는 빈 ref와 빈 함수로 채운다. */
function screenState(known: Record<string, unknown> = {}): never {
  const made = new Map<PropertyKey, unknown>();
  return new Proxy(known, {
    get(target, key) {
      if (typeof key === "symbol" || key in target) return Reflect.get(target, key);
      if (!made.has(key)) made.set(key, key.endsWith("Ref") ? { current: null } : /^(?!set).*(?:Busy|Loading|Locked|Open)$/u.test(key) ? false : vi.fn());
      return made.get(key);
    },
  }) as never;
}

const closers: (() => void)[] = [];
afterEach(() => { for (const close of closers.splice(0).reverse()) close(); });

/** 저장된 원고를 연 편집기. 커밋, 발행, 받은 변경을 합치는 묶음이 모두 실제 구현이다. */
function openEditor(savedPages: PageState[]) {
  const document = new StudioCrdtDocument();
  const errors: string[] = [];
  const reportError = (message: string | null) => { if (message) errors.push(message); };
  const runtime = {
    publish: publishStudioCrdtSceneGraphDiff, assertRestorableRemovals: assertStudioCrdtRestorableRemovals,
    reconcilePages: reconcileStudioCrdtSceneGraphPages, reconcileHistory: reconcileStudioCrdtSceneGraphHistory,
  };
  const refs = {
    editorMountedRef: { current: true }, documentSaveInFlightRef: { current: false }, revisionRef: { current: 0 },
    collaborationAccessRef: { current: { locked: false, documentGeneration: 0, accessGeneration: 0, authScopeKey: "owner", workId: "work-1" } },
    pagesHiRef: { current: 0 }, pagesHistoryRef: { current: [structuredClone(savedPages)] }, currentPageIdRef: { current: savedPages[0]?.id },
    studioCrdtDocumentRef: { current: document }, studioCrdtSceneRuntimeRef: { current: runtime as never },
    drawingRef: { current: null }, drawingPointerTransportRef: { current: { getSession: () => null } },
    pendingStrokeCommitsRef: { current: null }, flushPendingStrokeCommitsRef: { current: () => true },
  };
  const lockStudioMutationsNow = vi.fn(), setDocumentReloadRequired = vi.fn();
  const publisher = createStudioCrdtTransitionPublisher({
    actorId: "owner", automaticRasterPublicationEnabled: false, getDocument: () => document, getRuntime: () => runtime as never, reportError, reportNotice: vi.fn(),
  });
  const publishReplacement = vi.fn(publisher.publishSceneTransition);
  const stopBinding = bindStudioCrdtFrontierReconciliation({
    document, runtimeRef: refs.studioCrdtSceneRuntimeRef, mountedRef: refs.editorMountedRef, pagesHistoryRef: refs.pagesHistoryRef, pagesHiRef: refs.pagesHiRef,
    revisionRef: refs.revisionRef, accessRef: refs.collaborationAccessRef as never, hydrator: { readySources: () => new Map() }, workId: "work-1",
    reportError, rebase: vi.fn(), setHistory: vi.fn(), setReconciled: vi.fn(),
  });
  closers.push(() => { stopBinding(); document.destroy(); });
  const pages = (): PageState[] => refs.pagesHistoryRef.current[refs.pagesHiRef.current] ?? [];
  const engine = () => createStudioDeferredStrokeCommitEngine(screenState({
    ...refs, activePage: pages()[0], pages: pages(), elements: pages()[0]?.elements ?? [], studioRevisionProjectGenerationRef: refs.revisionRef,
    publishStudioCrdtSceneTransition: publisher.publishSceneTransition, setError: reportError, masterEditMode: false, advancedFillApplyingRef: { current: false },
  }));
  const { result } = renderHook(() => useProjectRestoreSlice({
    props: { remixId: null } as never,
    editorNavigationCrdtSlice: screenState({
      ...refs, publishStudioCrdtSceneTransitionRef: { current: publishReplacement }, setError: reportError, t: (_key: string, fallback: string) => fallback,
      workId: "work-1", studioAuthUserId: "owner", loggedIn: true, workHydrated: true, sharedDocument: { role: "owner", revision: 2 }, autosaveKey: "autosave", checkpointKey: "checkpoint",
      canApplyStudioMutation: () => true, captureStudioMutationTicket: () => ({}), studioRevisionProjectGenerationRef: refs.revisionRef,
      currentStudioDocumentScopeRef: { current: { authScopeKey: "owner", workId: "work-1" } },
      lockStudioMutationsNow, setDocumentReloadRequired, markStudioDocumentChanged: () => { refs.revisionRef.current += 1; return true; }, pages: pages(), currentPageId: "A", activePage: pages()[0], activePageIndex: 0, master: { elements: [] },
    }),
    artboardMacroSlice: screenState({ ensureSharedDocumentAvailableForExport: () => true, serverCurrentRevision: 2, loadedWork: null, autoActionSet: null, autoActionPlan: null, autoActionScope: "page" }),
    workspacePanelsSlice: screenState({ isMobile: false }), workspacePersistenceSlice: screenState({ ensureProjectBackupAvailable: () => true, initialRecoveryAdmission: screenState() }),
    sceneRecoveryTimelineSlice: screenState(), quickStartViewportSlice: screenState({ title: "작품", pendingInterchangeImport: null }), documentAutosaveSlice: screenState(),
    inkSurfaceHandoffSlice: screenState({ prepareStudioDocumentReplacement: () => true }), webGpuRecoverySlice: screenState(), deferredStrokeCommitSlice: screenState(),
    canvasToolsAndExportSlice: screenState(), pageCommitAndSharingSlice: screenState(), authoringHistorySlice: screenState(), layerMaskSlice: screenState(),
    drawingSessionSlice: screenState(), quickActionsAndExportSlice: screenState({ currentStudioProjectSnapshot: () => ({}) }), forwardSlots: {} as never,
  }));
  /** 함께 편집하는 사람이 보는 원고. */
  const peerPages = (): PageState[] => {
    const peer = new StudioCrdtDocument(document.encodeStateAsUpdate());
    closers.push(() => { peer.destroy(); });
    return reconcileStudioCrdtSceneGraphPages<El, PageState>(savedPages, peer.getStrokes({ includeDeleted: true }), peer.getSceneElements({ includeDeleted: true }), peer.getPages(true),
      peer.getLayerGroups({ includeDeleted: true })).pages;
  };
  return { errors, pages, peerPages, document, publishReplacement, lockStudioMutationsNow, setDocumentReloadRequired, engine, restore: result.current, draw: (id: string) => engine().commit([...pages()[0]?.elements ?? [], ink(id)]) };
}

const shown = (pages: PageState[]) => pages.map(({ id, bg, note, guideColor, elements }) => ({
  id, bg, note, guideColor, elements: elements.map((element) => ("x" in element && typeof element.x === "number" ? `${element.id}@${element.x}` : element.id)),
}));
const HEADER = { version: 2, title: "작품", description: "", tagsText: "", currentPageId: "A" } as const;
/** 되돌리는 세 가지 길. 모두 같은 함수로 원고를 갈아 끼운다. */
const WAYS = {
  "서버 버전": async ({ restore }: ReturnType<typeof openEditor>, pagesList: PageState[]) => {
    server.revision = 2;
    server.works = new Map<number, unknown>([[1, { pagesList, currentPageId: "A" }], [2, { pagesList: [], currentPageId: "A" }]]);
    return restore.restoreServerRevision({ revision: 1, restoredFromRevision: null, createdAt: "2026-12-01T00:00:00.000Z" } as never, 2);
  },
  "복구 지점": async ({ restore }: ReturnType<typeof openEditor>, pagesList: PageState[]) => {
    await restore.restoreNamedCheckpoint({ id: "c1", name: "지점", createdAt: "2026-12-01T00:00:00.000Z", payload: { ...HEADER, pagesList } } as never);
    return true;
  },
  "프로젝트 파일": async ({ restore }: ReturnType<typeof openEditor>, pagesList: PageState[]) => {
    const file = new File([serializeStudioProjectFile({ ...HEADER, pagesList })], "backup.json", { type: "application/json" });
    await restore.handleImportProject({ currentTarget: { files: [file], value: "" } } as never);
    return true;
  },
} as const;

describe.each(Object.entries(WAYS).filter(([name]) => name !== "서버 버전"))("공유 원고를 연 채 %s에서 되살리기", (_name, restoreFrom) => {
  it("되살린 설정과 자리가 이어서 그은 획에 지워지지 않고, 함께 편집하는 사람에게도 간다", async () => {
    const saved = [page("A", [text(5)], { note: "메모", guideColor: "#aa0000" })];
    const editor = openEditor(saved);
    expect(editor.engine().commitPages([page("A", [text(300)], { bg: "#222222" })])).toBe(true);
    expect(await restoreFrom(editor, saved)).toBe(true);
    await vi.waitFor(() => { expect(shown(editor.pages())).toEqual(shown(saved)); });
    expect(shown(editor.peerPages())).toEqual(shown(saved));
    expect(editor.publishReplacement).toHaveBeenCalledTimes(1);
    editor.draw("new");
    const drawn = [{ ...saved[0], elements: [text(5), ink("new")] }] as PageState[];
    expect([shown(editor.pages()), shown(editor.peerPages())]).toEqual([shown(drawn), shown(drawn)]);
    expect(editor.errors).toEqual([]);
  });

  it("지운 획과 쪽도 되살아난다", async () => {
    const saved = [page("A", [ink("first"), text(5)]), page("B", [ink("second")])];
    const editor = openEditor(saved);
    expect(editor.engine().commitPages([page("A", [text(5)])])).toBe(true);
    expect(await restoreFrom(editor, saved)).toBe(true);
    await vi.waitFor(() => { expect(shown(editor.pages())).toEqual(shown(saved)); });
    editor.draw("new");
    const drawn = [page("A", [ink("first"), text(5), ink("new")]), page("B", [ink("second")])];
    expect([shown(editor.pages()), shown(editor.peerPages())]).toEqual([shown(drawn), shown(drawn)]);
  });
});

it("공유 원고가 받지 못하는 로컬 복구 지점은 적용하지 않고 까닭을 알린다", async () => {
  const saved = [page("A", [text(5)])];
  const editor = openEditor(saved);
  const damaged = page("A", [text(300)], { note: "가".repeat(4_000) });
  await WAYS["복구 지점"](editor, [damaged]);
  expect(shown(editor.pages())).toEqual(shown(saved));
  expect(editor.errors).not.toEqual([]);
});

it("이미 커밋된 서버 버전을 불러오면서 로컬과 다른 장면을 새 변경으로 보내지 않는다", async () => {
  const saved = [page("A", [text(5)])];
  const editor = openEditor(saved);
  // The local editor has a divergent scene. The server restore has committed an aligned
  // durable revision, but a remote peer update or pending local edit may not be reconciled.
  expect(editor.engine().commitPages([page("A", [text(300)])])).toBe(true);
  const before = editor.document.encodeStateAsUpdate();
  const applied = await WAYS["서버 버전"](editor, saved);
  expect(editor.document.encodeStateAsUpdate()).toEqual(before);
  expect(editor.publishReplacement).not.toHaveBeenCalled();
  expect(applied).toBe(false);
  expect(editor.lockStudioMutationsNow).toHaveBeenCalled();
  expect(editor.setDocumentReloadRequired).toHaveBeenCalledWith(true);
  expect(shown(editor.pages())).toEqual(shown([page("A", [text(300)])]));
});

it("일치하는 공동 원고의 서버 복원을 새 CRDT 변경 없이 불러온다", async () => {
  const saved = [page("A", [text(5)])];
  const editor = openEditor(saved);
  expect(editor.engine().commitPages([page("A", [text(300)])])).toBe(true);
  expect(editor.engine().commitPages(saved)).toBe(true);
  const before = editor.document.encodeStateAsUpdate();
  expect(await WAYS["서버 버전"](editor, saved)).toBe(true);
  expect(editor.document.encodeStateAsUpdate()).toEqual(before);
  expect(editor.publishReplacement).not.toHaveBeenCalled();
  expect(shown(editor.pages())).toEqual(shown(saved));
  expect(editor.lockStudioMutationsNow).not.toHaveBeenCalled();
});

it("공동 변경 기록이 없는 서버 복원은 새 CRDT 변경 없이 적용한다", async () => {
  const editor = openEditor([page("A", [text(300)])]);
  const saved = [page("A", [text(5)])];
  const before = editor.document.encodeStateAsUpdate();
  expect(await WAYS["서버 버전"](editor, saved)).toBe(true);
  expect(editor.document.encodeStateAsUpdate()).toEqual(before);
  expect(editor.publishReplacement).not.toHaveBeenCalled();
  expect(shown(editor.pages())).toEqual(shown(saved));
});
