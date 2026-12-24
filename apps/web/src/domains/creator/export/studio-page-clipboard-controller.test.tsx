// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createEmptyAnimationTimelineDoc } from "../timeline/anim-tracks";
import {
  studioClipboardImageFiles,
  useStudioPageClipboard,
} from "../project/page-clipboard-controller";

import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";

const decode = vi.hoisted(() => ({ waiting: [] as (() => void)[] }));
vi.mock("../studio-legacy-editor-runtime-helpers", async (original) => ({
  ...(await original<typeof import("../studio-legacy-editor-runtime-helpers")>()),
  loadStudioCanvasImageFile: () => new Promise((resolve) => {
    decode.waiting.push(() => resolve({ src: "data:image/png;base64,AA==", width: 40, height: 20 }));
  }),
}));

const source = {
  id: "text-source",
  type: "text",
  text: "대사",
  x: 100,
  y: 200,
  width: 220,
  fontSize: 40,
  fill: "#111111",
  rotation: 0,
} as unknown as El;

function renderClipboard(
  elements: El[] = [source],
  selectedId: string | null = source.id,
  marqueeIds: string[] = [],
) {
  // 원고는 커밋하면 바로 바뀌고, 화면이 쥔 elements는 다시 그리기 전까지 그대로다.
  let document = elements;
  let documentGeneration = 0;
  let strokesOnlyFrom: number | null = null;
  const edit = (nextElements: El[], strokesOnly = false) => { strokesOnlyFrom = strokesOnly ? strokesOnlyFrom ?? documentGeneration : null; document = nextElements; documentGeneration += 1; };
  const commit = vi.fn((nextElements: El[]) => { edit(nextElements); return true; });
  const setError = vi.fn();
  const setSelectedId = vi.fn();
  const setMarqueeIds = vi.fn();
  const setTool = vi.fn();
  const announceDrawingShortcut = vi.fn();
  const activePage = { id: "page-1", elements } as unknown as PageState;
  const currentPageIdRef = { current: activePage.id };
  const masterEditModeRef = { current: false };

  const hook = renderHook(() => useStudioPageClipboard({
    activePage,
    pages: [activePage],
    masterEditMode: false,
    activeSurfaceReviewLocked: false,
    activeSurfaceReviewLockedRef: { current: false },
    collaborationDocumentLocked: false,
    collaborationLockMessage: () => "locked",
    elements,
    selectedId,
    marqueeIds,
    groups: [],
    animTimeline: createEmptyAnimationTimelineDoc(),
    canvasW: 720,
    canvasH: 1080,
    editing: null,
    timelapseCapturing: false,
    studioAuthUserId: "artist",
    workId: "work-1",
    currentPageIdRef,
    masterEditModeRef,
    captureStudioMutationTicket: () => ({ documentGeneration }) as never,
    canApplyStudioMutation: (ticket) => ticket.documentGeneration === documentGeneration || (ticket.acrossStrokes === true && strokesOnlyFrom !== null && ticket.documentGeneration >= strokesOnlyFrom),
    deleteLayerElements: () => true,
    commit,
    commitPages: () => true,
    nextAssetInsertionPlacement: () => ({}) as never,
    readCurrentElements: () => document,
    setMarqueeIds,
    setSelectedId,
    setTool,
    announceDrawingShortcut,
    setError,
  }));

  return {
    ...hook,
    edit,
    announceDrawingShortcut,
    setError,
    commit,
    setMarqueeIds,
    setSelectedId,
    setTool,
  };
}

