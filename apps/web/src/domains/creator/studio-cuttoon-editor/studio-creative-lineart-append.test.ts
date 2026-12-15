// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isStudioEditorMutationContinuationAllowed, studioEditorInstanceKey, type StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { DrawEl, El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import { createStudioProjectWithInitialDocument } from "../project/project-creation";
import { readStudioProjectDocuments, studioProjectDocumentStorageKey } from "../project/project-document-reader";
import { readStudioProjectLibrary, STUDIO_PROJECT_LIBRARY_STORAGE_KEY } from "../project/project-library-reader";
import { resolveStudioLocalDocumentSource } from "../studio-local-document-source";
import { parseStudioWorkspaceRoute, studioWorkspaceDocumentIdentity, type StudioWorkspaceRoute } from "../project/workspace-route";
import { createStudioLineartHandoffStore } from "../generative/creative-tools/creative-lineart-handoff";
import { traceCreativeLineart, type CreativeLineartTrace } from "../generative/creative-tools/creative-lineart-trace";
import { appendStudioCreativeLineart, studioLineartEditorReady, studioLineartPageBinding, type StudioLineartDocument, type StudioLineartEditor } from "./studio-creative-lineart-append";

vi.mock("../generative/creative-tools/creative-lineart-trace", async (original) => ({
  ...await original<typeof import("../generative/creative-tools/creative-lineart-trace")>(), traceCreativeLineart: vi.fn(),
}));

const geometry: DrawEl = { id: "engine-output", type: "draw", kind: "freehand", mode: "pen",
  points: [0, 0, 8, 0, 8, 8, 0, 8, 0, 0], stroke: "#000000", strokeWidth: 1, fill: "#000000" };
const result: CreativeLineartTrace = { elements: [geometry], svg: '<svg><path d="M0 0 L8 0 L8 8 Z" /></svg>', width: 8, height: 8, sampledWidth: 8, sampledHeight: 8 };
function routeFor(kind: "work" | "local"): StudioWorkspaceRoute {
  const href = kind === "local" ? createStudioProjectWithInitialDocument(localStorage, {
    title: "선화 대상 원고", kind: "illustration", createdAt: "2026-12-10T00:00:00.000Z",
  }).href : "/studio/work/saved-work/canvas";
  const url = new URL(href, "https://toonstudio.test");
  const parsed = parseStudioWorkspaceRoute({ pathname: url.pathname, search: url.search });
  if (!parsed.valid) throw new Error("유효한 원고 경로가 필요합니다.");
  return resolveStudioLocalDocumentSource(parsed, localStorage, url.search).route;
}
function documentFor(route: StudioWorkspaceRoute): StudioLineartDocument {
  return { documentKey: studioEditorInstanceKey({ authScopeKey: "owner", workId: route.workId, remixId: route.remixSourceWorkId,
    canonicalDocumentIdentity: route.projectId && route.documentId ? studioWorkspaceDocumentIdentity(route) : null }),
    projectId: route.projectId, documentId: route.documentId, workId: route.workId, remixId: route.remixSourceWorkId, draftId: route.draftId };
}
function fixture(kind: "work" | "local" = "work") {
  const route = routeFor(kind); const document = documentFor(route); let currentDocument: StudioLineartDocument | null = document;
  const original: El = { id: "original", type: "frame", x: 0, y: 0, width: 100, height: 100 };
  const page: PageState = { id: "page-a", elements: [original], canvasH: 500, bg: "#ffffff", bgGrad: null };
  const ticket: StudioEditorMutationTicket = { authScopeKey: "owner", workId: route.workId, accessGeneration: 2, documentGeneration: 3 };
  let clock = 0; let saving = false;
  const store = createStudioLineartHandoffStore(() => clock);
  const source = new Blob(["fixture-source"], { type: "image/png" });
  const pending = store.prepare({ ownerId: "owner", sourceProjectId: "media-project", name: "source.png", blob: source });
  const commit = vi.fn<StudioLineartEditor["commit"]>().mockReturnValue(true);
  const editor: StudioLineartEditor = { studioAuthUserId: "owner", studioRoute: route, workId: route.workId, title: "원고", currentPageId: "page-a",
    currentPageIdRef: { current: "page-a" }, pagesHistoryRef: { current: [[page], [page]] }, pagesHiRef: { current: 1 }, pagesHi: 1,
    importWorkspaceReady: true, collaborationDocumentLocked: false, pageEditLocked: false, masterEditMode: false,
    captureStudioMutationTicket: () => ({ ...ticket }), canApplyStudioMutation: (requested) => !saving && isStudioEditorMutationContinuationAllowed(requested, {
      ...ticket, mounted: true, aborted: false, locked: editor.collaborationDocumentLocked,
    }), commit, setSelectedId: vi.fn(), setTool: vi.fn() };
  const controller = new AbortController();
  const run = () => appendStudioCreativeLineart({ id: pending.id, editor: () => editor, document: () => currentDocument, signal: controller.signal, store });
  return { page, original, ticket, store, source, pending, editor, commit, controller, run, document,
    setDocument: (next: StudioLineartDocument | null) => { currentDocument = next; },
    expire: () => { clock = 600_001; }, changeDocument: () => { currentDocument = { ...document, documentKey: "other-project/document" }; }, save: () => { saving = true; } };
}
beforeEach(() => { localStorage.clear(); vi.mocked(traceCreativeLineart).mockReset().mockResolvedValue(result); });
afterEach(() => { vi.restoreAllMocks(); });

