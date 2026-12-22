/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  createStudioScene3dProfiledResourcePool,
  createStudioScene3dResourcePool,
  createStudioScene3dTiledReadbackSlabPool,
} from "../scene-3d/core-runtime/studio-scene3d-resource-pool";
import {
  loadScene3dWasmKernelFromBytes,
  resetScene3dWasmKernelCache,
  SCENE3D_WASM64_URL,
  type Scene3dWasmKernel,
} from "../wasm64/scene3d-accelerator/scene3d-wasm64-loader";
import {
  STUDIO_BG3D_GLBFORGE_VRAM_PROFILES,
  StudioBg3dTiledReadbackSlabPool,
  StudioBg3dVramResidencyGovernor,
  computeStudioBg3dHaloTileRects,
  planStudioBg3dVramResidency,
  type StudioBg3dVramTextureEntry,
} from "./studio-bg3d-vram-residency-governor";

const WASM64_PATH = path.resolve(process.cwd(), "apps/web/public/wasm/studio-wasm64-scene3d-kernels-memory64.wasm");
const MIB = 1024 * 1024;

function readWasm64Bytes(): Uint8Array {
  expect(existsSync(WASM64_PATH)).toBe(true);
  const raw = readFileSync(WASM64_PATH);
  return new Uint8Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

describe("glbforge VRAM 레지던시 거버너 및 Zero-Copy 4K 헤일로 타일 스티칭", () => {
  let kernel64: Scene3dWasmKernel;

  beforeAll(async () => {
    kernel64 = await loadScene3dWasmKernelFromBytes(readWasm64Bytes(), {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
    });
  });

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  afterAll(() => {
    kernel64.dispose();
  });

  it("1. glbforge 4대 프로필 VRAM 예산 상수와 WASM64 vs TS 레지던시 액션 패리티를 검증한다", () => {
    expect(STUDIO_BG3D_GLBFORGE_VRAM_PROFILES["desktop-hero"].maxTextureVramBytes).toBe(256 * MIB);
    expect(STUDIO_BG3D_GLBFORGE_VRAM_PROFILES["mobile-hero"].maxTextureVramBytes).toBe(128 * MIB);
    expect(STUDIO_BG3D_GLBFORGE_VRAM_PROFILES["product-configurator"].maxTextureVramBytes).toBe(128 * MIB);
    expect(STUDIO_BG3D_GLBFORGE_VRAM_PROFILES["webtoon-scene-cluster"].maxTextureVramBytes).toBe(32 * MIB);

    const textures: StudioBg3dVramTextureEntry[] = [
      { id: "hero-face", bytes: 16 * MIB, distanceMeters: 2.5, visible: true, lastUsedTick: 100, pinned: true },
      { id: "offscreen-prop", bytes: 16 * MIB, distanceMeters: 30, visible: false, lastUsedTick: 12 },
      { id: "far-building", bytes: 16 * MIB, distanceMeters: 28, visible: true, lastUsedTick: 85 },
      { id: "near-desk", bytes: 16 * MIB, distanceMeters: 4.5, visible: true, lastUsedTick: 98 },
      { id: "mid-wall", bytes: 16 * MIB, distanceMeters: 8.0, visible: true, lastUsedTick: 96 },
    ];

    const wasmPlan = planStudioBg3dVramResidency(textures, {
      profileId: "webtoon-scene-cluster",
      currentTick: 100,
      requestedBackend: "wasm64",
      kernel: kernel64,
    });
    const tsPlan = planStudioBg3dVramResidency(textures, {
      profileId: "webtoon-scene-cluster",
      currentTick: 100,
      requestedBackend: "ts-reference",
    });

    expect(wasmPlan.backend).toBe("wasm64");
    expect(wasmPlan.wasmAddressBits).toBe(64);
    expect(wasmPlan.withinBudget).toBe(true);
    expect(wasmPlan.finalResidentBytes).toBeLessThanOrEqual(32 * MIB);
    expect(wasmPlan.decisions.map((d) => [d.id, d.action, d.savedBytes])).toEqual(
      tsPlan.decisions.map((d) => [d.id, d.action, d.savedBytes]),
    );
    expect(wasmPlan.decisions.find((d) => d.id === "hero-face")?.action).toBe("KeepFull");
    expect(wasmPlan.decisions.find((d) => d.id === "offscreen-prop")?.action).toBe("Evict");
    expect(wasmPlan.decisions.find((d) => d.id === "far-building")?.action).toBe("DownsampleMip");
    expect(wasmPlan.decisions.find((d) => d.id === "mid-wall")?.action).toBe("CompressBc1");
  });

  it("2. 4K(3840×2160) Zero-Copy 재사용 슬랩 아레나 풀과 WASM64 헤일로 타일 무이음새 스티칭을 검증한다", () => {
    const fullWidth = 3840;
    const fullHeight = 2160;
    const tileSize = 1024;
    const haloPx = 16;
    const rects = computeStudioBg3dHaloTileRects({ fullWidth, fullHeight, tileSize, haloPx });
    expect(rects).toHaveLength(12); // 4 × 3

    const slabPool = new StudioBg3dTiledReadbackSlabPool({ maxBytes: 96 * MIB, maxIdleEntries: 4 });
    const fullCanvas = slabPool.acquireRgbaSlab(fullWidth, fullHeight, "canvas-4k");

    // 각 타일의 픽셀을 결정적 좌표 해시로 채우고(헤일로 영역에는 구분 마커 0xff) 스티칭 후 경계 무이음새 검증
    let totalPixels = 0;
    const tWasmStart = performance.now();
    for (const rect of rects) {
      const tileLease = slabPool.acquireRgbaSlab(rect.tileWidth, rect.tileHeight, "tile");
      const buf = tileLease.bytes;
      for (let ty = 0; ty < rect.tileHeight; ty += 1) {
        for (let tx = 0; tx < rect.tileWidth; tx += 1) {
          const inCore =
            tx >= rect.cropX && tx < rect.cropX + rect.copyWidth
            && ty >= rect.cropY && ty < rect.cropY + rect.copyHeight;
          const gx = rect.dstX + (tx - rect.cropX);
          const gy = rect.dstY + (ty - rect.cropY);
          const off = (ty * rect.tileWidth + tx) * 4;
          if (inCore) {
            buf[off] = gx & 0xff;
            buf[off + 1] = gy & 0xff;
            buf[off + 2] = ((gx >> 8) ^ (gy >> 8)) & 0xff;
            buf[off + 3] = 255;
          } else {
            // 헤일로 오버랩 가드 마커 — 스티칭 결과에 절대 새어나오면 안 된다.
            buf[off] = 255;
            buf[off + 1] = 0;
            buf[off + 2] = 255;
            buf[off + 3] = 1;
          }
        }
      }
      const stitched = slabPool.stitchHaloTile({
        tileRgba: buf,
        rect,
        dstRgba: fullCanvas.bytes,
        fullWidth,
        fullHeight,
        requestedBackend: "wasm64",
        kernel: kernel64,
      });
      expect(stitched.backend).toBe("wasm64");
      totalPixels += stitched.stitchedPixels;
      tileLease.release();
    }
    const wasmStitchMs = performance.now() - tWasmStart;

    expect(totalPixels).toBe(fullWidth * fullHeight);
    // 타일 경계 지점 포함 샘플 검증(헤일로 가드 마커 0건, 좌표 픽셀 100% 일치)
    const sampleCoords: Array<readonly [number, number]> = [
      [0, 0], [1023, 0], [1024, 0], [2048, 1024], [3839, 2159], [1024, 1024], [3071, 2048],
    ];
    for (const [x, y] of sampleCoords) {
      const off = (y * fullWidth + x) * 4;
      expect(fullCanvas.bytes[off]).toBe(x & 0xff);
      expect(fullCanvas.bytes[off + 1]).toBe(y & 0xff);
      expect(fullCanvas.bytes[off + 2]).toBe(((x >> 8) ^ (y >> 8)) & 0xff);
      expect(fullCanvas.bytes[off + 3]).toBe(255);
    }

    const snap = slabPool.snapshot();
    expect(snap.reuseHits).toBeGreaterThan(0);
    fullCanvas.release();
    slabPool.dispose();

    console.info(`[BENCH][vram-4k-tile-stitch] 3840x2160 12tiles halo=16px wasm64=${wasmStitchMs.toFixed(2)}ms reuseHits=${snap.reuseHits}`);
  });

  it("3. studio-scene3d-resource-pool.ts 프로필 연동 풀 및 계획 기반 유휴 퇴거 배선을 검증한다", () => {
    resetScene3dWasmKernelCache(kernel64);
    const dispose = vi.fn();
    const profiledPool = createStudioScene3dProfiledResourcePool<{ readonly id: string }>("webtoon-scene-cluster", {
      dispose,
    });

    // 32MiB 초과 할당 즉시 거부
    expect(() => profiledPool.acquire("oversize", 33 * MIB, () => ({ id: "oversize" }))).toThrow(/budget/);

    const stale = profiledPool.acquire("stale-tex", 10 * MIB, () => ({ id: "stale" }));
    stale.release();
    const keep = profiledPool.acquire("hero-tex", 6 * MIB, () => ({ id: "hero" }));
    keep.release();
    expect(profiledPool.snapshot().idleCount).toBe(2);

    const plan = profiledPool.planVramResidency(
      [
        { id: "hero-tex", bytes: 18 * MIB, distanceMeters: 2, visible: true, lastUsedTick: 100, pinned: true },
        { id: "stale-tex", bytes: 18 * MIB, distanceMeters: 40, visible: false, lastUsedTick: 5 },
      ],
      { currentTick: 100, evictIdleOnPlan: true },
    );
    expect(plan.backend).toBe("wasm64");
    expect(plan.evictIds).toContain("stale-tex");
    expect(dispose).toHaveBeenCalledWith({ id: "stale" });
    expect(profiledPool.snapshot().idleCount).toBe(1);
    profiledPool.dispose();

    // 일반 리소스 풀 및 타일 슬랩 풀 팩토리 검증
    const basePool = createStudioScene3dResourcePool<object>({
      maxBytes: 64 * MIB,
      maxIdleBytes: 32 * MIB,
      maxIdleEntries: 4,
      dispose() {},
    });
    const basePlan = basePool.planVramResidency(
      [{ id: "a", bytes: 8 * MIB, distanceMeters: 3, visible: true, lastUsedTick: 1 }],
      { currentTick: 2 },
    );
    expect(basePlan.withinBudget).toBe(true);
    basePool.dispose();

    const slabPool = createStudioScene3dTiledReadbackSlabPool({ profileId: "mobile-hero" });
    expect(slabPool.snapshot().maxBytes).toBe(128 * MIB);
    slabPool.dispose();
  });

  it("4. 2,000개 텍스처 VRAM 레지던시 스케줄링 WASM64 vs JS 벤치마크를 측정한다", () => {
    const textures: StudioBg3dVramTextureEntry[] = Array.from({ length: 2_000 }, (_, i) => ({
      id: `tex-${i}`,
      bytes: ((i % 4) + 1) * 512 * 1024,
      distanceMeters: (i % 60) + 1,
      visible: i % 3 !== 0,
      lastUsedTick: 1000 - (i % 500),
      pinned: i < 20,
    }));
    const governor = new StudioBg3dVramResidencyGovernor();

    const t0 = performance.now();
    const wasmPlan = governor.plan(textures, {
      profileId: "desktop-hero",
      currentTick: 1000,
      requestedBackend: "wasm64",
      kernel: kernel64,
    });
    const wasmMs = performance.now() - t0;

    const t1 = performance.now();
    const tsPlan = governor.plan(textures, {
      profileId: "desktop-hero",
      currentTick: 1000,
      requestedBackend: "ts-reference",
    });
    const tsMs = performance.now() - t1;

    expect(wasmPlan.finalResidentBytes).toBe(tsPlan.finalResidentBytes);
    expect(wasmPlan.downgradedCount).toBe(tsPlan.downgradedCount);
    console.info(
      `[BENCH][vram-residency] 2000tex wasm64=${wasmMs.toFixed(2)}ms ts=${tsMs.toFixed(2)}ms speedup=${(tsMs / Math.max(0.01, wasmMs)).toFixed(2)}x saved=${(wasmPlan.totalSavedBytes / MIB).toFixed(1)}MiB`,
    );
  });
});
