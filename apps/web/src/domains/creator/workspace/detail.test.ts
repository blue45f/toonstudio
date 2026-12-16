import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { applyDetail, type Detail } from "./detail";
import {
  attachStudioWasmSuiteAcceleratorFromBytes,
  resetStudioWasm64SuiteBootstrapForTests,
} from "../wasm64/runtime-bridge/studio-wasm64-studio-bootstrap";
import { tryWasmBoxBlurRgbF32 } from "../wasm64/runtime-bridge/studio-wasm64-production-drawing-bridge";

const SUITE64_PATH = path.resolve(
  process.cwd(),
  "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);

function makeGradientRgba(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = (x * 29 + y * 7 + 13) & 0xff;
      data[i + 1] = (x * 11 + y * 23 + 31) & 0xff;
      data[i + 2] = ((x ^ y) * 17 + 47) & 0xff;
      data[i + 3] = y % 5 === 0 ? 120 : 255;
    }
  }
  return data;
}

afterEach(() => {
  resetStudioWasm64SuiteBootstrapForTests();
});

describe("detail.ts WASM64 박스블러 브리지 동등성 및 cold 폴백", () => {
  it("cold 상태에서는 JS 폴백이 실행되고, suite 예열 후에는 WASM64와 1 LSB 이내 정합을 유지하며 알파를 보존한다", async () => {
    const width = 24;
    const height = 20;
    const baseData = makeGradientRgba(width, height);
    const configs: readonly Detail[] = [
      { type: "highPass", amount: 80, radius: 3 },
      { type: "smartSharpen", amount: 75, radius: 2 },
      { type: "highPass", amount: 100, radius: 1 },
    ];

    expect(tryWasmBoxBlurRgbF32(baseData, new Float32Array(baseData.length), width, height, 2)).toBe(false);
    const coldResults = configs.map((cfg) => {
      const img = { data: new Uint8ClampedArray(baseData), width, height };
      applyDetail(img, cfg);
      return img.data;
    });

    await attachStudioWasmSuiteAcceleratorFromBytes(readFileSync(SUITE64_PATH));
    expect(tryWasmBoxBlurRgbF32(baseData, new Float32Array(baseData.length), width, height, 2)).toBe(true);

    configs.forEach((cfg, idx) => {
      const warmImg = { data: new Uint8ClampedArray(baseData), width, height };
      applyDetail(warmImg, cfg);
      const cold = coldResults[idx]!;
      let maxDiff = 0;
      for (let i = 0; i < warmImg.data.length; i += 4) {
        expect(warmImg.data[i + 3]).toBe(baseData[i + 3]);
        for (let c = 0; c < 3; c += 1) {
          maxDiff = Math.max(maxDiff, Math.abs(warmImg.data[i + c]! - cold[i + c]!));
        }
      }
      expect(maxDiff).toBeLessThanOrEqual(1);
    });
  });

  it("WASM 상한 반경(128px) 초과 시에도 JS 폴백으로 안전하게 완료된다", async () => {
    await attachStudioWasmSuiteAcceleratorFromBytes(readFileSync(SUITE64_PATH));
    const width = 8;
    const height = 8;
    const img = { data: makeGradientRgba(width, height), width, height };
    const beforeAlpha = Array.from(img.data).filter((_, i) => i % 4 === 3);
    applyDetail(img, { type: "highPass", amount: 50, radius: 130 });
    expect(Array.from(img.data).filter((_, i) => i % 4 === 3)).toEqual(beforeAlpha);
  });
});
