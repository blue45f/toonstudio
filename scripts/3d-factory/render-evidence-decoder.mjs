import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crc32, inflateSync } from "node:zlib";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PIXELS = 16_777_216;
const CACHE = new Map();

function requireValue(condition) {
  if (!condition) throw new Error("완전한 PNG/JPEG 렌더 파일과 유효한 이미지 치수가 필요합니다.");
}

function checkDimensions(info) {
  requireValue(Number.isSafeInteger(info.width) && Number.isSafeInteger(info.height)
    && info.width > 0 && info.height > 0 && info.width <= 8192 && info.height <= 8192 && info.width * info.height <= MAX_PIXELS);
}

function validatePngPixels(dimensions, header, chunks, paletteEntries) {
  checkDimensions(dimensions);
  const [depth, color, compression, filter, interlace] = header;
  const allowedDepths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
  requireValue(allowedDepths[color]?.includes(depth) && compression === 0 && filter === 0 && [0, 1].includes(interlace));
  if (color === 3) requireValue(paletteEntries > 0 && paletteEntries <= 2 ** depth);
  const bits = depth * ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[color]);
  const passes = interlace === 0 ? [[0, 0, 1, 1]] : [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]];
  const rows = passes.flatMap(([x, y, dx, dy]) => {
    const width = Math.max(0, Math.ceil((dimensions.width - x) / dx)), height = Math.max(0, Math.ceil((dimensions.height - y) / dy));
    return width === 0 || height === 0 ? [] : [{ bytes: Math.ceil(width * bits / 8) + 1, height }];
  });
  const expected = rows.reduce((sum, row) => sum + row.bytes * row.height, 0);
  try {
    const compressed = Buffer.concat(chunks);
    const inflated = inflateSync(compressed, { info: true, maxOutputLength: expected + 1 });
    requireValue(inflated.buffer.length === expected && inflated.engine.bytesWritten === compressed.length);
    let offset = 0;
    for (const row of rows) for (let line = 0; line < row.height; line += 1) {
      requireValue(inflated.buffer[offset] <= 4); offset += row.bytes;
    }
  } catch { throw new Error("PNG 전체 픽셀 디코딩에 필요한 압축 스트림이 불완전합니다."); }
}

function pngEnvelope(bytes) {
  let offset = 8, dimensions = null, header = null, ended = false, paletteEntries = 0;
  const chunks = [];
  while (offset < bytes.length) {
    requireValue(offset + 12 <= bytes.length);
    const length = bytes.readUInt32BE(offset), end = offset + length + 12;
    requireValue(end <= bytes.length);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    requireValue(crc32(bytes.subarray(offset + 4, end - 4)) === bytes.readUInt32BE(end - 4));
    if (offset === 8) requireValue(type === "IHDR");
    if (type === "IHDR") {
      requireValue(dimensions === null && offset === 8 && length === 13);
      dimensions = { width: bytes.readUInt32BE(offset + 8), height: bytes.readUInt32BE(offset + 12) };
      header = [...bytes.subarray(offset + 16, offset + 21)];
    }
    if (type === "PLTE") { requireValue(length > 0 && length <= 768 && length % 3 === 0); paletteEntries = length / 3; }
    if (type === "IDAT") chunks.push(bytes.subarray(offset + 8, end - 4));
    if (type === "IEND") { requireValue(length === 0 && end === bytes.length); ended = true; }
    offset = end;
  }
  requireValue(dimensions && chunks.length > 0 && ended);
  validatePngPixels(dimensions, header, chunks, paletteEntries);
  return { format: "image/png", ...dimensions };
}

function jpegEnvelope(bytes) {
  requireValue(bytes.length >= 4 && bytes.readUInt16BE(bytes.length - 2) === 0xffd9);
  let offset = 2, dimensions = null, scanned = false, ended = false;
  let componentIds = new Set();
  while (offset < bytes.length) {
    requireValue(bytes[offset++] === 255);
    while (bytes[offset] === 255) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xd9) { requireValue(offset === bytes.length); ended = true; break; }
    requireValue(marker !== 0xd8 && marker !== 0 && marker !== undefined && offset + 2 <= bytes.length);
    const length = bytes.readUInt16BE(offset), end = offset + length;
    requireValue(length >= 2 && end <= bytes.length);
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) {
      requireValue([0xc0, 0xc1, 0xc2].includes(marker) && length >= 8 && dimensions === null);
      dimensions = { height: bytes.readUInt16BE(offset + 3), width: bytes.readUInt16BE(offset + 5) };
      checkDimensions(dimensions);
      const count = bytes[offset + 7], sampling = [];
      requireValue(bytes[offset + 2] === 8 && [1, 3, 4].includes(count) && length === 8 + count * 3);
      componentIds = new Set();
      for (let component = 0; component < count; component += 1) {
        const start = offset + 8 + component * 3, id = bytes[start], h = bytes[start + 1] >> 4, v = bytes[start + 1] & 15;
        requireValue(!componentIds.has(id) && h >= 1 && h <= 4 && v >= 1 && v <= 4 && bytes[start + 2] <= 3);
        componentIds.add(id); sampling.push({ h, v });
      }
      requireValue(sampling.reduce((sum, entry) => sum + entry.h * entry.v, 0) <= 10);
      const maxH = Math.max(...sampling.map((entry) => entry.h)), maxV = Math.max(...sampling.map((entry) => entry.v));
      const columns = Math.ceil(dimensions.width / 8 / maxH), rows = Math.ceil(dimensions.height / 8 / maxV);
      const coefficientBytes = sampling.reduce((sum, entry) => sum + 128 * rows * entry.v * (columns * entry.h + 1), 0);
      requireValue(coefficientBytes + dimensions.width * dimensions.height * (count + 4) <= 256 * 1024 * 1024);
    }
    if (marker === 0xda) {
      const count = bytes[offset + 2], selected = new Set();
      requireValue(dimensions && count > 0 && count <= componentIds.size && length === 6 + count * 2);
      for (let component = 0; component < count; component += 1) {
        const start = offset + 3 + component * 2, id = bytes[start], table = bytes[start + 1];
        requireValue(componentIds.has(id) && !selected.has(id) && (table >> 4) <= 3 && (table & 15) <= 3);
        selected.add(id);
      }
    }
    offset = end;
    if (marker === 0xda) {
      scanned = true;
      while (offset < bytes.length) {
        if (bytes[offset] !== 255) { offset += 1; continue; }
        let next = offset + 1;
        while (bytes[next] === 255) next += 1;
        if (bytes[next] === 0 || (bytes[next] >= 0xd0 && bytes[next] <= 0xd7)) { offset = next + 1; continue; }
        break;
      }
    }
  }
  requireValue(dimensions && scanned && ended);
  return { format: "image/jpeg", ...dimensions };
}

