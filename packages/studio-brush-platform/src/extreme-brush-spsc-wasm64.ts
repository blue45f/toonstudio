/**
 * 64바이트 캐시라인 분리형 `SharedArrayBuffer` SPSC 스타일러스 링(`0 B/event`) 및
 * `studio-wasm64-workflow-kernels-memory64.wasm` 제로-할당 선형 메모리 스크래치 브리지.
 */

export const STYLUS_SPSC_CACHE_LINE_BYTES = 64 as const;
export const STYLUS_SPSC_WRITE_BYTE_OFFSET = 0 as const;
export const STYLUS_SPSC_READ_BYTE_OFFSET = 64 as const;
export const STYLUS_SPSC_DATA_BYTE_OFFSET = 128 as const;
export const BRUSH_XYTP_STRIDE = 4 as const;

export interface OneEuroCentripetalConfig {
  readonly strength: number;
  readonly minCutoffHz: number;
  readonly beta: number;
  readonly cornerCosThreshold: number;
  readonly maxChordErrorPx: number;
}

export function createOneEuroCentripetalConfig(
  strengthRaw = 0.55,
  overrides?: Partial<Omit<OneEuroCentripetalConfig, "strength">>,
): OneEuroCentripetalConfig {
  const s = Number.isFinite(strengthRaw) ? Math.min(1, Math.max(0, strengthRaw)) : 0.35;
  return {
    strength: s,
    minCutoffHz: overrides?.minCutoffHz ?? 0.35 + (1 - s) * 3.8,
    beta: overrides?.beta ?? 0.00018 + (1 - s) * 0.0028,
    cornerCosThreshold: overrides?.cornerCosThreshold ?? 0.38,
    maxChordErrorPx: overrides?.maxChordErrorPx ?? 0.025,
  };
}

export class StudioSpscStylusRing {
  readonly buffer: SharedArrayBuffer | ArrayBuffer;
  readonly isSharedMemory: boolean;
  readonly capacity: number;
  private readonly mask: number;
  private readonly ctrlI32: Int32Array;
  private readonly dataF64: Float64Array;

  constructor(capacityPowerOfTwo = 4096, existingBuffer?: SharedArrayBuffer | ArrayBuffer) {
    if (
      !Number.isInteger(capacityPowerOfTwo) ||
      capacityPowerOfTwo < 16 ||
      (capacityPowerOfTwo & (capacityPowerOfTwo - 1)) !== 0
    ) {
      throw new RangeError(`SPSC 링 용량은 16 이상의 2의 거듭제곱이어야 해요: ${capacityPowerOfTwo}`);
    }
    this.capacity = capacityPowerOfTwo;
    this.mask = capacityPowerOfTwo - 1;
    const requiredBytes =
      STYLUS_SPSC_DATA_BYTE_OFFSET + capacityPowerOfTwo * BRUSH_XYTP_STRIDE * 8;

    if (existingBuffer) {
      if (existingBuffer.byteLength < requiredBytes) {
        throw new RangeError(
          `SPSC 링 버퍼 크기가 부족해요 (${existingBuffer.byteLength} < ${requiredBytes})`,
        );
      }
      this.buffer = existingBuffer;
      this.isSharedMemory =
        typeof SharedArrayBuffer !== "undefined" && existingBuffer instanceof SharedArrayBuffer;
    } else if (typeof SharedArrayBuffer !== "undefined") {
      this.buffer = new SharedArrayBuffer(requiredBytes);
      this.isSharedMemory = true;
    } else {
      this.buffer = new ArrayBuffer(requiredBytes);
      this.isSharedMemory = false;
    }

    this.ctrlI32 = new Int32Array(this.buffer, 0, STYLUS_SPSC_DATA_BYTE_OFFSET / 4);
    this.dataF64 = new Float64Array(
      this.buffer,
      STYLUS_SPSC_DATA_BYTE_OFFSET,
      capacityPowerOfTwo * BRUSH_XYTP_STRIDE,
    );
  }

  private loadWrite(): number {
    return this.isSharedMemory ? Atomics.load(this.ctrlI32, 0) >>> 0 : (this.ctrlI32[0] ?? 0) >>> 0;
  }

  private storeWrite(next: number): void {
    if (this.isSharedMemory) Atomics.store(this.ctrlI32, 0, next | 0);
    else this.ctrlI32[0] = next | 0;
  }

  private loadRead(): number {
    return this.isSharedMemory
      ? Atomics.load(this.ctrlI32, 16) >>> 0
      : (this.ctrlI32[16] ?? 0) >>> 0;
  }

