// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { waitForStudioCaptureReady } from "./capture-readiness";

const fonts = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("./studio-document-fonts", () => ({ loadStudioElementFonts: fonts.load }));

const line = { id: "line", type: "text", text: "대사", font: "'Jua', sans-serif" };
const logo = { id: "logo", type: "text", text: "제목", font: "'내 글씨', sans-serif" };

beforeEach(() => {
  fonts.load.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(document, "fonts", { configurable: true, value: { ready: Promise.resolve() } });
});
afterEach(() => { Reflect.deleteProperty(document, "fonts"); });

const capture = (hideMaster: boolean, timeoutMs?: number) => {
  const stage = { batchDraw: vi.fn() };
  const master = { elements: [logo] };
  return waitForStudioCaptureReady({
    pageId: "page", getRenderedPageId: () => "page", getStage: () => stage, getMaster: () => master,
    sourcePage: { id: "page", elements: [line], hideMaster }, nextFrame: async () => undefined, preloadImage: async () => undefined, timeoutMs,
  });
};

describe("캡처하기 전에 이 페이지의 글꼴 부르기", () => {
  it("페이지와 마스터에 쓰인 글꼴을 함께 부르고, 마스터를 숨긴 페이지에서는 마스터를 뺀다", async () => {
    await capture(false);
    expect(fonts.load).toHaveBeenLastCalledWith([line, logo]);
    await capture(true);
    expect(fonts.load).toHaveBeenLastCalledWith([line]);
  });

  it("끝내 오지 않는 글꼴 때문에 내보내기가 실패하지 않는다", async () => {
    fonts.load.mockReturnValue(new Promise(() => undefined));
    await expect(capture(false, 400)).resolves.toBeDefined();
  });
});
