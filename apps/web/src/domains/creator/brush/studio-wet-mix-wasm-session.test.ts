import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  setCachedWetMixRuntimeSlot,
  type WetMixWasmCachedSlot,
} from "../wasm64/runtime-bridge/wasm64-cached-runtime-slots";
import {
  setCachedWetMixWasmRuntimeForTests,
  tryCreateWetMixWasmSession,
  type WetMixWasmRuntime,
} from "../wasm64/runtime-bridge/wasm64-wet-mix-bridge";
import { planOilBrushDabs } from "../workspace/fx-brush";
import type { RetouchDirtyRect, RetouchStrokeSession } from "../workspace/retouch-stroke-session";
import { studioOilWetSettings } from "./studio-oil-readback-plan";
import { planStudioOilRibbonCarrier } from "./studio-oil-ribbon-carrier";
import {
  paintStudioOilRibbonCarrierIncremental,
  resetStudioOilRibbonIncrementalPaintForTests,
} from "./studio-oil-ribbon-incremental-paint";
import { paintStudioOilRibbonCarrier } from "./studio-oil-ribbon-paint";
import { createWetMixStrokeSession, wetMixStroke, type WetMixSettings } from "./studio-wet-mix";
import { isWetMixWasmSessionError, resolveWetMixWasmMixModel } from "./studio-wet-mix-wasm-session";

const WASM32_PATH = resolve(process.cwd(), "apps/web/public/wasm/studio-wasm64-wet-mix.wasm");
const WASM64_PATH = resolve(process.cwd(), "apps/web/public/wasm/studio-wasm64-wet-mix-memory64.wasm");

async function loadLocalRuntime(filePath: string, memory64Active: boolean): Promise<WetMixWasmRuntime> {
  const bytes = readFileSync(filePath);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const exportsObj = instance.exports as Record<string, unknown>;
  return {
    backend: memory64Active ? "wasm64" : "wasm32",
    memory64Active,
    getRawExports: () => exportsObj,
    dispose: () => undefined,
  };
}

function makeCanvas(w: number, h: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const idx = (y * w + x) * 4;
      data[idx] = (x * 5 + y * 3) & 255;
      data[idx + 1] = (y * 7 + 30) & 255;
      data[idx + 2] = ((x ^ y) * 3) & 255;
      data[idx + 3] = (x + y) % 13 === 0 ? 150 : 255;
    }
  }
  return data;
}

function maxLsbDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let max = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = Math.abs(a[i]! - b[i]!);
    if (diff > max) max = diff;
  }
  return max;
}

function drive(session: RetouchStrokeSession, points: readonly { x: number; y: number }[], chunk: number): RetouchDirtyRect[] {
  const rects: RetouchDirtyRect[] = [];
  for (let i = 0; i < points.length; i += chunk) {
    const r = session.extend(points.slice(i, i + chunk));
    if (r) rects.push(r);
  }
  const last = session.finish();
  if (last) rects.push(last);
  return rects;
}

