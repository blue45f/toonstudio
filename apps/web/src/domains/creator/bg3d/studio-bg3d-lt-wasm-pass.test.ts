/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import * as legacyAccelerators from "../wasm64/runtime-bridge/studio-wasm64-hotpath-accelerators";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  decodeStudioBg3dThreeRgbaDepth,
  renderStudioBg3dLtLayers,
  type StudioBg3dLtRasterInput,
  type StudioBg3dLtRenderSettings,
} from "./studio-bg3d-lt-render";
import {
  getStudioBg3dLtWasmKernelStatus,
  preloadStudioBg3dLtWasmKernel,
  tryWasmDecodeThreeRgbaDepthAndLuma,
  tryWasmExtractPackedGbufferLiveInk,
  tryWasmRenderCelOrScreentone,
} from "./studio-bg3d-lt-wasm-pass";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  type StudioBg3dLineOutputSettings,
  type StudioBg3dToneOutputSettings,
} from "./studio-bg3d-scene-document";

const REPO_ROOT = path.resolve(process.cwd());
const WASM64_BINARY_PATH = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm",
);

function readWasm64Bytes(): Uint8Array {
  expect(existsSync(WASM64_BINARY_PATH)).toBe(true);
  const raw = readFileSync(WASM64_BINARY_PATH);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function makeLineSettings(
  overrides: Partial<StudioBg3dLineOutputSettings> = {},
): StudioBg3dLineOutputSettings {
  return {
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
    enabled: true,
    strength: 1,
    accuracy: 0.85,
    smoothing: 0,
    scaleAwareAccuracy: false,
    depthEnabled: true,
    depthStrength: 1,
    depthOutlineOnly: false,
    textureLineEnabled: false,
    creaseAngleDegrees: 45,
    hiddenLineRemoval: true,
    ...overrides,
  };
}

function makeToneSettings(
  overrides: Partial<StudioBg3dToneOutputSettings> = {},
): StudioBg3dToneOutputSettings {
  return {
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone,
    mode: "screentone",
    type: "pattern",
    pattern: "dot",
    levels: 4,
    opacity: 0.85,
    frequency: 60,
    angleDegrees: 30,
    ...overrides,
  };
}

function makeSyntheticFrame(width: number, height: number): {
  readonly colorRgba: Uint8ClampedArray;
  readonly depthRgba: Uint8Array;
  readonly depth: Float32Array;
  readonly normalRgba: Uint8Array;
  readonly luma: Float32Array;
} {
  const pixelCount = width * height;
  const colorRgba = new Uint8ClampedArray(pixelCount * 4);
  const depthRgba = new Uint8Array(pixelCount * 4);
  const depth = new Float32Array(pixelCount);
  const normalRgba = new Uint8Array(pixelCount * 4);
  const luma = new Float32Array(pixelCount);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const off = idx * 4;
      const r = (x * 17 + y * 7 + 31) & 0xff;
      const g = (x * 11 + y * 19 + 67) & 0xff;
      const b = ((x ^ y) * 13 + 109) & 0xff;
      const a = x === 0 && y === 0 ? 0 : y % 9 === 0 ? 180 : 255;
      colorRgba[off] = r;
      colorRgba[off + 1] = g;
      colorRgba[off + 2] = b;
      colorRgba[off + 3] = a;
      luma[idx] = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255;

      const dR = x < width / 2 ? 48 : 204;
      const dG = (x * 3 + y * 5) & 0xff;
      const dB = (x * 7 + y * 11) & 0xff;
      const dA = (x + y) & 0xff;
      depthRgba[off] = dR;
      depthRgba[off + 1] = dG;
      depthRgba[off + 2] = dB;
      depthRgba[off + 3] = dA;
      depth[idx] = Math.min(
        1,
        Math.max(0, dR / 256 + dG / 65_536 + dB / 16_777_216 + dA / (255 * 16_777_216)),
      );

      if (y < height / 2) {
        normalRgba[off] = 128;
        normalRgba[off + 1] = 128;
        normalRgba[off + 2] = 255;
        normalRgba[off + 3] = 255;
      } else {
        normalRgba[off] = 255;
        normalRgba[off + 1] = 128;
        normalRgba[off + 2] = 128;
        normalRgba[off + 3] = 255;
      }
    }
  }

  return { colorRgba, depthRgba, depth, normalRgba, luma };
}

