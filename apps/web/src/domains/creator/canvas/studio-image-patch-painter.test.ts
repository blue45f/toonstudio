/** 진짜 캔버스(`konva/napi-backend`)에 그려 픽셀로 견준다. */
import Konva from "konva/napi-backend";
import { Group } from "konva/lib/Group";
import { Circle } from "konva/lib/shapes/Circle";
import { Image as KonvaImage } from "konva/lib/shapes/Image";
import { Rect } from "konva/lib/shapes/Rect";
import { Shape } from "konva/lib/Shape";
import { afterEach, describe, expect, it, vi } from "vitest";

import { openStudioImagePatchPainter, studioImagePatchMargin, type StudioImagePatch } from "./studio-image-patch-painter";

const W = 120, H = 90;
const stages: InstanceType<typeof Konva.Stage>[] = [];
afterEach(() => { for (const stage of stages.splice(0)) stage.destroy(); });

type Pixels = Uint8ClampedArray<ArrayBuffer>;

function pixels(seed: number): Pixels {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) data.set([(x * 5 + seed) % 256, (y * 7 + seed * 3) % 256, (x * y + seed) % 256, x < 40 ? 150 : 255], (y * W + x) * 4);
  return data;
}

function canvasOf(data: Pixels): HTMLCanvasElement {
  const canvas = Konva.Util.createCanvasElement();
  canvas.width = W;
  canvas.height = H;
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(W, H);
  image.data.set(data);
  context.putImageData(image, 0, 0);
  return canvas;
}

/** 원래 픽셀에서 네모 안만 바꾼 새 그림과, 엔진이 돌려주는 모양의 조각. */
function change(from: Pixels, x: number, y: number, width: number, height: number, margin = 5): { data: Pixels; patch: StudioImagePatch } {
  const data = from.slice();
  for (let row = y; row < y + height; row += 1) for (let column = x; column < x + width; column += 1) data.set([255 - column, row * 2, 20, 255], (row * W + column) * 4);
  const left = Math.max(0, x - margin), top = Math.max(0, y - margin);
  const rect = { x: left, y: top, width: Math.min(W, x + width + margin) - left, height: Math.min(H, y + height + margin) - top };
  const part = new Uint8ClampedArray(rect.width * rect.height * 4);
  for (let row = 0; row < rect.height; row += 1) part.set(data.subarray(((rect.y + row) * W + rect.x) * 4, ((rect.y + row) * W + rect.x + rect.width) * 4), row * rect.width * 4);
  return { data, patch: { image: canvasOf(data), rect, pixels: part, margin } };
}

interface Scene {
  readonly pixelRatio?: number;
  readonly view?: { scaleX: number; scaleY: number; rotation?: number; x?: number; y?: number };
  readonly image?: Partial<ConstructorParameters<typeof KonvaImage>[0]>;
  readonly panel?: boolean;
  readonly cachedGroup?: boolean;
  readonly above?: GlobalCompositeOperation;
}

/** 종이 → 아래 요소 → 그림 → 위 요소(반투명 원, 필요하면 곱하기) → 손잡이. */
function scene(options: Scene, source: CanvasImageSource) {
  Konva.pixelRatio = options.pixelRatio ?? 1;
  const stage = new Konva.Stage({ width: 200, height: 160, ...options.view });
  stages.push(stage);
  const layer = new Konva.Layer();
  stage.add(layer);
  const elements = new Group();
  layer.add(elements);
  let drawn = 0;
  const counted = (x: number, y: number, fill: string, extra = {}) => new Shape({
    ...extra, sceneFunc: (context) => { drawn += 1; context.fillStyle = fill; context.fillRect(x, y, 60, 40); },
  });
  elements.add(new Rect({ x: 0, y: 0, width: 200, height: 160, fill: "#ffffff" }), counted(10, 10, "#3a7"));
  const node = new KonvaImage({ image: source, x: 20, y: 15, width: 150, height: 112.5, ...options.image });
  if (options.panel) {
    const panel = new Group({ clipX: 30, clipY: 25, clipWidth: 80, clipHeight: 60 });
    panel.add(node);
    elements.add(panel);
  } else if (options.cachedGroup) {
    const blended = new Group({ globalCompositeOperation: "multiply" });
    blended.add(node);
    elements.add(blended);
    blended.cache({ pixelRatio: Konva.pixelRatio });
  } else elements.add(node);
  elements.add(new Circle({ x: 90, y: 70, radius: 25, fill: "rgba(20,30,200,0.5)" }));
  if (options.above) elements.add(counted(70, 40, "rgba(255,120,0,0.8)", { globalCompositeOperation: options.above }));
  elements.add(counted(110, 80, "rgba(0,160,60,0.6)"));
  layer.add(new Rect({ x: 40, y: 40, width: 8, height: 8, fill: "#f0f" }));
  layer.draw();
  const read = () => layer.getCanvas()._canvas.getContext("2d")!.getImageData(0, 0, layer.getCanvas().width, layer.getCanvas().height).data;
  return { stage, layer, node, read, drawn: () => drawn };
}

