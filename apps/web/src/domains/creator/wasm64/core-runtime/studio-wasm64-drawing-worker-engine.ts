/**
 * 전용 `"canvas-drawing"` Web Worker 내부에서 실행되는 듀얼 ABI(WASM64 `BigInt` / WASM32 `number`) 드로잉 커널 엔진.
 *
 * `studio_wasm64_drawing_core.wasm` 및 `studio_wasm64_fast_kernels.wasm` 선형 메모리를 직접 구동하여
 * 메인 스레드 점유 시간 `0 ms`로 타일 Dirty-Rect 합성, 가우시안 블러, Meijster 2D EDT,
 * SDF 선화 틈새 봉합 채색(Flood Fill), 5층 물리 브리슬 스탬프를 수행합니다.
 */

import {
  detectWasm64Memory64Support,
  inspectWasmBinaryMemory64Flag,
  type DualTargetWasmSources,
} from "./studio-wasm64-kernel-bridge";

export type WasmPointerBits = 64 | 32;
type WasmRawPointer = bigint | number;

export const DRAWING_TILE_BLEND_MODE = {
  normal: 0,
  multiply: 1,
  screen: 2,
  overlay: 3,
  darken: 4,
  lighten: 5,
} as const;

export interface WasmDirtyRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface StudioWasm64DrawingEngineSources {
  readonly drawingCore: DualTargetWasmSources;
  readonly fastKernels: DualTargetWasmSources;
}

export interface WasmGaussianBlurInput {
  readonly rgba: Uint8Array;
  readonly mask?: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly sigma: number;
}

export interface WasmGaussianBlurOutput {
  readonly rgba: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly processedPixels: number;
  readonly execMs: number;
}

export interface WasmCompositeTileDirtyRectInput {
  readonly dstRgba: Uint8Array;
  readonly srcRgba: Uint8Array;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly dirtyX: number;
  readonly dirtyY: number;
  readonly dirtyWidth: number;
  readonly dirtyHeight: number;
  readonly blendMode: number;
  readonly opacityU8: number;
}

export interface WasmCompositeTileDirtyRectOutput {
  readonly rgba: Uint8Array;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly processedPixels: number;
  readonly execMs: number;
}

export interface WasmMeijsterEdtInput {
  readonly mask: Uint8Array;
  readonly width: number;
  readonly height: number;
}

export interface WasmMeijsterEdtOutput {
  readonly distanceSq: Float32Array;
  readonly width: number;
  readonly height: number;
  readonly processedPixels: number;
  readonly execMs: number;
}

export interface WasmSdfGapCloseFloodFillInput {
  readonly lineartMask: Uint8Array;
  readonly precomputedDistanceSq?: Float32Array;
  readonly includeDistanceField?: boolean;
  readonly width: number;
  readonly height: number;
  readonly seedX: number;
  readonly seedY: number;
  readonly gapCloseRadiusPx: number;
}

export interface WasmSdfGapCloseFloodFillOutput {
  readonly fillMask: Uint8Array;
  readonly distanceSq?: Float32Array;
  readonly width: number;
  readonly height: number;
  readonly filledPixels: number;
  readonly execMs: number;
}

export interface WasmTactileBristleStampInput {
  readonly dstTileRgba: Uint8Array;
  readonly dstHeightMap?: Float32Array;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly radiusPx: number;
  readonly bristleCount: number;
  readonly pressure: number;
  readonly speed?: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly directionRad: number;
  readonly colorRgba: readonly [number, number, number, number];
  readonly paperKind?: number;
  readonly grainSeed: number;
}

export interface WasmTactileBristleStampOutput {
  readonly rgba: Uint8Array;
  readonly heightMap: Float32Array;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly dirtyRect: WasmDirtyRect;
  readonly touchedPixels: number;
  readonly execMs: number;
}

