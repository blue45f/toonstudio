import { afterEach, describe, expect, it, vi } from "vitest";

import { mark, RecordingDestination } from "../__fixtures__/studio-brush-coverage.test-fixture";
import {
  applyStudioTactileReliefToImageData,
  applyStudioTactileReliefToTileContext,
  resetStudioTactileReliefRuntimeForTests,
  setStudioTactileReliefMode,
} from "./studio-tactile-physical-relief-runtime";
import {
  applyVividWatercolorEdgeToContext2d,
  applyVividWatercolorEdgeToImageData,
  STUDIO_PHYSICAL_MEDIA_RUNTIME_KEY,
  type StudioPhysicalMediaBridgeRuntimeApi,
} from "./studio-watercolor-and-bristle-enhancements";
import {
  clearStudioDynamicCoverageCommittedCache,
  disposeStudioDynamicCoverageCommittedCache,
  renderStudioDynamicBrushCoverage,
  type StudioCoverageSurface,
} from "../studio-dynamic-brush-coverage-renderer";
import {
  acquireTileCanvas,
  getTileCanvasPoolStats,
  isPooledTileCanvas,
  releaseTileCanvas,
  resetTileCanvasPoolStatsForTests,
  STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_BYTES,
  STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_TILES,
  trimTileCanvasPool,
} from "./studio-dynamic-brush-tile-pool";

interface MockContextRecord {
  contextOptions: CanvasRenderingContext2DSettings | undefined;
  clearCalls: number;
  setTransformCalls: number;
  getImageDataCalls: number;
  putImageDataCalls: number;
  globalAlpha: number;
  globalCompositeOperation: GlobalCompositeOperation;
  pixels: Uint8ClampedArray;
}

interface MockCanvasHandle {
  canvas: HTMLCanvasElement;
  record: MockContextRecord;
}

function createFakeImageData(width: number, height: number, pixels: Uint8ClampedArray): ImageData {
  return { width, height, colorSpace: "srgb", data: pixels } as ImageData;
}

function createMockCanvas(width = 1, height = 1, seedPixels?: Uint8ClampedArray): MockCanvasHandle {
  const state = { width, height };
  const record: MockContextRecord = {
    contextOptions: undefined,
    clearCalls: 0,
    setTransformCalls: 0,
    getImageDataCalls: 0,
    putImageDataCalls: 0,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    pixels: seedPixels ? new Uint8ClampedArray(seedPixels) : new Uint8ClampedArray(Math.max(1, width * height * 4)),
  };

  const context = {
    get globalAlpha() { return record.globalAlpha; },
    set globalAlpha(value: number) { record.globalAlpha = value; },
    get globalCompositeOperation() { return record.globalCompositeOperation; },
    set globalCompositeOperation(value: GlobalCompositeOperation) { record.globalCompositeOperation = value; },
    fillStyle: "#000000",
    setTransform: () => { record.setTransformCalls += 1; },
    clearRect: () => { record.clearCalls += 1; },
    save: () => undefined,
    restore: () => undefined,
    translate: () => undefined,
    rotate: () => undefined,
    scale: () => undefined,
    beginPath: () => undefined,
    arc: () => undefined,
    fill: () => undefined,
    fillRect: () => undefined,
    drawImage: () => undefined,
    getImageData: (_sx: number, _sy: number, sw: number, sh: number) => {
      record.getImageDataCalls += 1;
      if (record.pixels.length !== sw * sh * 4) record.pixels = new Uint8ClampedArray(sw * sh * 4);
      return createFakeImageData(sw, sh, new Uint8ClampedArray(record.pixels));
    },
    putImageData: (img: ImageData) => {
      record.putImageDataCalls += 1;
      record.pixels = new Uint8ClampedArray(img.data);
    },
  };

  const canvas = {
    get width() { return state.width; },
    set width(value: number) { state.width = value; },
    get height() { return state.height; },
    set height(value: number) { state.height = value; },
    getContext: (kind: "2d", options?: CanvasRenderingContext2DSettings) => {
      if (kind !== "2d") return null;
      if (record.contextOptions === undefined) record.contextOptions = options;
      return context as unknown as CanvasRenderingContext2D;
    },
  } as unknown as HTMLCanvasElement;

  return { canvas, record };
}

