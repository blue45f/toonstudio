// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { StudioPageThumbnail } from "../StudioPageThumbnails";
import { advanceStudioFontEpoch } from "../workspace/studio-font-epoch";

import type { ThumbElement, ThumbPageLike } from "../studio-page-thumbs";

const page = (elements: readonly Record<string, unknown>[]): ThumbPageLike =>
  ({ id: "p", bg: "#ffffff", bgGrad: null, canvasH: 1080, elements: elements as unknown as ThumbElement[] });

describe("목록 썸네일과 늦게 도착한 글꼴", () => {
  let root: Root;
  let host: HTMLDivElement;
  let letterWidth = 10;
  let show: (near: boolean) => void = () => {};

  beforeEach(() => {
    letterWidth = 10;
    // 글자마다 같은 폭으로 재는 자. 측정에 쓰는 캔버스는 하나를 만들어 계속 쓴다.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => ({ font: "", measureText: (text: string) => ({ width: text.length * letterWidth }) }) as never,
    );
    vi.stubGlobal("IntersectionObserver", class {
      constructor(callback: IntersectionObserverCallback) {
        show = (isIntersecting) => callback([{ isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      observe() {}
      disconnect() {}
    });
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const lines = () => [...host.querySelectorAll("tspan")].map(({ textContent }) => textContent);
  const words = page([{ id: "t", type: "text", text: "가나다 라마바", x: 0, y: 0, width: 80, fontSize: 20 }]);

  it("글꼴이 도착하면 보이는 썸네일의 줄을 다시 나눈다", () => {
    act(() => root.render(<StudioPageThumbnail page={words} />));
    act(() => show(true));
    expect(lines()).toEqual(["가나다 라마바"]);
    letterWidth = 20;
    act(() => advanceStudioFontEpoch());
    expect(lines()).toEqual(["가나다", "라마바"]);
  });

  it("화면 밖의 썸네일은 다시 보일 때 나눈다", () => {
    act(() => root.render(<StudioPageThumbnail page={words} />));
    letterWidth = 20;
    act(() => advanceStudioFontEpoch());
    expect(lines()).toEqual(["가나다 라마바"]);
    act(() => show(true));
    expect(lines()).toEqual(["가나다", "라마바"]);
  });
});
