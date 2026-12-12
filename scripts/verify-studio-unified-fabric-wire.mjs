#!/usr/bin/env node
/**
 * Cross-language wire verification for `studio-unified-fabric` (`TSUF` 64-bit aligned framing).
 */

import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

const TSUF_MAGIC = 0x54535546;
const ALIGNMENT_BYTES = 8;
const HEADER_BYTES = 24;
const HEADER_CRC_PREFIX_BYTES = 20;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

function crc32Update(state, bytes, offset = 0, length = bytes.byteLength) {
  let crc = state >>> 0;
  const end = offset + length;
  for (let i = offset; i < end; i += 1) {
    crc = (crc >>> 8) ^ CRC32_TABLE[(crc ^ bytes[i]) & 0xff];
  }
  return crc >>> 0;
}

function crc32Ieee(bytes) {
  return (~crc32Update(0xffffffff, bytes)) >>> 0;
}

function paddedFrameLength(payloadLen) {
  const rem = payloadLen % ALIGNMENT_BYTES;
  const pad = rem === 0 ? 0 : ALIGNMENT_BYTES - rem;
  return HEADER_BYTES + payloadLen + pad;
}

function encodeTsufFrameInto(target, offset, lane, flags, streamIdBigInt, payload) {
  if (offset % ALIGNMENT_BYTES !== 0) {
    throw new Error(`UNALIGNED_ENCODE_OFFSET:${offset}`);
  }
  const totalBytes = paddedFrameLength(payload.byteLength);
  const view = new DataView(target.buffer, target.byteOffset + offset, totalBytes);
  view.setUint32(0, TSUF_MAGIC, false);
  view.setUint8(4, lane);
  view.setUint8(5, flags);
  view.setUint16(6, 0, false);
  view.setBigUint64(8, streamIdBigInt, false);
  view.setUint32(16, payload.byteLength, false);

  let crcState = crc32Update(0xffffffff, target, offset, HEADER_CRC_PREFIX_BYTES);
  crcState = crc32Update(crcState, payload, 0, payload.byteLength);
  const crc32 = (~crcState) >>> 0;
  view.setUint32(20, crc32, false);

  target.set(payload, offset + HEADER_BYTES);
  const padStart = offset + HEADER_BYTES + payload.byteLength;
  const frameEnd = offset + totalBytes;
  for (let p = padStart; p < frameEnd; p += 1) {
    target[p] = 0;
  }
  return totalBytes;
}

function decodeTsufFrameAt(slab, offset) {
  if (offset % ALIGNMENT_BYTES !== 0) {
    throw new Error("UNALIGNED_OFFSET");
  }
  if (offset + HEADER_BYTES > slab.byteLength) {
    throw new Error("TRUNCATED_HEADER");
  }
  const view = new DataView(slab.buffer, slab.byteOffset + offset);
  const magic = view.getUint32(0, false);
  if (magic !== TSUF_MAGIC) {
    throw new Error("INVALID_MAGIC");
  }
  const lane = view.getUint8(4);
  if (lane < 1 || lane > 5) {
    throw new Error("UNKNOWN_LANE");
  }
  const flags = view.getUint8(5);
  if ((flags & ~0x1f) !== 0) {
    throw new Error("UNSUPPORTED_FLAGS");
  }
  const reserved = view.getUint16(6, false);
  if (reserved !== 0) {
    throw new Error("NONZERO_RESERVED");
  }
  const streamId = view.getBigUint64(8, false);
  if (streamId === 0n) {
    throw new Error("ZERO_STREAM_ID");
  }
  const payloadLen = view.getUint32(16, false);
  const declaredCrc32 = view.getUint32(20, false);
  const totalBytes = paddedFrameLength(payloadLen);
  if (offset + totalBytes > slab.byteLength) {
    throw new Error("TRUNCATED_FRAME");
  }

  const payloadStart = offset + HEADER_BYTES;
  const payloadEnd = payloadStart + payloadLen;
  const frameEnd = offset + totalBytes;
  for (let p = payloadEnd; p < frameEnd; p += 1) {
    if (slab[p] !== 0) {
      throw new Error("NONZERO_PADDING");
    }
  }

  let crcState = crc32Update(0xffffffff, slab, offset, HEADER_CRC_PREFIX_BYTES);
  crcState = crc32Update(crcState, slab, payloadStart, payloadLen);
  const computedCrc32 = (~crcState) >>> 0;
  if (computedCrc32 !== declaredCrc32) {
    throw new Error("CRC32_MISMATCH");
  }

  return {
    lane,
    flags,
    streamId,
    payloadLen,
    crc32: declaredCrc32,
    payloadView: slab.subarray(payloadStart, payloadEnd),
    totalBytes,
  };
}

