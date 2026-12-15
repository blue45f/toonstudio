// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { traceCreativeLineart, type CreativeLineartTrace } from "../generative/creative-tools/creative-lineart-trace";
import { studioLineartHandoffs } from "../generative/creative-tools/creative-lineart-handoff";
import { createStudioProjectWithInitialDocument } from "../project/project-creation";
import { resolveStudioLocalDocumentSource } from "../studio-local-document-source";
import { studioEditorInstanceKey } from "../workspace/editor-scope";
import { parseStudioWorkspaceRoute, studioWorkspaceDocumentIdentity } from "../project/workspace-route";
import { STUDIO_PROJECT_LIBRARY_STORAGE_KEY } from "../project/project-library-reader";
import { StudioDocumentLayoutContext, type StudioDocumentLayoutRuntime } from "../studio-router/studio-document-layout-context";
import { StudioCreativeLineartHandoffHost } from "./StudioCreativeLineartHandoffHost";
import type { StudioLineartEditor } from "./studio-creative-lineart-append";
import type { PageState } from "../project/page-state";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("../generative/creative-tools/creative-lineart-trace", async (original) => ({
  ...await original<typeof import("../generative/creative-tools/creative-lineart-trace")>(), traceCreativeLineart: vi.fn(),
}));
const traced: CreativeLineartTrace = { width: 10, height: 10, sampledWidth: 10, sampledHeight: 10,
  svg: '<svg><path d="M0 0 L10 0 L10 10 Z" /></svg>', elements: [{ id: "trace", type: "draw", kind: "freehand", mode: "pen",
    points: [0, 0, 10, 0, 10, 10, 0, 0], stroke: "#000000", strokeWidth: 1, fill: "#000000" }] };
function documentFixture(kind: "work" | "local") {
  const href = kind === "local" ? createStudioProjectWithInitialDocument(localStorage, {
    title: "전달할 저장 원고", kind: "illustration", createdAt: "2026-12-10T00:00:00.000Z",
  }).href : "/studio/work/work/canvas";
  const url = new URL(href, "https://toonstudio.test");
  const parsed = parseStudioWorkspaceRoute({ pathname: url.pathname, search: url.search });
  if (!parsed.valid) throw new Error("원고 라우트가 필요합니다.");
  const route = resolveStudioLocalDocumentSource(parsed, localStorage, url.search).route;
  const room: StudioDocumentLayoutRuntime = { documentKey: studioEditorInstanceKey({ authScopeKey: "owner", workId: route.workId,
    remixId: route.remixSourceWorkId, canonicalDocumentIdentity: route.projectId && route.documentId ? studioWorkspaceDocumentIdentity(route) : null }),
    projectId: route.projectId, documentId: route.documentId, draftId: route.draftId, documentWorkspace: route.documentWorkspace,
    draftSessionEpoch: 0, instantWorkId: "instant", liveRoomParam: null, liveInviteRoleParam: null,
    remixId: route.remixSourceWorkId, workId: route.workId };
  return { route, room };
}
function fixture(kind: "work" | "local" = "work") {
  const { route, room } = documentFixture(kind);
  const source = new Blob(["source"], { type: "image/png" });
  const pending = studioLineartHandoffs.prepare({ ownerId: "owner", sourceProjectId: "media", name: "generated.png", blob: source });
  const page: PageState = { id: "page", elements: [], canvasH: 500, bg: "#ffffff", bgGrad: null };
  const commit = vi.fn<StudioLineartEditor["commit"]>().mockReturnValue(true);
  const editor: StudioLineartEditor = { studioAuthUserId: "owner", studioRoute: route, workId: route.workId, title: "선택한 원고", currentPageId: "page",
    currentPageIdRef: { current: "page" }, pagesHistoryRef: { current: [[page]] }, pagesHiRef: { current: 0 }, pagesHi: 0,
    importWorkspaceReady: true, collaborationDocumentLocked: false, pageEditLocked: false, masterEditMode: false,
    captureStudioMutationTicket: () => ({ authScopeKey: editor.studioAuthUserId, workId: editor.workId, accessGeneration: 1, documentGeneration: 1 }),
    canApplyStudioMutation: () => true, commit, setSelectedId: vi.fn(), setTool: vi.fn() };
  const ui = (layout: StudioDocumentLayoutRuntime | null = room) => <StudioDocumentLayoutContext.Provider value={layout}><StudioCreativeLineartHandoffHost id={pending.id} editor={editor} /></StudioDocumentLayoutContext.Provider>;
  return { pending, editor, source, commit, page, ui, room };
}
beforeEach(() => { localStorage.clear(); vi.mocked(traceCreativeLineart).mockReset().mockResolvedValue(traced); });
afterEach(() => {
  cleanup(); const pending = studioLineartHandoffs.visible("owner"); if (pending) studioLineartHandoffs.discard(pending.id, "owner");
});