  private storeRead(next: number): void {
    if (this.isSharedMemory) Atomics.store(this.ctrlI32, 16, next | 0);
    else this.ctrlI32[16] = next | 0;
  }

  availableCount(): number {
    return (this.loadWrite() - this.loadRead()) >>> 0;
  }

  reset(): void {
    this.storeRead(0);
    this.storeWrite(0);
  }

  pushSample(x: number, y: number, tMs: number, pressure: number): boolean {
    const write = this.loadWrite();
    const read = this.loadRead();
    if (((write - read) >>> 0) >= this.capacity) return false;
    const base = (write & this.mask) * BRUSH_XYTP_STRIDE;
    this.dataF64[base] = x;
    this.dataF64[base + 1] = y;
    this.dataF64[base + 2] = tMs;
    this.dataF64[base + 3] = pressure < 0 ? 0 : pressure > 1 ? 1 : pressure;
    this.storeWrite((write + 1) >>> 0);
    return true;
  }

  drainToInterleavedXytp(outXytp: Float64Array, maxSamples?: number): number {
    const write = this.loadWrite();
    const read = this.loadRead();
    const avail = (write - read) >>> 0;
    const cap = Math.floor(outXytp.length / BRUSH_XYTP_STRIDE);
    const limit = maxSamples === undefined ? cap : Math.min(cap, Math.max(0, maxSamples | 0));
    const count = Math.min(avail, limit);
    for (let i = 0; i < count; i += 1) {
      const src = ((read + i) & this.mask) * BRUSH_XYTP_STRIDE;
      const dst = i * BRUSH_XYTP_STRIDE;
      outXytp[dst] = this.dataF64[src]!;
      outXytp[dst + 1] = this.dataF64[src + 1]!;
      outXytp[dst + 2] = this.dataF64[src + 2]!;
      outXytp[dst + 3] = this.dataF64[src + 3]!;
    }
    if (count > 0) this.storeRead((read + count) >>> 0);
    return count;
  }
}

export interface DecodedHlcStrokeChunkMeta {
  readonly hlcPacked: bigint;
  readonly actorId: number;
  readonly flags: number;
  readonly sampleCount: number;
}

export interface StudioBrushWorkflowWasm64Stats {
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly capacityInSamples: number;
  readonly capacityOutSamples: number;
  readonly capacityCodecBytes: number;
  readonly allocCount: number;
  readonly freeCount: number;
  readonly reuseHits: number;
  readonly slabUsedBytes: number;
}

export interface StudioBrushWorkflowWasm64Bridge {
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  filter1EuroCatmullRom(
    inXytp: Float64Array,
    sampleCount: number,
    config: OneEuroCentripetalConfig,
    outXytp: Float64Array,
  ): number;
  encodeHlcStrokeLeb128(
    hlcPacked: bigint,
    actorId: number,
    flags: number,
    inXytp: Float64Array,
    sampleCount: number,
    outBytes: Uint8Array,
  ): number;
  decodeHlcStrokeLeb128(
    encoded: Uint8Array,
    outXytp: Float64Array,
  ): DecodedHlcStrokeChunkMeta;
  resetSlabArena(): number;
  getStats(): StudioBrushWorkflowWasm64Stats;
  dispose(): void;
}

let activeWorkflowWasm64: StudioBrushWorkflowWasm64Bridge | null = null;

export function registerStudioBrushWorkflowWasm64(
  bridge: StudioBrushWorkflowWasm64Bridge | null,
): void {
  activeWorkflowWasm64 = bridge;
}

export function getStudioBrushWorkflowWasm64(): StudioBrushWorkflowWasm64Bridge | null {
  return activeWorkflowWasm64;
}

