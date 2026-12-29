import { afterEach, describe, expect, it, vi } from "vitest";
import type { Layer } from "konva/lib/Layer";
import { beginStudioStrokePointerSession } from "../canvas/studio-pointer-input";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import {
  captureStudioLiveOilUnderlay,
  createStudioLiveOilUnderlaySnapshotCache,
  releaseStudioLiveOilUnderlaySnapshotCache,
} from "../canvas/use-studio-live-oil-underlay";
import { StudioDrawingPointerTransportController } from "./studio-drawing-pointer-transport";
import {
  ensureStudioInkwashWash,
  getStudioInkwashWash,
  readStudioInkwashWashDocumentCell,
  resetStudioInkwashWash,
  resolveStudioInkwashWashScopeKey,
  studioInkwashStrokeSignature,
} from "./studio-inkwash-wash";
import { StudioLiveOilUnderlayPainter } from "../live/studio-live-oil-underlay-paint";
import { StudioLiveRetainedMediaOverlayRenderer } from "../live/studio-live-retained-media-overlay";
import { createBrushStudioV6Program } from "./stroke-sandbox/brush-studio-engine";
import { createBrushStudioV6ProductBrush } from "./stroke-sandbox/brush-studio-product-bridge";
import { renderBrushStudioV6MaterialMarks, type BrushStudioV6MaterialMark } from "./stroke-sandbox/brush-studio-material-engine";
import {
  STUDIO_MATERIAL_BRUSH_CACHE_BYTE_BUDGET,
  STUDIO_MATERIAL_BRUSH_CACHE_MARK_BUDGET,
  StudioMaterialBrushRenderCache,
  type StudioMaterialBrushElement,
} from "./studio-material-brush-runtime";
import * as oilRibbon from "./studio-oil-ribbon-carrier";
import type { DrawEl } from "../studio-element-model";
import type { StudioLiveInkSurface } from "../live/studio-live-ink-overlay";

const sceneCanvasMock = vi.hoisted(() => ({ created: 0 }));
vi.mock("konva/lib/Canvas", () => ({
  SceneCanvas: class {
    readonly _canvas: { width: number; height: number };
    width: number;
    height: number;
    private pixelRatio: number;
    constructor(options: { width: number; height: number; pixelRatio?: number }) {
      sceneCanvasMock.created += 1;
      this.pixelRatio = options.pixelRatio ?? 1;
      this.width = options.width * this.pixelRatio;
      this.height = options.height * this.pixelRatio;
      this._canvas = { width: this.width, height: this.height };
    }
    getPixelRatio() { return this.pixelRatio; }
    setPixelRatio(next: number) { this.pixelRatio = next; }
    setSize(w: number, h: number) {
      this.width = w * this.pixelRatio;
      this.height = h * this.pixelRatio;
      this._canvas.width = this.width;
      this._canvas.height = this.height;
    }
    getContext() {
      return { save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(), translate: vi.fn() };
    }
  },
}));

function createSurface(width = 320, height = 180): StudioLiveInkSurface {
  return { left: 0, top: 0, width, height, documentScale: 1, documentWidth: width, flipX: false };
}

