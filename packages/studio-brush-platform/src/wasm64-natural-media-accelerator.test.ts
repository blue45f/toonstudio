import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  projectWorldPointToScreen,
  runCanonicalLinkedInkBarycentricSuite,
} from "./linked-ink/linked-ink-barycentric-evaluator";
import {
  MANGA_NIB_PERSONALITY_PROFILES,
  createDipPenNibFlexState,
  evaluateDipPenRailroadingProfile,
  stepDipPenNibFlex,
} from "./natural-media/dip-pen-railroading-and-impasto";
import {
  computeImpastoReliefNormals,
  createImpastoOilWindow,
  depositImpastoOilWindow,
  measureImpastoVolume,
  pushImpastoOilWindow,
  sampleDipPenStrokeCrossSection,
  scrapeImpastoPaletteKnife,
  stepImpastoBinghamLeveling,
} from "./natural-media/impasto-oil-window";
import {
  getStudioBrushNaturalMediaWasm64,
  registerStudioBrushNaturalMediaWasm64,
} from "./wasm64-natural-media-accelerator";
import { createStudioBrushNaturalMediaWasm64FromBytes } from "./wasm64-natural-media-loader";

const REPO_ROOT = path.resolve(__dirname, "../../..");
const MEM64_PATH = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-extended-suite-memory64.wasm",
);
const WASM32_PATH = path.join(
  REPO_ROOT,
  "apps/web/public/wasm/studio-wasm64-extended-suite.wasm",
);

afterEach(() => {
  registerStudioBrushNaturalMediaWasm64(null);
});

