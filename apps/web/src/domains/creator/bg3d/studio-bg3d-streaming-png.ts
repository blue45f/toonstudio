/** Bounded PNG scanline encoder. Native zlib stream; never allocates a full image/canvas. */

const IS_LITTLE_ENDIAN = new Uint8Array(new Uint32Array([0x01020304]).buffer)[0] === 0x04;
const [CRC_T0, CRC_T1, CRC_T2, CRC_T3] = [
  new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256),
] as const;

for (let i = 0; i < 256; i++) {
  let c = i;
  for (let bit = 0; bit < 8; bit++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_T0[i] = c >>> 0;
}
for (let i = 0; i < 256; i++) {
  const c0 = CRC_T0[i]!;
  const c1 = (c0 >>> 8) ^ CRC_T0[c0 & 0xff]!;
  const c2 = (c1 >>> 8) ^ CRC_T0[c1 & 0xff]!;
  const c3 = (c2 >>> 8) ^ CRC_T0[c2 & 0xff]!;
  CRC_T1[i] = c1 >>> 0;
  CRC_T2[i] = c2 >>> 0;
  CRC_T3[i] = c3 >>> 0;
}

/** 4×256 테이블 기반 Slice-by-4 IEEE CRC32 (4바이트 정렬 본문 + 0..3바이트 꼬리). */
export function computePngCrc32Slice4(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let offset = Math.max(0, Math.min(start, bytes.length));
  const limit = Math.max(offset, Math.min(end, bytes.length));
  let crc = 0xffffffff;

  if (IS_LITTLE_ENDIAN && limit - offset >= 8) {
    while (offset < limit && ((bytes.byteOffset + offset) & 3) !== 0) {
      crc = CRC_T0[(crc ^ bytes[offset++]!) & 0xff]! ^ (crc >>> 8);
    }
    const wordCount = (limit - offset) >>> 2;
    if (wordCount > 0) {
      const words = new Uint32Array(bytes.buffer, bytes.byteOffset + offset, wordCount);
      for (let w = 0; w < wordCount; w++) {
        crc ^= words[w]!;
        crc = CRC_T3[crc & 0xff]! ^ CRC_T2[(crc >>> 8) & 0xff]! ^ CRC_T1[(crc >>> 16) & 0xff]! ^ CRC_T0[crc >>> 24]!;
      }
      offset += wordCount << 2;
    }
  } else {
    const fastLimit = limit - 3;
    while (offset < fastLimit) {
      crc ^= bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24);
      crc = CRC_T3[crc & 0xff]! ^ CRC_T2[(crc >>> 8) & 0xff]! ^ CRC_T1[(crc >>> 16) & 0xff]! ^ CRC_T0[crc >>> 24]!;
      offset += 4;
    }
  }

  while (offset < limit) crc = CRC_T0[(crc ^ bytes[offset++]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** PNG Sub 필터(filterType=1)를 첫 픽셀 호이스팅 + 무분기 4채널 언롤로 인코딩한다. */
export function encodePngSubFilterScanlines(
  rgba: Uint8Array | Uint8ClampedArray,
  width: number,
  rowOffset: number,
  rowCount: number,
): Uint8Array<ArrayBuffer> {
  const stride = width * 4;
  const scanlineStride = stride + 1;
  const scanlines = new Uint8Array(scanlineStride * rowCount);
  for (let row = 0; row < rowCount; row++) {
    const srcStart = (rowOffset + row) * stride;
    const dstStart = row * scanlineStride;
    scanlines[dstStart] = 1; // PNG Sub filter.
    let prevR = rgba[srcStart]!;
    let prevG = rgba[srcStart + 1]!;
    let prevB = rgba[srcStart + 2]!;
    let prevA = rgba[srcStart + 3]!;
    scanlines[dstStart + 1] = prevR;
    scanlines[dstStart + 2] = prevG;
    scanlines[dstStart + 3] = prevB;
    scanlines[dstStart + 4] = prevA;
    let srcPos = srcStart + 4;
    const srcEnd = srcStart + stride;
    let dstPos = dstStart + 5;
    while (srcPos < srcEnd) {
      const r = rgba[srcPos]!;
      const g = rgba[srcPos + 1]!;
      const b = rgba[srcPos + 2]!;
      const a = rgba[srcPos + 3]!;
      scanlines[dstPos] = (r - prevR) & 255;
      scanlines[dstPos + 1] = (g - prevG) & 255;
      scanlines[dstPos + 2] = (b - prevB) & 255;
      scanlines[dstPos + 3] = (a - prevA) & 255;
      prevR = r; prevG = g; prevB = b; prevA = a;
      srcPos += 4;
      dstPos += 4;
    }
  }
  return scanlines;
}

function chunk(type: string, payload: Uint8Array): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(payload.length + 12);
  const view = new DataView(result.buffer);
  view.setUint32(0, payload.length);
  result[4] = type.charCodeAt(0); result[5] = type.charCodeAt(1);
  result[6] = type.charCodeAt(2); result[7] = type.charCodeAt(3);
  result.set(payload, 8);
  view.setUint32(result.length - 4, computePngCrc32Slice4(result, 4, result.length - 4));
  return result;
}

export class StudioBg3dStreamingPng {
  private readonly writer: WritableStreamDefaultWriter<BufferSource>;
  private readonly reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>;
  private readonly reading: Promise<void>;
  private chunks: Uint8Array<ArrayBuffer>[] = [];
  private bytes = 0;
  private rows = 0;
  private closed = false;
  private failure: unknown;
  constructor(
    readonly width: number,
    readonly height: number,
    private readonly maxBytes = 24 * 1024 * 1024,
  ) {
    if (
      !Number.isSafeInteger(width) || width < 1 || width > 4096 ||
      !Number.isSafeInteger(height) || height < 1 || height > 4096 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 128
    ) {
      throw new RangeError("Invalid PNG output budget.");
    }
    if (typeof CompressionStream !== "function") {
      throw new Error("Streaming PNG compression is unavailable.");
    }
    const stream = new CompressionStream("deflate");
    this.writer = stream.writable.getWriter();
    this.reader = stream.readable.getReader();
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    header[8] = 8;
    header[9] = 6;
    this.add(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
    this.add(chunk("IHDR", header));
    this.add(chunk("sRGB", new Uint8Array([0])));
    const reader = this.reader;
    this.reading = (async () => {
      while (true) {
        const value = await reader.read();
        if (value.done) break;
        if (value.value.length) this.add(chunk("IDAT", value.value));
      }
    })().catch((error: unknown) => {
      this.failure = error;
      void this.writer.abort(error).catch(() => {});
    });
  }
  private add(value: Uint8Array<ArrayBuffer>): void {
    if (this.bytes + value.length > this.maxBytes) {
      throw new RangeError("Compressed PNG exceeds its output budget.");
    }
    this.bytes += value.length;
    this.chunks.push(value);
  }
  async appendRows(rgba: Uint8Array | Uint8ClampedArray, count: number): Promise<void> {
    if (this.closed || this.failure) {
      throw this.failure ?? new Error("PNG encoder is closed.");
    }
    if (
      !Number.isSafeInteger(count) || count < 1 ||
      this.rows + count > this.height || rgba.length !== this.width * count * 4
    ) {
      throw new RangeError("Invalid PNG row band.");
    }
    // Bounded write chunks give compression real backpressure without holding the full frame.
    for (let y = 0; y < count; y += 32) {
      const rows = Math.min(32, count - y);
      await this.writer.write(encodePngSubFilterScanlines(rgba, this.width, y, rows));
      if (this.failure) throw this.failure;
    }
    this.rows += count;
  }
  async finish(): Promise<Blob> {
    if (this.closed || this.rows !== this.height) {
      throw new Error("PNG rows are incomplete or encoder is closed.");
    }
    this.closed = true;
    await this.writer.close();
    await this.reading;
    if (this.failure) throw this.failure;
    this.add(chunk("IEND", new Uint8Array()));
    const png = new Blob(this.chunks, { type: "image/png" });
    this.chunks = [];
    return png;
  }
  async abort(): Promise<void> {
    this.closed = true;
    await Promise.allSettled([this.writer.abort(), this.reader.cancel()]);
    await this.reading;
    this.chunks = [];
  }
}