function buildSeededTileRgba(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 16; y < height - 16; y += 1) {
    for (let x = 16; x < width - 16; x += 1) {
      const dist = Math.hypot(x - width / 2, y - height / 2);
      if (dist > width * 0.34) continue;
      const off = (y * width + x) * 4;
      const falloff = Math.max(0.1, 1 - dist / (width * 0.38));
      data[off] = 44 + ((x * 7) % 35);
      data[off + 1] = 118 + ((y * 5) % 40);
      data[off + 2] = 204;
      data[off + 3] = Math.round(215 * falloff);
    }
  }
  return data;
}

const savedOffscreen = Object.getOwnPropertyDescriptor(globalThis, "OffscreenCanvas");
const savedDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
const savedRuntime = (globalThis as Record<PropertyKey, unknown>)[STUDIO_PHYSICAL_MEDIA_RUNTIME_KEY];

function installMockDocument(created: MockCanvasHandle[]): void {
  Object.defineProperty(globalThis, "OffscreenCanvas", { value: undefined, configurable: true, writable: true });
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    writable: true,
    value: {
      createElement: (tag: string) => {
        if (tag !== "canvas") throw new Error(`unexpected tag: ${tag}`);
        const handle = createMockCanvas(1, 1);
        created.push(handle);
        return handle.canvas;
      },
    },
  });
}

afterEach(() => {
  clearStudioDynamicCoverageCommittedCache();
  resetStudioTactileReliefRuntimeForTests();
  resetTileCanvasPoolStatsForTests();
  if (savedOffscreen) Object.defineProperty(globalThis, "OffscreenCanvas", savedOffscreen);
  else delete (globalThis as Record<PropertyKey, unknown>).OffscreenCanvas;
  if (savedDocument) Object.defineProperty(globalThis, "document", savedDocument);
  else delete (globalThis as Record<PropertyKey, unknown>).document;
  if (savedRuntime === undefined) delete (globalThis as Record<PropertyKey, unknown>)[STUDIO_PHYSICAL_MEDIA_RUNTIME_KEY];
  else (globalThis as Record<PropertyKey, unknown>)[STUDIO_PHYSICAL_MEDIA_RUNTIME_KEY] = savedRuntime;
});