function createFake2dCanvas(width = 320, height = 180) {
  let getImageDataCalls = 0;
  let putImageDataCalls = 0;
  let clearRectCalls = 0;
  let saveCalls = 0;
  let restoreCalls = 0;
  let fillCalls = 0;
  let strokeCalls = 0;
  const fillAlphas: number[] = [];
  const canvas = {
    width,
    height,
    getContext: () => context,
  } as unknown as HTMLCanvasElement;
  const context = {
    canvas,
    globalAlpha: 1,
    globalCompositeOperation: "source-over" as GlobalCompositeOperation,
    fillStyle: "#000000",
    strokeStyle: "#000000",
    lineWidth: 1,
    lineCap: "round" as CanvasLineCap,
    lineJoin: "round" as CanvasLineJoin,
    filter: "none", shadowColor: "rgba(0, 0, 0, 0)",
    shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
    translate: vi.fn(), rotate: vi.fn(),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    setTransform: vi.fn(),
    getContextAttributes: () => ({ alpha: true }),
    save: vi.fn(() => { saveCalls += 1; }),
    restore: vi.fn(() => { restoreCalls += 1; }),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    rect: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    clip: vi.fn(),
    clearRect: vi.fn(() => { clearRectCalls += 1; }),
    drawImage: vi.fn(),
    fill: vi.fn(() => { fillCalls += 1; fillAlphas.push(context.globalAlpha); }),
    fillRect: vi.fn(() => { fillCalls += 1; fillAlphas.push(context.globalAlpha); }),
    stroke: vi.fn(() => { strokeCalls += 1; }),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
      getImageDataCalls += 1;
      return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(200) };
    }),
    putImageData: vi.fn(() => { putImageDataCalls += 1; }),
  };
  return {
    canvas,
    context: context as unknown as CanvasRenderingContext2D,
    counts: () => ({ getImageDataCalls, putImageDataCalls, clearRectCalls, saveCalls, restoreCalls, fillCalls, strokeCalls, fillAlphas }),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("long-session brush stutter root causes", () => {
  it("returns native layer canvas zero-copy when no visible trailing node exists, and caches/pools SceneCanvas otherwise", () => {
    const surface = createSurface();
    const nativeCanvas = { width: 320, height: 180 };
    const docDraw = vi.fn();
    const noTrailingLayer = {
      getCanvas: () => ({ getPixelRatio: () => 2, _canvas: nativeCanvas }),
      getChildren: () => [
        { hasName: (n: string) => n === STUDIO_KONVA_DOCUMENT_SHADOW_NAME, drawScene: docDraw, isVisible: () => true },
        { hasName: () => false, drawScene: vi.fn(), isVisible: () => true, getClassName: () => "Transformer", nodes: () => [] },
        { hasName: () => false, drawScene: vi.fn(), isVisible: () => false },
      ],
    } as unknown as Layer;

    const zeroCopy = captureStudioLiveOilUnderlay(noTrailingLayer, false, 0, 0, surface);
    expect(zeroCopy).toEqual({ canvas: nativeCanvas, pixelRatio: 2, left: 0, top: 0 });
    expect(docDraw).not.toHaveBeenCalled();

    const cache = createStudioLiveOilUnderlaySnapshotCache();
    const trailingLayer = {
      getCanvas: () => ({ getPixelRatio: () => 2, _canvas: nativeCanvas }),
      getChildren: () => [
        { hasName: (n: string) => n === STUDIO_KONVA_DOCUMENT_SHADOW_NAME, drawScene: docDraw, isVisible: () => true },
        { hasName: () => false, drawScene: vi.fn(), isVisible: () => true, getClassName: () => "Shape" },
      ],
    } as unknown as Layer;

    const rev1 = [{ id: "s1" }];
    sceneCanvasMock.created = 0;
    const first = captureStudioLiveOilUnderlay(trailingLayer, false, 0, 0, surface, cache, rev1);
    expect(first?.canvas).not.toBe(nativeCanvas);
    expect(sceneCanvasMock.created).toBe(1);
    expect(docDraw).toHaveBeenCalledTimes(1);

    const second = captureStudioLiveOilUnderlay(trailingLayer, false, 0, 0, surface, cache, rev1);
    expect(second?.canvas).toBe(first?.canvas);
    expect(sceneCanvasMock.created).toBe(1);
    expect(docDraw).toHaveBeenCalledTimes(1);

    const rev2 = [{ id: "s1" }, { id: "s2" }];
    const third = captureStudioLiveOilUnderlay(trailingLayer, false, 0, 0, surface, cache, rev2);
    expect(third?.canvas).toBe(first?.canvas);
    expect(sceneCanvasMock.created).toBe(1);
    expect(docDraw).toHaveBeenCalledTimes(2);

    releaseStudioLiveOilUnderlaySnapshotCache(cache);
    expect(cache.snapshot).toBeNull();
  });

  it("bypasses scratch getImageData round-trip via snapshot tiles during oil underlay paint and caches settled oil plans", () => {
    const created: ReturnType<typeof createFake2dCanvas>[] = [];
    vi.stubGlobal("document", {
      createElement: () => {
        const fake = createFake2dCanvas(320, 180);
        created.push(fake);
        return fake.canvas;
      },
    });
    const source = createFake2dCanvas(320, 180);
    const target = createFake2dCanvas(320, 180);
    const painter = new StudioLiveOilUnderlayPainter();
    painter.setProvider(() => ({ canvas: source.canvas, left: 0, top: 0, pixelRatio: 1 }));
    const carrier = {
      version: "oil-ribbon-carrier-v1" as const,
      sourceStationCount: 2,
      body: { points: [10, 10, 20, 10, 20, 20, 10, 20] },
      bodyOpacity: 0.9,
      bristleLanes: [],
      repeatedBodyStampCount: 0 as const,
    };
    const input = {
      carrier, stroke: "#0b9b6d", opacity: 0.9,
      points: [{ x: 15, y: 15 }, { x: 25, y: 15 }],
      radiusPx: 6, paddingRadiusPx: 8,
    };
    expect(painter.paint(target.context, input, "s1", createSurface(), null, true)).toBe(true);
    const [snapshot, scratch] = created;
    expect(created).toHaveLength(2);
    expect(scratch?.counts().getImageDataCalls).toBe(0);
    expect(snapshot?.counts().getImageDataCalls).toBe(1);
    expect(target.counts().putImageDataCalls).toBe(1);

    const settledRenderer = new StudioLiveRetainedMediaOverlayRenderer();
    const activeCanvas = createFake2dCanvas(320, 180);
    const settledCanvas = createFake2dCanvas(320, 180);
    settledRenderer.attach({ activeCanvas: activeCanvas.canvas, settledCanvas: settledCanvas.canvas });
    settledRenderer.setSurface(createSurface());
    const oilStroke: DrawEl = {
      id: "oil-cached", type: "draw", kind: "freehand", mode: "pen", brush: "oil",
      points: [10, 20, 30, 25, 50, 30], pressures: [0.6, 0.7, 0.6],
      stroke: "#c2410c", strokeWidth: 16, opacity: 0.9,
    };
    const planSpy = vi.spyOn(oilRibbon, "planStudioOilRibbonCarrier");
    expect(settledRenderer.begin(oilStroke).status).toBe("started");
    expect(settledRenderer.end(oilStroke).status).toBe("settled");
    planSpy.mockClear();
    expect(settledRenderer.showSettledPixels([oilStroke.id])).toBe(true);
    expect(settledRenderer.showSettledPixels([oilStroke.id])).toBe(true);
    expect(planSpy).toHaveBeenCalledTimes(1);
  });

  it("suppresses Konva layer hit-testing during active strokes and restores on pointerup, pointercancel, and blur", () => {
    const windowListeners = new Map<string, Set<EventListener>>();
    const windowTarget = {
      addEventListener: (type: string, listener: EventListener) => {
        const set = windowListeners.get(type) ?? new Set();
        set.add(listener);
        windowListeners.set(type, set);
      },
      removeEventListener: (type: string, listener: EventListener) => {
        windowListeners.get(type)?.delete(listener);
      },
    };
    const makeLayer = (initial: boolean) => {
      let enabled = initial;
      const getImageData1x1 = vi.fn();
      const layer: {
        getImageData1x1: ReturnType<typeof vi.fn>;
        listening(): boolean;
        listening(next: boolean): unknown;
        getIntersection(): object | null;
      } = {
        getImageData1x1,
        listening: ((next?: boolean): boolean | unknown => {
          if (typeof next === "boolean") {
            enabled = next;
            return layer;
          }
          return enabled;
        }) as { (): boolean; (next: boolean): unknown },
        getIntersection() {
          if (!enabled) return null;
          getImageData1x1();
          return {};
        },
      };
      return layer;
    };
    const bgLayer = makeLayer(true);
    const mainLayer = makeLayer(true);
    const staticLayer = makeLayer(false);
    const nativeLayer = { batchDraw: vi.fn() };
    const stage = {
      content: null,
      getLayers: () => [nativeLayer, bgLayer, mainLayer, staticLayer],
      queryIntersection: () => [bgLayer, mainLayer, staticLayer].find((l) => l.getIntersection()) ?? null,
    };

    const controller = new StudioDrawingPointerTransportController({ windowTarget, documentTarget: null });
    controller.updatePorts({
      getLastAuthoritativePointer: () => null,
      onAuthoritativeMove: () => undefined,
      onRawPreviewMove: () => undefined,
      onDiscard: () => controller.release(),
      onFinish: () => controller.release(),
    });
    const pointer = {
      pointerId: 7, pointerType: "pen", buttons: 1, button: 0, isPrimary: true,
      clientX: 10, clientY: 10, pressure: 0.5, tiltX: 0, tiltY: 0, twist: 0, timeStamp: 1,
    } as unknown as PointerEvent;
    const session = beginStudioStrokePointerSession(pointer)!;
    expect(session).not.toBeNull();

    for (const endKind of ["pointerup", "pointercancel", "blur"] as const) {
      expect(controller.start({ pointerEvent: pointer, session, stage }).started).toBe(true);
      expect(bgLayer.listening()).toBe(false);
      expect(mainLayer.listening()).toBe(false);
      expect(staticLayer.listening()).toBe(false);
      expect(stage.queryIntersection()).toBeNull();
      expect(bgLayer.getImageData1x1).not.toHaveBeenCalled();
      expect(mainLayer.getImageData1x1).not.toHaveBeenCalled();

      if (endKind === "blur") {
        for (const fn of windowListeners.get("blur") ?? []) fn({ type: "blur", target: windowTarget } as unknown as Event);
      } else {
        for (const fn of windowListeners.get(endKind) ?? []) fn({ type: endKind, pointerId: 7, pointerType: "pen" } as unknown as Event);
      }
      expect(bgLayer.listening()).toBe(true);
      expect(mainLayer.listening()).toBe(true);
      expect(staticLayer.listening()).toBe(false);
    }
    expect(stage.queryIntersection()).not.toBeNull();
    expect(bgLayer.getImageData1x1).toHaveBeenCalledTimes(1);
    expect(nativeLayer.batchDraw).not.toHaveBeenCalled();
  });

  it("pools the highlighter coverage canvas across 50 sequential strokes", () => {
    const created: HTMLCanvasElement[] = [];
    const originalCreate = globalThis.HTMLCanvasElement;
    class FakeCanvas {
      width = 320;
      height = 180;
      private readonly fake = createFake2dCanvas(320, 180);
      getContext() { return this.fake.context; }
    }
    vi.stubGlobal("HTMLCanvasElement", FakeCanvas);
    vi.stubGlobal("document", {
      createElement: () => {
        const canvas = new FakeCanvas() as unknown as HTMLCanvasElement;
        created.push(canvas);
        return canvas;
      },
    });
    try {
      const renderer = new StudioLiveRetainedMediaOverlayRenderer();
      renderer.attach({
        activeCanvas: new FakeCanvas() as unknown as HTMLCanvasElement,
        settledCanvas: new FakeCanvas() as unknown as HTMLCanvasElement,
      });
      renderer.setSurface(createSurface());
      for (let i = 0; i < 50; i += 1) {
        const base: DrawEl = {
          id: `hl-${i}`, type: "draw", kind: "freehand", mode: "pen", brush: "highlighter",
          points: [10, 20 + i, 80, 20 + i], pressures: [0.6, 0.6],
          stroke: "#facc15", strokeWidth: 16, opacity: 0.5,
        };
        expect(renderer.begin(base).status).toBe("started");
        expect(renderer.appendFrom({ ...base, points: [10, 20 + i, 80, 20 + i, 150, 20 + i], pressures: [0.6, 0.6, 0.6] }).status).toBe("appended");
        expect(renderer.end({ ...base, points: [10, 20 + i, 80, 20 + i, 150, 20 + i], pressures: [0.6, 0.6, 0.6] }).status).toBe("settled");
        renderer.releaseSettledPrefix(1);
      }
      expect(created.length).toBeLessThanOrEqual(2);
    } finally {
      vi.stubGlobal("HTMLCanvasElement", originalCreate);
    }
  });

  it("isolates InkWash washes by scope, hashes signatures without join(','), and grows geometrically", () => {
    const keyA = resolveStudioInkwashWashScopeKey({ canvasId: "canvas-a", documentId: "doc-1", layerId: "layer-1" });
    const keyB = resolveStudioInkwashWashScopeKey({ canvasId: "canvas-b", documentId: "doc-1", layerId: "layer-1" });
    expect(keyA).not.toBe(keyB);
    resetStudioInkwashWash(keyA);
    resetStudioInkwashWash(keyB);

    const washA = ensureStudioInkwashWash({ key: keyA, originX: 0, originY: 0, width: 64, height: 64, fieldScale: 4 });
    washA.session.fluid.pigment[0] = 0.8;
    const washB = ensureStudioInkwashWash({ key: keyB, originX: 0, originY: 0, width: 64, height: 64, fieldScale: 4 });
    expect(readStudioInkwashWashDocumentCell(washB, 0, 0)?.mobile[0]).toBe(0);
    expect(getStudioInkwashWash(keyA)?.session.fluid.pigment[0]).toBeCloseTo(0.8, 5);

    const grown1 = ensureStudioInkwashWash({ key: keyA, originX: 0, originY: 0, width: 80, height: 64, fieldScale: 4 });
    expect(grown1.session.fluid.width).toBe(256);
    expect(grown1.session.fluid.pigment[0]).toBeCloseTo(0.8, 5);
    const grown2 = ensureStudioInkwashWash({ key: keyA, originX: 0, originY: 0, width: 120, height: 64, fieldScale: 4 });
    expect(grown2.session).toBe(grown1.session);

    const joinSpy = vi.fn(() => { throw new Error("join(',') must not be called"); });
    const points = Object.assign([1.25, 2.5, 3.75, 4.125], { join: joinSpy });
    const el: DrawEl = {
      id: "iw-1", type: "draw", kind: "freehand", mode: "pen", brush: "inkwash-pen",
      points, pressures: [0.5, 0.7], stroke: "#111111", strokeWidth: 8, opacity: 1,
    };
    const sig1 = studioInkwashStrokeSignature(el);
    expect(joinSpy).not.toHaveBeenCalled();
    expect(studioInkwashStrokeSignature({ ...el, points: [1.25, 2.5, 3.75, 4.126] })).not.toBe(sig1);
    expect(studioInkwashStrokeSignature({ ...el, pressures: [0.5, 0.701] })).not.toBe(sig1);
    resetStudioInkwashWash(keyA);
    resetStudioInkwashWash(keyB);
  });

  it("batches only pixel-exact opaque rectangles and preserves local Canvas rasterization for other marks", () => {
    const disjointOpaque: BrushStudioV6MaterialMark[] = Array.from({ length: 128 }, (_, i) => ({
      kind: "bristle", shape: "rect",
      x: i * 20, y: 10, radiusX: 4, radiusY: 2, angle: 0,
      opacity: 1, color: "#1d4ed8", secondaryMix: 0, height: 0.5,
    }));
    const ctx1 = createFake2dCanvas();
    renderBrushStudioV6MaterialMarks(ctx1.context, disjointOpaque);
    expect(ctx1.counts().fillCalls).toBe(1);
    expect(ctx1.counts().saveCalls).toBe(1);
    expect(ctx1.counts().restoreCalls).toBe(1);

    const overlappingTranslucent: BrushStudioV6MaterialMark[] = [
      { kind: "wet", shape: "ellipse", x: 10, y: 10, radiusX: 8, radiusY: 8, angle: 0, opacity: 0.5, color: "#1d4ed8", secondaryMix: 0, height: 0 },
      { kind: "wet", shape: "ellipse", x: 14, y: 10, radiusX: 8, radiusY: 8, angle: 0, opacity: 0.5, color: "#1d4ed8", secondaryMix: 0, height: 0 },
    ];
    const ctx2 = createFake2dCanvas();
    renderBrushStudioV6MaterialMarks(ctx2.context, overlappingTranslucent);
    expect(ctx2.counts().fillCalls).toBe(2);
    expect(ctx2.counts().fillAlphas).toEqual([0.5, 0.5]);

    // Same old quantized alpha bucket, but distinct exact coverage and local transforms.
    const exact = createFake2dCanvas();
    renderBrushStudioV6MaterialMarks(exact.context, [
      { ...overlappingTranslucent[0]!, x: 10, angle: 0.3, opacity: 0.5001 },
      { ...overlappingTranslucent[1]!, x: 80, angle: 0.5, opacity: 0.5002 },
    ]);
    expect(exact.counts().fillAlphas).toEqual([0.5001, 0.5002]);
    expect(exact.context.translate).toHaveBeenNthCalledWith(1, 10, 10);
    expect(exact.context.translate).toHaveBeenNthCalledWith(2, 80, 10);
    expect(exact.context.rotate).toHaveBeenNthCalledWith(1, 0.3);
    expect(exact.context.rotate).toHaveBeenNthCalledWith(2, 0.5);
    expect(exact.context.ellipse).toHaveBeenNthCalledWith(1, 0, 0, 8, 8, 0, 0, Math.PI * 2);
    expect(exact.context.ellipse).toHaveBeenNthCalledWith(2, 0, 0, 8, 8, 0, 0, Math.PI * 2);

    const overlappingRects = createFake2dCanvas();
    renderBrushStudioV6MaterialMarks(overlappingRects.context, [
      disjointOpaque[0]!, { ...disjointOpaque[0]!, x: 2 },
    ]);
    expect(overlappingRects.counts().fillCalls).toBe(2);

    const program = createBrushStudioV6Program("oil-hair-mixer");
    const brush = createBrushStudioV6ProductBrush(program);
    const cache = new StudioMaterialBrushRenderCache();
    const ctx3 = createFake2dCanvas();
    for (let i = 0; i < 6; i += 1) {
      const el: StudioMaterialBrushElement = {
        points: [10, 10 + i * 20, 120, 12 + i * 20, 220, 10 + i * 20],
        pressures: [0.7, 0.8, 0.6], stroke: brush.color, strokeWidth: 32,
        opacity: 0.9, brushEnginePrograms: brush.enginePrograms!,
      };
      cache.render(ctx3.context, el);
    }
    expect(cache.statistics().entries).toBe(6);
    expect(cache.statistics().retainedMarks).toBeLessThanOrEqual(STUDIO_MATERIAL_BRUSH_CACHE_MARK_BUDGET);
    expect(cache.retainedByteCount()).toBeLessThanOrEqual(STUDIO_MATERIAL_BRUSH_CACHE_BYTE_BUDGET);
  });

  it("wraps putImageData payloads in native ImageData, restores scratch _context, and skips upfront snapshot blit", () => {
    class StrictImageData {
      constructor(
        public readonly data: Uint8ClampedArray,
        public readonly width: number,
        public readonly height: number,
      ) {}
    }
    const created: ReturnType<typeof createFake2dCanvas>[] = [];
    vi.stubGlobal("ImageData", StrictImageData);
    vi.stubGlobal("document", {
      createElement: () => {
        const fake = createFake2dCanvas(320, 180);
        fake.context.putImageData = vi.fn((img: unknown) => {
          if (!(img instanceof StrictImageData)) throw new TypeError("Failed to execute putImageData: parameter 1 is not of type ImageData");
        }) as unknown as CanvasRenderingContext2D["putImageData"];
        created.push(fake);
        return fake.canvas;
      },
    });
    const source = createFake2dCanvas(320, 180);
    const target = createFake2dCanvas(320, 180);
    let targetPutCount = 0;
    target.context.putImageData = vi.fn((img: unknown) => {
      if (!(img instanceof StrictImageData)) throw new TypeError("target putImageData requires native ImageData");
      targetPutCount += 1;
    }) as unknown as CanvasRenderingContext2D["putImageData"];
    const painter = new StudioLiveOilUnderlayPainter();
    painter.setProvider(() => ({ canvas: source.canvas, left: 0, top: 0, pixelRatio: 1 }));
    const carrier = {
      version: "oil-ribbon-carrier-v1" as const,
      sourceStationCount: 2,
      body: { points: [10, 10, 20, 10, 20, 20, 10, 20] },
      bodyOpacity: 0.9,
      bristleLanes: [],
      repeatedBodyStampCount: 0 as const,
    };
    const input = {
      carrier, stroke: "#0b9b6d", opacity: 0.9,
      points: [{ x: 15, y: 15 }, { x: 25, y: 15 }],
      radiusPx: 6, paddingRadiusPx: 8,
    };
    expect(painter.paint(target.context, input, "strict-imgdata", createSurface(), null, true)).toBe(true);
    expect(targetPutCount).toBe(1);
    const scratchCtx = created[1]!.context as unknown as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(scratchCtx, "_context")).toBe(false);
    expect(created[1]!.context.drawImage).not.toHaveBeenCalled();
  });

  it("calls batchDraw when hitCanvas collapsed mid-stroke and rolls back listening on mid-loop throw", () => {
    const windowListeners = new Map<string, Set<EventListener>>();
    const windowTarget = {
      addEventListener: (type: string, listener: EventListener) => {
        const set = windowListeners.get(type) ?? new Set();
        set.add(listener);
        windowListeners.set(type, set);
      },
      removeEventListener: (type: string, listener: EventListener) => {
        windowListeners.get(type)?.delete(listener);
      },
    };
    let firstListening = true;
    let firstHitWidth = 0;
    const firstBatchDraw = vi.fn();
    const firstLayer = {
      listening: ((next?: boolean): boolean | unknown => {
        if (typeof next === "boolean") {
          firstListening = next;
          return firstLayer;
        }
        return firstListening;
      }) as { (): boolean; (next: boolean): unknown },
      getHitCanvas: () => ({ width: firstHitWidth, height: firstHitWidth }),
      batchDraw: firstBatchDraw,
    };
    const controller = new StudioDrawingPointerTransportController({ windowTarget, documentTarget: null });
    controller.updatePorts({
      getLastAuthoritativePointer: () => null,
      onAuthoritativeMove: () => undefined,
      onRawPreviewMove: () => undefined,
      onDiscard: () => controller.release(),
      onFinish: () => controller.release(),
    });
    const pointer = {
      pointerId: 9, pointerType: "pen", buttons: 1, button: 0, isPrimary: true,
      clientX: 10, clientY: 10, pressure: 0.5, tiltX: 0, tiltY: 0, twist: 0, timeStamp: 1,
    } as unknown as PointerEvent;
    const session = beginStudioStrokePointerSession(pointer)!;
    // 중간 오류 발생 시 이미 끈 앞선 레이어가 즉시 원상 복구돼야 한다.
    const throwingLayer = {
      listening: (() => { throw new Error("layer detached"); }) as { (): boolean; (next: boolean): unknown },
    };
    expect(controller.start({ pointerEvent: pointer, session, stage: { content: null, getLayers: () => [firstLayer, throwingLayer] } }).started).toBe(true);
    expect(firstListening).toBe(true);
    controller.release();

    firstHitWidth = 0;
    firstBatchDraw.mockClear();
    expect(controller.start({ pointerEvent: pointer, session, stage: { content: null, getLayers: () => [firstLayer] } }).started).toBe(true);
    expect(firstListening).toBe(false);
    controller.release();
    expect(firstListening).toBe(true);
    expect(firstBatchDraw).toHaveBeenCalledTimes(1);
  });

  it("invalidates cached underlay on transformRevision, documentScale, flipX, and guideRevision changes", () => {
    const surface = createSurface();
    const nativeCanvas = { width: 320, height: 180 };
    const docDraw = vi.fn();
    const trailingLayer = {
      getCanvas: () => ({ getPixelRatio: () => 2, _canvas: nativeCanvas }),
      getChildren: () => [
        { hasName: (n: string) => n === STUDIO_KONVA_DOCUMENT_SHADOW_NAME, drawScene: docDraw, isVisible: () => true },
        { hasName: () => false, drawScene: vi.fn(), isVisible: () => true, getClassName: () => "Shape" },
      ],
    } as unknown as Layer;
    const cache = createStudioLiveOilUnderlaySnapshotCache();
    const rev = [{ id: "same-ref" }];
    captureStudioLiveOilUnderlay(trailingLayer, false, 0, 0, surface, cache, rev, 1, "g1");
    expect(docDraw).toHaveBeenCalledTimes(1);
    captureStudioLiveOilUnderlay(trailingLayer, false, 0, 0, surface, cache, rev, 1, "g1");
    expect(docDraw).toHaveBeenCalledTimes(1);
    captureStudioLiveOilUnderlay(trailingLayer, false, 0, 0, surface, cache, rev, 2, "g1");
    expect(docDraw).toHaveBeenCalledTimes(2);
    captureStudioLiveOilUnderlay(trailingLayer, false, 0, 0, { ...surface, documentScale: 1.5 }, cache, rev, 2, "g1");
    expect(docDraw).toHaveBeenCalledTimes(3);
    captureStudioLiveOilUnderlay(trailingLayer, false, 0, 0, { ...surface, documentScale: 1.5, flipX: true }, cache, rev, 2, "g1");
    expect(docDraw).toHaveBeenCalledTimes(4);
    captureStudioLiveOilUnderlay(trailingLayer, false, 0, 0, { ...surface, documentScale: 1.5, flipX: true }, cache, rev, 2, "g2");
    expect(docDraw).toHaveBeenCalledTimes(5);
    releaseStudioLiveOilUnderlaySnapshotCache(cache);
  });

  it("closes ring paths, isolates opaque vs translucent batches, and treats rgba colors as translucent", () => {
    const ringMarks: BrushStudioV6MaterialMark[] = [
      { kind: "ink", shape: "ring", x: 10, y: 10, radiusX: 5, radiusY: 5, angle: 0, opacity: 1, color: "#000000", secondaryMix: 0, height: 0 },
    ];
    const ringCtx = createFake2dCanvas();
    renderBrushStudioV6MaterialMarks(ringCtx.context, ringMarks);
    expect(ringCtx.context.closePath).toHaveBeenCalledTimes(1);
    expect(ringCtx.counts().strokeCalls).toBe(1);

    const mixedAlphaColor: BrushStudioV6MaterialMark[] = [
      { kind: "wet", shape: "ellipse", x: 10, y: 10, radiusX: 8, radiusY: 8, angle: 0, opacity: 1, color: "rgba(29, 78, 216, 0.5)", secondaryMix: 0, height: 0 },
      { kind: "wet", shape: "ellipse", x: 12, y: 10, radiusX: 8, radiusY: 8, angle: 0, opacity: 1, color: "rgba(29, 78, 216, 0.5)", secondaryMix: 0, height: 0 },
    ];
    const mixedCtx = createFake2dCanvas();
    renderBrushStudioV6MaterialMarks(mixedCtx.context, mixedAlphaColor);
    expect(mixedCtx.counts().fillCalls).toBe(2);

    const opaqueThenTranslucent: BrushStudioV6MaterialMark[] = [
      { kind: "ink", shape: "ellipse", x: 10, y: 10, radiusX: 4, radiusY: 4, angle: 0, opacity: 1, color: "#1d4ed8", secondaryMix: 0, height: 0 },
      { kind: "ink", shape: "ellipse", x: 80, y: 10, radiusX: 4, radiusY: 4, angle: 0, opacity: 0.5, color: "#1d4ed8", secondaryMix: 0, height: 0 },
    ];
    const splitCtx = createFake2dCanvas();
    renderBrushStudioV6MaterialMarks(splitCtx.context, opaqueThenTranslucent);
    expect(splitCtx.counts().fillCalls).toBe(2);
  });

  it("resets highlighter coverage state across mid-stroke surface replay (pan/zoom/flip)", () => {
    const originalCreate = globalThis.HTMLCanvasElement;
    const fakes: ReturnType<typeof createFake2dCanvas>[] = [];
    class FakeCanvas {
      width = 320;
      height = 180;
      private readonly fake = createFake2dCanvas(320, 180);
      constructor() { fakes.push(this.fake); }
      getContext() { return this.fake.context; }
    }
    vi.stubGlobal("HTMLCanvasElement", FakeCanvas);
    vi.stubGlobal("document", { createElement: () => new FakeCanvas() as unknown as HTMLCanvasElement });
    try {
      const renderer = new StudioLiveRetainedMediaOverlayRenderer();
      const activeCanvas = new FakeCanvas() as unknown as HTMLCanvasElement;
      const settledCanvas = new FakeCanvas() as unknown as HTMLCanvasElement;
      renderer.attach({ activeCanvas, settledCanvas });
      renderer.setSurface(createSurface());
      const base: DrawEl = {
        id: "hl-replay", type: "draw", kind: "freehand", mode: "pen", brush: "highlighter",
        points: [10, 20, 80, 20], pressures: [0.6, 0.6],
        stroke: "#facc15", strokeWidth: 16, opacity: 0.5,
      };
      expect(renderer.begin(base).status).toBe("started");
      const covFake = fakes[2]!;
      const clearsBefore = covFake.counts().clearRectCalls;
      renderer.setSurface({ ...createSurface(), left: 24, flipX: true });
      expect(covFake.counts().clearRectCalls).toBeGreaterThan(clearsBefore);
      expect(renderer.appendFrom({ ...base, points: [10, 20, 80, 20, 140, 20], pressures: [0.6, 0.6, 0.6] }).status).toBe("appended");
      expect(renderer.end({ ...base, points: [10, 20, 80, 20, 140, 20], pressures: [0.6, 0.6, 0.6] }).status).toBe("settled");
    } finally {
      vi.stubGlobal("HTMLCanvasElement", originalCreate);
    }
  });
});
