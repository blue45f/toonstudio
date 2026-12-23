/** 진짜 Konva 레이어와 진짜 리퀴파이 계산으로, 밀고 떼고 저장하고 취소하는 동안의 화면을 픽셀로 확인한다. */
import Konva from "konva/napi-backend";
import { Image as KonvaImage } from "konva/lib/shapes/Image";
import { Rect } from "konva/lib/shapes/Rect";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { holdLiquifyPressure } from "../liquify/studio-liquify-pressure";
import { loadStudioLiquifyBrowserRuntime } from "../project/page-editor-runtime-loaders";
import { acknowledgeStudioRasterImagePresentationDraw } from "../render/studio-raster-image-presentation";
import { createStudioLiquifyLive, type LiquifyStrokeSettings } from "./studio-host-liquify-live";

import type { ImageEl } from "../studio-element-model";

const W = 120, H = 80, X = 20, Y = 10;
function canvas(width = W, height = H): HTMLCanvasElement {
  const made = Konva.Util.createCanvasElement();
  made.width = width;
  made.height = height;
  return made;
}
/** 왼쪽 반은 left, 오른쪽 반은 노랑인 그림. */
function halves(left = "#0047ab", right = "#ffd300"): HTMLCanvasElement {
  const made = canvas(), context = made.getContext("2d")!;
  context.fillStyle = left;
  context.fillRect(0, 0, W / 2, H);
  context.fillStyle = right;
  context.fillRect(W / 2, 0, W / 2, H);
  return made;
}
const settings: LiquifyStrokeSettings = {
  mode: "push", radius: 16, strength: 100, pressure: { points: (points) => points.map(({ x, y }) => ({ x, y })), options: {} },
};
/** 가운데 경계를 지나 오른쪽으로 민다. */
const push = (y: number) => Array.from({ length: 9 }, (_, index) => ({ x: 0.4 + index * 0.03, y }));

beforeAll(async () => {
  // 브라우저의 ImageData 자리에 시험용 캔버스가 쓰는 것을 둔다.
  vi.stubGlobal("ImageData", canvas(1, 1).getContext("2d")!.createImageData(1, 1).constructor);
  // 계산 모듈을 처음 불러오는 시간이 시험에 끼지 않게 한다.
  await loadStudioLiquifyBrowserRuntime();
});
afterAll(() => { vi.unstubAllGlobals(); });

const stages: InstanceType<typeof Konva.Stage>[] = [];
afterEach(() => { for (const stage of stages.splice(0)) stage.destroy(); });

function editor(patch: Partial<ImageEl> = {}, shown = halves()) {
  const stage = new Konva.Stage({ width: 200, height: 120 });
  stages.push(stage);
  const layer = new Konva.Layer();
  stage.add(layer);
  const sources = new Map([["원본", halves()]]);
  const node = new KonvaImage({ image: shown, x: X, y: Y, width: W, height: H });
  const lineArt = new Rect({ x: X + 36, y: Y, width: 3, height: H, fill: "#000000" });
  layer.add(node, lineArt);
  layer.draw();
  let element: ImageEl = { id: "img", type: "image", src: "원본", x: X, y: Y, width: W, height: H, rotation: 0, ...patch };
  const onShown = vi.fn();
  const live = createStudioLiquifyLive({
    nodeOf: (id) => (id === element.id ? node : null), onShown,
    loadImage: async (src) => sources.get(src)!,
    platform: {
      createCanvas: canvas, executionMode: "direct",
      createWork: (width, height) => {
        const made = canvas(width, height);
        return { canvas: made, ctx: made.getContext("2d")! };
      },
    },
  });
  const settle = async () => { for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => { setTimeout(resolve, 0); }); };
  const pixel = (x: number, y: number) => [...layer.getCanvas().getContext()._context.getImageData((X + x) * layer.getCanvas().getPixelRatio(), (Y + y) * layer.getCanvas().getPixelRatio(), 1, 1).data.slice(0, 3)];
  return {
    live, layer, node, onShown, settle,
    element: () => element,
    /** 그 높이에서 왼쪽 색이 끝나는 자리. 경계는 60 이다. */
    edge(y: number): number {
      const left = pixel(30, y)[0]!;
      let x = W - 1;
      while (x > 40 && Math.abs(pixel(x, y)[0]! - left) > 60) x -= 1;
      return x + 1;
    },
    pixel,
    show(src: string, picture: HTMLCanvasElement) {
      sources.set(src, picture);
      element = { ...element, src };
      node.image(picture);
      layer.draw();
    },
  };
}

