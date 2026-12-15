// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { noteDocumentRoute, useTabManuscript, useTabManuscriptDetails } from "../public/manuscript-return";
import { createStudioProjectWithInitialDocument } from "../project/project-creation";
import { archiveStudioProject } from "../project/project-library-store";
import { tabDocumentVisits } from "./tab-document-visit";
import { watchManuscriptReturn } from "./watch-manuscript-return";

function example() {
  const { project, document } = createStudioProjectWithInitialDocument(
    localStorage, { title: "항구", kind: "webtoon", templateId: "webtoon-vertical" },
  );
  const pathname = `/studio/p/${encodeURIComponent(project.id)}/d/${encodeURIComponent(document.id)}`;
  return { project, document, pathname };
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  noteDocumentRoute("/studio/p/%/d/%", null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  noteDocumentRoute("/studio/p/%/d/%", null);
});

describe("작업하던 원고로 돌아가기", () => {
  it("실제 편집기를 열어 본 탭에서만 저장된 문서로 연결하고 계정이 바뀌면 바로 감춘다", async () => {
    const { pathname } = example();
    noteDocumentRoute("/studio/p/other/overview", null);
    const { result, rerender } = renderHook(
      ({ owner, ready }: { owner: string | null; ready: boolean }) => useTabManuscript(owner, ready),
      { initialProps: { owner: null, ready: true } as { owner: string | null; ready: boolean } },
    );
    expect(result.current).toBeNull();
    act(() => {
      noteDocumentRoute(pathname, null);
      noteDocumentRoute("/learn", null);
    });
    await waitFor(() => expect(result.current?.split("?")[0]).toBe(pathname));
    rerender({ owner: null, ready: false });
    expect(result.current).toBeNull();
    rerender({ owner: "other", ready: true });
    expect(result.current).toBeNull();
    act(() => { noteDocumentRoute(pathname, "other"); });
    rerender({ owner: "other", ready: true });
    expect(result.current).toBeNull();
  });

  it("최근 원고의 제목은 탭 저장소에 쓰지 않고 현재 계정의 활성 원고에서만 읽는다", async () => {
    const { project, pathname } = example();
    noteDocumentRoute(pathname, null);
    const { result, rerender } = renderHook(
      ({ owner }: { owner: string | null }) => useTabManuscriptDetails(owner, true),
      { initialProps: { owner: null } as { owner: string | null } },
    );
    await waitFor(() => expect(result.current?.title).toContain(project.title));
    expect(result.current?.href.split("?")[0]).toBe(pathname);
    expect(sessionStorage.getItem("toonstudio:tab-document:v1")).not.toContain(project.title);
    rerender({ owner: "another" });
    expect(result.current).toBeNull();
  });

  it("공개 홈을 새로 열어도 다른 입력 없이 복구된 문서가 표시된다", async () => {
    const { pathname } = example();
    tabDocumentVisits().record(pathname, null);
    const { result } = renderHook(() => useTabManuscript(null, true));
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current?.split("?")[0]).toBe(pathname));
    act(() => { noteDocumentRoute("/studio/p/%/d/%", null); });
    expect(result.current).toBeNull();
  });

  it("작업실과 공개 화면 사이의 새로고침을 넘고 탭이나 계정이 바뀌면 복원하지 않는다", async () => {
    const { project, document, pathname } = example();
    const tab = () => tabDocumentVisits();
    const editor = tab();
    editor.record(pathname, null);
    const home = tab();
    home.record("/", null);
    await home.restore(null);
    expect(home.current()).toEqual({ project: project.id, document: document.id, owner: null });
    expect(JSON.stringify(sessionStorage)).not.toContain(project.title);
    const other = tab();
    await other.restore("different-owner");
    expect(other.current()).toBeNull();
    expect(sessionStorage.getItem("toonstudio:tab-document:v1")).toBeNull();
    expect(tab().current()).toBeNull();
  });

  it("탭 접근이 차단되거나 잘못된 주소가 들어와도 임의의 링크를 만들지 않는다", async () => {
    const { pathname } = example();
    const unavailable = vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => { throw new Error("접근 제한"); });
    const blocked = tabDocumentVisits();
    blocked.record(pathname, null);
    expect(blocked.current()?.owner).toBeNull();
    blocked.record("/studio/p/%/d/bad", null);
    await blocked.restore(null);
    expect(blocked.current()).toBeNull();
    unavailable.mockRestore();
    sessionStorage.setItem("toonstudio:tab-document:v1", "[42, false, 123]");
    const invalid = tabDocumentVisits();
    await invalid.restore(null);
    expect(invalid.current()).toBeNull();
  });

  it("복원 대기 중 다른 원고를 열면 이전 원고가 덮어쓰지 않는다", async () => {
    const { pathname } = example();
    const tab = () => tabDocumentVisits();
    tab().record(pathname, null);
    const home = tab();
    const restoring = home.restore(null);
    home.record("/studio/p/work/d/new", null);
    await restoring;
    expect(home.current()?.document).toBe("new");
    home.record("/", "next");
    expect(home.current()).toBeNull();
  });

  it("다른 문서나 이동한 작품은 제외하고 구독을 해제한 뒤에는 주소를 다시 만들지 않는다", () => {
    const { project, document, pathname } = example();
    const changes: Array<string | null> = [];
    watchManuscriptReturn(project.id, "wrong", (href) => changes.push(href))();
    expect(changes).toEqual([null]);
    const stop = watchManuscriptReturn(project.id, document.id, (href) => changes.push(href));
    expect(changes.at(-1)?.split("?")[0]).toBe(pathname);
    act(() => { archiveStudioProject(window.localStorage, project.id, { target: window }); });
    expect(changes.at(-1)).toBeNull();
    stop();
    const length = changes.length;
    window.dispatchEvent(new Event("pageshow"));
    expect(changes).toHaveLength(length);
  });
});
