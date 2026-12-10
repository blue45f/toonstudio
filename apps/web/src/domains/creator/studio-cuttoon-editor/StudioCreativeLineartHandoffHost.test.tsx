// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { traceCreativeLineart, type CreativeLineartTrace } from "../generative/creative-tools/creative-lineart-trace";
import { studioLineartHandoffs } from "../generative/creative-tools/creative-lineart-handoff";
import { StudioDocumentLayoutContext, type StudioDocumentLayoutRuntime } from "../studio-router/studio-document-layout-context";
import { StudioCreativeLineartHandoffHost } from "./StudioCreativeLineartHandoffHost";
import type { StudioLineartEditor } from "./studio-creative-lineart-append";
import type { PageState } from "../studio-page-state";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("../generative/creative-tools/creative-lineart-trace", async (original) => ({
  ...await original<typeof import("../generative/creative-tools/creative-lineart-trace")>(), traceCreativeLineart: vi.fn(),
}));
const traced: CreativeLineartTrace = { width: 10, height: 10, sampledWidth: 10, sampledHeight: 10,
  svg: '<svg><path d="M0 0 L10 0 L10 10 Z" /></svg>', elements: [{ id: "trace", type: "draw", kind: "freehand", mode: "pen",
    points: [0, 0, 10, 0, 10, 10, 0, 0], stroke: "#000000", strokeWidth: 1, fill: "#000000" }] };
const room: StudioDocumentLayoutRuntime = { documentKey: "project/document/owner", projectId: "project", documentId: "work",
  draftId: null, documentWorkspace: "draw", draftSessionEpoch: 0, instantWorkId: "instant", liveRoomParam: null,
  liveInviteRoleParam: null, remixId: null, workId: "work" };
function fixture() {
  const source = new Blob(["source"], { type: "image/png" });
  const pending = studioLineartHandoffs.prepare({ ownerId: "owner", sourceProjectId: "media", name: "generated.png", blob: source });
  const page: PageState = { id: "page", elements: [], canvasH: 500, bg: "#ffffff", bgGrad: null };
  const commit = vi.fn<StudioLineartEditor["commit"]>().mockReturnValue(true);
  const editor: StudioLineartEditor = { studioAuthUserId: "owner", workId: "work", title: "선택한 원고", currentPageId: "page",
    currentPageIdRef: { current: "page" }, pagesHistoryRef: { current: [[page]] }, pagesHiRef: { current: 0 }, pagesHi: 0,
    importWorkspaceReady: true, collaborationDocumentLocked: false, pageEditLocked: false, masterEditMode: false,
    captureStudioMutationTicket: () => ({ authScopeKey: editor.studioAuthUserId, workId: editor.workId, accessGeneration: 1, documentGeneration: 1 }),
    canApplyStudioMutation: () => true, commit, setSelectedId: vi.fn(), setTool: vi.fn() };
  const ui = (layout: StudioDocumentLayoutRuntime | null = room) => <StudioDocumentLayoutContext.Provider value={layout}><StudioCreativeLineartHandoffHost id={pending.id} editor={editor} /></StudioDocumentLayoutContext.Provider>;
  return { pending, editor, source, commit, page, ui };
}
beforeEach(() => { vi.mocked(traceCreativeLineart).mockReset().mockResolvedValue(traced); });
afterEach(() => {
  cleanup(); const pending = studioLineartHandoffs.visible("owner"); if (pending) studioLineartHandoffs.discard(pending.id, "owner");
});

describe("기존 원고의 명시적 선화 추가", () => {
  it("원고 열기만으로 실행하지 않고 현재 페이지 확인 뒤 한 번 삽입한다", async () => {
    const f = fixture(); const pending = Promise.withResolvers<CreativeLineartTrace>();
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

  it("실패 안내와 SVG·원본을 남기고 재시도 클릭에서만 다시 commit한다", async () => {
    const f = fixture(); f.commit.mockReturnValueOnce(false); render(f.ui());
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

  it("성공한 전달을 다시 마운트해도 자동 삽입·재실행하지 않는다", async () => {
    const f = fixture(); const view = render(f.ui()); fireEvent.click(screen.getByRole("button", { name: "이 페이지에 추가" }));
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
    view.rerender(f.ui(change === "document" ? { ...room, documentKey: "different-project/document" } : room));
    expect(screen.queryByText(/실행 취소로 되돌릴/u)).toBeNull(); expect(screen.queryByRole("region", { name: "선화 전달" })).toBeNull();
    expect(f.commit).toHaveBeenCalledOnce(); expect(traceCreativeLineart).toHaveBeenCalledOnce();
  });
});
