/**
 * Dirty-tile OffscreenCanvas compositor supporting 120Hz (8.33ms) frame pacing and
 * bit-identical integer source-over arithmetic across WebGPU (WGSL compute),
 * WebGL2 (GLSL RGBA8UI integer FBO + scissor), and WASM/CPU fallback.
 */

import dirtyTileCompositeWgsl from "./shaders/dirty-tile-composite.wgsl?raw";
import {
  DIRTY_TILE_BLIT_RGBA8_FRAG_GLSL,
  DIRTY_TILE_COMPOSITE_FRAG_GLSL,
  DIRTY_TILE_VERTEX_GLSL,
} from "./shaders/dirty-tile-composite.glsl";
import {
  DirtyTileBufferPool,
  computeDirtyRowSpans,
  resolveGpuBufferConstants,
  type DispatchReleaseOutcome,
} from "./dirty-tile-buffer-pool";
import { ShaderPipelineOpfsCache } from "./shader-pipeline-opfs-cache";

export const DIRTY_FRAME_TARGET_HZ = 120 as const;
export const DIRTY_FRAME_BUDGET_MS = 1000 / DIRTY_FRAME_TARGET_HZ; // ~8.333ms

export interface DirtyTileRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type DirtyTileBackendKind = "webgpu" | "webgl2" | "wasm-cpu";
export type DirtyTileBackendPreference = "auto" | DirtyTileBackendKind;

export interface DirtyFrameClockTelemetry {
  readonly frameCount: number;
  readonly overrunCount: number;
  readonly lastFrameMs: number;
  readonly pendingDirtyTiles: number;
}

export class DirtyFrameClock {
  public readonly budgetMs: number;
  private dirtyRects: DirtyTileRect[] = [];
  private frameCount = 0;
  private overrunCount = 0;
  private lastFrameMs = 0;
  private rafHandle: number | null = null;

  public constructor(budgetMs = DIRTY_FRAME_BUDGET_MS) {
    this.budgetMs = Math.max(1, budgetMs);
  }

  public enqueueDirtyRect(rect: DirtyTileRect): void {
    if (rect.width <= 0 || rect.height <= 0) return;
    if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) return;
    this.dirtyRects.push({
      x: Math.max(0, Math.floor(rect.x)),
      y: Math.max(0, Math.floor(rect.y)),
      width: Math.ceil(rect.width),
      height: Math.ceil(rect.height),
    });
  }

  public drainDirtyRects(maxWidth?: number, maxHeight?: number): DirtyTileRect[] {
    if (this.dirtyRects.length === 0) return [];
    const drained = this.dirtyRects;
    this.dirtyRects = [];
    if (maxWidth === undefined || maxHeight === undefined) return drained;
    return drained
      .map((r) => {
        const w = Math.min(r.width, Math.max(0, maxWidth - r.x));
        const h = Math.min(r.height, Math.max(0, maxHeight - r.y));
        return { x: r.x, y: r.y, width: w, height: h };
      })
      .filter((r) => r.width > 0 && r.height > 0);
  }

  public recordFrameDuration(elapsedMs: number): boolean {
    this.frameCount += 1;
    this.lastFrameMs = elapsedMs;
    const withinBudget = elapsedMs <= this.budgetMs;
    if (!withinBudget) this.overrunCount += 1;
    return withinBudget;
  }

  public scheduleNextFrame(onTick: (timestampMs: number) => void): () => void {
    const raf = typeof globalThis.requestAnimationFrame === "function"
      ? globalThis.requestAnimationFrame.bind(globalThis)
      : (cb: (ts: number) => void) => setTimeout(() => cb(Date.now()), Math.round(this.budgetMs)) as unknown as number;
    const caf = typeof globalThis.cancelAnimationFrame === "function"
      ? globalThis.cancelAnimationFrame.bind(globalThis)
      : (id: number) => clearTimeout(id);
    this.rafHandle = raf((ts) => {
      this.rafHandle = null;
      onTick(ts);
    });
    return () => {
      if (this.rafHandle !== null) {
        caf(this.rafHandle);
        this.rafHandle = null;
      }
    };
  }

  public telemetry(): DirtyFrameClockTelemetry {
    return {
      frameCount: this.frameCount,
      overrunCount: this.overrunCount,
      lastFrameMs: this.lastFrameMs,
      pendingDirtyTiles: this.dirtyRects.length,
    };
  }
}

