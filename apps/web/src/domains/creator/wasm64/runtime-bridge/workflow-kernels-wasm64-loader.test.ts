/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { interpolateBrushStudioV7CentripetalSegment } from "../../brush/stroke-sandbox/brush-studio-advanced-physics";
import { detectPanels } from "../../panel-detect/panel-detect-core";
import { FixtureImage, PASTEL, WHITE } from "../../panel-detect/panel-detect-fixtures";
import {
  getPanelDetectWasmRuntime,
  registerPanelDetectWasmRuntime,
} from "../../panel-detect/panel-detect-raster";
import {
  getStudioAutoColorHintsWasmRuntime,
  planStudioAutoColorHints,
  registerStudioAutoColorHintsWasmRuntime,
  type StudioAutoColorHintRgba,
} from "../../studio-auto-color-hints";
import {
  alignWorkflowScratchBytes,
  createWorkflowKernelsFromBytes,
  createWorkflowKernelsJsFallbackRuntime,
  getRegisteredWorkflowKernelsRuntime,
  inspectWasmBinaryMemorySection,
  loadWorkflowKernelsRuntime,
  registerWorkflowKernelsRuntime,
  STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL,
  STUDIO_WASM64_WORKFLOW_KERNELS_URL,
  WASM_MEMORY64_FLAG,
  warmWorkflowKernelsRuntime,
  WORKFLOW_KERNELS_EXPECTED_ABI,
  type WorkflowKernelsRuntime,
} from "./workflow-kernels-wasm64-loader";

const REPO_ROOT = path.resolve(process.cwd());
const PUBLIC_WASM_DIR = path.join(REPO_ROOT, "apps/web/public/wasm");

