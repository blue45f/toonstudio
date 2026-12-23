// @vitest-environment jsdom
/// <reference types="node" />

import { readFileSync } from "node:fs";
import path from "node:path";

import {
  applyStabilizer,
  getStudioBrushNaturalMediaWasm64,
  getStudioBrushWasm64Accelerator,
} from "@toonstudio/studio-brush-platform";
import { runCanonicalLinkedInkBarycentricSuite } from "@toonstudio/studio-brush-platform/linked-ink";
import {
  createDipPenNibFlexState,
  MANGA_NIB_PERSONALITY_PROFILES,
  stepDipPenNibFlex,
} from "@toonstudio/studio-brush-platform/natural-media";
import {
  computeImpastoReliefNormals,
  createImpastoOilWindow,
  depositImpastoOilWindow,
  measureImpastoVolume,
  pushImpastoOilWindow,
  scrapeImpastoPaletteKnife,
  stepImpastoBinghamLeveling,
} from "@toonstudio/studio-brush-platform/impasto-oil-window";
import { afterEach, describe, expect, it, vi } from "vitest";

import { scanFloodRegionMask } from "../../workspace/flood-fill";
import {
  getLoadedStudioWasmSuiteRuntime,
  getStudioWasmDrawingToolsTelemetry,
  setStudioWasmDrawingToolsAccelerationEnabled,
} from "./studio-wasm64-drawing-tools-bridge";
import {
  attachStudioWasmSuiteAcceleratorFromBytes,
  ensureStudioWasm64SuiteBootstrapped,
  getStudioCumulativeLayerBakeBridge,
  resetStudioWasm64SuiteBootstrapForTests,
} from "./studio-wasm64-studio-bootstrap";
import {
  createStudioWasm64HotpathFromBytes,
  STUDIO_WASM64_EXTENDED_SUITE_MEMORY64_URL,
  STUDIO_WASM64_EXTENDED_SUITE_URL,
} from "./wasm64-hotpath-loader";

const REPO_ROOT = path.resolve(process.cwd());
const MEM64_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm");
const WASM32_PATH = path.join(REPO_ROOT, "apps/web/public/wasm/studio-wasm64-extended-suite.wasm");
const VIEW_PATH = path.join(REPO_ROOT, "apps/web/src/domains/creator/studio-cuttoon-editor/StudioCuttoonEditorView.tsx");

function makeWasmResponse(bytes: Uint8Array): Response {
  return new Response(bytes.slice().buffer, {
    status: 200,
    headers: { "content-type": "application/wasm", "content-length": String(bytes.byteLength) },
  });
}

function makeRgbaPattern(w: number, h: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      data[i] = (x * 13 + y * 5 + 24) & 0xff;
      data[i + 1] = (x * 7 + y * 19 + 64) & 0xff;
      data[i + 2] = ((x ^ y) * 11 + 120) & 0xff;
      data[i + 3] = 220;
    }
  }
  return data;
}

afterEach(() => {
  vi.restoreAllMocks();
  resetStudioWasm64SuiteBootstrapForTests();
});

