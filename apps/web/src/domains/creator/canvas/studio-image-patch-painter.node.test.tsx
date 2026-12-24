/** 문서가 그리는 그림 노드에서, 긋고 있는 획이 저장한 뒤의 다음 획까지 화면에 보이는지. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createStudioKonvaPixels, type StudioPixel } from "../__fixtures__/studio-konva-pixels.test-support";
import { clearStudioRasterEditSurfaces, rememberStudioRasterEditSurface } from "../render/studio-raster-edit-surface-cache";
import { studioKonvaRuntime } from "../render/studio-konva-runtime";
import { StudioKonvaImageNode } from "../StudioKonvaImageNode";
import { openStudioImagePatchPainter } from "./studio-image-patch-painter";

import type Konva from "konva";
import type { ImageEl } from "../studio-element-model";

type TestCanvas = HTMLCanvasElement & { readonly toBuffer: (type: string) => Buffer };
const canvasOf = (width: number, height: number, color: string): TestCanvas => {
  const canvas = studioKonvaRuntime.Util.createCanvasElement() as TestCanvas;
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, width, height);
  return canvas;
};
const pngOf = (canvas: TestCanvas): string => `data:image/png;base64,${canvas.toBuffer("image/png").toString("base64")}`;
const [RED, GREEN, BLUE]: readonly StudioPixel[] = [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]];

beforeEach(() => {
  vi.stubGlobal("Image", function Image() { return studioKonvaRuntime.Util.createImageElement(); });
  vi.stubGlobal("createImageBitmap", vi.fn(async (_blob: Blob, _x: number, _y: number, _width: number, _height: number, { resizeWidth = 1, resizeHeight = 1 }: ImageBitmapOptions) =>
    Object.assign(canvasOf(resizeWidth, resizeHeight, "#ff00ff"), { close: () => undefined })));
});
afterEach(() => { clearStudioRasterEditSurfaces(); vi.unstubAllGlobals(); });

describe("문서의 그림 노드에 긋는 획", () => {
  // 600×600은 화면용 그림을 만들 만한 크기이고 500×500은 아니다.
  it.each([500, 600])("%s px 그림에서 획을 저장한 뒤에 긋는 획도 보인다", async (side) => {
    const pixels = createStudioKonvaPixels(100, 100);
    let node: Konva.Image | null = null;
    const show = (src: string) => {
      const el: ImageEl = { id: "그림", type: "image", src, x: 0, y: 0, width: 100, height: 100, rotation: 0 };
      pixels.render(<StudioKonvaImageNode el={el} draggable={false} autoFitFrames={null} innerRef={(shown) => { node = shown; }} onSelect={() => undefined} onChange={() => undefined} />);
    };
    /** 다시 그리지 않고, 지금 화면에 있는 색을 읽는다. */
    const shown = (): readonly number[] => [...pixels.layer.getNativeCanvasElement().getContext("2d")!.getImageData(50, 50, 1, 1).data];

    show(pngOf(canvasOf(side, side, "#ff0000")));
    await vi.waitFor(() => { expect(node).not.toBeNull(); expect(pixels.pixel(50, 50)).toEqual(RED); });
    const opened = node as unknown as Konva.Image;
    const painter = openStudioImagePatchPainter(opened, { width: side, height: side, flipX: false, flipY: false });
    const paint = (color: string) => { painter.paint({ image: canvasOf(side, side, color), rect: { x: 0, y: 0, width: side, height: side }, margin: 8 }); };
    paint("#00ff00");
    expect(shown()).toEqual(GREEN);

    // 저장하면 방금 그린 캔버스를 그대로 보이다가 새 그림으로 바꾼다.
    const saved = canvasOf(side, side, "#00ff00");
    const src = pngOf(saved);
    rememberStudioRasterEditSurface(src, saved);
    painter.settle();
    show(src);
    await vi.waitFor(() => { expect(node).toBe(opened); expect(pixels.pixel(50, 50)).toEqual(GREEN); });

    paint("#0000ff");
    expect(shown()).toEqual(BLUE);
    painter.release();
  });
});