describe("studio-dynamic-brush-tile-pool", () => {
  it("260×260 타일을 willReadFrequently: true로 생성하고 재사용 시 clearRect와 크기 유지를 보장한다", () => {
    const created: MockCanvasHandle[] = [];
    installMockDocument(created);

    const first = acquireTileCanvas(260, 260, { willReadFrequently: true });
    expect(first).not.toBeNull();
    expect(created).toHaveLength(1);
    expect(isPooledTileCanvas(first!)).toBe(true);
    expect(created[0]!.record.contextOptions).toEqual({ alpha: true, willReadFrequently: true });

    created[0]!.record.globalAlpha = 0.3;
    created[0]!.record.globalCompositeOperation = "multiply";
    expect(releaseTileCanvas(first)).toBe(true);
    expect(first!.width).toBe(260);
    expect(first!.height).toBe(260);
    expect(created[0]!.record.clearCalls).toBe(1);
    expect(created[0]!.record.setTransformCalls).toBe(1);
    expect(created[0]!.record.globalAlpha).toBe(1);
    expect(created[0]!.record.globalCompositeOperation).toBe("source-over");

    // 중복 반납은 풀 카운트를 중복 증가시키지 않는다.
    expect(releaseTileCanvas(first)).toBe(true);
    expect(getTileCanvasPoolStats()).toMatchObject({ pooledTiles: 1, pooledBytes: 260 * 260 * 4 });

    const second = acquireTileCanvas(260, 260, { willReadFrequently: true });
    expect(second).toBe(first);
    expect(created).toHaveLength(1);

    // readback 옵션이 다른 버킷과는 섞이지 않는다.
    const noReadback = acquireTileCanvas(260, 260, { willReadFrequently: false });
    expect(noReadback).not.toBe(first);
    expect(created[1]!.record.contextOptions).toEqual({ alpha: true });

    expect(releaseTileCanvas(second)).toBe(true);
    expect(releaseTileCanvas(noReadback)).toBe(true);
    expect(getTileCanvasPoolStats()).toMatchObject({
      pooledTiles: 2,
      bucketCount: 2,
      acquiredCount: 3,
      reusedCount: 1,
      createdCount: 2,
    });
  });

  it("외부 캔버스와 크기 변경 캔버스는 풀에 넣지 않고 1×1로 파기한다", () => {
    const created: MockCanvasHandle[] = [];
    installMockDocument(created);

    const external = createMockCanvas(260, 260);
    expect(releaseTileCanvas(external.canvas)).toBe(false);
    expect(external.canvas.width).toBe(1);
    expect(external.canvas.height).toBe(1);
    expect(getTileCanvasPoolStats().pooledTiles).toBe(0);

    const resized = acquireTileCanvas(260, 260, { willReadFrequently: true })!;
    resized.width = 128;
    expect(releaseTileCanvas(resized)).toBe(false);
    expect(resized.width).toBe(1);
    expect(resized.height).toBe(1);
    expect(getTileCanvasPoolStats().discardedCount).toBe(1);
  });

  it("최대 타일 수(32장) 및 바이트 상한(16 MiB) 초과분을 파기하고 trimTileCanvasPool()로 비운다", () => {
    const created: MockCanvasHandle[] = [];
    installMockDocument(created);

    const tiles = Array.from({ length: STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_TILES + 4 }, () =>
      acquireTileCanvas(260, 260, { willReadFrequently: true })!,
    );
    const releasedResults = tiles.map((tile) => releaseTileCanvas(tile));
    expect(releasedResults.slice(0, 32).every(Boolean)).toBe(true);
    expect(releasedResults.slice(32).every((ok) => !ok)).toBe(true);
    expect(getTileCanvasPoolStats().pooledTiles).toBe(32);
    expect(tiles.slice(32).every((tile) => tile.width === 1 && tile.height === 1)).toBe(true);

    expect(trimTileCanvasPool(2)).toBe(30);
    expect(getTileCanvasPoolStats().pooledTiles).toBe(2);
    expect(trimTileCanvasPool()).toBe(2);
    expect(getTileCanvasPoolStats().pooledTiles).toBe(0);
    expect(tiles.every((tile) => tile.width === 1 && tile.height === 1)).toBe(true);

    // 1024×1024 RGBA = 4 MiB → 5번째 타일은 16 MiB 바이트 상한을 초과한다.
    const bigTiles = Array.from({ length: 5 }, () =>
      acquireTileCanvas(1024, 1024, { willReadFrequently: true })!,
    );
    const bigResults = bigTiles.map((tile) => releaseTileCanvas(tile));
    expect(bigResults).toEqual([true, true, true, true, false]);
    expect(getTileCanvasPoolStats().pooledBytes).toBe(STUDIO_TILE_CANVAS_POOL_DEFAULT_MAX_BYTES);
    expect(bigTiles[4]!.width).toBe(1);
    expect(bigTiles[4]!.height).toBe(1);
  });

  it("disposeStudioDynamicCoverageCommittedCache()가 활성 드래프트 후 풀에 남은 타일까지 정리한다", () => {
    const created: MockCanvasHandle[] = [];
    installMockDocument(created);

    const result = renderStudioDynamicBrushCoverage(
      new RecordingDestination(),
      [mark({ x: 30, y: 30, radiusX: 14, radiusY: 14, alpha: 0.9 })],
      { activeDraft: true, opacity: 1, brushId: "watercolor" },
    );
    expect(result.status).toBe("rendered");
    expect(created).toHaveLength(1);
    expect(getTileCanvasPoolStats().pooledTiles).toBe(1);
    expect(created[0]!.canvas.width).toBe(260);

    disposeStudioDynamicCoverageCommittedCache();
    expect(getTileCanvasPoolStats().pooledTiles).toBe(0);
    expect(created[0]!.canvas.width).toBe(1);
    expect(created[0]!.canvas.height).toBe(1);
  });

  it.each(["missing-context", "render-throws"] as const)("준비 중인 타일 실패(%s)도 즉시 해제하고 대상 픽셀을 변경하지 않는다", (failure) => {
    const handle = createMockCanvas(260, 260);
    if (failure === "missing-context") {
      vi.spyOn(handle.canvas, "getContext").mockReturnValue(null);
    } else {
      const context = handle.canvas.getContext("2d")!;
      vi.spyOn(context, "setTransform").mockImplementation(() => { throw new Error("tile rendering failed"); });
    }
    const destination = new RecordingDestination();
    const factory = (_w: number, _h: number): StudioCoverageSurface => handle.canvas;
    expect(renderStudioDynamicBrushCoverage(
      destination,
      [mark({ x: 30, y: 30, radiusX: 14, radiusY: 14, alpha: 0.9 })],
      { activeDraft: true, opacity: 1, surfaceFactory: factory },
    )).toEqual({ status: "unavailable", reason: "surface-render-failed" });
    expect(destination.draws).toHaveLength(0);
    expect(destination.globalAlpha).toBe(0.8);
    expect(handle.canvas.width).toBe(1);
    expect(handle.canvas.height).toBe(1);
  });

  it("ImageData 인플레이스 후처리와 단일 readback 통합 경로가 기존 3연속 패스와 픽셀 단위로 동일하다", () => {
    const [width, height] = [260, 260];
    const seed = buildSeededTileRgba(width, height);
    setStudioTactileReliefMode("vivid");

    const fakeRuntime: StudioPhysicalMediaBridgeRuntimeApi = {
      mixColorsKubelkaMunk: (a) => a,
      evaluatePhysicalMediaDabModulation: () => ({ alphaMultiplier: 1 }),
      resolveRecommendedPhysicalMediaProfile: (brushId) => ({
        brushId, tipId: "round", paperPreset: "cold-press",
        enableKubelkaMunkMix: true, enableImpasto: false, enableWetSoak: true,
      }),
      applyPhysicalMediaTileToContext2d: (ctx) => {
        const readable = ctx as { getImageData(x: number, y: number, w: number, h: number): ImageData; putImageData(img: ImageData, x: number, y: number): void };
        const img = readable.getImageData(0, 0, width, height);
        let changed = 0;
        for (let i = 0; i < img.data.length; i += 4) {
          if (img.data[i + 3]! === 0) continue;
          img.data[i] = Math.min(255, img.data[i]! + 9);
          img.data[i + 1] = Math.max(0, img.data[i + 1]! - 5);
          changed += 1;
        }
        if (changed > 0) readable.putImageData(img, 0, 0);
        return { changed };
      },
    };
    (globalThis as Record<PropertyKey, unknown>)[STUDIO_PHYSICAL_MEDIA_RUNTIME_KEY] = fakeRuntime;

    // 1) 기존 다중 캔버스 래퍼 순차 실행(3회 getImageData / 3회 putImageData).
    const legacyHandle = createMockCanvas(width, height, seed);
    const legacyCtx = legacyHandle.canvas.getContext("2d", { alpha: true, willReadFrequently: true })!;
    expect(applyStudioTactileReliefToTileContext(legacyCtx, {
      width, height, brushIdOrFamily: "watercolor", worldOriginX: -1, worldOriginY: -1, worldScale: 2,
    })).toBe(true);
    fakeRuntime.applyPhysicalMediaTileToContext2d(legacyCtx, { width, height, brushId: "watercolor", worldOriginX: -1, worldOriginY: -1 });
    expect(applyVividWatercolorEdgeToContext2d(legacyCtx, width, height, 0.78)).toBeGreaterThan(0);
    expect(legacyHandle.record.getImageDataCalls).toBe(3);
    expect(legacyHandle.record.putImageDataCalls).toBe(3);

    // 2) 단일 ImageData 버퍼 직접 적용이 기존 래퍼 결과와 100% 동일해야 한다.
    const directImg = createFakeImageData(width, height, new Uint8ClampedArray(seed));
    expect(applyStudioTactileReliefToImageData(directImg, {
      width, height, brushIdOrFamily: "watercolor", worldOriginX: -1, worldOriginY: -1, worldScale: 2,
    })).toBe(true);
    const adapter = { getImageData: () => directImg, putImageData: (next: ImageData) => { if (next !== directImg) directImg.data.set(next.data); } };
    fakeRuntime.applyPhysicalMediaTileToContext2d(adapter, { width, height, brushId: "watercolor", worldOriginX: -1, worldOriginY: -1 });
    expect(applyVividWatercolorEdgeToImageData(directImg, 0.78)).toBeGreaterThan(0);
    expect(Buffer.compare(Buffer.from(directImg.data), Buffer.from(legacyHandle.record.pixels))).toBe(0);

    // 3) renderStudioDynamicBrushCoverage 통합 경로는 타일당 getImageData 1회 / putImageData 1회만 호출하고 결과 픽셀이 동일해야 한다.
    const integratedHandle = createMockCanvas(width, height, seed);
    let capturedOptions: CanvasRenderingContext2DSettings | undefined;
    const factory = (w: number, h: number): StudioCoverageSurface => ({
      width: w, height: h,
      getContext: (kind: "2d", opts?: CanvasRenderingContext2DSettings) => {
        capturedOptions = opts;
        const ctx = integratedHandle.canvas.getContext(kind, opts);
        if (ctx) vi.spyOn(ctx, "clearRect").mockImplementation(() => undefined);
        return ctx;
      },
    } as unknown as StudioCoverageSurface);
    const rendered = renderStudioDynamicBrushCoverage(
      new RecordingDestination(),
      [mark({ x: 64, y: 64, radiusX: 10, radiusY: 10, alpha: 0.5 })],
      { activeDraft: true, opacity: 1, brushId: "watercolor", enablePhysicalMedia: true, surfaceFactory: factory },
    );
    expect(rendered.status).toBe("rendered");
    expect(capturedOptions).toEqual({ alpha: true, willReadFrequently: true });
    expect(integratedHandle.record.contextOptions).toEqual({ alpha: true, willReadFrequently: true });
    expect(integratedHandle.record.getImageDataCalls).toBe(1);
    expect(integratedHandle.record.putImageDataCalls).toBe(1);
    expect(Buffer.compare(Buffer.from(integratedHandle.record.pixels), Buffer.from(legacyHandle.record.pixels))).toBe(0);
  });

  it("후처리가 불필요한 브러시는 readback 없이 { alpha: true }만 요청하고 가변 배열 NaN은 계속 차단한다", () => {
    const handle = createMockCanvas(260, 260);
    const factory = (w: number, h: number): StudioCoverageSurface => ({
      width: w, height: h,
      getContext: (kind: "2d", opts?: CanvasRenderingContext2DSettings) => handle.canvas.getContext(kind, opts),
    } as unknown as StudioCoverageSurface);
    const mutableMark = mark({ x: 20, y: 20 });
    const mutableMarks = [mutableMark];
    expect(renderStudioDynamicBrushCoverage(
      new RecordingDestination(), mutableMarks,
      { activeDraft: false, opacity: 1, brushId: "gpen", surfaceFactory: factory, committedCacheKey: "gpen-no-readback" },
    ).status).toBe("rendered");
    expect(handle.record.contextOptions).toEqual({ alpha: true });
    expect(handle.record.getImageDataCalls).toBe(0);
    expect(handle.record.putImageDataCalls).toBe(0);

    (mutableMark as { x: number }).x = Number.NaN;
    expect(renderStudioDynamicBrushCoverage(
      new RecordingDestination(), mutableMarks,
      { activeDraft: false, opacity: 1, brushId: "gpen", surfaceFactory: factory, committedCacheKey: "gpen-no-readback" },
    )).toEqual({ status: "rejected", reason: "invalid-mark" });

    // 깊이 동결된 불변 배열은 반복 호출 시 동일 결과를 유지한다.
    const frozenMarks = Object.freeze([Object.freeze(mark({ x: 24, y: 24 }))]);
    expect(renderStudioDynamicBrushCoverage(
      new RecordingDestination(), frozenMarks,
      { activeDraft: true, opacity: 1, surfaceFactory: factory },
    ).status).toBe("rendered");
    expect(renderStudioDynamicBrushCoverage(
      new RecordingDestination(), frozenMarks,
      { activeDraft: true, opacity: 1, surfaceFactory: factory },
    ).status).toBe("rendered");
  });
});
