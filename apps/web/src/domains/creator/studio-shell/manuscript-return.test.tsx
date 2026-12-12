// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { noteDocumentRoute, useTabManuscript } from "../public/manuscript-return";
import { createStudioProjectWithInitialDocument } from "../studio-project-creation";
import { archiveStudioProject } from "../studio-project-library-store";
import { watchManuscriptReturn } from "./watch-manuscript-return";

function example() {
  const { project, document } = createStudioProjectWithInitialDocument(
    localStorage, { title: "항구", kind: "webtoon", templateId: "webtoon-vertical" },
  );
  const pathname = `/studio/p/${encodeURIComponent(project.id)}/d/${encodeURIComponent(document.id)}`;
  return { project, document, pathname };
}

beforeEach(() => {
  localStorage.clear();
  noteDocumentRoute("/studio/p/%/d/%", null);
});

afterEach(() => {
  cleanup();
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
    noteDocumentRoute(pathname, null);
    noteDocumentRoute("/learn", null);
    rerender({ owner: null, ready: true });
    await waitFor(() => expect(result.current?.split("?")[0]).toBe(pathname));
    rerender({ owner: null, ready: false });
    expect(result.current).toBeNull();
    rerender({ owner: "other", ready: true });
    expect(result.current).toBeNull();
    noteDocumentRoute(pathname, "other");
    rerender({ owner: "other", ready: true });
    expect(result.current).toBeNull();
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
