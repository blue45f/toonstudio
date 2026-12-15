import { afterEach, describe, expect, it, vi } from "vitest";

import { encodeStudioBg3dLtLayers } from "./studio-bg3d-lt-layer-encoder";

import type { StudioBg3dLtRasterLayer } from "./studio-bg3d-lt-render";

class FakeCanvasContext {
  globalAlpha = 1;
  globalCompositeOperation = "source-over";
  readonly drawStates: { alpha: number; blend: string }[] = [];
  readonly putImages: Uint8ClampedArray[] = [];
  readonly drawnCanvases: FakeCanvas[] = [];

  createImageData(width: number, height: number) {
    return { data: new Uint8ClampedArray(width * height * 4) };
  }

  clearRect() {}

  putImageData(imageData: { readonly data: Uint8ClampedArray }) {
    this.putImages.push(imageData.data.slice());
  }

  drawImage(canvas: FakeCanvas) {
    this.drawnCanvases.push(canvas);
    this.drawStates.push({ alpha: this.globalAlpha, blend: this.globalCompositeOperation });
  }
}

class FakeCanvas {
  width = 0;
  height = 0;
  readonly context = new FakeCanvasContext();
  readonly encodedSizes: number[][] = [];

  constructor(private readonly kind: "layer" | "composite") {}

  getContext(type: string) {
    return type === "2d" ? this.context : null;
  }

  toDataURL(type: string) {
    expect(type).toBe("image/png");
    this.encodedSizes.push([this.width, this.height]);
    const payload = this.kind === "layer"
      ? `bGF5ZXIt${this.encodedSizes.length}`
      : "Y29tcG9zaXRl";
    return `data:image/png;base64,${payload}#transient-fragment`;
  }
}

