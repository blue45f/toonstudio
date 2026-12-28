import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyStudioBrushAliasWatercolorMaterial } from "../studio-brush-alias-profile";
import { STUDIO_BRUSH_ENGINE_PROGRAM_SET_VERSION } from "../studio-brush-engine-program-set";

import { resolveStudioWatercolorSettledSurface } from "./studio-watercolor-settled-surface";
import {
  drawStudioWetPaperBake,
  peekStudioWetPaperBakeResult,
  rememberStudioWetPaperBakeResult,
  requestStudioWetPaperBake,
  releaseStudioWetPaperBakeRequesters,
  resetStudioWetPaperBakeHostForTests,
  studioWetPaperBakeHostStatsForTests,
  type StudioWetPaperCanvasBake,
} from "./studio-wet-paper-host";
import { compositeStudioWetPaperRaster } from "./studio-wet-paper-composite";
import { normalizeStudioWetPaperBakeRequestKey, studioWetPaperBakeEnvironmentCacheSuffix } from "./studio-wet-paper-program-ids";
import { normalizeStudioWetPaperBakeSettings } from "./studio-wet-paper-programs";
import { solveStudioWetPaperBakeUncached } from "./studio-wet-paper-solver";

import type { StudioWetPaperEnvironment } from "@toonstudio/contracts/studio-wet-paper-environment";
import type { WetPaperInputDab } from "./studio-wet-paper-deposit";

const NEUTRAL_ENVIRONMENT: StudioWetPaperEnvironment = { tiltXDeg: 0, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "auto" };
const TILTED_DRY_ENVIRONMENT: StudioWetPaperEnvironment = { tiltXDeg: 30, tiltYDeg: -15, gravityStrength: 0.5, dryingMode: "dry" };

const DABS: readonly WetPaperInputDab[] = Array.from({ length: 30 }, (_, index) => ({
  x: 30 + index * 3,
  y: 50,
  radius: 8,
  opacity: 0.6,
  role: "core" as const,
}));

interface FakeCanvas {
  width: number;
  height: number;
  pixels: Uint8ClampedArray | null;
  getContext(kind: string): unknown;
}

/** 문서가 없는 Node 환경에 최소 캔버스를 꽂는다(래스터가 실제로 putImageData 되는지 본다). */
function installFakeDocument(): FakeCanvas[] {
  const canvases: FakeCanvas[] = [];
  vi.stubGlobal("document", {
    createElement: (tag: string) => {
      expect(tag).toBe("canvas");
      const canvas: FakeCanvas = {
        width: 0,
        height: 0,
        pixels: null,
        getContext: () => ({
          createImageData: (width: number, height: number) => ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          }),
          putImageData: (image: { data: Uint8ClampedArray }) => {
            canvas.pixels = image.data;
          },
        }),
      };
      canvases.push(canvas);
      return canvas;
    },
  });
  return canvases;
}

