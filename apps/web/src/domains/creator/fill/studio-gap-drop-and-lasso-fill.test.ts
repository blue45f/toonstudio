import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS } from "../studio-advanced-fill-settings";
import { planStudioAdvancedFillGuard, tryBinaryLineartGpuGapCloseFill } from "../studio-advanced-fill-browser";
import { COLORIZE_MASK_DEFAULT_PARAMS, createColorizeMaskState } from "../studio-colorize-mask";

import { createStudioColorizeMaskHostCommands, type StudioColorizeImageEl } from "./studio-colorize-mask-host";
import {
  cleanupAssociatedShadowAndTrace,
  expandOrContractSelectionMask,
  isBinaryLineartBuffer,
  runBinaryLineartGapCloseFastPath,
  runGapClosingColorDrop,
  runInstantLassoFill,
} from "./studio-gap-drop-and-lasso-fill";

import type { AdvancedFillImageDataLike } from "../studio-advanced-fill";

function makeOpenGapBox(width = 32, height = 32): AdvancedFillImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    data[i * 4] = 255;
    data[i * 4 + 1] = 255;
    data[i * 4 + 2] = 255;
    data[i * 4 + 3] = 255;
  }
  const ink = (x: number, y: number) => {
    const off = (y * width + x) * 4;
    data[off] = 0;
    data[off + 1] = 0;
    data[off + 2] = 0;
    data[off + 3] = 255;
  };
  for (let x = 6; x <= 25; x += 1) {
    if (x < 14 || x > 16) ink(x, 6); // 3px 틈
    ink(x, 25);
  }
  for (let y = 6; y <= 25; y += 1) {
    ink(6, y);
    ink(25, y);
  }
  return { width, height, data };
}