function layer(
  role: StudioBg3dLtRasterLayer["role"],
  pixels: readonly number[],
): StudioBg3dLtRasterLayer {
  return {
    role,
    width: 2,
    height: 1,
    data: Uint8ClampedArray.from(pixels),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("encodeStudioBg3dLtLayers", () => {
  it.each([{}, { blendMode: "normal" as const, opacity: 1, visible: true }])(
    "보이는 컬러 한 장은 알파를 그대로 두고 한 번만 인코딩한다 %o",
    metadata => {
      const canvas = new FakeCanvas("layer");
      const createElement = vi.fn(() => canvas);
      vi.stubGlobal("document", { createElement });
      const color = { ...layer("color", [32, 0, 230, 1, 250, 120, 15, 145]), ...metadata };
      const result = encodeStudioBg3dLtLayers([color]);
      expect(createElement).toHaveBeenCalledTimes(1);
      expect(canvas.encodedSizes).toEqual([[2, 1]]);
      expect(canvas.context.putImages).toEqual([color.data]);
      expect(canvas.context.drawnCanvases).toEqual([]);
      expect(result.compositePngDataUrl).toBe("data:image/png;base64,bGF5ZXIt1");
      expect(result.layers).toEqual([{ role: "color", width: 2, height: 1, pngDataUrl: result.compositePngDataUrl, ...metadata }]);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result.layers)).toBe(true);
      expect(Object.isFrozen(result.layers[0])).toBe(true);
      expect([canvas.width, canvas.height]).toEqual([1, 1]);
    },
  );

  it.each([
    { role: "main-line" }, { role: "tone" }, { opacity: 0.5 }, { opacity: 0 },
    { visible: false }, { blendMode: "multiply" }, { blendMode: "screen" }, { blendMode: "soft-light" },
  ] as const)("한 장이라도 합성 결과가 달라질 수 있으면 따로 그린다 %o", metadata => {
    const source = new FakeCanvas("layer");
    const composite = new FakeCanvas("composite");
    const canvases = [source, composite];
    vi.stubGlobal("document", { createElement: () => canvases.shift() });
    const item = { ...layer("color", [11, 25, 50, 0, 180, 220, 23, 128]), ...metadata };
    const result = encodeStudioBg3dLtLayers([item]);
    expect(result.compositePngDataUrl).toBe("data:image/png;base64,Y29tcG9zaXRl");
    expect(composite.encodedSizes).toEqual([[2, 1]]);
    expect(composite.context.drawStates).toEqual(item.visible === false ? []
      : [{ alpha: item.opacity ?? 1, blend: item.blendMode ?? "source-over" }]);
    expect([source.width, source.height, composite.width, composite.height]).toEqual([1, 1, 1, 1]);
  });

  it("컬러 PNG 실패를 전달하고 캔버스를 반환한다", () => {
    const canvas = new FakeCanvas("layer");
    vi.spyOn(canvas, "toDataURL").mockReturnValue("data:,");
    vi.stubGlobal("document", { createElement: () => canvas });
    const color = layer("color", [10, 20, 30, 255, 40, 50, 60, 128]);
    expect(() => encodeStudioBg3dLtLayers([color])).toThrow("LT layer PNG encoding failed.");
    expect([canvas.width, canvas.height]).toEqual([1, 1]);
  });

  it("합성을 취소하면 오류를 유지하고 두 캔버스를 반환한다", () => {
    const source = new FakeCanvas("layer");
    const composite = new FakeCanvas("composite");
    const abort = new DOMException("합성 취소", "AbortError");
    vi.spyOn(composite.context, "drawImage").mockImplementation(() => { throw abort; });
    const canvases = [source, composite];
    vi.stubGlobal("document", { createElement: () => canvases.shift() });
    const color = layer("color", [10, 20, 30, 255, 40, 50, 60, 128]);
    expect(() => encodeStudioBg3dLtLayers([color, color])).toThrow(abort);
    expect([source.width, source.height, composite.width, composite.height]).toEqual([1, 1, 1, 1]);
  });

  it("6패스의 합성 모드·불투명도·가시성을 PNG 계약과 합성 미리보기에 적용한다", () => {
    const layerCanvas = new FakeCanvas("layer");
    const compositeCanvas = new FakeCanvas("composite");
    const canvases = [layerCanvas, compositeCanvas];
    vi.stubGlobal("document", { createElement: vi.fn(() => canvases.shift()) });
    const shadow = { ...layer("shadow", [0, 0, 0, 255, 0, 0, 0, 128]), blendMode: "multiply" as const, opacity: 0.68, visible: true };
    const depth = { ...layer("depth", [254, 215, 170, 100, 254, 215, 170, 255]), blendMode: "screen" as const, opacity: 0.32, visible: true };
    const hidden = { ...layer("main-line", [0, 0, 0, 255, 0, 0, 0, 255]), blendMode: "normal" as const, opacity: 1, visible: false };
    const encoded = encodeStudioBg3dLtLayers([shadow, depth, hidden]);
    expect(encoded.layers.map(({ blendMode, opacity, visible }) => ({ blendMode, opacity, visible }))).toEqual([
      { blendMode: "multiply", opacity: 0.68, visible: true }, { blendMode: "screen", opacity: 0.32, visible: true },
      { blendMode: "normal", opacity: 1, visible: false },
    ]);
    expect(compositeCanvas.context.drawStates).toEqual([{ alpha: 0.68, blend: "multiply" }, { alpha: 0.32, blend: "screen" }]);
  });

  it("encodes each raster in paint order and returns a frozen composite contract", () => {
    const layerCanvas = new FakeCanvas("layer");
    const compositeCanvas = new FakeCanvas("composite");
    const canvases = [layerCanvas, compositeCanvas];
    vi.stubGlobal("document", {
      createElement: vi.fn(() => canvases.shift()),
    });
    const color = layer("color", [10, 20, 30, 255, 40, 50, 60, 255]);
    const line = layer("main-line", [0, 0, 0, 255, 0, 0, 0, 0]);

    const encoded = encodeStudioBg3dLtLayers([color, line]);

    expect(layerCanvas.encodedSizes).toEqual([[2, 1], [2, 1]]);
    expect(compositeCanvas.encodedSizes).toEqual([[2, 1]]);
    expect([layerCanvas.width, layerCanvas.height, compositeCanvas.width, compositeCanvas.height]).toEqual([1, 1, 1, 1]);
    expect(layerCanvas.context.putImages).toEqual([color.data, line.data]);
    expect(compositeCanvas.context.drawnCanvases).toEqual([layerCanvas, layerCanvas]);
    expect(encoded).toEqual({
      layers: [
        {
          role: "color",
          pngDataUrl: "data:image/png;base64,bGF5ZXIt1",
          width: 2,
          height: 1,
        },
        {
          role: "main-line",
          pngDataUrl: "data:image/png;base64,bGF5ZXIt2",
          width: 2,
          height: 1,
        },
      ],
      compositePngDataUrl: "data:image/png;base64,Y29tcG9zaXRl",
    });
    expect(Object.isFrozen(encoded)).toBe(true);
    expect(Object.isFrozen(encoded.layers)).toBe(true);
    expect(encoded.layers.every(Object.isFrozen)).toBe(true);
  });

  it("rejects empty and dimensionally inconsistent layer sets before DOM encoding", () => {
    expect(() => encodeStudioBg3dLtLayers([])).toThrow("LT layers are empty.");
    expect(() =>
      encodeStudioBg3dLtLayers([
        layer("color", [10, 20, 30, 255, 40, 50, 60, 255]),
        {
          role: "tone",
          width: 1,
          height: 1,
          data: new Uint8ClampedArray(4),
        },
      ])
    ).toThrow("LT layer dimensions do not match.");
  });

  it("fails closed when the DOM canvas encoder is unavailable", () => {
    vi.stubGlobal("document", {
      createElement: vi.fn(() => ({
        width: 0,
        height: 0,
        getContext: () => null,
      })),
    });

    expect(() =>
      encodeStudioBg3dLtLayers([
        layer("color", [10, 20, 30, 255, 40, 50, 60, 255]),
      ])
    ).toThrow("2D PNG context unavailable.");
  });
});
