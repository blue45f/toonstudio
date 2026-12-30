import type { StudioWasmAddressType } from "../wasm64/core-runtime/studio-wasm64-memory-governor";

const WASM_MAGIC_AND_VERSION = [
  0x00, 0x61, 0x73, 0x6d,
  0x01, 0x00, 0x00, 0x00,
] as const;
const WASM_I32 = 0x7f;
const WASM_I64 = 0x7e;

export type StudioMaskMorphologyOperation = "dilate" | "erode";
export type StudioMaskByteArray = Uint8Array | Uint8ClampedArray;

function encodeUnsignedLeb(value: number | bigint): number[] {
  let remaining = typeof value === "bigint" ? value : BigInt(value);
  if (remaining < BigInt(0)) {
    throw new RangeError("Unsigned LEB128 cannot encode a negative value");
  }
  const bytes: number[] = [];
  do {
    let byte = Number(remaining & BigInt(0x7f));
    remaining >>= BigInt(7);
    if (remaining !== BigInt(0)) byte |= 0x80;
    bytes.push(byte);
  } while (remaining !== BigInt(0));
  return bytes;
}

function encodeSignedLeb32(value: number): number[] {
  let remaining = BigInt.asIntN(32, BigInt(value));
  const bytes: number[] = [];
  let complete = false;
  while (!complete) {
    let byte = Number(remaining & BigInt(0x7f));
    remaining >>= BigInt(7);
    const signBitSet = (byte & 0x40) !== 0;
    complete =
      (remaining === BigInt(0) && !signBitSet)
      || (remaining === -BigInt(1) && signBitSet);
    if (!complete) byte |= 0x80;
    bytes.push(byte);
  }
  return bytes;
}

function encodeAsciiName(value: string): number[] {
  const bytes = [...value].map((character) => {
    const codePoint = character.codePointAt(0) ?? -1;
    if (codePoint < 0 || codePoint > 0x7f) {
      throw new TypeError("WebAssembly builder names must be ASCII");
    }
    return codePoint;
  });
  return [...encodeUnsignedLeb(bytes.length), ...bytes];
}

function encodeSection(id: number, payload: readonly number[]): number[] {
  return [id, ...encodeUnsignedLeb(payload.length), ...payload];
}