export function createStudioBrushWorkflowWasm64FromExports(
  exp: WebAssembly.Exports,
  options: { readonly autoRegister?: boolean } = {},
): StudioBrushWorkflowWasm64Bridge {
  if (
    !(exp.memory instanceof WebAssembly.Memory) ||
    typeof exp.wasm_alloc !== "function" ||
    typeof exp.wasm_free !== "function" ||
    typeof exp.wasm_pointer_width_bits !== "function" ||
    typeof exp.wasm_workflow_filter_1euro_catmull_rom !== "function" ||
    typeof exp.wasm_workflow_encode_hlc_stroke_leb128 !== "function" ||
    typeof exp.wasm_workflow_decode_hlc_stroke_leb128 !== "function"
  ) {
    throw new Error("유효한 studio-wasm64-workflow-kernels 브러시 export 시그니처가 아니에요");
  }

  const memory = exp.memory;
  const isMem64 = (exp.wasm_pointer_width_bits as () => number)() >>> 0 === 64;
  const rawAlloc = exp.wasm_alloc as (bytes: number | bigint, align: number | bigint) => number | bigint;
  const rawFree = exp.wasm_free as (
    ptr: number | bigint,
    bytes: number | bigint,
    align: number | bigint,
  ) => void;
  const rawFilter = exp.wasm_workflow_filter_1euro_catmull_rom as (
    inPtr: number | bigint,
    sampleCount: number,
    paramsPtr: number | bigint,
    outPtr: number | bigint,
    maxOutSamples: number,
  ) => number;
  const rawEncode = exp.wasm_workflow_encode_hlc_stroke_leb128 as (
    hlcPacked: bigint,
    actorId: number,
    flags: number,
    inPtr: number | bigint,
    sampleCount: number,
    outBytesPtr: number | bigint,
    outByteCap: number,
  ) => number;
  const rawDecode = exp.wasm_workflow_decode_hlc_stroke_leb128 as (
    inBytesPtr: number | bigint,
    inByteLen: number,
    outXytpPtr: number | bigint,
    maxOutSamples: number,
    outMetaU64Ptr: number | bigint,
  ) => number;
  const rawResetSlab =
    typeof exp.wasm_reset_slab_arena === "function"
      ? (exp.wasm_reset_slab_arena as () => number)
      : () => 0;
  const rawSlabUsed =
    typeof exp.wasm_slab_arena_used_bytes === "function"
      ? (exp.wasm_slab_arena_used_bytes as () => number)
      : () => 0;

  const toPtrArg = (addr: number): number | bigint => (isMem64 ? BigInt(addr) : addr >>> 0);
  const fallbackZeroLenPtrArg = toPtrArg(16);

  let disposed = false;
  let allocCount = 0;
  let freeCount = 0;
  let reuseHits = 0;
  let capInSamples = 0;
  let capOutSamples = 0;
  let capCodecBytes = 0;
  let inPtr = 0;
  let outPtr = 0;
  let codecPtr = 0;
  let paramsPtr = 0;
  let metaPtr = 0;
  let inPtrArg: number | bigint = fallbackZeroLenPtrArg;
  let outPtrArg: number | bigint = fallbackZeroLenPtrArg;
  let codecPtrArg: number | bigint = fallbackZeroLenPtrArg;
  let paramsPtrArg: number | bigint = fallbackZeroLenPtrArg;
  let metaPtrArg: number | bigint = fallbackZeroLenPtrArg;
  let cachedMemBuffer: ArrayBufferLike | null = null;
  let cachedInF64: Float64Array | null = null;
  let cachedOutF64: Float64Array | null = null;
  let cachedParamsF64: Float64Array | null = null;
  let cachedCodecU8: Uint8Array | null = null;
  let cachedMetaU64: BigUint64Array | null = null;

  const invalidateMemoryViews = (): void => {
    cachedMemBuffer = null;
    cachedInF64 = null;
    cachedOutF64 = null;
    cachedParamsF64 = null;
    cachedCodecU8 = null;
    cachedMetaU64 = null;
  };

  const syncMemoryBuffer = (): void => {
    if (cachedMemBuffer !== memory.buffer) {
      invalidateMemoryViews();
      cachedMemBuffer = memory.buffer;
    }
  };

  const getInF64View = (): Float64Array => {
    syncMemoryBuffer();
    if (!cachedInF64) {
      cachedInF64 = new Float64Array(memory.buffer, inPtr, capInSamples * 4);
    }
    return cachedInF64;
  };

  const getOutF64View = (): Float64Array => {
    syncMemoryBuffer();
    if (!cachedOutF64) {
      cachedOutF64 = new Float64Array(memory.buffer, outPtr, capOutSamples * 4);
    }
    return cachedOutF64;
  };

  const getParamsF64View = (): Float64Array => {
    syncMemoryBuffer();
    if (!cachedParamsF64) {
      cachedParamsF64 = new Float64Array(memory.buffer, paramsPtr, 5);
    }
    return cachedParamsF64;
  };

  const getCodecU8View = (): Uint8Array => {
    syncMemoryBuffer();
    if (!cachedCodecU8) {
      cachedCodecU8 = new Uint8Array(memory.buffer, codecPtr, capCodecBytes);
    }
    return cachedCodecU8;
  };

  const getMetaU64View = (): BigUint64Array => {
    syncMemoryBuffer();
    if (!cachedMetaU64) {
      cachedMetaU64 = new BigUint64Array(memory.buffer, metaPtr, 3);
    }
    return cachedMetaU64;
  };

  const allocAligned = (bytes: number): number => {
    const res = rawAlloc(toPtrArg(bytes), fallbackZeroLenPtrArg);
    const num = typeof res === "bigint" ? Number(res) : res >>> 0;
    if (!Number.isSafeInteger(num) || num <= 0) {
      throw new Error(`워크플로 Wasm64 선형 메모리 할당 실패 (${bytes} B)`);
    }
    allocCount += 1;
    return num;
  };

  const freeAligned = (ptr: number, bytes: number): void => {
    if (ptr > 0 && bytes > 0) {
      rawFree(toPtrArg(ptr), toPtrArg(bytes), fallbackZeroLenPtrArg);
      freeCount += 1;
    }
  };

  const ensureFixedMetaBuffers = (): void => {
    if (paramsPtr === 0) {
      paramsPtr = allocAligned(5 * 8);
      paramsPtrArg = toPtrArg(paramsPtr);
      cachedParamsF64 = null;
    }
    if (metaPtr === 0) {
      metaPtr = allocAligned(3 * 8);
      metaPtrArg = toPtrArg(metaPtr);
      cachedMetaU64 = null;
    }
  };

  const ensureFilterScratch = (inSamples: number, outSamples: number): void => {
    ensureFixedMetaBuffers();
    let hit = true;
    if (inSamples > capInSamples || inPtr === 0) {
      hit = false;
      const nextCap = Math.max(256, capInSamples * 2, inSamples);
      freeAligned(inPtr, capInSamples * 32);
      inPtr = allocAligned(nextCap * 32);
      inPtrArg = toPtrArg(inPtr);
      capInSamples = nextCap;
      cachedInF64 = null;
    }
    if (outSamples > capOutSamples || outPtr === 0) {
      hit = false;
      const nextCap = Math.max(1024, capOutSamples * 2, outSamples);
      freeAligned(outPtr, capOutSamples * 32);
      outPtr = allocAligned(nextCap * 32);
      outPtrArg = toPtrArg(outPtr);
      capOutSamples = nextCap;
      cachedOutF64 = null;
    }
    if (hit) reuseHits += 1;
  };

  const ensureCodecScratch = (byteCap: number): void => {
    ensureFixedMetaBuffers();
    if (byteCap <= capCodecBytes && codecPtr > 0) {
      reuseHits += 1;
      return;
    }
    const nextCap = Math.max(4096, capCodecBytes * 2, byteCap);
    freeAligned(codecPtr, capCodecBytes);
    codecPtr = allocAligned(nextCap);
    codecPtrArg = toPtrArg(codecPtr);
    capCodecBytes = nextCap;
    cachedCodecU8 = null;
  };

  const bridge: StudioBrushWorkflowWasm64Bridge = {
    addressBits: isMem64 ? 64 : 32,
    memory64Active: isMem64,
    filter1EuroCatmullRom(inXytp, sampleCount, config, outXytp) {
      if (disposed) throw new Error("해제된 워크플로 Wasm64 브리지예요");
      if (sampleCount <= 0) return 0;
      const maxOutSamples = Math.floor(outXytp.length / 4);
      ensureFilterScratch(sampleCount, maxOutSamples);
      const inLen = sampleCount * 4;
      const inView = getInF64View();
      for (let i = 0; i < inLen; i += 1) {
        inView[i] = inXytp[i]!;
      }
      const pView = getParamsF64View();
      pView[0] = config.strength;
      pView[1] = config.minCutoffHz;
      pView[2] = config.beta;
      pView[3] = config.cornerCosThreshold;
      pView[4] = config.maxChordErrorPx;
      const written = rawFilter(
        inPtrArg,
        sampleCount >>> 0,
        paramsPtrArg,
        outPtrArg,
        maxOutSamples >>> 0,
      );
      if (written < 0) throw new Error(`wasm_workflow_filter_1euro_catmull_rom 오류 코드: ${written}`);
      const outView = getOutF64View();
      const outLen = written * 4;
      for (let i = 0; i < outLen; i += 1) {
        outXytp[i] = outView[i]!;
      }
      return written;
    },
    encodeHlcStrokeLeb128(hlcPacked, actorId, flags, inXytp, sampleCount, outBytes) {
      if (disposed) throw new Error("해제된 워크플로 Wasm64 브리지예요");
      const byteCap = outBytes.byteLength;
      if (sampleCount > 0) ensureFilterScratch(sampleCount, Math.max(1, sampleCount));
      ensureCodecScratch(byteCap);
      if (sampleCount > 0) {
        const inView = getInF64View();
        const inLen = sampleCount * 4;
        for (let i = 0; i < inLen; i += 1) {
          inView[i] = inXytp[i]!;
        }
      }
      const writtenBytes = rawEncode(
        BigInt.asUintN(64, hlcPacked),
        actorId >>> 0,
        flags >>> 0,
        sampleCount > 0 ? inPtrArg : fallbackZeroLenPtrArg,
        sampleCount >>> 0,
        codecPtrArg,
        byteCap >>> 0,
      );
      if (writtenBytes < 0) {
        throw new Error(`wasm_workflow_encode_hlc_stroke_leb128 오류 코드: ${writtenBytes}`);
      }
      const codecView = getCodecU8View();
      for (let i = 0; i < writtenBytes; i += 1) {
        outBytes[i] = codecView[i]!;
      }
      return writtenBytes;
    },
    decodeHlcStrokeLeb128(encoded, outXytp) {
      if (disposed) throw new Error("해제된 워크플로 Wasm64 브리지예요");
      const maxOutSamples = Math.floor(outXytp.length / 4);
      const encLen = encoded.byteLength;
      ensureCodecScratch(encLen);
      if (maxOutSamples > 0) ensureFilterScratch(1, maxOutSamples);
      const codecView = getCodecU8View();
      for (let i = 0; i < encLen; i += 1) {
        codecView[i] = encoded[i]!;
      }
      const count = rawDecode(
        codecPtrArg,
        encLen >>> 0,
        maxOutSamples > 0 ? outPtrArg : fallbackZeroLenPtrArg,
        maxOutSamples >>> 0,
        metaPtrArg,
      );
      if (count < 0) throw new Error(`wasm_workflow_decode_hlc_stroke_leb128 오류 코드: ${count}`);
      if (count > 0) {
        const outView = getOutF64View();
        const outLen = count * 4;
        for (let i = 0; i < outLen; i += 1) {
          outXytp[i] = outView[i]!;
        }
      }
      const meta = getMetaU64View();
      return {
        hlcPacked: meta[0]!,
        actorId: Number(meta[1]!),
        flags: Number(meta[2]!),
        sampleCount: count,
      };
    },
    resetSlabArena: () => rawResetSlab() >>> 0,
    getStats: () => ({
      addressBits: isMem64 ? 64 : 32,
      memory64Active: isMem64,
      capacityInSamples: capInSamples,
      capacityOutSamples: capOutSamples,
      capacityCodecBytes: capCodecBytes,
      allocCount,
      freeCount,
      reuseHits,
      slabUsedBytes: rawSlabUsed() >>> 0,
    }),
    dispose() {
      if (!disposed) {
        disposed = true;
        invalidateMemoryViews();
        freeAligned(inPtr, capInSamples * 32);
        freeAligned(outPtr, capOutSamples * 32);
        freeAligned(codecPtr, capCodecBytes);
        freeAligned(paramsPtr, 5 * 8);
        freeAligned(metaPtr, 3 * 8);
        inPtr = 0;
        outPtr = 0;
        codecPtr = 0;
        paramsPtr = 0;
        metaPtr = 0;
        capInSamples = 0;
        capOutSamples = 0;
        capCodecBytes = 0;
      }
      if (activeWorkflowWasm64 === bridge) activeWorkflowWasm64 = null;
    },
  };

  if (options.autoRegister) activeWorkflowWasm64 = bridge;
  return bridge;
}

export async function createStudioBrushWorkflowWasm64FromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options: { readonly autoRegister?: boolean } = {},
): Promise<StudioBrushWorkflowWasm64Bridge> {
  const bytes =
    wasmBytes instanceof Uint8Array
      ? wasmBytes.buffer instanceof ArrayBuffer
        ? new Uint8Array(wasmBytes.buffer, wasmBytes.byteOffset, wasmBytes.byteLength)
        : new Uint8Array(wasmBytes)
      : new Uint8Array(wasmBytes);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return createStudioBrushWorkflowWasm64FromExports(instance.exports, options);
}