export function integerSourceOverPixel(
  dstR: number,
  dstG: number,
  dstB: number,
  dstA: number,
  srcR: number,
  srcG: number,
  srcB: number,
  srcA: number,
  opacityU8: number,
): readonly [number, number, number, number] {
  const op = Math.min(255, Math.max(0, opacityU8 | 0));
  const sa = ((srcA * op + 127) / 255) | 0;
  if (sa === 0) return [dstR, dstG, dstB, dstA];
  const inv = 255 - sa;
  return [
    ((srcR * sa + dstR * inv + 127) / 255) | 0,
    ((srcG * sa + dstG * inv + 127) / 255) | 0,
    ((srcB * sa + dstB * inv + 127) / 255) | 0,
    sa + (((dstA * inv + 127) / 255) | 0),
  ];
}

function clampDirtyRect(tile: DirtyTileRect, width: number, height: number): DirtyTileRect | null {
  if (!Number.isFinite(tile.x) || !Number.isFinite(tile.y) || !Number.isFinite(tile.width) || !Number.isFinite(tile.height)) {
    return null;
  }
  if (tile.width <= 0 || tile.height <= 0) return null;
  const startX = Math.max(0, Math.floor(tile.x));
  const startY = Math.max(0, Math.floor(tile.y));
  const endX = Math.min(width, Math.ceil(tile.x + tile.width));
  const endY = Math.min(height, Math.ceil(tile.y + tile.height));
  if (endX <= startX || endY <= startY) return null;
  return { x: startX, y: startY, width: endX - startX, height: endY - startY };
}

function mergeXIntervals(intervals: [number, number][]): [number, number][] {
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const [x0, x1] of intervals) {
    const last = merged[merged.length - 1];
    if (last && x0 <= last[1]) {
      last[1] = Math.max(last[1], x1);
    } else {
      merged.push([x0, x1]);
    }
  }
  return merged;
}

/**
 * Decomposes arbitrary (potentially overlapping) dirty rectangles into strictly pairwise-disjoint
 * clamped integer rectangles covering the exact union area, preventing GPU write-write races and double-blending.
 */
export function normalizeDisjointDirtyTiles(
  dirtyTiles: readonly DirtyTileRect[],
  width: number,
  height: number,
): DirtyTileRect[] {
  const safeW = Math.max(0, Math.floor(width));
  const safeH = Math.max(0, Math.floor(height));
  if (safeW === 0 || safeH === 0 || dirtyTiles.length === 0) return [];

  const clamped: DirtyTileRect[] = [];
  for (const tile of dirtyTiles) {
    const rect = clampDirtyRect(tile, safeW, safeH);
    if (rect) clamped.push(rect);
  }
  if (clamped.length <= 1) return clamped;

  const ys = Array.from(new Set(clamped.flatMap((r) => [r.y, r.y + r.height]))).sort((a, b) => a - b);
  const out: DirtyTileRect[] = [];
  let prevBand = new Map<string, number>();

  for (let yi = 0; yi + 1 < ys.length; yi += 1) {
    const y0 = ys[yi]!;
    const y1 = ys[yi + 1]!;
    if (y1 <= y0) continue;

    const activeX: [number, number][] = [];
    for (const r of clamped) {
      if (r.y <= y0 && r.y + r.height >= y1) activeX.push([r.x, r.x + r.width]);
    }
    const nextBand = new Map<string, number>();
    for (const [x0, x1] of mergeXIntervals(activeX)) {
      const rw = x1 - x0;
      const key = `${x0}:${rw}`;
      const prevIdx = prevBand.get(key);
      if (prevIdx !== undefined && out[prevIdx] && out[prevIdx].y + out[prevIdx].height === y0) {
        out[prevIdx] = { x: x0, y: out[prevIdx].y, width: rw, height: out[prevIdx].height + (y1 - y0) };
        nextBand.set(key, prevIdx);
      } else {
        nextBand.set(key, out.length);
        out.push({ x: x0, y: y0, width: rw, height: y1 - y0 });
      }
    }
    prevBand = nextBand;
  }
  return out;
}