function createMorphologyFunctionBody(
  addressType: StudioWasmAddressType,
  operation: StudioMaskMorphologyOperation,
): number[] {
  const isMemory64 = addressType === "i64";
  const addressConst = isMemory64 ? 0x42 : 0x41;
  const addressAdd = isMemory64 ? 0x7c : 0x6a;
  const addressSubtract = isMemory64 ? 0x7d : 0x6b;
  const addressMultiply = isMemory64 ? 0x7e : 0x6c;
  const addressLessThanUnsigned = isMemory64 ? 0x54 : 0x49;
  const addressGreaterThanOrEqualUnsigned = isMemory64 ? 0x5a : 0x4f;
  const addressEqual = isMemory64 ? 0x51 : 0x46;
  const pixelComparison = operation === "dilate" ? 0x4b : 0x49;

  const addressConstant = (value: number): number[] => [
    addressConst,
    ...encodeSignedLeb32(value),
  ];
  const localGet = (index: number): number[] => [0x20, ...encodeUnsignedLeb(index)];
  const localSet = (index: number): number[] => [0x21, ...encodeUnsignedLeb(index)];

  // Parameters: src, dst, length, width, height. Locals: index, y, x, best, candidate.
  const INDEX_LOCAL = 5;
  const Y_LOCAL = 6;
  const X_LOCAL = 7;
  const BEST_LOCAL = 8;
  const CANDIDATE_LOCAL = 9;

  const neighborAddress = (
    rowDelta: -1 | 0 | 1,
    columnDelta: -1 | 0 | 1,
  ): number[] => {
    const relativeIndex = [...localGet(INDEX_LOCAL)];
    if (rowDelta < 0) {
      relativeIndex.push(...localGet(3), addressSubtract);
    } else if (rowDelta > 0) {
      relativeIndex.push(...localGet(3), addressAdd);
    }
    if (columnDelta < 0) {
      relativeIndex.push(...addressConstant(1), addressSubtract);
    } else if (columnDelta > 0) {
      relativeIndex.push(...addressConstant(1), addressAdd);
    }
    return [
      ...localGet(0),
      ...relativeIndex,
      addressAdd,
    ];
  };

  const loadNeighbor = (
    rowDelta: -1 | 0 | 1,
    columnDelta: -1 | 0 | 1,
  ): number[] => [
    ...neighborAddress(rowDelta, columnDelta),
    0x2d, 0x00, 0x00, // i32.load8_u align=1 offset=0
  ];

  const updateBest = (
    rowDelta: -1 | 0 | 1,
    columnDelta: -1 | 0 | 1,
  ): number[] => [
    ...loadNeighbor(rowDelta, columnDelta),
    ...localSet(CANDIDATE_LOCAL),
    ...localGet(CANDIDATE_LOCAL),
    ...localGet(BEST_LOCAL),
    ...localGet(CANDIDATE_LOCAL),
    ...localGet(BEST_LOCAL),
    pixelComparison,
    0x1b, // select(candidate, best, comparison)
    ...localSet(BEST_LOCAL),
  ];

  const returnSuccess = [
    0x41, 0x01, // i32.const 1
    0x0f, // return
  ];
  const instructions = [
    // Fail closed if length != width * height.
    ...localGet(2),
    ...localGet(3),
    ...localGet(4),
    addressMultiply,
    addressEqual,
    0x45, // i32.eqz
    0x04, 0x40, // if
    0x41, 0x00, // i32.const 0
    0x0f, // return
    0x0b, // end

    // Width/height below three have no interior; the JS edge pass owns all pixels.
    ...localGet(3),
    ...addressConstant(3),
    addressLessThanUnsigned,
    0x04, 0x40,
    ...returnSuccess,
    0x0b,
    ...localGet(4),
    ...addressConstant(3),
    addressLessThanUnsigned,
    0x04, 0x40,
    ...returnSuccess,
    0x0b,

    ...addressConstant(1),
    ...localSet(Y_LOCAL),
    0x02, 0x40, // block outer_done
    0x03, 0x40, // loop outer
    ...localGet(Y_LOCAL),
    ...localGet(4),
    ...addressConstant(1),
    addressSubtract,
    addressGreaterThanOrEqualUnsigned,
    0x0d, 0x01, // br_if outer_done

    ...addressConstant(1),
    ...localSet(X_LOCAL),
    0x02, 0x40, // block inner_done
    0x03, 0x40, // loop inner
    ...localGet(X_LOCAL),
    ...localGet(3),
    ...addressConstant(1),
    addressSubtract,
    addressGreaterThanOrEqualUnsigned,
    0x0d, 0x01, // br_if inner_done

    ...localGet(Y_LOCAL),
    ...localGet(3),
    addressMultiply,
    ...localGet(X_LOCAL),
    addressAdd,
    ...localSet(INDEX_LOCAL),

    ...loadNeighbor(-1, -1),
    ...localSet(BEST_LOCAL),
    ...updateBest(-1, 0),
    ...updateBest(-1, 1),
    ...updateBest(0, -1),
    ...updateBest(0, 0),
    ...updateBest(0, 1),
    ...updateBest(1, -1),
    ...updateBest(1, 0),
    ...updateBest(1, 1),

    ...localGet(1),
    ...localGet(INDEX_LOCAL),
    addressAdd,
    ...localGet(BEST_LOCAL),
    0x3a, 0x00, 0x00, // i32.store8 align=1 offset=0

    ...localGet(X_LOCAL),
    ...addressConstant(1),
    addressAdd,
    ...localSet(X_LOCAL),
    0x0c, 0x00, // br inner
    0x0b, // end inner
    0x0b, // end inner_done

    ...localGet(Y_LOCAL),
    ...addressConstant(1),
    addressAdd,
    ...localSet(Y_LOCAL),
    0x0c, 0x00, // br outer
    0x0b, // end outer
    0x0b, // end outer_done

    0x41, 0x01, // i32.const 1
    0x0b, // end function
  ];

  const localDeclarations = [
    0x02, // two local groups
    0x03, isMemory64 ? WASM_I64 : WASM_I32,
    0x02, WASM_I32,
  ];
  const body = [...localDeclarations, ...instructions];
  return [...encodeUnsignedLeb(body.length), ...body];
}

/**
 * Builds two byte-oriented kernels with the ABI:
 * `(src, dst, length, width, height) -> success`.
 *
 * In the Memory64 variant every address/dimension parameter is i64, ensuring no
 * accidental i32 truncation in the computation path.
 */
export function buildStudioWasmMaskMorphologyModule(
  addressType: StudioWasmAddressType,
): Uint8Array<ArrayBuffer> {
  const wasmAddressType = addressType === "i64" ? WASM_I64 : WASM_I32;
  const typeSection = encodeSection(1, [
    0x01,
    0x60,
    0x05,
    wasmAddressType,
    wasmAddressType,
    wasmAddressType,
    wasmAddressType,
    wasmAddressType,
    0x01,
    WASM_I32,
  ]);
  const importSection = encodeSection(2, [
    0x01,
    ...encodeAsciiName("env"),
    ...encodeAsciiName("memory"),
    0x02,
    addressType === "i64" ? 0x04 : 0x00,
    ...encodeUnsignedLeb(BigInt(1)),
  ]);
  const functionSection = encodeSection(3, [
    0x02,
    0x00,
    0x00,
  ]);
  const exportSection = encodeSection(7, [
    0x02,
    ...encodeAsciiName("dilate3x3"),
    0x00,
    0x00,
    ...encodeAsciiName("erode3x3"),
    0x00,
    0x01,
  ]);
  const codeSection = encodeSection(10, [
    0x02,
    ...createMorphologyFunctionBody(addressType, "dilate"),
    ...createMorphologyFunctionBody(addressType, "erode"),
  ]);

  return new Uint8Array([
    ...WASM_MAGIC_AND_VERSION,
    ...typeSection,
    ...importSection,
    ...functionSection,
    ...exportSection,
    ...codeSection,
  ]);
}
