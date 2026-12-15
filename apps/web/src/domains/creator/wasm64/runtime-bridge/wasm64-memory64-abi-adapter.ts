/**
 * WebAssembly `memory64` (`flags & 0x04 === 0x04`, `i64` 포인터/크기 ABI) 런타임 탐지기,
 * 바이너리 Section 5(Memory) 파서 및 듀얼 주소 폭(`64-bit i64` / `32-bit i32`) FFI 어댑터.
 *
 * - `wasm64-unknown-unknown` 모듈은 Rust `usize` · `*const T` · `*mut T`가 WebAssembly `i64`(`bigint`)로
 *   컴파일되며 `u32` · `i32` · `f32`는 `number`로 유지된다.
 * - 본 어댑터는 JS 호스트 경계에서 `wasm_alloc(BigInt(byteLen))` → `bigint`,
 *   `wasm_free(BigInt(ptr), BigInt(byteLen))` 및 61개 C-ABI 커널 포인터 인자 마샬링을 수행한다.
 */

import { WASM64_PTR_PARAM_INDICES } from "./wasm64-memory64-ptr-registry";

export { WASM64_PTR_PARAM_INDICES };
export const WASM_MEMORY64_FLAG = 0x04;

/**
 * 최소 유효 WebAssembly Memory64 검증 모듈 (`(module (memory (export "memory") i64 1 2))`, 24 B).
 * Section 5(Memory): count=1, flags=0x05 (`has_max=0x01 | memory64=0x04`), initial=1, max=2.
 */
export const WASM_MEMORY64_PROBE_BYTES: Uint8Array = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
  0x05, 0x04, 0x01, 0x05, 0x01, 0x02,
  0x07, 0x0a, 0x01, 0x06, 0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79, 0x02, 0x00,
]);

export interface WasmBinaryMemorySectionInfo {
  readonly validWasmHeader: boolean;
  readonly hasMemorySection: boolean;
  readonly memoryCount: number;
  readonly flags: number | null;
  readonly isMemory64: boolean;
  readonly hasMaximum: boolean;
  readonly isShared: boolean;
  readonly addressBits: 64 | 32;
  readonly initialPages: bigint | null;
  readonly maximumPages: bigint | null;
}

export interface DualAddressWidthWasmAdapter<TExports> {
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly rawExports: WebAssembly.Exports;
  readonly adaptedExports: TExports;
  readonly allocBigInt: (byteLen: number | bigint) => bigint;
  readonly freeBigInt: (ptr: bigint | number, byteLen: number | bigint) => void;
  readonly toSafeOffset: (ptr: bigint | number) => number;
  readonly callKernel: (fnName: string, ...args: readonly (number | bigint)[]) => number;
}

const ZERO_I64 = BigInt(0);
const ONE_I64 = BigInt(1);
const TWO_I64 = BigInt(2);
const SEVEN_I64 = BigInt(7);
const SEVENTY_I64 = BigInt(70);
const MAX_SAFE_I64 = BigInt(Number.MAX_SAFE_INTEGER);

let cachedNativeMemory64Supported: boolean | null = null;

interface Memory64Descriptor {
  readonly initial: bigint;
  readonly maximum?: bigint;
  readonly address: "i64";
}

/**
 * 현재 JS/WebAssembly 엔진의 네이티브 `memory64` (`i64` 선형 메모리) 실행 지원 여부를 판정한다.
 * - `validateFn` 주입 시 테스트 시뮬레이션을 위해 `WASM_MEMORY64_PROBE_BYTES` 검증 결과를 즉시 반환한다.
 * - 기본 경로는 `WebAssembly.validate(WASM_MEMORY64_PROBE_BYTES)`와
 *   `new WebAssembly.Memory({ initial: 1n, maximum: 2n, address: "i64" })` 생성을 모두 확인하고 캐시한다.
 */