interface DrawingCoreWasmExports {
  readonly memory: WebAssembly.Memory;
  readonly wasm_drawing_pointer_width_bits: () => number;
  readonly wasm_alloc: (byteLen: WasmRawPointer) => WasmRawPointer;
  readonly wasm_free: (ptr: WasmRawPointer, byteLen: WasmRawPointer) => void;
  readonly wasm_gaussian_blur_rgba: (
    srcPtr: WasmRawPointer,
    maskPtr: WasmRawPointer,
    dstPtr: WasmRawPointer,
    width: number,
    height: number,
    sigma: number,
  ) => number;
  readonly wasm_composite_tile_dirty_rect: (
    dstPtr: WasmRawPointer,
    srcPtr: WasmRawPointer,
    tileW: number,
    tileH: number,
    dirtyX: number,
    dirtyY: number,
    dirtyW: number,
    dirtyH: number,
    blendMode: number,
    opacityU8: number,
  ) => number;
  readonly wasm_stamp_tactile_bristle: (
    rgbaPtr: WasmRawPointer,
    heightPtr: WasmRawPointer,
    width: number,
    height: number,
    paperKind: number,
    colorRgbaPacked: number,
    bristleCount: number,
    seed: number,
    paramsPtr: WasmRawPointer,
  ) => number;
}

interface FastKernelsWasmExports {
  readonly memory: WebAssembly.Memory;
  readonly wasm_pointer_width_bits: () => number;
  readonly wasm_alloc: (byteLen: WasmRawPointer) => WasmRawPointer;
  readonly wasm_free: (ptr: WasmRawPointer, byteLen: WasmRawPointer) => void;
  readonly wasm_meijster_edt2d_sq_f32: (
    maskPtr: WasmRawPointer,
    width: number,
    height: number,
    outDistSqPtr: WasmRawPointer,
  ) => number;
  readonly wasm_sdf_gap_close_flood_fill_u8: (
    lineartPtr: WasmRawPointer,
    distSqPtr: WasmRawPointer,
    width: number,
    height: number,
    seedX: number,
    seedY: number,
    gapCloseRadiusPx: number,
    outFillPtr: WasmRawPointer,
  ) => number;
}

function nowMs(): number {
  return globalThis.performance?.now() ?? Date.now();
}

export function detachToTightArrayBuffer(
  view: Uint8Array | Uint8ClampedArray | Float32Array,
  claimedBuffers?: Set<ArrayBuffer>,
): ArrayBuffer {
  const { buffer, byteOffset, byteLength } = view;
  if (
    buffer instanceof ArrayBuffer
    && byteOffset === 0
    && byteLength === buffer.byteLength
    && (!claimedBuffers || !claimedBuffers.has(buffer))
  ) {
    claimedBuffers?.add(buffer);
    return buffer;
  }
  const tightCopy = new Uint8Array(byteLength);
  tightCopy.set(new Uint8Array(buffer, byteOffset, byteLength));
  claimedBuffers?.add(tightCopy.buffer);
  return tightCopy.buffer;
}

function toUint8View(source: BufferSource): Uint8Array<ArrayBuffer> {
  if (source instanceof Uint8Array && source.buffer instanceof ArrayBuffer) {
    return source as Uint8Array<ArrayBuffer>;
  }
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  if (ArrayBuffer.isView(source) && source.buffer instanceof ArrayBuffer) {
    return new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  }
  const view =
    source instanceof Uint8Array
      ? source
      : new Uint8Array(source.buffer, source.byteOffset, source.byteLength);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy;
}

async function instantiateDualTargetModule(
  sources: DualTargetWasmSources,
  label: string,
): Promise<WebAssembly.Exports> {
  if (sources.wasm64Bytes && detectWasm64Memory64Support()) {
    const bytes = toUint8View(sources.wasm64Bytes);
    const inspection = inspectWasmBinaryMemory64Flag(bytes);
    if (inspection.isMemory64 || !sources.wasm32Bytes) {
      const compiled = await WebAssembly.compile(bytes);
      const instance = await WebAssembly.instantiate(compiled, {});
      return instance.exports;
    }
  }
  if (sources.wasm32Bytes) {
    const bytes = toUint8View(sources.wasm32Bytes);
    const compiled = await WebAssembly.compile(bytes);
    const instance = await WebAssembly.instantiate(compiled, {});
    return instance.exports;
  }
  throw new Error(`${label}: 실행 가능한 WASM64/WASM32 바이너리가 없습니다.`);
}

const ZERO_BIGINT = BigInt(0);
const MAX_RETAINED_SCRATCH_BYTES = 64 * 1024 * 1024;
const MAX_POOLED_SCRATCH_SLOTS = 8;

