/**
 * 실시간 양방향 `TSCR` 24바이트 바이너리 봉투(`Update` / `SyncDiff`) 및
 * `TSHT` 무JSON 바이너리 Undo Tombstone 코덱 (`crates/toonstudio-core-api` · `studio-crdt-sync-kernel` 바이트 100% 호환).
 */

import {
  decodeTshbStrokeBatch,
  type TshbStrokeBatchItem,
} from "./extreme-brush-tshb-batch";

export const TSCR_STREAM_HEADER_BYTES = 24 as const;
export const TSCR_UPDATE_MAX_BYTES = 48 * 1024;
export const TSCR_SYNC_DIFF_MAX_BYTES = 16 * 1024 * 1024;
export const TSHT_HEADER_BYTES = 32 as const;
export const TSHT_CRC_BYTES = 4 as const;

const TSCR_KIND_UPDATE = 1;
const TSCR_KIND_SYNC_DIFF = 3;
const YJS_SYNC_STEP_2 = 1;
const YJS_SYNC_UPDATE = 2;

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

function crc32IeeeSlice(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i += 1) {
    crc = CRC32_LUT[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const UTF8_ENC = new TextEncoder();
const UTF8_DEC = new TextDecoder("utf-8", { fatal: true });

function varUintByteLength(valIn: number): number {
  let v = valIn >>> 0;
  let len = 0;
  do {
    len += 1;
    v >>>= 7;
  } while (v !== 0);
  return len;
}

function writeVarUint(valIn: number, out: Uint8Array, offset: number): number {
  let v = valIn >>> 0;
  let pos = offset;
  do {
    let byte = v & 0x7f;
    v >>>= 7;
    if (v !== 0) byte |= 0x80;
    out[pos++] = byte;
  } while (v !== 0);
  return pos;
}

function readVarUint(bytes: Uint8Array, offset: number): [number, number] {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (true) {
    if (pos >= bytes.byteLength || shift > 28) {
      throw new Error("손상된 TSCR lib0 varUint 페이로드예요");
    }
    const b = bytes[pos++]!;
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return [result >>> 0, pos];
    shift += 7;
  }
}

export interface TshtStrokeTombstoneItem {
  readonly flags: number;
  readonly fencingEpoch: bigint;
  readonly hlcPacked: bigint;
  readonly actorId: number;
  readonly materialDomainId: string;
  readonly strokeId: string;
}

/**
 * Undo 삭제 이벤트를 무JSON `TSHT` (`b"TSHT"`, v1, IEEE CRC-32) 바이너리 프레임으로 인코딩한다.
 */
export function encodeTshtStrokeTombstone(input: {
  readonly flags?: number;
  readonly fencingEpoch: bigint | number;
  readonly hlcPacked: bigint;
  readonly actorId: number;
  readonly materialDomainId: string;
  readonly strokeId: string;
}): Uint8Array {
  const domBytes = UTF8_ENC.encode(input.materialDomainId);
  const sidBytes = UTF8_ENC.encode(input.strokeId);
  if (domBytes.byteLength === 0 || sidBytes.byteLength === 0) {
    throw new Error("TSHT 도메인 및 스트로크 식별자는 비어 있을 수 없어요");
  }
  if (domBytes.byteLength > 0xffff || sidBytes.byteLength > 0xffff) {
    throw new RangeError("TSHT 식별자 길이가 65,535바이트를 초과했어요");
  }
  const totalLen = TSHT_HEADER_BYTES + domBytes.byteLength + sidBytes.byteLength + TSHT_CRC_BYTES;
  const out = new Uint8Array(totalLen);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  out[0] = 0x54; // 'T'
  out[1] = 0x53; // 'S'
  out[2] = 0x48; // 'H'
  out[3] = 0x54; // 'T'
  dv.setUint16(4, 1, true);
  dv.setUint16(6, (input.flags ?? 0) & 0xffff, true);
  const epochBig =
    typeof input.fencingEpoch === "bigint"
      ? BigInt.asUintN(64, input.fencingEpoch)
      : BigInt(Math.max(0, Math.trunc(input.fencingEpoch)));
  dv.setBigUint64(8, epochBig, true);
  dv.setBigUint64(16, BigInt.asUintN(64, input.hlcPacked), true);
  dv.setUint32(24, input.actorId >>> 0, true);
  dv.setUint16(28, domBytes.byteLength, true);
  dv.setUint16(30, sidBytes.byteLength, true);
  out.set(domBytes, TSHT_HEADER_BYTES);
  out.set(sidBytes, TSHT_HEADER_BYTES + domBytes.byteLength);
  const bodyEnd = totalLen - TSHT_CRC_BYTES;
  dv.setUint32(bodyEnd, crc32IeeeSlice(out, 0, bodyEnd), true);
  return out;
}

/**
 * `TSHT` 바이너리 Undo Tombstone 프레임을 CRC-32 검증과 함께 디코딩한다.
 */
export function decodeTshtStrokeTombstone(bytes: Uint8Array): TshtStrokeTombstoneItem {
  if (
    bytes.byteLength < TSHT_HEADER_BYTES + TSHT_CRC_BYTES ||
    bytes[0] !== 0x54 ||
    bytes[1] !== 0x53 ||
    bytes[2] !== 0x48 ||
    bytes[3] !== 0x54
  ) {
    throw new Error("유효하지 않은 TSHT 매직 헤더예요");
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint16(4, true) !== 1) {
    throw new Error("지원하지 않는 TSHT 포맷 버전이에요");
  }
  const flags = dv.getUint16(6, true);
  const fencingEpoch = dv.getBigUint64(8, true);
  const hlcPacked = dv.getBigUint64(16, true);
  const actorId = dv.getUint32(24, true);
  const domLen = dv.getUint16(28, true);
  const sidLen = dv.getUint16(30, true);
  const bodyEnd = bytes.byteLength - TSHT_CRC_BYTES;
  if (TSHT_HEADER_BYTES + domLen + sidLen !== bodyEnd) {
    throw new Error("TSHT 식별자 길이 합계가 프레임 크기와 일치하지 않아요");
  }
  if (crc32IeeeSlice(bytes, 0, bodyEnd) !== dv.getUint32(bodyEnd, true)) {
    throw new Error("TSHT Tombstone CRC-32 무결성 검증에 실패했어요");
  }
  const domEnd = TSHT_HEADER_BYTES + domLen;
  return {
    flags,
    fencingEpoch,
    hlcPacked,
    actorId,
    materialDomainId: UTF8_DEC.decode(bytes.subarray(TSHT_HEADER_BYTES, domEnd)),
    strokeId: UTF8_DEC.decode(bytes.subarray(domEnd, bodyEnd)),
  };
}

/**
 * `TSHB` · `TSH1` · `TSHT` 스트로크 와이어 바이트를 24바이트 `TSCR` 바이너리 봉투로 포장한다.
 * - 48KiB 이하: `kind = 1` (`Update`)
 * - 48KiB 초과 ~ 16MiB: `kind = 3` (`SyncDiff` `YjsSyncMessage::Update`)
 */
export function encodeTscrStrokeEnvelope(strokeWire: Uint8Array): Uint8Array {
  if (strokeWire.byteLength === 0) {
    throw new RangeError("TSCR 스트로크 페이로드가 비어 있어요");
  }
  let kind = TSCR_KIND_UPDATE;
  let payload = strokeWire;
  if (strokeWire.byteLength > TSCR_UPDATE_MAX_BYTES) {
    kind = TSCR_KIND_SYNC_DIFF;
    const prefixLen = 1 + varUintByteLength(strokeWire.byteLength);
    if (prefixLen + strokeWire.byteLength > TSCR_SYNC_DIFF_MAX_BYTES) {
      throw new RangeError("TSCR 스트로크 배치가 16MiB 상한을 초과했어요");
    }
    const syncBuf = new Uint8Array(prefixLen + strokeWire.byteLength);
    syncBuf[0] = YJS_SYNC_UPDATE;
    const nextPos = writeVarUint(strokeWire.byteLength, syncBuf, 1);
    syncBuf.set(strokeWire, nextPos);
    payload = syncBuf;
  }

  const out = new Uint8Array(TSCR_STREAM_HEADER_BYTES + payload.byteLength);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  out[0] = 0x54; // 'T'
  out[1] = 0x53; // 'S'
  out[2] = 0x43; // 'C'
  out[3] = 0x52; // 'R'
  out[4] = 1; // version
  out[5] = kind;
  out[6] = 0; // raw codec
  out[7] = 0; // flags
  out[8] = TSCR_STREAM_HEADER_BYTES;
  out[9] = 0;
  out[10] = 0;
  out[11] = 0;
  dv.setUint32(12, payload.byteLength, false);
  dv.setUint32(16, payload.byteLength, false);
  dv.setUint32(20, crc32IeeeSlice(payload, 0, payload.byteLength), false);
  out.set(payload, TSCR_STREAM_HEADER_BYTES);
  return out;
}

/**
 * 24바이트 `TSCR` 바이너리 봉투의 CRC-32를 검증하고 내부 스트로크 와이어(`TSHB` · `TSH1` · `TSHT`) 바이트를 추출한다.
 */
export function decodeTscrStrokeEnvelope(tscrBytes: Uint8Array): Uint8Array {
  if (
    tscrBytes.byteLength < TSCR_STREAM_HEADER_BYTES ||
    tscrBytes[0] !== 0x54 ||
    tscrBytes[1] !== 0x53 ||
    tscrBytes[2] !== 0x43 ||
    tscrBytes[3] !== 0x52
  ) {
    throw new Error("유효하지 않은 TSCR 바이너리 봉투 매직 헤더예요");
  }
  const dv = new DataView(tscrBytes.buffer, tscrBytes.byteOffset, tscrBytes.byteLength);
  if (tscrBytes[4] !== 1) throw new Error("지원하지 않는 TSCR 버전이에요");
  const kind = tscrBytes[5]!;
  if (tscrBytes[6] !== 0) throw new Error("지원하지 않는 TSCR 코덱이에요");
  const hdrU8 = tscrBytes[8]!;
  const hdrBe = dv.getUint16(8, false);
  if (hdrU8 !== TSCR_STREAM_HEADER_BYTES && hdrBe !== TSCR_STREAM_HEADER_BYTES) {
    throw new Error("TSCR 헤더 길이가 24바이트가 아니에요");
  }
  const storedLen = dv.getUint32(12, false);
  const decodedLen = dv.getUint32(16, false);
  const expectedCrc = dv.getUint32(20, false);
  if (
    storedLen === 0 ||
    storedLen !== decodedLen ||
    tscrBytes.byteLength !== TSCR_STREAM_HEADER_BYTES + storedLen
  ) {
    throw new Error("TSCR 페이로드 길이가 일치하지 않아요");
  }
  const payload = tscrBytes.subarray(TSCR_STREAM_HEADER_BYTES);
  if (crc32IeeeSlice(payload, 0, payload.byteLength) !== expectedCrc) {
    throw new Error("TSCR 바이너리 봉투 CRC-32 무결성 검증에 실패했어요");
  }
  if (kind === TSCR_KIND_UPDATE) {
    return payload;
  }
  if (kind === TSCR_KIND_SYNC_DIFF) {
    const [syncKind, pos1] = readVarUint(payload, 0);
    if (syncKind !== YJS_SYNC_UPDATE && syncKind !== YJS_SYNC_STEP_2) {
      throw new Error("지원하지 않는 TSCR SyncDiff 메시지 종류예요");
    }
    const [innerLen, pos2] = readVarUint(payload, pos1);
    if (pos2 + innerLen > payload.byteLength) {
      throw new Error("TSCR SyncDiff 내부 페이로드가 절단됐어요");
    }
    return payload.subarray(pos2, pos2 + innerLen);
  }
  throw new Error("지원하지 않는 TSCR 봉투 종류예요");
}

export type UnpackedTscrStrokePayload =
  | {
      readonly kind: "tshb";
      readonly flags: number;
      readonly items: readonly TshbStrokeBatchItem[];
    }
  | {
      readonly kind: "tsh1";
      readonly tsh1Bytes: Uint8Array;
    }
  | {
      readonly kind: "tsht";
      readonly tombstone: TshtStrokeTombstoneItem;
    };

/**
 * `TSCR` 봉투(또는 원시 스트로크 프레임)를 검증 후 `TSHB` · `TSH1` · `TSHT` 페이로드로 즉시 분류·디코딩한다.
 */
export function unpackTscrStrokeFrame(frameBytes: Uint8Array): UnpackedTscrStrokePayload {
  const inner =
    frameBytes.byteLength >= TSCR_STREAM_HEADER_BYTES &&
    frameBytes[0] === 0x54 &&
    frameBytes[1] === 0x53 &&
    frameBytes[2] === 0x43 &&
    frameBytes[3] === 0x52
      ? decodeTscrStrokeEnvelope(frameBytes)
      : frameBytes;

  if (
    inner.byteLength >= 16 &&
    inner[0] === 0x54 &&
    inner[1] === 0x53 &&
    inner[2] === 0x48 &&
    inner[3] === 0x42
  ) {
    const batch = decodeTshbStrokeBatch(inner);
    return { kind: "tshb", flags: batch.flags, items: batch.items };
  }
  if (
    inner.byteLength >= 36 &&
    inner[0] === 0x54 &&
    inner[1] === 0x53 &&
    inner[2] === 0x48 &&
    inner[3] === 0x54
  ) {
    return { kind: "tsht", tombstone: decodeTshtStrokeTombstone(inner) };
  }
  if (
    inner.byteLength >= 28 &&
    inner[0] === 0x54 &&
    inner[1] === 0x53 &&
    inner[2] === 0x48 &&
    inner[3] === 0x31
  ) {
    return { kind: "tsh1", tsh1Bytes: inner };
  }
  throw new Error("알 수 없는 스트로크 바이너리 매직 헤더예요");
}