export function detectWasmMemory64Support(
  validateFn?: (bytes: Uint8Array) => boolean,
): boolean {
  if (validateFn) {
    try {
      return Boolean(validateFn(WASM_MEMORY64_PROBE_BYTES));
    } catch {
      return false;
    }
  }
  if (cachedNativeMemory64Supported !== null) {
    return cachedNativeMemory64Supported;
  }
  if (typeof WebAssembly === "undefined" || typeof WebAssembly.validate !== "function") {
    cachedNativeMemory64Supported = false;
    return false;
  }
  try {
    if (!WebAssembly.validate(WASM_MEMORY64_PROBE_BYTES as BufferSource)) {
      cachedNativeMemory64Supported = false;
      return false;
    }
    if (typeof WebAssembly.Memory === "function") {
      const descriptor: Memory64Descriptor = {
        initial: ONE_I64,
        maximum: TWO_I64,
        address: "i64",
      };
      const mem = new WebAssembly.Memory(descriptor as unknown as WebAssembly.MemoryDescriptor);
      cachedNativeMemory64Supported = mem.buffer.byteLength >= 65536;
      return cachedNativeMemory64Supported;
    }
    cachedNativeMemory64Supported = true;
    return true;
  } catch {
    cachedNativeMemory64Supported = false;
    return false;
  }
}

function readU32Leb128(bytes: Uint8Array, startOffset: number): readonly [number, number] | null {
  let result = 0;
  let shift = 0;
  let offset = startOffset;
  while (offset < bytes.length && shift < 35) {
    const byte = bytes[offset] ?? 0;
    offset += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return [result >>> 0, offset];
    }
    shift += 7;
  }
  return null;
}

function readU64Leb128(bytes: Uint8Array, startOffset: number): readonly [bigint, number] | null {
  let result = ZERO_I64;
  let shift = ZERO_I64;
  let offset = startOffset;
  while (offset < bytes.length && shift < SEVENTY_I64) {
    const byte = bytes[offset] ?? 0;
    offset += 1;
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return [result, offset];
    }
    shift += SEVEN_I64;
  }
  return null;
}

function parseLimitsEntry(
  bytes: Uint8Array,
  entryOffset: number,
  sectionEnd: number,
): Omit<WasmBinaryMemorySectionInfo, "validWasmHeader" | "hasMemorySection" | "memoryCount"> | null {
  if (entryOffset >= sectionEnd) return null;
  const flagsRead = readU32Leb128(bytes, entryOffset);
  if (!flagsRead) return null;
  const [flags, afterFlags] = flagsRead;
  const hasMaximum = (flags & 0x01) !== 0;
  const isShared = (flags & 0x02) !== 0;
  const isMemory64 = (flags & WASM_MEMORY64_FLAG) === WASM_MEMORY64_FLAG;
  const initRead = readU64Leb128(bytes, afterFlags);
  if (!initRead) return null;
  const [initialPages, afterInit] = initRead;
  let maximumPages: bigint | null = null;
  if (hasMaximum) {
    const maxRead = readU64Leb128(bytes, afterInit);
    if (!maxRead) return null;
    maximumPages = maxRead[0];
  }
  return {
    flags,
    isMemory64,
    hasMaximum,
    isShared,
    addressBits: isMemory64 ? 64 : 32,
    initialPages,
    maximumPages,
  };
}

/**
 * 컴파일된 `.wasm` 바이트에서 Section 5(Memory, 폴백 Section 2 Import Memory)를 파싱해
 * `(flags & 0x04) === 0x04` (`memory64`) 활성화 여부를 정밀 검사한다.
 */
export function inspectWasmBinaryMemorySection(bytes: Uint8Array): WasmBinaryMemorySectionInfo {
  const validWasmHeader =
    bytes.byteLength >= 8 &&
    bytes[0] === 0x00 &&
    bytes[1] === 0x61 &&
    bytes[2] === 0x73 &&
    bytes[3] === 0x6d &&
    bytes[4] === 0x01 &&
    bytes[5] === 0x00 &&
    bytes[6] === 0x00 &&
    bytes[7] === 0x00;

  if (!validWasmHeader) {
    return Object.freeze({
      validWasmHeader: false,
      hasMemorySection: false,
      memoryCount: 0,
      flags: null,
      isMemory64: false,
      hasMaximum: false,
      isShared: false,
      addressBits: 32,
      initialPages: null,
      maximumPages: null,
    });
  }

  let offset = 8;
  while (offset < bytes.byteLength) {
    const sectionId = bytes[offset] ?? 0;
    offset += 1;
    const sizeRead = readU32Leb128(bytes, offset);
    if (!sizeRead) break;
    const [sectionSize, payloadStart] = sizeRead;
    const payloadEnd = payloadStart + sectionSize;
    if (payloadEnd > bytes.byteLength) break;

    if (sectionId === 5) {
      const countRead = readU32Leb128(bytes, payloadStart);
      if (countRead && countRead[0] >= 1) {
        const entry = parseLimitsEntry(bytes, countRead[1], payloadEnd);
        if (entry) {
          return Object.freeze({
            validWasmHeader: true,
            hasMemorySection: true,
            memoryCount: countRead[0],
            ...entry,
          });
        }
      }
    }
    offset = payloadEnd;
  }

  return Object.freeze({
    validWasmHeader: true,
    hasMemorySection: false,
    memoryCount: 0,
    flags: null,
    isMemory64: false,
    hasMaximum: false,
    isShared: false,
    addressBits: 32,
    initialPages: null,
    maximumPages: null,
  });
}