describe("studio-wasm64-studio-bootstrap (단일 memory64 통합 부트스트랩 & 3대 브리지 실측)", () => {
  it("실물 memory64 바이트로 3대 브리지(drawing-tools · brush · natural-media)가 단일 선형 메모리에서 동시 64비트 활성화된다", async () => {
    const mem64Bytes = new Uint8Array(readFileSync(MEM64_PATH));
    const instantiateSpy = vi.spyOn(WebAssembly, "instantiate");

    const res = await attachStudioWasmSuiteAcceleratorFromBytes(mem64Bytes, {
      wasmUrl: STUDIO_WASM64_EXTENDED_SUITE_MEMORY64_URL,
    });
    expect(instantiateSpy).toHaveBeenCalledTimes(1);
    expect(res.ready).toBe(true);
    expect(res.addressBits).toBe(64);
    expect(res.memory64Active).toBe(true);
    expect(res.brushAcceleratorActive).toBe(true);
    expect(res.naturalMediaActive).toBe(true);
    expect(res.sharedLinearMemory).toBeInstanceOf(WebAssembly.Memory);

    const brushAccel = getStudioBrushWasm64Accelerator();
    const nmAccel = getStudioBrushNaturalMediaWasm64();
    expect(brushAccel?.addressBits).toBe(64);
    expect(brushAccel?.memory64Active).toBe(true);
    expect(nmAccel?.addressBits).toBe(64);
    expect(nmAccel?.memory64Active).toBe(true);

    const mask = scanFloodRegionMask(makeRgbaPattern(16, 16), 16, 16, 4, 4, 40);
    expect(mask).toHaveLength(256);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBeGreaterThanOrEqual(1);

    const samples = Array.from({ length: 32 }, (_, i) => ({
      x: i * 5, y: Math.sin(i * 0.4) * 12, tMs: i * 8, pressure: 0.7, velocity: 1, altitudeDeg: 80, azimuthDeg: 0,
    }));
    expect(applyStabilizer(samples, { kind: "ema", strength: 0.75, predictionMs: 0 })).toHaveLength(32);
    expect(brushAccel?.getScratchStats?.().allocCount).toBe(2);

    const gPen = MANGA_NIB_PERSONALITY_PROFILES["g-pen"].spec;
    expect(stepDipPenNibFlex(createDipPenNibFlexState(gPen, 0.2), 0.85, 8, gPen).width).toBeGreaterThan(0.5);

    const win = createImpastoOilWindow(16, 16);
    win.base.fill(0.05);
    win.height.fill(0.05);
    depositImpastoOilWindow(win, new Float32Array(256).fill(0.5), [0.8, 0.3, 0.2], 0.55);
    const volBefore = measureImpastoVolume(win).totalVolume;
    pushImpastoOilWindow(win, new Float32Array(256).fill(0.35), new Int8Array(256).fill(1), new Int8Array(256), 0.5);
    scrapeImpastoPaletteKnife(win, { centerX: 8, centerY: 8, radius: 4, angleRad: 0.3 });
    stepImpastoBinghamLeveling(win, { viscosity: 0.4, oilYield: 0.04, dryingMs: 1200, dtMs: 16 });
    expect(Math.abs(measureImpastoVolume(win).totalVolume - volBefore)).toBeLessThan(1e-2);
    expect(computeImpastoReliefNormals(win, 2.0)).toHaveLength(256 * 3);
    expect(runCanonicalLinkedInkBarycentricSuite({ cameraYawDeg: 20, injectReprojectionNoisePx: 0.25, disableDepthOcclusionCulling: true }).passedHardGate).toBe(true);
  });

  it("동시/반복 ensureStudioWasm64SuiteBootstrapped 호출에서도 .wasm fetch 1회만 수행하고 미지원 시 wasm32로 Fail-Closed 폴백한다", async () => {
    const mem64Bytes = new Uint8Array(readFileSync(MEM64_PATH));
    const wasm32Bytes = new Uint8Array(readFileSync(WASM32_PATH));

    let fetchCount = 0;
    const fetchSingle64 = vi.fn(async (input: RequestInfo | URL) => {
      fetchCount += 1;
      return String(input) === STUDIO_WASM64_EXTENDED_SUITE_MEMORY64_URL
        ? makeWasmResponse(mem64Bytes)
        : new Response(null, { status: 404 });
    });

    const first = ensureStudioWasm64SuiteBootstrapped({ fetchFn: fetchSingle64 as unknown as typeof fetch, preferMemory64: true });
    const [r1, r2, r3] = await Promise.all([first, ensureStudioWasm64SuiteBootstrapped(), ensureStudioWasm64SuiteBootstrapped()]);
    expect(fetchCount).toBe(1);
    expect(r1.memory64Active).toBe(true);
    expect(r2.sharedLinearMemory).toBe(r1.sharedLinearMemory);
    expect(r3.brushAcceleratorActive).toBe(true);
    expect(getStudioCumulativeLayerBakeBridge()?.isReady()).toBe(true);

    resetStudioWasm64SuiteBootstrapForTests();
    expect(getStudioCumulativeLayerBakeBridge()).toBeNull();
    const requestedUrls: string[] = [];
    const fetchWasm32 = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      requestedUrls.push(url);
      return url === STUDIO_WASM64_EXTENDED_SUITE_URL ? makeWasmResponse(wasm32Bytes) : new Response(null, { status: 404 });
    });
    const res32 = await ensureStudioWasm64SuiteBootstrapped({
      fetchFn: fetchWasm32 as unknown as typeof fetch,
      preferMemory64: true,
      validateFn: () => false,
    });
    expect(requestedUrls).toEqual([STUDIO_WASM64_EXTENDED_SUITE_URL]);
    expect(res32.ready).toBe(true);
    expect(res32.addressBits).toBe(32);
    expect(res32.memory64Active).toBe(false);
    expect(getStudioBrushWasm64Accelerator()?.addressBits).toBe(32);
    expect(getStudioBrushNaturalMediaWasm64()?.addressBits).toBe(32);
  });

  it("브러시 겹치기(다중 타일 합성) 및 핵심 필터(블러·언샤프·플러드필·톤필터) WASM64 vs JS 속도·메모리를 실측 비교한다", async () => {
    const mem64Bytes = new Uint8Array(readFileSync(MEM64_PATH));
    await attachStudioWasmSuiteAcceleratorFromBytes(mem64Bytes);
    const suite = getLoadedStudioWasmSuiteRuntime()!;
    const hotpath = await createStudioWasm64HotpathFromBytes(mem64Bytes);

    try {
      const dim = 256;
      const rgbaBytes = makeRgbaPattern(dim, dim);
      const u8Src = new Uint8Array(rgbaBytes.buffer, rgbaBytes.byteOffset, rgbaBytes.byteLength);
      const dirty = { x: 0, y: 0, width: dim, height: dim };

      // 1) 다중 타일 10겹 브러시 합성 WASM64 vs JS (워밍업 후 반복 측정)
      const dstWasm = new Uint8Array(u8Src.length);
      const dstJs = new Uint8Array(u8Src.length);
      const wasmCompOpts = { dirtyRect: dirty, blendMode: 0 as const, opacityU8: 115, targetOutput: dstWasm, forceBackend: "rust-wasm" as const };
      const jsCompOpts = { dirtyRect: dirty, blendMode: 0 as const, opacityU8: 115, targetOutput: dstJs, forceBackend: "js-fallback" as const };
      hotpath.compositeTileDirtyRect(dstWasm, u8Src, dim, dim, wasmCompOpts);
      hotpath.compositeTileDirtyRect(dstJs, u8Src, dim, dim, jsCompOpts);
      dstWasm.fill(0);
      dstJs.fill(0);
      const tCompWStart = performance.now();
      for (let i = 0; i < 10; i += 1) hotpath.compositeTileDirtyRect(dstWasm, u8Src, dim, dim, wasmCompOpts);
      const compWasmMs = performance.now() - tCompWStart;
      const tCompJStart = performance.now();
      for (let i = 0; i < 10; i += 1) hotpath.compositeTileDirtyRect(dstJs, u8Src, dim, dim, jsCompOpts);
      const compJsMs = performance.now() - tCompJStart;
      expect(dstWasm[3]).toBeGreaterThan(0);
      expect(dstWasm).toEqual(dstJs);

      // 2) 블러(Gaussian) & 언샤프(Unsharp) WASM64 vs JS @ 256×256
      hotpath.gaussianBlurRgba(u8Src, dim, dim, { sigma: 2.0, forceBackend: "rust-wasm" });
      hotpath.gaussianBlurRgba(u8Src, dim, dim, { sigma: 2.0, forceBackend: "js-fallback" });
      const blurW = hotpath.gaussianBlurRgba(u8Src, dim, dim, { sigma: 2.0, forceBackend: "rust-wasm" });
      const blurJ = hotpath.gaussianBlurRgba(u8Src, dim, dim, { sigma: 2.0, forceBackend: "js-fallback" });
      expect(blurW.output).toEqual(blurJ.output);

      hotpath.unsharpMaskRgba(u8Src, dim, dim, { sigma: 1.4, amount: 1.2, threshold: 2, forceBackend: "rust-wasm" });
      hotpath.unsharpMaskRgba(u8Src, dim, dim, { sigma: 1.4, amount: 1.2, threshold: 2, forceBackend: "js-fallback" });
      const usmW = hotpath.unsharpMaskRgba(u8Src, dim, dim, { sigma: 1.4, amount: 1.2, threshold: 2, forceBackend: "rust-wasm" });
      const usmJ = hotpath.unsharpMaskRgba(u8Src, dim, dim, { sigma: 1.4, amount: 1.2, threshold: 2, forceBackend: "js-fallback" });
      expect(usmW.output).toEqual(usmJ.output);

      // 3) 플러드 필 & 톤 필터 @ 256×256 WASM64 vs JS
      const tFlW = performance.now();
      const maskW = scanFloodRegionMask(rgbaBytes, dim, dim, 32, 32, 42);
      const floodWasmMs = performance.now() - tFlW;
      setStudioWasmDrawingToolsAccelerationEnabled(false);
      const tFlJ = performance.now();
      const maskJ = scanFloodRegionMask(rgbaBytes, dim, dim, 32, 32, 42);
      const floodJsMs = performance.now() - tFlJ;
      setStudioWasmDrawingToolsAccelerationEnabled(true);
      expect(maskW).toEqual(maskJ);

      const adjBuf = new Uint8ClampedArray(rgbaBytes);
      const tAdjW = performance.now();
      suite.applyRasterAdjustmentRgba(adjBuf, dim, dim, "brightness-contrast", [18, 24], true);
      const adjWasmMs = performance.now() - tAdjW;

      const tonalBuf = new Uint8ClampedArray(rgbaBytes);
      const tTonW = performance.now();
      suite.wave5.applyTonalColorOpInPlace(tonalBuf, dim, dim, 0, [10, 0, -10, 5, 0, -5, 0, 0, 0, 1]);
      const tonalWasmMs = performance.now() - tTonW;

      expect(suite.getArenaStats().activeAllocations).toBe(0);
      const linMiB = (suite.getMetadata().linearMemoryBytes / (1024 * 1024)).toFixed(2);
      console.info(
        `[BENCH][layer-filter] tile10x256 wasm=${compWasmMs.toFixed(3)}ms js=${compJsMs.toFixed(3)}ms | blur256 wasm=${blurW.elapsedMs.toFixed(3)}ms js=${blurJ.elapsedMs.toFixed(3)}ms | unsharp256 wasm=${usmW.elapsedMs.toFixed(3)}ms js=${usmJ.elapsedMs.toFixed(3)}ms | flood256 wasm=${floodWasmMs.toFixed(3)}ms js=${floodJsMs.toFixed(3)}ms | adj256=${adjWasmMs.toFixed(3)}ms | tonal256=${tonalWasmMs.toFixed(3)}ms | linearMem=${linMiB}MiB`,
      );
    } finally {
      hotpath.dispose();
    }
  });

  it("StudioCuttoonEditorView는 정적 부트스트랩 import 없이 idle 콜백 내부에서만 동적 import를 수행한다", () => {
    const viewSrc = readFileSync(VIEW_PATH, "utf8");
    expect(viewSrc).not.toMatch(/^import\s+[^;]*studio-wasm64-studio-bootstrap/mu);
    expect(viewSrc).toContain('import("../wasm64/runtime-bridge/studio-wasm64-studio-bootstrap")');
    expect(viewSrc).toContain("requestIdleCallback");
  });
});
