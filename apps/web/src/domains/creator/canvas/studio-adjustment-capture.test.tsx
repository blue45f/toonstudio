/** 보정 그룹 안의 큰 그림: 화면에는 줄여 둔 그림을 담고, 떠낼 때는 배율이 같아도 원본을 담는다. */
import { Group, Image, Rect } from "react-konva/lib/ReactKonvaCore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels } from "../__fixtures__/studio-konva-pixels.test-support";
import { createStudioLiveAdjustment } from "../live/live-adjustment";
import { snapshotStudioMountedRasterImagePresentations, waitForStudioRasterImagePresentations } from "../render/studio-raster-image-presentation";
import { prepareStudioRasterCapture, refreshStudioRasterPresentationCaches } from "../render/studio-raster-presentation-cache";
import { studioKonvaRuntime as Konva } from "../render/studio-konva-runtime";
import { createStudioScreenPicture, studioImageNodeProps, type StudioScreenPicture } from "../render/studio-screen-picture";
import { StudioAdjustmentElGroup } from "./StudioAdjustmentElGroup";
import { StudioLiveAdjustmentGroup } from "./StudioLiveAdjustmentGroup";
import { readStudioStageFromOriginals, readStudioStageInDocumentView } from "./studio-stage-document-view";

import type { Group as KonvaGroup } from "konva/lib/Group";
import type { ReactNode } from "react";
import type { AdjustmentElement } from "../layer/studio-adjustment-element-guard";

const SIZE = 40;
const [RED, BLUE] = ["#ff0000", "#0000ff"];
/** 반전하면 원본(빨강)은 청록, 줄여 둔 그림(파랑)은 노랑이다. */
const [FROM_ORIGINAL, FROM_REDUCED] = [[0, 255, 255, 255], [255, 255, 0, 255]];

const canvasOf = (color: string, width: number, height: number) => {
  const canvas = Konva.Util.createCanvasElement();
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, width, height);
  return Object.assign(canvas, { close: () => undefined });
};
const original = canvasOf(RED, 100, 100) as unknown as HTMLImageElement;

