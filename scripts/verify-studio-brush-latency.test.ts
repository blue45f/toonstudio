import { readFileSync } from "node:fs";
import { performance as nodePerformance } from "node:perf_hooks";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  armInputProbe,
  armSettleProbe,
  expectedStudioBrushLatencyPreviewFailure,
  isNonFallbackStudioBrushGpuAdapter,
  studioBrushCompetitiveLongStrokeRequested,
} from "./verify-studio-brush-latency.mts";

import type { StudioBrushDiagnosticInputSample } from "./lib/studio-brush-first-contact-diagnostics";
import type { Page } from "playwright";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, "__studioBrushLatencyProbe");
  Reflect.deleteProperty(globalThis, "__studioBrushSettleProbe");
});

describe("brush latency probes with reclaimed canvas layers", () => {
  it("기존 callback의 입력·관측 시각과 실제 픽셀 읽기 횟수만 진단에 보존한다", async () => {
    let onInput: (() => void) | undefined;
    const callbacks: FrameRequestCallback[] = [];
    let reads = 0;
    const context = { clearRect: vi.fn(), drawImage: vi.fn(), getImageData: () => ({
      data: new Uint8ClampedArray(++reads >= 3 ? [32, 0, 0, 255, 32, 0, 0, 255] : [0, 0, 0, 255, 0, 0, 0, 255]),
    }) };
    const root = { querySelectorAll: () => [],
      addEventListener: (_name: string, listener: () => void) => { onInput = listener; }, removeEventListener: vi.fn() };
    vi.stubGlobal("document", { querySelector: () => root });
    vi.stubGlobal("OffscreenCanvas", class { getContext() { return context; } });
    vi.spyOn(nodePerformance, "now").mockReturnValueOnce(10).mockReturnValueOnce(11)
      .mockReturnValueOnce(12).mockReturnValueOnce(16).mockReturnValueOnce(23);
    vi.stubGlobal("requestAnimationFrame", vi.fn((callback: FrameRequestCallback) => callbacks.push(callback)));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const page = { evaluate: async (callback: (argument: unknown) => unknown, argument: unknown) => callback(argument) } as unknown as Page;
    await armInputProbe(page, "pointerdown", 0, { x: 100, y: 100 }, 48);
    callbacks.shift()?.(11);
    onInput?.();
    callbacks.shift()?.(16);
    callbacks.shift()?.(23);
    const result = (globalThis as typeof globalThis & { __studioBrushLatencyProbe?: { result: StudioBrushDiagnosticInputSample } }).__studioBrushLatencyProbe?.result;
    expect(result).toMatchObject({ latencyMs: 11, changedPixels: 2, maxChannelDelta: 32, timedOut: false,
      clock: { armedAt: 10, eventTime: 12, observedAt: 23, sampleCount: 2 } });
    expect(reads).toBe(3);
    expect(requestAnimationFrame).toHaveBeenCalledTimes(3);
  });

  it.each(["input", "settle"] as const)("samples live pixels with the %s probe while a sibling has no bitmap", async (probe) => {
    const rect = { left: 0, top: 0, width: 400, height: 300 };
    const layers = [
      { width: 0, height: 300, getBoundingClientRect: () => rect },
      { width: 400, height: 0, getBoundingClientRect: () => rect },
      { width: 400, height: 300, getBoundingClientRect: () => rect },
    ];
    const sampled: unknown[] = [];
    const context = {
      clearRect: vi.fn(),
      drawImage: (canvas: { width: number; height: number }) => {
        if (!canvas.width || !canvas.height) throw new Error("InvalidStateError: empty canvas");
        sampled.push(canvas);
      },
      getImageData: () => ({ data: new Uint8ClampedArray([12, 34, 56, 255]) }),
    };
    const root = {
      parentElement: { closest: () => ({ querySelectorAll: () => layers }) },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal("document", { querySelector: () => root });
    vi.stubGlobal("OffscreenCanvas", class {
      getContext() { return context; }
    });
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const page = {
      evaluate: async (callback: (input: unknown) => unknown, input: unknown) => callback(input),
    } as unknown as Page;

    if (probe === "input") await armInputProbe(page, "pointerdown", 0, { x: 100, y: 100 }, 48);
    else await armSettleProbe(page, { x: 20, y: 20, width: 80, height: 80 });

    expect(sampled).toEqual([layers[2]]);
    expect(root.addEventListener).toHaveBeenCalledOnce();
    expect(requestAnimationFrame).toHaveBeenCalledOnce();
  });
});

const verifierSource = readFileSync(
  new URL("./verify-studio-brush-latency.mts", import.meta.url),
  "utf8",
);

describe("studio brush latency verifier compositor boundary", () => {
  it("samples the Stage and every sibling live/GPU canvas for input and settle probes", () => {
    expect(
      verifierSource.match(
        /const compositorRoot = root\.parentElement\?\.closest<HTMLElement>\("\.relative"\) \?\? root;/gu,
      ),
    ).toHaveLength(2);
    expect(
      verifierSource.match(
        /compositorRoot\.querySelectorAll<HTMLCanvasElement>\("canvas"\)/gu,
      ),
    ).toHaveLength(2);
  });

  it("does not regress to Konva-only pixel sampling", () => {
    expect(verifierSource).not.toContain(
      'for (const canvas of root.querySelectorAll<HTMLCanvasElement>("canvas"))',
    );
    expect(verifierSource).not.toContain(
      'for (const layer of root.querySelectorAll<HTMLCanvasElement>("canvas"))',
    );
  });

  it("allows an exact representative subset for focused performance regressions", () => {
    expect(verifierSource).toContain("process.env.TOONSPECTRUM_BRUSH_LATENCY_IDS");
    expect(verifierSource).toContain("STUDIO_BRUSH_LATENCY_IDS.filter");
    expect(verifierSource).toContain("requestedIds.length === 0");
    expect(verifierSource).toContain(
      "TOONSPECTRUM_BRUSH_LATENCY_IDS contains an unknown or duplicate representative id",
    );
  });

  it("keeps the multi-hour competitive matrix behind one explicit CLI flag", () => {
    expect(studioBrushCompetitiveLongStrokeRequested([])).toBe(false);
    expect(studioBrushCompetitiveLongStrokeRequested(["--competitive-long-stroke"]))
      .toBe(true);
    expect(studioBrushCompetitiveLongStrokeRequested(["--competitive-long-strokes"]))
      .toBe(false);
  });

  it("suppresses optional API failures only for its own exact loopback preview", () => {
    expect(verifierSource).toContain('previewUrl.hostname !== "127.0.0.1"');
    expect(verifierSource).toContain("url.origin === previewUrl.origin");
    expect(verifierSource).toContain("OPTIONAL_LOOPBACK_PREVIEW_PATHS.has(url.pathname)");
    expect(verifierSource).toContain('url.search === "?EIO=4&transport=websocket"');
    expect(verifierSource).not.toContain('message.includes("/api/auth/session")');
    const studioUrl = "http://127.0.0.1:5199/studio";
    expect(expectedStudioBrushLatencyPreviewFailure(
      "WebSocket connection to 'ws://127.0.0.1:5199/socket.io/?EIO=4&transport=websocket' failed",
      studioUrl,
    )).toBe(true);
    expect(expectedStudioBrushLatencyPreviewFailure(
      "WebSocket connection to 'ws://127.0.0.1:5199/socket.io/?EIO=3&transport=websocket' failed",
      studioUrl,
    )).toBe(false);
    expect(expectedStudioBrushLatencyPreviewFailure(
      "500 https://toonstudio.example/api/auth/session",
      "https://toonstudio.example/studio",
    )).toBe(false);
  });

  it("GPU 어댑터 판별 시 GPUAdapter.isFallbackAdapter 우선 조회 및 undefined 비허용을 검증한다", () => {
    expect(verifierSource).toContain("isNonFallbackStudioBrushGpuAdapter(adapterInfo)");
    expect(isNonFallbackStudioBrushGpuAdapter({ isFallbackAdapter: false })).toBe(true);
    expect(isNonFallbackStudioBrushGpuAdapter({ isFallbackAdapter: true })).toBe(false);
    expect(isNonFallbackStudioBrushGpuAdapter({ isFallbackAdapter: undefined })).toBe(false);
    expect(isNonFallbackStudioBrushGpuAdapter({ isFallbackAdapter: null })).toBe(false);
    expect(isNonFallbackStudioBrushGpuAdapter(null)).toBe(false);
  });
});