function waitFor(register: (onReady: () => void) => unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("bake did not land")), 20_000);
    register(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

describe("wet-paper settled bake host (time-sliced, cached)", () => {
  beforeEach(() => resetStudioWetPaperBakeHostForTests());
  afterEach(() => {
    resetStudioWetPaperBakeHostForTests();
    vi.unstubAllGlobals();
  });

  it("증분 계획이 있으면 이미 적용한 재질을 그대로 쓰고, 없으면 브러시의 재질을 적용한다", () => {
    const dabs = applyStudioBrushAliasWatercolorMaterial("ink-wash--dry-brush", DABS, 13, "live");
    const liveWash = { dabs, stableDabCount: dabs.length, generation: 1 };
    const input = {
      brush: "ink-wash--dry-brush", plannedDabs: DABS, seed: 13, activeDraft: true, durableDocumentRender: false,
      enginePrograms: null, color: "#7653bf", onBakeReady: () => {}, bakeGeneration: 0, requester: "material-input#0",
    };
    expect(resolveStudioWatercolorSettledSurface({ ...input, liveWash }).dabs).toBe(dabs);
    expect(resolveStudioWatercolorSettledSurface({ ...input, liveWash: null }).dabs).toEqual(dabs);
    for (const watercolor of [{ wetEdgeBloomProgramId: "edge-bloom" }, { livingInkBakeProgramId: "sumi-flow-bake" }]) {
      const enginePrograms = { version: STUDIO_BRUSH_ENGINE_PROGRAM_SET_VERSION, watercolor };
      expect(resolveStudioWatercolorSettledSurface({ ...input, enginePrograms }).dabs).toEqual(
        applyStudioBrushAliasWatercolorMaterial(input.brush, DABS, 13, "live", enginePrograms),
      );
    }
  });

  it("returns null first, bakes in slices, then serves bytes identical to the synchronous bake", async () => {
    const canvases = installFakeDocument();
    const request = { seed: 11, programId: "curtis-watercolor-backrun" as const };
    let first: StudioWetPaperCanvasBake | null = null;
    await waitFor((onReady) => {
      first = requestStudioWetPaperBake(DABS, request, "#1f6feb", onReady, 0);
    });
    expect(first).toBeNull();
    const settings = normalizeStudioWetPaperBakeSettings({ ...request, phase: "settled" });
    if (!settings) throw new Error("settings");
    const sync = solveStudioWetPaperBakeUncached(DABS, settings);
    const cached = peekStudioWetPaperBakeResult(DABS, settings);
    expect(cached && sync).toBeTruthy();
    if (!cached || !sync) return;
    expect(Buffer.from(cached.density.buffer)).toEqual(Buffer.from(sync.density.buffer));
    expect(Buffer.from(cached.coverage)).toEqual(Buffer.from(sync.coverage));

    const bake = requestStudioWetPaperBake(DABS, request, "#1f6feb", () => {}, 1);
    expect(bake).not.toBeNull();
    if (!bake) return;
    const raster = compositeStudioWetPaperRaster(sync, "#1f6feb");
    expect(raster).not.toBeNull();
    if (!raster) return;
    // 시분할 합성 = 동기 합성(같은 바이트), 목적지 사각형은 문서 좌표.
    expect(canvases).toHaveLength(1);
    expect(Buffer.from(canvases[0]?.pixels ?? [])).toEqual(Buffer.from(raster.rgba));
    expect(bake.x).toBe(raster.originXPx);
    expect(bake.y).toBe(raster.originYPx);
    expect(bake.width).toBeCloseTo(raster.width * raster.pixelPx, 9);
    expect(bake.height).toBeCloseTo(raster.height * raster.pixelPx, 9);
    expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ entries: 1, pendingSolves: 0, pendingComposites: 0 });

    const calls: unknown[][] = [];
    const context = {
      globalAlpha: 0.3,
      drawImage: (...args: unknown[]) => {
        calls.push([context.globalAlpha, ...args]);
      },
    };
    drawStudioWetPaperBake(context, bake, 0.8);
    expect(calls).toEqual([[0.8, bake.image, bake.x, bake.y, bake.width, bake.height]]);
    expect(context.globalAlpha).toBe(0.3);
  });

  it("획의 환경이 있으면 조각으로 구운 바이트가 같은 환경의 동기 굽기와 같고 중립 굽기와는 다르다", async () => {
    const canvases = installFakeDocument();
    const request = { seed: 11, programId: "curtis-watercolor-backrun" as const, wetPaperEnvironment: TILTED_DRY_ENVIRONMENT };
    let first: StudioWetPaperCanvasBake | null = null;
    await waitFor((onReady) => {
      first = requestStudioWetPaperBake(DABS, request, "#1f6feb", onReady, 0);
    });
    expect(first).toBeNull();
    const settings = normalizeStudioWetPaperBakeSettings({ ...request, phase: "settled" });
    const neutralSettings = normalizeStudioWetPaperBakeSettings({ seed: request.seed, programId: request.programId, phase: "settled" });
    if (!settings || !neutralSettings) throw new Error("settings");
    expect(settings.wetPaperEnvironment).toEqual(TILTED_DRY_ENVIRONMENT);
    const sync = solveStudioWetPaperBakeUncached(DABS, settings);
    const neutral = solveStudioWetPaperBakeUncached(DABS, neutralSettings);
    const cached = peekStudioWetPaperBakeResult(DABS, settings);
    if (!cached || !sync || !neutral) throw new Error("환경이 있는 굽기 결과가 없습니다.");
    expect(Buffer.from(cached.density.buffer)).toEqual(Buffer.from(sync.density.buffer));
    expect(Buffer.from(cached.coverage)).toEqual(Buffer.from(sync.coverage));
    expect(Buffer.from(sync.density.buffer)).not.toEqual(Buffer.from(neutral.density.buffer));
    // 환경별 항목이라 같은 dab 의 중립 결과는 아직 캐시에 없다.
    expect(peekStudioWetPaperBakeResult(DABS, neutralSettings)).toBeUndefined();

    const bake = requestStudioWetPaperBake(DABS, request, "#1f6feb", () => {}, 1);
    const raster = compositeStudioWetPaperRaster(sync, "#1f6feb");
    if (!bake || !raster) throw new Error("환경이 있는 래스터가 없습니다.");
    expect(canvases).toHaveLength(1);
    expect(Buffer.from(canvases[0]?.pixels ?? [])).toEqual(Buffer.from(raster.rgba));
    expect(bake.x).toBe(raster.originXPx);
    expect(bake.y).toBe(raster.originYPx);
    expect(bake.width).toBeCloseTo(raster.width * raster.pixelPx, 9);
    expect(bake.height).toBeCloseTo(raster.height * raster.pixelPx, 9);
    expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ entries: 1, pendingSolves: 0, pendingComposites: 0 });
  });

  it("캔버스 정착 표면은 획에 기록된 환경으로 굽기를 요청한다", async () => {
    installFakeDocument();
    const base = {
      brush: "watercolor--curtis-bake", plannedDabs: DABS, seed: 7, activeDraft: false, durableDocumentRender: true,
      enginePrograms: null, color: "#1f6feb", bakeGeneration: 0, requester: "settled-environment#0",
      wetPaperEnvironment: TILTED_DRY_ENVIRONMENT,
    };
    await waitFor((onReady) => resolveStudioWatercolorSettledSurface({ ...base, onBakeReady: onReady }));
    const dabs = applyStudioBrushAliasWatercolorMaterial(base.brush, DABS, base.seed, "settled", null);
    const settingsFor = (wetPaperEnvironment?: StudioWetPaperEnvironment) => {
      const settings = normalizeStudioWetPaperBakeSettings({ seed: base.seed, phase: "settled", programId: "curtis-watercolor-backrun", wetPaperEnvironment });
      if (!settings) throw new Error("settings");
      return settings;
    };
    expect(peekStudioWetPaperBakeResult(dabs, settingsFor(TILTED_DRY_ENVIRONMENT))).toBeDefined();
    expect(peekStudioWetPaperBakeResult(dabs, settingsFor())).toBeUndefined();
    expect(resolveStudioWatercolorSettledSurface({ ...base, onBakeReady: () => {} }).wetPaperBake).not.toBeNull();
    expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ entries: 1, pendingSolves: 0 });
  });

  it("recomposites a new colour without solving again and shares one job per input", async () => {
    installFakeDocument();
    const request = { seed: 5, programId: "moxi-sumi-dispersion" as const };
    const listeners: number[] = [];
    await waitFor((onReady) => {
      expect(requestStudioWetPaperBake(DABS, request, "#111111", () => listeners.push(1), 0)).toBeNull();
      expect(requestStudioWetPaperBake(DABS, request, "#111111", () => {
        listeners.push(2);
        onReady();
      }, 0)).toBeNull();
      expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(1);
    });
    expect(listeners.sort()).toEqual([1, 2]);
    const cellsAfterSolve = studioWetPaperBakeHostStatsForTests().cells;
    await waitFor((onReady) => {
      expect(requestStudioWetPaperBake(DABS, request, "#aa3300", onReady, 2)).toBeNull();
      expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ pendingSolves: 0, pendingComposites: 1 });
    });
    expect(requestStudioWetPaperBake(DABS, request, "#aa3300", () => {}, 3)).not.toBeNull();
    expect(requestStudioWetPaperBake(DABS, request, "#111111", () => {}, 3)).not.toBeNull();
    expect(studioWetPaperBakeHostStatsForTests().cells).toBe(cellsAfterSolve);
  });

  it("떠난 요청자와 이름이 같은 새 요청자가 와도 옛 알림은 돌아오지 않는다", async () => {
    installFakeDocument();
    const request = { seed: 13, programId: "chu-tai-dry-brush" as const };
    const previous = vi.fn(), retained = vi.fn(), next = vi.fn();
    await waitFor((onReady) => {
      requestStudioWetPaperBake(DABS, request, "#7653bf", previous, 0, "remount#0");
      requestStudioWetPaperBake(DABS, request, "#7653bf", retained, 0, "peer#0");
      releaseStudioWetPaperBakeRequesters("remount");
      expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(1);
      requestStudioWetPaperBake(DABS, request, "#7653bf", () => { next(); onReady(); }, 0, "remount#0");
    });
    expect(previous).not.toHaveBeenCalled();
    expect(retained).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
    expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ entries: 1, pendingSolves: 0, pendingComposites: 0 });
  });

  it("같은 획을 여러 화면이 다시 열어도 풀이는 획마다 하나만 건다", () => {
    for (const screen of ["reopen", "thumbnail"]) for (let seed = 0; seed < 10; seed += 1) resolveStudioWatercolorSettledSurface({
      brush: "ink-wash--dry-brush", seed, color: "#7653bf", enginePrograms: null,
      activeDraft: false, durableDocumentRender: true, plannedDabs: DABS,
      onBakeReady: () => {}, bakeGeneration: 0, requester: `${screen}-${seed}`,
    });
    expect(studioWetPaperBakeHostStatsForTests().pendingSolves).toBe(10);
  });

  it("fails closed for unknown programs, empty plans and documents without a canvas", async () => {
    expect(requestStudioWetPaperBake(DABS, { seed: 1, programId: "nope" as never }, "#000", () => {}, 0)).toBeNull();
    expect(requestStudioWetPaperBake([], { seed: 1, programId: "chu-tai-dry-brush" }, "#000", () => {}, 0)).toBeNull();
    expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ pendingSolves: 0, pendingComposites: 0 });
    // 캔버스를 만들 수 없는 환경(Node): 결과는 캐시되지만 래스터는 null로 남아 베이스 워시를 계속 그린다.
    const request = { seed: 2, programId: "chu-tai-dry-brush" as const };
    await waitFor((onReady) => requestStudioWetPaperBake(DABS, request, "#000000", onReady, 0));
    // 풀이 뒤 같은 조각 흐름에서 합성까지 끝났고(캔버스 null), 다시 물어도 작업을 새로 걸지 않는다.
    expect(requestStudioWetPaperBake(DABS, request, "#000000", () => {}, 1)).toBeNull();
    expect(studioWetPaperBakeHostStatsForTests()).toMatchObject({ entries: 1, pendingSolves: 0, pendingComposites: 0 });
  });

  it("lets the synchronous export path seed the cache the canvas path reads", () => {
    const settings = normalizeStudioWetPaperBakeSettings({
      seed: 9,
      phase: "settled",
      programId: "curtis-granulating-wash",
    });
    if (!settings) throw new Error("settings");
    expect(peekStudioWetPaperBakeResult(DABS, settings)).toBeUndefined();
    const result = solveStudioWetPaperBakeUncached(DABS, settings);
    rememberStudioWetPaperBakeResult(DABS, settings, result);
    expect(peekStudioWetPaperBakeResult(DABS, settings)).toBe(result);
    // 다른 시드는 다른 키다.
    expect(peekStudioWetPaperBakeResult(DABS, { ...settings, seed: 10 })).toBeUndefined();
  });

  it("요청 키는 중립 환경이면 환경 속성이 없고, 아니면 정규화한 환경과 캐시 꼬리를 싣는다", () => {
    const base = { seed: 3, phase: "settled", programId: "curtis-watercolor-backrun" };
    const plain = normalizeStudioWetPaperBakeRequestKey(base);
    const neutral = normalizeStudioWetPaperBakeRequestKey({ ...base, wetPaperEnvironment: { ...NEUTRAL_ENVIRONMENT } });
    const tilted = normalizeStudioWetPaperBakeRequestKey({ ...base, wetPaperEnvironment: { tiltXDeg: 20 } });
    if (!plain || !neutral || !tilted) throw new Error("요청 키를 만들 수 없습니다.");
    expect("wetPaperEnvironment" in plain).toBe(false);
    expect("wetPaperEnvironment" in neutral).toBe(false);
    expect(neutral).toEqual(plain);
    expect(tilted).toEqual({ ...plain, wetPaperEnvironment: { tiltXDeg: 20, tiltYDeg: 0, gravityStrength: 0.5, dryingMode: "auto" } });
    expect(studioWetPaperBakeEnvironmentCacheSuffix(plain)).toBe("");
    expect(studioWetPaperBakeEnvironmentCacheSuffix(neutral)).toBe("");
    expect(studioWetPaperBakeEnvironmentCacheSuffix(tilted)).toBe("|env:20,0,0.5,auto");
    expect(studioWetPaperBakeEnvironmentCacheSuffix({ wetPaperEnvironment: TILTED_DRY_ENVIRONMENT })).toBe("|env:30,-15,0.5,dry");
    // 손으로 만든 키가 명시적인 중립 객체를 넘겨도 꼬리가 없다.
    expect(studioWetPaperBakeEnvironmentCacheSuffix({ wetPaperEnvironment: NEUTRAL_ENVIRONMENT })).toBe("");
  });

  it("내보내기가 넣은 결과도 환경별 항목이라 다른 환경의 획은 읽지 않는다", () => {
    const otherEnvironment: StudioWetPaperEnvironment = { tiltXDeg: -25, tiltYDeg: 10, gravityStrength: 0.8, dryingMode: "rewet" };
    const settingsFor = (wetPaperEnvironment?: unknown) => {
      const settings = normalizeStudioWetPaperBakeSettings({ seed: 9, phase: "settled", programId: "curtis-granulating-wash", wetPaperEnvironment });
      if (!settings) throw new Error("settings");
      return settings;
    };
    const tiltedSettings = settingsFor(TILTED_DRY_ENVIRONMENT);
    const tiltedResult = solveStudioWetPaperBakeUncached(DABS, tiltedSettings);
    rememberStudioWetPaperBakeResult(DABS, tiltedSettings, tiltedResult);
    expect(peekStudioWetPaperBakeResult(DABS, settingsFor({ ...TILTED_DRY_ENVIRONMENT }))).toBe(tiltedResult);
    expect(peekStudioWetPaperBakeResult(DABS, settingsFor())).toBeUndefined();
    expect(peekStudioWetPaperBakeResult(DABS, settingsFor(otherEnvironment))).toBeUndefined();

    const neutralResult = solveStudioWetPaperBakeUncached(DABS, settingsFor());
    rememberStudioWetPaperBakeResult(DABS, settingsFor(), neutralResult);
    expect(neutralResult).not.toBe(tiltedResult);
    expect(peekStudioWetPaperBakeResult(DABS, settingsFor({ ...NEUTRAL_ENVIRONMENT }))).toBe(neutralResult);
    expect(peekStudioWetPaperBakeResult(DABS, { ...settingsFor(), wetPaperEnvironment: NEUTRAL_ENVIRONMENT })).toBe(neutralResult);
    expect(peekStudioWetPaperBakeResult(DABS, tiltedSettings)).toBe(tiltedResult);
  });

  it("uploads full ArrayBuffer rasters zero-copy when ImageData exists and safely copies subarrays", async () => {
    class FakeImageData {
      constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
    }
    const canvases = installFakeDocument();
    vi.stubGlobal("ImageData", FakeImageData);
    try {
      const settings = normalizeStudioWetPaperBakeSettings({ seed: 11, phase: "settled", programId: "curtis-granulating-wash" });
      if (!settings) throw new Error("settings");
      const result = solveStudioWetPaperBakeUncached(DABS, settings);
      const { createStudioWetPaperCanvasBake } = await import("./studio-wet-paper-host");
      const fullRgba = new Uint8ClampedArray(2 * 2 * 4);
      fullRgba[3] = 222;
      createStudioWetPaperCanvasBake({
        width: 2,
        height: 2,
        originXPx: 0,
        originYPx: 0,
        pixelPx: 1,
        rgba: fullRgba,
      } as Parameters<typeof createStudioWetPaperCanvasBake>[0]);
      expect(canvases[0]!.pixels!.buffer).toBe(fullRgba.buffer);

      const backing = new Uint8ClampedArray(fullRgba.length + 16);
      const subRgba = backing.subarray(4, 4 + fullRgba.length);
      subRgba[3] = 111;
      createStudioWetPaperCanvasBake({
        width: 2,
        height: 2,
        originXPx: 0,
        originYPx: 0,
        pixelPx: 1,
        rgba: subRgba,
      } as Parameters<typeof createStudioWetPaperCanvasBake>[0]);
      expect(canvases[1]!.pixels!.buffer).not.toBe(backing.buffer);
      expect(canvases[1]!.pixels![3]).toBe(111);
      expect(result).toBeDefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
