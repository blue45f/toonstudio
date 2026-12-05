/**
 * Radiance RGBE (.hdr) 읽기·쓰기.
 * 8비트 그림은 공유 지수로 넣고, 1을 넘는 값은 화면용으로 눌러 담는다.
 */

const MAGIC_RADIANCE = [0x23, 0x3f, 0x52, 0x41, 0x44, 0x49, 0x41, 0x4e, 0x43, 0x45];
const MAGIC_RGBE = [0x23, 0x3f, 0x52, 0x47, 0x42, 0x45];

export class StudioRadianceRgbeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StudioRadianceRgbeError";
  }
}

export interface StudioRadianceBitmap {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}

function fail(message: string): never {
  throw new StudioRadianceRgbeError(message);
}

function startsWith(bytes: Uint8Array, magic: readonly number[]): boolean {
  if (bytes.length < magic.length) return false;
  return magic.every((value, index) => bytes[index] === value);
}

export function sniffStudioRadianceRgbe(bytes: Uint8Array): boolean {
  return startsWith(bytes, MAGIC_RADIANCE) || startsWith(bytes, MAGIC_RGBE);
}

function readAsciiLine(bytes: Uint8Array, offset: number): { line: string; next: number } {
  let end = offset;
  while (end < bytes.length && bytes[end] !== 0x0a) end += 1;
  if (end >= bytes.length) fail("Radiance 헤더가 줄바꿈 없이 끝났어요.");
  const line = new TextDecoder("ascii").decode(bytes.subarray(offset, end)).replace(/\r$/u, "");
  return { line, next: end + 1 };
}

function parseResolution(line: string): { width: number; height: number } | null {
  const match = /^([+-])Y\s+(\d+)\s+([+-])X\s+(\d+)$/u.exec(line.trim());
  if (!match) return null;
  if (match[1] !== "-" || match[3] !== "+") {
    fail("Radiance 해상도 줄은 -Y 높이 +X 너비 형식만 받아요.");
  }
  const height = Number(match[2]);
  const width = Number(match[4]);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    fail("Radiance 해상도가 올바르지 않아요.");
  }
  return { width, height };
}

function readHeader(bytes: Uint8Array): { width: number; height: number; offset: number } {
  if (!sniffStudioRadianceRgbe(bytes)) fail("Radiance 파일 머리말을 찾지 못했어요.");
  let offset = 0;
  let resolution: { width: number; height: number } | null = null;
  let blankSeen = false;
  while (offset < bytes.length && !resolution) {
    const next = readAsciiLine(bytes, offset);
    offset = next.next;
    if (next.line.length === 0) {
      blankSeen = true;
      continue;
    }
    if (blankSeen) resolution = parseResolution(next.line);
  }
  if (!resolution) fail("Radiance 해상도 줄을 찾지 못했어요.");
  return { ...resolution, offset };
}

function rgbeToByte(red: number, green: number, blue: number, exponent: number): [number, number, number] {
  if (exponent === 0) return [0, 0, 0];
  const scale = 2 ** (exponent - 136);
  return [red, green, blue].map((channel) => {
    const value = channel * scale;
    if (!Number.isFinite(value) || value <= 0) return 0;
    const shown = value <= 1 ? value : value / (1 + value);
    return Math.min(255, Math.round(shown * 255));
  }) as [number, number, number];
}

function isNewRle(bytes: Uint8Array, offset: number, width: number): boolean {
  return width >= 8 && width < 0x8000
    && offset + 4 <= bytes.length
    && bytes[offset] === 2
    && bytes[offset + 1] === 2
    && bytes[offset + 2] === (width >> 8)
    && bytes[offset + 3] === (width & 0xff);
}

function readRleChannel(bytes: Uint8Array, offset: number, width: number): { values: Uint8Array; offset: number } {
  const values = new Uint8Array(width);
  let filled = 0;
  let cursor = offset;
  while (filled < width) {
    if (cursor >= bytes.length) fail("Radiance 줄 압축이 잘렸어요.");
    const count = bytes[cursor]!;
    cursor += 1;
    if (count === 0) fail("Radiance 줄 압축의 길이가 0이에요.");
    if (count > 128) {
      const run = count - 128;
      if (cursor >= bytes.length || filled + run > width) fail("Radiance 반복 구간이 줄을 넘어요.");
      values.fill(bytes[cursor]!, filled, filled + run);
      cursor += 1;
      filled += run;
    } else {
      if (cursor + count > bytes.length || filled + count > width) fail("Radiance 그대로 둔 구간이 줄을 넘어요.");
      values.set(bytes.subarray(cursor, cursor + count), filled);
      cursor += count;
      filled += count;
    }
  }
  return { values, offset: cursor };
}

