// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioLiveCanvasBridgeContext, type StudioLiveCanvasBridgeValue } from "../../studio-cuttoon-editor/studio-live-canvas-bridge-context";
import { StudioDocumentRuntimeContext } from "../../studio-router/studio-document-runtime-context";
import { buildTgToTdExportPackage } from "../story-cut-splitter-suite";
import { useStoryCanvasConnection } from "../useStoryCanvasConnection";

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: session }));
beforeEach(() => session.mockReturnValue({ ready: true, data: { user: { id: "user-a" } } }));
afterEach(cleanup);
const story = buildTgToTdExportPackage("story", "제목", [{ cutIndex: 1, markerCode: "C#1", description: "원문", originalDescription: "원문", isModified: false }]);

function setup() {
  const commitPages = vi.fn<StudioLiveCanvasBridgeValue["commitPages"]>(() => true);
  const setCurrentPageId = vi.fn();
  let documentKey = "draft-a";
  let instanceId = "runtime";
  let canonicalPages: StudioLiveCanvasBridgeValue["pages"] = [{ id: "page-a", elements: [], bg: "#fff", bgGrad: null, canvasH: 1200 }];
  let bridge: StudioLiveCanvasBridgeValue | null = { projectId: "work-a", documentTitleKo: "원고", currentPageId: "page-a", pages: canonicalPages, readPages: () => canonicalPages, commitPages, setCurrentPageId };
  const wrapper = ({ children }: { children: ReactNode }) => <StudioDocumentRuntimeContext value={{ documentKey, instanceId }}><StudioLiveCanvasBridgeContext value={bridge}>{children}</StudioLiveCanvasBridgeContext></StudioDocumentRuntimeContext>;
  const hook = renderHook(({ blocked }) => useStoryCanvasConnection(blocked), { wrapper, initialProps: { blocked: false } });
  return {
    ...hook, commitPages, setCurrentPageId,
    setDocument: (key: string) => { documentKey = key; },
    setRuntime: (id: string) => { instanceId = id; },
    setPage: (id: string) => { if (bridge) bridge = { ...bridge, currentPageId: id }; },
    setCanonicalPages: (pages: StudioLiveCanvasBridgeValue["pages"]) => { canonicalPages = pages; },
    removeBridge: () => { bridge = null; },
  };
}

describe("스토리와 열린 원고 연결", () => {
  it("실제 bridge 커밋으로 기존 페이지 뒤에 원문 컷을 추가하고 선택한다", async () => {
    const context = setup();
    let accepted = false;
    await act(async () => { accepted = await context.result.current.onOpenScenes?.(story) ?? false; });
    expect(accepted).toBe(true);
    expect(context.commitPages).toHaveBeenCalledOnce();
    expect(context.commitPages.mock.calls[0]?.[0]).toHaveLength(2);
    expect(context.setCurrentPageId).toHaveBeenCalledOnce();
  });

  it("권한 명령이 거절하면 문서 선택을 바꾸지 않는다", async () => {
    const context = setup();
    context.commitPages.mockReturnValue(false);
    expect(await context.result.current.onOpenScenes?.(story)).toBe(false);
    expect(context.setCurrentPageId).not.toHaveBeenCalled();
  });

  it.each(["account", "document", "locked", "unmount"])("지연 로드 중 %s 변경이면 이전 원고에 쓰지 않는다", async (change) => {
    const context = setup();
    const pending = context.result.current.onOpenScenes?.(story);
    if (change === "account") session.mockReturnValue({ ready: true, data: { user: { id: "user-b" } } });
    if (change === "document") context.setDocument("draft-b");
    if (change === "unmount") context.unmount();
    else context.rerender({ blocked: change === "locked" });
    expect(await pending).toBe(false);
    expect(context.commitPages).not.toHaveBeenCalled();
  });

  it("렌더 전 확정된 원고 편집을 정본에서 읽어 덮어쓰지 않는다", async () => {
    const context = setup();
    const pending = context.result.current.onOpenScenes?.(story);
    const latestPage = { id: "page-a", elements: [], bg: "#fff", bgGrad: null, canvasH: 1200, note: "렌더 전에 확정한 최신 메모" };
    context.setCanonicalPages([latestPage]);
    expect(await pending).toBe(true);
    expect(context.commitPages.mock.calls[0]?.[0]?.[0]).toBe(latestPage);
    expect(context.commitPages.mock.calls[0]?.[0]).toHaveLength(2);
  });

  it("페이지·문서·런타임이 바뀌었다 돌아와도 이전 비동기 요청은 폐기한다", async () => {
    for (const kind of ["page", "document", "runtime"] as const) {
      const context = setup();
      const pending = context.result.current.onOpenScenes?.(story);
      const change = kind === "page" ? context.setPage : kind === "document" ? context.setDocument : context.setRuntime;
      const original = kind === "page" ? "page-a" : kind === "document" ? "draft-a" : "runtime";
      change(`${original}-other`);
      context.rerender({ blocked: false });
      change(original);
      context.rerender({ blocked: false });
      expect(await pending).toBe(false);
      expect(context.commitPages).not.toHaveBeenCalled();
      expect(context.setCurrentPageId).not.toHaveBeenCalled();
      context.unmount();
    }
  });

  it("지연 로드 중 잠긴 뒤 다시 해제되어도 기존 전달 요청은 실행하지 않는다", async () => {
    const context = setup();
    const pending = context.result.current.onOpenScenes?.(story);
    context.rerender({ blocked: true });
    context.rerender({ blocked: false });
    expect(await pending).toBe(false);
    expect(context.commitPages).not.toHaveBeenCalled();
    expect(context.setCurrentPageId).not.toHaveBeenCalled();
  });

  it("인증 확인 전에는 저장 범위를 만들지 않고 bridge 없는 화면에 전달을 노출하지 않는다", () => {
    session.mockReturnValue({ ready: false, data: null });
    const context = setup();
    expect(context.result.current.workspaceId).toBeUndefined();
    expect(context.result.current.onOpenScenes).toBeUndefined();
    session.mockReturnValue({ ready: true, data: { user: { id: "user-a" } } });
    context.removeBridge();
    context.rerender({ blocked: false });
    expect(context.result.current.workspaceId).toContain("user-a");
    expect(context.result.current.onOpenScenes).toBeUndefined();
  });
});
