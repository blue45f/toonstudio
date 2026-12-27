import { describe, expect, it, vi } from "vitest";

import {
  DirtyFrameClock,
  WebGl2DirtyTileBackend,
  compositeDirtyTilesIntegerCpu,
  createDirtyTileCompositor,
  integerSourceOverPixel,
  normalizeDisjointDirtyTiles,
} from "./dirty-tile-compositor";
import { ShaderPipelineOpfsCache, clearShaderRecipeMemoryFallbackForTests } from "./shader-pipeline-opfs-cache";

describe("dirty-tile-compositor", () => {
  it("computes deterministic integer source-over pixel math over dirty tiles only", () => {
    const width = 4;
    const height = 4;
    const dst = new Uint8Array(width * height * 4);
    const src = new Uint8Array(width * height * 4);
    // Clean backdrop (rgba 100, 120, 140, 255)
    for (let i = 0; i < width * height; i += 1) {
      dst[i * 4] = 100;
      dst[i * 4 + 1] = 120;
      dst[i * 4 + 2] = 140;
      dst[i * 4 + 3] = 255;
      src[i * 4] = 200;
      src[i * 4 + 1] = 60;
      src[i * 4 + 2] = 20;
      src[i * 4 + 3] = 128;
    }

    const touched = compositeDirtyTilesIntegerCpu({
      dstRgba: dst,
      srcRgba: src,
      width,
      height,
      dirtyTiles: [{ x: 1, y: 1, width: 2, height: 2 }],
      opacityU8: 255,
    });
    expect(touched).toBe(4);
    // Untouched pixel (0,0) unchanged
    expect(Array.from(dst.subarray(0, 4))).toEqual([100, 120, 140, 255]);
    // Touched pixel (1,1) matches integerSourceOverPixel bit-for-bit
    const [er, eg, eb, ea] = integerSourceOverPixel(100, 120, 140, 255, 200, 60, 20, 128, 255);
    const off11 = (1 * width + 1) * 4;
    expect([dst[off11], dst[off11 + 1], dst[off11 + 2], dst[off11 + 3]]).toEqual([er, eg, eb, ea]);
  });

  it("selects WebGPU when device available, populates shader OPFS/IDB cache, and notifies on device.lost", async () => {
    clearShaderRecipeMemoryFallbackForTests();
    let resolveLost!: (info: GPUDeviceLostInfo) => void;
    const lostPromise = new Promise<GPUDeviceLostInfo>((res) => {
      resolveLost = res;
    });
    const destroySpy = vi.fn();
    const mappedBytes = new Uint8Array(4 * 4 * 4);
    mappedBytes.set([10, 20, 30, 255], 0);

    const mockDevice = {
      lost: lostPromise,
      createShaderModule: vi.fn(() => ({})),
      createComputePipeline: vi.fn(() => ({ getBindGroupLayout: () => ({}) })),
      createBuffer: vi.fn(() => ({
        destroy: destroySpy,
        mapAsync: vi.fn(async () => undefined),
        getMappedRange: () => mappedBytes.buffer,
        unmap: vi.fn(),
      })),
      createBindGroup: vi.fn(() => ({})),
      createCommandEncoder: vi.fn(() => ({
        beginComputePass: () => ({
          setPipeline: vi.fn(),
          setBindGroup: vi.fn(),
          dispatchWorkgroups: vi.fn(),
          end: vi.fn(),
        }),
        copyBufferToBuffer: vi.fn(),
        finish: vi.fn(() => ({})),
      })),
      queue: {
        writeBuffer: vi.fn(),
        submit: vi.fn(),
      },
    } as unknown as GPUDevice;

    const cache = new ShaderPipelineOpfsCache({ opfsRoot: null, idb: null });
    const backend = await createDirtyTileCompositor({ preference: "auto", gpuDevice: mockDevice, shaderCache: cache });
    expect(backend.kind).toBe("webgpu");

    const dst = new Uint8Array(4 * 4 * 4);
    const src = new Uint8Array(4 * 4 * 4);
    await backend.compositeDirtyTiles({ dstRgba: dst, srcRgba: src, width: 4, height: 4, dirtyTiles: [{ x: 0, y: 0, width: 2, height: 2 }], opacityU8: 255 });
    // Buffers stay pooled across dispatches until device.lost or dispose().
    expect(destroySpy).toHaveBeenCalledTimes(0);
    expect(dst.subarray(0, 4)).toEqual(new Uint8Array([10, 20, 30, 255]));

    const onLost = vi.fn();
    backend.onDeviceLost(onLost);
    resolveLost({ reason: "destroyed", message: "gpu reset" } as GPUDeviceLostInfo);
    await Promise.resolve();
    expect(destroySpy).toHaveBeenCalledTimes(5);
    expect(onLost).toHaveBeenCalledWith("gpu reset");
    expect(backend.diagnostics().lost).toBe(true);
    expect(backend.diagnostics().epoch).toBe(2);
  });

  it("falls back WebGPU -> WebGL2 integer FBO -> WASM CPU in auto mode, but fails closed when explicitly pinned", async () => {
    const deleteTexture = vi.fn();
    const deleteProgram = vi.fn();
    const mockGl = {
      VERTEX_SHADER: 0x8b31,
      FRAGMENT_SHADER: 0x8b30,
      COMPILE_STATUS: 0x8b81,
      LINK_STATUS: 0x8b82,
      ARRAY_BUFFER: 0x8892,
      STATIC_DRAW: 0x88e4,
      FRAMEBUFFER: 0x8d40,
      COLOR_ATTACHMENT0: 0x8ce0,
      TEXTURE_2D: 0x0de1,
      TEXTURE_MIN_FILTER: 0x2801,
      TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_WRAP_S: 0x2802,
      TEXTURE_WRAP_T: 0x2803,
      NEAREST: 0x2600,
      CLAMP_TO_EDGE: 0x812f,
      RGBA8UI: 0x8d7c,
      RGBA_INTEGER: 0x8d99,
      UNSIGNED_BYTE: 0x1401,
      FLOAT: 0x1406,
      UNPACK_ALIGNMENT: 0x0cf5,
      TEXTURE0: 0x84c0,
      TEXTURE1: 0x84c1,
      SCISSOR_TEST: 0x0c11,
      TRIANGLES: 0x0004,
      createShader: () => ({}),
      shaderSource: vi.fn(),
      compileShader: vi.fn(),
      getShaderParameter: () => true,
      deleteShader: vi.fn(),
      createProgram: () => ({}),
      attachShader: vi.fn(),
      linkProgram: vi.fn(),
      getProgramParameter: () => true,
      deleteProgram,
      createBuffer: () => ({}),
      bindBuffer: vi.fn(),
      bufferData: vi.fn(),
      deleteBuffer: vi.fn(),
      createFramebuffer: () => ({}),
      bindFramebuffer: vi.fn(),
      framebufferTexture2D: vi.fn(),
      deleteFramebuffer: vi.fn(),
      createTexture: () => ({}),
      bindTexture: vi.fn(),
      texParameteri: vi.fn(),
      texImage2D: vi.fn(),
      deleteTexture,
      pixelStorei: vi.fn(),
      viewport: vi.fn(),
      useProgram: vi.fn(),
      enableVertexAttribArray: vi.fn(),
      vertexAttribPointer: vi.fn(),
      activeTexture: vi.fn(),
      getUniformLocation: () => ({}),
      uniform1i: vi.fn(),
      uniform1ui: vi.fn(),
      enable: vi.fn(),
      scissor: vi.fn(),
      drawArrays: vi.fn(),
      disable: vi.fn(),
      readPixels: vi.fn(),
    } as unknown as WebGL2RenderingContext;

    const glBackend = await createDirtyTileCompositor({ preference: "auto", gpuDevice: null, gl2Context: mockGl });
    expect(glBackend).toBeInstanceOf(WebGl2DirtyTileBackend);
    await glBackend.compositeDirtyTiles({
      dstRgba: new Uint8Array(64),
      srcRgba: new Uint8Array(64),
      width: 4,
      height: 4,
      dirtyTiles: [{ x: 0, y: 0, width: 2, height: 2 }],
      opacityU8: 255,
    });
    expect(deleteTexture).toHaveBeenCalledTimes(3);
    glBackend.dispose();
    expect(deleteProgram).toHaveBeenCalledTimes(1);

    const cpuBackend = await createDirtyTileCompositor({ preference: "auto", gpuDevice: null, gl2Context: null });
    expect(cpuBackend.kind).toBe("wasm-cpu");

    await expect(createDirtyTileCompositor({ preference: "webgpu", gpuDevice: null })).rejects.toThrow(/WebGPU/i);
  });

  it("tracks 120Hz DirtyFrameClock budget overruns cleanly", () => {
    const clock = new DirtyFrameClock();
    clock.enqueueDirtyRect({ x: 10, y: 20, width: 32, height: 32 });
    const rects = clock.drainDirtyRects(100, 100);
    expect(rects).toEqual([{ x: 10, y: 20, width: 32, height: 32 }]);
    expect(clock.recordFrameDuration(4.2)).toBe(true);
    expect(clock.recordFrameDuration(12.5)).toBe(false);
    expect(clock.telemetry().overrunCount).toBe(1);
  });

  it("decomposes overlapping dirtyTiles into strictly disjoint rects for WebGPU and CPU single-pass blending", async () => {
    const overlapping = [
      { x: 0, y: 0, width: 4, height: 4 },
      { x: 2, y: 2, width: 4, height: 4 },
      { x: 0, y: 0, width: 4, height: 4 },
    ];
    const disjoint = normalizeDisjointDirtyTiles(overlapping, 8, 8);
    // Verify pairwise disjointness and exact union pixel count (16 + 16 - 4 = 28).
    let totalPixels = 0;
    for (let i = 0; i < disjoint.length; i += 1) {
      const a = disjoint[i]!;
      expect(a.width).toBeGreaterThan(0);
      expect(a.height).toBeGreaterThan(0);
      totalPixels += a.width * a.height;
      for (let j = i + 1; j < disjoint.length; j += 1) {
        const b = disjoint[j]!;
        const xOverlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const yOverlap = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        expect(xOverlap <= 0 || yOverlap <= 0).toBe(true);
      }
    }
    expect(totalPixels).toBe(28);

    // CPU single-pass blending produces exact single blend inside overlap region (2,2).
    const dst = new Uint8Array(8 * 8 * 4);
    const src = new Uint8Array(8 * 8 * 4);
    for (let i = 0; i < 64; i += 1) {
      dst.set([100, 120, 140, 255], i * 4);
      src.set([200, 60, 20, 128], i * 4);
    }
    const touched = compositeDirtyTilesIntegerCpu({
      dstRgba: dst,
      srcRgba: src,
      width: 8,
      height: 8,
      dirtyTiles: overlapping,
      opacityU8: 255,
    });
    expect(touched).toBe(28);
    const [er, eg, eb, ea] = integerSourceOverPixel(100, 120, 140, 255, 200, 60, 20, 128, 255);
    const overlapOff = (2 * 8 + 2) * 4;
    expect([dst[overlapOff], dst[overlapOff + 1], dst[overlapOff + 2], dst[overlapOff + 3]]).toEqual([er, eg, eb, ea]);

    // WebGPU backend uploads disjoint tile descriptors and dispatches exact Z = disjoint.length workgroups.
    let dispatchedZ = 0;
    let uploadedTileU32: Uint32Array | null = null;
    const mappedBytes = new Uint8Array(8 * 8 * 4);
    const mockDevice = {
      lost: new Promise(() => undefined),
      createShaderModule: vi.fn(() => ({})),
      createComputePipeline: vi.fn(() => ({ getBindGroupLayout: () => ({}) })),
      createBuffer: vi.fn(() => ({
        destroy: vi.fn(),
        mapAsync: vi.fn(async () => undefined),
        getMappedRange: () => mappedBytes.buffer,
        unmap: vi.fn(),
      })),
      createBindGroup: vi.fn(() => ({})),
      createCommandEncoder: vi.fn(() => ({
        beginComputePass: () => ({
          setPipeline: vi.fn(),
          setBindGroup: vi.fn(),
          dispatchWorkgroups: (_x: number, _y: number, z: number) => {
            dispatchedZ = z;
          },
          end: vi.fn(),
        }),
        copyBufferToBuffer: vi.fn(),
        finish: vi.fn(() => ({})),
      })),
      queue: {
        writeBuffer: vi.fn((_buf: unknown, _off: number, data: ArrayBufferView) => {
          if (data instanceof Uint32Array && data.length === disjoint.length * 4) {
            uploadedTileU32 = new Uint32Array(data);
          }
        }),
        submit: vi.fn(),
      },
    } as unknown as GPUDevice;

    const gpuBackend = await createDirtyTileCompositor({ preference: "webgpu", gpuDevice: mockDevice });
    const gpuTouched = await gpuBackend.compositeDirtyTiles({
      dstRgba: new Uint8Array(8 * 8 * 4),
      srcRgba: new Uint8Array(8 * 8 * 4),
      width: 8,
      height: 8,
      dirtyTiles: overlapping,
      opacityU8: 255,
    });
    expect(gpuTouched).toBe(28);
    expect(dispatchedZ).toBe(disjoint.length);
    expect(uploadedTileU32).not.toBeNull();
  });
});
