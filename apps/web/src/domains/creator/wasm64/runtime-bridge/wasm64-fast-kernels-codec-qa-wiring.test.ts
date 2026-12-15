import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { contentAwareFillPixels } from "../../fill/content-aware-fill";
import { scanFloodRegionMask } from "../../workspace/flood-fill";
import { tracePieceToBezierSegments } from "../../studio-image-trace";
import { scanMagicWandRegionFromImageData, traceMaskContours } from "../../studio-magic-wand";
import { deformPuppetPointsRigidMls, puppetMeshVertices } from "../../workspace/puppet-warp";
import { raycastMeshClosest, type Vec3 } from "../../scene-3d/studio-mesh-integrity-bvh";
import {
  registerStudioFoleyWasm64Accelerator,
  synthesizeLiveStrokeFoleyPcmBlock,
} from "../../studio-cuttoon-editor/studio-live-stroke-foley-pcm-bridge";
import {
  computePerceptualSsim,
  evaluateWebGlGoldenSsimGate,
  synthesizeVrmLookdevFrame,
  applyGoldenRegressionFault,
} from "../../vrm-lookdev-golden/webgl-golden-ssim-gate";
import {
  registerStudioXpbdWasm64Accelerator,
  solveXpbdDistanceConstraints,
} from "../../webgpu-xpbd-lighting/webgpu-xpbd-solver";
import {
  resetStudioWasmDrawingToolsBridge,
  setStudioWasmDrawingToolsAccelerationEnabled,
} from "./studio-wasm64-drawing-tools-bridge";
import {
  getCachedExtendedKernelsRuntime,
  warmExtendedKernelsRuntime,
} from "./wasm64-extended-kernels-loader";
import {
  getCachedStudioWasm64ExtendedSuiteRuntime,
  warmStudioWasm64ExtendedSuiteRuntime,
} from "./wasm64-extended-suite-loader";
import {
  computeCrc32FastWasm,
  computeYcbcrSsimFastWasm,
  createFastKernelsExtFromBytes,
  createFastKernelsExtJsFallbackRuntime,
  findBestPatchMatchFastWasm,
  registerFastKernelsExtRuntime,
  sdfGapCloseFloodFillFastWasm,
  unfilterPngScanlinesFastWasm,
  type FastKernelsExtRuntime,
} from "./wasm64-fast-kernels-ext-loader";

const WASM_DIR = path.resolve(process.cwd(), "apps/web/public/wasm");

function readWasm(fileName: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(WASM_DIR, fileName)));
}

function buildPatternRgba(w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const off = (y * w + x) * 4;
      out[off] = (x * 19 + y * 7) & 0xff;
      out[off + 1] = (y * 23 + 31) & 0xff;
      out[off + 2] = (x * 13 + y * 17 + 64) & 0xff;
      out[off + 3] = 255;
    }
  }
  return out;
}

