import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { waitForWetPaperFrame, WET_PAPER_STILL_MS } from "./studio-brush-wet-paper-evidence";

import type { Page } from "playwright";

const FAILURE = "젖은 안료가 원고에 정착하지 않았습니다.";

/** 기다리는 만큼 시계가 가는 화면. */
const page = { waitForTimeout: async (ms: number) => { vi.advanceTimersByTime(ms); } } as Pick<Page, "waitForTimeout">;
const differsFrom = (picture: string) => (frame: Buffer) => frame.toString() !== picture;

/** 붓을 뗀 뒤 `at`ms가 지났을 때의 원고. */
const screen = (pictureAt: (at: number) => string) => {
  const start = performance.now();
  return async () => Buffer.from(pictureAt(performance.now() - start));
};

describe("젖은 먹이 정착한 그림", () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] }); });
  afterEach(() => { vi.useRealTimers(); });

  it("번지는 도중이나 마른 뒤 최종 그림을 기다리며 멈춘 그림이 아니라, 끝까지 바뀌지 않는 그림을 고른다", async () => {
    const capture = screen((at) => {
      if (at < 300) return "그리던 그림";
      if (at < 2_600) return `번지는 그림 ${Math.floor(at / 66)}`;
      if (at < 4_400) return "마른 그림";
      if (at < 5_000) return `최종 그림으로 바뀌는 그림 ${Math.floor(at / 66)}`;
      return "최종 그림";
    });
    const frame = await waitForWetPaperFrame(page, capture, differsFrom("그리던 그림"), FAILURE, WET_PAPER_STILL_MS);
    expect(frame.toString()).toBe("최종 그림");
  });

  it("다시 연 원고처럼 견줄 그림이 있으면 같아지는 바로 그 순간 끝낸다", async () => {
    const start = performance.now();
    const capture = screen((at) => (at < 700 ? "기본 워시" : "최종 그림"));
    const frame = await waitForWetPaperFrame(page, capture, (candidate) => candidate.toString() === "최종 그림", FAILURE);
    expect(frame.toString()).toBe("최종 그림");
    expect(performance.now() - start).toBeLessThan(900);
  });

  it.each([
    { name: "그리던 그림에서 바뀌지 않으면", pictureAt: () => "그리던 그림" },
    { name: "끝없이 바뀌면", pictureAt: (at: number) => `번지는 그림 ${Math.floor(at / 66)}` },
  ])("$name 까닭을 밝히고 멈춘다", async ({ pictureAt }) => {
    await expect(waitForWetPaperFrame(page, screen(pictureAt), differsFrom("그리던 그림"), FAILURE, WET_PAPER_STILL_MS))
      .rejects.toThrow(FAILURE);
  });
});
