/// <reference types="node" />
import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  applyStudioAdjustmentPixels,
  STUDIO_ADJUSTMENT_EXECUTOR_KINDS,
} from "../../filter/studio-adjustment-executor";
import { dodgeBurnStroke } from "../../workspace/dodge-burn";
import { scanFloodRegionMask } from "../../workspace/flood-fill";
import { applyHealCloneDabs } from "../../workspace/heal-clone";
import { applyLiquifyDisplacement, buildLiquifyDisplacementField } from "../../studio-liquify";
import { delaunayTriangulate } from "../../workspace/puppet-warp";
import { smudgeStroke } from "../../workspace/smudge";
import {
  attachStudioWasmDrawingToolsFromBytes,
  getStudioWasmDrawingToolsTelemetry,
  resetStudioWasmDrawingToolsBridge,
  setStudioWasmDrawingToolsAccelerationEnabled,
} from "./studio-wasm64-drawing-tools-bridge";
import { inspectWasmBinaryMemorySection } from "./wasm64-memory64-abi-adapter";

const MEMORY64_SUITE_PATH = path.resolve(
  import.meta.dirname,
  "../../../../../public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);

function makeTestPattern(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      data[i] = (x * 19 + y * 7 + 31) & 0xff;
      data[i + 1] = (x * 5 + y * 23 + 90) & 0xff;
      data[i + 2] = ((x ^ y) * 13 + 140) & 0xff;
      data[i + 3] = 255;
    }
  }
  return data;
}