afterEach(() => {
  cleanup();
  decode.waiting.length = 0;
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const clipboardPng = (lastModified: number, body = "png") =>
  new File([body], "image.png", { type: "image/png", lastModified });
/** 크로미움처럼 읽을 때마다 File을 새로 만드는 클립보드. 읽을 때마다 시각이 1ms씩 간다. */
function chromiumClipboard(images = 1) {
  let now = 1_000;
  const read = () => clipboardPng(now++);
  return {
    items: Array.from({ length: images }, () => ({ kind: "file", type: "image/png", getAsFile: read })),
    get files() { return Array.from({ length: images }, read); },
    getData: () => "",
  };
}
/** 브라우저가 낸 붙여넣기만 받으므로, window에 건 처리기를 isTrusted인 이벤트로 부른다. */
function captureWindowPaste() {
  const listen = vi.spyOn(globalThis, "addEventListener");
  return (clipboardData: unknown) => {
    const handler = listen.mock.calls.filter(([type]) => type === "paste").at(-1)![1] as (event: unknown) => void;
    const preventDefault = vi.fn();
    act(() => handler({ isTrusted: true, target: document.body, defaultPrevented: false, clipboardData, preventDefault }));
    return preventDefault;
  };
}
async function finishDecoding(count: number) {
  await vi.waitFor(() => expect(decode.waiting).toHaveLength(count));
  await act(async () => { for (const finish of decode.waiting) finish(); });
}
const images = (elements: El[]) => elements.filter(({ type }) => type === "image");

describe("바깥 그림 붙여넣기", () => {
  it("items와 files의 시각이 달라도 한 번 붙이면 한 장이다", async () => {
    const paste = captureWindowPaste();
    const hook = renderClipboard();
    expect(paste(chromiumClipboard())).toHaveBeenCalled();
    await finishDecoding(1);
    expect(hook.commit).toHaveBeenCalledTimes(1);
    expect(images(hook.commit.mock.calls[0]![0])).toHaveLength(1);
    expect(hook.commit.mock.calls[0]![0][0]).toBe(source);
  });

  it("그림을 푸는 사이 한 번 더 붙이면 두 장이 따로 들어간다", async () => {
    const paste = captureWindowPaste();
    const hook = renderClipboard();
    paste(chromiumClipboard());
    paste(chromiumClipboard());
    await finishDecoding(2);
    expect(hook.commit.mock.calls.map(([next]) => images(next).length)).toEqual([1, 2]);
  });

  it("그림을 푸는 사이 획이 들어와도 획 위에 넣는다", async () => {
    const paste = captureWindowPaste();
    const hook = renderClipboard();
    paste(chromiumClipboard());
    paste(chromiumClipboard());
    hook.edit([source, { ...source, id: "stroke", type: "draw" } as never], true);
    await finishDecoding(2);
    const [first, second] = hook.commit.mock.calls.map(([next]) => next);
    expect([first, second].map((next) => images(next!).length)).toEqual([1, 2]);
    expect(second!.slice(0, 2).map(({ id }) => id)).toEqual([source.id, "stroke"]);
  });

  it("그림을 푸는 사이 다른 원고로 바뀌면 넣지 않는다", async () => {
    const paste = captureWindowPaste();
    const hook = renderClipboard();
    paste(chromiumClipboard());
    hook.edit([{ ...source, id: "other-document" }]);
    await finishDecoding(1);
    expect(hook.commit).not.toHaveBeenCalled();
  });

  it("같은 요소 id를 유지한 다른 문서 세대에는 붙이지 않는다", async () => {
    const paste = captureWindowPaste();
    const hook = renderClipboard();
    paste(chromiumClipboard());
    hook.edit([{ ...source, x: 500 } as El]);
    await finishDecoding(1);
    expect(hook.commit).not.toHaveBeenCalled();
  });

  it("같은 요소 참조를 가진 페이지 메타데이터 변경에도 오래된 붙여넣기를 취소한다", async () => {
    const paste = captureWindowPaste();
    const hook = renderClipboard();
    paste(chromiumClipboard());
    hook.edit([source]);
    await finishDecoding(1);
    expect(hook.commit).not.toHaveBeenCalled();
  });

  it("빈 페이지에 연달아 붙인 두 그림을 잃지 않는다", async () => {
    const paste = captureWindowPaste();
    const hook = renderClipboard([]);
    paste(chromiumClipboard());
    paste(chromiumClipboard());
    await finishDecoding(2);
    expect(hook.commit.mock.calls.map(([next]) => images(next).length)).toEqual([1, 2]);
  });

  it("이름과 크기가 같은 다른 그림 두 장은 둘 다 살린다", () => {
    expect(studioClipboardImageFiles(chromiumClipboard(2) as never)).toHaveLength(2);
    const onlyInItems = clipboardPng(1, "aaa");
    expect(studioClipboardImageFiles({
      items: [{ kind: "file", type: "image/png", getAsFile: () => onlyInItems }],
      files: [clipboardPng(2, "aaa"), clipboardPng(3, "bbb")],
    } as never)).toHaveLength(2);
  });

  it("OS 클립보드를 읽는 동안 원고가 바뀌면 원래 붙여넣기를 취소한다", async () => {
    const read = Promise.withResolvers<unknown[]>();
    vi.stubGlobal("navigator", { clipboard: { read: () => read.promise } });
    const paste = captureWindowPaste();
    const hook = renderClipboard();
    paste({ items: [], files: [], getData: () => "" });
    hook.edit([source]);
    read.resolve([{ types: ["image/png"], getType: async () => new Blob(["png"], { type: "image/png" }) }]);
    await finishDecoding(1);
    expect(hook.commit).not.toHaveBeenCalled();
  });

  it("OS 읽기가 서로 다른 시간에 끝나도 같은 페이지의 연속 붙여넣기를 지킨다", async () => {
    const reads = [Promise.withResolvers<unknown[]>(), Promise.withResolvers<unknown[]>()];
    let readCount = 0;
    vi.stubGlobal("navigator", { clipboard: { read: () => reads[readCount++]!.promise } });
    const paste = captureWindowPaste();
    const hook = renderClipboard();
    const blank = { items: [], files: [], getData: () => "" };
    paste(blank);
    paste(blank);
    const items = [{ types: ["image/png"], getType: async () => new Blob(["png"], { type: "image/png" }) }];
    reads[0]!.resolve(items);
    await finishDecoding(1);
    reads[1]!.resolve(items);
    await finishDecoding(2);
    expect(hook.commit.mock.calls.map(([next]) => images(next).length)).toEqual([1, 2]);
  });

  it("메뉴의 붙여넣기도 클립보드를 한 번 읽어 한 장을 넣는다", async () => {
    const read = vi.fn(async () => [{ types: ["image/png"], getType: async () => new Blob(["png"], { type: "image/png" }) }]);
    vi.stubGlobal("navigator", { clipboard: { read } });
    const hook = renderClipboard();
    let pasted: Promise<boolean> | undefined;
    act(() => { pasted = hook.result.current.pasteStudioElementsFromClipboard("cascade"); });
    await finishDecoding(1);
    expect(await pasted).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
    expect(hook.commit).toHaveBeenCalledTimes(1);
    expect(images(hook.commit.mock.calls[0]![0])).toHaveLength(1);
  });
});

describe("Studio external clipboard images", () => {
  it("merges item and file clipboard sources without inserting the same image twice", () => {
    const png = new File(["png"], "clipboard.png", { type: "image/png", lastModified: 1 });
    const qoi = new File(["qoi"], "reference.qoi", { type: "", lastModified: 2 });
    const note = new File(["text"], "notes.txt", { type: "text/plain", lastModified: 3 });
    const clipboardData = {
      items: [
        { kind: "file", type: "image/png", getAsFile: () => png },
        { kind: "string", type: "text/plain", getAsFile: () => null },
      ],
      files: [png, qoi, note],
    } as unknown as Pick<DataTransfer, "items" | "files">;

    expect(studioClipboardImageFiles(clipboardData)).toEqual([png, qoi]);
  });

  it("keeps multiple image items in clipboard order", () => {
    const first = new File(["a"], "a.png", { type: "image/png" });
    const second = new File(["b"], "b.webp", { type: "image/webp" });
    const clipboardData = {
      items: [
        { kind: "file", type: "image/png", getAsFile: () => first },
        { kind: "file", type: "image/webp", getAsFile: () => second },
      ],
      files: [],
    } as unknown as Pick<DataTransfer, "items" | "files">;

    expect(studioClipboardImageFiles(clipboardData)).toEqual([first, second]);
  });
});

describe("Studio duplicate placement", () => {
  it("commits Option/Alt-drag as one in-place clone carrying the terminal drag patch", () => {
    const hook = renderClipboard();
    let duplicated = false;
    act(() => {
      duplicated = hook.result.current.duplicateSelected({
        placement: "in-place",
        patch: { x: 360, y: 480 },
        announcement: "복제하여 이동",
      });
    });

    expect(duplicated).toBe(true);
    expect(hook.commit).toHaveBeenCalledTimes(1);
    const [nextElements] = hook.commit.mock.calls[0]!;
    expect(nextElements).toHaveLength(2);
    expect(nextElements[0]).toBe(source);
    expect(nextElements[0]).toMatchObject({ id: source.id, x: 100, y: 200 });
    expect(nextElements[1]).toMatchObject({ type: "text", x: 360, y: 480 });
    expect(nextElements[1].id).not.toBe(source.id);
    expect(hook.setSelectedId).toHaveBeenCalledWith(nextElements[1].id);
    expect(hook.setMarqueeIds).toHaveBeenCalledWith([]);
    expect(hook.setTool).toHaveBeenCalledWith("select");
    expect(hook.announceDrawingShortcut).toHaveBeenCalledWith("복제하여 이동");
  });


  it("translates a mixed multi-selection as one duplicate transaction", () => {
    const draw = {
      id: "draw-source",
      type: "draw",
      kind: "freehand",
      points: [10, 20, 30, 40],
      stroke: "#111111",
      strokeWidth: 4,
    } as unknown as El;
    const hook = renderClipboard([source, draw], null, [source.id, draw.id]);

    act(() => {
      hook.result.current.duplicateSelected({
        placement: "in-place",
        translation: { deltaX: 30, deltaY: -20 },
        announcement: "선택 항목을 복제하여 이동",
      });
    });

    expect(hook.commit).toHaveBeenCalledTimes(1);
    const [nextElements] = hook.commit.mock.calls[0]!;
    expect(nextElements).toHaveLength(4);
    expect(nextElements.slice(0, 2)).toEqual([source, draw]);
    expect(nextElements[2]).toMatchObject({ type: "text", x: 130, y: 180 });
    expect(nextElements[3]).toMatchObject({
      type: "draw",
      points: [40, 0, 60, 20],
    });
    expect(nextElements[2].id).not.toBe(source.id);
    expect(nextElements[3].id).not.toBe(draw.id);
    expect(hook.setMarqueeIds).toHaveBeenCalledWith([
      nextElements[2].id,
      nextElements[3].id,
    ]);
    expect(hook.setSelectedId).toHaveBeenCalledWith(null);
  });

  it("does not let a gesture patch overwrite the planner's fresh identity", () => {
    const hook = renderClipboard();
    act(() => {
      hook.result.current.duplicateSelected({
        placement: "in-place",
        patch: { id: source.id, x: 240, y: 260 } as Partial<El>,
      });
    });

    const [nextElements] = hook.commit.mock.calls[0]!;
    expect(nextElements[1].id).not.toBe(source.id);
    expect(nextElements[1]).toMatchObject({ x: 240, y: 260 });
  });
});

describe("native 6패스 복제 경계", () => {
  it("직접 복제와 잘라내기는 문서 commit 전에 원본 입장 미지원 안내로 거부한다", () => {
    const native: El = { id: "native-line", type: "image", src: `studio-opfs-cas:sha256:${"a".repeat(64)}`, x: 0, y: 0, width: 1, height: 1, rotation: 0,
      bg3dLtBundleReference: { kind: "bg3d-sixpass-bundle", bundleId: "bundle-one", renderRevisionId: "revision-one", manifestHash: `sha256:${"b".repeat(64)}`, role: "main-line", elementId: "native-line" } };
    const hook = renderClipboard([native], native.id);
    act(() => { expect(hook.result.current.duplicateSelected()).toBe(false); expect(hook.result.current.cutSelectedElements()).toBe(false); });
    expect(hook.commit).not.toHaveBeenCalled(); expect(hook.setError).toHaveBeenLastCalledWith(expect.stringContaining("아직 지원하지 않아요"));
  });
});
