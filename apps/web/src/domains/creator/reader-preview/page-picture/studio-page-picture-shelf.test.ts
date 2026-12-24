import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioPagePictureShelf, isSameStudioPagePicture, type StudioPagePictureSlot } from "./studio-page-picture-shelf";

import type { PageState } from "../../project/page-state";
import type { El } from "../../studio-element-model";
import type { StudioCaptureMissingImages } from "../../workspace/capture-missing-images";
import type { StudioPagePictureSource } from "./StudioPagePictureStage";

const words = (id: string, text = id): El => ({ id, type: "text", text, x: 0, y: 0, width: 100, fontSize: 20, fill: "#000000", rotation: 0 }) as El;
const sourceOf = (id: string, page: Partial<PageState> = {}, masterElements: El[] = []): StudioPagePictureSource =>
  ({ page: { id, elements: [words(`${id}-text`)], bg: "#ffffff", bgGrad: null, canvasH: 1080, ...page }, masterElements, theme: "soft" });
const slot = (source: StudioPagePictureSource, distance = 0): StudioPagePictureSlot => ({ source, distance: () => distance });

/** 그리기를 하나씩 손으로 끝낸다. */
function bench() {
  const jobs: {
    readonly id: string; readonly signal: AbortSignal; readonly missing: StudioCaptureMissingImages;
    readonly done: (bytes?: number, missingImages?: number) => void; readonly fail: () => void;
  }[] = [];
  const shelf = createStudioPagePictureShelf((source, signal, missing) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
    jobs.push({
      id: source.page.id, signal, missing,
      done: (bytes = 1, missingImages = 0) => resolve({ picture: { size: bytes } as Blob, missingImages }), fail: () => reject(new Error("asset-load")),
    });
  }), async () => undefined);
  const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };
  return { shelf, jobs, settle, ids: () => jobs.map(({ id }) => id) };
}