describe("기존 원고의 명시적 선화 추가", () => {
  it.each(["work", "local"] as const)("%s 원고 열기만으로 실행하지 않고 현재 페이지 확인 뒤 한 번 삽입한다", async (kind) => {
    const f = fixture(kind); const pending = Promise.withResolvers<CreativeLineartTrace>();
    vi.mocked(traceCreativeLineart).mockReturnValueOnce(pending.promise); render(f.ui());
    expect(screen.getByText(/선택한 원고/u)).toBeTruthy(); expect(traceCreativeLineart).not.toHaveBeenCalled(); expect(f.commit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
    fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
    expect(traceCreativeLineart).toHaveBeenCalledOnce(); expect(screen.getByRole("button", { name: "원본 다운로드" })).toHaveProperty("disabled", false);
    await act(async () => { pending.resolve(traced); });
    await waitFor(() => expect(f.commit).toHaveBeenCalledOnce());
    expect(screen.getByText(/실행 취소로 되돌릴/u)).toBeTruthy(); expect(screen.getByRole("button", { name: "트레이싱 SVG 다운로드" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "이 페이지에 추가" })).toBeNull();
  });

  it.each(["pageEditLocked", "masterEditMode", "collaborationDocumentLocked"] as const)("%s에서는 원본 다운로드를 유지하고 삽입을 비활성화한다", (field) => {
    const f = fixture(); f.editor[field] = true; render(f.ui());
    expect(screen.getByRole("button", { name: "이 페이지에 추가" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "원본 다운로드" })).toHaveProperty("disabled", false); expect(traceCreativeLineart).not.toHaveBeenCalled();
  });

  it.each(["work", "local"] as const)("%s 실패 안내와 SVG·원본을 남기고 재시도 클릭에서만 다시 commit한다", async (kind) => {
    const f = fixture(kind); f.commit.mockReturnValueOnce(false); render(f.ui());
    fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
    expect((await screen.findByRole("alert")).textContent).toContain("추가하지 못했어요");
    expect(screen.getByRole("button", { name: "트레이싱 SVG 다운로드" })).toBeTruthy(); expect(f.commit).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
    await waitFor(() => expect(f.commit).toHaveBeenCalledTimes(2)); expect(traceCreativeLineart).toHaveBeenCalledOnce();
    expect(studioLineartHandoffs.get(f.pending.id, "owner")?.blob).toBe(f.source);
  });

  it.each(["page", "account", "unmount", "cancel"] as const)("%s 변경은 실행 중인 trace를 취소하고 늦은 결과를 넣지 않는다", async (change) => {
    const f = fixture(); const pending = Promise.withResolvers<CreativeLineartTrace>();
    vi.mocked(traceCreativeLineart).mockReturnValueOnce(pending.promise); const view = render(f.ui());
    fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
    const signal = vi.mocked(traceCreativeLineart).mock.calls[0]?.[2];
    if (change === "page") { f.editor.currentPageId = "other"; f.editor.currentPageIdRef.current = "other"; f.editor.pagesHistoryRef.current = [[{ ...f.page, id: "other" }]]; view.rerender(f.ui()); }
    if (change === "account") { f.editor.studioAuthUserId = "other"; view.rerender(f.ui()); }
    if (change === "unmount") view.unmount();
    if (change === "cancel") fireEvent.click(screen.getByRole("button", { name: "트레이싱 취소" }));
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(traced); }); expect(f.commit).not.toHaveBeenCalled();
    expect(studioLineartHandoffs.get(f.pending.id, "owner")?.blob).toBe(f.source);
    if (change === "account") expect(screen.queryByRole("button", { name: "원본 다운로드" })).toBeNull();
  });

  it.each(["work", "local"] as const)("%s 성공한 전달을 다시 마운트해도 자동 삽입·재실행하지 않는다", async (kind) => {
    const f = fixture(kind); const view = render(f.ui()); fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
    await waitFor(() => expect(f.commit).toHaveBeenCalledOnce()); view.unmount(); render(f.ui());
    expect(screen.queryByRole("button", { name: "이 페이지에 추가" })).toBeNull(); expect(f.commit).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "원본 다운로드" })).toBeTruthy();
  });

  it.each(["document", "work", "page", "height", "account"] as const)("완료 후 %s가 바뀌면 다른 대상에서 추가 완료·undo 안내를 보여 주지 않는다", async (change) => {
    const f = fixture(); const view = render(f.ui()); fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
    await screen.findByText(/실행 취소로 되돌릴/u);
    if (change === "work") f.editor.workId = "other-work";
    if (change === "page") { f.editor.currentPageId = "other-page"; f.editor.currentPageIdRef.current = "other-page"; f.editor.pagesHistoryRef.current = [[{ ...f.page, id: "other-page" }]]; }
    if (change === "height") f.editor.pagesHistoryRef.current = [[{ ...f.page, canvasH: 600 }]];
    if (change === "account") f.editor.studioAuthUserId = "other-owner";
    view.rerender(f.ui(change === "document" ? { ...f.room, documentKey: "different-project/document" } : f.room));
    expect(screen.queryByText(/실행 취소로 되돌릴/u)).toBeNull(); expect(screen.queryByRole("region", { name: "선화 전달" })).toBeNull();
    expect(f.commit).toHaveBeenCalledOnce(); expect(traceCreativeLineart).toHaveBeenCalledOnce();
  });

  it.each(["context", "registration", "project", "document", "editor-route", "ticket"] as const)(
    "로컬 %s가 없거나 서로 다르면 원본 다운로드만 유지한다", (change) => {
      const f = fixture("local"); let room: StudioDocumentLayoutRuntime | null = f.room;
      if (change === "context") room = null;
      if (change === "registration") localStorage.removeItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY);
      if (change === "project") room = { ...f.room, projectId: "other-project" };
      if (change === "document") room = { ...f.room, documentId: "other-document" };
      if (change === "editor-route") f.editor.studioRoute = { ...f.editor.studioRoute, documentId: "other-document" };
      if (change === "ticket") f.editor.canApplyStudioMutation = () => false;
      render(f.ui(room));
      expect(screen.getByRole("button", { name: "이 페이지에 추가" })).toHaveProperty("disabled", true);
      expect(screen.getByRole("button", { name: "원본 다운로드" })).toHaveProperty("disabled", false);
      expect(traceCreativeLineart).not.toHaveBeenCalled(); expect(f.commit).not.toHaveBeenCalled();
    },
  );

  it("같은 계정의 다른 로컬 저장 원고로 이동하면 진행 중인 trace를 취소한다", async () => {
    const f = fixture("local"); const pending = Promise.withResolvers<CreativeLineartTrace>();
    vi.mocked(traceCreativeLineart).mockReturnValueOnce(pending.promise); const view = render(f.ui());
    fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
    const signal = vi.mocked(traceCreativeLineart).mock.calls[0]?.[2];
    const other = documentFixture("local");
    f.editor.studioRoute = other.route;
    view.rerender(f.ui(other.room));
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(traced); }); expect(f.commit).not.toHaveBeenCalled();
    expect(studioLineartHandoffs.get(f.pending.id, "owner")?.blob).toBe(f.source);
    expect(screen.getByRole("button", { name: "이 페이지에 추가" })).toHaveProperty("disabled", true);
  });

  it("실패한 로컬 전달은 다른 저장 원고에서 재시도하지 않고 원래 대상에서만 보관 결과를 사용한다", async () => {
    const f = fixture("local"); const originalRoute = f.editor.studioRoute;
    f.commit.mockReturnValueOnce(false); const view = render(f.ui());
    fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" })); await screen.findByRole("alert");
    const other = documentFixture("local"); f.editor.studioRoute = other.route; view.rerender(f.ui(other.room));
    const retry = screen.getByRole("button", { name: "이 페이지에 추가" });
    expect(retry).toHaveProperty("disabled", true); fireEvent.click(retry); expect(f.commit).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "트레이싱 SVG 다운로드" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "원본 다운로드" })).toHaveProperty("disabled", false);
    f.editor.studioRoute = originalRoute; view.rerender(f.ui());
    expect(screen.getByRole("button", { name: "이 페이지에 추가" })).toHaveProperty("disabled", false);
    fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
    await waitFor(() => expect(f.commit).toHaveBeenCalledTimes(2)); expect(traceCreativeLineart).toHaveBeenCalledOnce();
    expect(studioLineartHandoffs.get(f.pending.id, "owner")?.blob).toBe(f.source);
  });

  it.each(["project", "document", "key"] as const)("로컬 완료 후 %s가 바뀌면 다른 대상에 완료·undo 안내를 남기지 않는다", async (change) => {
    const f = fixture("local"); const view = render(f.ui()); fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
    await screen.findByText(/실행 취소로 되돌릴/u);
    let room = change === "document" ? { ...f.room, documentId: "other-document" } : { ...f.room, documentKey: "other-instance" };
    if (change === "project") { const other = documentFixture("local"); f.editor.studioRoute = other.route; room = other.room; }
    view.rerender(f.ui(room));
    expect(screen.queryByRole("region", { name: "선화 전달" })).toBeNull(); expect(f.commit).toHaveBeenCalledOnce();
  });
});