function main() {
  const canonicalCheck = crc32Ieee(new TextEncoder().encode("123456789"));
  assert.equal(canonicalCheck, 0xcbf43926, "IEEE 802.3 CRC32 must equal 0xCBF43926");

  const frameCount = 100_000;
  const samplePayloads = Array.from({ length: 16 }, (_, idx) => {
    const len = idx + 1;
    const buf = new Uint8Array(len);
    for (let b = 0; b < len; b += 1) {
      buf[b] = (idx * 37 + b * 13 + 7) & 0xff;
    }
    return buf;
  });

  let totalSlabBytes = 0;
  for (let i = 0; i < frameCount; i += 1) {
    totalSlabBytes += paddedFrameLength(samplePayloads[i & 15].byteLength);
  }
  assert.equal(totalSlabBytes % ALIGNMENT_BYTES, 0);

  const slab = new Uint8Array(new ArrayBuffer(totalSlabBytes));
  const t0 = performance.now();

  let writeCursor = 0;
  for (let i = 0; i < frameCount; i += 1) {
    const lane = (i % 5) + 1;
    const flags = i % 2 === 0 ? 0x04 | 0x08 : 0x01;
    const payload = samplePayloads[i & 15];
    writeCursor += encodeTsufFrameInto(slab, writeCursor, lane, flags, BigInt(i + 1), payload);
  }
  assert.equal(writeCursor, totalSlabBytes);

  let readCursor = 0;
  let decodedCount = 0;
  while (readCursor < totalSlabBytes) {
    const frame = decodeTsufFrameAt(slab, readCursor);
    assert.equal(frame.totalBytes % ALIGNMENT_BYTES, 0);
    assert.equal(frame.streamId, BigInt(decodedCount + 1));
    const expectedPayload = samplePayloads[decodedCount & 15];
    assert.equal(frame.payloadView.byteLength, expectedPayload.byteLength);
    assert.equal(frame.payloadView[0], expectedPayload[0]);
    readCursor += frame.totalBytes;
    decodedCount += 1;
  }
  const elapsedMs = performance.now() - t0;
  assert.equal(decodedCount, frameCount);

  const tamperBuf = new Uint8Array(new ArrayBuffer(32));
  encodeTsufFrameInto(tamperBuf, 0, 2, 0x04, 99n, new Uint8Array([1, 2, 3]));
  tamperBuf[31] = 0x7f;
  assert.throws(() => decodeTsufFrameAt(tamperBuf, 0), /NONZERO_PADDING/);

  tamperBuf[31] = 0x00;
  tamperBuf[HEADER_BYTES] ^= 0x01;
  assert.throws(() => decodeTsufFrameAt(tamperBuf, 0), /CRC32_MISMATCH/);

  const framesPerSec = Math.round((frameCount / elapsedMs) * 1000);
  console.log(
    JSON.stringify({
      suite: "verify-studio-unified-fabric-wire",
      status: "passed",
      crc32CanonicalHex: `0x${canonicalCheck.toString(16)}`,
      framesVerified: decodedCount,
      totalAlignedSlabBytes: totalSlabBytes,
      elapsedMs: Number(elapsedMs.toFixed(2)),
      framesPerSec,
      failClosedChecks: ["NONZERO_PADDING", "CRC32_MISMATCH"],
    }),
  );
}

main();