/** Skia 는 이웃 픽셀을 섞는 비율을 가로·세로 1/16 로 끊는다. 그 경계에 걸린 몇 픽셀은 축마다 한 단계(255/16)까지 다를 수 있다. */
function expectSamePicture(a: Uint8ClampedArray, b: Uint8ClampedArray, roundedShare = 0.004): void {
  let rounded = 0, most = 0;
  for (let index = 0; index < a.length; index += 4) {
    const difference = Math.max(...[0, 1, 2, 3].map((channel) => Math.abs(a[index + channel]! - b[index + channel]!)));
    if (difference > 3) rounded += 1;
    most = Math.max(most, difference);
  }
  expect(most).toBeLessThanOrEqual(32);
  expect(rounded / (a.length / 4)).toBeLessThanOrEqual(roundedShare);
}

const plain = { width: W, height: H, flipX: false, flipY: false };

describe("그림에서 바뀐 네모만 문서 레이어에 다시 그리기", () => {
  it.each<readonly [string, Scene]>([
    ["그대로", {}],
    ["두 배 화면", { pixelRatio: 2 }],
    ["줄이고 옮긴 보기", { view: { scaleX: 0.63, scaleY: 0.63, x: 11.5, y: 7.25 } }],
    ["돌린 보기", { view: { scaleX: 0.9, scaleY: 0.9, rotation: 23, x: 40 } }],
    ["아주 작게 줄인 보기", { view: { scaleX: 0.21, scaleY: 0.21, x: 30, y: 20 } }],
    ["돌리고 반투명한 그림", { image: { rotation: -17, opacity: 0.6, x: 40, y: 50 } }],
    ["옆으로 누운 그림", { image: { rotation: 90, x: 150, y: 10 } }],
    ["기울인 그림", { image: { skewX: 0.3, x: 10 } }],
    ["칸 안에 든 그림", { panel: true }],
    ["위에 곱하기 요소", { above: "multiply" }],
    ["위에 지우개 요소", { above: "destination-out" }],
  ])("%s: 문서를 통째로 다시 그린 것과 같다", (_name, options) => {
    const first = pixels(3);
    const live = scene(options, canvasOf(first)), whole = scene(options, canvasOf(first));
    const painter = openStudioImagePatchPainter(live.node, plain);
    let data = first;
    for (const [x, y, width, height] of [[30, 20, 20, 14], [44, 28, 30, 9], [0, 0, 12, 12], [90, 50, 30, 40], [112, 30, 8, 10]] as const) {
      const next = change(data, x, y, width, height, studioImagePatchMargin(live.node, W));
      data = next.data;
      painter.paint(next.patch);
    }
    whole.node.image(canvasOf(data));
    whole.layer.draw();
    expectSamePicture(live.read(), whole.read());
  });

  it.each([[true, false], [false, true], [true, true]])("좌우 반전 %s, 상하 반전 %s: 화면에 보이는 방향으로 그린다", (flipX, flipY) => {
    const first = pixels(9);
    const mirror = (source: CanvasImageSource) => {
      const flipped = Konva.Util.createCanvasElement();
      flipped.width = W; flipped.height = H;
      const context = flipped.getContext("2d")!;
      context.translate(flipX ? W : 0, flipY ? H : 0);
      context.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      context.drawImage(source, 0, 0);
      return flipped;
    };
    const live = scene({}, mirror(canvasOf(first))), whole = scene({}, mirror(canvasOf(first)));
    const next = change(first, 12, 50, 26, 18);
    openStudioImagePatchPainter(live.node, { width: W, height: H, flipX, flipY }).paint(next.patch);
    whole.node.image(mirror(next.patch.image));
    whole.layer.draw();
    // 문서는 뒤집어 구운 그림을 그리고 여기서는 그리면서 뒤집으므로, 비율이 끊기는 방향이 반대다.
    expectSamePicture(live.read(), whole.read(), 0.01);
  });

  it("다른 요소는 획을 시작할 때 한 번만 그린다", () => {
    const live = scene({}, canvasOf(pixels(1)));
    const painter = openStudioImagePatchPainter(live.node, plain);
    const before = live.drawn();
    for (let step = 0; step < 12; step += 1) painter.paint(change(pixels(1), 20 + step * 5, 30, 12, 12).patch);
    expect(live.drawn() - before).toBe(2); // 아래 하나, 위 하나
  });

  it("긋는 사이 문서가 다시 그려지면 지금 그림을 보여 주고, 떠 둔 아래·위도 새로 뜬다", () => {
    const live = scene({}, canvasOf(pixels(1))), whole = scene({}, canvasOf(pixels(1)));
    const painter = openStudioImagePatchPainter(live.node, plain);
    const first = change(pixels(1), 30, 20, 20, 14), second = change(first.data, 60, 40, 20, 14);
    painter.paint(first.patch);
    for (const each of [live, whole]) each.layer.findOne("Circle")!.setAttrs({ fill: "rgba(250,0,0,0.5)" });
    live.layer.draw();
    painter.paint(second.patch);
    whole.node.image(second.patch.image);
    whole.layer.draw();
    expectSamePicture(live.read(), whole.read());
  });

  it.each<readonly [string, Scene]>([
    ["곱하기로 묶어 캐시한 그림", { cachedGroup: true }],
    ["그림자가 있는 그림", { image: { shadowColor: "#000", shadowBlur: 6, shadowOffsetX: -9 } }],
    ["모서리가 둥근 그림", { image: { cornerRadius: 34 } }],
    ["테두리를 두른 그림", { image: { stroke: "#0a0", strokeWidth: 6 } }],
  ])("%s: 조각으로 그릴 수 없으니 그림 전체로 다시 그린다", (_name, options) => {
    const live = scene(options, canvasOf(pixels(5))), whole = scene(options, canvasOf(pixels(5)));
    const refresh = (each: ReturnType<typeof scene>) => {
      const group = each.node.getParent()!;
      if (group.isCached()) { group.clearCache(); group.cache({ pixelRatio: 1 }); }
      return true;
    };
    const next = change(pixels(5), 0, 0, 24, 40);
    openStudioImagePatchPainter(live.node, { ...plain, refreshCaches: () => refresh(live) }).paint(next.patch);
    whole.node.image(next.patch.image);
    refresh(whole);
    whole.layer.draw();
    expectSamePicture(live.read(), whole.read());
  });

  it("저장한 획은 문서가 새 그림을 고를 때까지 그대로 보이고, 그 뒤에는 되돌린 그림까지 문서를 따른다", () => {
    const live = scene({}, canvasOf(pixels(1))), whole = scene({}, canvasOf(pixels(1)));
    const painter = openStudioImagePatchPainter(live.node, plain);
    const stroke = change(pixels(1), 30, 20, 20, 14);
    painter.paint(stroke.patch);
    painter.settle();
    live.layer.draw(); // 문서는 아직 앞 그림을 들고 있다.
    whole.node.image(stroke.patch.image);
    whole.layer.draw();
    expect(live.read()).toEqual(whole.read());

    for (const each of [live, whole]) { each.node.image(canvasOf(pixels(77))); each.layer.draw(); } // 저장 뒤 되돌리기
    expect(live.read()).toEqual(whole.read());

    const next = change(pixels(77), 60, 40, 20, 14);
    painter.paint(next.patch);
    live.node.image(canvasOf(pixels(5))); // 앞 획이 이제야 문서에 들어왔다.
    live.layer.draw();
    whole.node.image(next.patch.image);
    whole.layer.draw();
    expect(live.read()).toEqual(whole.read());
  });

  // 문지른 획을 저장하는 사이에 리퀴파이로 바꾸면, 같은 그림에 앞 붓의 표시와 새 붓의 표시가 함께 있다.
  it("뒤에 연 표시가 그리는 동안 앞의 것을 돌려주어도 뒤의 그림이 남는다", () => {
    const before = pixels(1), first = change(before, 20, 20, 20, 20), second = change(first.data, 60, 40, 20, 20);
    const live = scene({}, canvasOf(before)), whole = scene({}, canvasOf(second.data));
    const old = openStudioImagePatchPainter(live.node, plain), fresh = openStudioImagePatchPainter(live.node, plain);
    old.paint(first.patch);
    fresh.paint(second.patch);
    old.release();
    live.layer.draw();
    expect(live.read()).toEqual(whole.read());
    fresh.release();
    live.layer.draw();
    expect(live.read()).toEqual(scene({}, canvasOf(before)).read());
  });

  it("돌려주면 문서가 고른 그림을 다시 보여 준다: 긋는 사이 바뀐 그림도 그대로", () => {
    const live = scene({}, canvasOf(pixels(1))), whole = scene({}, canvasOf(pixels(77)));
    const painter = openStudioImagePatchPainter(live.node, plain);
    painter.paint(change(pixels(1), 30, 20, 20, 14).patch);
    live.node.image(canvasOf(pixels(77)));
    painter.release();
    live.layer.draw();
    expect(live.read()).toEqual(whole.read());
    expect("sceneFunc" in live.node.attrs).toBe(false);
  });

  it("보여 줄 획이 없는 동안에는 노드가 그리던 대로 그리고, 돌려주면 그 함수도 되돌린다", () => {
    const live = scene({}, canvasOf(pixels(1)));
    const own = vi.fn();
    live.node.sceneFunc(own);
    const painter = openStudioImagePatchPainter(live.node, plain);
    live.layer.draw();
    expect(own).toHaveBeenCalledExactlyOnceWith(live.layer.getContext(), live.node);
    painter.paint(change(pixels(1), 30, 20, 20, 14).patch);
    own.mockClear();
    live.layer.draw();
    expect(own).not.toHaveBeenCalled();
    painter.release();
    expect(live.node.attrs.sceneFunc).toBe(own);
  });
});