export function compositeDirtyTilesIntegerCpu(params: {
  readonly dstRgba: Uint8Array;
  readonly srcRgba: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly dirtyTiles: readonly DirtyTileRect[];
  readonly opacityU8: number;
}): number {
  const { dstRgba, srcRgba, width, height, dirtyTiles, opacityU8 } = params;
  const op = Math.min(255, Math.max(0, opacityU8 | 0));
  const disjoint = normalizeDisjointDirtyTiles(dirtyTiles, width, height);
  let touchedPixels = 0;

  for (const tile of disjoint) {
    const endX = tile.x + tile.width;
    const endY = tile.y + tile.height;
    for (let y = tile.y; y < endY; y += 1) {
      for (let x = tile.x; x < endX; x += 1) {
        const offset = (y * width + x) * 4;
        const [r, g, b, a] = integerSourceOverPixel(
          dstRgba[offset] ?? 0,
          dstRgba[offset + 1] ?? 0,
          dstRgba[offset + 2] ?? 0,
          dstRgba[offset + 3] ?? 0,
          srcRgba[offset] ?? 0,
          srcRgba[offset + 1] ?? 0,
          srcRgba[offset + 2] ?? 0,
          srcRgba[offset + 3] ?? 0,
          op,
        );
        dstRgba[offset] = r;
        dstRgba[offset + 1] = g;
        dstRgba[offset + 2] = b;
        dstRgba[offset + 3] = a;
        touchedPixels += 1;
      }
    }
  }
  return touchedPixels;
}

export interface DirtyTileCompositorRequest {
  readonly dstRgba: Uint8Array;
  readonly srcRgba: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly dirtyTiles: readonly DirtyTileRect[];
  readonly opacityU8: number;
}

export interface DirtyTileCompositorDiagnostics {
  readonly backend: DirtyTileBackendKind;
  readonly epoch: number;
  readonly lost: boolean;
  readonly dispatches: number;
}

export interface DirtyTileCompositorBackend {
  readonly kind: DirtyTileBackendKind;
  compositeDirtyTiles(request: DirtyTileCompositorRequest): Promise<number>;
  diagnostics(): DirtyTileCompositorDiagnostics;
  onDeviceLost(listener: (reason: string) => void): () => void;
  dispose(): void;
}

function validateCompositorRequest(request: DirtyTileCompositorRequest): void {
  if (!Number.isInteger(request.width) || !Number.isInteger(request.height) || request.width <= 0 || request.height <= 0) {
    throw new RangeError(`Invalid tile dimensions ${request.width}x${request.height}`);
  }
  const minBytes = request.width * request.height * 4;
  if (request.dstRgba.byteLength < minBytes || request.srcRgba.byteLength < minBytes) {
    throw new RangeError(`RGBA buffer shorter than required ${minBytes} bytes`);
  }
}

export class WasmCpuDirtyTileBackend implements DirtyTileCompositorBackend {
  public readonly kind = "wasm-cpu" as const;
  private dispatches = 0;

  public async compositeDirtyTiles(request: DirtyTileCompositorRequest): Promise<number> {
    validateCompositorRequest(request);
    this.dispatches += 1;
    return compositeDirtyTilesIntegerCpu(request);
  }

  public diagnostics(): DirtyTileCompositorDiagnostics {
    return { backend: this.kind, epoch: 1, lost: false, dispatches: this.dispatches };
  }

  public onDeviceLost(): () => void {
    return () => undefined;
  }

  public dispose(): void {
    // No GPU handles to release.
  }
}

const WEBGPU_RECIPE_KEY = "dirty-tile-integer-composite";

export class WebGpuDirtyTileBackend implements DirtyTileCompositorBackend {
  public readonly kind = "webgpu" as const;
  private readonly device: GPUDevice;
  private readonly pipeline: GPUComputePipeline;
  private readonly bufferPool: DirtyTileBufferPool;
  private readonly onLostListeners = new Set<(reason: string) => void>();
  private inFlight: Promise<void> = Promise.resolve();
  private epoch = 1;
  private lost = false;
  private disposed = false;
  private dispatches = 0;

  private constructor(device: GPUDevice, pipeline: GPUComputePipeline) {
    this.device = device;
    this.pipeline = pipeline;
    this.bufferPool = new DirtyTileBufferPool(device, pipeline);
    if (device.lost) {
      void device.lost.then((info) => {
        if (this.disposed) return;
        this.lost = true;
        this.epoch += 1;
        this.bufferPool.destroyAll();
        const reason = typeof info?.message === "string" && info.message ? info.message : "device-lost";
        for (const fn of this.onLostListeners) fn(reason);
      });
    }
  }

