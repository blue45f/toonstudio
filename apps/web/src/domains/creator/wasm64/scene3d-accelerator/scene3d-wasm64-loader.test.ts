/// <reference types="node" />

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { decodeStudioBg3dThreeRgbaDepth } from "../../bg3d/studio-bg3d-lt-render";
import { removeStudioBg3dSkpDuplicateTriangles } from "../../bg3d/studio-bg3d-skp-duplicate-triangles";
import { Studio3DSceneAutoCulling } from "../../scene-3d/studio-3d-scene-auto-culling";
import {
  createStudioVrmSpringBoneState,
  displaceStudioVrmSpringBoneTail,
  settleStudioVrmSpringBonesUntilStable,
} from "../../vrm/studio-vrm-springbone-core";
import {
  detectScene3dMemory64Support,
  getReadyScene3dWasmKernel,
  inspectScene3dWasmMemoryFlags,
  loadScene3dWasmKernelFromBytes,
  preloadScene3dWasmKernel,
  resetScene3dWasmKernelCache,
  SCENE3D_ARCH_ROLE,
  SCENE3D_KERNELS_EXPECTED_ABI,
  SCENE3D_KERNELS_EXPECTED_CAPABILITIES,
  SCENE3D_SCULPT_MODE,
  SCENE3D_SCREENTONE_PATTERN,
  SCENE3D_SYMMETRY_AXIS,
  SCENE3D_TONE_MODE,
  SCENE3D_VRAM_ACTION,
  SCENE3D_WASM32_URL,
  SCENE3D_WASM64_URL,
  SCENE3D_WASM_MEMORY64_FLAG,
  type Scene3dWasmKernel,
} from "./scene3d-wasm64-loader";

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

