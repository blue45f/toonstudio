/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  renderFusedLtLineResponsesWasm,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-extended-ops";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import type { StudioBg3dDepthProjection } from "./studio-bg3d-depth-projection";
import {
  renderStudioBg3dLtLineResponses,
  STUDIO_BG3D_LT_FUSED_WASM_MIN_PIXELS,
  tryWasmRenderFusedLtLineResponses,
  type StudioBg3dLtLineInput,
} from "./studio-bg3d-lt-line-response";
import { hasLtTransparency } from "./studio-bg3d-lt-raster-math";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  type StudioBg3dLineOutputSettings,
} from "./studio-bg3d-scene-document";

const PUBLIC_WASM_DIR = path.join(path.resolve(process.cwd()), "apps/web/public/wasm");

function readWasmBinary(fileName: string): Uint8Array {
  const fullPath = path.join(PUBLIC_WASM_DIR, fileName);
  expect(existsSync(fullPath)).toBe(true);
  const raw = readFileSync(fullPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function makeLineSettings(
  overrides: Partial<StudioBg3dLineOutputSettings> = {},
): StudioBg3dLineOutputSettings {
  return {
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.line,
    enabled: true,
    widthPx: 2.0,
    strength: 1.0,
    accuracy: 0.78,
    scaleAwareAccuracy: true,
    exteriorOutlineStrength: 1.0,
    depthEnabled: true,
    depthStrength: 0.9,
    depthOutlineOnly: false,
    smoothing: 0.5,
    textureLineEnabled: true,
    textureLineStrength: 0.75,
    creaseAngleDegrees: 38,
    hiddenLineRemoval: true,
    interiorSuppressionEnabled: false,
    interiorSuppressionStrength: 0.6,
    widthReferenceHeight: null,
    distanceWidth: null,
    ...overrides,
  };
}

interface SyntheticScene {
  readonly input: StudioBg3dLtLineInput;
  readonly luminance: Float32Array;
}

/**
 * 실제 3D 배경(전경 건물 + 계단 깊이 + 곡면 음영 + 법선 크리즈 + 텍스처 고주파 + 선택적 투명 외곽)을
 * 결정론 PRNG 없이 순수 수식으로 생성한다.
 */
function makeSyntheticScene(
  width: number,
  height: number,
  options: {
    readonly transparentBorder?: boolean;
    readonly includeDepth?: boolean;
    readonly includeNormal?: boolean;
    readonly depthProjection?: StudioBg3dDepthProjection;
    readonly linearDepthOnly?: boolean;
    readonly window?: StudioBg3dLtLineInput["window"];
  } = {},
): SyntheticScene {
  const pixelCount = width * height;
  const rgba = new Uint8ClampedArray(pixelCount * 4);
  const luminance = new Float32Array(pixelCount);
  const depth = options.includeDepth !== false ? new Float32Array(pixelCount) : undefined;
  const linearDepth = options.linearDepthOnly ? new Float32Array(pixelCount) : undefined;
  const normalRgba = options.includeNormal !== false ? new Uint8Array(pixelCount * 4) : undefined;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const off = idx * 4;
      const inBorder = options.transparentBorder && (x < 3 || x >= width - 3 || y < 2 || y >= height - 2);
      const isSemiAlpha = options.transparentBorder && !inBorder && (x === 3 || y === 2);
      const alpha = inBorder ? 0 : isSemiAlpha ? 148 : 255;

      // 다중 영역(전경 박스·경사 지붕·텍스처 줄무늬·대각선 경계)
      const diag = x * 3 + y * 2;
      const inBox = x >= Math.floor(width * 0.2) && x < Math.floor(width * 0.55)
        && y >= Math.floor(height * 0.18) && y < Math.floor(height * 0.78);
      const inPill = ((x - width * 0.72) ** 2 + (y - height * 0.52) ** 2) < (Math.min(width, height) * 0.18) ** 2;
      const stripe = ((x + y) % 5 === 0) ? 28 : 0;
      const r = inBox ? (72 + ((x * 5 + stripe) & 63)) : inPill ? (210 - (y & 31)) : (150 + ((diag * 7) & 47));
      const g = inBox ? (84 + ((y * 7) & 47)) : inPill ? (196 - (x & 31)) : (158 + (stripe & 31));
      const b = inBox ? (102 + ((x ^ y) & 31)) : inPill ? (185 + ((x + y) & 15)) : (172 - ((x * 3) & 31));
      rgba[off] = r;
      rgba[off + 1] = g;
      rgba[off + 2] = b;
      rgba[off + 3] = alpha;
      luminance[idx] = (r * 0.2126 + g * 0.7152 + b * 0.0722) / 255;

      const dVal = inBox
        ? 0.18 + (x / Math.max(1, width)) * 0.06
        : inPill
          ? 0.42 + Math.abs(y - height * 0.52) / Math.max(1, height) * 0.08
          : 0.78 + (y / Math.max(1, height)) * 0.16;
      if (depth) depth[idx] = Math.min(1, Math.max(0, dVal));
      if (linearDepth) linearDepth[idx] = Math.min(1, Math.max(0, dVal));

      if (normalRgba) {
        if (inBorder) {
          normalRgba[off + 3] = 0;
        } else if (inBox && y < Math.floor(height * 0.48)) {
          normalRgba[off] = 128; normalRgba[off + 1] = 128; normalRgba[off + 2] = 255; normalRgba[off + 3] = 255;
        } else if (inBox) {
          normalRgba[off] = 242; normalRgba[off + 1] = 132; normalRgba[off + 2] = 136; normalRgba[off + 3] = 255;
        } else if (inPill) {
          normalRgba[off] = 100; normalRgba[off + 1] = 232; normalRgba[off + 2] = 160; normalRgba[off + 3] = 255;
        } else {
          normalRgba[off] = 128; normalRgba[off + 1] = 128; normalRgba[off + 2] = 255; normalRgba[off + 3] = 255;
        }
      }
    }
  }

  return {
    input: {
      width,
      height,
      pixelCount,
      rgba,
      ...(depth ? { depth } : {}),
      ...(normalRgba ? { normalRgba } : {}),
      ...(options.depthProjection ? { depthProjection: options.depthProjection } : {}),
      ...(linearDepth ? { linearDepth, linearDepthNearMeters: 0.5, linearDepthFarMeters: 60 } : {}),
      ...(options.window ? { window: options.window } : {}),
    },
    luminance,
  };
}

function maxByteDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): { readonly maxDiff: number; readonly mismatchCount: number; readonly firstIdx: number } {
  expect(a.length).toBe(b.length);
  let maxDiff = 0;
  let mismatchCount = 0;
  let firstIdx = -1;
  for (let i = 0; i < a.length; i += 1) {
    const d = Math.abs((a[i] ?? 0) - (b[i] ?? 0));
    if (d > 0) {
      mismatchCount += 1;
      if (firstIdx < 0) firstIdx = i;
      if (d > maxDiff) maxDiff = d;
    }
  }
  return { maxDiff, mismatchCount, firstIdx };
}

describe("단일 호출 Zero-Copy 융합 정본 LT 선 반응 (WASM64/WASM32 0/255 비트 동등성 · 성능)", () => {
  let kernel64: Scene3dWasmKernel;
  let kernel32: Scene3dWasmKernel;

  beforeAll(async () => {
    kernel64 = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels-memory64.wasm"),
      { expectMemory64: true, resolvedUrl: SCENE3D_WASM64_URL, registerReady: false },
    );
    kernel32 = await loadScene3dWasmKernelFromBytes(
      readWasmBinary("studio-wasm64-scene3d-kernels.wasm"),
      { expectMemory64: false, resolvedUrl: SCENE3D_WASM32_URL, registerReady: false },
    );
  });

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  afterAll(() => {
    kernel64.dispose();
    kernel32.dispose();
  });

  it("1. 전 옵션 조합에서 WASM64 및 WASM32 융합 호출이 순수 JS 정본과 0/255 (maxDiff === 0) 완전 일치한다", () => {
    const perspProj: StudioBg3dDepthProjection = { kind: "perspective", nearMeters: 0.25, farMeters: 80 };
    const orthoProj: StudioBg3dDepthProjection = { kind: "orthographic", nearMeters: 0.5, farMeters: 50.5 };

    const scenarios: readonly {
      readonly label: string;
      readonly scene: SyntheticScene;
      readonly line: StudioBg3dLineOutputSettings;
    }[] = [
      {
        label: "opaque+depth+normal+hiddenLine+texture(smoothing=0.5)",
        scene: makeSyntheticScene(64, 48, { transparentBorder: false, includeDepth: true, includeNormal: true, depthProjection: perspProj }),
        line: makeLineSettings({ smoothing: 0.5, widthPx: 2.5, textureLineEnabled: true, hiddenLineRemoval: true }),
      },
      {
        label: "masked-alpha+smoothing=0+ignoreTransparentNeighbors+inwardOutline",
        scene: makeSyntheticScene(56, 44, { transparentBorder: true, includeDepth: true, includeNormal: true }),
        line: makeLineSettings({ smoothing: 0, widthPx: 3.0, exteriorOutlineStrength: 1.0, textureLineEnabled: true }),
      },
      {
        label: "masked-alpha+smoothing=0.85(r=2)+alphaWeightedBoxBlur+noNormal(depthCrease)",
        scene: makeSyntheticScene(52, 42, { transparentBorder: true, includeDepth: true, includeNormal: false }),
        line: makeLineSettings({ smoothing: 0.85, widthPx: 1.75, depthEnabled: true, depthOutlineOnly: false, textureLineEnabled: true }),
      },
      {
        label: "interiorSuppression+orthographic+depthOutlineOnly",
        scene: makeSyntheticScene(60, 48, { transparentBorder: true, includeDepth: true, includeNormal: true, depthProjection: orthoProj }),
        line: makeLineSettings({
          smoothing: 0.35, widthPx: 2.25, depthOutlineOnly: true,
          interiorSuppressionEnabled: true, interiorSuppressionStrength: 0.65,
          textureLineEnabled: true, textureLineStrength: 0.8,
        }),
      },
      {
        label: "distanceWidth(perspective)+interiorSuppression+inwardVariableOutline",
        scene: makeSyntheticScene(64, 48, { transparentBorder: true, includeDepth: true, includeNormal: true, depthProjection: perspProj }),
        line: makeLineSettings({
          widthPx: 1.5, smoothing: 0.5, depthEnabled: false, exteriorOutlineStrength: 1.0,
          interiorSuppressionEnabled: true, interiorSuppressionStrength: 0.55,
          distanceWidth: { nearPx: 4.5, farPx: 1.0, referenceMeters: 20 },
          textureLineEnabled: true,
        }),
      },
      {
        label: "distanceWidth(orthographic)+widthReferenceHeight+tileWindow",
        scene: makeSyntheticScene(48, 40, {
          transparentBorder: true, includeDepth: true, includeNormal: false, depthProjection: orthoProj,
          window: { x: 16, y: 12, width: 48, height: 40, fullWidth: 192, fullHeight: 160 },
        }),
        line: makeLineSettings({
          widthPx: 2.0, smoothing: 0.7, widthReferenceHeight: 80, scaleAwareAccuracy: true,
          distanceWidth: { nearPx: 3.5, farPx: 0.75, referenceMeters: 25 },
          textureLineEnabled: true, textureLineStrength: 0.6,
        }),
      },
      {
        label: "distanceWidth(linearDepth-only)+outlineWidths-buffer",
        scene: makeSyntheticScene(44, 36, { transparentBorder: true, includeDepth: false, includeNormal: false, linearDepthOnly: true }),
        line: makeLineSettings({
          widthPx: 1.25, smoothing: 0.0, depthEnabled: false,
          distanceWidth: { nearPx: 3.0, farPx: 1.0, referenceMeters: 18 },
          textureLineEnabled: false,
        }),
      },
      {
        label: "subpixel-width(0.6px)+noDepth+noTexture+widthReferenceHeight",
        scene: makeSyntheticScene(40, 32, { transparentBorder: false, includeDepth: false, includeNormal: false }),
        line: makeLineSettings({
          widthPx: 0.6, strength: 0.85, accuracy: 0.9, smoothing: 0.0,
          depthEnabled: false, hiddenLineRemoval: false, textureLineEnabled: false,
          widthReferenceHeight: 64,
        }),
      },
    ];

    for (const sc of scenarios) {
      const masked = hasLtTransparency(sc.scene.input.rgba);
      // 순수 JS 정본 기준(커널 캐시 null 보장)
      resetScene3dWasmKernelCache(null);
      const jsOut = renderStudioBg3dLtLineResponses(
        sc.scene.input, sc.scene.luminance, sc.line, masked, { preferWasm: false },
      );

      for (const kernel of [kernel64, kernel32]) {
        const label = `${sc.label} [${kernel.backend}]`;
        const wasmOut = tryWasmRenderFusedLtLineResponses(
          sc.scene.input, sc.scene.luminance, sc.line, masked, kernel,
        );
        expect(wasmOut, label).not.toBeNull();
        const mainDiff = maxByteDiff(wasmOut!.main, jsOut.main);
        expect(mainDiff, `${label}:main`).toEqual({ maxDiff: 0, mismatchCount: 0, firstIdx: -1 });
        if (jsOut.texture === null) {
          expect(wasmOut!.texture, `${label}:texture-null`).toBeNull();
        } else {
          expect(wasmOut!.texture, `${label}:texture-present`).not.toBeNull();
          const texDiff = maxByteDiff(wasmOut!.texture!, jsOut.texture);
          expect(texDiff, `${label}:texture`).toEqual({ maxDiff: 0, mismatchCount: 0, firstIdx: -1 });
        }
      }
    }
  });

  it("2. 소형 타일 자동 폴백·preferWasm 강제·커널 미로딩 fail-closed 및 상주 아레나 재사용을 검증한다", () => {
    const small = makeSyntheticScene(32, 32, { transparentBorder: false, includeDepth: true, includeNormal: true });
    const line = makeLineSettings({ textureLineEnabled: true });

    // 커널 미로딩 시 예외 없이 null / JS 정본 폴백
    resetScene3dWasmKernelCache(null);
    expect(tryWasmRenderFusedLtLineResponses(small.input, small.luminance, line, false)).toBeNull();
    const jsSmall = renderStudioBg3dLtLineResponses(small.input, small.luminance, line, false);

    // 커널 준비 상태에서 preferWasm: true 강제 실행 및 0/255 일치
    resetScene3dWasmKernelCache(kernel64);
    const forced = renderStudioBg3dLtLineResponses(small.input, small.luminance, line, false, { preferWasm: true });
    expect(maxByteDiff(forced.main, jsSmall.main).maxDiff).toBe(0);
    expect(maxByteDiff(forced.texture!, jsSmall.texture!).maxDiff).toBe(0);

    // 출력 버퍼 재사용(outMain/outTexture) 경로 검증
    const reuseMain = new Uint8ClampedArray(small.input.pixelCount);
    const reuseTex = new Uint8ClampedArray(small.input.pixelCount);
    const direct = renderFusedLtLineResponsesWasm({
      width: 32, height: 32, rgba: small.input.rgba, luminance: small.luminance,
      depth: small.input.depth, normalRgba: small.input.normalRgba,
      masked: false, widthPx: line.widthPx, strength: line.strength, accuracy: line.accuracy,
      scaleAwareAccuracy: line.scaleAwareAccuracy, exteriorOutlineStrength: line.exteriorOutlineStrength,
      depthEnabled: line.depthEnabled, depthStrength: line.depthStrength, depthOutlineOnly: line.depthOutlineOnly,
      smoothing: line.smoothing, textureLineEnabled: true, textureLineStrength: line.textureLineStrength,
      creaseAngleDegrees: line.creaseAngleDegrees, hiddenLineRemoval: line.hiddenLineRemoval,
      interiorSuppressionEnabled: false, interiorSuppressionStrength: 0.6,
      outMain: reuseMain, outTexture: reuseTex,
    }, kernel64);
    expect(direct).not.toBeNull();
    expect(direct!.main).toBe(reuseMain);
    expect(direct!.texture).toBe(reuseTex);
    expect(maxByteDiff(reuseMain, jsSmall.main).maxDiff).toBe(0);
    expect(maxByteDiff(reuseTex, jsSmall.texture!).maxDiff).toBe(0);

    // 잘못된 입력 길이 fail-closed 및 64×64 손익분기 상수 확인
    expect(
      tryWasmRenderFusedLtLineResponses({ ...small.input, pixelCount: 10 }, small.luminance, line, false, kernel64),
    ).toBeNull();
    expect(STUDIO_BG3D_LT_FUSED_WASM_MIN_PIXELS).toBe(4_096);
    // 초소형 타일(32×32 < 4096px)은 기본 호출 시 JS 경로로 무회귀 폴백하며 동일 결과 보장
    const autoSmall = renderStudioBg3dLtLineResponses(small.input, small.luminance, line, false);
    expect(maxByteDiff(autoSmall.main, jsSmall.main).maxDiff).toBe(0);
    expect(maxByteDiff(autoSmall.texture!, jsSmall.texture!).maxDiff).toBe(0);
  });

  it("3. 256×256 · 512×512 · 1024×1024 해상도에서 순수 JS vs WASM64 상주 아레나 융합 속도와 0/255 동등성을 실측한다", () => {
    const proj: StudioBg3dDepthProjection = { kind: "perspective", nearMeters: 0.2, farMeters: 100 };
    const fullLine = makeLineSettings({
      widthPx: 2.0, smoothing: 0.5, depthEnabled: true, depthOutlineOnly: false,
      hiddenLineRemoval: true, interiorSuppressionEnabled: true, interiorSuppressionStrength: 0.6,
      textureLineEnabled: true, textureLineStrength: 0.75,
    });
    const lightLine = makeLineSettings({
      widthPx: 1.5, smoothing: 0, depthEnabled: false, hiddenLineRemoval: false,
      interiorSuppressionEnabled: false, textureLineEnabled: false,
    });

    const sizes: readonly (readonly [number, number, number])[] = [
      [64, 64, 12],
      [128, 128, 8],
      [256, 256, 6],
      [512, 512, 4],
      [1024, 1024, 2],
    ];
    const fullSummary: string[] = [];
    const lightSummary: string[] = [];

    for (const [w, h, iters] of sizes) {
      const scene = makeSyntheticScene(w, h, {
        transparentBorder: false, includeDepth: true, includeNormal: true, depthProjection: proj,
      });

      // 워밍업 1회 + 0/255 비트 동등성 확인
      resetScene3dWasmKernelCache(null);
      const jsRef = renderStudioBg3dLtLineResponses(scene.input, scene.luminance, fullLine, false, { preferWasm: false });
      const wasmRef = tryWasmRenderFusedLtLineResponses(scene.input, scene.luminance, fullLine, false, kernel64)!;
      expect(maxByteDiff(wasmRef.main, jsRef.main).maxDiff, `${w}x${h}:main`).toBe(0);
      expect(maxByteDiff(wasmRef.texture!, jsRef.texture!).maxDiff, `${w}x${h}:tex`).toBe(0);

      // 순수 JS 실측 (풀 파이프라인)
      resetScene3dWasmKernelCache(null);
      const jsStart = performance.now();
      for (let i = 0; i < iters; i += 1) {
        renderStudioBg3dLtLineResponses(scene.input, scene.luminance, fullLine, false, { preferWasm: false });
      }
      const jsMs = (performance.now() - jsStart) / iters;

      // WASM64 단일 호출 상주 아레나 실측 (풀 파이프라인)
      resetScene3dWasmKernelCache(kernel64);
      const wasmStart = performance.now();
      for (let i = 0; i < iters; i += 1) {
        const res = renderStudioBg3dLtLineResponses(scene.input, scene.luminance, fullLine, false, { preferWasm: true, kernel: kernel64 });
        expect(res.main.length).toBe(w * h);
      }
      const wasmMs = (performance.now() - wasmStart) / iters;
      fullSummary.push(`${w}x${h}: JS=${jsMs.toFixed(2)}ms vs WASM64=${wasmMs.toFixed(2)}ms (${(jsMs / Math.max(wasmMs, 0.001)).toFixed(2)}x)`);

      // 경량(휘도 능선+스트로크 전용) 손익분기 실측
      if (w <= 512) {
        resetScene3dWasmKernelCache(null);
        renderStudioBg3dLtLineResponses(scene.input, scene.luminance, lightLine, false, { preferWasm: false });
        const jsLStart = performance.now();
        for (let i = 0; i < iters; i += 1) {
          renderStudioBg3dLtLineResponses(scene.input, scene.luminance, lightLine, false, { preferWasm: false });
        }
        const jsLMs = (performance.now() - jsLStart) / iters;

        resetScene3dWasmKernelCache(kernel64);
        renderStudioBg3dLtLineResponses(scene.input, scene.luminance, lightLine, false, { preferWasm: true, kernel: kernel64 });
        const wasmLStart = performance.now();
        for (let i = 0; i < iters; i += 1) {
          renderStudioBg3dLtLineResponses(scene.input, scene.luminance, lightLine, false, { preferWasm: true, kernel: kernel64 });
        }
        const wasmLMs = (performance.now() - wasmLStart) / iters;
        lightSummary.push(`${w}x${h}: JS=${jsLMs.toFixed(2)}ms vs WASM64=${wasmLMs.toFixed(2)}ms (${(jsLMs / Math.max(wasmLMs, 0.001)).toFixed(2)}x)`);
      }

      // 손익분기 해상도 이상에서 기본 호출(preferWasm 미지정) 자동 활성화 검증
      if (w * h >= STUDIO_BG3D_LT_FUSED_WASM_MIN_PIXELS) {
        resetScene3dWasmKernelCache(kernel64);
        const autoRes = renderStudioBg3dLtLineResponses(scene.input, scene.luminance, fullLine, false);
        expect(maxByteDiff(autoRes.main, jsRef.main).maxDiff).toBe(0);
        expect(maxByteDiff(autoRes.texture!, jsRef.texture!).maxDiff).toBe(0);
      }

      expect(Number.isFinite(jsMs) && Number.isFinite(wasmMs)).toBe(true);
    }

    console.info(`[bench lt-fused:full] ${fullSummary.join(" | ")}`);
    console.info(`[bench lt-fused:light] ${lightSummary.join(" | ")}`);
  });
});
