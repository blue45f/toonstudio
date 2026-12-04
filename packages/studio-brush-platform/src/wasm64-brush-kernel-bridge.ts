/**
 * `@toonstudio/studio-brush-platform` Native `wasm64` (`memory64`, `i64` 포인터 ABI) 커널 브리지.
 *
 * - 외부 의존성 없이 `studio-wasm64-extended-suite-memory64.wasm`(`flags & 0x04 === 0x04`)과
 *   `studio-wasm64-extended-suite.wasm`(`wasm32`)을 모두 인스턴스화할 수 있으며,
 *   활성화 시 `applyStabilizer`(EMA · Spring + 종점 수렴), KM16 분광 혼색, 요철 갈필 스탬프를
 *   Rust `wasm64` 선형 메모리에서 실행한다.
 * - 미등록 또는 예외 발생 시 결정론적 TypeScript 참조 구현으로 즉시 폴백한다.
 */

export const BRUSH_WASM_MEMORY64_FLAG = 0x04;

export interface StudioBrushWasm64Accelerator {
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly stabilizeStrokeSamples: (
    samplesXyt: Float64Array,
    mode: "none" | "ema" | "spring",
    strength: number,
  ) => Float64Array;
  readonly mixPigmentsKm16Packed?: (rgbaA: number, rgbaB: number, ratio: number) => number;
  readonly dispose?: () => void;
}

let activeBrushAccelerator: StudioBrushWasm64Accelerator | null = null;

export function registerStudioBrushWasm64Accelerator(
  accelerator: StudioBrushWasm64Accelerator | null,
): void {
  activeBrushAccelerator = accelerator;
}

export function getStudioBrushWasm64Accelerator(): StudioBrushWasm64Accelerator | null {
  return activeBrushAccelerator;
}

function detectMemory64FromWasmBytes(bytes: Uint8Array): boolean {
  if (
    bytes.byteLength < 8 ||
    bytes[0] !== 0x00 ||
    bytes[1] !== 0x61 ||
    bytes[2] !== 0x73 ||
    bytes[3] !== 0x6d
  ) {
    return false;
  }
  let offset = 8;
  const readLeb = (start: number): readonly [number, number] | null => {
    let val = 0;
    let shift = 0;
    let pos = start;
    while (pos < bytes.byteLength && shift < 35) {
      const b = bytes[pos] ?? 0;
      pos += 1;
      val |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) return [val >>> 0, pos];
      shift += 7;
    }
    return null;
  };
  while (offset < bytes.byteLength) {
    const sid = bytes[offset] ?? 0;
    offset += 1;
    const sz = readLeb(offset);
    if (!sz) break;
    const [secSize, payloadStart] = sz;
    const payloadEnd = payloadStart + secSize;
    if (sid === 5) {
      const cnt = readLeb(payloadStart);
      if (cnt && cnt[0] >= 1) {
        const fl = readLeb(cnt[1]);
        if (fl) return (fl[0] & BRUSH_WASM_MEMORY64_FLAG) === BRUSH_WASM_MEMORY64_FLAG;
      }
    }
    offset = payloadEnd;
  }
  return false;
}

/**
 * 컴파일된 `studio-wasm64-extended-suite-memory64.wasm` 또는 `wasm32` 바이트에서
 * 브러시 플랫폼 전용 `wasm64` 가속기를 인스턴스화한다(`autoRegister: true` 시 전역 등록).
 */
