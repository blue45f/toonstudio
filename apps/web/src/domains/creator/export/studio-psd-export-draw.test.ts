// @vitest-environment jsdom

import { readPsd } from "ag-psd";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioKonvaRuntime as Konva } from "../render/studio-konva-runtime";

import { exportPagePsd, type PsdExportEl } from "./studio-psd-export";

function pixelCanvas(
  width: number,
  height: number,
  color: number,
  alpha = 255,
  pixels: readonly { x: number; y: number; alpha?: number }[] = [{ x: 0, y: 0 }],
) {
  // A sparse pixel surface keeps the large-document regression cheap while honoring every real
  // getImageData rectangle. Konva geometry and ag-psd still consume the full declared dimensions.
  const getImageData = vi.fn((x: number, y: number, w: number, h: number) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (const pixel of pixels) {
      if (pixel.x < x || pixel.x >= x + w || pixel.y < y || pixel.y >= y + h) continue;
      const offset = ((pixel.y - y) * w + pixel.x - x) * 4;
      data.set([color, 50, 80, pixel.alpha ?? alpha], offset);
    }
    return { width: w, height: h, data };
  });
  // 희소 사각 픽셀 fixture도 실제 캡처 표면의 경로·합성 인터페이스를 제공한다.
  const context = { getImageData, save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), beginPath: vi.fn(),
    rect: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), fill: vi.fn() };
  const canvas = { width, height, getContext: () => context } as unknown as HTMLCanvasElement;
  return { canvas, getImageData };
}