function readWasmBinary(fileName: string): Uint8Array {
  const fullPath = path.join(PUBLIC_WASM_DIR, fileName);
  expect(existsSync(fullPath)).toBe(true);
  const raw = readFileSync(fullPath);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

function makeWasmResponse(bytes: Uint8Array): Response {
  return new Response(bytes.slice().buffer, {
    status: 200,
    headers: { "content-type": "application/wasm", "content-length": String(bytes.byteLength) },
  });
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe("실물 Rust #![no_std]+alloc Workflow-Kernels (wasm64 memory64 + wasm32) 및 프론트엔드 슬롯 통합", () => {
  let wasm64Bytes: Uint8Array;
  let wasm32Bytes: Uint8Array;
  let rt64: WorkflowKernelsRuntime;
  let rt32: WorkflowKernelsRuntime;
  let rtJs: WorkflowKernelsRuntime;

  beforeAll(async () => {
    wasm64Bytes = readWasmBinary("studio-wasm64-workflow-kernels-memory64.wasm");
    wasm32Bytes = readWasmBinary("studio-wasm64-workflow-kernels.wasm");
    rt64 = await createWorkflowKernelsFromBytes(wasm64Bytes, {
      expectMemory64: true,
      resolvedUrl: STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL,
    });
    rt32 = await createWorkflowKernelsFromBytes(wasm32Bytes, {
      expectMemory64: false,
      resolvedUrl: STUDIO_WASM64_WORKFLOW_KERNELS_URL,
    });
    rtJs = createWorkflowKernelsJsFallbackRuntime("test-oracle");
  });

  afterEach(() => {
    registerWorkflowKernelsRuntime(null);
    registerStudioAutoColorHintsWasmRuntime(null);
    registerPanelDetectWasmRuntime(null);
  });

  afterAll(() => {
    rt64.dispose();
    rt32.dispose();
    rtJs.dispose();
  });

  it("1. 두 .wasm 바이너리의 Section 5 플래그(0x04/0x00), 로컬 경로 미포함, BigInt/Number 듀얼 포인터를 검증한다", () => {
    const sec64 = inspectWasmBinaryMemorySection(wasm64Bytes);
    const sec32 = inspectWasmBinaryMemorySection(wasm32Bytes);
    expect((sec64.flags ?? 0) & WASM_MEMORY64_FLAG).toBe(WASM_MEMORY64_FLAG);
    expect(sec64.isMemory64).toBe(true);
    expect(sec32.flags).toBe(0x00);
    expect(sec32.isMemory64).toBe(false);

    for (const bytes of [wasm64Bytes, wasm32Bytes]) {
      const latin1 = Buffer.from(bytes).toString("latin1");
      for (const marker of ["/Users/", "/home/", "\\Users\\"]) {
        expect(latin1.includes(marker)).toBe(false);
      }
    }

    expect(rt64.getMetadata()).toMatchObject({
      backend: "wasm64",
      addressBits: 64,
      memory64Active: true,
      abiVersion: WORKFLOW_KERNELS_EXPECTED_ABI,
    });
    expect(rt32.getMetadata()).toMatchObject({
      backend: "wasm32",
      addressBits: 32,
      memory64Active: false,
      abiVersion: WORKFLOW_KERNELS_EXPECTED_ABI,
    });

    const dual64 = rt64.getDualPointerAdapter()!;
    const ptr64 = dual64.allocPtr(128, 32);
    expect(typeof ptr64).toBe("bigint");
    expect(Number(ptr64) % 32).toBe(0);
    dual64.freePtr(ptr64, 128, 32);

    const dual32 = rt32.getDualPointerAdapter()!;
    const ptr32 = dual32.allocPtr(128, 32);
    expect(typeof ptr32).toBe("number");
    expect(Number(ptr32) % 32).toBe(0);
    dual32.freePtr(ptr32, 128, 32);

    // 2GiB+ 선형 메모리 스크래치 정렬이 32비트 부호 절삭(음수화) 없이 16B 단위로 올림되는지 확인
    expect(alignWorkflowScratchBytes(0)).toBe(16);
    expect(alignWorkflowScratchBytes(1)).toBe(16);
    expect(alignWorkflowScratchBytes(17)).toBe(32);
    expect(alignWorkflowScratchBytes(0x8000_0000)).toBe(0x8000_0000);
    expect(alignWorkflowScratchBytes(0x8000_0001)).toBe(0x8000_0010);
    expect(alignWorkflowScratchBytes(4_294_967_297)).toBe(4_294_967_312);

    // wasm32/wasm64 FFI 경계에서 steps_per_segment=0xffff_ffff, include_endpoint=1 오버플로 차단(-5)
    const seg64 = dual64.allocPtr(32, 16);
    const out64 = dual64.allocPtr(16, 16);
    try {
      const cat64 = dual64.rawExports.wasm_workflow_eval_catmull_rom_batch as (
        s: bigint,
        c: number,
        st: number,
        ep: number,
        o: bigint,
      ) => number;
      expect(cat64(dual64.toPtrArg(seg64) as bigint, 1, 0xffff_ffff, 1, dual64.toPtrArg(out64) as bigint)).toBe(-5);
    } finally {
      dual64.freePtr(seg64, 32, 16);
      dual64.freePtr(out64, 16, 16);
    }

    const seg32 = dual32.allocPtr(32, 16);
    const out32 = dual32.allocPtr(16, 16);
    try {
      const cat32 = dual32.rawExports.wasm_workflow_eval_catmull_rom_batch as (
        s: number,
        c: number,
        st: number,
        ep: number,
        o: number,
      ) => number;
      expect(cat32(dual32.toPtrArg(seg32) as number, 1, 0xffff_ffff, 1, dual32.toPtrArg(out32) as number)).toBe(-5);
    } finally {
      dual32.freePtr(seg32, 32, 16);
      dual32.freePtr(out32, 16, 16);
    }
  });

  it("2. auto 로드·폴백 순서(wasm64 -> wasm32 -> js)와 warmWorkflowKernelsRuntime 슬롯 등록을 검증한다", async () => {
    const seen64: string[] = [];
    const loaded64 = await loadWorkflowKernelsRuntime({
      fetchFn: async (input) => {
        const url = String(input);
        seen64.push(url);
        return url === STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL
          ? makeWasmResponse(wasm64Bytes)
          : new Response(null, { status: 404 });
      },
    });
    try {
      expect(seen64).toEqual([STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL]);
      expect(loaded64.backend).toBe("wasm64");
    } finally {
      loaded64.dispose();
    }

    const seen32: string[] = [];
    const loaded32 = await warmWorkflowKernelsRuntime({
      fetchFn: async (input) => {
        const url = String(input);
        seen32.push(url);
        return url === STUDIO_WASM64_WORKFLOW_KERNELS_URL
          ? makeWasmResponse(wasm32Bytes)
          : new Response(null, { status: 404 });
      },
    });
    try {
      expect(seen32).toEqual([
        STUDIO_WASM64_WORKFLOW_KERNELS_MEMORY64_URL,
        STUDIO_WASM64_WORKFLOW_KERNELS_URL,
      ]);
      expect(loaded32.backend).toBe("wasm32");
      expect(getRegisteredWorkflowKernelsRuntime()).toBe(loaded32);
      expect(getStudioAutoColorHintsWasmRuntime()).toBe(loaded32);
      expect(getPanelDetectWasmRuntime()).toBe(loaded32);
    } finally {
      loaded32.dispose();
    }

    const loadedJs = await loadWorkflowKernelsRuntime({
      fetchFn: async () => new Response(null, { status: 404 }),
    });
    expect(loadedJs.backend).toBe("js");
    expect(loadedJs.getMetadata().fallbackReason).toContain("wasm-load-fallback");
  });

  it("3. labelAutoColorRegions · panelInkProjection · aabbSweep · catmullRom · crc32 에서 wasm64/wasm32/js가 100% 일치한다", () => {
    const rng = createRng(20261215);
    const w = 64;
    const h = 48;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const o = (y * w + x) * 4;
        if (x === 20 || y === 24 || (x === y && x < 20)) {
          rgba[o] = 10; rgba[o + 1] = 12; rgba[o + 2] = 15; rgba[o + 3] = 255;
        } else if (x === 40) {
          rgba[o] = 0; rgba[o + 1] = 0; rgba[o + 2] = 0; rgba[o + 3] = rng() > 0.5 ? 32 : 31;
        } else if (x > 45 && y < 12) {
          rgba[o] = 0; rgba[o + 1] = 0; rgba[o + 2] = 0; rgba[o + 3] = 0;
        } else {
          rgba[o] = 250; rgba[o + 1] = 248; rgba[o + 2] = 242; rgba[o + 3] = 255;
        }
      }
    }

    for (const conn of [4, 8] as const) {
      const r64 = rt64.labelAutoColorRegions(rgba, w, h, 32, 0, conn, 512);
      const r32 = rt32.labelAutoColorRegions(rgba, w, h, 32, 0, conn, 512);
      const rJs = rtJs.labelAutoColorRegions(rgba, w, h, 32, 0, conn, 512);
      expect(r64.componentCount).toBe(rJs.componentCount);
      expect(r64.boundaryPixelCount).toBe(rJs.boundaryPixelCount);
      expect(Array.from(r64.labels)).toEqual(Array.from(rJs.labels));
      expect(Array.from(r64.summaries)).toEqual(Array.from(rJs.summaries));
      expect(Array.from(r32.labels)).toEqual(Array.from(rJs.labels));
      expect(Array.from(r32.summaries)).toEqual(Array.from(rJs.summaries));
    }

    for (const step of [1, 3] as const) {
      for (const mode of ["color", "transparent"] as const) {
        const p64 = rt64.computePanelInkProjection(rgba, w, h, step, mode, 250, 248, 242, 24);
        const p32 = rt32.computePanelInkProjection(rgba, w, h, step, mode, 250, 248, 242, 24);
        const pJs = rtJs.computePanelInkProjection(rgba, w, h, step, mode, 250, 248, 242, 24);
        expect(p64.totalInk).toBe(pJs.totalInk);
        expect(Array.from(p64.mask)).toEqual(Array.from(pJs.mask));
        expect(Array.from(p64.rowInkCounts)).toEqual(Array.from(pJs.rowInkCounts));
        expect(Array.from(p64.colInkCounts)).toEqual(Array.from(pJs.colInkCounts));
        expect(Array.from(p32.mask)).toEqual(Array.from(pJs.mask));
      }
    }

    const rects = Float32Array.from({ length: 12 * 4 }, () => Math.round(rng() * 200));
    const prot = Float32Array.from({ length: 48 * 4 }, (_, i) =>
      i % 4 >= 2 ? 24 + Math.round(rng() * 30) : Math.round(rng() * 200),
    );
    const a64 = rt64.sweepAabbOverlaps(rects, prot, 6, 1);
    const a32 = rt32.sweepAabbOverlaps(rects, prot, 6, 1);
    const aJs = rtJs.sweepAabbOverlaps(rects, prot, 6, 1);
    expect(a64.totalOverlaps).toBe(aJs.totalOverlaps);
    expect(Array.from(a64.overlapCounts)).toEqual(Array.from(aJs.overlapCounts));
    expect(Array.from(a32.overlapCounts)).toEqual(Array.from(aJs.overlapCounts));
    for (let i = 0; i < a64.overlapAreas.length; i += 1) {
      expect(Math.abs(a64.overlapAreas[i]! - aJs.overlapAreas[i]!)).toBeLessThan(1e-2);
    }

    // Barry-Goldman Centripetal Catmull-Rom: TS V7 오라클 및 JS 오라클 대비 1e-4 이내 일치
    const seg = new Float32Array([10, 15, 45, 90, 120, 75, 190, 140]);
    const c64 = rt64.evalCatmullRomBatch(seg, 6, true);
    const c32 = rt32.evalCatmullRomBatch(seg, 6, true);
    const cJs = rtJs.evalCatmullRomBatch(seg, 6, true);
    const tsRef = interpolateBrushStudioV7CentripetalSegment(
      { x: 10, y: 15, pressure: 0.5, tilt: 0, twist: 0 },
      { x: 45, y: 90, pressure: 0.5, tilt: 0, twist: 0 },
      { x: 120, y: 75, pressure: 0.5, tilt: 0, twist: 0 },
      { x: 190, y: 140, pressure: 0.5, tilt: 0, twist: 0 },
      6,
    );
    expect(c64.pointCount).toBe(7);
    expect(c32.pointCount).toBe(7);
    for (let i = 0; i < c64.points.length; i += 1) {
      expect(Math.abs(c64.points[i]! - cJs.points[i]!)).toBeLessThan(1e-4);
      expect(Math.abs(c32.points[i]! - cJs.points[i]!)).toBeLessThan(1e-4);
    }
    for (let i = 1; i < 7; i += 1) {
      expect(Math.abs(c64.points[i * 2]! - tsRef[i - 1]!.x)).toBeLessThan(1e-3);
      expect(Math.abs(c64.points[i * 2 + 1]! - tsRef[i - 1]!.y)).toBeLessThan(1e-3);
    }

    const crcBuf = Uint8Array.from({ length: 4099 }, (_, i) => (i * 31) & 0xff);
    expect(rt64.crc32IeeeSlice(crcBuf, 0)).toBe(rtJs.crc32IeeeSlice(crcBuf, 0));
    expect(rt32.crc32IeeeSlice(crcBuf, 0)).toBe(rtJs.crc32IeeeSlice(crcBuf, 0));
  });

  it("4. planStudioAutoColorHints 와 detectPanels 가 WASM64 슬롯 활성 시 순수 TS 결과와 100% 동일하고 정적 import가 0건이다", () => {
    // 정적 import 금지 검증 (studio-auto-color-hints.ts, panel-detect-raster.ts)
    const hintsSrc = readFileSync(path.join(REPO_ROOT, "apps/web/src/domains/creator/studio-auto-color-hints.ts"), "utf8");
    const rasterSrc = readFileSync(path.join(REPO_ROOT, "apps/web/src/domains/creator/panel-detect/panel-detect-raster.ts"), "utf8");
    expect(hintsSrc).not.toMatch(/^\s*import\s+(?!type\b).*workflow-kernels-wasm64-loader/mu);
    expect(rasterSrc).not.toMatch(/^\s*import\s+(?!type\b).*workflow-kernels-wasm64-loader/mu);

    const w = 32;
    const h = 24;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const o = (y * w + x) * 4;
        if (x === 10 || y === 12) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 255;
        } else if (x > 25 && y > 18) {
          data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
        } else {
          data[o] = 255; data[o + 1] = 255; data[o + 2] = 255; data[o + 3] = 255;
        }
      }
    }
    const RED: StudioAutoColorHintRgba = [240, 40, 30, 255];
    const BLUE: StudioAutoColorHintRgba = [30, 80, 240, 255];
    const hintReq = {
      image: { data, width: w, height: h },
      seeds: [
        { id: "tl", x: 2, y: 2, color: RED },
        { id: "br", x: 20, y: 20, color: BLUE },
      ],
    } as const;

    registerWorkflowKernelsRuntime(null);
    const tsPlan = planStudioAutoColorHints(hintReq);

    registerWorkflowKernelsRuntime(rt64);
    const wasmPlan = planStudioAutoColorHints(hintReq);
    expect(wasmPlan).toEqual(tsPlan);
    expect(() =>
      planStudioAutoColorHints({
        image: { data, width: w, height: h },
        seeds: [],
        options: { budgets: { maxComponents: 1 } },
      }),
    ).toThrow(/connected-component request budget/);

    const page = new FixtureImage(1200, 1700, PASTEL);
    page.art(40, 40, 560, 700, { seed: 0 });
    page.art(624, 40, 536, 700, { seed: 1 });
    page.art(40, 764, 1120, 896, { seed: 2 });
    const transparent = new FixtureImage(600, 800, null);
    transparent.art(30, 30, 540, 340, { seed: 3 });
    transparent.art(30, 400, 540, 370, { seed: 4 });

    const panelCases: ReadonlyArray<readonly [Parameters<typeof detectPanels>[0], Parameters<typeof detectPanels>[1]]> = [
      [page.raster(), { readingOrder: "comic", maxAnalysisPixels: 500_000 }],
      [transparent.raster(), { readingOrder: "webtoon" }],
      [new FixtureImage(800, 1000, WHITE).raster(), { readingOrder: "manga" }],
    ];
    for (const [raster, opts] of panelCases) {
      registerWorkflowKernelsRuntime(null);
      const tsPanels = detectPanels(raster, opts);
      registerWorkflowKernelsRuntime(rt64);
      const wasmPanels = detectPanels(raster, opts);
      expect(wasmPanels).toEqual(tsPanels);
    }
  });
});