function makeMockPaintContext(data: Uint8ClampedArray, width: number, height: number) {
  const native = {
    canvas: { width, height },
    getImageData: (x: number, y: number, w: number, h: number) => {
      const slice = new Uint8ClampedArray(w * h * 4);
      for (let row = 0; row < h; row += 1) {
        slice.set(data.subarray(((y + row) * width + x) * 4, ((y + row) * width + x + w) * 4), row * w * 4);
      }
      return { data: slice, width: w, height: h };
    },
    putImageData: (image: { data: Uint8ClampedArray; width: number; height: number }, x: number, y: number) => {
      for (let row = 0; row < image.height; row += 1) {
        data.set(image.data.subarray(row * image.width * 4, (row + 1) * image.width * 4), ((y + row) * width + x) * 4);
      }
    },
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
  return {
    save() {}, restore() {}, beginPath() {}, fill() {}, stroke() {}, moveTo() {}, lineTo() {},
    fillStyle: "", strokeStyle: "", globalAlpha: 1, globalCompositeOperation: "source-over",
    lineCap: "butt" as const, lineJoin: "miter" as const, lineWidth: 1, _context: native,
  };
}

describe("studio-wet-mix-wasm-session", () => {
  afterEach(() => {
    setCachedWetMixWasmRuntimeForTests(null);
    setCachedWetMixRuntimeSlot(null);
    resetStudioOilRibbonIncrementalPaintForTests();
  });

  it("지원 조건 매트릭스: studioOilWetSettings·lerp·ryb·km7 허용 및 미지원 옵션 거부", () => {
    const buf = new Uint8ClampedArray(64 * 64 * 4);
    const oil = studioOilWetSettings({ radiusPx: 14, stroke: "#d9480f" });
    expect(resolveWetMixWasmMixModel(buf, 64, 64, oil, true)).toBe("km7");
    expect(resolveWetMixWasmMixModel(buf, 64, 64, oil, false)).toBe("km7");

    const base: WetMixSettings = {
      radiusPx: 12, hardness: 0.5, strength: 0.7, wetness: 0.55, pickup: 0.45,
      paintColor: { r: 220, g: 80, b: 30 },
    };
    expect(resolveWetMixWasmMixModel(buf, 64, 64, base, false)).toBe("lerp");
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, mixModel: "ryb" }, false)).toBe("ryb");
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, kubelkaMunkFast: true }, false)).toBe("km7");

    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, mixModel: "latent-pigment" }, true)).toBeNull();
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, mixModel: "spectral-wgm", spectralBands: 38 }, true)).toBeNull();
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, mixModel: "spectral-wgm", spectralBands: 10 }, true)).toBeNull();
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, loadDepletion: 0.08 }, true)).toBe("lerp");
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, loadDepletion: 0.08, mixModel: "spectral-wgm", spectralBands: 7 }, false)).toBe("km7");
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, perBristleColorJitter: 0.2 }, true)).toBeNull();
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, alphaThreshold: 0.25 }, true)).toBeNull();
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, tip: {} as WetMixSettings["tip"] }, true)).toBeNull();
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, radiusPx: 513 }, true)).toBeNull();
    expect(resolveWetMixWasmMixModel(buf, 64, 64, { ...base, radiusPx: Number.POSITIVE_INFINITY }, true)).toBeNull();
    expect(resolveWetMixWasmMixModel(buf, 4097, 4096, base, true)).toBeNull();
    expect(resolveWetMixWasmMixModel(new Uint8ClampedArray(16), 64, 64, base, true)).toBeNull();
  });

  it.each([
    { label: "wasm32", path: WASM32_PATH, memory64: false },
    { label: "memory64", path: WASM64_PATH, memory64: true },
  ])("$label: studioOilWetSettings·고속 useSpeedLoad·blur·vividEdge 모두 JS 대비 maxLsb <= 1", async ({ path, memory64 }) => {
    const [w, h] = [192, 160];
    const base = makeCanvas(w, h);
    // 빠른 이동 구간과 느린 구간이 섞인 획으로 useSpeedLoad 보정 동등성을 강제 검증한다.
    const fastPoints = [
      { x: 18, y: 80 }, { x: 22, y: 80 }, { x: 88, y: 50 }, { x: 156, y: 112 }, { x: 170, y: 74 },
    ];
    const cases: readonly (readonly [string, WetMixSettings])[] = [
      ["studioOilWetSettings", studioOilWetSettings({ radiusPx: 14, stroke: "#d9480f" })],
      ["lerp+blur+jitter+vivid", {
        radiusPx: 12, hardness: 0.45, strength: 0.78, wetness: 0.6, pickup: 0.5,
        paintColor: { r: 24, g: 120, b: 220 }, blur: 0.4, blurJitter: 0.35,
        wetnessJitter: 0.25, solventDilution: 0.2, vividEdgeStrength: 0.5,
      }],
      ["ryb", {
        radiusPx: 11, hardness: 0.55, strength: 0.8, wetness: 0.65, pickup: 0.4,
        paintColor: { r: 250, g: 210, b: 10 }, mixModel: "ryb",
      }],
    ];

    const rt = await loadLocalRuntime(path, memory64);
    for (const [name, settings] of cases) {
      setCachedWetMixWasmRuntimeForTests(null);
      const jsOut = base.slice();
      wetMixStroke(jsOut, w, h, fastPoints, settings);

      let created = 0;
      let destroyed = 0;
      setCachedWetMixRuntimeSlot({
        runtime: rt,
        createSession: (sw, sh, mode) => {
          created += 1;
          const s = tryCreateWetMixWasmSession(sw, sh, mode, rt)!;
          return {
            ...s,
            destroy: () => {
              destroyed += 1;
              s.destroy();
            },
          };
        },
      });
      const wasmOut = base.slice();
      const beforeRects: RetouchDirtyRect[] = [];
      wetMixStroke(wasmOut, w, h, fastPoints, settings, { beforeDab: (r) => beforeRects.push(r) });

      expect(created, `${name}: WASM 세션 진입 확인`).toBe(1);
      expect(destroyed, `${name}: WASM 세션 해제 확인`).toBe(1);
      expect(beforeRects.length, `${name}: beforeDab 호출 확인`).toBeGreaterThan(0);
      expect(maxLsbDiff(jsOut, wasmOut), `${name} maxLsb`).toBeLessThanOrEqual(1);
    }
  });

  it.each([
    { label: "wasm32", path: WASM32_PATH, memory64: false },
    { label: "memory64", path: WASM64_PATH, memory64: true },
  ])("$label: bristleStreak > 0 실시간 분할 세션도 WASM에 진입하고 원샷과 0 LSB·JS와 <= 1 LSB 일치한다", async ({ path, memory64 }) => {
    const rt = await loadLocalRuntime(path, memory64);
    const [w, h] = [192, 144];
    const base = makeCanvas(w, h);
    const points = Array.from({ length: 24 }, (_, i) => ({ x: 16 + i * 6.5, y: 72 + Math.sin(i * 0.45) * 28 }));

    let createCalls = 0;
    const slot: WetMixWasmCachedSlot = {
      runtime: rt,
      createSession: (sw, sh, mode) => {
        createCalls += 1;
        return tryCreateWetMixWasmSession(sw, sh, mode, rt);
      },
    };

    const cases: readonly (readonly [string, WetMixSettings])[] = [
      ["km7+bristle=0.22+paper=0.14", studioOilWetSettings({ radiusPx: 11, stroke: "#d9480f" })],
      ["km7+bristle=0.35+blur=0.25", {
        ...studioOilWetSettings({ radiusPx: 11, stroke: "#d9480f" }),
        bristleStreak: 0.35, paperGrainDepth: 0.4, loadDepletion: 0.08, blur: 0.25,
      }],
      ["ryb+bristle=0.3+blur=0.25", {
        radiusPx: 11, hardness: 0.5, strength: 0.72, wetness: 0.6, pickup: 0.45,
        paintColor: { r: 210, g: 180, b: 20 }, bristleStreak: 0.3, paperGrainDepth: 0.25,
        blur: 0.25, mixModel: "ryb",
      }],
      ["lerp+bristle=0.4", {
        radiusPx: 11, hardness: 0.55, strength: 0.75, wetness: 0.55, pickup: 0.4,
        paintColor: { r: 40, g: 120, b: 220 }, bristleStreak: 0.4, paperGrainDepth: 0.2,
        mixModel: "lerp",
      }],
    ];

    for (const [name, settings] of cases) {
      setCachedWetMixRuntimeSlot(null);
      const jsOut = base.slice();
      wetMixStroke(jsOut, w, h, points, settings);

      setCachedWetMixRuntimeSlot(slot);
      createCalls = 0;
      const wasmOnce = base.slice();
      wetMixStroke(wasmOnce, w, h, points, settings);
      expect(createCalls, `${name} once`).toBe(1);
      expect(maxLsbDiff(jsOut, wasmOnce), `${name} once vs JS`).toBeLessThanOrEqual(1);

      for (const chunk of [1, 3]) {
        createCalls = 0;
        const wasmChunk = base.slice();
        const session = createWetMixStrokeSession(wasmChunk, w, h, settings);
        drive(session, points, chunk);
        expect(session.finish()).toBeNull();
        expect(createCalls, `${name} chunk=${chunk}`).toBe(1);
        expect(maxLsbDiff(wasmOnce, wasmChunk), `${name} chunk=${chunk} vs wasmOnce`).toBe(0);
        expect(maxLsbDiff(jsOut, wasmChunk), `${name} chunk=${chunk} vs JS`).toBeLessThanOrEqual(1);
      }
    }
  });

  it.each([
    { label: "wasm32", path: WASM32_PATH, memory64: false },
    { label: "memory64", path: WASM64_PATH, memory64: true },
  ])("$label: loadDepletion 0.08(200+ 도장)·0.25·분할 호출에서 JS 대비 maxLsb <= 1", async ({ path, memory64 }) => {
    const [w, h] = [512, 256];
    const base = makeCanvas(w, h);
    // radius=10 → step=3.5px; 총 길이 ~900px → 250+ 도장으로 누적 소모 오차를 확인한다.
    const longPoints = Array.from({ length: 120 }, (_, i) => {
      const t = i / 119;
      return { x: 24 + 464 * t, y: 128 + Math.sin(t * Math.PI * 4) * 72 };
    });
    const rt = await loadLocalRuntime(path, memory64);
    const oilBase = studioOilWetSettings({ radiusPx: 10, stroke: "#d9480f" });
    const oneShotCases: readonly (readonly [string, WetMixSettings])[] = [
      ["depletion=0.08 (long oil)", { ...oilBase, loadDepletion: 0.08, initialLoad: 1 }],
      ["depletion=0.25 (strong oil)", { ...oilBase, loadDepletion: 0.25, initialLoad: 0.85 }],
      ["depletion=0.08 (non-finite initialLoad)", { ...oilBase, loadDepletion: 0.08, initialLoad: Number.NaN }],
    ];

    for (const [name, settings] of oneShotCases) {
      setCachedWetMixRuntimeSlot(null);
      const jsOut = base.slice();
      wetMixStroke(jsOut, w, h, longPoints, settings);

      let created = 0;
      setCachedWetMixRuntimeSlot({
        runtime: rt,
        createSession: (sw, sh, mode) => {
          created += 1;
          return tryCreateWetMixWasmSession(sw, sh, mode, rt);
        },
      });
      const wasmOut = base.slice();
      wetMixStroke(wasmOut, w, h, longPoints, settings);
      expect(created, `${name}: WASM 진입`).toBe(1);
      expect(maxLsbDiff(jsOut, wasmOut), `${name} maxLsb`).toBeLessThanOrEqual(1);
    }

    const chunkSettings: WetMixSettings = {
      ...oilBase,
      bristleStreak: 0,
      paperGrainDepth: 0.14,
      loadDepletion: 0.08,
      initialLoad: 0.9,
    };
    setCachedWetMixRuntimeSlot(null);
    const jsChunk = base.slice();
    drive(createWetMixStrokeSession(jsChunk, w, h, chunkSettings), longPoints, 7);

    let chunkCreated = 0;
    setCachedWetMixRuntimeSlot({
      runtime: rt,
      createSession: (sw, sh, mode) => {
        chunkCreated += 1;
        return tryCreateWetMixWasmSession(sw, sh, mode, rt);
      },
    });
    const wasmChunk = base.slice();
    drive(createWetMixStrokeSession(wasmChunk, w, h, chunkSettings), longPoints, 7);
    expect(chunkCreated).toBe(1);
    expect(maxLsbDiff(jsChunk, wasmChunk), "chunked depletion=0.08 maxLsb").toBeLessThanOrEqual(1);
  });

  it("ADR-0018: WASM 세션 오류는 정리 후 incremental·one-shot 페인트 모두 재전파된다", async () => {
    const rt = await loadLocalRuntime(WASM32_PATH, false);
    const destroySpy = vi.fn();
    setCachedWetMixRuntimeSlot({
      runtime: rt,
      createSession: (sw, sh, mode) => {
        const s = tryCreateWetMixWasmSession(sw, sh, mode, rt)!;
        return {
          ...s,
          stampDabs: () => {
            throw new Error("simulated wasm trap");
          },
          destroy: () => {
            destroySpy();
            s.destroy();
          },
        };
      },
    });

    const data = makeCanvas(96, 48);
    const dabs = planOilBrushDabs({ points: [16, 24, 68, 24], pressures: [0.7, 0.7], baseWidth: 12, seed: 3 });
    const carrier = planStudioOilRibbonCarrier(dabs);
    const points = dabs.map((d) => ({ x: d.x, y: d.y }));
    const ctx = makeMockPaintContext(data, 96, 48);

    let incErr: unknown;
    try {
      paintStudioOilRibbonCarrierIncremental(ctx, {
        carrier, stroke: "#d9480f", opacity: 1, points, radiusPx: 8, incrementalKey: "oil-wasm-err",
      });
    } catch (error) {
      incErr = error;
    }
    expect(isWetMixWasmSessionError(incErr)).toBe(true);
    expect(destroySpy).toHaveBeenCalledTimes(1);

    let oneShotErr: unknown;
    try {
      paintStudioOilRibbonCarrier(ctx, {
        carrier, stroke: "#d9480f", opacity: 1, points, radiusPx: 8,
      });
    } catch (error) {
      oneShotErr = error;
    }
    expect(isWetMixWasmSessionError(oneShotErr)).toBe(true);
    expect(destroySpy).toHaveBeenCalledTimes(2);
  });
});