describe("studio-gap-drop-and-lasso-fill", () => {
  it("이진 선화를 감지하고 WebGPU/TypedArray 자동 플랫팅 틈새닫기 고속 경로를 실행한다", async () => {
    const lineart = makeOpenGapBox();
    expect(isBinaryLineartBuffer(lineart)).toBe(true);

    const fast = await runBinaryLineartGapCloseFastPath({
      lineart,
      gapClosePx: 3,
      seeds: [{ x: 15, y: 15, color: [220, 40, 60, 255] }],
    });
    expect(fast.leakedToBorder).toBe(false);
    expect(fast.filledPixelCount).toBeGreaterThan(150);
    expect(fast.bridgedPixelCount).toBeGreaterThan(0);

    const drop = await runGapClosingColorDrop({
      target: lineart,
      seed: { x: 15, y: 15 },
      fill: [220, 40, 60, 255],
      gapCloseRadiusPx: 3,
      expandPx: 0,
    });
    expect(drop.ok).toBe(true);
    expect(drop.filledPixelCount).toBeGreaterThan(150);
    // 외부 (1,1) 은 누출되지 않는다.
    expect(drop.imageData.data[(1 * 32 + 1) * 4]).toBe(255);
    expect(drop.imageData.data[(15 * 32 + 15) * 4]).toBe(220);
  });

  it("올가미 즉시 채우기(fill/erase)와 선택 영역 확장/축소(EDT)가 정밀 동작한다", () => {
    const canvas: AdvancedFillImageDataLike = {
      width: 24,
      height: 24,
      data: new Uint8ClampedArray(24 * 24 * 4),
    };
    const filled = runInstantLassoFill({
      target: canvas,
      points: [
        { x: 4, y: 4 },
        { x: 19, y: 4 },
        { x: 19, y: 19 },
        { x: 4, y: 19 },
      ],
      fill: [30, 140, 230, 255],
      mode: "fill",
    });
    expect(filled.changed).toBe(true);
    expect(filled.affectedPixelCount).toBeGreaterThan(100);

    const expanded = expandOrContractSelectionMask(filled.mask, 24, 24, 2);
    expect(expanded.afterPixelCount).toBeGreaterThan(expanded.beforePixelCount);

    const contracted = expandOrContractSelectionMask(filled.mask, 24, 24, -2);
    expect(contracted.afterPixelCount).toBeLessThan(contracted.beforePixelCount);

    const erased = runInstantLassoFill({
      target: filled.imageData,
      points: [
        { x: 8, y: 8 },
        { x: 15, y: 8 },
        { x: 15, y: 15 },
        { x: 8, y: 15 },
      ],
      fill: [0, 0, 0, 0],
      mode: "erase",
    });
    expect(erased.changed).toBe(true);
    expect(erased.imageData.data[(11 * 24 + 11) * 4 + 3]).toBe(0);
  });

  it("연관 그림자·반사trace 정리 보조가 전경은 보존하면서 반투명 그림자와 고립 티끌을 제거한다", () => {
    const width = 20;
    const height = 20;
    const data = new Uint8ClampedArray(width * height * 4);
    const fgMask = new Uint8Array(width * height);

    // 전경 4x4 (x: 8..11, y: 8..11)
    for (let y = 8; y <= 11; y += 1) {
      for (let x = 8; x <= 11; x += 1) {
        const idx = y * width + x;
        fgMask[idx] = 1;
        data.set([240, 100, 80, 255], idx * 4);
      }
    }
    // 인접 그림자 픽셀 (12, 10) 반투명 어두움
    data.set([20, 20, 30, 80], (10 * width + 12) * 4);
    // 고립 반사/trace 2px 티끌 (15, 10) & (16, 10)
    data.set([200, 220, 255, 220], (10 * width + 15) * 4);
    data.set([200, 220, 255, 220], (10 * width + 16) * 4);

    const cleaned = cleanupAssociatedShadowAndTrace({ width, height, data }, fgMask);
    expect(cleaned.cleanedPixelCount).toBe(3);
    expect(cleaned.removedTraceRegionCount).toBe(1);
    expect(cleaned.imageData.data[(10 * width + 10) * 4 + 3]).toBe(255);
    expect(cleaned.imageData.data[(10 * width + 12) * 4 + 3]).toBe(0);
    expect(cleaned.imageData.data[(10 * width + 15) * 4 + 3]).toBe(0);
  });

  it("studio-advanced-fill-browser 및 studio-colorize-mask-host(bakeMask)가 동적 자동 플랫팅 고속 경로로 실연결된다", async () => {
    const lineart = makeOpenGapBox(32, 32);
    const targetBlank: AdvancedFillImageDataLike = {
      width: 32,
      height: 32,
      data: new Uint8ClampedArray(32 * 32 * 4),
    };
    const fastBrowser = await tryBinaryLineartGpuGapCloseFill({
      target: targetBlank,
      referenceImage: lineart,
      seed: { x: 15, y: 15 },
      fill: [45, 190, 120, 255],
      settings: { ...DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS, closeGapPx: 3 },
      guard: planStudioAdvancedFillGuard(DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS),
    });
    expect(fastBrowser.handled).toBe(true);
    expect(fastBrowser.blockedReason).toBeNull();
    expect(fastBrowser.diagnostics?.paintedPixelCount).toBeGreaterThan(150);

    const selected: StudioColorizeImageEl = {
      id: "line-1",
      type: "image",
      src: "data:image/png;base64,line",
      x: 0,
      y: 0,
      width: 32,
      height: 32,
      rotation: 0,
      opacity: 1,
      name: "선화",
      colorizeMaskEnabled: true,
      colorizeMask: createColorizeMaskState(
        [{ id: "h1", colorHex: "#ff3366", points: [{ x: 15, y: 15 }], radiusPx: 2 }],
        { ...COLORIZE_MASK_DEFAULT_PARAMS, gapCloseHintPx: 3 },
      ),
    };
    let committed = 0;
    const cmds = createStudioColorizeMaskHostCommands({
      selected,
      elements: [selected],
      patchEl: vi.fn(),
      commit: () => {
        committed += 1;
        return true;
      },
      setSelectedId: vi.fn(),
      createId: () => "baked-gpu-1",
      decodeSource: async () => lineart,
      encodePng: () => "data:image/png;base64,baked",
    });
    const res = await cmds.bakeMask(selected.src, { fillIsolatedPinholesMaxArea: 0 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(committed).toBe(1);
    expect(res.sealedGapCount).toBeGreaterThan(0);
    expect(res.paintedPixelCount).toBeGreaterThan(150);
  });
});