describe("PSD custom draw node capture", () => {
  let stage: InstanceType<typeof Konva.Stage>;
  let layer: InstanceType<typeof Konva.Layer>;
  let container: HTMLDivElement;

  beforeEach(() => {
    // Konva owns the real scene graph and bounds. Only the browser pixel surface is substituted;
    // the PSD encoder/decoder and document-view capture arguments remain real.
    const context = new Proxy({}, {
      get: (_target, key) => {
        if (key === "getImageData") return (_x: number, _y: number, width: number, height: number) => ({
          width, height, data: new Uint8ClampedArray(width * height * 4),
        });
        if (key === "createImageData") return (width: number, height: number) => ({
          width, height, data: new Uint8ClampedArray(width * height * 4),
        });
        return () => undefined;
      },
      set: () => true,
    }) as CanvasRenderingContext2D;
    const getContext = ((contextId: string) => contextId === "2d" ? context : null) as HTMLCanvasElement["getContext"];
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(getContext);
    container = document.createElement("div");
    document.body.appendChild(container);
    stage = new Konva.Stage({ container, width: 32, height: 48, x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 });
    layer = new Konva.Layer();
    stage.add(layer);
  });

  afterEach(() => {
    stage.destroy();
    container.remove();
    vi.restoreAllMocks();
  });

  function addDraw(id: string, color = 100, bounded = false) {
    const node = new Konva.Group({ studioElementId: id });
    node.add(new Konva.Shape({
      ...(bounded ? { x: 4, y: 6, width: 8, height: 10 } : {}),
      // A sceneFunc can paint visible pixels without declaring width/height, as causal pen and
      // dynamic-dab StudioDrawNode branches do. A zero getClientRect is not an empty stroke.
      sceneFunc: (context) => context.fillRect(4, 6, 8, 10),
      listening: false,
    }));
    layer.add(node);
    const capture = vi.spyOn(node, "toCanvas").mockImplementation((options = {}) => {
      const width = Math.round((options.width ?? 0) * (options.pixelRatio ?? 1));
      const height = Math.round((options.height ?? 0) * (options.pixelRatio ?? 1));
      return pixelCanvas(width, height, color).canvas;
    });
    const element: PsdExportEl = { id, type: "draw", points: [4, 6, 12, 16] };
    return { node, capture, element };
  }

  it("exports four visible custom-paint nodes as four distinct layers despite zero Konva bounds", async () => {
    // 이름을 붙인 획은 한 장으로 합치지 않고 따로 옮긴다.
    const strokes = ["dry-media", "pen-one", "pen-two", "pen-three"].map((id, index) => {
      const draw = addDraw(id, 60 + index);
      return { ...draw, element: { ...draw.element, name: id } };
    });
    for (const { node } of strokes) {
      expect(node.getClientRect()).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    }
    const result = await exportPagePsd(stage, strokes.map(({ element }) => element), 32, 48, 1, {
      includeBackground: false,
    });
    expect(result.layerCount).toBe(4);
    expect(result.skipped).toEqual([]);
    const psd = readPsd(await result.blob.arrayBuffer(), {
      useImageData: true, skipCompositeImageData: true,
    });
    expect(psd.children).toHaveLength(4);
    expect(psd.children?.map((child) => child.imageData?.data[0])).toEqual([60, 61, 62, 63]);
    expect(psd.children?.map((child) => [child.left, child.top, child.right, child.bottom]))
      .toEqual(Array.from({ length: 4 }, () => [0, 0, 1, 1]));
    expect(result.lossManifest?.decisions).not.toContainEqual(
      expect.objectContaining({ feature: "layers", disposition: "dropped" }),
    );
    for (const { capture } of strokes) expect(capture).toHaveBeenCalledTimes(1);
  });

  it("captures custom draw pixels when stroke padding disguises zero geometry bounds", async () => {
    const { node, capture, element } = addDraw("stroke-padding");
    node.getChildren()[0]!.setAttrs({ stroke: "#4936e8", strokeWidth: 12 });
    expect(node.getClientRect()).toEqual({ x: -6, y: -6, width: 12, height: 12 });
    expect(node.getClientRect({ skipStroke: true, skipShadow: true }))
      .toEqual({ x: 0, y: 0, width: 0, height: 0 });
    capture.mockImplementation((options = {}) => pixelCanvas(
      options.width ?? 1, options.height ?? 1, 80, 102, [{ x: 24, y: 36 }],
    ).canvas);
    const result = await exportPagePsd(stage, [{ ...element, opacity: 0.4 }], 32, 48, 1, {
      includeBackground: false,
    });
    const psd = readPsd(await result.blob.arrayBuffer(), {
      useImageData: true, skipCompositeImageData: true,
    });
    expect(psd.children).toHaveLength(1);
    const child = psd.children![0]!;
    expect([child.left, child.top, child.right, child.bottom]).toEqual([24, 36, 25, 37]);
    expect(child.imageData?.data).toEqual(new Uint8ClampedArray([80, 50, 80, 102]));
    expect(child.opacity).toBe(1);
  });

  it("captures document pixels at the output scale and restores the exact view", async () => {
    stage.position({ x: -13, y: 17 });
    stage.scale({ x: -0.37, y: 0.37 });
    stage.rotation(90);
    const original = { ...stage.getAttrs() };
    const drawStage = vi.spyOn(stage, "draw");
    const resizeStage = vi.spyOn(stage, "size");
    const { capture, element } = addDraw("zoomed");
    capture.mockImplementation((options = {}) => {
      expect(stage.position()).toEqual({ x: 0, y: 0 });
      expect(stage.scale()).toEqual({ x: 2, y: 2 });
      expect(stage.rotation()).toBe(0);
      expect(options).toMatchObject({ x: 0, y: 0, width: 64, height: 96, pixelRatio: 1 });
      return pixelCanvas(64, 96, 70).canvas;
    });
    const result = await exportPagePsd(stage, [element], 32, 48, 0.37, {
      scale: 2, includeBackground: false,
    });
    expect(result.layerCount).toBe(1);
    expect(stage.getAttrs()).toEqual(original);
    expect(drawStage).not.toHaveBeenCalled();
    expect(resizeStage).not.toHaveBeenCalled();
  });

  it("keeps the existing bounded-node capture and PSD layer metadata", async () => {
    const { capture, element } = addDraw("bounded", 80, true);
    const result = await exportPagePsd(stage, [{
      ...element, opacity: 0.4, blendMode: "multiply", clipBelow: true,
    }], 32, 48, 1, { includeBackground: false });
    expect(capture).toHaveBeenCalledWith({ x: 4, y: 6, width: 8, height: 10, pixelRatio: 1 });
    const psd = readPsd(await result.blob.arrayBuffer(), { skipLayerImageData: true, skipCompositeImageData: true });
    // 획은 붓이 이미 옅게 그려 두므로 레이어에는 불투명도를 다시 적지 않는다.
    expect(psd.children?.[0]).toMatchObject({
      left: 4, top: 6, opacity: 1, blendMode: "multiply", clipping: true,
    });
  });

  it.each(["automatic", "explicit"] as const)("keeps %s panel clipping, noClip and clipping-layer metadata for document-sized captures", async (mode) => {
    const { element: clipped, capture: captureClipped } = addDraw("clipped");
    const { element: unclipped, capture: captureUnclipped } = addDraw("unclipped");
    captureClipped.mockReturnValue(pixelCanvas(64, 96, 100, 102, [
      { x: 0, y: 0 }, { x: 6, y: 10, alpha: 1 }, { x: 33, y: 43 },
    ]).canvas);
    captureUnclipped.mockReturnValue(pixelCanvas(64, 96, 110, 102, [
      { x: 2, y: 3, alpha: 1 }, { x: 50, y: 70 },
    ]).canvas);
    addDraw("panel", 90, true);
    const panel: PsdExportEl = { id: "panel", type: "frame", x: 3, y: 5, width: 14, height: 17 };
    const clippedElement = mode === "explicit" ? { ...clipped, points: [0, 0, 1000, 1000], frameClipId: panel.id } : clipped;
    const result = await exportPagePsd(stage, [panel, clippedElement, {
      ...unclipped, noClip: true, clipBelow: true, blendMode: "multiply", opacity: 0.4,
    }], 32, 48, 1, { scale: 2, includeBackground: false });
    const psd = readPsd(await result.blob.arrayBuffer(), {
      useImageData: true, skipCompositeImageData: true,
    });
    expect(result.layerCount).toBe(3);
    expect(psd.children?.[2]).toMatchObject({
      left: 2, top: 3, right: 51, bottom: 71, clipping: true, blendMode: "multiply", opacity: 1,
    });
    expect(psd.children?.[1]).toMatchObject({ left: 6, top: 10, right: 34, bottom: 44 });
    expect(psd.children?.[2]?.imageData?.data.slice(0, 4)).toEqual(new Uint8ClampedArray([110, 50, 80, 1]));
    expect(psd.children?.[1]?.imageData?.data.slice(0, 4)).toEqual(new Uint8ClampedArray([100, 50, 80, 1]));
    expect(psd.children?.[1]?.imageData?.data.slice(-4)).toEqual(new Uint8ClampedArray([100, 50, 80, 102]));
  });

  it("요소로 넘기지 않은 컷도 clipPanels로 받으면 그 컷에 맞춰 자른다", async () => {
    const { element, capture } = addDraw("in-hidden-folder-panel");
    capture.mockReturnValue(pixelCanvas(32, 48, 100, 102, [{ x: 0, y: 0 }, { x: 31, y: 47 }]).canvas);
    const result = await exportPagePsd(stage, [{ ...element, points: [0, 0, 1000, 1000], frameClipId: "panel" }], 32, 48, 1, {
      includeBackground: false, clipPanels: [{ id: "panel", type: "frame", x: 3, y: 5, width: 14, height: 17 }],
    });
    expect(result.layerCount).toBe(1);
    const psd = readPsd(await result.blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true });
    expect(psd.children?.map(({ name }) => name)).not.toContain("panel");
    expect(psd.children?.[0]?.right ?? 0).toBeLessThanOrEqual(17);
    expect(psd.children?.[0]?.bottom ?? 0).toBeLessThanOrEqual(22);
  });

  it("누락된 명시 컷을 무클립 원본으로 내보내지 않는다", async () => {
    const { element } = addDraw("missing-panel");
    await expect(exportPagePsd(stage, [{ ...element, frameClipId: "missing" }], 32, 48, 1,
      { includeBackground: false })).rejects.toMatchObject({ code: "buildFailed" });
  });

  it("preserves opacity already baked by a custom draw sceneFunc without multiplying it again", async () => {
    const { capture, element } = addDraw("translucent");
    capture.mockReturnValue(pixelCanvas(32, 48, 100, 102).canvas);
    const result = await exportPagePsd(stage, [{ ...element, opacity: 0.4 }], 32, 48, 1, {
      includeBackground: false,
    });
    const psd = readPsd(await result.blob.arrayBuffer(), {
      useImageData: true, skipCompositeImageData: true,
    });
    const exported = psd.children?.[0];
    expect(exported?.imageData?.data[3]).toBe(102);
    expect(exported?.opacity).toBe(1);
    expect((exported!.imageData!.data[3]! / 255) * exported!.opacity!).toBe(0.4);
  });

  it("restores the document view when a custom-node pixel capture fails", async () => {
    stage.position({ x: 8, y: 9 });
    const original = { ...stage.getAttrs() };
    const { capture, element } = addDraw("failed");
    capture.mockImplementation(() => { throw new Error("pixel surface unavailable"); });
    const result = await exportPagePsd(stage, [element], 32, 48, 1, { includeBackground: false });
    expect(result.layerCount).toBe(0);
    expect(result.skipped).toContainEqual(expect.stringContaining("래스터화 실패"));
    expect(stage.getAttrs()).toEqual(original);
  });

  it("reserves the background pixels before admitting a full-document draw capture", async () => {
    const { element, capture } = addDraw("large-with-background");
    await expect(exportPagePsd(stage, [element], 4096, 4097, 1, {
      background: { color: "#ffffff" },
    })).rejects.toThrow("layerPixelsOverBudget");
    expect(capture).not.toHaveBeenCalled();
  });

  it("counts retained layers and the next draw readback before allocating more pixels", async () => {
    const first = addDraw("large-bounded", 100, true);
    first.node.getChildren()[0]!.size({ width: 4096, height: 4096 });
    first.capture.mockReturnValue({ width: 4096, height: 4096 } as HTMLCanvasElement);
    const second = addDraw("large-custom");
    const source = pixelCanvas(4096, 4096, 100);
    second.capture.mockReturnValue(source.canvas);
    await expect(exportPagePsd(stage, [{ ...first.element, name: "first" }, { ...second.element, name: "second" }], 4096, 4096, 1, {
      includeBackground: false,
    })).rejects.toThrow("layerPixelsOverBudget");
    expect(first.capture).toHaveBeenCalledTimes(1);
    expect(second.capture).toHaveBeenCalledTimes(1);
    expect(source.getImageData).not.toHaveBeenCalled();
    expect(source.canvas.width).toBe(0);
  });

  it("exports twenty sparse 1440x2160 layers with background within the unchanged byte budget", async () => {
    const sources: ReturnType<typeof pixelCanvas>[] = [];
    const strokes = Array.from({ length: 20 }, (_value, index) => {
      const draw = addDraw(`sparse-${index}`, 60 + index);
      const source = pixelCanvas(1440, 2160, 60 + index, 102, [
        { x: 11 + index, y: 2051 + index, alpha: 1 },
        { x: 12 + index, y: 2052 + index },
      ]);
      sources.push(source);
      draw.capture.mockReturnValue(source.canvas);
      return draw;
    });
    const result = await exportPagePsd(stage, strokes.map(({ element }) => ({ ...element, name: element.id })), 720, 1080, 1, {
      scale: 2, background: { color: "#ffffff" },
    });
    expect(result.layerCount).toBe(20);
    expect(result.skipped).toEqual([]);
    const psd = readPsd(await result.blob.arrayBuffer(), {
      useImageData: true, skipCompositeImageData: true,
    });
    expect(psd.children).toHaveLength(21);
    expect(psd.children?.[0]?.name).toBe("배경");
    const draws = psd.children!.slice(1);
    expect(draws.map((draw) => [draw.left, draw.top, draw.right, draw.bottom])).toEqual(
      Array.from({ length: 20 }, (_value, index) => {
        const n = index;
        return [11 + n, 2051 + n, 13 + n, 2053 + n];
      }),
    );
    expect(draws.map((draw) => Array.from(draw.imageData!.data))).toEqual(
      Array.from({ length: 20 }, (_value, index) => [
        60 + index, 50, 80, 1, 0, 0, 0, 0,
        0, 0, 0, 0, 60 + index, 50, 80, 102,
      ]),
    );
    expect(draws.reduce((total, draw) => total + draw.imageData!.data.byteLength, 0)).toBe(320);
    for (const { canvas, getImageData } of sources) {
      expect(canvas.width).toBe(0);
      expect(canvas.height).toBe(0);
      expect(getImageData.mock.calls.every(([_x, _y, _w, height]) => height <= 64)).toBe(true);
    }
  });

  it("reports and preserves a fully transparent draw without changing a following clipping base", async () => {
    const draw = addDraw("blank");
    const source = pixelCanvas(32, 48, 100, 0);
    draw.capture.mockReturnValue(source.canvas);
    const child = addDraw("clipping-child");
    const result = await exportPagePsd(stage, [draw.element, { ...child.element, clipBelow: true }], 32, 48, 1, {
      includeBackground: false,
    });
    expect(result.layerCount).toBe(2);
    expect(result.skipped).toContainEqual(expect.stringContaining("보이는 픽셀이 없어 투명 레이어"));
    const psd = readPsd(await result.blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true });
    expect(psd.children).toHaveLength(2);
    expect(psd.children?.[1]?.clipping).toBe(true);
    expect(psd.children?.[0]?.imageData?.data).toEqual(new Uint8ClampedArray(4));
    expect(result.lossManifest?.decisions).not.toContainEqual(
      expect.objectContaining({ feature: "layers", disposition: "dropped" }),
    );
    expect(source.canvas.width).toBe(0);
  });

  it("지운 획은 그려 넣지 않고 빈 레이어로 자리만 지킨다", async () => {
    // 브러시로 지운 획을 따로 그리면 브러시 모양의 잉크가 나온다. 그대로 담으면 지운 자리에 색이 칠해진다.
    const below = addDraw("below");
    const erased = addDraw("erased", 90);
    const round = addDraw("round", 90, true);
    const above = addDraw("above", 110);
    const result = await exportPagePsd(stage, [
      below.element,
      { ...erased.element, mode: "eraser", clipBelow: true },
      { ...round.element, mode: "eraser" },
      { ...above.element, clipBelow: true },
    ], 32, 48, 1, { includeBackground: false });
    const psd = readPsd(await result.blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true });
    // 그 위에 가둔 레이어의 기준이 바뀌지 않도록 레이어 수와 가두기는 그대로 둔다.
    expect(psd.children?.map((child) => child.clipping)).toEqual([false, true, false, true]);
    expect(psd.children?.map((child) => child.imageData?.data[3])).toEqual([255, 0, 0, 255]);
    expect(erased.capture).not.toHaveBeenCalled();
    expect(round.capture).not.toHaveBeenCalled();
    expect(result.skipped.filter((line) => line.includes("지우기 전 모습"))).toHaveLength(2);
    expect(result.unappliedEraserLayerCount).toBe(2);
    expect(result.lossManifest?.decisions).toContainEqual(expect.objectContaining({ feature: "layers", disposition: "dropped", count: 2, message: expect.stringContaining("지우기 전 모습") }));
  });

  it("keeps native PSD bottom-to-top sibling and nested folder order with an optional bottom background", async () => {
    const paths = [{ id: "outer", name: "바깥" }, { id: "inner", name: "안쪽" }];
    const leaf = (id: string, color: number): PsdExportEl => ({
      ...addDraw(id, color).element, name: id, groupId: "inner", psdGroupId: "inner", psdFolderPath: paths,
    });
    const back = { ...addDraw("back", 25).element, name: "back" };
    const groupBack = leaf("group-back", 80);
    const groupFront = { ...leaf("group-front", 140), clipBelow: true };
    const front = { ...addDraw("front", 230).element, name: "front" };
    const result = await exportPagePsd(stage, [back, groupBack, groupFront, front], 32, 48, 1, {
      includeBackground: true, background: { color: "#ffffff" },
    });
    const psd = readPsd(await result.blob.arrayBuffer(), { useImageData: true, skipCompositeImageData: true });
    const siblings = psd.children!;
    expect(siblings.map(({ name }) => name)).toEqual(["배경", "back", "바깥", "front"]);
    const inner = siblings[2]?.children?.[0];
    expect(inner?.name).toBe("안쪽");
    expect(inner?.children?.map(({ name }) => name)).toEqual(["group-back", "group-front"]);
    expect(inner?.children?.map(({ clipping }) => clipping)).toEqual([false, true]);
    const frontPixel = siblings[3]?.imageData?.data;
    expect(Array.from(frontPixel ?? [])).toEqual([230, 50, 80, 255]);
    expect(siblings[1]?.imageData?.data[0]).toBe(25);
    expect(inner?.children?.map(({ imageData }) => imageData?.data[0])).toEqual([80, 140]);
  });

  it("releases a captured surface and rejects the export when pixel readback fails", async () => {
    const draw = addDraw("unreadable");
    const source = pixelCanvas(32, 48, 100);
    source.getImageData.mockImplementation(() => { throw new Error("readback denied"); });
    draw.capture.mockReturnValue(source.canvas);
    await expect(exportPagePsd(stage, [draw.element], 32, 48, 1, { includeBackground: false }))
      .rejects.toThrow("readback denied");
    expect(source.canvas.width).toBe(0);
    expect(source.canvas.height).toBe(0);
  });
});
