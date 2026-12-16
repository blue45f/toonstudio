/**
 * Codec Worker Processor: bounded CRDT binary update framing/verification
 * aligned with STUDIO_CRDT_LOCAL_WIRE_BRAND and fast tile chunk run-length compression.
 */

import {
  STUDIO_CRDT_LOCAL_WIRE_BRAND,
  STUDIO_CRDT_PROTOCOL_VERSION,
  STUDIO_CRDT_SYNC_MAX_BYTES,
} from "../../live/studio-crdt-protocol";

const PACKET_MAGIC = 0x54534338 as const; // "TSC8"
const HEADER_FIXED_BYTES = 20 as const;
const MAX_ID_UTF8_BYTES = 256 as const;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export interface CrdtBinaryFrameInput {
  readonly workId: string;
  readonly pageId: string;
  readonly sequence: number;
  readonly payload: Uint8Array;
}

export interface DecodedCrdtBinaryFrame extends CrdtBinaryFrameInput {
  readonly protocolVersion: number;
  readonly wireBrand: string;
  readonly checksumFnv1a: number;
}

function fnv1a32(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    hash ^= bytes[i] ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export function encodeCrdtBinaryFrame(input: CrdtBinaryFrameInput): Uint8Array {
  if (!input.workId || !input.pageId) {
    throw new RangeError("workId and pageId must be non-empty");
  }
  if (!Number.isInteger(input.sequence) || input.sequence < 0) {
    throw new RangeError(`sequence must be a non-negative integer, received ${input.sequence}`);
  }
  if (input.payload.byteLength > STUDIO_CRDT_SYNC_MAX_BYTES) {
    throw new RangeError(`CRDT payload exceeds max ${STUDIO_CRDT_SYNC_MAX_BYTES} bytes`);
  }

  const brandBytes = encoder.encode(STUDIO_CRDT_LOCAL_WIRE_BRAND);
  const workBytes = encoder.encode(input.workId);
  const pageBytes = encoder.encode(input.pageId);
  if (workBytes.byteLength > MAX_ID_UTF8_BYTES || pageBytes.byteLength > MAX_ID_UTF8_BYTES) {
    throw new RangeError("CRDT identifier exceeds UTF-8 maximum length");
  }

  const totalBytes = HEADER_FIXED_BYTES + brandBytes.byteLength + workBytes.byteLength + pageBytes.byteLength + input.payload.byteLength;
  const out = new Uint8Array(totalBytes);
  const view = new DataView(out.buffer);
  const checksum = fnv1a32(input.payload);

  view.setUint32(0, PACKET_MAGIC, true);
  view.setUint16(4, STUDIO_CRDT_PROTOCOL_VERSION, true);
  view.setUint16(6, brandBytes.byteLength, true);
  view.setUint16(8, workBytes.byteLength, true);
  view.setUint16(10, pageBytes.byteLength, true);
  view.setUint32(12, input.sequence >>> 0, true);
  view.setUint32(16, checksum, true);

  let cursor = HEADER_FIXED_BYTES;
  out.set(brandBytes, cursor);
  cursor += brandBytes.byteLength;
  out.set(workBytes, cursor);
  cursor += workBytes.byteLength;
  out.set(pageBytes, cursor);
  cursor += pageBytes.byteLength;
  out.set(input.payload, cursor);
  return out;
}

export function decodeCrdtBinaryFrame(frameBytes: Uint8Array): DecodedCrdtBinaryFrame {
  if (frameBytes.byteLength < HEADER_FIXED_BYTES) {
    throw new Error("Malformed CRDT binary packet: truncated header");
  }
  const view = new DataView(frameBytes.buffer, frameBytes.byteOffset, frameBytes.byteLength);
  const magic = view.getUint32(0, true) >>> 0;
  if (magic !== PACKET_MAGIC) {
    throw new Error("Malformed CRDT binary packet: invalid magic signature");
  }
  const protocolVersion = view.getUint16(4, true);
  if (protocolVersion !== STUDIO_CRDT_PROTOCOL_VERSION) {
    throw new Error(`Unsupported CRDT protocol version: ${protocolVersion}`);
  }
  const brandLen = view.getUint16(6, true);
  const workLen = view.getUint16(8, true);
  const pageLen = view.getUint16(10, true);
  const sequence = view.getUint32(12, true) >>> 0;
  const expectedChecksum = view.getUint32(16, true) >>> 0;

  if (workLen === 0 || pageLen === 0 || workLen > MAX_ID_UTF8_BYTES || pageLen > MAX_ID_UTF8_BYTES) {
    throw new Error("Malformed CRDT binary packet: invalid metadata string bounds");
  }
  const metadataEnd = HEADER_FIXED_BYTES + brandLen + workLen + pageLen;
  if (metadataEnd > frameBytes.byteLength) {
    throw new Error("Malformed CRDT binary packet: truncated metadata section");
  }

  let cursor = HEADER_FIXED_BYTES;
  const wireBrand = decoder.decode(frameBytes.subarray(cursor, cursor + brandLen));
  cursor += brandLen;
  if (wireBrand !== STUDIO_CRDT_LOCAL_WIRE_BRAND) {
    throw new Error(`CRDT wire brand mismatch: ${wireBrand}`);
  }
  const workId = decoder.decode(frameBytes.subarray(cursor, cursor + workLen));
  cursor += workLen;
  const pageId = decoder.decode(frameBytes.subarray(cursor, cursor + pageLen));
  cursor += pageLen;

  const payload = frameBytes.slice(cursor);
  if (payload.byteLength > STUDIO_CRDT_SYNC_MAX_BYTES) {
    throw new Error("Malformed CRDT binary packet: payload exceeds limit");
  }
  const actualChecksum = fnv1a32(payload);
  if (actualChecksum !== expectedChecksum) {
    throw new Error("Corrupted CRDT binary packet: FNV-1a checksum mismatch");
  }
  return {
    protocolVersion,
    wireBrand,
    workId,
    pageId,
    sequence,
    payload,
    checksumFnv1a: actualChecksum,
  };
}

export function compressRgbaTileChunk(rgba: Uint8Array): Uint8Array {
  if (rgba.byteLength % 4 !== 0) {
    throw new RangeError("RGBA chunk byteLength must be divisible by 4");
  }
  const pixelCount = rgba.byteLength / 4;
  const out: number[] = [];
  let i = 0;
  while (i < pixelCount) {
    const off = i * 4;
    const r = rgba[off] ?? 0;
    const g = rgba[off + 1] ?? 0;
    const b = rgba[off + 2] ?? 0;
    const a = rgba[off + 3] ?? 0;
    let run = 1;
    while (i + run < pixelCount && run < 255) {
      const next = (i + run) * 4;
      if (rgba[next] !== r || rgba[next + 1] !== g || rgba[next + 2] !== b || rgba[next + 3] !== a) break;
      run += 1;
    }
    out.push(run, r, g, b, a);
    i += run;
  }
  return Uint8Array.from(out);
}

export function decompressRgbaTileChunk(compressed: Uint8Array, expectedBytes: number): Uint8Array {
  if (compressed.byteLength % 5 !== 0) {
    throw new Error("Malformed compressed RGBA tile chunk");
  }
  const out = new Uint8Array(expectedBytes);
  let cursor = 0;
  for (let i = 0; i < compressed.byteLength; i += 5) {
    const run = compressed[i] ?? 0;
    if (run === 0 || cursor + run * 4 > expectedBytes) {
      throw new Error("Compressed RGBA tile chunk overflows target dimensions");
    }
    const r = compressed[i + 1] ?? 0;
    const g = compressed[i + 2] ?? 0;
    const b = compressed[i + 3] ?? 0;
    const a = compressed[i + 4] ?? 0;
    for (let k = 0; k < run; k += 1) {
      out[cursor] = r;
      out[cursor + 1] = g;
      out[cursor + 2] = b;
      out[cursor + 3] = a;
      cursor += 4;
    }
  }
  if (cursor !== expectedBytes) {
    throw new Error("Compressed RGBA tile chunk decoded fewer bytes than expected");
  }
  return out;
}
