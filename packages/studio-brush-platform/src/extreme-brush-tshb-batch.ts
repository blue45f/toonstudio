/**
 * `TSHB` 멀티 스트로크 바이너리 배치 와이어 코덱 (`b"TSHB"`, 버전 1).
 *
 * - 200ms 지연 커밋 구간 동안 누적된 다중 해칭·채색 획(`TSH1` 2차 차분 `ZigZag-LEB128` 프레임들)을
 *   단일 `application/octet-stream` 컨테이너로 패킹해 HTTP 왕복과 Rust DB WAL `sync_data()`를 1회로 압축한다.
 * - Rust `studio-crdt-sync-kernel::tsh1_wire` 및 `/api/studio/strokes/tsh1`와 바이트 단위 100% 호환된다.
 */

import {
  HLC_STROKE_CRC_BYTES,
  HLC_STROKE_HEADER_BYTES,
} from "./extreme-brush-cow-hlc";

export const TSHB_BATCH_HEADER_BYTES = 12 as const;
export const TSHB_ENTRY_HEADER_BYTES = 16 as const;
export const TSHB_MAX_BATCH_FRAMES = 4096 as const;

export interface TshbStrokeBatchItem {
  readonly materialDomainId: string;
  readonly strokeId: string;
  readonly fencingEpoch: bigint | number;
  readonly tsh1Bytes: Uint8Array;
}

export interface DecodedTshbStrokeBatchItem {
  readonly materialDomainId: string;
  readonly strokeId: string;
  readonly fencingEpoch: bigint;
  readonly tsh1Bytes: Uint8Array;
}