export class DualAbiLinearMemory {
  readonly pointerBits: WasmPointerBits;
  private readonly ptrScratchByCount: Array<WasmRawPointer[] | undefined> = [];
  private readonly tempCapScratch = new Int32Array(MAX_POOLED_SCRATCH_SLOTS);
  private readonly slotPtrs: WasmRawPointer[] = [];
  private readonly slotCaps: number[] = [];
  private retainedScratchBytes = 0;
  private cachedBuffer: ArrayBuffer | null = null;
  private cachedU8: Uint8Array | null = null;
  private scratchBusy = false;

  constructor(
    private readonly memory: WebAssembly.Memory,
    pointerBits: WasmPointerBits,
    private readonly allocFn: (byteLen: WasmRawPointer) => WasmRawPointer,
    private readonly freeFn: (ptr: WasmRawPointer, byteLen: WasmRawPointer) => void,
  ) {
    this.pointerBits = pointerBits;
  }

  nullPointer(): WasmRawPointer {
    return this.pointerBits === 64 ? ZERO_BIGINT : 0;
  }

  private toAbiSize(byteLen: number): WasmRawPointer {
    return this.pointerBits === 64 ? BigInt(byteLen) : byteLen >>> 0;
  }

  private allocChecked(allocBytes: number): WasmRawPointer {
    const ptr = this.allocFn(this.toAbiSize(allocBytes));
    const isNull =
      this.pointerBits === 64
        ? typeof ptr !== "bigint" || ptr <= ZERO_BIGINT
        : typeof ptr !== "number" || (ptr >>> 0) === 0;
    if (isNull) throw new Error(`WASM 선형 메모리 할당 실패 (${allocBytes} bytes)`);
    return ptr;
  }

  private validateBytes(requested: number): number {
    if (
      !Number.isSafeInteger(requested)
      || requested < 0
      || (this.pointerBits === 32 && requested > 0xffff_ffff)
    ) {
      throw new RangeError(`유효하지 않은 WASM 버퍼 길이: ${requested}`);
    }
    return Math.max(16, requested);
  }

  private memoryU8(): Uint8Array {
    const buf = this.memory.buffer;
    if (this.cachedBuffer !== buf || this.cachedU8 === null) {
      this.cachedBuffer = buf;
      this.cachedU8 = new Uint8Array(buf);
    }
    return this.cachedU8;
  }

  private getScratchArray(count: number): WasmRawPointer[] {
    let arr = this.ptrScratchByCount[count];
    if (!arr) {
      arr = new Array<WasmRawPointer>(count).fill(this.nullPointer());
      this.ptrScratchByCount[count] = arr;
    }
    return arr;
  }

  withBuffers<TResult>(
    byteLengths: readonly number[],
    run: (ptrs: readonly WasmRawPointer[]) => TResult,
  ): TResult {
    const count = byteLengths.length;
    if (!this.scratchBusy && count >= 1 && count <= MAX_POOLED_SCRATCH_SLOTS) {
      this.scratchBusy = true;
      const ptrs = this.getScratchArray(count);
      let tempOversizeMask = 0;
      this.tempCapScratch.fill(0, 0, count);
      try {
        for (let i = 0; i < count; i += 1) {
          const allocBytes = this.validateBytes(byteLengths[i]!);
          const existingCap = this.slotCaps[i] ?? 0;
          if (existingCap >= allocBytes) {
            ptrs[i] = this.slotPtrs[i]!;
          } else if (
            allocBytes <= MAX_RETAINED_SCRATCH_BYTES &&
            this.retainedScratchBytes - existingCap + allocBytes <= MAX_RETAINED_SCRATCH_BYTES
          ) {
            if (existingCap > 0) {
              const oldPtr = this.slotPtrs[i]!;
              this.slotCaps[i] = 0;
              this.slotPtrs[i] = this.nullPointer();
              this.retainedScratchBytes -= existingCap;
              this.freeFn(oldPtr, this.toAbiSize(existingCap));
            }
            const ptr = this.allocChecked(allocBytes);
            this.slotPtrs[i] = ptr;
            this.slotCaps[i] = allocBytes;
            this.retainedScratchBytes += allocBytes;
            ptrs[i] = ptr;
          } else {
            const ptr = this.allocChecked(allocBytes);
            ptrs[i] = ptr;
            this.tempCapScratch[i] = allocBytes;
            tempOversizeMask |= 1 << i;
          }
        }
        return run(ptrs);
      } finally {
        for (let idx = count - 1; idx >= 0; idx -= 1) {
          if ((tempOversizeMask & (1 << idx)) !== 0) {
            this.freeFn(ptrs[idx]!, this.toAbiSize(this.tempCapScratch[idx]!));
          }
        }
        this.scratchBusy = false;
      }
    }

    const allocatedPtrs = new Array<WasmRawPointer>(count);
    const allocatedSizes = new Array<WasmRawPointer>(count);
    let allocatedCount = 0;
    try {
      for (let i = 0; i < count; i += 1) {
        const allocBytes = this.validateBytes(byteLengths[i]!);
        allocatedPtrs[i] = this.allocChecked(allocBytes);
        allocatedSizes[i] = this.toAbiSize(allocBytes);
        allocatedCount += 1;
      }
      return run(allocatedPtrs);
    } finally {
      for (let idx = allocatedCount - 1; idx >= 0; idx -= 1) {
        this.freeFn(allocatedPtrs[idx]!, allocatedSizes[idx]!);
      }
    }
  }