/**
 * `instantiateStreaming` 경로처럼 원본 바이트 버퍼 없이 인스턴스화된 모듈에 대해
 * 0바이트 `wasm_alloc(0n)` 호출로 `i64` 포인터 시그니처 여부를 무할당 판별한다.
 */
export function probeWasmInstanceMemory64(exportsObj: WebAssembly.Exports): boolean {
  const allocCandidate = exportsObj.wasm_alloc;
  if (typeof allocCandidate !== "function") return false;
  try {
    const res: unknown = (allocCandidate as (len: bigint) => unknown)(ZERO_I64);
    return typeof res === "bigint";
  } catch {
    return false;
  }
}

/**
 * `crates/studio-wasm64-drawing-core` 전체 61개 C-ABI 함수 중
 * `wasm64-unknown-unknown`에서 `i64`(`bigint`)로 전달해야 하는 포인터/`usize` 인자 인덱스 맵.
 */
// 포인터 인덱스 레지스트리는 ./wasm64-memory64-ptr-registry 에서 관리한다.

function toI64Arg(value: number | bigint): bigint {
  if (typeof value === "bigint") return value;
  if (!Number.isFinite(value) || value <= 0) return ZERO_I64;
  return BigInt(Math.trunc(value));
}

function toSafeByteOffset(ptr: number | bigint): number {
  if (typeof ptr === "number") {
    if (!Number.isFinite(ptr) || ptr <= 0) return 0;
    return Math.trunc(ptr);
  }
  if (ptr <= ZERO_I64) return 0;
  if (ptr > MAX_SAFE_I64) {
    throw new RangeError(`Wasm64 선형 메모리 포인터가 안전 정수 상한을 초과했어요: ${ptr.toString()}`);
  }
  return Number(ptr);
}

const WASM32_MAX_I32 = 0x7fff_ffff;

function assertWasm32Range(value: number | bigint, label: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > WASM32_MAX_I32) {
    throw new RangeError(`Wasm32 ${label} 값이 안전 범위(0..0x7fffffff)를 벗어났어요: ${String(value)}`);
  }
  return n;
}

type WasmExportFn = (...args: readonly (number | bigint)[]) => unknown;

/**
 * `WebAssembly.Exports`를 감싸 `64-bit i64 (memory64)`와 `32-bit i32 (wasm32)` 주소 폭 차이를
 * 자동 마샬링하는 듀얼 ABI 어댑터를 생성한다.
 */
