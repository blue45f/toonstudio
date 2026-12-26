/**
 * `cloth-xpbd-kernel.ts` / `studio-vrm-xpbd-skirt.ts` / `studio-vrm-xpbd-garment-bake.ts`
 * 공용 Zero-Alloc 스트리밍 SHA-256 헬퍼.
 *
 * 기존 `bytesForFloat32`/`bytesForUint32`/`bytesForUint8` + `sha256HexPortable`와
 * 리틀 엔디언 바이트 시퀀스를 100% 비트 동등하게 유지하면서,
 * 매 해시 호출마다 수십~수백 KB의 임시 `Uint8Array` 복사를 제거한다.
 */

import { createSha256Portable } from "../studio-sha256";

const LITTLE_ENDIAN_HOST = (() => {
  const probe = new Uint16Array([0x0102]);
  return new Uint8Array(probe.buffer)[0] === 0x02;
})();

const HEADER_BYTES = new Uint8Array(4);
const HEADER_VIEW = new DataView(HEADER_BYTES.buffer);
const SCRATCH_BYTES = new Uint8Array(4096);
const SCRATCH_VIEW = new DataView(SCRATCH_BYTES.buffer);
const TEXT_ENCODER = new TextEncoder();

/** UTF-8 문자열을 SHA-256 소문자 16진수 문자열로 변환한다. */
export function hashXpbdText(value: string): string {
  return createSha256Portable().update(TEXT_ENCODER.encode(value)).finalizeHex();
}

/**
 * `Float32Array`를 `[len: u32 LE, ...f32 LE]` 포맷으로 Zero-Alloc 스트리밍 SHA-256 해싱한다.
 *
 * - 리틀 엔디언 호스트에서 모든 값이 유한(finite)하면 `DataView.setFloat32` 결과와
 *   바이트 단위로 일치하므로 `Uint8Array` 뷰를 청크 복사 없이 직접 스트리밍한다.
 * - `NaN`이 포함되거나 빅 엔디언 호스트면 정규화 스크래치 청크로 `DataView.setFloat32`를
 *   거쳐 플랫폼/엔진에 관계없이 100% 비트 동등한 해시를 산출한다.
 */
export function hashXpbdFloat32(values: Float32Array): string {
  const hasher = createSha256Portable();
  HEADER_VIEW.setUint32(0, values.length, true);
  hasher.update(HEADER_BYTES);
  const len = values.length;
  if (len === 0) return hasher.finalizeHex();

  if (LITTLE_ENDIAN_HOST) {
    let hasNaN = false;
    for (let i = 0; i < len; i += 1) {
      if (values[i] !== values[i]) {
        hasNaN = true;
        break;
      }
    }
    if (!hasNaN) {
      const rawBytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
      hasher.update(rawBytes);
      return hasher.finalizeHex();
    }
  }

  const chunkElems = SCRATCH_BYTES.byteLength >> 2;
  for (let offset = 0; offset < len; offset += chunkElems) {
    const count = Math.min(chunkElems, len - offset);
    for (let i = 0; i < count; i += 1) {
      SCRATCH_VIEW.setFloat32(i * 4, values[offset + i]!, true);
    }
    hasher.update(SCRATCH_BYTES.subarray(0, count * 4));
  }
  return hasher.finalizeHex();
}

/** `Uint32Array`를 `[len: u32 LE, ...u32 LE]` 포맷으로 Zero-Alloc 스트리밍 SHA-256 해싱한다. */
export function hashXpbdUint32(values: Uint32Array): string {
  const hasher = createSha256Portable();
  HEADER_VIEW.setUint32(0, values.length, true);
  hasher.update(HEADER_BYTES);
  const len = values.length;
  if (len === 0) return hasher.finalizeHex();

  if (LITTLE_ENDIAN_HOST) {
    hasher.update(new Uint8Array(values.buffer, values.byteOffset, values.byteLength));
    return hasher.finalizeHex();
  }

  const chunkElems = SCRATCH_BYTES.byteLength >> 2;
  for (let offset = 0; offset < len; offset += chunkElems) {
    const count = Math.min(chunkElems, len - offset);
    for (let i = 0; i < count; i += 1) {
      SCRATCH_VIEW.setUint32(i * 4, values[offset + i]!, true);
    }
    hasher.update(SCRATCH_BYTES.subarray(0, count * 4));
  }
  return hasher.finalizeHex();
}

/** `Uint8Array`를 `[len: u32 LE, ...u8]` 포맷으로 Zero-Alloc 스트리밍 SHA-256 해싱한다. */
export function hashXpbdUint8(values: Uint8Array): string {
  const hasher = createSha256Portable();
  HEADER_VIEW.setUint32(0, values.length, true);
  hasher.update(HEADER_BYTES);
  if (values.byteLength > 0) hasher.update(values);
  return hasher.finalizeHex();
}

/** `Float32Array | Uint32Array` 공용 스트리밍 SHA-256 헬퍼. */
export function hashXpbdTypedArray(values: Float32Array | Uint32Array): string {
  return values instanceof Float32Array ? hashXpbdFloat32(values) : hashXpbdUint32(values);
}