function envelope(bytes) {
  requireValue(Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 33_554_432);
  let info;
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(PNG_SIGNATURE)) info = pngEnvelope(bytes);
  else if (bytes.length >= 2 && bytes.readUInt16BE(0) === 0xffd8) info = jpegEnvelope(bytes);
  else requireValue(false);
  checkDimensions(info);
  return info;
}

/** 기존 이미지 디코더로 실제 픽셀을 읽으며 CLI/배치 계획의 동기 API는 유지한다. */
export function inspectRenderEvidence(bytes) {
  const expected = envelope(bytes);
  const hash = crypto.createHash("sha256").update(bytes).digest("hex");
  if (CACHE.has(hash)) return CACHE.get(hash);
  const result = spawnSync(process.execPath, [SCRIPT_PATH], { input: bytes, maxBuffer: 8192, timeout: 20_000, windowsHide: true });
  if (result.error || result.status !== 0) throw new Error("렌더 전체 픽셀 디코딩에 실패했습니다. 파일을 확인하고 프로젝트 이미지 디코더 의존성을 준비하세요.");
  let decoded;
  try { decoded = JSON.parse(result.stdout.toString("utf8")); }
  catch { throw new Error("렌더 디코딩 결과를 확인할 수 없습니다."); }
  requireValue(decoded.width === expected.width && decoded.height === expected.height && decoded.format === expected.format && decoded.decoded === true);
  const record = Object.freeze({ ...expected, decoded: true, decoder: expected.format === "image/png" ? "canvaskit-wasm" : "pdfjs-jpeg" });
  if (CACHE.size >= 128) CACHE.clear();
  CACHE.set(hash, record);
  return record;
}

async function decodePixels(bytes) {
  const info = envelope(bytes);
  const require = createRequire(import.meta.url);
  if (info.format === "image/jpeg") {
    const { JpegImage, setVerbosityLevel, VerbosityLevel } = await import(pathToFileURL(require.resolve("pdfjs-dist/image_decoders/pdf.image_decoders.mjs")).href);
    setVerbosityLevel(VerbosityLevel.WARNINGS);
    const originalWarn = console.warn;
    // 이 독립 프로세스에서는 잘린 scan 복구 경고도 실패다. 원문 경고는 기록하지 않는다.
    console.warn = () => { throw new Error("JPEG 복구 경고가 발생했습니다."); };
    try {
      const image = new JpegImage(); image.parse(bytes);
      requireValue(image.width === info.width && image.height === info.height);
      const pixels = image.getData({ width: info.width, height: info.height, forceRGBA: true });
      requireValue(pixels.length === info.width * info.height * 4);
      return { ...info, decoded: true };
    } finally { console.warn = originalWarn; }
  }
  const CanvasKit = await require("canvaskit-wasm")({ locateFile: (file) => require.resolve(`canvaskit-wasm/bin/${file}`) });
  const image = CanvasKit.MakeImageFromEncoded(bytes);
  requireValue(image);
  try {
    requireValue(image.width() === info.width && image.height() === info.height);
    const pixels = image.readPixels(0, 0, { width: info.width, height: info.height, colorType: CanvasKit.ColorType.RGBA_8888, alphaType: CanvasKit.AlphaType.Unpremul, colorSpace: CanvasKit.ColorSpace.SRGB });
    requireValue(pixels && pixels.length === info.width * info.height * 4);
    return { ...info, decoded: true };
  } finally { image.delete(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH) {
  try { process.stdout.write(JSON.stringify(await decodePixels(fs.readFileSync(0)))); }
  catch { process.stderr.write("렌더 이미지 구조 또는 전체 픽셀을 검증하지 못했습니다.\n"); process.exitCode = 1; }
}