describe("@toonstudio/studio-brush-platform Native wasm64 (memory64) vs wasm32 vs TS 동치 검증", () => {
  it("만화 딥펜 스프링-댐퍼 & 레일로딩 단면이 memory64 · wasm32 · 순수 TS 간 0-diff로 일치한다", async () => {
    const gPen = MANGA_NIB_PERSONALITY_PROFILES["g-pen"].spec;
    const pressures = [0.05, 0.35, 0.78, 0.96, 0.4, 0.0];

    registerStudioBrushNaturalMediaWasm64(null);
    const tsState = createDipPenNibFlexState(gPen, 0);
    const tsSteps = pressures.map((p) => stepDipPenNibFlex(tsState, p, 7.5, gPen));
    const tsRail = evaluateDipPenRailroadingProfile(6.2, gPen.gapMax, 0.72, 0.35);
    const tsLut = sampleDipPenStrokeCrossSection(6.2, gPen.gapMax, 0.72, 33);

    const accel64 = await createStudioBrushNaturalMediaWasm64FromBytes(
      readFileSync(MEM64_PATH),
      { autoRegister: true },
    );
    expect(accel64.addressBits).toBe(64);
    expect(accel64.memory64Active).toBe(true);
    expect(getStudioBrushNaturalMediaWasm64()).toBe(accel64);

    const w64State = createDipPenNibFlexState(gPen, 0);
    const w64Steps = pressures.map((p) => stepDipPenNibFlex(w64State, p, 7.5, gPen));
    const w64Rail = evaluateDipPenRailroadingProfile(6.2, gPen.gapMax, 0.72, 0.35);
    const w64Lut = sampleDipPenStrokeCrossSection(6.2, gPen.gapMax, 0.72, 33);

    const accel32 = await createStudioBrushNaturalMediaWasm64FromBytes(
      readFileSync(WASM32_PATH),
      { autoRegister: true },
    );
    expect(accel32.addressBits).toBe(32);
    expect(accel32.memory64Active).toBe(false);

    const w32State = createDipPenNibFlexState(gPen, 0);
    const w32Steps = pressures.map((p) => stepDipPenNibFlex(w32State, p, 7.5, gPen));
    const w32Lut = sampleDipPenStrokeCrossSection(6.2, gPen.gapMax, 0.72, 33);

    expect(w64Steps).toEqual(w32Steps);
    expect(w64Steps).toHaveLength(tsSteps.length);
    for (let i = 0; i < w64Steps.length; i += 1) {
      expect(w64Steps[i]!.nibGap).toBeCloseTo(tsSteps[i]!.nibGap, 5);
      expect(w64Steps[i]!.width).toBeCloseTo(tsSteps[i]!.width, 5);
      expect(w64Steps[i]!.rx).toBeCloseTo(tsSteps[i]!.rx, 5);
      expect(w64Steps[i]!.ry).toBeCloseTo(tsSteps[i]!.ry, 5);
    }
    expect(w64Rail.splitRatio).toBeCloseTo(tsRail.splitRatio, 5);
    expect(w64Rail.centerAlpha).toBeCloseTo(tsRail.centerAlpha, 5);
    expect(w64Rail.outerTrackAlpha).toBeCloseTo(tsRail.outerTrackAlpha, 5);
    expect(w64Rail.crossSectionAlpha).toBeCloseTo(tsRail.crossSectionAlpha, 5);
    expect(Array.from(w64Lut)).toEqual(Array.from(w32Lut));
    expect(w64Lut).toHaveLength(tsLut.length);
    for (let i = 0; i < w64Lut.length; i += 1) {
      expect(w64Lut[i]).toBeCloseTo(tsLut[i]!, 5);
    }

    accel64.dispose();
    accel32.dispose();
  });

  it("유화 임파스토 KM 침착 · 이류 · 팔레트 나이프 · Bingham · 법선이 부피를 보존하고 TS와 일치한다", async () => {
    const runScenario = () => {
      const win = createImpastoOilWindow(20, 20);
      win.base.fill(0.05);
      win.height.fill(0.05);
      const dep = new Float32Array(400);
      for (let y = 6; y < 14; y += 1) {
        for (let x = 6; x < 14; x += 1) dep[y * 20 + x] = 0.75;
      }
      depositImpastoOilWindow(win, dep, [0.82, 0.28, 0.16], 0.55);
      const volAfterDep = measureImpastoVolume(win);

      const amt = new Float32Array(400).fill(0.4);
      const dx = new Int8Array(400).fill(1);
      const dy = new Int8Array(400).fill(0);
      pushImpastoOilWindow(win, amt, dx, dy, 0.55);
      scrapeImpastoPaletteKnife(win, {
        centerX: 10,
        centerY: 10,
        radius: 5.5,
        angleRad: 0.4,
      });
      const volAfterScrape = measureImpastoVolume(win);
      const bingham = stepImpastoBinghamLeveling(win, {
        viscosity: 0.35,
        oilYield: 0.04,
        dryingMs: 1800,
        dtMs: 16,
      });
      const normals = computeImpastoReliefNormals(win, 2.0);
      return { win, volAfterDep, volAfterScrape, bingham, normals };
    };

    registerStudioBrushNaturalMediaWasm64(null);
    const tsRes = runScenario();

    const accel64 = await createStudioBrushNaturalMediaWasm64FromBytes(
      readFileSync(MEM64_PATH),
      { autoRegister: true },
    );
    const w64Res = runScenario();
    expect(Math.abs(w64Res.volAfterDep.totalVolume - w64Res.volAfterScrape.totalVolume)).toBeLessThan(1e-2);
    expect(w64Res.bingham.movedVolume).toBeCloseTo(tsRes.bingham.movedVolume, 3);
    for (let i = 0; i < w64Res.win.height.length; i += 1) {
      expect(w64Res.win.height[i]).toBeCloseTo(tsRes.win.height[i] ?? 0, 4);
      expect(w64Res.win.cr[i]).toBeCloseTo(tsRes.win.cr[i] ?? 0, 4);
    }
    for (let i = 0; i < w64Res.normals.length; i += 1) {
      expect(w64Res.normals[i]).toBeCloseTo(tsRes.normals[i] ?? 0, 4);
    }
    accel64.dispose();
  });

  it("2D↔3D Linked-Ink 바리센트릭 재투영 & Möller–Trumbore 은선 가림 BRI가 0-diff로 일치한다", async () => {
    registerStudioBrushNaturalMediaWasm64(null);
    const tsSuite = runCanonicalLinkedInkBarycentricSuite({
      cameraYawDeg: 22,
      injectReprojectionNoisePx: 0.35,
      disableDepthOcclusionCulling: true,
    });
    const tsProj = projectWorldPointToScreen([0.15, 1.35, 0.22], {
      eye: [1.5, 1.45, 3.9],
      target: [0, 1.2, 0],
      up: [0, 1, 0],
      fovYDeg: 38,
      viewportWidthPx: 1920,
      viewportHeightPx: 1080,
    });

    const accel64 = await createStudioBrushNaturalMediaWasm64FromBytes(
      readFileSync(MEM64_PATH),
      { autoRegister: true },
    );
    const w64Suite = runCanonicalLinkedInkBarycentricSuite({
      cameraYawDeg: 22,
      injectReprojectionNoisePx: 0.35,
      disableDepthOcclusionCulling: true,
    });
    const w64Proj = projectWorldPointToScreen([0.15, 1.35, 0.22], {
      eye: [1.5, 1.45, 3.9],
      target: [0, 1.2, 0],
      up: [0, 1, 0],
      fovYDeg: 38,
      viewportWidthPx: 1920,
      viewportHeightPx: 1080,
    });

    expect(w64Suite).toEqual(tsSuite);
    expect(w64Proj.screenX).toBeCloseTo(tsProj.screenX, 6);
    expect(w64Proj.screenY).toBeCloseTo(tsProj.screenY, 6);
    accel64.dispose();
  });

  it("연속 댑에서 영속 grow-only WASM 스크래치 슬랩을 재사용하고 dispose() 시 1회 해제한다", async () => {
    const rawInstantiate = WebAssembly.instantiate.bind(WebAssembly);
    const allocSpy = vi.fn();
    const freeSpy = vi.fn();
    const instantiateSpy = vi.spyOn(WebAssembly, "instantiate").mockImplementation((async (
      source: BufferSource | WebAssembly.Module,
      imports?: WebAssembly.Imports,
    ) => {
      const instantiated = await rawInstantiate(source as BufferSource, imports);
      const rawExports = instantiated.instance.exports as Record<string, unknown>;
      const rawAlloc = rawExports.wasm_alloc as (len: number | bigint) => number | bigint;
      const rawFree = rawExports.wasm_free as (ptr: number | bigint, len: number | bigint) => void;
      const wrappedExports = {
        ...rawExports,
        wasm_alloc: (len: number | bigint) => {
          allocSpy(len);
          return rawAlloc(len);
        },
        wasm_free: (ptr: number | bigint, len: number | bigint) => {
          freeSpy(ptr, len);
          rawFree(ptr, len);
        },
      };
      return {
        module: instantiated.module,
        instance: { exports: wrappedExports } as unknown as WebAssembly.Instance,
      };
    }) as typeof WebAssembly.instantiate);

    try {
      const accel64 = await createStudioBrushNaturalMediaWasm64FromBytes(
        readFileSync(MEM64_PATH),
        { autoRegister: true },
      );

      // 1. 연속 딥펜 댑 8회 -> 최초 슬랩 1회 할당 후 0회 재할당·0회 해제
      const gPen = MANGA_NIB_PERSONALITY_PROFILES["g-pen"].spec;
      const nibState = createDipPenNibFlexState(gPen, 0);
      for (let i = 0; i < 8; i += 1) {
        stepDipPenNibFlex(nibState, 0.2 + i * 0.08, 7.5, gPen);
      }
      expect(allocSpy).toHaveBeenCalledTimes(1);
      expect(freeSpy).toHaveBeenCalledTimes(0);

      // 2. 유화 20x20 윈도우 댑(deposit + push) 연속 6회 -> 필요 용량 1회 확장 후 재사용
      const win = createImpastoOilWindow(20, 20);
      const dep = new Float32Array(400).fill(0.4);
      const amt = new Float32Array(400).fill(0.25);
      const dx = new Int8Array(400).fill(1);
      const dy = new Int8Array(400).fill(-1);
      depositImpastoOilWindow(win, dep, [0.7, 0.3, 0.2], 0.5);
      pushImpastoOilWindow(win, amt, dx, dy, 0.5);
      const allocsAfterWarmup = allocSpy.mock.calls.length;
      const freesAfterWarmup = freeSpy.mock.calls.length;

      for (let i = 0; i < 6; i += 1) {
        depositImpastoOilWindow(win, dep, [0.7, 0.3, 0.2], 0.5);
        pushImpastoOilWindow(win, amt, dx, dy, 0.5);
      }
      expect(allocSpy).toHaveBeenCalledTimes(allocsAfterWarmup);
      expect(freeSpy).toHaveBeenCalledTimes(freesAfterWarmup);

      // 3. 더 큰 윈도우(36x36) 요청 시 기존 슬랩을 1회 해제하고 더 큰 슬랩 1회만 확장 후 재사용
      const bigWin = createImpastoOilWindow(36, 36);
      const bigDep = new Float32Array(36 * 36).fill(0.2);
      depositImpastoOilWindow(bigWin, bigDep, [0.2, 0.4, 0.8], 0.5);
      expect(allocSpy).toHaveBeenCalledTimes(allocsAfterWarmup + 1);
      expect(freeSpy).toHaveBeenCalledTimes(freesAfterWarmup + 1);
      depositImpastoOilWindow(bigWin, bigDep, [0.2, 0.4, 0.8], 0.5);
      expect(allocSpy).toHaveBeenCalledTimes(allocsAfterWarmup + 1);
      expect(freeSpy).toHaveBeenCalledTimes(freesAfterWarmup + 1);

      // 4. dispose() 시 영속 슬랩 1회 해제(중복 dispose 안전, 누수 0건)
      accel64.dispose();
      accel64.dispose();
      expect(freeSpy).toHaveBeenCalledTimes(allocSpy.mock.calls.length);
    } finally {
      instantiateSpy.mockRestore();
    }
  });
});