  public static async create(
    device: GPUDevice,
    shaderCache?: ShaderPipelineOpfsCache,
  ): Promise<WebGpuDirtyTileBackend> {
    let cachedSource = dirtyTileCompositeWgsl;
    if (shaderCache) {
      const loaded = await shaderCache.loadRecipe(WEBGPU_RECIPE_KEY);
      if (loaded && loaded.kind === "wgsl") {
        cachedSource = loaded.source;
      } else {
        await shaderCache.saveRecipe({
          key: WEBGPU_RECIPE_KEY,
          kind: "wgsl",
          source: dirtyTileCompositeWgsl,
          entryPoint: "main_dirty_composite",
          adapterKey: "webgpu-compute",
        });
      }
      const existing = shaderCache.getSessionPipeline<GPUComputePipeline>(device, WEBGPU_RECIPE_KEY);
      if (existing) {
        return new WebGpuDirtyTileBackend(device, existing);
      }
    }

    const module = device.createShaderModule({ code: cachedSource });
    const pipeline = device.createComputePipeline({
      layout: "auto",
      compute: { module, entryPoint: "main_dirty_composite" },
    });
    shaderCache?.setSessionPipeline(device, WEBGPU_RECIPE_KEY, pipeline);
    return new WebGpuDirtyTileBackend(device, pipeline);
  }

  public onDeviceLost(listener: (reason: string) => void): () => void {
    this.onLostListeners.add(listener);
    return () => this.onLostListeners.delete(listener);
  }

  public async compositeDirtyTiles(request: DirtyTileCompositorRequest): Promise<number> {
    validateCompositorRequest(request);
    if (this.disposed || this.lost) {
      throw new Error("WebGPU compositor device lost or disposed");
    }
    const disjointTiles = normalizeDisjointDirtyTiles(request.dirtyTiles, request.width, request.height);
    if (disjointTiles.length === 0) return 0;

    // Serialize dispatches so pooled buffers and cached bind group never race across concurrent calls.
    const run = this.inFlight.then(() => this.runCompositeDispatch(request, disjointTiles));
    this.inFlight = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async runCompositeDispatch(
    request: DirtyTileCompositorRequest,
    disjointTiles: readonly DirtyTileRect[],
  ): Promise<number> {
    if (this.disposed || this.lost) {
      throw new Error("WebGPU compositor device lost or disposed");
    }
    const pixelBytes = request.width * request.height * 4;
    const tileBufferBytes = Math.max(16, disjointTiles.length * 16);
    const rowPlan = computeDirtyRowSpans(disjointTiles, request.width, request.height);
    const uniformData = new Uint32Array([
      request.width >>> 0,
      request.height >>> 0,
      disjointTiles.length >>> 0,
      Math.min(255, Math.max(0, request.opacityU8 | 0)) >>> 0,
    ]);
    const tileData = new Uint32Array(disjointTiles.length * 4);
    for (let i = 0; i < disjointTiles.length; i += 1) {
      const t = disjointTiles[i]!;
      tileData[i * 4] = t.x >>> 0;
      tileData[i * 4 + 1] = t.y >>> 0;
      tileData[i * 4 + 2] = t.width >>> 0;
      tileData[i * 4 + 3] = t.height >>> 0;
    }

    const gpu = resolveGpuBufferConstants();
    const buffers = this.bufferPool.acquireAll(tileBufferBytes, pixelBytes, rowPlan.totalReadbackBytes);
    let submitCompleted = false;
    let outcome: DispatchReleaseOutcome = "ok";

    try {
      this.device.queue.writeBuffer(buffers.uniform.buffer, 0, uniformData);
      this.device.queue.writeBuffer(buffers.tiles.buffer, 0, tileData);
      for (const span of rowPlan.spans) {
        this.device.queue.writeBuffer(
          buffers.src.buffer,
          span.srcOffsetBytes,
          request.srcRgba.buffer as ArrayBuffer,
          request.srcRgba.byteOffset + span.srcOffsetBytes,
          span.byteLength,
        );
        this.device.queue.writeBuffer(
          buffers.dst.buffer,
          span.srcOffsetBytes,
          request.dstRgba.buffer as ArrayBuffer,
          request.dstRgba.byteOffset + span.srcOffsetBytes,
          span.byteLength,
        );
      }

      const maxDimX = disjointTiles.reduce((m, t) => Math.max(m, t.width), 1);
      const maxDimY = disjointTiles.reduce((m, t) => Math.max(m, t.height), 1);
      const bindGroup = this.bufferPool.getOrCreateBindGroup(buffers);

      const encoder = this.device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(Math.ceil(maxDimX / 8), Math.ceil(maxDimY / 8), disjointTiles.length);
      pass.end();
      for (const span of rowPlan.spans) {
        encoder.copyBufferToBuffer(
          buffers.dst.buffer,
          span.srcOffsetBytes,
          buffers.readback.buffer,
          span.readbackOffsetBytes,
          span.byteLength,
        );
      }
      this.device.queue.submit([encoder.finish()]);
      submitCompleted = true;

      await buffers.readback.buffer.mapAsync(gpu.MAP_MODE_READ, 0, rowPlan.totalReadbackBytes);
      if (buffers.readback.destroyed || this.disposed || this.lost) {
        throw new Error("WebGPU compositor device lost or disposed");
      }
      buffers.readback.mapped = true;
      const mapped = new Uint8Array(buffers.readback.buffer.getMappedRange(0, rowPlan.totalReadbackBytes));
      for (const span of rowPlan.spans) {
        request.dstRgba.set(
          mapped.subarray(span.readbackOffsetBytes, span.readbackOffsetBytes + span.byteLength),
          span.srcOffsetBytes,
        );
      }
      buffers.readback.buffer.unmap();
      buffers.readback.mapped = false;
      this.dispatches += 1;
      return disjointTiles.reduce((sum, t) => sum + t.width * t.height, 0);
    } catch (err) {
      outcome = submitCompleted ? "readback-error" : "submit-error";
      throw err;
    } finally {
      if (buffers.readback.mapped && !buffers.readback.destroyed) {
        buffers.readback.buffer.unmap();
        buffers.readback.mapped = false;
      }
      this.bufferPool.releaseAll(buffers, this.disposed || this.lost ? "submit-error" : outcome);
    }
  }

  public diagnostics(): DirtyTileCompositorDiagnostics {
    return { backend: this.kind, epoch: this.epoch, lost: this.lost, dispatches: this.dispatches };
  }

  public dispose(): void {
    this.disposed = true;
    this.bufferPool.destroyAll();
    this.onLostListeners.clear();
  }
}

function compileGlShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Failed to allocate WebGL2 shader object");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const msg = gl.getShaderInfoLog(shader) || "WebGL2 shader compilation failed";
    gl.deleteShader(shader);
    throw new Error(msg);
  }
  return shader;
}