describe("Studio 프로 드로잉 툴 Native wasm64(memory64) 실런타임 통합 및 Fail-Closed 동치 검증", () => {
  let memory64Bytes: Uint8Array;

  beforeAll(() => {
    memory64Bytes = new Uint8Array(readFileSync(MEMORY64_SUITE_PATH));
    const section = inspectWasmBinaryMemorySection(memory64Bytes);
    expect(section.isMemory64).toBe(true);
    expect(section.flags).toBe(0x04);
  });

  afterEach(() => {
    resetStudioWasmDrawingToolsBridge();
  });

  it("memory64 바이너리 장착 시 64비트 주소 공간과 실행 카운터가 기록되고 비활성화 시 JS 참조와 일치한다", async () => {
    const telemetry = await attachStudioWasmDrawingToolsFromBytes(memory64Bytes, {
      wasmUrl: "/wasm/studio-wasm64-extended-suite-memory64.wasm",
    });
    expect(telemetry.wasmReady).toBe(true);
    expect(telemetry.addressBits).toBe(64);
    expect(telemetry.memory64Active).toBe(true);

    const w = 16;
    const h = 16;
    const base = makeTestPattern(w, h);

    // 1. Flood / Magic Wand region scan
    const maskWasm = scanFloodRegionMask(base, w, h, 4, 4, 45);
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    const maskJs = scanFloodRegionMask(base, w, h, 4, 4, 45);
    expect(Array.from(maskWasm)).toEqual(Array.from(maskJs));

    // 2. Smudge stroke
    const smudgeWasmImg = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const smudgeJsImg = { width: w, height: h, data: new Uint8ClampedArray(base) };
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    smudgeStroke(smudgeWasmImg.data, w, h, [{ x: 3, y: 3 }, { x: 11, y: 10 }], 4, 0.65, {
      hardness: 0.5,
      fingerPaintColor: { r: 220, g: 40, b: 80, a: 255 },
      fingerPaintAmount: 0.35,
    });
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    smudgeStroke(smudgeJsImg.data, w, h, [{ x: 3, y: 3 }, { x: 11, y: 10 }], 4, 0.65, {
      hardness: 0.5,
      fingerPaintColor: { r: 220, g: 40, b: 80, a: 255 },
      fingerPaintAmount: 0.35,
    });
    for (let i = 0; i < base.length; i += 1) {
      expect(Math.abs(smudgeWasmImg.data[i]! - smudgeJsImg.data[i]!)).toBeLessThanOrEqual(1);
    }

    // 3. Dodge / Burn stroke
    const dodgeWasmImg = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const dodgeJsImg = { width: w, height: h, data: new Uint8ClampedArray(base) };
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    dodgeBurnStroke(dodgeWasmImg.data, w, h, [{ x: 4, y: 5 }, { x: 12, y: 11 }], {
      mode: "dodge",
      range: "midtones",
      sponge: "saturate",
      exposure: 0.5,
      radiusPx: 4,
      hardness: 0.4,
      protectTones: true,
    });
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    dodgeBurnStroke(dodgeJsImg.data, w, h, [{ x: 4, y: 5 }, { x: 12, y: 11 }], {
      mode: "dodge",
      range: "midtones",
      sponge: "saturate",
      exposure: 0.5,
      radiusPx: 4,
      hardness: 0.4,
      protectTones: true,
    });
    for (let i = 0; i < base.length; i += 1) {
      expect(Math.abs(dodgeWasmImg.data[i]! - dodgeJsImg.data[i]!)).toBeLessThanOrEqual(1);
    }

    // 4. Heal / Clone dabs
    const healSrc = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const healWasmDst = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const healJsDst = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const dabs = [
      { srcX: 3, srcY: 3, destX: 9, destY: 9 },
      { srcX: 5, srcY: 4, destX: 11, destY: 10 },
    ];
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    applyHealCloneDabs(healSrc, healWasmDst, dabs, 3, 0.5, 0.85, "heal");
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    applyHealCloneDabs(healSrc, healJsDst, dabs, 3, 0.5, 0.85, "heal");
    for (let i = 0; i < base.length; i += 1) {
      expect(Math.abs(healWasmDst.data[i]! - healJsDst.data[i]!)).toBeLessThanOrEqual(1);
    }

    // 5. Liquify displacement field rendering
    const field = buildLiquifyDisplacementField(
      [{ x: 4, y: 4 }, { x: 11, y: 10 }],
      5,
      0.7,
      w,
      h,
      { mode: "push" },
    );
    expect(field).not.toBeNull();
    const liqWasmDst = { width: w, height: h, data: new Uint8ClampedArray(base) };
    const liqJsDst = { width: w, height: h, data: new Uint8ClampedArray(base) };
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    applyLiquifyDisplacement(healSrc, liqWasmDst, field!);
    setStudioWasmDrawingToolsAccelerationEnabled(false);
    applyLiquifyDisplacement(healSrc, liqJsDst, field!);
    for (let i = 0; i < base.length; i += 1) {
      expect(Math.abs(liqWasmDst.data[i]! - liqJsDst.data[i]!)).toBeLessThanOrEqual(1);
    }

    // 6. Puppet Warp 2D Delaunay triangulation
    setStudioWasmDrawingToolsAccelerationEnabled(true);
    const trisWasm = delaunayTriangulate([
      { x: 0, y: 0 },
      { x: 16, y: 0 },
      { x: 16, y: 16 },
      { x: 0, y: 16 },
      { x: 8, y: 7 },
    ]);
    expect(trisWasm.length).toBe(4);
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount).toBeGreaterThanOrEqual(6);
  });

  it("래스터 보정 10종(3D .cube LUT 포함)이 memory64 경로와 JS 폴백에서 0~1 LSB 이내로 일치한다", async () => {
    await attachStudioWasmDrawingToolsFromBytes(memory64Bytes);
    const w = 8;
    const h = 8;
    const base = makeTestPattern(w, h);
    const cubeText = [
      "LUT_3D_SIZE 2",
      "0 0 0",
      "1 0 0",
      "0 1 0",
      "1 1 0",
      "0 0 1",
      "1 0 1",
      "0 1 1",
      "1 1 1",
    ].join("\n");
    const lutBytes = Array.from(cubeText, (ch) => ch.charCodeAt(0));

    const paramTable = {
      "brightness-contrast": { brightness: 24, contrast: 18 },
      exposure: { exposure: 0.5, gamma: 1.25, offset: 0.0625 },
      vibrance: { vibrance: 35, saturation: -15 },
      invert: {},
      posterize: { levels: 5 },
      threshold: { level: 132 },
      "black-white": { reds: 50, yellows: 70, useTint: true, tintColor: "#d8b48a" },
      "photo-filter": { color: "#ec8a00", density: 40, preserveLuminosity: true },
      "selective-color": { mode: "relative", "range.reds": [20, -10, 15, 5], "range.neutrals": [-5, 0, 10, 0] },
      "color-lookup": { lutBytes },
    } as const;

    const beforeExec = getStudioWasmDrawingToolsTelemetry().wasmExecCount;
    for (const kind of STUDIO_ADJUSTMENT_EXECUTOR_KINDS) {
      const wasmImg = { width: w, height: h, data: new Uint8ClampedArray(base) };
      const jsImg = { width: w, height: h, data: new Uint8ClampedArray(base) };
      const params = paramTable[kind];

      setStudioWasmDrawingToolsAccelerationEnabled(true);
      expect(applyStudioAdjustmentPixels(wasmImg, kind, params)).toBe(true);

      setStudioWasmDrawingToolsAccelerationEnabled(false);
      expect(applyStudioAdjustmentPixels(jsImg, kind, params)).toBe(true);

      for (let i = 0; i < base.length; i += 1) {
        expect(Math.abs(wasmImg.data[i]! - jsImg.data[i]!)).toBeLessThanOrEqual(1);
      }
    }
    expect(getStudioWasmDrawingToolsTelemetry().wasmExecCount - beforeExec).toBe(
      STUDIO_ADJUSTMENT_EXECUTOR_KINDS.length,
    );
  });
});