/** 머리만 있는 PNG. 화면용으로 맡을지는 여기 적힌 크기로 정한다. */
function pngUrl(width: number, height: number): string {
  const number = (value: number) => [value >>> 24, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
  const bytes = [0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, ...number(width), ...number(height)];
  return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
}

const stops: (() => void)[] = [];
const pause = (ms = 0) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** 화면용으로 줄인 그림이 준비된 큰 그림. */
async function bigPicture(): Promise<StudioScreenPicture> {
  const made = createStudioScreenPicture(pngUrl(8000, 6000));
  if (made === null) throw new Error("맡을 수 없는 그림");
  made.place(SIZE, SIZE);
  stops.push(made.subscribe(() => undefined));
  await vi.waitFor(() => { expect(made.isReady()).toBe(true); });
  return made;
}
const imageOf = ({ draw }: StudioScreenPicture): ReactNode => (
  <Image image={original} {...studioImageNodeProps({ image: original, draw })} x={0} y={0} width={SIZE} height={SIZE} />
);

const invert: AdjustmentElement = { id: "반전", type: "adjustment", adjustment: "invert", parameters: {}, clipToBelow: false, x: 0, y: 0, width: SIZE, height: SIZE, rotation: 0 };
const liveInvert = {
  ...createStudioLiveAdjustment("live-invert", SIZE, SIZE),
  smartFilters: { version: 1 as const, entries: [{ id: "invert", engine: "invert" as const, enabled: true, params: {} }] },
};
type Pixels = ReturnType<typeof createStudioKonvaPixels>;

/** 두 보정 그룹. 같은 규칙을 따라야 한다. */
const groups = {
  "문서 보정": (children: ReactNode, pixelRatio = 1) => (
    <StudioAdjustmentElGroup element={invert} width={SIZE} height={SIZE} cacheKey="k" pixelRatio={pixelRatio}>{children}</StudioAdjustmentElGroup>
  ),
  "실시간 보정": (children: ReactNode, pixelRatio = 1) => (
    <StudioLiveAdjustmentGroup element={liveInvert} width={SIZE} height={SIZE} cacheKey="k" sourceIds={["picture"]} pixelRatio={pixelRatio}>{children}</StudioLiveAdjustmentGroup>
  ),
};

/** 화면에 그리고, 보정 그룹 `count`개가 모두 캐시될 때까지 기다린다. */
async function show(content: ReactNode, count = 1): Promise<Pixels> {
  const pixels = createStudioKonvaPixels(SIZE, SIZE);
  pixels.render(content);
  stops.push(() => { pixels.render(null); });
  await vi.waitFor(() => { expect(cachedGroups(pixels)).toHaveLength(count); }, 10_000);
  return pixels;
}
const cachedGroups = ({ layer }: Pixels) => layer.find<KonvaGroup>((node: { isCached(): boolean; getClassName(): string }) => node.getClassName() === "Group" && node.isCached());
/** 화면의 가운데 화소. */
const screen = (pixels: Pixels) => [...pixels.pixel(SIZE / 2, SIZE / 2)];
function middleOf(canvas: HTMLCanvasElement, scale: number): number[] {
  expect([canvas.width, canvas.height]).toEqual([SIZE * scale, SIZE * scale]);
  return [...canvas.getContext("2d")!.getImageData((SIZE * scale) / 2, (SIZE * scale) / 2, 1, 1).data];
}
/** 문서를 `scale`배로 떠낸 그림의 가운데 화소. */
const captured = (pixels: Pixels, scale: number) => middleOf(
  readStudioStageInDocumentView(pixels.stage as never, { documentWidth: SIZE, documentHeight: SIZE, effectiveScale: scale }, () => pixels.stage.toCanvas({ pixelRatio: 1 })), scale);
/** 저장·게시·타임랩스처럼 문서 보기로 이미 놓인 무대를 떠낸 그림의 가운데 화소. */
const saved = (pixels: Pixels, scale: number) => middleOf(
  readStudioStageFromOriginals(pixels.stage, scale, () => pixels.stage.toCanvas({ pixelRatio: scale })), scale);

beforeEach(() => {
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("createImageBitmap", vi.fn(async (_blob: Blob, _x: number, _y: number, width: number, height: number, options: ImageBitmapOptions) =>
    canvasOf(BLUE, options.resizeWidth ?? width, options.resizeHeight ?? height)));
});
afterEach(() => {
  for (const stop of stops.splice(0).reverse()) stop();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(Object.entries(groups))("%s 안의 큰 그림을 떠내기", (_name, group) => {
  it("화면과 같은 배율로 떠내도 원본이 담기고, 화면의 보정은 그대로다", async () => {
    const pixels = await show(group(imageOf(await bigPicture())));
    expect(screen(pixels)).toEqual(FROM_REDUCED);
    expect(captured(pixels, 1)).toEqual(FROM_ORIGINAL);
    // 같은 배율로 다시 만든 캐시는 화면에도 쓸 수 있어 그대로 둔다. 되돌리느라 한 번 더 만들지 않는다.
    expect(screen(pixels)).toEqual(FROM_ORIGINAL);
  });

  it("한 번 원본으로 만든 캐시는 다시 떠낼 때 또 만들지 않고, 화면용으로 다시 만들면 새로 만든다", async () => {
    const pixels = await show(group(imageOf(await bigPicture())));
    const [cached] = cachedGroups(pixels);
    const build = vi.spyOn(cached!, "cache");
    captured(pixels, 1);
    expect(build).toHaveBeenCalledTimes(1);
    captured(pixels, 1);
    captured(pixels, 1);
    expect(build).toHaveBeenCalledTimes(1);
    // 안의 그림이 바뀌면 화면용 캐시를 다시 만든다.
    refreshStudioRasterPresentationCaches(cached!.getChildren()[0]!);
    expect(screen(pixels)).toEqual(FROM_REDUCED);
    expect(captured(pixels, 1)).toEqual(FROM_ORIGINAL);
    expect(build).toHaveBeenCalledTimes(3);
  });

  it("줄여 둔 그림이 없으면 같은 배율에서는 다시 만들지 않는다", async () => {
    const pixels = await show(group(<Rect width={SIZE} height={SIZE} fill={RED} />));
    const build = vi.spyOn(cachedGroups(pixels)[0]!, "cache");
    expect(captured(pixels, 1)).toEqual(FROM_ORIGINAL);
    expect(build).not.toHaveBeenCalled();
  });

  it("배율이 다르면 원본으로 다시 만들고, 끝나면 화면용으로 되돌린다", async () => {
    const pixels = await show(group(imageOf(await bigPicture())));
    expect(captured(pixels, 2)).toEqual(FROM_ORIGINAL);
    expect(screen(pixels)).toEqual(FROM_REDUCED);
  });

  it("다시 만들지 못하면 떠내지 않고, 화면의 보정을 되살린다", async () => {
    const pixels = await show(group(imageOf(await bigPicture())));
    vi.spyOn(cachedGroups(pixels)[0]!, "cache").mockImplementationOnce(() => { throw new Error("캔버스를 만들지 못함"); });
    expect(() => captured(pixels, 1)).toThrow(/출력 배율/u);
    expect(cachedGroups(pixels)).toHaveLength(1);
    expect(screen(pixels)).not.toEqual([255, 0, 0, 255]);
  });
});

describe.each(Object.entries(groups))("%s 안의 큰 그림을 저장하기", (_name, group) => {
  it.each([1, 2])("%i배로 저장해도 원본이 담긴다", async (scale) => {
    const pixels = await show(group(imageOf(await bigPicture())));
    expect(saved(pixels, scale)).toEqual(FROM_ORIGINAL);
    expect(cachedGroups(pixels)).toHaveLength(1);
  });

  it("원본으로 다시 만들지 못해도 저장을 막지 않고 보정한 그림을 담는다", async () => {
    const pixels = await show(group(imageOf(await bigPicture())));
    vi.spyOn(cachedGroups(pixels)[0]!, "cache").mockImplementationOnce(() => { throw new Error("캔버스를 만들지 못함"); });
    expect([FROM_ORIGINAL, FROM_REDUCED]).toContainEqual(saved(pixels, 1));
  });

  it("떠내다 실패해도 화면용 캐시로 되돌린다", async () => {
    const pixels = await show(group(imageOf(await bigPicture())));
    expect(() => readStudioStageFromOriginals(pixels.stage, 2, () => { throw new Error("인코딩 실패"); })).toThrow("인코딩 실패");
    expect(screen(pixels)).toEqual(FROM_REDUCED);
  });
});

it("화면용 캐시를 만들지 못한 문서 보정은 보정하지 않은 채로 떠내지 않고 다시 만든다", async () => {
  const pixels = await show(groups["문서 보정"](<Rect width={SIZE} height={SIZE} fill={RED} />));
  const [cached] = cachedGroups(pixels);
  vi.spyOn(cached!, "cache").mockImplementationOnce(() => { throw new Error("캔버스를 만들지 못함"); });
  expect(refreshStudioRasterPresentationCaches(cached!.getChildren()[0]!)).toBe(false);
  expect(screen(pixels)).toEqual([255, 0, 0, 255]);
  expect(captured(pixels, 1)).toEqual([0, 255, 255, 255]);
});

describe.each(Object.entries(groups))("%s이 다른 보정 안에 들었을 때", (_name, group) => {
  it("바깥 보정에도 원본이 담기고, 캐시마다 한 번씩만 다시 만든다", async () => {
    const pixels = await show(groups["문서 보정"](group(imageOf(await bigPicture()))), 2);
    expect(screen(pixels)).toEqual([0, 0, 255, 255]);
    const builds = cachedGroups(pixels).map((cached) => vi.spyOn(cached, "cache"));
    expect(builds).toHaveLength(2);
    const finish = prepareStudioRasterCapture(pixels.stage, 1);
    expect(screen(pixels)).toEqual([255, 0, 0, 255]);
    expect(builds.map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
    finish();
  });

  it("떠내는 동안 가린 것은 끝나면 바깥 보정에 다시 담긴다", async () => {
    const inner = <Group name="안">{group(imageOf(await bigPicture()))}</Group>;
    const pixels = await show(groups["문서 보정"](<>{inner}<Rect name="위" width={SIZE} height={SIZE} fill="#00ff00" /></>), 2);
    expect(screen(pixels)).toEqual([255, 0, 255, 255]);
    const [sheet, above] = [pixels.layer.findOne(".안")!, pixels.layer.findOne(".위")!];
    // 한 묶음만 따로 뜰 때는 형제를 가린 채로 준비하고, 다시 보인 뒤에 되돌린다.
    above.visible(false);
    const finish = prepareStudioRasterCapture(pixels.stage, 1, sheet as never);
    above.visible(true);
    finish();
    expect(screen(pixels)).toEqual([255, 0, 255, 255]);
  });
});

describe("마스크가 있는 문서 보정", () => {
  /** 왼쪽 절반만 보정하는 마스크를 단 보정과 그 안의 그림. 마스크는 `settle`을 부를 때 온다. */
  function masked() {
    const mask = Object.assign(canvasOf("#fff", SIZE, SIZE), {
      onload: null as (() => void) | null, onerror: null as (() => void) | null, src: "", removeAttribute: () => undefined,
    });
    mask.getContext("2d")!.clearRect(SIZE / 2, 0, SIZE / 2, SIZE);
    vi.stubGlobal("document", { createElement: () => Konva.Util.createCanvasElement() });
    vi.stubGlobal("Image", function Image() { return mask; });
    const pixels = createStudioKonvaPixels(SIZE, SIZE);
    pixels.render(
      <StudioAdjustmentElGroup element={{ ...invert, maskSrc: "data:image/png;base64,AAAA" }} width={SIZE} height={SIZE} cacheKey="k">
        <Rect name="그림" width={SIZE} height={SIZE} fill={RED} />
      </StudioAdjustmentElGroup>,
    );
    stops.push(() => { pixels.render(null); });
    const settle = async (event: "onload" | "onerror") => { mask[event]?.(); await pause(); };
    return { pixels, settle, colors: () => [[...pixels.pixel(5, 5)], [...pixels.pixel(35, 5)]] };
  }
  const waitForDraw = ({ layer }: Pixels) => waitForStudioRasterImagePresentations(snapshotStudioMountedRasterImagePresentations(), () => { layer.draw(); });

  it("안의 그림이 마스크보다 먼저 준비돼도 그려졌다고 알리고, 떠내는 쪽은 마스크까지 그려지기를 기다린다", async () => {
    const { pixels, settle, colors } = masked();
    // 그림은 자기를 담은 캐시가 모두 새로 만들어졌을 때만 그려졌다고 알린다. 한 번 놓치면 다시 알리지 않는다.
    expect(refreshStudioRasterPresentationCaches(pixels.layer.findOne(".그림")!)).toBe(true);
    const done = vi.fn();
    const waiting = waitForDraw(pixels).then(done);
    await pause(20);
    pixels.layer.draw();
    await pause();
    expect(done).not.toHaveBeenCalled();
    expect(() => prepareStudioRasterCapture(pixels.stage, 1)).toThrow(/마스크 준비/u);
    await settle("onload");
    pixels.layer.draw();
    await waiting;
    prepareStudioRasterCapture(pixels.stage, 1)();
    expect(colors()).toEqual([[0, 255, 255, 255], [255, 0, 0, 255]]);
  });

  it("마스크를 풀지 못하면 기다리지 않고 까닭을 말하며 떠내지 않는다", async () => {
    const { pixels, settle } = masked();
    await settle("onerror");
    await waitForDraw(pixels);
    expect(() => prepareStudioRasterCapture(pixels.stage, 1)).toThrow(/마스크 준비/u);
    // 원고를 저장하는 쪽은 막지 않고 화면에 보이는 그대로 담는다.
    expect(readStudioStageFromOriginals(pixels.stage, 1, () => "저장한 그림")).toBe("저장한 그림");
  });

  it("사라지면 떠내는 쪽이 더 기다리지 않는다", () => {
    const { pixels } = masked();
    expect(snapshotStudioMountedRasterImagePresentations()).toHaveLength(1);
    pixels.render(null);
    expect(snapshotStudioMountedRasterImagePresentations()).toEqual([]);
  });
});