describe("Rust WASM64 Codec, QA & Live Creator Runtime Wiring", () => {
  let wasm64Bytes: Uint8Array;
  let wasm32Bytes: Uint8Array;
  let suite64Bytes: Uint8Array;
  let rt64: FastKernelsExtRuntime;
  let rt32: FastKernelsExtRuntime;
  let rtJs: FastKernelsExtRuntime;

  beforeAll(async () => {
    wasm64Bytes = readWasm("studio-wasm64-fast-kernels-memory64.wasm");
    wasm32Bytes = readWasm("studio-wasm64-fast-kernels.wasm");
    suite64Bytes = readWasm("studio-wasm64-extended-suite-memory64.wasm");
    rt64 = await createFastKernelsExtFromBytes(wasm64Bytes, { expectMemory64: true });
    rt32 = await createFastKernelsExtFromBytes(wasm32Bytes, { expectMemory64: false });
    rtJs = createFastKernelsExtJsFallbackRuntime("parity-baseline");
  });

  afterEach(() => {
    registerFastKernelsExtRuntime(null);
    registerStudioXpbdWasm64Accelerator(null);
    registerStudioFoleyWasm64Accelerator(null);
    resetStudioWasmDrawingToolsBridge();
    setStudioWasmDrawingToolsAccelerationEnabled(true);
  });

  it("CRC32 IEEE: wasm64, wasm32, and JS match standard test vectors & chunk continuity", () => {
    const vector = new TextEncoder().encode("123456789");
    expect(computeCrc32FastWasm(vector, 0, rt64)).toBe(0xcbf43926);
    expect(computeCrc32FastWasm(vector, 0, rt32)).toBe(0xcbf43926);
    expect(computeCrc32FastWasm(vector, 0, rtJs)).toBe(0xcbf43926);
    expect(computeCrc32FastWasm(new Uint8Array(0), 0x12345678, rt64)).toBe(0x12345678);

    const payload = new Uint8Array(1027);
    for (let i = 0; i < payload.length; i += 1) payload[i] = (i * 41 + 9) & 0xff;
    const c64 = rt64.crc32IeeeU8(payload, 0);
    const c32 = rt32.crc32IeeeU8(payload, 0);
    const cSplit = rt64.crc32IeeeU8(payload.subarray(500), rt64.crc32IeeeU8(payload.subarray(0, 500), 0));
    expect(c64).toBe(c32);
    expect(cSplit).toBe(c64);
    expect(c64).toBe(computeCrc32FastWasm(payload, 0, rtJs));
  });

  it("PNG unfilter scanlines: None/Sub/Up/Avg/Paeth wrap & sub-byte stride match across wasm64/wasm32/JS", () => {
    const scanlines = new Uint8Array([
      0, 10, 20, 30, 40,
      1, 5, 10, 15, 20,
      2, 1, 2, 3, 4,
      3, 12, 24, 36, 48,
      4, 240, 250, 10, 20,
    ]);
    const out64 = unfilterPngScanlinesFastWasm(scanlines, 4, 5, 1, undefined, rt64);
    const out32 = unfilterPngScanlinesFastWasm(scanlines, 4, 5, 1, undefined, rt32);
    const outJs = unfilterPngScanlinesFastWasm(scanlines, 4, 5, 1, undefined, rtJs);
    expect(Array.from(out64)).toEqual(Array.from(outJs));
    expect(Array.from(out32)).toEqual(Array.from(outJs));

    const badFilter = new Uint8Array([9, 1, 2, 3, 4]);
    expect(() => unfilterPngScanlinesFastWasm(badFilter, 1, 1, 4, undefined, rt64)).toThrow();
  });

  it("Windowed YCbCr SSIM & webgl-golden-ssim-gate live wiring detect identical, drift(warn), and inverted frames", () => {
    const golden = synthesizeVrmLookdevFrame({ width: 32, height: 32 });
    const inv = new Uint8ClampedArray(golden.data.length);
    for (let i = 0; i < golden.data.length; i += 4) {
      inv[i] = 255 - golden.data[i]!;
      inv[i + 1] = 255 - golden.data[i + 1]!;
      inv[i + 2] = 255 - golden.data[i + 2]!;
      inv[i + 3] = golden.data[i + 3]!;
    }

    const resSame64 = computeYcbcrSsimFastWasm(golden.data, golden.data, 32, 32, rt64);
    const resSame32 = computeYcbcrSsimFastWasm(golden.data, golden.data, 32, 32, rt32);
    expect(resSame64.backend).toBe("wasm64");
    expect(resSame32.backend).toBe("wasm32");
    expect(resSame64.ssim).toBeCloseTo(1, 5);
    expect(resSame64.maxChannelDiff).toBe(0);
    expect(resSame64.windowCount).toBeGreaterThan(0);

    const resInv64 = computeYcbcrSsimFastWasm(golden.data, inv, 32, 32, rt64);
    expect(resInv64.ssim).toBeLessThan(0.1);
    expect(resInv64.meanLumaDelta).toBeGreaterThan(5);
    expect(resInv64.maxChannelDiff).toBe(255);

    registerFastKernelsExtRuntime(rt64);
    const ssimSameLive = computePerceptualSsim(32, 32, golden.data, golden.data);
    expect(ssimSameLive.ssim).toBeCloseTo(1, 6);
    expect(ssimSameLive.lumaSsim).toBe(1);
    expect(ssimSameLive.chromaSsim).toBe(1);

    const drift = applyGoldenRegressionFault(golden, "subtle-tone-drift");
    const driftReport = evaluateWebGlGoldenSsimGate({
      width: 32,
      height: 32,
      referenceRgba: golden.data,
      candidateRgba: drift.candidate.data,
      shaderRecords: drift.shaderRecords,
    });
    expect(driftReport.verdict).toBe("warn");
    expect(driftReport.ssim).toBeGreaterThanOrEqual(0.88);
    expect(driftReport.ssim).toBeLessThan(0.95);
  });

  it("Masked tile SSD inpaint match & contentAwareFillPixels live wiring exclude holes and preserve texture", () => {
    const w = 24;
    const h = 24;
    const rgba = buildPatternRgba(w, h);
    const mask = new Uint8Array(w * h);
    const stamp = (cx: number, cy: number) => {
      for (let dy = -4; dy <= 4; dy += 1) {
        for (let dx = -4; dx <= 4; dx += 1) {
          const o = ((cy + dy) * w + (cx + dx)) * 4;
          rgba[o] = 225 + dx * 4;
          rgba[o + 1] = 140 + dy * 20;
          rgba[o + 2] = 60;
          rgba[o + 3] = 255;
        }
      }
    };
    stamp(6, 6);
    stamp(18, 6);
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const idx = (6 + dy) * w + (6 + dx);
        mask[idx] = 255;
        rgba[idx * 4] = 0;
        rgba[idx * 4 + 1] = 0;
        rgba[idx * 4 + 2] = 0;
      }
    }

    const m64 = findBestPatchMatchFastWasm(rgba, mask, w, h, 6, 6, 2, 16, rt64);
    const m32 = findBestPatchMatchFastWasm(rgba, mask, w, h, 6, 6, 2, 16, rt32);
    expect(m64.found).toBe(true);
    expect(m64.bestX).toBe(18);
    expect(m64.bestY).toBe(6);
    expect(m32.bestX).toBe(m64.bestX);
    expect(m32.bestY).toBe(m64.bestY);

    registerFastKernelsExtRuntime(rt64);
    const fillMaskData = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i += 1) fillMaskData[i * 4 + 3] = mask[i]!;
    const filled = contentAwareFillPixels(
      { data: rgba, width: w, height: h },
      { data: fillMaskData, width: w, height: h },
      { tilePx: 4 },
    );
    expect(filled.data[(6 * w + 6) * 4]).toBeGreaterThan(200);
  });

  it("Flood-fill SDF gap closing bridges a 2px lineart gap when gapCloseRadiusPx=2", () => {
    const w = 16;
    const h = 16;
    const rgba = new Uint8ClampedArray(w * h * 4);
    const lineart = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i += 1) {
      rgba[i * 4] = 255;
      rgba[i * 4 + 1] = 255;
      rgba[i * 4 + 2] = 255;
      rgba[i * 4 + 3] = 255;
    }
    // Vertical ink barrier at x=8 with 2px gap at y=7..8
    for (let y = 0; y < h; y += 1) {
      if (y === 7 || y === 8) continue;
      const idx = y * w + 8;
      lineart[idx] = 1;
      rgba[idx * 4] = 0;
      rgba[idx * 4 + 1] = 0;
      rgba[idx * 4 + 2] = 0;
    }

    const openOut = sdfGapCloseFloodFillFastWasm(lineart, w, h, 3, 7, 0, undefined, rt64);
    const sealedOut = sdfGapCloseFloodFillFastWasm(lineart, w, h, 3, 7, 2, undefined, rt64);
    expect(openOut![7 * w + 12]).toBe(1);
    expect(sealedOut![7 * w + 12]).toBe(0);

    registerFastKernelsExtRuntime(rt64);
    const liveSealed = scanFloodRegionMask(rgba, w, h, 3, 7, 16, 2);
    expect(liveSealed[7 * w + 3]).toBe(1);
    expect(liveSealed[7 * w + 12]).toBe(0);
  });

  it("Live XPBD cloth distance & Foley biquad accelerators auto-wire via warmExtendedKernelsRuntime", async () => {
    const rt = await warmExtendedKernelsRuntime({ wasm64Bytes, forceBackend: "wasm64" });
    try {
      expect(rt.backend).toBe("wasm64");
      expect(getCachedExtendedKernelsRuntime()).toBe(rt);

      const pos = new Float32Array([0, 0, 0, 2, 0, 0]);
      const invMass = new Float32Array([0, 1]);
      const edges = new Uint32Array([0, 1]);
      const rest = new Float32Array([1]);
      const xpbdRes = solveXpbdDistanceConstraints(pos, invMass, edges, rest, { iterations: 2, compliance: 0, dt: 1 / 60 });
      expect(xpbdRes.backend).toBe("wasm64");
      expect(xpbdRes.accelerated).toBe(true);
      expect(pos[3]).toBeCloseTo(1, 3);

      const foley = synthesizeLiveStrokeFoleyPcmBlock(
        { x: 0, y: 0, pressure: 0.7, tiltX: 20, tiltY: 10, surfaceSubstrate: "arches-300g" },
        128,
        { channels: 2, speedPxPerMs: 1.2 },
      );
      expect(foley.backend).toBe("wasm64");
      expect(foley.accelerated).toBe(true);
      expect(foley.pcm.length).toBe(256);
    } finally {
      rt.dispose();
    }
    expect(getCachedExtendedKernelsRuntime()).toBeNull();
  });

  it("Extended-suite live wiring drives Magic Wand, Image Trace cubic fit, Puppet Warp MLS, and 3D SAH BVH raycast", async () => {
    const suite = await warmStudioWasm64ExtendedSuiteRuntime({ wasmBytes: suite64Bytes, preferMemory64: true });
    expect(getCachedStudioWasm64ExtendedSuiteRuntime()).toBe(suite);
    expect(suite.getMetadata().memory64Active).toBe(true);

    // 1) Magic Wand + Marching Ants
    const wandImg = new Uint8ClampedArray(6 * 6 * 4);
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 6; x += 1) {
        const o = (y * 6 + x) * 4;
        const isRing = x >= 1 && x <= 4 && y >= 1 && y <= 4 && !(x === 2 && y === 2);
        wandImg[o] = isRing ? 200 : 20;
        wandImg[o + 1] = 40;
        wandImg[o + 2] = 40;
        wandImg[o + 3] = 255;
      }
    }
    const region = scanMagicWandRegionFromImageData(wandImg, 6, 6, 1, 1, 10);
    expect(region.outer.length).toBeGreaterThanOrEqual(4);
    expect(region.holes.length).toBe(1);

    const solidMask = new Uint8Array(4 * 4).fill(1);
    expect(traceMaskContours(solidMask, 4, 4, 1, 1).outer.length).toBe(4);

    // 2) Image Trace cubic bezier fit
    const pts: number[] = [];
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2;
      pts.push(50 + Math.cos(a) * 30, 50 + Math.sin(a) * 30);
    }
    const segs = tracePieceToBezierSegments(
      {
        points: pts,
        closed: true,
        holes: [],
        bounds: { x: 20, y: 20, width: 60, height: 60 },
      } as unknown as Parameters<typeof tracePieceToBezierSegments>[0],
      1.5,
    );
    expect(segs.length).toBeGreaterThanOrEqual(2);

    // 3) Puppet Warp Rigid MLS
    const warped = deformPuppetPointsRigidMls(
      [{ x: 0.5, y: 0.5 }],
      [{ id: "p1", restX: 0.5, restY: 0.5, x: 0.65, y: 0.4 }],
    );
    expect(warped[0]!.x).toBeCloseTo(0.65, 3);
    expect(warped[0]!.y).toBeCloseTo(0.4, 3);
    const gridMesh = puppetMeshVertices([{ id: "p1", restX: 0.5, restY: 0.5, x: 0.6, y: 0.5 }], { rigidMlsGrid: 3 });
    expect(gridMesh.rest.length).toBeGreaterThan(5);

    // 4) 3D SAH BVH Raycast parity with JS Moller-Trumbore fallback
    const verts: readonly Vec3[] = [[-1, 0, -1], [1, 0, -1], [1, 0, 1], [-1, 0, 1]];
    const idx = [0, 1, 2, 0, 2, 3];
    const hitWasm = raycastMeshClosest(verts, idx, { origin: [0.2, 5, 0.1], dir: [0, -1, 0] });
    const missWasm = raycastMeshClosest(verts, idx, { origin: [4, 5, 0], dir: [0, -1, 0] });
    expect(hitWasm).not.toBeNull();
    expect(hitWasm!.distance).toBeCloseTo(5, 4);
    expect(hitWasm!.position[1]).toBeCloseTo(0, 4);
    expect(missWasm).toBeNull();

    setStudioWasmDrawingToolsAccelerationEnabled(false);
    const hitJs = raycastMeshClosest(verts, idx, { origin: [0.2, 5, 0.1], dir: [0, -1, 0] });
    expect(hitJs!.distance).toBeCloseTo(hitWasm!.distance, 4);
  });
});