const CRC32_LUT = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32IeeePrefix(bytes: Uint8Array, len: number): number {
  let crc = 0xffffffff;
  for (let i = 0; i < len; i += 1) {
    crc = CRC32_LUT[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const UTF8_ENCODER = new TextEncoder();
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

function verifyInnerTsh1HeaderAndCrc(frame: Uint8Array): void {
  if (
    frame.byteLength < HLC_STROKE_HEADER_BYTES + HLC_STROKE_CRC_BYTES ||
    frame[0] !== 0x54 ||
    frame[1] !== 0x53 ||
    frame[2] !== 0x48 ||
    frame[3] !== 0x31
  ) {
    throw new Error("TSHB 내부 엔트리가 유효한 TSH1 프레임이 아니에요");
  }
  const dv = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  if (dv.getUint16(4, true) !== 1) throw new Error("지원하지 않는 TSH1 버전이에요");
  const bodyEnd = frame.byteLength - HLC_STROKE_CRC_BYTES;
  if (crc32IeeePrefix(frame, bodyEnd) !== dv.getUint32(bodyEnd, true)) {
    throw new Error("TSHB 내부 TSH1 프레임 CRC-32 검증에 실패했어요");
  }
}

/**
 * 복수의 `TSH1` 스트로크 바이너리 프레임을 단일 `TSHB` 멀티 스트로크 배치 프레임으로 패킹한다.
 */
export function encodeTshbStrokeBatch(
  items: readonly TshbStrokeBatchItem[],
  flags = 0,
): Uint8Array {
  if (items.length > TSHB_MAX_BATCH_FRAMES) {
    throw new RangeError(`TSHB 배치 프레임 수가 상한(${TSHB_MAX_BATCH_FRAMES})을 초과했어요`);
  }
  const encodedIds: Array<{ readonly dom: Uint8Array; readonly sid: Uint8Array }> = [];
  let totalBytes: number = TSHB_BATCH_HEADER_BYTES + HLC_STROKE_CRC_BYTES;

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    verifyInnerTsh1HeaderAndCrc(item.tsh1Bytes);
    const dom = UTF8_ENCODER.encode(item.materialDomainId);
    const sid = UTF8_ENCODER.encode(item.strokeId);
    if (dom.byteLength > 0xffff || sid.byteLength > 0xffff) {
      throw new RangeError("TSHB 도메인 또는 스트로크 식별자가 65,535바이트를 초과했어요");
    }
    encodedIds.push({ dom, sid });
    totalBytes +=
      TSHB_ENTRY_HEADER_BYTES + dom.byteLength + sid.byteLength + item.tsh1Bytes.byteLength;
  }

  const out = new Uint8Array(totalBytes);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  out[0] = 0x54; // 'T'
  out[1] = 0x53; // 'S'
  out[2] = 0x48; // 'H'
  out[3] = 0x42; // 'B'
  dv.setUint16(4, 1, true);
  dv.setUint16(6, flags & 0xffff, true);
  dv.setUint32(8, items.length >>> 0, true);

  let cursor: number = TSHB_BATCH_HEADER_BYTES;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const { dom, sid } = encodedIds[i]!;
    const epochBig =
      typeof item.fencingEpoch === "bigint"
        ? BigInt.asUintN(64, item.fencingEpoch)
        : BigInt(Math.max(0, Math.trunc(item.fencingEpoch)));
    dv.setBigUint64(cursor, epochBig, true);
    dv.setUint16(cursor + 8, dom.byteLength, true);
    dv.setUint16(cursor + 10, sid.byteLength, true);
    dv.setUint32(cursor + 12, item.tsh1Bytes.byteLength >>> 0, true);
    cursor += TSHB_ENTRY_HEADER_BYTES;
    out.set(dom, cursor);
    cursor += dom.byteLength;
    out.set(sid, cursor);
    cursor += sid.byteLength;
    out.set(item.tsh1Bytes, cursor);
    cursor += item.tsh1Bytes.byteLength;
  }

  dv.setUint32(cursor, crc32IeeePrefix(out, cursor), true);
  return out;
}

/**
 * `TSHB` 멀티 스트로크 배치를 외곽·내부 IEEE CRC-32 검증과 함께 제로카피 `subarray` 뷰로 디코딩한다.
 */
export function decodeTshbStrokeBatch(bytes: Uint8Array): {
  readonly flags: number;
  readonly items: readonly DecodedTshbStrokeBatchItem[];
} {
  if (
    bytes.byteLength < TSHB_BATCH_HEADER_BYTES + HLC_STROKE_CRC_BYTES ||
    bytes[0] !== 0x54 ||
    bytes[1] !== 0x53 ||
    bytes[2] !== 0x48 ||
    bytes[3] !== 0x42
  ) {
    throw new Error("유효하지 않은 TSHB 멀티 스트로크 배치 헤더예요");
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint16(4, true) !== 1) throw new Error("지원하지 않는 TSHB 배치 버전이에요");
  const flags = dv.getUint16(6, true);
  const count = dv.getUint32(8, true);
  if (count > TSHB_MAX_BATCH_FRAMES) {
    throw new RangeError(`TSHB 배치 프레임 수가 상한(${TSHB_MAX_BATCH_FRAMES})을 초과했어요`);
  }

  const bodyEnd = bytes.byteLength - HLC_STROKE_CRC_BYTES;
  if (crc32IeeePrefix(bytes, bodyEnd) !== dv.getUint32(bodyEnd, true)) {
    throw new Error("TSHB 외곽 배치 CRC-32 무결성 검증에 실패했어요");
  }

  const items: DecodedTshbStrokeBatchItem[] = [];
  let cursor: number = TSHB_BATCH_HEADER_BYTES;
  for (let i = 0; i < count; i += 1) {
    if (cursor + TSHB_ENTRY_HEADER_BYTES > bodyEnd) {
      throw new Error("TSHB 엔트리 헤더가 절단되었어요");
    }
    const fencingEpoch = dv.getBigUint64(cursor, true);
    const domLen = dv.getUint16(cursor + 8, true);
    const sidLen = dv.getUint16(cursor + 10, true);
    const frameLen = dv.getUint32(cursor + 12, true);
    cursor += TSHB_ENTRY_HEADER_BYTES;

    const nextEnd = cursor + domLen + sidLen + frameLen;
    if (nextEnd > bodyEnd) throw new Error("TSHB 엔트리 페이로드가 절단되었어요");
    const materialDomainId = UTF8_DECODER.decode(bytes.subarray(cursor, cursor + domLen));
    const sidStart = cursor + domLen;
    const strokeId = UTF8_DECODER.decode(bytes.subarray(sidStart, sidStart + sidLen));
    const frameStart = sidStart + sidLen;
    const tsh1Bytes = bytes.subarray(frameStart, nextEnd);
    verifyInnerTsh1HeaderAndCrc(tsh1Bytes);
    items.push({
      materialDomainId,
      strokeId,
      fencingEpoch,
      tsh1Bytes,
    });
    cursor = nextEnd;
  }

  if (cursor !== bodyEnd) throw new Error("TSHB 배치 트레일러 길이가 일치하지 않아요");
  return { flags, items };
}