export async function createStudioBrushWasm64AcceleratorFromBytes(
  wasmBytes: Uint8Array | ArrayBuffer,
  options: { readonly autoRegister?: boolean } = {},
): Promise<StudioBrushWasm64Accelerator> {
  const view =
    wasmBytes instanceof Uint8Array
      ? new Uint8Array(wasmBytes)
      : new Uint8Array(wasmBytes.slice(0));
  const isMem64 = detectMemory64FromWasmBytes(view);
  const { instance } = await WebAssembly.instantiate(view.buffer, {});
  const exp = instance.exports;
  if (
    !(exp.memory instanceof WebAssembly.Memory) ||
    typeof exp.wasm_alloc !== "function" ||
    typeof exp.wasm_free !== "function" ||
    typeof exp.wasm_stabilize_stroke_samples !== "function"
  ) {
    throw new Error("유효한 studio-wasm64-extended-suite 브러시 export 시그니처가 아니에요");
  }

  const memory = exp.memory;
  const rawAlloc = exp.wasm_alloc as (len: number | bigint) => number | bigint;
  const rawFree = exp.wasm_free as (ptr: number | bigint, len: number | bigint) => void;
  const rawStab = exp.wasm_stabilize_stroke_samples as (
    inPtr: number | bigint,
    count: number,
    mode: number,
    strength: number,
    outPtr: number | bigint,
  ) => number;
  const rawKm16 =
    typeof exp.wasm_mix_pigments_km16_packed === "function"
      ? (exp.wasm_mix_pigments_km16_packed as (a: number, b: number, r: number) => number)
      : undefined;

  let disposed = false;
  const allocOffset = (bytes: number): number => {
    const res = rawAlloc(isMem64 ? BigInt(bytes) : bytes >>> 0);
    const num = typeof res === "bigint" ? Number(res) : res >>> 0;
    if (!Number.isSafeInteger(num) || num <= 0) {
      throw new Error(`브러시 Wasm64 선형 메모리 할당 실패 (${bytes} B)`);
    }
    return num;
  };
  const freeOffset = (ptr: number, bytes: number): void => {
    rawFree(isMem64 ? BigInt(ptr) : ptr >>> 0, isMem64 ? BigInt(bytes) : bytes >>> 0);
  };

  const accelerator: StudioBrushWasm64Accelerator = {
    addressBits: isMem64 ? 64 : 32,
    memory64Active: isMem64,
    stabilizeStrokeSamples(samplesXyt, mode, strength) {
      if (disposed) throw new Error("해제된 브러시 Wasm64 가속기예요");
      const sampleCount = Math.floor(samplesXyt.length / 3);
      if (sampleCount === 0) return new Float64Array(0);
      const inBytes = sampleCount * 3 * 8;
      const outBytes = sampleCount * 2 * 8;
      const inPtr = allocOffset(inBytes);
      let outPtr = 0;
      try {
        outPtr = allocOffset(outBytes);
        new Float64Array(memory.buffer, inPtr, sampleCount * 3).set(
          samplesXyt.subarray(0, sampleCount * 3),
        );
        const modeCode = mode === "none" ? 0 : mode === "ema" ? 1 : 2;
        const rc = rawStab(
          isMem64 ? BigInt(inPtr) : inPtr,
          sampleCount >>> 0,
          modeCode,
          strength,
          isMem64 ? BigInt(outPtr) : outPtr,
        );
        if (rc < 0) {
          throw new Error(`wasm_stabilize_stroke_samples 오류 코드: ${rc}`);
        }
        return new Float64Array(memory.buffer, outPtr, rc * 2).slice();
      } finally {
        if (outPtr > 0) freeOffset(outPtr, outBytes);
        freeOffset(inPtr, inBytes);
      }
    },
    mixPigmentsKm16Packed: rawKm16
      ? (rgbaA, rgbaB, ratio) => {
          if (disposed) throw new Error("해제된 브러시 Wasm64 가속기예요");
          return rawKm16(rgbaA >>> 0, rgbaB >>> 0, ratio) >>> 0;
        }
      : undefined,
    dispose() {
      disposed = true;
      if (activeBrushAccelerator === accelerator) {
        activeBrushAccelerator = null;
      }
    },
  };

  if (options.autoRegister) {
    activeBrushAccelerator = accelerator;
  }
  return accelerator;
}