describe("선화 전달의 기존 원고 명령 권한", () => {
  it("같은 history frontier의 최신 레이어 변경·삭제를 보존해 한 번 append하고 원본 geometry를 변경하지 않는다", async () => {
    const f = fixture(); const waiting = Promise.withResolvers<CreativeLineartTrace>();
    vi.mocked(traceCreativeLineart).mockReturnValueOnce(waiting.promise);
    const run = f.run(); const added: El = { ...f.original, id: "remote-layer" };
    f.ticket.documentGeneration += 1;
    f.editor.pagesHistoryRef.current = [[f.page], [{ ...f.page, elements: [added] }]];
    waiting.resolve(result); const receipt = await run;
    expect(f.commit).toHaveBeenCalledOnce(); const next = f.commit.mock.calls[0]?.[0];
    expect(next?.[0]).toBe(added); expect(next?.some((element) => element.id === "original")).toBe(false);
    expect(next?.[1]).toMatchObject({ id: receipt.firstId, type: "draw", kind: "freehand", fill: "#000000" });
    expect(f.commit.mock.calls[0]?.[2]).toBe("page-a"); expect(next?.filter((element) => element.type === "image")).toHaveLength(0);
    expect(geometry.points).toEqual([0, 0, 8, 0, 8, 8, 0, 8, 0, 0]);
    expect(f.store.get(f.pending.id, "owner")?.blob).toBe(f.source);
  });

  it.each([{ width: 1920, left: 956 }, { width: 100, left: 46 }])("폭 $width px 대지의 중심에 선화를 배치한다", async ({ width, left }) => {
    const f = fixture();
    f.editor.pagesHistoryRef.current = [[f.page], [{ ...f.page, canvasW: width }]];
    await f.run();
    expect(f.commit.mock.calls[0]?.[0][1]).toMatchObject({
      type: "draw", points: [left, 246, left + 8, 246, left + 8, 254, left, 254, left, 246],
    });
  });

  it("폭이 생략된 이전 원고에 720px을 명시해도 같은 페이지로 인식하고 같은 좌표에 배치한다", async () => {
    const f = fixture();
    const binding = studioLineartPageBinding(f.editor, f.document);
    const run = f.run();
    f.editor.pagesHistoryRef.current = [[f.page], [{ ...f.page, canvasW: 720 }]];
    expect(studioLineartPageBinding(f.editor, f.document)).toBe(binding);
    await run;
    expect(f.commit.mock.calls[0]?.[0][1]).toMatchObject({ points: [356, 246, 364, 246, 364, 254, 356, 254, 356, 246] });
  });

  it("두 수신자·중복 클릭·삽입 후 undo를 거쳐도 같은 전달을 자동 재적용하지 않는다", async () => {
    const f = fixture(); const waiting = Promise.withResolvers<CreativeLineartTrace>();
    vi.mocked(traceCreativeLineart).mockReturnValueOnce(waiting.promise);
    const first = f.run(); await expect(f.run()).rejects.toThrow("이미 추가");
    waiting.resolve(result); await first;
    // 원고 undo는 기존 history가 소유한다. 완료 receipt는 원고에서 요소가 없어져도 재사용하지 않는다.
    f.editor.pagesHistoryRef.current = [[f.page]]; f.editor.pagesHiRef.current = 0; f.editor.pagesHi = 0;
    await expect(f.run()).rejects.toThrow("이미 추가");
    expect(traceCreativeLineart).toHaveBeenCalledOnce(); expect(f.commit).toHaveBeenCalledOnce();
  });

  it.each(["거절", "오류"])("commit %s는 기존 원고·원본·완료된 트레이싱을 보존하며 명시적 재시도만 허용한다", async (kind) => {
    const f = fixture();
    if (kind === "거절") f.commit.mockReturnValueOnce(false); else f.commit.mockImplementationOnce(() => { throw new Error("quota"); });
    await expect(f.run()).rejects.toThrow();
    expect(f.page.elements).toEqual([f.original]); expect(f.store.get(f.pending.id, "owner")?.result).toBe(result);
    expect(f.store.get(f.pending.id, "owner")?.blob).toBe(f.source); expect(f.commit).toHaveBeenCalledOnce();
    await f.run(); expect(traceCreativeLineart).toHaveBeenCalledOnce(); expect(f.commit).toHaveBeenCalledTimes(2);
  });

  it.each(["account", "work", "document", "page", "width", "deleted", "master", "review", "locked", "hydrate", "grant", "save", "undo", "redo"] as const)(
    "%s 변경 뒤 늦은 trace 결과는 원고 명령을 호출하지 않는다", async (change) => {
      const f = fixture(); const waiting = Promise.withResolvers<CreativeLineartTrace>();
      vi.mocked(traceCreativeLineart).mockReturnValueOnce(waiting.promise); const run = f.run();
      if (change === "account") { f.editor.studioAuthUserId = "other"; f.ticket.authScopeKey = "other"; }
      if (change === "work") { f.editor.workId = "other"; f.ticket.workId = "other"; }
      if (change === "document") f.changeDocument();
      if (change === "page") { f.editor.currentPageIdRef.current = "page-b"; f.editor.pagesHistoryRef.current = [[f.page], [{ ...f.page, id: "page-b" }]]; }
      if (change === "width") f.editor.pagesHistoryRef.current = [[f.page], [{ ...f.page, canvasW: 1920 }]];
      if (change === "deleted") f.editor.pagesHistoryRef.current = [[], []];
      if (change === "master") f.editor.masterEditMode = true;
      if (change === "review") f.editor.pageEditLocked = true;
      if (change === "locked") f.editor.collaborationDocumentLocked = true;
      if (change === "hydrate") f.editor.importWorkspaceReady = false;
      if (change === "grant") f.ticket.accessGeneration += 1;
      if (change === "save") f.save();
      if (change === "undo") f.editor.pagesHiRef.current = 0;
      if (change === "redo") { f.editor.pagesHistoryRef.current.push([f.page]); f.editor.pagesHiRef.current = 2; }
      waiting.resolve(result); await expect(run).rejects.toThrow(); expect(f.commit).not.toHaveBeenCalled();
      expect(f.page.elements).toEqual([f.original]);
    },
  );

  it.each(["abort", "expire", "replace"] as const)("%s 상태에서 완료된 결과를 삽입하지 않는다", async (change) => {
    const f = fixture(); const waiting = Promise.withResolvers<CreativeLineartTrace>();
    vi.mocked(traceCreativeLineart).mockReturnValueOnce(waiting.promise); const run = f.run();
    if (change === "abort") f.controller.abort();
    if (change === "expire") f.expire();
    if (change === "replace") f.store.prepare({ ownerId: "owner", sourceProjectId: "media-project", blob: f.source, name: "new.png" });
    waiting.resolve(result); await expect(run).rejects.toThrow(); expect(f.commit).not.toHaveBeenCalled();
  });

  it("원고가 수락한 동기 commit 직후 취소되어도 성공 receipt를 유지한다", async () => {
    const f = fixture(); f.commit.mockImplementation(() => { f.controller.abort(); return true; });
    await expect(f.run()).resolves.toMatchObject({ count: 1 });
    expect(f.store.get(f.pending.id, "owner")?.applied).toBe(true); expect(f.commit).toHaveBeenCalledOnce();
  });

  it("저장 원고 identity가 없거나 이미 잠겼으면 엔진을 실행하지 않는다", async () => {
    for (const patch of [{ workId: null }, { masterEditMode: true }, { pageEditLocked: true }, { importWorkspaceReady: false }]) {
      const f = fixture(); Object.assign(f.editor, patch); await expect(f.run()).rejects.toThrow(); expect(f.commit).not.toHaveBeenCalled();
    }
    expect(traceCreativeLineart).not.toHaveBeenCalled();
  });

  it("제품 라이브러리에 등록된 로컬 원고는 workId 없이 최신 페이지 뒤에 한 번 추가한다", async () => {
    const f = fixture("local");
    expect(f.editor.workId).toBeNull(); expect(f.editor.studioRoute.projectId).toBe(f.document.projectId);
    expect(readStudioProjectLibrary(localStorage).projects).toHaveLength(1);
    const projectId = f.document.projectId;
    if (!projectId) throw new Error("로컬 프로젝트가 필요합니다.");
    expect(readStudioProjectDocuments(localStorage, projectId).documents[0]?.id).toBe(f.document.documentId);
    expect(studioLineartEditorReady(f.editor, f.document)).toBe(true);
    const binding = studioLineartPageBinding(f.editor, f.document);
    const waiting = Promise.withResolvers<CreativeLineartTrace>(); vi.mocked(traceCreativeLineart).mockReturnValueOnce(waiting.promise);
    const run = f.run(); const latest: El = { ...f.original, id: "latest-local-layer" };
    f.editor.pagesHistoryRef.current = [[f.page], [{ ...f.page, elements: [latest] }]];
    waiting.resolve(result); await run;
    expect(f.commit).toHaveBeenCalledOnce(); expect(f.commit.mock.calls[0]?.[0][0]).toBe(latest);
    expect(f.commit.mock.calls[0]?.[0][1]).toMatchObject({ type: "draw", kind: "freehand" });
    expect(f.store.get(f.pending.id, "owner")).toMatchObject({ binding, applied: true, blob: f.source });
    expect(JSON.parse(binding ?? "null")).toEqual(["owner", f.document.documentKey, null, projectId, f.document.documentId, "page-a", 720, 500]);
  });

  it.each(["missing-context", "new", "draft", "remix", "missing-project", "missing-document", "editor-route", "context-work", "owner-key", "ticket-owner", "ticket-work",
    "unregistered-project", "unregistered-document", "corrupt-metadata", "denied-storage"] as const)(
    "로컬 %s는 저장 원고 권한으로 해석하지 않고 엔진 실행 전 거부한다", async (change) => {
      const f = fixture("local");
      if (change === "missing-context") f.setDocument(null);
      if (change === "new" || change === "remix") {
        const route = parseStudioWorkspaceRoute({ pathname: change === "new" ? "/studio/canvas" : "/studio/remix/source/canvas" });
        if (!route.valid) throw new Error("검사할 원고 경로가 필요합니다.");
        f.editor.studioRoute = route; f.setDocument(documentFor(route));
      }
      if (change === "draft") { f.editor.studioRoute = { ...f.editor.studioRoute, draftId: "unsaved", projectId: null, documentId: null };
        f.setDocument(documentFor(f.editor.studioRoute)); }
      if (change === "missing-project") f.setDocument({ ...f.document, projectId: null });
      if (change === "missing-document") f.setDocument({ ...f.document, documentId: null });
      if (change === "editor-route") f.editor.studioRoute = { ...f.editor.studioRoute, documentId: "foreign-document" };
      if (change === "context-work") f.setDocument({ ...f.document, workId: "remote-work" });
      if (change === "owner-key") f.setDocument({ ...f.document, documentKey: studioEditorInstanceKey({ authScopeKey: "other",
        workId: null, remixId: null, canonicalDocumentIdentity: studioWorkspaceDocumentIdentity(f.editor.studioRoute) }) });
      if (change === "ticket-owner") f.ticket.authScopeKey = "other";
      if (change === "ticket-work") f.ticket.workId = "remote-work";
      if (change === "unregistered-project") localStorage.removeItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY);
      if (change === "unregistered-document" || change === "corrupt-metadata") {
        const key = studioProjectDocumentStorageKey(f.document.projectId ?? "");
        if (change === "unregistered-document") localStorage.removeItem(key); else localStorage.setItem(key, "{broken");
      }
      if (change === "denied-storage") vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("blocked", "SecurityError"); });
      await expect(f.run()).rejects.toThrow(); expect(traceCreativeLineart).not.toHaveBeenCalled(); expect(f.commit).not.toHaveBeenCalled();
      expect(f.page.elements).toEqual([f.original]); expect(f.store.get(f.pending.id, "owner")?.blob).toBe(f.source);
    },
  );

  it.each(["account", "project", "document", "route", "registration", "page", "width", "height", "generation", "access", "undo", "redo", "locked", "master"] as const)(
    "로컬 %s 변경 뒤 늦은 결과와 이전 전달을 다른 원고에 적용하지 않는다", async (change) => {
      const f = fixture("local"); const waiting = Promise.withResolvers<CreativeLineartTrace>();
      vi.mocked(traceCreativeLineart).mockReturnValueOnce(waiting.promise); const run = f.run();
      if (change === "account") { f.editor.studioAuthUserId = "other"; f.ticket.authScopeKey = "other"; }
      if (change === "project") { f.editor.studioRoute = routeFor("local"); f.setDocument(documentFor(f.editor.studioRoute)); }
      if (change === "document") f.setDocument({ ...f.document, documentId: "other-document" });
      if (change === "route") f.editor.studioRoute = { ...f.editor.studioRoute, projectId: "other-project" };
      if (change === "registration") localStorage.removeItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY);
      if (change === "page") { f.editor.currentPageId = "page-b"; f.editor.currentPageIdRef.current = "page-b";
        f.editor.pagesHistoryRef.current = [[f.page], [{ ...f.page, id: "page-b" }]]; }
      if (change === "width") f.editor.pagesHistoryRef.current = [[f.page], [{ ...f.page, canvasW: 1920 }]];
      if (change === "height") f.editor.pagesHistoryRef.current = [[f.page], [{ ...f.page, canvasH: 600 }]];
      if (change === "generation") f.ticket.documentGeneration += 1;
      if (change === "access") f.ticket.accessGeneration += 1;
      if (change === "undo") { f.editor.pagesHiRef.current = 0; f.editor.pagesHi = 0; }
      if (change === "redo") { f.editor.pagesHistoryRef.current.push([f.page]); f.editor.pagesHiRef.current = 2; f.editor.pagesHi = 2; }
      if (change === "locked") f.editor.collaborationDocumentLocked = true;
      if (change === "master") f.editor.masterEditMode = true;
      waiting.resolve(result); await expect(run).rejects.toThrow(); expect(f.commit).not.toHaveBeenCalled();
      expect(f.page.elements).toEqual([f.original]); expect(f.store.get(f.pending.id, "owner")?.blob).toBe(f.source);
    },
  );
});