export function createDualAddressWidthWasmAdapter<TExports>(
  rawExports: WebAssembly.Exports,
  options: {
    readonly binaryBytes?: Uint8Array | null;
    readonly isMemory64Hint?: boolean;
  } = {},
): DualAddressWidthWasmAdapter<TExports> {
  const memory64Active =
    options.isMemory64Hint ??
    (options.binaryBytes
      ? inspectWasmBinaryMemorySection(options.binaryBytes).isMemory64
      : probeWasmInstanceMemory64(rawExports));
  const addressBits: 64 | 32 = memory64Active ? 64 : 32;

  const rawAlloc = rawExports.wasm_alloc as WasmExportFn | undefined;
  const rawFree = rawExports.wasm_free as WasmExportFn | undefined;

  if (!memory64Active) {
    // wasm32에서 32비트 묵시적 mod 2^32 절삭을 차단하고 0..0x7fffffff 범위만 허용한다.
    const adaptedWasm32: Record<string, unknown> = { ...rawExports };
    if (typeof rawAlloc === "function") {
      adaptedWasm32.wasm_alloc = (byteLen: number | bigint): number =>
        Number(rawAlloc(assertWasm32Range(byteLen, "byteLen"))) >>> 0;
    }
    if (typeof rawFree === "function") {
      adaptedWasm32.wasm_free = (ptr: number | bigint, byteLen: number | bigint): void => {
        rawFree(assertWasm32Range(ptr, "ptr"), assertWasm32Range(byteLen, "byteLen"));
      };
    }
    return {
      addressBits: 32,
      memory64Active: false,
      rawExports,
      adaptedExports: adaptedWasm32 as unknown as TExports,
      allocBigInt: (byteLen) => {
        if (!rawAlloc) throw new Error("wasm_alloc export가 존재하지 않아요");
        const ptr = Number(rawAlloc(assertWasm32Range(byteLen, "byteLen"))) >>> 0;
        return BigInt(ptr);
      },
      freeBigInt: (ptr, byteLen) => {
        const p = assertWasm32Range(ptr, "ptr");
        const n = assertWasm32Range(byteLen, "byteLen");
        if (!rawFree) return;
        rawFree(p, n);
      },
      toSafeOffset: toSafeByteOffset,
      callKernel: (fnName, ...args) => {
        const fn = rawExports[fnName] as WasmExportFn | undefined;
        if (typeof fn !== "function") throw new Error(`알 수 없는 Wasm 커널 export: ${fnName}`);
        return Number(fn(...args.map((a) => Number(a))));
      },
    };
  }

  const adaptedRecord: Record<string, unknown> = { memory: rawExports.memory };
  for (const [name, expVal] of Object.entries(rawExports)) {
    if (name === "memory" || typeof expVal !== "function") {
      adaptedRecord[name] = expVal;
      continue;
    }
    const fn = expVal as WasmExportFn;
    if (name === "wasm_alloc") {
      adaptedRecord[name] = (byteLen: number | bigint): number => {
        const res = fn(toI64Arg(byteLen));
        return toSafeByteOffset(typeof res === "bigint" ? res : Number(res) >>> 0);
      };
      continue;
    }
    if (name === "wasm_alloc_slab") {
      adaptedRecord[name] = (byteLen: number | bigint, align = 16): number => {
        const res = fn(Number(byteLen) >>> 0, Number(align) >>> 0);
        return toSafeByteOffset(typeof res === "bigint" ? res : Number(res) >>> 0);
      };
      continue;
    }
    if (name === "wasm_free") {
      adaptedRecord[name] = (ptr: number | bigint, byteLen: number | bigint): void => {
        fn(toI64Arg(ptr), toI64Arg(byteLen));
      };
      continue;
    }
    const ptrIndices = WASM64_PTR_PARAM_INDICES[name];
    if (!ptrIndices || ptrIndices.length === 0) {
      adaptedRecord[name] = (...args: readonly (number | bigint)[]): number =>
        Number(fn(...args.map((a) => Number(a))));
      continue;
    }
    const ptrIndexSet = new Set<number>(ptrIndices);
    adaptedRecord[name] = (...args: readonly (number | bigint)[]): number => {
      const marshaled = args.map((arg, idx) => (ptrIndexSet.has(idx) ? toI64Arg(arg) : Number(arg)));
      return Number(fn(...marshaled));
    };
  }

  return {
    addressBits,
    memory64Active: true,
    rawExports,
    adaptedExports: Object.freeze(adaptedRecord) as unknown as TExports,
    allocBigInt: (byteLen) => {
      if (!rawAlloc) throw new Error("wasm_alloc export가 존재하지 않아요");
      const res = rawAlloc(toI64Arg(byteLen));
      return typeof res === "bigint" ? res : BigInt(Number(res) >>> 0);
    },
    freeBigInt: (ptr, byteLen) => {
      if (!rawFree) return;
      rawFree(toI64Arg(ptr), toI64Arg(byteLen));
    },
    toSafeOffset: toSafeByteOffset,
    callKernel: (fnName, ...args) => {
      const fn = adaptedRecord[fnName] as ((...a: readonly (number | bigint)[]) => number) | undefined;
      if (typeof fn !== "function") throw new Error(`알 수 없는 Wasm64 커널 export: ${fnName}`);
      return fn(...args);
    },
  };
}
