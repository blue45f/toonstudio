import { describe, expect, it, vi } from "vitest";

import {
  DirtyFrameClock,
  WebGl2DirtyTileBackend,
  compositeDirtyTilesIntegerCpu,
  createDirtyTileCompositor,
  integerSourceOverPixel,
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
    expect(destroySpy).toHaveBeenCalledTimes(5);
    expect(dst.subarray(0, 4)).toEqual(new Uint8Array([10, 20, 30, 255]));

    const onLost = vi.fn();
    backend.onDeviceLost(onLost);
    resolveLost({ reason: "destroyed", message: "gpu reset" } as GPUDeviceLostInfo);
    await Promise.resolve();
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
});
