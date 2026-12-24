// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_DOCUMENT_FONTS_LINK_ID,
  STUDIO_PRESET_FONTS_LINK_ID,
  ensureStudioDocumentFontStylesheet,
  type StudioFontBearingElementLike,
} from "../../workspace/preset-font-loading";
import { useStudioCanvasFontFamily } from "../../workspace/studio-font-epoch";
import { useStudioDocumentFontLoading } from "./useStudioDocumentFontLoading";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

const originalFonts = Object.getOwnPropertyDescriptor(document, "fonts");
let ready: ReturnType<typeof deferred>;
let fonts: EventTarget & { ready: Promise<void> };

beforeEach(() => {
  ready = deferred();
  fonts = Object.assign(new EventTarget(), { ready: ready.promise });
  Object.defineProperty(document, "fonts", { configurable: true, value: fonts });

});

afterEach(() => {
  cleanup();
  document.getElementById(STUDIO_DOCUMENT_FONTS_LINK_ID)?.remove();
  vi.restoreAllMocks();
  if (originalFonts) Object.defineProperty(document, "fonts", originalFonts);
  else Reflect.deleteProperty(document, "fonts");
});

function fixture(elements: readonly StudioFontBearingElementLike[] = []) {
  const stageRef = { current: { batchDraw: vi.fn() } };
  return { elements, stageRef };
}

function stylesheet(): HTMLLinkElement | null {
  return document.getElementById(STUDIO_DOCUMENT_FONTS_LINK_ID) as HTMLLinkElement | null;
}

