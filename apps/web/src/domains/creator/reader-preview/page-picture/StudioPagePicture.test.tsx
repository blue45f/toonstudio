// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioDocumentLayoutContext, type StudioDocumentLayoutRuntime } from "../../studio-router/studio-document-layout-context";
import { StudioScrollPreviewPanel } from "../../StudioScrollPreviewPanel";
import { ReaderPreviewPanel } from "../ReaderPreviewPanel";
import { StudioPagePicture } from "./StudioPagePicture";

import type { ThumbPageLike } from "../../studio-page-thumbs";
import type { StudioPagePictureSource } from "./StudioPagePictureStage";

const { drawn } = vi.hoisted(() => ({ drawn: [] as { source: StudioPagePictureSource; done: (missingImages?: number) => void; fail: () => void }[] }));
vi.mock("./draw-studio-page-picture", () => ({
  drawStudioPagePicture: (source: StudioPagePictureSource) => new Promise((resolve, reject) => {
    drawn.push({ source, done: (missingImages = 0) => resolve({ picture: new Blob(["png"]), missingImages }), fail: () => reject(new Error("asset-load")) });
  }),
}));

/** 화면에 들어오고 나가는 것을 손으로 알린다. */
const observers = new Set<{ readonly target: Element; readonly tell: (isIntersecting: boolean) => void }>();
class Observer {
  #own: { target: Element; tell: (isIntersecting: boolean) => void }[] = [];
  constructor(private readonly heard: (entries: { isIntersecting: boolean }[]) => void) {}
  observe(target: Element) {
    const one = { target, tell: (isIntersecting: boolean) => this.heard([{ isIntersecting }]) };
    this.#own.push(one);
    observers.add(one);
  }
  disconnect() { for (const one of this.#own) observers.delete(one); }
}
const move = (testId: string, isNear: boolean) => act(async () => {
  for (const { target, tell } of observers) if (screen.getByTestId(testId).contains(target)) tell(isNear);
});
const until = async (ready: () => boolean) => { await vi.waitFor(() => { expect(ready()).toBe(true); }); };
const finish = (index: number, how: "done" | "fail" = "done", missingImages = 0) => act(async () => {
  drawn[index]![how](missingImages);
  await new Promise((resolve) => setTimeout(resolve, 0));
});

let pageNumber = 0;
const pageOf = (extra: Partial<ThumbPageLike> = {}): ThumbPageLike => ({
  id: `page-${++pageNumber}`, bg: "#ffffff", bgGrad: null, canvasH: 1080,
  elements: [{ id: "logo", type: "text", text: "로고", x: 0, y: 0, width: 100 }, { id: "line", type: "text", text: "대사", x: 0, y: 40, width: 100 }], ...extra,
});
const show = (page: ThumbPageLike, ownElementCount = 1) => <div data-testid={page.id}><StudioPagePicture page={page} ownElementCount={ownElementCount} /></div>;

beforeEach(() => {
  drawn.length = 0;
  vi.stubGlobal("IntersectionObserver", Observer);
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:picture"), revokeObjectURL: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("StudioPagePicture", () => {
  it("가까이 온 페이지만 그리고, 그동안에는 간단한 그림과 그리는 중이라는 안내를 보여 준다", async () => {
    const [near, far] = [pageOf(), pageOf()];
    render(<>{show(near)}{show(far)}</>);
    const box = screen.getByTestId(near.id);
    expect(box.querySelector("img")).toBeNull();
    expect(box.textContent).not.toContain("그리는 중");

    await move(near.id, true);
    await until(() => drawn.length === 1);
    expect(box.querySelector("svg")).not.toBeNull();
    expect(box.textContent).toContain("원고와 똑같이 그리는 중이에요");

    await finish(0);
    expect(box.querySelector("img")?.getAttribute("src")).toBe("blob:picture");
    expect(box.querySelector("svg")).toBeNull();
    expect(box.textContent).toBe("");
    expect(drawn.map(({ source }) => source.page.id)).toEqual([near.id]);
  });

  it("같은 페이지를 다른 로그인·원고 경계에서 열면 비공개 이전 그림을 표시하지 않는다", async () => {
    const page = pageOf();
    const context = (documentKey: string): StudioDocumentLayoutRuntime => ({
      documentKey, projectId: null, documentId: null, draftId: null, documentWorkspace: null,
      draftSessionEpoch: 0, instantWorkId: "instant", liveRoomParam: null, liveInviteRoleParam: null,
      remixId: null, workId: "same-work",
    });
    const scoped = (key: string) => <StudioDocumentLayoutContext value={context(key)}>{show(page)}</StudioDocumentLayoutContext>;
    const { rerender } = render(scoped("author-A/work"));
    await move(page.id, true);
    await until(() => drawn.length === 1);
    await finish(0);
    const box = screen.getByTestId(page.id);
    expect(box.querySelector("img")).not.toBeNull();
    rerender(scoped("author-B/work"));
    expect(box.querySelector("img")).toBeNull();
    await until(() => drawn.length === 2);
    expect(drawn[0]!.source.authority).not.toEqual(drawn[1]!.source.authority);
    await finish(1);
    expect(box.querySelector("img")).not.toBeNull();
  });

  it("공통 요소는 캔버스처럼 페이지와 따로 넘긴다", async () => {
    const page = pageOf();
    render(show(page));
    await move(page.id, true);
    await until(() => drawn.length === 1);
    expect(drawn[0]!.source.masterElements.map(({ id }) => id)).toEqual(["logo"]);
    expect(drawn[0]!.source.page.elements.map(({ id }) => id)).toEqual(["line"]);
    await finish(0);
  });

  it("고친 페이지는 새 그림이 나올 때까지 이전 원고를 보여주지 않으며, 그대로인 페이지는 다시 그리지 않는다", async () => {
    const page = pageOf();
    const { rerender } = render(show(page));
    await move(page.id, true);
    await until(() => drawn.length === 1);
    await finish(0);
    const box = screen.getByTestId(page.id);

    rerender(show({ ...page, elements: page.elements.map((element) => ({ ...element })) }));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(drawn).toHaveLength(1);

    rerender(show({ ...page, elements: [page.elements[0]!, { ...page.elements[1]!, text: "고친 대사" }] }));
    await until(() => drawn.length === 2);
    expect(box.querySelector("img")).toBeNull();
    expect(box.textContent).toContain("원고와 똑같이 그리는 중이에요");
    await finish(1);
    expect(box.textContent).toBe("");
  });

  it("똑같이 그리지 못한 페이지는 간단한 그림이라고 알린다", async () => {
    const page = pageOf();
    render(show(page));
    await move(page.id, true);
    await until(() => drawn.length === 1);
    await finish(0, "fail");
    const box = screen.getByTestId(page.id);
    expect(box.querySelector("svg")).not.toBeNull();
    expect(box.textContent).toContain("똑같이 그리지 못해 간단한 그림으로 보여 드려요");
  });

  it("그림 몇 개만 빠졌으면 나머지는 똑같이 보여 주고 빠진 수를 알린다", async () => {
    const page = pageOf();
    render(show(page));
    await move(page.id, true);
    await until(() => drawn.length === 1);
    await finish(0, "done", 2);
    const box = screen.getByTestId(page.id);
    expect(box.querySelector("img")?.getAttribute("src")).toBe("blob:picture");
    expect(box.textContent).toBe("그림 2개를 받지 못해 빼고 그렸어요. 다시 열면 한 번 더 받아 볼게요.");
  });

  it("색보정은 다시 그리지 않고 그림 위에 얹고, 움직이는 그림은 한 장면만 보인다고 알린다", async () => {
    const gif = { id: "gif", type: "image", src: "data:image/gif;base64,AA", isAnimatedGif: true, x: 0, y: 0, width: 10, height: 10 };
    const page = pageOf({ elements: [gif] });
    const { rerender } = render(show(page));
    await move(page.id, true);
    await until(() => drawn.length === 1);
    await finish(0);
    const box = screen.getByTestId(page.id);
    expect(box.textContent).toBe("움직이는 그림은 한 장면만 보여요");
    expect(box.querySelector("img")?.style.filter).toBe("");
    rerender(show({ ...page, grade: { brightness: 1.2, vignette: 40 } }));
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(box.querySelector("img")?.style.filter).toBe("brightness(1.2)");
    expect(box.querySelector<HTMLElement>("img + div")?.style.background).toContain("radial-gradient");
    expect(drawn).toHaveLength(1);
  });
});

describe("보이는 밑그림", () => {
  const rough = (extra: object = {}) => ({ id: "rough", type: "draw", mode: "pen", points: [0, 0, 10, 10], layerRole: "rough", ...extra });
  const noteOf = async (page: ThumbPageLike) => {
    render(show(page, page.elements.length));
    await move(page.id, true);
    await until(() => drawn.some(({ source }) => source.page.id === page.id));
    await finish(drawn.length - 1);
    return screen.getByTestId(page.id).textContent;
  };

  it("게시할 때 빠질 수 있는 밑그림이 보이면 그렇다고 알린다", async () => {
    expect(await noteOf(pageOf({ elements: [rough()] }))).toBe("보이는 밑그림도 함께 나와요. 게시할 때 뺄 수 있어요.");
    expect(await noteOf(pageOf({ elements: [rough({ layerRole: undefined, groupId: "sketch" })], groups: [{ id: "sketch", name: "밑그림 (인쇄 제외)" }] }))).toContain("보이는 밑그림");
  });

  it("숨긴 밑그림은 나오지 않으므로 알리지 않는다", async () => {
    expect(await noteOf(pageOf({ elements: [rough({ hidden: true }), { id: "line", type: "text", text: "대사", x: 0, y: 0, width: 100 }] }))).toBe("");
  });
});

describe("독자에게 보일 모습을 살피는 두 미리보기", () => {
  // jsdom에는 스크롤이 없다. 열릴 때 지금 페이지로 옮기는 호출만 받아 준다.
  Element.prototype.scrollIntoView = vi.fn();

  it.each([["세로 스크롤 미리보기", StudioScrollPreviewPanel], ["독자 뷰", ReaderPreviewPanel]] as const)(
    "%s는 원고의 테마와 공통 요소까지 캔버스와 똑같이 그린 그림을 놓는다", async (_name, Panel) => {
      const pages = [pageOf(), pageOf()];
      const sourcePages = pages.map((page) => ({ elements: page.elements.slice(1) }));
      render(<Panel open onClose={vi.fn()} pages={pages} sourcePages={sourcePages} theme="vivid" currentPageId={pages[0]!.id} />);
      const sections = () => [...document.querySelectorAll("section")].filter((section) => section.querySelector("[data-page-picture]"));
      expect(sections()).toHaveLength(2);
      await act(async () => { for (const { target, tell } of observers) if (sections()[1]!.contains(target)) tell(true); });
      await until(() => drawn.length === 1);
      expect(drawn[0]!.source).toMatchObject({ theme: "vivid", page: { id: pages[1]!.id }, masterElements: [{ id: "logo" }] });
      await finish(0);
      expect(sections()[1]!.querySelector("img")?.getAttribute("src")).toBe("blob:picture");
      expect(sections()[0]!.querySelector("img")).toBeNull();
    },
  );
});
