import { beforeEach, describe, expect, it, vi } from "vitest";
import { isStudioEditorMutationContinuationAllowed, type StudioEditorMutationTicket } from "../studio-editor-scope";
import type { DrawEl, El } from "../studio-element-model";
import type { PageState } from "../studio-page-state";
import { createStudioLineartHandoffStore } from "../generative/creative-tools/creative-lineart-handoff";
import { traceCreativeLineart, type CreativeLineartTrace } from "../generative/creative-tools/creative-lineart-trace";
import { appendStudioCreativeLineart, type StudioLineartEditor } from "./studio-creative-lineart-append";

vi.mock("../generative/creative-tools/creative-lineart-trace", async (original) => ({
  ...await original<typeof import("../generative/creative-tools/creative-lineart-trace")>(), traceCreativeLineart: vi.fn(),
}));

const geometry: DrawEl = { id: "engine-output", type: "draw", kind: "freehand", mode: "pen",
  points: [0, 0, 8, 0, 8, 8, 0, 8, 0, 0], stroke: "#000000", strokeWidth: 1, fill: "#000000" };
const result: CreativeLineartTrace = { elements: [geometry], svg: '<svg><path d="M0 0 L8 0 L8 8 Z" /></svg>', width: 8, height: 8, sampledWidth: 8, sampledHeight: 8 };
function fixture() {
  const original: El = { id: "original", type: "frame", x: 0, y: 0, width: 100, height: 100 };
  const page: PageState = { id: "page-a", elements: [original], canvasH: 500, bg: "#ffffff", bgGrad: null };
  const ticket: StudioEditorMutationTicket = { authScopeKey: "owner", workId: "saved-work", accessGeneration: 2, documentGeneration: 3 };
  let clock = 0; let documentKey = "canonical-project/document"; let saving = false;
  const store = createStudioLineartHandoffStore(() => clock);
  const source = new Blob(["fixture-source"], { type: "image/png" });
  const pending = store.prepare({ ownerId: "owner", sourceProjectId: "media-project", name: "source.png", blob: source });
  const commit = vi.fn<StudioLineartEditor["commit"]>().mockReturnValue(true);
  const editor: StudioLineartEditor = { studioAuthUserId: "owner", workId: "saved-work", title: "원고", currentPageId: "page-a",
    currentPageIdRef: { current: "page-a" }, pagesHistoryRef: { current: [[page], [page]] }, pagesHiRef: { current: 1 }, pagesHi: 1,
    importWorkspaceReady: true, collaborationDocumentLocked: false, pageEditLocked: false, masterEditMode: false,
    captureStudioMutationTicket: () => ({ ...ticket }), canApplyStudioMutation: (requested) => !saving && isStudioEditorMutationContinuationAllowed(requested, {
      ...ticket, mounted: true, aborted: false, locked: editor.collaborationDocumentLocked,
    }), commit, setSelectedId: vi.fn(), setTool: vi.fn() };
  const controller = new AbortController();
  const run = () => appendStudioCreativeLineart({ id: pending.id, editor: () => editor, documentKey: () => documentKey, signal: controller.signal, store });
  return { page, original, ticket, store, source, pending, editor, commit, controller, run,
    expire: () => { clock = 600_001; }, changeDocument: () => { documentKey = "other-project/document"; }, save: () => { saving = true; } };
}
beforeEach(() => { vi.mocked(traceCreativeLineart).mockReset().mockResolvedValue(result); });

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

  it("두 수신자·중복 클릭·삽입 후 undo를 거쳐도 같은 전달을 자동 재적용하지 않는다", async () => {
    const f = fixture(); const waiting = Promise.withResolvers<CreativeLineartTrace>();
    vi.mocked(traceCreativeLineart).mockReturnValueOnce(waiting.promise);
    const first = f.run(); await expect(f.run()).rejects.toThrow("이미 추가");
    waiting.resolve(result); await first;
    // 원고 undo는 기존 history가 소유한다. 완료 receipt는 원고에서 요소가 없어져도 재사용하지 않는다.
    f.editor.pagesHistoryRef.current = [[f.page]]; f.editor.pagesHiRef.current = 0;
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

  it.each(["account", "work", "document", "page", "deleted", "master", "review", "locked", "hydrate", "grant", "save", "undo", "redo"] as const)(
    "%s 변경 뒤 늦은 trace 결과는 원고 명령을 호출하지 않는다", async (change) => {
      const f = fixture(); const waiting = Promise.withResolvers<CreativeLineartTrace>();
      vi.mocked(traceCreativeLineart).mockReturnValueOnce(waiting.promise); const run = f.run();
      if (change === "account") { f.editor.studioAuthUserId = "other"; f.ticket.authScopeKey = "other"; }
      if (change === "work") { f.editor.workId = "other"; f.ticket.workId = "other"; }
      if (change === "document") f.changeDocument();
      if (change === "page") { f.editor.currentPageIdRef.current = "page-b"; f.editor.pagesHistoryRef.current = [[f.page], [{ ...f.page, id: "page-b" }]]; }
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
});