describe("useStudioDocumentFontLoading", () => {
  it("does not request unused fonts and repaints the current stage when browser fonts arrive", async () => {
    const options = fixture([{ type: "image" }]);
    const originalStage = options.stageRef.current;
    const { unmount } = renderHook(() => useStudioDocumentFontLoading(options));
    expect(stylesheet()).toBeNull();
    expect(document.getElementById(STUDIO_PRESET_FONTS_LINK_ID)).toBeNull();
    const nextStage = { batchDraw: vi.fn() };
    options.stageRef.current = nextStage;
    await act(async () => { ready.resolve(); await ready.promise; });
    expect(originalStage.batchDraw).not.toHaveBeenCalled();
    expect(nextStage.batchDraw).not.toHaveBeenCalled();
    act(() => { fonts.dispatchEvent(new Event("loadingdone")); });
    expect(nextStage.batchDraw).toHaveBeenCalledTimes(1);
    unmount();
    fonts.dispatchEvent(new Event("loadingdone"));
    expect(nextStage.batchDraw).toHaveBeenCalledTimes(1);
  });

  it("글꼴이 도착하면 캔버스에 줄 이름을 바꿔 폭부터 다시 재게 한다", () => {
    const options = fixture();
    const { result } = renderHook(() => {
      useStudioDocumentFontLoading(options);
      return useStudioCanvasFontFamily("Pretendard, sans-serif");
    });
    const before = result.current;
    act(() => { fonts.dispatchEvent(new Event("loadingdone")); });
    // 앞의 글꼴이 그대로 있어 모양은 같고, 이름만 달라진다.
    expect(result.current).toMatch(/^Pretendard, sans-serif, studio-font-\d+$/u);
    expect(result.current).not.toBe(before);
  });

  it("원고가 쓰는 이름의 글꼴을 등록했으면 한 번 더 칠해 부르게 한다", () => {
    const options = fixture();
    vi.stubGlobal("FontFace", class { constructor(readonly family: string) {} });
    const added: { family: string }[] = [];
    Object.assign(fonts, { add: (face: { family: string }) => added.push(face), [Symbol.iterator]: () => added[Symbol.iterator]() });
    renderHook(() => useStudioDocumentFontLoading(options));
    expect(added.map(({ family }) => family)).toEqual(["Pretendard"]);
    expect(options.stageRef.current.batchDraw).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("updates one stylesheet for late document fonts and repaints when its new href finishes", async () => {
    const options = fixture();
    const { rerender } = renderHook(
      ({ elements }) => useStudioDocumentFontLoading({ ...options, elements }),
      { initialProps: { elements: options.elements } },
    );
    expect(stylesheet()).toBeNull();
    rerender({ elements: [{ type: "text", font: "Jua" }] });
    const link = stylesheet();
    expect(link?.href).toContain("family=Jua");
    expect(link?.href).not.toContain("Gaegu");
    await act(async () => { ready.resolve(); await ready.promise; });
    expect(options.stageRef.current.batchDraw).toHaveBeenCalledTimes(1);

    const nextLoad = deferred();
    fonts.ready = nextLoad.promise;
    rerender({ elements: [{ type: "text", font: "Gaegu" }] });
    expect(stylesheet()).toBe(link);
    expect(link?.href).toContain("family=Gaegu");
    expect(link?.href).not.toContain("family=Jua");
    await act(async () => { nextLoad.resolve(); await nextLoad.promise; });
    expect(options.stageRef.current.batchDraw).toHaveBeenCalledTimes(2);
    rerender({ elements: [{ type: "bubble", font: "Gaegu" }, { type: "image" }] });
    await act(async () => { await Promise.resolve(); });
    expect(options.stageRef.current.batchDraw).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll(`#${STUDIO_DOCUMENT_FONTS_LINK_ID}`)).toHaveLength(1);
  });

  it("reuses an existing document stylesheet and schedules its pending ready repaint once", async () => {
    const href = "https://fonts.googleapis.com/css2?family=Jua&display=swap";
    ensureStudioDocumentFontStylesheet(href);
    const link = stylesheet();
    const options = fixture([{ type: "text", font: "Jua" }]);
    renderHook(() => useStudioDocumentFontLoading(options));
    expect(stylesheet()).toBe(link);
    expect(stylesheet()?.href).toBe(href);
    await act(async () => { ready.resolve(); await ready.promise; });
    expect(options.stageRef.current.batchDraw).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending ready repaint and loadingdone listener on unmount", async () => {
    const options = fixture([{ type: "text", font: "Jua" }]);
    const { unmount } = renderHook(() => useStudioDocumentFontLoading(options));
    expect(stylesheet()?.href).toContain("family=Jua");
    unmount();
    await act(async () => { ready.resolve(); await ready.promise; });
    fonts.dispatchEvent(new Event("loadingdone"));
    expect(options.stageRef.current.batchDraw).not.toHaveBeenCalled();
  });

  it("cancels an older document ready callback when its font set changes", async () => {
    const options = fixture([{ type: "text", font: "Jua" }]);
    const { rerender } = renderHook(
      ({ elements }) => useStudioDocumentFontLoading({ ...options, elements }),
      { initialProps: { elements: options.elements } },
    );
    const nextLoad = deferred();
    fonts.ready = nextLoad.promise;
    rerender({ elements: [{ type: "text", font: "Gaegu" }] });
    await act(async () => { ready.resolve(); await ready.promise; });
    expect(options.stageRef.current.batchDraw).not.toHaveBeenCalled();
    await act(async () => { nextLoad.resolve(); await nextLoad.promise; });
    expect(options.stageRef.current.batchDraw).toHaveBeenCalledTimes(1);
  });

  it("keeps one stylesheet and active listener across StrictMode setup and cleanup", async () => {
    const options = fixture([{ type: "text", font: "Jua" }]);
    const { unmount } = renderHook(() => useStudioDocumentFontLoading(options), { wrapper: StrictMode });
    expect(document.querySelectorAll(`#${STUDIO_DOCUMENT_FONTS_LINK_ID}`)).toHaveLength(1);
    await act(async () => { ready.resolve(); await ready.promise; });
    expect(options.stageRef.current.batchDraw).toHaveBeenCalledTimes(1);
    options.stageRef.current.batchDraw.mockClear();
    act(() => { fonts.dispatchEvent(new Event("loadingdone")); });
    expect(options.stageRef.current.batchDraw).toHaveBeenCalledTimes(1);
    unmount();
    fonts.dispatchEvent(new Event("loadingdone"));
    expect(options.stageRef.current.batchDraw).toHaveBeenCalledTimes(1);
  });

  it("observes non-preset font loads immediately, without waiting for document font preparation", () => {
    const options = fixture([{ type: "text", font: "Uploaded custom font" }]);
    renderHook(() => useStudioDocumentFontLoading(options));
    act(() => { fonts.dispatchEvent(new Event("loadingdone")); });
    expect(options.stageRef.current.batchDraw).toHaveBeenCalledTimes(1);
    expect(stylesheet()).toBeNull();
  });

  it("ignores ready callbacks for a document that no longer uses preset fonts", async () => {
    const options = fixture([{ type: "text", font: "Jua" }]);
    const { rerender } = renderHook(
      ({ elements }) => useStudioDocumentFontLoading({ ...options, elements }),
      { initialProps: { elements: options.elements } },
    );
    rerender({ elements: [{ type: "image" }] });
    await act(async () => { ready.resolve(); await ready.promise; });
    expect(options.stageRef.current.batchDraw).not.toHaveBeenCalled();
  });
});