function readScanline(bytes: Uint8Array, offset: number, width: number): { pixels: Uint8Array; offset: number } {
  const pixels = new Uint8Array(width * 4);
  if (isNewRle(bytes, offset, width)) {
    let cursor = offset + 4;
    const channels: Uint8Array[] = [];
    for (let channel = 0; channel < 4; channel += 1) {
      const read = readRleChannel(bytes, cursor, width);
      channels.push(read.values);
      cursor = read.offset;
    }
    for (let x = 0; x < width; x += 1) {
      const index = x * 4;
      pixels[index] = channels[0]![x]!;
      pixels[index + 1] = channels[1]![x]!;
      pixels[index + 2] = channels[2]![x]!;
      pixels[index + 3] = channels[3]![x]!;
    }
    return { pixels, offset: cursor };
  }
  const byteCount = width * 4;
  if (offset + byteCount > bytes.length) fail("Radiance 픽셀이 파일보다 길어요.");
  pixels.set(bytes.subarray(offset, offset + byteCount));
  return { pixels, offset: offset + byteCount };
}

export function decodeStudioRadianceRgbe(bytes: Uint8Array): {
  bitmap: { width: number; height: number; data: Uint8ClampedArray };
  warnings: string[];
} {
  const header = readHeader(bytes);
  const data = new Uint8ClampedArray(header.width * header.height * 4);
  let offset = header.offset;
  for (let y = 0; y < header.height; y += 1) {
    const scanline = readScanline(bytes, offset, header.width);
    offset = scanline.offset;
    for (let x = 0; x < header.width; x += 1) {
      const source = x * 4;
      const target = (y * header.width + x) * 4;
      const [red, green, blue] = rgbeToByte(
        scanline.pixels[source]!,
        scanline.pixels[source + 1]!,
        scanline.pixels[source + 2]!,
        scanline.pixels[source + 3]!,
      );
      data[target] = red;
      data[target + 1] = green;
      data[target + 2] = blue;
      data[target + 3] = 255;
    }
  }
  return {
    bitmap: { width: header.width, height: header.height, data },
    warnings: ["Radiance 파일에는 알파가 없어서 모든 칸을 불투명으로 봤고, 1을 넘는 빛은 눌러 담았어요."],
  };
}

function frexp(value: number): { mantissa: number; exponent: number } {
  const exponent = Math.floor(Math.log2(value)) + 1;
  return { mantissa: value / 2 ** exponent, exponent };
}

function floatToRgbe(red: number, green: number, blue: number): [number, number, number, number] {
  const peak = Math.max(red, green, blue);
  if (!(peak > 1e-32)) return [0, 0, 0, 0];
  const { mantissa, exponent } = frexp(peak);
  const scale = (mantissa * 256) / peak;
  return [
    Math.min(255, Math.floor(red * scale)),
    Math.min(255, Math.floor(green * scale)),
    Math.min(255, Math.floor(blue * scale)),
    Math.min(255, Math.max(0, exponent + 128)),
  ];
}

function writeRleChannel(values: Uint8Array, out: number[]): void {
  let index = 0;
  while (index < values.length) {
    let run = 1;
    while (run < 127 && index + run < values.length && values[index + run] === values[index]) run += 1;
    if (run >= 2) {
      out.push(128 + run, values[index]!);
      index += run;
      continue;
    }
    const start = index;
    index += 1;
    while (index < values.length && index - start < 128) {
      let peek = 1;
      while (peek < 3 && index + peek < values.length && values[index + peek] === values[index]) peek += 1;
      if (peek >= 3) break;
      index += 1;
    }
    out.push(index - start);
    for (let cursor = start; cursor < index; cursor += 1) out.push(values[cursor]!);
  }
}

export function encodeStudioRadianceRgbe(bitmap: StudioRadianceBitmap): Uint8Array {
  if (!Number.isSafeInteger(bitmap.width) || !Number.isSafeInteger(bitmap.height) || bitmap.width < 1 || bitmap.height < 1) {
    fail("Radiance로 저장할 그림 크기가 올바르지 않아요.");
  }
  if (bitmap.data.length < bitmap.width * bitmap.height * 4) {
    fail("Radiance로 저장할 픽셀이 부족해요.");
  }
  const header = new TextEncoder().encode(
    `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${bitmap.height} +X ${bitmap.width}\n`,
  );
  const body: number[] = [];
  for (let y = 0; y < bitmap.height; y += 1) {
    const channels = [new Uint8Array(bitmap.width), new Uint8Array(bitmap.width), new Uint8Array(bitmap.width), new Uint8Array(bitmap.width)];
    for (let x = 0; x < bitmap.width; x += 1) {
      const index = (y * bitmap.width + x) * 4;
      const [red, green, blue, exponent] = floatToRgbe(
        (bitmap.data[index] ?? 0) / 255,
        (bitmap.data[index + 1] ?? 0) / 255,
        (bitmap.data[index + 2] ?? 0) / 255,
      );
      channels[0]![x] = red;
      channels[1]![x] = green;
      channels[2]![x] = blue;
      channels[3]![x] = exponent;
    }
    if (bitmap.width >= 8 && bitmap.width < 0x8000) {
      body.push(2, 2, bitmap.width >> 8, bitmap.width & 0xff);
      for (const channel of channels) writeRleChannel(channel, body);
    } else {
      for (let x = 0; x < bitmap.width; x += 1) {
        body.push(channels[0]![x]!, channels[1]![x]!, channels[2]![x]!, channels[3]![x]!);
      }
    }
  }
  const bytes = new Uint8Array(header.length + body.length);
  bytes.set(header);
  bytes.set(body, header.length);
  return bytes;
}