  writeU8(ptr: WasmRawPointer, source: Uint8Array): void {
    if (source.byteLength === 0) return;
    const offset = this.toOffset(ptr, source.byteLength);
    this.memoryU8().set(source, offset);
  }

  writeF32(ptr: WasmRawPointer, source: Float32Array): void {
    if (source.byteLength === 0) return;
    const offset = this.toOffset(ptr, source.byteLength);
    this.memoryU8().set(new Uint8Array(source.buffer, source.byteOffset, source.byteLength), offset);
  }

  zeroRange(ptr: WasmRawPointer, byteLength: number): void {
    if (byteLength <= 0) return;
    const offset = this.toOffset(ptr, byteLength);
    this.memoryU8().fill(0, offset, offset + byteLength);
  }

  readTightU8(ptr: WasmRawPointer, byteLength: number): Uint8Array {
    const out = new Uint8Array(byteLength);
    if (byteLength > 0) {
      const offset = this.toOffset(ptr, byteLength);
      out.set(this.memoryU8().subarray(offset, offset + byteLength));
    }
    return out;
  }

  readTightF32(ptr: WasmRawPointer, elementCount: number): Float32Array {
    const out = new Float32Array(elementCount);
    const byteLength = elementCount * 4;
    if (byteLength > 0) {
      const offset = this.toOffset(ptr, byteLength);
      new Uint8Array(out.buffer).set(this.memoryU8().subarray(offset, offset + byteLength));
    }
    return out;
  }

  dispose(): void {
    for (let i = this.slotPtrs.length - 1; i >= 0; i -= 1) {
      const cap = this.slotCaps[i] ?? 0;
      if (cap > 0) {
        this.freeFn(this.slotPtrs[i]!, this.toAbiSize(cap));
      }
    }
    this.slotPtrs.length = 0;
    this.slotCaps.length = 0;
    this.retainedScratchBytes = 0;
    this.cachedBuffer = null;
    this.cachedU8 = null;
  }

  private toOffset(ptr: WasmRawPointer, byteLength: number): number {
    const offset = typeof ptr === "bigint" ? Number(ptr) : ptr >>> 0;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset + byteLength > this.memory.buffer.byteLength) {
      throw new RangeError(`WASM 메모리 경계 초과: offset=${offset}, len=${byteLength}`);
    }
    return offset;
  }
}

export class StudioWasm64DrawingWorkerEngine {
  private readonly drawingMem: DualAbiLinearMemory;
  private readonly fastMem: DualAbiLinearMemory;
  private readonly bristleParamsScratch = new Float32Array([
    0, 0, 1, 0.5, 0.35, 0, 0, 0, 0.25, 0.65, 1.0, 0.4, 0.55,
  ]);
  private disposed = false;