describe("실물 Rust WASM64(Memory64) + WASM32 scene3d-kernels 로더 및 5대 커널 계약 검증", () => {
  let wasm64Bytes: Uint8Array;
  let wasm32Bytes: Uint8Array;
  let kernel64: Scene3dWasmKernel;
  let kernel32: Scene3dWasmKernel;

  beforeAll(async () => {
    wasm64Bytes = readWasmBinary("studio-wasm64-scene3d-kernels-memory64.wasm");
    wasm32Bytes = readWasmBinary("studio-wasm64-scene3d-kernels.wasm");
    kernel64 = await loadScene3dWasmKernelFromBytes(wasm64Bytes, {
      expectMemory64: true,
      resolvedUrl: SCENE3D_WASM64_URL,
    });
    kernel32 = await loadScene3dWasmKernelFromBytes(wasm32Bytes, {
      expectMemory64: false,
      resolvedUrl: SCENE3D_WASM32_URL,
    });
  });

  afterEach(() => {
    resetScene3dWasmKernelCache(null);
  });

  afterAll(() => {
    kernel64.dispose();
    kernel32.dispose();
  });

  it("1. Memory64(0x04) / WASM32(0x00) 바이너리 메타데이터·협상·폴백을 검증한다", async () => {
    expect(detectScene3dMemory64Support()).toBe(true);
    expect(detectScene3dMemory64Support(() => false)).toBe(false);

    const sec64 = inspectScene3dWasmMemoryFlags(wasm64Bytes);
    const sec32 = inspectScene3dWasmMemoryFlags(wasm32Bytes);
    expect(sec64.isMemory64).toBe(true);
    expect(sec64.flags & SCENE3D_WASM_MEMORY64_FLAG).toBe(SCENE3D_WASM_MEMORY64_FLAG);
    expect(sec32.isMemory64).toBe(false);
    expect(sec32.flags).toBe(0x00);

    expect(kernel64.getMetadata()).toMatchObject({
      backend: "wasm64",
      addressBits: 64,
      memory64Active: true,
      abiVersion: SCENE3D_KERNELS_EXPECTED_ABI,
      capabilities: SCENE3D_KERNELS_EXPECTED_CAPABILITIES,
    });
    expect(kernel32.getMetadata()).toMatchObject({
      backend: "wasm32",
      addressBits: 32,
      memory64Active: false,
      abiVersion: SCENE3D_KERNELS_EXPECTED_ABI,
      capabilities: SCENE3D_KERNELS_EXPECTED_CAPABILITIES,
    });

    // auto 협상: wasm64 우선
    const seen64: string[] = [];
    const pre64 = await preloadScene3dWasmKernel({
      fetchFn: async (input) => {
        const url = String(input);
        seen64.push(url);
        return url === SCENE3D_WASM64_URL ? makeWasmResponse(wasm64Bytes) : new Response(null, { status: 404 });
      },
    });
    expect(pre64?.backend).toBe("wasm64");
    expect(getReadyScene3dWasmKernel()).toBe(pre64);
    expect(seen64).toEqual([SCENE3D_WASM64_URL]);
    pre64?.dispose();

    // wasm64 404 시 wasm32 자동 폴백
    const seenFallback: string[] = [];
    const pre32 = await preloadScene3dWasmKernel({
      fetchFn: async (input) => {
        const url = String(input);
        seenFallback.push(url);
        return url === SCENE3D_WASM32_URL ? makeWasmResponse(wasm32Bytes) : new Response(null, { status: 404 });
      },
    });
    expect(pre32?.backend).toBe("wasm32");
    expect(seenFallback).toEqual([SCENE3D_WASM64_URL, SCENE3D_WASM32_URL]);
    pre32?.dispose();

    // 모두 실패 시 예외 없이 null 반환
    const offline = await preloadScene3dWasmKernel({
      fetchFn: async () => new Response(null, { status: 404 }),
    });
    expect(offline).toBeNull();
    expect(getReadyScene3dWasmKernel()).toBeNull();
  });

  it("2. 메시 SKP 중복 제거·대칭 조형·법선·용접이 wasm64/wasm32 및 TS 정본과 일치한다", () => {
    const positions = new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0,
      -0, 0, -0, 1, -0, 0, 0, 1, -0,
      2, 2, 0,
    ]);
    const normals = new Float32Array([
      0, 0, 1, 0, 0, 1, 0, 0, 1,
      0, 0, 1, 0, 0, 1, 0, 0, 1,
      0, 0, 1,
    ]);
    const uvs = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0.5, 0.5]);
    const indices = new Uint32Array([0, 1, 2, 4, 5, 3, 0, 2, 1, 6, 6, 6]);

    const tsRef = removeStudioBg3dSkpDuplicateTriangles({
      geomName: "skp-dedup-test",
      positions,
      normals,
      uvs,
      indices,
      materialIndex: 0,
    });

    for (const kernel of [kernel64, kernel32]) {
      const dedup = kernel.skpDedupOrientedTriangles(positions, normals, uvs, indices);
      expect(dedup.skipped).toBe(tsRef.skipped);
      expect(dedup.removedTriangles).toBe(tsRef.removedTriangles);
      expect(Array.from(dedup.indices)).toEqual(Array.from(tsRef.primitive.indices));

      const sculptPos = new Float32Array([1, 0, 0, -1, 0, 0, 4, 0, 0]);
      const hits = kernel.sculptDeformSymmetric({
        positions: sculptPos,
        mode: SCENE3D_SCULPT_MODE.Grab,
        symmetryMask: SCENE3D_SYMMETRY_AXIS.X,
        center: [1, 0, 0],
        delta: [0.3, 0.4, 0],
        radius: 0.5,
        strength: 1.0,
      });
      expect(hits).toBe(2);
      expect(sculptPos[0]).toBeCloseTo(1.3, 5);
      expect(sculptPos[3]).toBeCloseTo(-1.3, 5);

      const nrms = kernel.recomputeAreaWeightedNormals(
        new Float32Array([0, 0, 0, 2, 0, 0, 0, 2, 0]),
        new Uint32Array([0, 1, 2]),
      );
      expect(nrms[2]).toBeCloseTo(1, 5);

      const welded = kernel.weldQuantizedVertices(
        new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0.0001, 0, 0]),
        new Uint32Array([0, 1, 2, 3, 1, 2]),
        1e-3,
      );
      expect(welded.uniqueVertexCount).toBe(3);
      expect(welded.indices[0]).toBe(welded.indices[3]);
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }
  });

  it("3. Live Ink 깊이/휘도 디코드·G-Buffer 선화·셀/망점 타일 위상이 wasm64/wasm32 및 TS 정본과 일치한다", () => {
    const depthRgba = new Uint8Array([
      128, 64, 32, 16, 10, 20, 30, 40,
      255, 255, 255, 255, 0, 0, 0, 0,
    ]);
    const colorRgba = new Uint8Array([
      255, 255, 255, 255, 100, 150, 200, 255,
      255, 0, 0, 255, 0, 255, 0, 255,
    ]);
    const tsDepth = decodeStudioBg3dThreeRgbaDepth({ width: 2, height: 2, rgba: depthRgba, flipY: true });

    for (const kernel of [kernel64, kernel32]) {
      const dec = kernel.decodeThreeRgbaDepthAndLuma({
        width: 2,
        height: 2,
        depthRgba,
        colorRgba,
        flipDepthY: true,
      });
      expect(dec.pixelCount).toBe(4);
      for (let i = 0; i < 4; i += 1) {
        expect(dec.depth![i]).toBeCloseTo(tsDepth[i]!, 6);
      }
      expect(dec.luma![2]).toBeCloseTo(0.2126, 4);

      const w = 8;
      const h = 8;
      const depth = new Float32Array(w * h).fill(0.85);
      const normalRgba = new Uint8Array(w * h * 4);
      for (let i = 0; i < w * h; i += 1) {
        normalRgba[i * 4] = 128;
        normalRgba[i * 4 + 1] = 128;
        normalRgba[i * 4 + 2] = 255;
        normalRgba[i * 4 + 3] = 255;
      }
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < 4; x += 1) depth[y * w + x] = 0.2;
      }
      const ink = kernel.extractGbufferLiveInk({
        width: w,
        height: h,
        depth,
        normalRgba,
        depthThreshold: 0.05,
        depthSoftness: 0.1,
        creaseCos: 0.85,
        lineStrength: 1.0,
        nearWidthPx: 1.0,
        farWidthPx: 1.0,
        hiddenLineRemoval: true,
      });
      expect(ink.activePixels).toBeGreaterThan(0);
      expect(ink.ink[4 * w + 3]).toBeGreaterThan(200);
      expect(ink.ink[4 * w + 4]).toBe(0);

      const cel = kernel.renderCelAndScreentone({
        width: 2,
        height: 2,
        colorRgba,
        luma: dec.luma!,
        mode: SCENE3D_TONE_MODE.Screentone,
        pattern: SCENE3D_SCREENTONE_PATTERN.Crosshatch,
        levels: 4,
        opacity: 1,
        frequency: 60,
        angleDegrees: 45,
        windowX: 4,
        windowY: 4,
      });
      expect(cel.rgba.length).toBe(16);
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }
  });

  it("4. 절두체 컬링·Cutaway·Indirect 패킹 및 Flat-BVH 레이캐스트를 wasm64/wasm32에서 검증한다", () => {
    const vp = new Float32Array([
      0.1, 0, 0, 0,
      0, 0.1, 0, 0,
      0, 0, 0.1, 0,
      0, 0, 0, 1,
    ]);
    const tsCull = new Studio3DSceneAutoCulling();
    tsCull.registerElement({
      id: "ceil",
      role: "ceiling",
      boundingBox: { min: [-2, 2.8, -2], max: [2, 3.2, 2] },
      normal: [0, -1, 0],
    });
    tsCull.registerElement({
      id: "wall",
      role: "wall-front",
      boundingBox: { min: [-2, 0, -2.2], max: [2, 3, -1.8] },
      normal: [0, 0, 1],
    });
    const tsVis = tsCull.evaluateComponentVisibility([0, 5, -5], [0, 1, 0]);
    expect(tsVis.get("ceil")?.isVisible).toBe(false);
    expect(tsVis.get("wall")?.isVisible).toBe(false);

    const boundsAndNormals = new Float32Array([
      -2, 2.8, -2, 2, 3.2, 2, 0, -1, 0,
      -2, 0, -2.2, 2, 3, -1.8, 0, 0, 1,
      -2, -0.2, -2, 2, 0.2, 2, 0, 1, 0,
      40, 0, 0, 44, 2, 2, 0, 1, 0,
    ]);
    const rolesAndGroups = new Uint32Array([
      SCENE3D_ARCH_ROLE.Ceiling, 5,
      SCENE3D_ARCH_ROLE.WallFront, 5,
      SCENE3D_ARCH_ROLE.Floor, 1,
      SCENE3D_ARCH_ROLE.Generic, 2,
    ]);
    const drawTemplates = new Uint32Array([
      36, 1, 0, 0, 0,
      24, 1, 36, 4, 1,
      12, 2, 60, 8, 2,
      18, 1, 72, 12, 3,
    ]);

    const aabbs = new Float32Array([
      0, 0, 0, 1, 1, 1,
      4, 0, 0, 5, 1, 1,
      8, 0, 0, 9, 1, 1,
      12, 0, 0, 13, 1, 1,
    ]);

    for (const kernel of [kernel64, kernel32]) {
      const cull = kernel.cullFrustumCutawayAndPackIndirect({
        viewProj: vp,
        cameraPos: [0, 5, -5],
        targetPos: [0, 1, 0],
        lodDistancesM: [4, 8, 14],
        cutawayOpacity: 0.0,
        boundsAndNormals,
        rolesAndGroups,
        drawTemplates,
      });
      expect(cull.cutawayCount).toBe(2);
      expect(cull.visibleDrawCount).toBe(1);
      expect(Array.from(cull.indirectDraws)).toEqual([12, 2, 60, 8, 2]);
      expect(Array.from(cull.groupSpans)).toEqual([1, 0, 1]);

      const bvh = kernel.buildFlatBvh3d(aabbs);
      expect(bvh.nodeCount).toBeGreaterThanOrEqual(1);
      const rayRes = kernel.raycastFlatBvh3d(bvh, [8.5, 0.5, -5], [0, 0, 1], 0, 50);
      expect(Array.from(rayRes.hitPrims)).toContain(2);

      const oneShot = kernel.buildAndRaycastFlatBvh3d(aabbs, [4.5, 0.5, -5], [0, 0, 1], 0, 50);
      expect(Array.from(oneShot.hitPrims)).toContain(1);
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }
  });

  it("5. VRM 스프링본 정착·희소 모프 SIMD128·VRAM 플래너·헤일로 타일 스티칭이 정본과 일치한다", () => {
    const tsState = createStudioVrmSpringBoneState({
      chains: [
        {
          id: "hair",
          origin: { x: 0, y: 1.5, z: 0 },
          rootRotation: { x: 0, y: 0, z: 0, w: 1 },
          joints: [
            {
              name: "j0",
              restDir: { x: 0, y: -1, z: 0 },
              length: 0.2,
              settings: { stiffness: 0.8, drag: 0.4, gravityPower: 1.0, gravityDir: { x: 0, y: -1, z: 0 }, hitRadius: 0.02 },
            },
          ],
        },
      ],
      colliders: [{ kind: "sphere", center: { x: 0, y: 1.35, z: 0 }, radius: 0.08, inside: false }],
    });
    displaceStudioVrmSpringBoneTail(tsState, 0, 0, { x: 0.2, y: 1.5, z: 0 });
    const tsReport = settleStudioVrmSpringBonesUntilStable(tsState, { dt: 1 / 60, epsilon: 1e-4, maxSteps: 240 });
    const tsTail = tsState.chains[0]!.joints[0]!.currentTail;

    for (const kernel of [kernel64, kernel32]) {
      const jointState = new Float32Array([0.2, 1.5, 0, 0.2, 1.5, 0]);
      const spring = kernel.settleVrmSpringBoneChains({
        chainMeta: new Uint32Array([0, 1]),
        chainRoots: new Float32Array([0, 1.5, 0, 0, 0, 0, 1]),
        jointParams: new Float32Array([0, -1, 0, 0.2, 0.8, 0.4, 1.0, 0, -1, 0, 0.02]),
        jointState,
        colliders: new Float32Array([0, 0, 1.35, 0, 0, 0, 0, 0.08, 0]),
        dt: 1 / 60,
        settleEps: 1e-4,
        maxSteps: 240,
        includeWorldQuats: true,
      });
      expect(spring.settled).toBe(tsReport.settled);
      expect(Math.abs(spring.stepsExecuted - tsReport.steps)).toBeLessThanOrEqual(2);
      expect(jointState[0]).toBeCloseTo(tsTail.x, 3);
      expect(jointState[1]).toBeCloseTo(tsTail.y, 3);
      expect(jointState[2]).toBeCloseTo(tsTail.z, 3);
      expect(spring.worldQuats?.length).toBe(4);

      const morph = kernel.accumulateSparseMorphTargets(
        new Float32Array([1, 2, 3, 4, 5, 6, 7]),
        new Float32Array([2, 0, 0, 0, 0, 0, 2, 9, 9, 9, 9, 9, 9, 9]),
        new Float32Array([0.5, 1e-7]),
        1e-5,
      );
      expect(morph.activeTargets).toBe(1);
      expect(Array.from(morph.positions)).toEqual([2, 2, 3, 4, 5, 6, 8]);

      const vram = kernel.planVramResidencyActions({
        texBytes: new Uint32Array([4_000_000, 4_000_000, 4_000_000, 4_000_000]),
        distancesM: new Float32Array([2, 30, 25, 5]),
        visibleFlags: new Uint8Array([1, 0, 1, 1]),
        lastUsedTicks: new Uint32Array([100, 10, 80, 95]),
        pinnedFlags: new Uint8Array([1, 0, 0, 0]),
        currentTick: 100,
        budgetBytes: BigInt(5_600_000),
      });
      expect(Array.from(vram.actions)).toEqual([
        SCENE3D_VRAM_ACTION.KeepFull,
        SCENE3D_VRAM_ACTION.Evict,
        SCENE3D_VRAM_ACTION.DownsampleMip,
        SCENE3D_VRAM_ACTION.CompressBc1,
      ]);
      expect(vram.finalResidentBytes <= BigInt(5_600_000)).toBe(true);

      const tile = new Uint8Array(4 * 4 * 4).fill(200);
      const dst = new Uint8Array(6 * 6 * 4);
      const stitched = kernel.stitchHaloTileRgba({
        tileRgba: tile,
        tileWidth: 4,
        tileHeight: 4,
        cropX: 1,
        cropY: 1,
        copyWidth: 2,
        copyHeight: 2,
        dstRgba: dst,
        fullWidth: 6,
        fullHeight: 6,
        dstX: 2,
        dstY: 2,
      });
      expect(stitched).toBe(4);
      expect(dst[(2 * 6 + 2) * 4]).toBe(200);
      expect(dst[0]).toBe(0);
      expect(kernel.getSlabUsedBytes()).toBe(0);
    }
  });

  it("6. decodeThreeRgbaDepthAndLuma는 동일하거나 겹치는 outDepth/outLuma 버퍼를 RangeError로 거부한다", () => {
    const rgba = new Uint8Array(4 * 4).fill(128);
    const shared = new Float32Array(8);
    const same = shared.subarray(0, 4);
    const overlapping = shared.subarray(2, 6);
    const disjoint = shared.subarray(4, 8);

    expect(() => kernel64.decodeThreeRgbaDepthAndLuma({
      width: 2, height: 2, depthRgba: rgba, colorRgba: rgba, outDepth: same, outLuma: same,
    })).toThrow(RangeError);
    expect(() => kernel64.decodeThreeRgbaDepthAndLuma({
      width: 2, height: 2, depthRgba: rgba, colorRgba: rgba, outDepth: same, outLuma: overlapping,
    })).toThrow(RangeError);
    const ok = kernel64.decodeThreeRgbaDepthAndLuma({
      width: 2, height: 2, depthRgba: rgba, colorRgba: rgba, outDepth: same, outLuma: disjoint,
    });
    expect(ok.depth).toBe(same);
    expect(ok.luma).toBe(disjoint);
    expect(ok.pixelCount).toBe(4);
  });
});