function maxByteDiff(a: Uint8ClampedArray | Uint8Array, b: Uint8ClampedArray | Uint8Array): number {
  expect(a.length).toBe(b.length);
  let maxDiff = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    if (d > maxDiff) maxDiff = d;
  }
  return maxDiff;
}

describe("studio-bg3d-lt-wasm-pass (실물 Rust WASM64 Live Ink / LT 패스 패리티·성능)", () => {
  let wasm64Bytes: Uint8Array;
  let kernel64: Scene3dWasmKernel;

  beforeAll(async () => {
    wasm64Bytes = readWasm64Bytes();
    kernel64 = await loadScene3dWasmKernelFromBytes(wasm64Bytes, {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
      registerReady: false,
    });
  });

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
    vi.restoreAllMocks();
  });

  afterAll(() => {
    kernel64.dispose();
  });

  it("커널 미로딩(cold) 상태에서는 모든 tryWasm* 호출이 null을 반환하고 preload 시 wasm64 상태를 노출한다", async () => {
    const frame = makeSyntheticFrame(8, 8);
    expect(getStudioBg3dLtWasmKernelStatus()).toEqual({
      ready: false,
      backend: "unloaded",
      addressBits: 0,
      memory64Active: false,
    });
    expect(
      tryWasmDecodeThreeRgbaDepthAndLuma({ width: 8, height: 8, depthRgba: frame.depthRgba }),
    ).toBeNull();
    expect(
      tryWasmExtractPackedGbufferLiveInk({
        width: 8,
        height: 8,
        depth: frame.depth,
        normalRgba: frame.normalRgba,
        line: makeLineSettings(),
      }),
    ).toBeNull();
    expect(
      tryWasmRenderCelOrScreentone({
        width: 8,
        height: 8,
        colorRgba: frame.colorRgba,
        luma: frame.luma,
        tone: makeToneSettings(),
      }),
    ).toBeNull();

    const preloaded = await preloadStudioBg3dLtWasmKernel({
      fetchFn: async (input) => {
        if (String(input) !== SCENE3D_WASM64_URL) return new Response(null, { status: 404 });
        return new Response(wasm64Bytes.slice().buffer, {
          status: 200,
          headers: { "content-type": "application/wasm" },
        });
      },
    });
    expect(preloaded?.backend).toBe("wasm64");
    expect(getStudioBg3dLtWasmKernelStatus()).toEqual({
      ready: true,
      backend: "wasm64",
      addressBits: 64,
      memory64Active: true,
    });
    preloaded?.dispose();
  });

  it("tryWasmDecodeThreeRgbaDepthAndLuma가 깊이·휘도 단일 패스 패리티와 출력 버퍼 재사용을 보장한다", () => {
    const width = 48;
    const height = 36;
    const frame = makeSyntheticFrame(width, height);

    resetScene3dWasmKernelCache(null);
    const jsDepthTopDown = decodeStudioBg3dThreeRgbaDepth({
      width,
      height,
      rgba: frame.depthRgba,
      flipY: false,
    });
    const jsDepthFlipped = decodeStudioBg3dThreeRgbaDepth({
      width,
      height,
      rgba: frame.depthRgba,
      flipY: true,
    });

    const reusableDepth = new Float32Array(width * height);
    const reusableLuma = new Float32Array(width * height);
    const decoded = tryWasmDecodeThreeRgbaDepthAndLuma(
      {
        width,
        height,
        depthRgba: frame.depthRgba,
        colorRgba: frame.colorRgba,
        flipDepthY: true,
        outDepth: reusableDepth,
        outLuma: reusableLuma,
      },
      kernel64,
    );

    expect(decoded).not.toBeNull();
    expect(decoded!.backend).toBe("wasm64");
    expect(decoded!.depth).toBe(reusableDepth);
    expect(decoded!.luma).toBe(reusableLuma);

    let maxDepthErr = 0;
    let maxLumaErr = 0;
    for (let i = 0; i < width * height; i += 1) {
      maxDepthErr = Math.max(maxDepthErr, Math.abs(decoded!.depth![i]! - jsDepthFlipped[i]!));
      maxLumaErr = Math.max(maxLumaErr, Math.abs(decoded!.luma![i]! - frame.luma[i]!));
    }
    expect(maxDepthErr).toBeLessThanOrEqual(1e-6);
    expect(maxLumaErr).toBeLessThanOrEqual(1e-6);

    // 싱글턴 장착 후 decodeStudioBg3dThreeRgbaDepth 실배선 패리티 검증
    resetScene3dWasmKernelCache(kernel64);
    const wiredDepth = decodeStudioBg3dThreeRgbaDepth({
      width,
      height,
      rgba: frame.depthRgba,
      flipY: false,
    });
    expect(Array.from(wiredDepth)).toEqual(Array.from(jsDepthTopDown));
    expect(kernel64.getSlabUsedBytes()).toBe(0);
  });

  it("tryWasmExtractPackedGbufferLiveInk가 packed normalRgba를 직접 소비해 은선 제거·법선 크리즈·거리 선폭을 추출한다", () => {
    const width = 24;
    const height = 20;
    const depth = new Float32Array(width * height).fill(0.82);
    const normalRgba = new Uint8Array(width * height * 4);

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const idx = y * width + x;
        const off = idx * 4;
        if (x < 10) depth[idx] = 0.18; // 전경 가림면(x=9) / 배경 가려진 면(x=10)
        if (y < 10) {
          normalRgba.set([128, 128, 255, 255], off);
        } else {
          normalRgba.set([255, 128, 128, 255], off);
        }
      }
    }

    const res = tryWasmExtractPackedGbufferLiveInk(
      {
        width,
        height,
        depth,
        normalRgba,
        line: makeLineSettings({
          widthPx: 1,
          hiddenLineRemoval: true,
          depthOutlineOnly: false,
          creaseAngleDegrees: 45,
        }),
      },
      kernel64,
    );
    expect(res).not.toBeNull();
    expect(res!.backend).toBe("wasm64");
    expect(res!.activePixels).toBeGreaterThan(0);
    // 은선 제거: 전경 측(x=9)에 실루엣 선화가 찍히고, 가려진 원경 측(x=10)은 0으로 이중선을 방지한다.
    expect(res!.response[5 * width + 9]).toBeGreaterThan(200);
    expect(res!.response[5 * width + 10]).toBe(0);
    // 법선 90도 크리즈(y=9/10 경계)가 검출된다.
    expect(res!.response[9 * width + 4]).toBeGreaterThan(200);

    // depthOutlineOnly=true면 법선 크리즈를 억제한다.
    const outlineOnly = tryWasmExtractPackedGbufferLiveInk(
      {
        width,
        height,
        depth,
        normalRgba,
        line: makeLineSettings({ widthPx: 1, depthOutlineOnly: true }),
      },
      kernel64,
    );
    expect(outlineOnly!.response[9 * width + 4]).toBe(0);
    expect(outlineOnly!.response[5 * width + 9]).toBeGreaterThan(200);

    // 거리 비례 선폭: 근거리 4px / 원거리 1px이 균일 1px보다 넓은 선화 픽셀을 생성한다.
    const wideNear = tryWasmExtractPackedGbufferLiveInk(
      {
        width,
        height,
        depth,
        normalRgba,
        line: makeLineSettings({ widthPx: 1, depthOutlineOnly: true }),
        nearWidthPx: 4,
        farWidthPx: 1,
      },
      kernel64,
    );
    expect(wideNear!.activePixels).toBeGreaterThan(outlineOnly!.activePixels);

    // renderStudioBg3dLtLayers 실배선에서 useWasmAcceleratedPasses 활성 시 구형 Float32x3 경로를 우회한다.
    resetScene3dWasmKernelCache(kernel64);
    const legacySpy = vi.spyOn(legacyAccelerators, "tryWasmExtractLtLineartFromGbuffer");
    const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
    const rendered = renderStudioBg3dLtLayers(
      { width, height, rgba, depth, normalRgba },
      {
        line: makeLineSettings({ widthPx: 1, depthOutlineOnly: false }),
        tone: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone, mode: "none" },
        useWasmAcceleratedPasses: true,
      },
    );
    expect(legacySpy).not.toHaveBeenCalled();
    expect(rendered.layers.map((layer) => layer.role)).toEqual(["main-line"]);
    expect(rendered.layers[0]!.data[(5 * width + 9) * 4 + 3]).toBeGreaterThan(200);
    expect(kernel64.getSlabUsedBytes()).toBe(0);
  });

  it("tryWasmRenderCelOrScreentone이 cel·flat·grayscale 및 4종 회전 망점·타일 window 위상에서 JS와 패리티를 유지한다", () => {
    const width = 40;
    const height = 32;
    const frame = makeSyntheticFrame(width, height);
    const rasterInput: StudioBg3dLtRasterInput = { width, height, rgba: frame.colorRgba };
    const lineOff: StudioBg3dLineOutputSettings = {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
      enabled: false,
    };

    const cases: readonly { readonly label: string; readonly tone: StudioBg3dToneOutputSettings }[] = [
      { label: "flat-color", tone: makeToneSettings({ mode: "flat", type: "color", opacity: 0.75 }) },
      { label: "cel-color", tone: makeToneSettings({ mode: "cel", type: "color", levels: 4, opacity: 0.8 }) },
      { label: "flat-grayscale", tone: makeToneSettings({ mode: "flat", type: "grayscale", levels: 5, opacity: 0.9 }) },
      { label: "screentone-dot", tone: makeToneSettings({ pattern: "dot", waveAmount: 0.35, inkStrength: 0.8 }) },
      { label: "screentone-line", tone: makeToneSettings({ pattern: "line", angleDegrees: 42, waveAmount: 0.5 }) },
      { label: "screentone-crosshatch", tone: makeToneSettings({ pattern: "crosshatch", angleDegrees: -25 }) },
      { label: "screentone-noise", tone: makeToneSettings({ pattern: "noise", frequency: 80 }) },
    ];

    for (const testCase of cases) {
      resetScene3dWasmKernelCache(null);
      const jsSettings: StudioBg3dLtRenderSettings = { line: lineOff, tone: testCase.tone };
      const jsLayer = renderStudioBg3dLtLayers(rasterInput, jsSettings).layers[0];
      expect(jsLayer, testCase.label).toBeDefined();

      const wasmDirect = tryWasmRenderCelOrScreentone(
        {
          width,
          height,
          colorRgba: frame.colorRgba,
          luma: frame.luma,
          tone: testCase.tone,
        },
        kernel64,
      );
      expect(wasmDirect, testCase.label).not.toBeNull();
      expect(wasmDirect!.role).toBe(jsLayer!.role);
      expect(maxByteDiff(wasmDirect!.data, jsLayer!.data), testCase.label).toBeLessThanOrEqual(1);

      // renderStudioBg3dLtLayers 실배선 검증
      resetScene3dWasmKernelCache(kernel64);
      const wiredLayer = renderStudioBg3dLtLayers(rasterInput, jsSettings).layers[0];
      expect(wiredLayer, `${testCase.label}:wired`).toBeDefined();
      expect(maxByteDiff(wiredLayer!.data, jsLayer!.data), `${testCase.label}:wired`).toBeLessThanOrEqual(1);
    }

    // 타일 window 오프셋 위상 일치 검증
    const windowRect = { x: 11, y: 7, width: 16, height: 14, fullWidth: width, fullHeight: height };
    const tileRgba = new Uint8ClampedArray(windowRect.width * windowRect.height * 4);
    const tileLuma = new Float32Array(windowRect.width * windowRect.height);
    for (let ty = 0; ty < windowRect.height; ty += 1) {
      for (let tx = 0; tx < windowRect.width; tx += 1) {
        const srcIdx = (windowRect.y + ty) * width + (windowRect.x + tx);
        const dstIdx = ty * windowRect.width + tx;
        tileRgba.set(frame.colorRgba.subarray(srcIdx * 4, srcIdx * 4 + 4), dstIdx * 4);
        tileLuma[dstIdx] = frame.luma[srcIdx]!;
      }
    }
    const tileTone = makeToneSettings({ pattern: "crosshatch", angleDegrees: 37, waveAmount: 0.4, inkStrength: 0.85 });
    resetScene3dWasmKernelCache(null);
    const jsTile = renderStudioBg3dLtLayers(
      { width: windowRect.width, height: windowRect.height, rgba: tileRgba, window: windowRect },
      { line: lineOff, tone: tileTone },
    ).layers[0]!;
    const wasmTile = tryWasmRenderCelOrScreentone(
      { width: windowRect.width, height: windowRect.height, colorRgba: tileRgba, luma: tileLuma, tone: tileTone, window: windowRect },
      kernel64,
    )!;
    expect(maxByteDiff(wasmTile.data, jsTile.data)).toBeLessThanOrEqual(1);

    // cel+grayscale 및 distanceDensity는 JS 계약을 보존하기 위해 WASM 패스에서 안전하게 제외한다.
    expect(
      tryWasmRenderCelOrScreentone(
        {
          width,
          height,
          colorRgba: frame.colorRgba,
          luma: frame.luma,
          tone: makeToneSettings({ mode: "cel", type: "grayscale" }),
        },
        kernel64,
      ),
    ).toBeNull();
    expect(
      tryWasmRenderCelOrScreentone(
        {
          width,
          height,
          colorRgba: frame.colorRgba,
          luma: frame.luma,
          tone: makeToneSettings({
            distanceDensity: { nearFrequency: 120, farFrequency: 30, referenceMeters: 20 },
          }),
        },
        kernel64,
      ),
    ).toBeNull();
    expect(kernel64.getSlabUsedBytes()).toBe(0);
  });

  it("대용량 프레임(512×512)에서 WASM64 vs JS 처리 시간을 실측하고 패리티를 확인한다", () => {
    const width = 512;
    const height = 512;
    const frame = makeSyntheticFrame(width, height);
    const tone = makeToneSettings({
      mode: "screentone",
      type: "pattern",
      pattern: "crosshatch",
      levels: 4,
      opacity: 0.85,
      frequency: 60,
      angleDegrees: 30,
      waveAmount: 0.25,
      inkStrength: 0.9,
    });
    const lineOff: StudioBg3dLineOutputSettings = {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
      enabled: false,
    };
    const renderInput: StudioBg3dLtRasterInput = { width, height, rgba: frame.colorRgba };
    const renderCfg: StudioBg3dLtRenderSettings = { line: lineOff, tone };

    // 워밍업 1회
    resetScene3dWasmKernelCache(null);
    decodeStudioBg3dThreeRgbaDepth({ width, height, rgba: frame.depthRgba, flipY: true });
    const jsRefLayer = renderStudioBg3dLtLayers(renderInput, renderCfg).layers[0]!;
    tryWasmDecodeThreeRgbaDepthAndLuma(
      { width, height, depthRgba: frame.depthRgba, colorRgba: frame.colorRgba, flipDepthY: true },
      kernel64,
    );
    const wasmRefTone = tryWasmRenderCelOrScreentone(
      { width, height, colorRgba: frame.colorRgba, luma: frame.luma, tone },
      kernel64,
    )!;
    expect(maxByteDiff(wasmRefTone.data, jsRefLayer.data)).toBeLessThanOrEqual(1);

    const iterations = 4;
    const outDepth = new Float32Array(width * height);
    const outLuma = new Float32Array(width * height);

    resetScene3dWasmKernelCache(null);
    const jsDecodeStart = performance.now();
    for (let i = 0; i < iterations; i += 1) {
      decodeStudioBg3dThreeRgbaDepth({ width, height, rgba: frame.depthRgba, flipY: true });
      const lum = new Float32Array(width * height);
      for (let p = 0; p < width * height; p += 1) {
        const o = p * 4;
        lum[p] = (frame.colorRgba[o]! * 0.2126 + frame.colorRgba[o + 1]! * 0.7152 + frame.colorRgba[o + 2]! * 0.0722) / 255;
      }
      expect(lum[1]).toBeGreaterThanOrEqual(0);
    }
    const jsDecodeMs = (performance.now() - jsDecodeStart) / iterations;

    const wasmDecodeStart = performance.now();
    for (let i = 0; i < iterations; i += 1) {
      const dec = tryWasmDecodeThreeRgbaDepthAndLuma(
        { width, height, depthRgba: frame.depthRgba, colorRgba: frame.colorRgba, flipDepthY: true, outDepth, outLuma },
        kernel64,
      );
      expect(dec?.pixelCount).toBe(width * height);
    }
    const wasmDecodeMs = (performance.now() - wasmDecodeStart) / iterations;

    resetScene3dWasmKernelCache(null);
    const jsToneStart = performance.now();
    for (let i = 0; i < iterations; i += 1) {
      renderStudioBg3dLtLayers(renderInput, renderCfg);
    }
    const jsToneMs = (performance.now() - jsToneStart) / iterations;

    const wasmToneStart = performance.now();
    for (let i = 0; i < iterations; i += 1) {
      const res = tryWasmRenderCelOrScreentone(
        { width, height, colorRgba: frame.colorRgba, luma: outLuma, tone },
        kernel64,
      );
      expect(res?.visiblePixels).toBeGreaterThan(0);
    }
    const wasmToneMs = (performance.now() - wasmToneStart) / iterations;

    const gbufferLineCfg: StudioBg3dLtRenderSettings = {
      line: makeLineSettings({ widthPx: 1, depthOutlineOnly: false }),
      tone: { ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone, mode: "none" },
    };
    const gbufferInput: StudioBg3dLtRasterInput = {
      width,
      height,
      rgba: frame.colorRgba,
      depth: outDepth,
      normalRgba: frame.normalRgba,
    };

    resetScene3dWasmKernelCache(null);
    const jsInkStart = performance.now();
    for (let i = 0; i < iterations; i += 1) {
      const res = renderStudioBg3dLtLayers(gbufferInput, gbufferLineCfg);
      expect(res.layers.length).toBeGreaterThan(0);
    }
    const jsInkMs = (performance.now() - jsInkStart) / iterations;

    const wasmInkStart = performance.now();
    for (let i = 0; i < iterations; i += 1) {
      const ink = tryWasmExtractPackedGbufferLiveInk(
        { width, height, depth: outDepth, normalRgba: frame.normalRgba, luma: outLuma, line: gbufferLineCfg.line },
        kernel64,
      );
      expect(ink?.activePixels).toBeGreaterThan(0);
    }
    const wasmInkMs = (performance.now() - wasmInkStart) / iterations;

    expect(Number.isFinite(jsDecodeMs) && jsDecodeMs >= 0).toBe(true);
    expect(Number.isFinite(wasmDecodeMs) && wasmDecodeMs >= 0).toBe(true);
    expect(Number.isFinite(jsToneMs) && jsToneMs >= 0).toBe(true);
    expect(Number.isFinite(wasmToneMs) && wasmToneMs >= 0).toBe(true);
    expect(Number.isFinite(jsInkMs) && jsInkMs >= 0).toBe(true);
    expect(Number.isFinite(wasmInkMs) && wasmInkMs >= 0).toBe(true);
    expect(kernel64.getSlabUsedBytes()).toBe(0);

    console.info(
      `[bench 512x512] decode(depth+luma): JS=${jsDecodeMs.toFixed(2)}ms vs WASM64=${wasmDecodeMs.toFixed(2)}ms (${(jsDecodeMs / Math.max(wasmDecodeMs, 0.01)).toFixed(2)}x)`
        + ` | screentone: JS=${jsToneMs.toFixed(2)}ms vs WASM64=${wasmToneMs.toFixed(2)}ms (${(jsToneMs / Math.max(wasmToneMs, 0.01)).toFixed(2)}x)`
        + ` | gbuffer-live-ink: JS=${jsInkMs.toFixed(2)}ms vs WASM64=${wasmInkMs.toFixed(2)}ms (${(jsInkMs / Math.max(wasmInkMs, 0.01)).toFixed(2)}x)`,
    );
  });

  it("잘못된 버퍼 길이·해상도 입력은 예외 없이 null로 fail-closed 처리한다", () => {
    expect(
      tryWasmDecodeThreeRgbaDepthAndLuma({ width: 0, height: 4, depthRgba: new Uint8Array(0) }, kernel64),
    ).toBeNull();
    expect(
      tryWasmDecodeThreeRgbaDepthAndLuma({ width: 2, height: 2, depthRgba: new Uint8Array(4) }, kernel64),
    ).toBeNull();
    expect(
      tryWasmExtractPackedGbufferLiveInk(
        {
          width: 2,
          height: 2,
          depth: new Float32Array(2),
          normalRgba: new Uint8Array(16),
          line: makeLineSettings(),
        },
        kernel64,
      ),
    ).toBeNull();
    expect(
      tryWasmRenderCelOrScreentone(
        {
          width: 2,
          height: 2,
          colorRgba: new Uint8Array(16),
          luma: new Float32Array(2),
          tone: makeToneSettings(),
        },
        kernel64,
      ),
    ).toBeNull();
  });
});