  private constructor(
    private readonly drawingExports: DrawingCoreWasmExports,
    private readonly fastExports: FastKernelsWasmExports,
  ) {
    const drawingBits: WasmPointerBits =
      drawingExports.wasm_drawing_pointer_width_bits() === 64 ? 64 : 32;
    const fastBits: WasmPointerBits =
      fastExports.wasm_pointer_width_bits() === 64 ? 64 : 32;
    this.drawingMem = new DualAbiLinearMemory(
      drawingExports.memory,
      drawingBits,
      drawingExports.wasm_alloc,
      drawingExports.wasm_free,
    );
    this.fastMem = new DualAbiLinearMemory(
      fastExports.memory,
      fastBits,
      fastExports.wasm_alloc,
      fastExports.wasm_free,
    );
  }

  static async create(
    sources: StudioWasm64DrawingEngineSources,
  ): Promise<StudioWasm64DrawingWorkerEngine> {
    const [rawDrawing, rawFast] = await Promise.all([
      instantiateDualTargetModule(sources.drawingCore, "studio_wasm64_drawing_core"),
      instantiateDualTargetModule(sources.fastKernels, "studio_wasm64_fast_kernels"),
    ]);
    return new StudioWasm64DrawingWorkerEngine(
      rawDrawing as unknown as DrawingCoreWasmExports,
      rawFast as unknown as FastKernelsWasmExports,
    );
  }

  get pointerBits(): WasmPointerBits {
    return this.drawingMem.pointerBits;
  }

  get fastKernelsPointerBits(): WasmPointerBits {
    return this.fastMem.pointerBits;
  }

  gaussianBlurRgba(input: WasmGaussianBlurInput): WasmGaussianBlurOutput {
    this.ensureActive();
    const startMs = nowMs();
    const pixels = this.assertDimensions(input.width, input.height);
    const rgbaLen = pixels * 4;
    if (input.rgba.byteLength !== rgbaLen) {
      throw new RangeError(`RGBA 길이 불일치: expected=${rgbaLen}, actual=${input.rgba.byteLength}`);
    }
    if (input.mask && input.mask.byteLength !== pixels) {
      throw new RangeError(`마스크 길이 불일치: expected=${pixels}, actual=${input.mask.byteLength}`);
    }

    const sizes = input.mask ? [rgbaLen, rgbaLen, pixels] : [rgbaLen, rgbaLen];
    return this.drawingMem.withBuffers(sizes, (ptrs) => {
      const srcPtr = ptrs[0]!;
      const dstPtr = ptrs[1]!;
      const maskPtr = input.mask ? ptrs[2]! : this.drawingMem.nullPointer();
      this.drawingMem.writeU8(srcPtr, input.rgba);
      if (input.mask) {
        this.drawingMem.writeU8(maskPtr, input.mask);
      }
      const rc = this.drawingExports.wasm_gaussian_blur_rgba(
        srcPtr,
        maskPtr,
        dstPtr,
        input.width,
        input.height,
        Math.max(0, input.sigma),
      );
      if (rc < 0) throw new Error(`wasm_gaussian_blur_rgba 실패 (${rc})`);
      return {
        rgba: this.drawingMem.readTightU8(dstPtr, rgbaLen),
        width: input.width,
        height: input.height,
        processedPixels: rc,
        execMs: nowMs() - startMs,
      };
    });
  }

