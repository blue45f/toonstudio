import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { acknowledgeStudioRasterImagePresentationDraw, registerStudioMountedRasterImagePresentation } from "../render/studio-raster-image-presentation";
import { elementsMissingStudioImages, type StudioCaptureMissingImages } from "./capture-missing-images";
import { waitForStudioCaptureReady } from "./capture-readiness";

import type { El } from "../studio-element-model";

const cleanups: (() => void)[] = [];
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { for (const clean of cleanups.splice(0)) clean(); vi.useRealTimers(); });

/** 그림이 오기까지 걸리는 시간(ms). 적지 않은 그림은 바로 온다. 깨진 그림은 바로 거절하고, 답이 없는 그림은 끝내 오지 않는다. */
type Arrivals = Readonly<Record<string, number | "깨짐" | "답 없음">>;

/** 마스크를 지닌 배경과 인물이 놓이고, 마스터에 그림이 하나 있는 페이지. */
const page = {
  id: "페이지",
  elements: [
    { id: "배경", type: "image", src: "배경 그림", maskSrc: "배경 마스크" },
    { id: "인물", type: "image", src: "인물 그림" },
    { id: "숨긴 층", type: "image", src: "숨긴 그림", hidden: true },
  ],
};
const master = { elements: [{ id: "테두리", type: "image", src: "마스터 그림" }] };

/** 화면에 놓인 그림. `isDrawn`이면 무대를 그릴 때마다 그려졌다고 알린다. */
function mounted(elementId: string, src: string, isDrawn: boolean) {
  const picture = { elementId, src, isDrawn };
  cleanups.push(registerStudioMountedRasterImagePresentation(picture));
  return picture;
}

/** 준비가 끝나기까지 걸린 시간(초)과 결과. 40초가 지나도 끝나지 않으면 "끝나지 않음"이다. */
async function prepare(
  arrivals: Arrivals, missingImages?: StudioCaptureMissingImages, pictures: ReturnType<typeof mounted>[] = [], shown: { id: string; elements: object[] } = page,
) {
  const asked: string[] = [];
  const draw = () => { for (const picture of pictures) if (picture.isDrawn) acknowledgeStudioRasterImagePresentationDraw(picture); };
  const stage = { batchDraw: vi.fn(draw), draw: vi.fn(draw) };
  let end = "끝나지 않음";
  void waitForStudioCaptureReady({
    pageId: shown.id, getRenderedPageId: () => shown.id, getStage: () => stage, timeoutMs: 30_000, missingImages,
    nextFrame: async () => undefined, waitForFonts: async () => undefined,
    document: {
      drawingRef: { current: null }, drawingPointerTransportRef: { current: null }, pendingStrokeCommitsRef: { current: null }, flushPendingStrokes: () => undefined,
      pagesHistoryRef: { current: [[shown]] }, pagesHiRef: { current: 0 }, captureCommitRef: { current: { pageId: shown.id, historyIndex: 0, page: shown } }, master,
    },
    preloadImage: (source, signal) => new Promise((resolve, reject) => {
      asked.push(source);
      signal?.addEventListener("abort", () => { reject(new Error("그만둠")); }, { once: true });
      const arrival = arrivals[source] ?? 0;
      if (arrival === "깨짐") reject(new Error("그림이 깨짐"));
      else if (arrival !== "답 없음") setTimeout(resolve, arrival);
    }),
  }).then(() => { end = "준비됨"; }, (error: unknown) => { end = error instanceof Error && "code" in error ? String(error.code) : String(error); });
  let seconds = 0;
  for (await vi.advanceTimersByTimeAsync(1); end === "끝나지 않음" && seconds < 40; seconds += 0.5) await vi.advanceTimersByTimeAsync(500);
  return { end, seconds, asked, stage };
}

