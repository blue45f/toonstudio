/** 그림 노드에 이은 화면용 그림: 바탕을 기다렸다가 보이고, 화면에는 바탕을, 출력에는 원본을 그린다. 출력이 기다리는 동안에는 원본으로 바로 보인다. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels, type StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import { StudioKonvaImageNode } from "../StudioKonvaImageNode";
import { waitForStudioCaptureReady } from "../workspace/capture-readiness";
import { studioKonvaRuntime } from "./studio-konva-runtime";
import { addStudioScreenPicture, isStudioScreenPictureReady, type StudioScreenPictureUser } from "./studio-screen-picture-pool";

import type { ImageEl } from "../studio-element-model";

const SIZE = 60;
const ORIGINAL: StudioPixel = [255, 0, 0, 255];
const BASE: StudioPixel = [0, 0, 255, 255];
const NOTHING: StudioPixel = [0, 0, 0, 0];

type TestCanvas = HTMLCanvasElement & { toBuffer: (type: string) => Buffer };
function sheet(color: string, width: number, height: number): TestCanvas {
  const canvas = studioKonvaRuntime.Util.createCanvasElement() as TestCanvas;
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, width, height);
  return canvas;
}
let made = 0;
/** 시험마다 다른 빨간 그림. 놓은 그림은 잠시 더 쥐므로, 같은 그림이면 앞 시험의 바탕을 그대로 쓴다. */
const red = () => { made += 1; return `data:image/png;base64,${sheet("#ff0000", 600, 600 + made).toBuffer("image/png").toString("base64")}`; };
/** 혼자서 화면용 그림을 켜는 그림. 그리지는 않는다. */
const crowd = (): StudioScreenPictureUser => {
  made += 1;
  return { src: `data:image/png;base64,${btoa(`crowd ${made}`)}`, width: 8000, height: 6000, wanted: 480_000, need: undefined, notify: vi.fn() };
};

let open: () => void = () => undefined;
let gate: Promise<void> = Promise.resolve();
const wait = async () => { for (let turn = 0; turn < 8; turn += 1) await new Promise((resolve) => { setTimeout(resolve, 0); }); };
const stops: (() => void)[] = [];

beforeEach(() => {
  gate = new Promise((resolve) => { open = resolve; });
  vi.stubGlobal("Image", function Image() { return studioKonvaRuntime.Util.createImageElement(); });
  vi.stubGlobal("createImageBitmap", vi.fn(async (_blob: Blob, _x: number, _y: number, _width: number, _height: number, { resizeWidth = 1, resizeHeight = 1 }: ImageBitmapOptions) => {
    await gate;
    return Object.assign(sheet("#0000ff", resizeWidth, resizeHeight), { close: () => undefined });
  }));
});
afterEach(async () => {
  open();
  await wait();
  for (const stop of stops.splice(0)) stop();
  vi.unstubAllGlobals();
});

function mount() {
  stops.push(addStudioScreenPicture(crowd()));
  const el: ImageEl = { id: "그림", type: "image", src: red(), x: 0, y: 0, width: SIZE, height: SIZE, rotation: 0 };
  const pixels = createStudioKonvaPixels(SIZE, SIZE);
  const nothing = () => undefined;
  pixels.render(<StudioKonvaImageNode el={el} draggable={false} autoFitFrames={null} innerRef={nothing} onSelect={nothing} onChange={nothing} />);
  stops.push(() => { pixels.render(null); });
  return { pixels, el };
}

describe("그림 노드의 화면용 그림", () => {
  it("바탕이 생긴 뒤에 보이고, 화면에는 바탕을, 출력에는 원본을 그린다", async () => {
    const { pixels } = mount();
    await wait();
    expect(pixels.pixel(30, 30)).toEqual(NOTHING);
    open();
    await vi.waitFor(() => { expect(pixels.pixel(30, 30)).toEqual(BASE); });
    expect(pixels.exportedPixel(30, 30, 1)).toEqual(ORIGINAL);
  });

  it("출력이 페이지를 기다리는 동안에는 바탕 없이 원본으로 보이고, 끝나거나 그만두면 다시 바탕을 기다린다", async () => {
    const { pixels, el } = mount();
    const waiting: StudioScreenPictureUser = { ...crowd(), notify: vi.fn() };
    stops.push(addStudioScreenPicture(waiting));
    await wait();
    expect([pixels.pixel(30, 30), isStudioScreenPictureReady(waiting)]).toEqual([NOTHING, false]);
    const seen: StudioPixel[] = [];
    const capture = (isLost: boolean) => waitForStudioCaptureReady({
      pageId: "쪽", getRenderedPageId: () => (isLost && seen.length > 0 ? "다른 쪽" : "쪽"), getStage: () => pixels.stage, assetSources: [el.src], timeoutMs: 300,
      waitForFonts: async () => undefined, preloadImage: async () => undefined,
      nextFrame: async () => {
        await wait();
        expect(isStudioScreenPictureReady(waiting)).toBe(true);
        seen.push(pixels.pixel(30, 30));
      },
    });
    await capture(false);
    expect(seen.at(-1)).toEqual(ORIGINAL);
    expect(isStudioScreenPictureReady(waiting)).toBe(false);
    seen.length = 0;
    await expect(capture(true)).rejects.toThrow();
    expect(isStudioScreenPictureReady(waiting)).toBe(false);
  });
});