  compositeTileDirtyRect(
    input: WasmCompositeTileDirtyRectInput,
  ): WasmCompositeTileDirtyRectOutput {
    this.ensureActive();
    const startMs = nowMs();
    const pixels = this.assertDimensions(input.tileWidth, input.tileHeight);
    const rgbaLen = pixels * 4;
    if (input.dstRgba.byteLength !== rgbaLen || input.srcRgba.byteLength !== rgbaLen) {
      throw new RangeError(`타일 RGBA 길이 불일치: expected=${rgbaLen}`);
    }
    const dirtyX = Math.max(0, Math.min(input.tileWidth, Math.trunc(input.dirtyX)));
    const dirtyY = Math.max(0, Math.min(input.tileHeight, Math.trunc(input.dirtyY)));
    const dirtyW = Math.max(0, Math.min(input.tileWidth - dirtyX, Math.trunc(input.dirtyWidth)));
    const dirtyH = Math.max(0, Math.min(input.tileHeight - dirtyY, Math.trunc(input.dirtyHeight)));
    const opacityU8 = Math.max(0, Math.min(255, Math.round(input.opacityU8)));

    if (dirtyW === 0 || dirtyH === 0 || opacityU8 === 0) {
      const passthrough = new Uint8Array(rgbaLen);
      passthrough.set(input.dstRgba);
      return {
        rgba: passthrough,
        tileWidth: input.tileWidth,
        tileHeight: input.tileHeight,
        processedPixels: 0,
        execMs: nowMs() - startMs,
      };
    }

    return this.drawingMem.withBuffers([rgbaLen, rgbaLen], (ptrs) => {
      const dstPtr = ptrs[0]!;
      const srcPtr = ptrs[1]!;
      this.drawingMem.writeU8(dstPtr, input.dstRgba);
      this.drawingMem.writeU8(srcPtr, input.srcRgba);
      const rc = this.drawingExports.wasm_composite_tile_dirty_rect(
        dstPtr,
        srcPtr,
        input.tileWidth,
        input.tileHeight,
        dirtyX,
        dirtyY,
        dirtyW,
        dirtyH,
        Math.trunc(input.blendMode),
        opacityU8,
      );
      if (rc < 0) throw new Error(`wasm_composite_tile_dirty_rect 실패 (${rc})`);
      return {
        rgba: this.drawingMem.readTightU8(dstPtr, rgbaLen),
        tileWidth: input.tileWidth,
        tileHeight: input.tileHeight,
        processedPixels: rc,
        execMs: nowMs() - startMs,
      };
    });
  }

  computeMeijsterEdt2dSq(input: WasmMeijsterEdtInput): WasmMeijsterEdtOutput {
    this.ensureActive();
    const startMs = nowMs();
    const pixels = this.assertDimensions(input.width, input.height);
    if (input.mask.byteLength !== pixels) {
      throw new RangeError(`EDT 마스크 길이 불일치: expected=${pixels}`);
    }
    return this.fastMem.withBuffers([pixels, pixels * 4], (ptrs) => {
      const maskPtr = ptrs[0]!;
      const distPtr = ptrs[1]!;
      this.fastMem.writeU8(maskPtr, input.mask);
      const rc = this.fastExports.wasm_meijster_edt2d_sq_f32(
        maskPtr,
        input.width,
        input.height,
        distPtr,
      );
      if (rc < 0) throw new Error(`wasm_meijster_edt2d_sq_f32 실패 (${rc})`);
      return {
        distanceSq: this.fastMem.readTightF32(distPtr, pixels),
        width: input.width,
        height: input.height,
        processedPixels: rc,
        execMs: nowMs() - startMs,
      };
    });
  }

  sdfGapCloseFloodFill(
    input: WasmSdfGapCloseFloodFillInput,
  ): WasmSdfGapCloseFloodFillOutput {
    this.ensureActive();
    const startMs = nowMs();
    const pixels = this.assertDimensions(input.width, input.height);
    if (input.lineartMask.byteLength !== pixels) {
      throw new RangeError(`선화 마스크 길이 불일치: expected=${pixels}`);
    }
    if (input.precomputedDistanceSq && input.precomputedDistanceSq.length !== pixels) {
      throw new RangeError(`사전 계산 거리장 길이 불일치: expected=${pixels}`);
    }

    return this.fastMem.withBuffers([pixels, pixels * 4, pixels], (ptrs) => {
      const lineartPtr = ptrs[0]!;
      const distPtr = ptrs[1]!;
      const outFillPtr = ptrs[2]!;
      this.fastMem.writeU8(lineartPtr, input.lineartMask);

      if (input.precomputedDistanceSq) {
        this.fastMem.writeF32(distPtr, input.precomputedDistanceSq);
      } else {
        const edtRc = this.fastExports.wasm_meijster_edt2d_sq_f32(
          lineartPtr,
          input.width,
          input.height,
          distPtr,
        );
        if (edtRc < 0) throw new Error(`SDF EDT 사전 변환 실패 (${edtRc})`);
      }

      const filledPixels = this.fastExports.wasm_sdf_gap_close_flood_fill_u8(
        lineartPtr,
        distPtr,
        input.width,
        input.height,
        Math.trunc(input.seedX),
        Math.trunc(input.seedY),
        Math.max(0, input.gapCloseRadiusPx),
        outFillPtr,
      );
      if (filledPixels < 0) {
        throw new Error(`wasm_sdf_gap_close_flood_fill_u8 실패 (${filledPixels})`);
      }
      return {
        fillMask: this.fastMem.readTightU8(outFillPtr, pixels),
        ...(input.includeDistanceField
          ? { distanceSq: this.fastMem.readTightF32(distPtr, pixels) }
          : {}),
        width: input.width,
        height: input.height,
        filledPixels,
        execMs: nowMs() - startMs,
      };
    });
  }