let urls = 0;
const revoked: string[] = [];
beforeEach(() => {
  urls = 0;
  revoked.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal("URL", { createObjectURL: () => `blob:${++urls}`, revokeObjectURL: (url: string) => { revoked.push(url); } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("페이지 그림 보관대", () => {
  it("한 번에 한 장씩, 화면 가운데에 가까운 페이지부터 그린다. 그사이 스크롤하면 그 자리에서 다시 고른다", async () => {
    const { shelf, jobs, settle, ids } = bench();
    let far = 900, near = 300;
    shelf.want(slot(sourceOf("a"), 0));
    shelf.want({ source: sourceOf("b"), distance: () => far });
    shelf.want({ source: sourceOf("c"), distance: () => near });
    await settle();
    expect(ids()).toEqual(["a"]);
    [far, near] = [10, 700];
    jobs[0]!.done();
    await settle();
    expect(ids()).toEqual(["a", "b"]);
    jobs[1]!.done();
    await settle();
    expect(ids()).toEqual(["a", "b", "c"]);
  });

  it("그림이 달라지지 않은 페이지는 다시 그리지 않는다. 요소를 새 객체로 옮겨 담거나 색보정만 바꿔도 그대로 쓴다", async () => {
    const { shelf, jobs, settle, ids } = bench();
    const first = sourceOf("a", { grade: undefined }, [words("logo")]);
    const release = shelf.want(slot(first));
    await settle();
    jobs[0]!.done();
    await settle();
    expect(shelf.read(first)).toMatchObject({ status: "ready", url: "blob:1" });

    const copied: StudioPagePictureSource = {
      ...first, masterElements: first.masterElements.map((el) => ({ ...el })), page: { ...first.page, grade: { brightness: 40 } as PageState["grade"], note: "메모" },
    };
    release();
    shelf.want(slot(copied));
    await settle();
    expect(ids()).toEqual(["a"]);
    expect(shelf.read(copied)).toBe(shelf.read(first));

    const edited = { ...first, page: { ...first.page, elements: [words("a-text", "고친 대사")] } };
    expect(shelf.read(edited)).toMatchObject({ status: "waiting", url: null });
    expect(shelf.read(edited)).toBe(shelf.read(edited));
    shelf.want(slot(edited));
    await settle();
    expect(ids()).toEqual(["a", "a"]);
    jobs[1]!.done();
    await settle();
    expect(shelf.read(edited)).toMatchObject({ status: "ready", url: "blob:2" });
    expect(revoked).toEqual(["blob:1"]);
  });

  it("같은 페이지 id와 원고 값이어도 다른 작품·로그인 범위에는 이미 그린 비공개 그림을 돌려주지 않는다", async () => {
    const { shelf, jobs, settle } = bench();
    const first = { ...sourceOf("shared-page-id"), authority: "author-A/work-A" };
    const leave = shelf.want(slot(first));
    await settle();
    jobs[0]!.done();
    await settle();
    expect(shelf.read(first).url).toBe("blob:1");

    leave();
    // Same ids and even the same opaque work-asset reference may resolve differently under another authority.
    const second = { ...first, authority: "author-B/work-B" };
    expect(shelf.read(second)).toMatchObject({ status: "waiting", url: null });
    shelf.want(slot(second));
    await settle();
    expect(jobs).toHaveLength(2);
    jobs[1]!.done();
    await settle();
    expect(shelf.read(second).url).toBe("blob:2");
  });

  it("내보내기 창의 그림은 독자 미리보기의 것과 따로 둔다. 같은 페이지를 함께 띄워도 서로 지우지 않는다", async () => {
    const { shelf, jobs, settle, ids } = bench();
    const reader = sourceOf("a");
    const exported: StudioPagePictureSource = { ...reader, use: "export", isTransparent: true, frameWidth: 160 };
    shelf.want(slot(reader));
    const release = shelf.want(slot(exported));
    await settle();
    jobs[0]!.done();
    await settle();
    jobs[1]!.done();
    await settle();
    expect(ids()).toEqual(["a", "a"]);
    expect([shelf.read(reader), shelf.read(exported)]).toMatchObject([{ status: "ready", url: "blob:1" }, { status: "ready", url: "blob:2" }]);
    // 배경을 넣기로 바꾸면 내보낼 그림만 다시 그린다.
    const opaque = { ...exported, isTransparent: false };
    expect(shelf.read(opaque)).toMatchObject({ status: "waiting", url: null });
    release();
    shelf.want(slot(opaque));
    await settle();
    jobs[2]!.done();
    await settle();
    expect([shelf.read(reader), shelf.read(opaque)]).toMatchObject([{ url: "blob:1" }, { url: "blob:3" }]);
    expect(ids()).toHaveLength(3);
  });

  it("그리는 동안 원고가 바뀌면 옛 그림을 그만두고 새 원고로 그린다. 화면만 다시 그려진 것이면 이어서 그린다", async () => {
    const { shelf, jobs, settle, ids } = bench();
    const before = sourceOf("a");
    const release = shelf.want(slot(before));
    await settle();
    release();
    const again = shelf.want(slot({ ...before, page: { ...before.page } }));
    await settle();
    expect(jobs[0]!.signal.aborted).toBe(false);

    again();
    const after = sourceOf("a", { bg: "#000000" });
    shelf.want(slot(after));
    await settle();
    expect(jobs[0]!.signal.aborted).toBe(true);
    expect(ids()).toEqual(["a", "a"]);
    jobs[1]!.done();
    await settle();
    expect(shelf.read(after)).toMatchObject({ status: "ready" });
  });

  it("그리지 못한 페이지는 실패로 알리고 다음 페이지로 넘어간다. 닫았다 열면 한 번 더 그려 본다", async () => {
    const { shelf, jobs, settle, ids } = bench();
    const heard = vi.fn();
    shelf.subscribe(heard);
    const [a, b] = [sourceOf("a"), sourceOf("b")];
    const releases = [shelf.want(slot(a, 0)), shelf.want(slot(b, 1))];
    await settle();
    jobs[0]!.fail();
    await settle();
    expect(shelf.read(a)).toMatchObject({ status: "failed", url: null });
    expect(heard).toHaveBeenCalledOnce();
    expect(ids()).toEqual(["a", "b"]);
    jobs[1]!.done();
    await settle();
    // 화면이 다시 그려지면 자리를 거두고 곧바로 다시 놓는다. 닫은 것이 아니므로 또 그리지 않는다.
    for (const release of releases.splice(0)) release();
    releases.push(shelf.want(slot({ ...a })), shelf.want(slot({ ...b }, 1)));
    await settle();
    expect(ids()).toEqual(["a", "b"]);
    for (const release of releases) release();
    await settle();
    shelf.want(slot(a));
    await settle();
    expect(ids()).toEqual(["a", "b", "a"]);
  });

  it("그리다 만 페이지가 기다리던 그림은 빠진 것으로 넘기지 않는다", async () => {
    const { shelf, jobs, settle } = bench();
    const before = sourceOf("a");
    const leave = shelf.want(slot(before, 0));
    shelf.want(slot(sourceOf("b"), 1));
    await settle();
    leave();
    shelf.want(slot({ ...before, page: { ...before.page, bg: "#000000" } }, 0));
    await Promise.resolve();
    // 그만두라고 한 뒤에 오지 않은 그림을 적는다.
    jobs[0]!.missing.set("사진", true);
    await settle();
    expect(jobs[0]!.signal.aborted).toBe(true);
    expect([...jobs[1]!.missing]).toEqual([]);
  });

  it("그림이 빠진 페이지는 빠진 수를 알리고, 닫았다 열면 다시 그린다", async () => {
    const { shelf, jobs, settle, ids } = bench();
    const [a, b] = [sourceOf("a"), sourceOf("b")];
    const releases = [shelf.want(slot(a, 0)), shelf.want(slot(b, 1))];
    await settle();
    jobs[0]!.done(1, 2);
    await settle();
    jobs[1]!.done();
    await settle();
    expect([shelf.read(a), shelf.read(b)]).toMatchObject([{ status: "ready", missingImages: 2 }, { status: "ready", missingImages: 0 }]);
    for (const release of releases) release();
    await settle();
    shelf.want(slot(a, 0));
    shelf.want(slot(b, 1));
    await settle();
    expect(ids()).toEqual(["a", "b", "a"]);
  });

  it("오지 않는 그림은 페이지마다 기다리지 않는다. 원고를 고치거나 닫았다 열면 처음부터 다시 받아 본다", async () => {
    const { shelf, jobs, settle } = bench();
    const [a, b, c] = [sourceOf("a"), sourceOf("b"), sourceOf("c")];
    const release = shelf.want(slot(a, 0));
    shelf.want(slot(b, 1));
    await settle();
    jobs[0]!.missing.set("로고", true);
    jobs[0]!.done(1, 1);
    await settle();
    expect([...jobs[1]!.missing]).toEqual([["로고", true]]);
    jobs[1]!.done(1, 1);
    await settle();

    release();
    const leave = shelf.want(slot({ ...a, page: { ...a.page, bg: "#000000" } }));
    await settle();
    expect([...jobs[2]!.missing]).toEqual([]);
    // 이번에는 왔다. 이어서 그리는 페이지도 그 그림을 기다린다.
    jobs[2]!.missing.set("로고", false);
    jobs[2]!.done();
    await settle();
    shelf.want(slot(c));
    await settle();
    expect([...jobs[3]!.missing]).toEqual([["로고", false]]);
    leave();
  });

  it("모두 닫으면 그리던 것을 그만두고, 한동안 다시 열지 않으면 그림을 비운다", async () => {
    const { shelf, jobs, settle } = bench();
    const [a, b] = [sourceOf("a"), sourceOf("b")];
    const releases = [shelf.want(slot(a, 0)), shelf.want(slot(b, 1))];
    await settle();
    jobs[0]!.done();
    await settle();
    for (const release of releases) release();
    await settle();
    expect(jobs[1]!.signal.aborted).toBe(true);
    expect(shelf.read(b)).toMatchObject({ status: "waiting", url: null });
    expect(shelf.read(a)).toMatchObject({ status: "ready" });
    vi.advanceTimersByTime(3 * 60_000);
    expect(shelf.read(a)).toMatchObject({ status: "waiting", url: null });
    expect(revoked).toEqual(["blob:1"]);
  });

  it("이미 그린 큰 페이지가 화면 밖으로 나가면 새 그리기 없이도 보관 한도를 회복한다", async () => {
    const { shelf, jobs, settle } = bench();
    const a = sourceOf("a"), b = sourceOf("b");
    const leave = shelf.want(slot(a));
    shelf.want(slot(b));
    const half = 50 * 1024 * 1024;
    await settle();
    jobs[0]!.done(half);
    await settle();
    jobs[1]!.done(half);
    await settle();
    expect(shelf.read(a).url).toBe("blob:1");
    leave();
    await settle();
    expect(shelf.read(a).url).toBeNull();
    expect(shelf.read(b).url).toBe("blob:2");
    expect(revoked).toContain("blob:1");
    expect(jobs).toHaveLength(2);
  });

  it("그림이 너무 많이 쌓이면 보이지 않는 페이지의 것부터 버린다", async () => {
    const { shelf, jobs, settle } = bench();
    const [a, b, c] = [sourceOf("a"), sourceOf("b"), sourceOf("c")];
    const half = 50 * 1024 * 1024;
    const leave = shelf.want(slot(a, 0));
    await settle();
    jobs[0]!.done(half);
    await settle();
    shelf.want(slot(b, 0));
    leave();
    await settle();
    jobs[1]!.done(half);
    await settle();
    expect(shelf.read(a)).toMatchObject({ status: "waiting", url: null });
    shelf.want(slot(c, 0));
    await settle();
    jobs[2]!.done(half);
    await settle();
    // 보이는 두 장은 한도를 넘어도 남긴다.
    expect([shelf.read(b).status, shelf.read(c).status]).toEqual(["ready", "ready"]);
  });
});

describe("isSameStudioPagePicture", () => {
  it("테마, 배경, 종이, 레이어 그룹, 공통 요소, 크기가 달라지면 다른 그림이다", () => {
    const base = sourceOf("a", { bgGrad: ["#fff", "#000"] });
    expect(isSameStudioPagePicture(base, { ...base, page: { ...base.page, bgGrad: ["#fff", "#000"] } })).toBe(true);
    expect(isSameStudioPagePicture(base, { ...base, theme: "classic" })).toBe(false);
    expect(isSameStudioPagePicture(base, { ...base, masterElements: [words("logo")] })).toBe(false);
    expect(isSameStudioPagePicture(base, { ...base, isTransparent: true })).toBe(false);
    expect(isSameStudioPagePicture(base, { ...base, frameWidth: 160 })).toBe(false);
    for (const change of [{ bg: "#000" }, { bgGrad: ["#fff", "#111"] }, { canvasH: 2000 }, { hideMaster: true }, { groups: [] }, { paperGrainVisible: true }]) {
      expect(isSameStudioPagePicture(base, { ...base, page: { ...base.page, ...change } })).toBe(false);
    }
  });
});
