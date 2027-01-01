import { describe, expect, it, vi } from "vitest";

import { settleStudioFillBeforeCommits } from "./studio-fill-before-commit";

type Element = { readonly id: string; readonly x?: number };
type Page = { readonly id: string; readonly elements: Element[]; readonly name?: string };

/** 원고와 되돌리기 기록. 첫 페이지에 선 두 개가 있고, 색 하나가 적용을 기다린다. */
function book() {
  const history: Page[][] = [[{ id: "p1", elements: [{ id: "line" }] }, { id: "p2", elements: [] }]];
  let waiting = true;
  const pages = () => history.at(-1)!;
  const push = (next: Page[]) => { history.push(next); return true; };
  const inPage = (pageId: string, elements: Element[]) => pages().map((page) => (page.id === pageId ? { ...page, elements } : page));
  const commits = settleStudioFillBeforeCommits(
    {
      commit: (next: Element[], _patch?: object, pageId = "p1") => push(inPage(pageId, next)),
      commitCoalesced: (next: Element[]) => { push(inPage("p1", next)); },
      commitPages: (next: Page[], _options?: object) => push(next),
    },
    {
      pending: () => waiting,
      settle: () => { waiting = false; push(inPage("p1", [{ id: "color" }, ...pages()[0]!.elements])); },
      pages,
      pageId: "p1",
    },
  );
  const shown = () => pages().map(({ elements }) => elements.map(({ id, x }) => (x === undefined ? id : `${id}@${x}`)).join(","));
  return { commits, history, shown };
}

describe("적용하지 않은 채우기가 있을 때 들어온 편집", () => {
  it("채운 색을 먼저 넣고 편집을 얹어, 되돌리기가 하나씩 된다", () => {
    const { commits, history, shown } = book();
    expect(commits.commit([{ id: "line", x: 5 }])).toBe(true);
    expect(shown()).toEqual(["color,line@5", ""]);
    expect(history).toHaveLength(3);
    // 이미 넣었으면 다시 넣지 않는다.
    commits.commit([{ id: "color" }, { id: "line", x: 9 }]);
    expect(shown()).toEqual(["color,line@9", ""]);
    expect(history).toHaveLength(4);
  });

  it("이어서 끄는 편집과 페이지 편집에도 색이 남는다", () => {
    const dragged = book();
    dragged.commits.commitCoalesced([{ id: "line", x: 1 }], "nudge");
    expect(dragged.shown()).toEqual(["color,line@1", ""]);
    const paged = book();
    paged.commits.commitPages([{ id: "p1", elements: [{ id: "line" }], name: "1화" }, { id: "p2", elements: [] }, { id: "p3", elements: [] }]);
    expect(paged.shown()).toEqual(["color,line", "", ""]);
    expect(paged.history.at(-1)![0]!.name).toBe("1화");
  });

  it("칠한 레이어를 지우거나 푸는 편집이면 색도 그 레이어를 따라간다", () => {
    type Drawn = { readonly id: string; readonly groupId?: string };
    type Sheet = { readonly id: string; readonly elements: Drawn[]; readonly groups?: readonly { readonly id: string }[] };
    const layered = () => {
      let page: Sheet = { id: "p1", elements: [{ id: "line", groupId: "one" }], groups: [{ id: "one" }] };
      let waiting = true;
      const commits = settleStudioFillBeforeCommits(
        {
          commit: (elements: Drawn[], patch?: { readonly groups?: readonly { readonly id: string }[] }) => { page = { ...page, elements, ...patch }; return true; },
          commitCoalesced: (elements: Drawn[]) => { page = { ...page, elements }; },
          commitPages: (next: Sheet[], _options?: object) => { page = next[0]!; return true; },
        },
        {
          pending: () => waiting,
          settle: () => { waiting = false; page = { ...page, elements: [{ id: "color", groupId: "one" }, ...page.elements] }; },
          pages: () => [page],
          pageId: "p1",
        },
      );
      return { commits, elements: () => page.elements };
    };
    const removed = layered();
    removed.commits.commit([], { groups: [] });
    expect(removed.elements()).toEqual([]);
    const loose = layered();
    loose.commits.commitPages([{ id: "p1", elements: [{ id: "line" }], groups: [] }]);
    expect(loose.elements()).toEqual([{ id: "color" }, { id: "line" }]);
    const erased = layered();
    erased.commits.commit([]);
    expect(erased.elements()).toEqual([{ id: "color", groupId: "one" }]);
  });

  it("다른 페이지에 넣는 편집은 그 페이지만 바꾼다", () => {
    const { commits, shown } = book();
    commits.commit([{ id: "bubble" }], undefined, "p2");
    expect(shown()).toEqual(["color,line", "bubble"]);
  });
});

it("forwards the typed rejection in the fourth slot without changing legacy argument arity", () => {
  type Reporter = import("../project/studio-scene-mutation-rejection").StudioSceneMutationRejectionReporter;
  type Patch = { readonly groups?: readonly { readonly id: string }[] };
  const direct = vi.fn((_: Element[], _patch?: Patch, _pageId?: string, report?: Reporter) => {
    report?.("offline-reference-requires-online");
    return false;
  });
  const wrapped = settleStudioFillBeforeCommits({
    commit: direct, commitCoalesced: () => undefined, commitPages: (_: Page[]) => false,
  }, { pending: () => false, settle: () => undefined, pages: (): Page[] => [], pageId: "p1" });
  const next = [{ id: "source" }], report = vi.fn<Reporter>();
  expect(wrapped.commit(next)).toBe(false);
  expect(direct).toHaveBeenLastCalledWith(next, undefined, undefined);
  expect(wrapped.commit(next, undefined, "p2", report)).toBe(false);
  expect(direct).toHaveBeenLastCalledWith(next, undefined, "p2", report);
  expect(report).toHaveBeenCalledExactlyOnceWith("offline-reference-requires-online");
});