function createGlProgram(gl: WebGL2RenderingContext, vsSource: string, fsSource: string): WebGLProgram {
  const vs = compileGlShader(gl, gl.VERTEX_SHADER, vsSource);
  const fs = compileGlShader(gl, gl.FRAGMENT_SHADER, fsSource);
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error("Failed to allocate WebGL2 program");
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const msg = gl.getProgramInfoLog(program) || "WebGL2 program link failed";
    gl.deleteProgram(program);
    throw new Error(msg);
  }
  return program;
}

export class WebGl2DirtyTileBackend implements DirtyTileCompositorBackend {
  public readonly kind = "webgl2" as const;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly quadVbo: WebGLBuffer | null;
  private readonly fbo: WebGLFramebuffer | null;
  private dispatches = 0;
  private lost = false;

  public constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.program = createGlProgram(gl, DIRTY_TILE_VERTEX_GLSL, DIRTY_TILE_COMPOSITE_FRAG_GLSL);
    this.quadVbo = gl.createBuffer();
    this.fbo = gl.createFramebuffer();
    if (this.quadVbo) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    }
    void DIRTY_TILE_BLIT_RGBA8_FRAG_GLSL;
  }

  public async compositeDirtyTiles(request: DirtyTileCompositorRequest): Promise<number> {
    validateCompositorRequest(request);
    if (this.lost) throw new Error("WebGL2 compositor context lost or disposed");
    if (request.dirtyTiles.length === 0) return 0;

    const gl = this.gl;
    const { width, height } = request;
    const dstTex = gl.createTexture();
    const srcTex = gl.createTexture();
    const outTex = gl.createTexture();
    if (!dstTex || !srcTex || !outTex || !this.fbo) {
      if (dstTex) gl.deleteTexture(dstTex);
      if (srcTex) gl.deleteTexture(srcTex);
      if (outTex) gl.deleteTexture(outTex);
      throw new Error("Unable to allocate WebGL2 integer textures");
    }

    const setupRgba8uiTex = (tex: WebGLTexture, data: Uint8Array | null) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8UI, width, height, 0, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, data);
    };

    try {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      setupRgba8uiTex(dstTex, request.dstRgba);
      setupRgba8uiTex(srcTex, request.srcRgba);
      setupRgba8uiTex(outTex, request.dstRgba);

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, outTex, 0);
      gl.viewport(0, 0, width, height);
      gl.useProgram(this.program);

      if (this.quadVbo) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, dstTex);
      gl.uniform1i(gl.getUniformLocation(this.program, "u_dst_tex"), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      gl.uniform1i(gl.getUniformLocation(this.program, "u_src_tex"), 1);
      gl.uniform1ui(gl.getUniformLocation(this.program, "u_opacity_u8"), Math.min(255, Math.max(0, request.opacityU8 | 0)));

      gl.enable(gl.SCISSOR_TEST);
      let touched = 0;
      const disjointTiles = normalizeDisjointDirtyTiles(request.dirtyTiles, width, height);
      for (const tile of disjointTiles) {
        gl.scissor(tile.x, tile.y, tile.width, tile.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        touched += tile.width * tile.height;
      }
      gl.disable(gl.SCISSOR_TEST);

      const readOut = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, readOut);
      request.dstRgba.set(readOut, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.dispatches += 1;
      return touched;
    } finally {
      gl.deleteTexture(dstTex);
      gl.deleteTexture(srcTex);
      gl.deleteTexture(outTex);
    }
  }

  public diagnostics(): DirtyTileCompositorDiagnostics {
    return { backend: this.kind, epoch: 1, lost: this.lost, dispatches: this.dispatches };
  }

  public onDeviceLost(): () => void {
    return () => undefined;
  }

  public dispose(): void {
    this.lost = true;
    if (this.quadVbo) this.gl.deleteBuffer(this.quadVbo);
    if (this.fbo) this.gl.deleteFramebuffer(this.fbo);
    this.gl.deleteProgram(this.program);
  }
}