  stampTactileBristle(input: WasmTactileBristleStampInput): WasmTactileBristleStampOutput {
    this.ensureActive();
    const startMs = nowMs();
    const pixels = this.assertDimensions(input.tileWidth, input.tileHeight);
    const rgbaLen = pixels * 4;
    const heightBytes = pixels * 4;
    if (input.dstTileRgba.byteLength !== rgbaLen) {
      throw new RangeError(`타일 RGBA 길이 불일치: expected=${rgbaLen}`);
    }

    const [r, g, b, a] = input.colorRgba;
    const packedColor =
      ((r & 0xff) | ((g & 0xff) << 8) | ((b & 0xff) << 16) | ((a & 0xff) << 24)) >>> 0;
    const paramsF32 = this.bristleParamsScratch;
    paramsF32[0] = input.centerX;
    paramsF32[1] = input.centerY;
    paramsF32[2] = Math.max(0.5, input.radiusPx);
    paramsF32[3] = Math.max(0, Math.min(1, input.pressure));
    paramsF32[4] = input.speed ?? 0.35;
    paramsF32[5] = input.tiltX;
    paramsF32[6] = input.tiltY;
    paramsF32[7] = input.directionRad;

    return this.drawingMem.withBuffers([rgbaLen, heightBytes, paramsF32.byteLength], (ptrs) => {
      const rgbaPtr = ptrs[0]!;
      const heightPtr = ptrs[1]!;
      const paramsPtr = ptrs[2]!;
      this.drawingMem.writeU8(rgbaPtr, input.dstTileRgba);
      if (input.dstHeightMap && input.dstHeightMap.length === pixels) {
        this.drawingMem.writeF32(heightPtr, input.dstHeightMap);
      } else {
        this.drawingMem.zeroRange(heightPtr, heightBytes);
      }
      this.drawingMem.writeF32(paramsPtr, paramsF32);

      const touched = this.drawingExports.wasm_stamp_tactile_bristle(
        rgbaPtr,
        heightPtr,
        input.tileWidth,
        input.tileHeight,
        input.paperKind ?? 0,
        packedColor,
        Math.max(1, Math.min(64, Math.round(input.bristleCount))),
        input.grainSeed >>> 0,
        paramsPtr,
      );
      if (touched < 0) {
        throw new Error(`wasm_stamp_tactile_bristle 실패 (${touched})`);
      }

      const margin = Math.ceil(input.radiusPx + 2);
      const minX = Math.max(0, Math.floor(input.centerX - margin));
      const minY = Math.max(0, Math.floor(input.centerY - margin));
      const maxX = Math.min(input.tileWidth, Math.ceil(input.centerX + margin));
      const maxY = Math.min(input.tileHeight, Math.ceil(input.centerY + margin));

      return {
        rgba: this.drawingMem.readTightU8(rgbaPtr, rgbaLen),
        heightMap: this.drawingMem.readTightF32(heightPtr, pixels),
        tileWidth: input.tileWidth,
        tileHeight: input.tileHeight,
        dirtyRect: {
          x: minX,
          y: minY,
          width: Math.max(0, maxX - minX),
          height: Math.max(0, maxY - minY),
        },
        touchedPixels: touched,
        execMs: nowMs() - startMs,
      };
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.drawingMem.dispose();
    this.fastMem.dispose();
  }

  private ensureActive(): void {
    if (this.disposed) {
      throw new Error("StudioWasm64DrawingWorkerEngine 인스턴스가 이미 해제되었습니다.");
    }
  }

  private assertDimensions(width: number, height: number): number {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      throw new RangeError(`유효하지 않은 타일 해상도: ${width}x${height}`);
    }
    return width * height;
  }
}