describe("긋는 동안 문서에 보이는 리퀴파이 획", () => {
  it("변형된 그림이 제자리에 보이고, 위에 놓인 선은 그대로 위에 있다", async () => {
    const h = editor(), drag = { points: push(0.5).slice(0, 1) };
    h.live.begin(drag, h.element(), settings);
    drag.points.push(...push(0.5).slice(1));
    h.live.update(drag);
    await vi.waitFor(() => expect(h.onShown).toHaveBeenCalled());
    await h.settle();
    expect(h.onShown).toHaveBeenCalledOnce();
    expect(h.live.update(drag)).toBe(true);
    expect(h.edge(40)).toBeGreaterThan(65);
    expect(h.edge(4)).toBe(60);
    expect(h.pixel(37, 40)).toEqual([0, 0, 0]);
  });

  it("떼어도 저장된 그림이 나타날 때까지 변형된 채로 남고, 그 뒤에는 문서의 그림을 따른다", async () => {
    const h = editor(), drag = { points: push(0.5) };
    h.live.begin(drag, h.element(), settings);
    await h.settle();
    const warped = h.edge(40);
    const drawing = h.live.finish(drag)!;
    h.layer.draw();
    expect(h.edge(40)).toBe(warped);
    drawing.beforeCommit();
    drawing.committed("새 그림");
    drawing.done();
    h.layer.draw();
    expect(h.edge(40)).toBe(warped);
    h.show("새 그림", halves("#118811"));
    expect(h.pixel(20, 40)).toEqual([17, 136, 17]);
    expect(h.edge(40)).toBe(60);
  });

  it("떼기 직전에 온 점까지 그린다", async () => {
    const h = editor(), drag = { points: push(0.5).slice(0, 4) };
    h.live.begin(drag, h.element(), settings);
    await h.settle();
    const before = h.edge(40);
    expect(h.live.finish(drag, push(0.5))).not.toBeNull();
    await h.settle();
    expect(h.edge(40)).toBeGreaterThan(before);
  });

  it("취소하면 문서의 그림으로 돌아가고, 계산하던 것이 뒤늦게 나타나지 않는다", async () => {
    const h = editor(), drag = { points: push(0.5) };
    h.live.begin(drag, h.element(), settings);
    await h.settle();
    h.live.cancel();
    expect(h.edge(40)).toBe(60);
    h.live.begin(drag, h.element(), settings);
    h.live.cancel();
    await h.settle();
    expect(h.edge(40)).toBe(60);
  });

  it("앞 획을 저장하는 사이에 그은 획은 앞 획이 변형한 그림 위에 보인다", async () => {
    const h = editor(), first = { points: push(0.25) }, second = { points: push(0.75) };
    h.live.begin(first, h.element(), settings);
    await h.settle();
    const drawing = h.live.finish(first)!;
    h.live.begin(second, h.element(), settings);
    await h.settle();
    expect(h.edge(20)).toBeGreaterThan(65);
    expect(h.edge(60)).toBeGreaterThan(65);
    drawing.dropped();
    await vi.waitFor(() => expect([h.edge(20), h.edge(60)]).toEqual([60, 60]));
  });

  it("필터가 걸린 그림은 화면에 보이는 색 그대로 변형한다", async () => {
    const h = editor({ brightness: 0.4 }, halves("#6080c0", "#ffe880")), drag = { points: push(0.5) };
    h.live.begin(drag, h.element(), settings);
    for (let turn = 0; turn < 3; turn += 1) {
      await h.settle();
      acknowledgeStudioRasterImagePresentationDraw({ elementId: "img", src: "원본" });
    }
    await h.settle();
    expect(h.edge(40)).toBeGreaterThan(65);
    expect(h.pixel(20, 40)).toEqual([96, 128, 192]);
  });

  it("좌우로 뒤집은 그림도 민 쪽으로 밀린다", async () => {
    const h = editor({ flipped: true }, halves("#ffd300", "#0047ab")), drag = { points: push(0.5) };
    h.live.begin(drag, h.element(), settings);
    await h.settle();
    expect(h.pixel(20, 40)).toEqual([255, 211, 0]);
    expect(h.edge(40)).toBeGreaterThan(65);
  });

  it("펜을 살짝 대면 조금만 밀린다. 저장할 때와 같은 규칙을 쓴다", async () => {
    const pressed = (pressure: number) => push(0.5).map((point) => ({ ...point, pressure }));
    const edges: number[] = [];
    for (const pressure of [0, 1]) {
      const h = editor(), drag = { points: pressed(pressure) };
      h.live.begin(drag, h.element(), { ...settings, pressure: holdLiquifyPressure() });
      await h.settle();
      edges.push(h.edge(40));
    }
    expect(edges[0]).toBeGreaterThan(60);
    expect(edges[1]! - 60).toBeGreaterThan(2 * (edges[0]! - 60));
  });

  it("움직이는 그림은 보여 주지 않는다: 저장할 때 바뀐다", () => {
    const h = editor({ isAnimatedGif: true }), drag = { points: push(0.5) };
    h.live.begin(drag, h.element(), settings);
    expect([h.live.update(drag), h.live.finish(drag)]).toEqual([false, null]);
  });
});