export interface CreateDirtyTileCompositorOptions {
  readonly preference?: DirtyTileBackendPreference;
  readonly gpuDevice?: GPUDevice | null;
  readonly gl2Context?: WebGL2RenderingContext | null;
  readonly shaderCache?: ShaderPipelineOpfsCache;
}

export async function resolveGpuDeviceSafely(): Promise<GPUDevice | null> {
  const gpu = typeof navigator !== "undefined" ? (navigator as Navigator & { gpu?: GPU }).gpu : undefined;
  if (!gpu || typeof gpu.requestAdapter !== "function") return null;
  try {
    const adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) return null;
    return await adapter.requestDevice();
  } catch {
    return null;
  }
}

export async function createDirtyTileCompositor(
  options: CreateDirtyTileCompositorOptions = {},
): Promise<DirtyTileCompositorBackend> {
  const pref = options.preference ?? "auto";
  const cache = options.shaderCache ?? new ShaderPipelineOpfsCache();

  if (pref === "wasm-cpu") {
    return new WasmCpuDirtyTileBackend();
  }

  if (pref === "webgpu" || pref === "auto") {
    const dev = options.gpuDevice !== undefined ? options.gpuDevice : await resolveGpuDeviceSafely();
    if (dev) {
      return WebGpuDirtyTileBackend.create(dev, cache);
    }
    if (pref === "webgpu") {
      throw new Error("Requested explicit WebGPU compositor backend, but WebGPU device is unavailable");
    }
  }

  if (pref === "webgl2" || pref === "auto") {
    const gl = options.gl2Context ?? (typeof OffscreenCanvas === "function"
      ? (new OffscreenCanvas(1, 1).getContext("webgl2") as WebGL2RenderingContext | null)
      : null);
    if (gl) {
      return new WebGl2DirtyTileBackend(gl);
    }
    if (pref === "webgl2") {
      throw new Error("Requested explicit WebGL2 compositor backend, but WebGL2 context is unavailable");
    }
  }

  return new WasmCpuDirtyTileBackend();
}
