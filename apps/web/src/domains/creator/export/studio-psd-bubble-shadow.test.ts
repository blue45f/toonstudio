// @vitest-environment jsdom
import { readPsd } from "ag-psd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { liveNodeDisplayBounds } from "../canvas/studio-canvas-viewport-primitives";
import { studioKonvaRuntime as Konva } from "../render/studio-konva-runtime";
import { exportPagePsd, type PsdExportEl } from "./studio-psd-export";

const shadow = { shadowColor: "#000000", shadowBlur: 6, shadowOffsetX: 10, shadowOffsetY: 4, shadowOpacity: 0.5 } as const;

describe("그림자가 있는 말풍선", () => {
  let stage: InstanceType<typeof Konva.Stage>;
  let layer: InstanceType<typeof Konva.Layer>;

  beforeEach(() => {
    const blank = (width: number, height: number) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
    const context = new Proxy({}, {
      get: (_target, key) => (key === "getImageData" ? (_x: number, _y: number, width: number, height: number) => blank(width, height)
        : key === "createImageData" ? blank : () => undefined),
      set: () => true,
    }) as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(((id: string) => (id === "2d" ? context : null)) as HTMLCanvasElement["getContext"]);
    const container = document.createElement("div");
    document.body.appendChild(container);
    stage = new Konva.Stage({ container, width: 300, height: 300 });
    layer = new Konva.Layer();
    stage.add(layer);
  });
  afterEach(() => {
    stage.destroy();
    vi.restoreAllMocks();
  });

  /** 캔버스가 그리는 것처럼 묶음 안의 도형에 그림자를 단다. */
  function place(over: Partial<typeof shadow> | undefined, rotation = 0) {
    const node = new Konva.Group({ studioElementId: "say", x: 100, y: 100, rotation });
    node.add(new Konva.Rect({ width: 80, height: 40, fill: "#ffffff", ...over }));
    layer.add(node);
    const capture = vi.spyOn(node, "toCanvas");
    const element: PsdExportEl = { id: "say", type: "bubble", x: 100, y: 100, width: 80, height: 40, ...over };
    const save = async () => {
      const { blob } = await exportPagePsd(stage, [element], 300, 300, 1);
      const psd = readPsd(await blob.arrayBuffer(), { skipCompositeImageData: true, skipLayerImageData: true });
      return { region: capture.mock.calls[0]![0]!, layer: psd.children![0]! };
    };
    return { node, save };
  }

  it("PSD의 레이어에 그림자까지 담고, 그림자가 없으면 빈 둘레를 두지 않는다", async () => {
    const shaded = await place(shadow).save();
    // 그림자는 오른쪽 10, 아래 4만큼 어긋나 6만큼 번진다.
    expect(shaded.region.x).toBeLessThanOrEqual(94);
    expect(shaded.region.x! + shaded.region.width!).toBeGreaterThanOrEqual(196);
    expect(shaded.region.y! + shaded.region.height!).toBeGreaterThanOrEqual(150);
    // 둘레는 그림자가 닿는 만큼(어긋남 10, 번짐 12)만 둔다.
    expect(shaded.region).toMatchObject({ x: 78, y: 78, width: 124, height: 84 });
    layer.destroyChildren();
    const plain = await place(undefined).save();
    expect(plain.region).toMatchObject({ x: 100, y: 100, width: 80, height: 40 });
    expect(plain.layer).toMatchObject({ left: 100, top: 100 });
  });

  it("거꾸로 돌린 말풍선도 오른쪽 아래로 지는 그림자를 담는다", async () => {
    const { region } = await place(shadow, 180).save();
    // 돌린 말풍선은 (20, 60)부터 (100, 100)까지 놓인다. 그림자의 끝은 (116, 110)이다.
    expect(region.x! + region.width!).toBeGreaterThanOrEqual(116);
    expect(region.y! + region.height!).toBeGreaterThanOrEqual(110);
  });

  it("맞춰 놓을 때 쓰는 칸에는 그림자를 넣지 않는다", () => {
    const { node } = place(shadow);
    expect(node.getClientRect().width).toBeGreaterThan(80);
    expect(liveNodeDisplayBounds(node, layer, { x: 0, y: 0, w: 0, h: 0 })).toEqual({ x: 100, y: 100, w: 80, h: 40 });
  });
});
