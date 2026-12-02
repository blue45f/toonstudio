/**
 * 순수 Node Buffer 기반 이미지 헤더 파서 (PNG / JPEG / WebP).
 *
 * 외부 네이티브 의존성 없이 실제 파일 바이트에서 포맷과 가로·세로(px) 치수를 읽어낸다.
 * 헤더가 손상됐거나 지원하지 않는 형식이면 null 또는 명시적 오류 정보를 반환한다.
 */

import { openSync, readSync, closeSync, statSync } from "node:fs";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const HEADER_READ_LIMIT_BYTES = 65_536;

/**
 * PNG IHDR 청크에서 가로·세로(px)를 추출한다.
 * @param {Buffer} buffer
 */
function parsePngHeader(buffer) {
  if (buffer.length < 24) return null;
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  const chunkType = buffer.toString("ascii", 12, 16);
  if (chunkType !== "IHDR") return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width === 0 || height === 0) return null;
  return { format: "png", width, height };
}

/**
 * JPEG SOF 마커를 순회해 가로·세로(px)를 추출한다.
 * @param {Buffer} buffer
 */
function parseJpegHeader(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= buffer.length) break;
    const marker = buffer[offset];
    offset += 1;

    // Standalone markers (RST0-RST7, SOI, EOI, TEM) have no length payload.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      if (marker === 0xd9) break;
      continue;
    }
    if (offset + 1 >= buffer.length) break;
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2) return null;

    const isSofMarker =
      (marker >= 0xc0 && marker <= 0xc3)
      || (marker >= 0xc5 && marker <= 0xc7)
      || (marker >= 0xc9 && marker <= 0xcb)
      || (marker >= 0xcd && marker <= 0xcf);

    if (isSofMarker) {
      if (offset + 7 > buffer.length) return null;
      const height = buffer.readUInt16BE(offset + 3);
      const width = buffer.readUInt16BE(offset + 5);
      if (width === 0 || height === 0) return null;
      return { format: "jpg", width, height };
    }

    offset += segmentLength;
  }
  return null;
}

/**
 * WebP RIFF 컨테이너(VP8 / VP8L / VP8X)에서 가로·세로(px)를 추출한다.
 * @param {Buffer} buffer
 */
function parseWebpHeader(buffer) {
  if (buffer.length < 30) return null;
  if (buffer.toString("ascii", 0, 4) !== "RIFF") return null;
  if (buffer.toString("ascii", 8, 12) !== "WEBP") return null;

  const chunkFourCc = buffer.toString("ascii", 12, 16);

  if (chunkFourCc === "VP8X") {
    const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
    const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
    return width > 0 && height > 0 ? { format: "webp", width, height } : null;
  }

  if (chunkFourCc === "VP8L") {
    if (buffer[20] !== 0x2f) return null;
    const bits = buffer.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { format: "webp", width, height } : null;
  }

  if (chunkFourCc === "VP8 ") {
    if (buffer[23] !== 0x9d || buffer[24] !== 0x01 || buffer[25] !== 0x2a) return null;
    const width = buffer.readUInt16LE(26) & 0x3fff;
    const height = buffer.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { format: "webp", width, height } : null;
  }

  return null;
}

/**
 * 버퍼에서 PNG/JPEG/WebP 이미지 헤더 메타데이터를 추출한다.
 * @param {Buffer} buffer
 * @returns {{ format: "png" | "jpg" | "webp"; width: number; height: number } | null}
 */
export function parseImageDimensionsFromBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  return parsePngHeader(buffer) ?? parseJpegHeader(buffer) ?? parseWebpHeader(buffer);
}

/**
 * 파일 앞부분(최대 64 KiB)을 읽어 실제 이미지 치수와 파일 바이트 크기를 반환한다.
 * @param {string} filePath
 */
export function inspectImageFileHeader(filePath) {
  const stats = statSync(filePath);
  const readSize = Math.min(stats.size, HEADER_READ_LIMIT_BYTES);
  const buffer = Buffer.allocUnsafe(readSize);
  const fd = openSync(filePath, "r");
  let bytesRead;
  try {
    bytesRead = readSync(fd, buffer, 0, readSize, 0);
  } finally {
    closeSync(fd);
  }
  const parsed = parseImageDimensionsFromBuffer(buffer.subarray(0, bytesRead));
  if (!parsed) {
    return {
      ok: false,
      bytes: stats.size,
      error: "PNG, JPEG, WebP 이미지 헤더를 읽지 못했습니다.",
    };
  }
  return {
    ok: true,
    format: parsed.format,
    width: parsed.width,
    height: parsed.height,
    bytes: stats.size,
  };
}