describe("그림이 빠져도 떠낼 준비를 마치기", () => {
  it("모두 오면 빠진 그림이 없다. 레이어 마스크와 마스터의 그림도 기다린다", async () => {
    const missing: StudioCaptureMissingImages = new Map();
    const { end, seconds, asked } = await prepare({ "배경 마스크": 3000, "마스터 그림": 1000 }, missing);
    expect([end, [...missing]]).toEqual(["준비됨", []]);
    expect(seconds).toBeGreaterThanOrEqual(3);
    expect(seconds).toBeLessThan(5);
    expect(asked).toEqual(["배경 그림", "배경 마스크", "인물 그림", "마스터 그림"]);
  });

  it("깨진 그림은 기다리지 않고 빼며, 나머지는 끝까지 기다린다", async () => {
    const missing: StudioCaptureMissingImages = new Map();
    // 화면에 놓였지만 깨져서 끝내 그려지지 않는 그림이다.
    const broken = mounted("배경", "배경 그림", false);
    const { end, seconds } = await prepare({ "배경 그림": "깨짐", "배경 마스크": "깨짐", "인물 그림": 2000 }, missing, [broken]);
    expect([end, [...missing]]).toEqual(["준비됨", [["배경 그림", true], ["배경 마스크", true]]]);
    expect(seconds).toBeGreaterThanOrEqual(2);
    expect(seconds).toBeLessThan(4);
  });

  it("답이 없는 그림은 남은 시간의 절반까지만 기다리고, 다음에는 그 그림을 기다리지 않는다", async () => {
    const missing: StudioCaptureMissingImages = new Map();
    const first = await prepare({ "인물 그림": "답 없음" }, missing);
    expect([first.end, [...missing]]).toEqual(["준비됨", [["인물 그림", true]]]);
    expect(first.seconds).toBeGreaterThanOrEqual(14.5);
    expect(first.seconds).toBeLessThanOrEqual(16);
    expect(await prepare({ "인물 그림": "답 없음" }, missing)).toMatchObject({ end: "준비됨", seconds: 0 });
    // 다른 그림은 여전히 기다린다.
    const third = await prepare({ "인물 그림": "답 없음", "마스터 그림": 3000 }, missing);
    expect(third.seconds).toBeGreaterThanOrEqual(3);
    expect(third.seconds).toBeLessThan(5);
    expect([...missing]).toEqual([["인물 그림", true]]);
  });

  it("늦게라도 온 그림은 다시 기다리고, 한 번 빠졌던 것은 기록에 남긴다", async () => {
    const missing: StudioCaptureMissingImages = new Map();
    await prepare({ "인물 그림": "답 없음" }, missing);
    await prepare({ "마스터 그림": 1000 }, missing);
    expect([...missing]).toEqual([["인물 그림", false]]);
    const { seconds } = await prepare({ "인물 그림": 2000 }, missing);
    expect(seconds).toBeGreaterThanOrEqual(2);
    expect([...missing]).toEqual([["인물 그림", false]]);
  });

  it("그림은 왔는데 화면에 끝내 그려지지 않으면 빠진 것으로 본다", async () => {
    const missing: StudioCaptureMissingImages = new Map();
    const { end, seconds } = await prepare({}, missing, [mounted("배경", "배경 그림", true), mounted("인물", "인물 그림", false)]);
    expect([end, [...missing]]).toEqual(["준비됨", [["인물", true]]]);
    expect(seconds).toBeGreaterThanOrEqual(14.5);
  });

  it("탭을 가려 화면이 그려지지 않아도, 다 온 그림을 기다리느라 서 있지 않는다", async () => {
    const missing: StudioCaptureMissingImages = new Map();
    const { end, seconds, stage } = await prepare({}, missing, [mounted("배경", "배경 그림", true)]);
    expect([end, seconds, [...missing]]).toEqual(["준비됨", 0, []]);
    // `batchDraw`는 다음 화면을 기다리므로 가린 탭에서는 그리지 않는다.
    expect(stage.draw).toHaveBeenCalled();
    expect(stage.batchDraw).not.toHaveBeenCalled();
  });

  it("보정 레이어처럼 주소를 함께 쓰는 요소는 저마다 따로 적고, 하나가 빠졌다고 다른 것을 건너뛰지 않는다", async () => {
    const missing: StudioCaptureMissingImages = new Map();
    const second = mounted("보정 둘", "보정 마스크", true);
    const pictures = [mounted("보정 하나", "보정 마스크", false), second];
    await prepare({}, missing, pictures);
    expect([...missing]).toEqual([["보정 하나", true]]);
    second.isDrawn = false;
    const { seconds } = await prepare({}, missing, pictures);
    expect(seconds).toBeGreaterThanOrEqual(14.5);
    expect([...missing]).toEqual([["보정 하나", true], ["보정 둘", true]]);
  });

  it("한 요소의 사본 가운데 하나라도 그려지지 않으면 빠진 것으로 본다", async () => {
    const missing: StudioCaptureMissingImages = new Map();
    // 사본은 요소의 id가 같고 주소만 다르다.
    await prepare({}, missing, [mounted("인물", "인물 그림", false), mounted("인물", "인물 사본", true)]);
    expect([...missing]).toEqual([["인물", true]]);
  });

  it("컷에 깐 배경 그림도 기다리고, 받지 못하면 적는다", async () => {
    const panels = { id: "컷이 있는 페이지", elements: [
      { id: "컷", type: "frame", bg: "컷 배경" }, { id: "빈 컷", type: "frame", bg: "" }, { id: "숨긴 컷", type: "frame", bg: "숨긴 배경", hidden: true },
    ] };
    const missing: StudioCaptureMissingImages = new Map();
    const { end, asked } = await prepare({ "컷 배경": "깨짐" }, missing, [], panels);
    expect([end, asked, [...missing]]).toEqual(["준비됨", ["마스터 그림", "컷 배경"], [["컷 배경", true]]]);
  });

  it("기록을 건네지 않으면 하나만 깨져도 떠내기를 막는다", async () => {
    expect((await prepare({ "배경 마스크": "깨짐" })).end).toBe("asset-load");
  });
});

describe("그림이 빠진 요소 고르기", () => {
  it("보이는 요소 가운데 제 그림이나 켠 마스크, 컷 배경이 오지 않은 것만 고른다", () => {
    const image = (id: string, extra: object = {}) => ({ id, type: "image", src: `${id} 그림`, x: 0, y: 0, width: 10, height: 10, ...extra });
    const elements = [
      image("온 그림"), image("늦게 온 그림"), image("깨진 그림"), image("가린 그림", { maskSrc: "깨진 마스크" }), image("마스크를 끈 그림", { maskSrc: "깨진 마스크", maskEnabled: false }),
      image("숨긴 그림", { hidden: true }), image("숨긴 폴더의 그림", { groupId: "폴더" }), image("그려지지 않은 그림"),
      { id: "컷", type: "frame", x: 0, y: 0, width: 10, height: 10, bg: "깨진 배경" }, { id: "배경 없는 컷", type: "frame", x: 0, y: 0, width: 10, height: 10 },
    ] as unknown as El[];
    const missing: StudioCaptureMissingImages = new Map([
      ["늦게 온 그림 그림", false], ["깨진 그림 그림", true], ["깨진 마스크", true], ["숨긴 그림 그림", true], ["숨긴 폴더의 그림 그림", true], ["그려지지 않은 그림", true], ["깨진 배경", true],
    ]);
    expect(elementsMissingStudioImages(elements, [{ id: "폴더", name: "폴더", hidden: true }], missing).map(({ id }) => id))
      .toEqual(["깨진 그림", "가린 그림", "그려지지 않은 그림", "컷"]);
  });
});
