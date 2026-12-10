import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";

interface PngSize { readonly width: number; readonly height: number }
const PIXEL_CHUNKS = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND"]);
const ADAM7 = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] as const;

function assertActive(signal: AbortSignal): void {
  if (signal.aborted) throw new DOMException("레이어 파일 만들기를 중단했어요.", "AbortError");
}

function expectedInflatedBytes(bytes: Uint8Array, size: PngSize): number {
  const channels: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
  const bitsPerPixel = (channels[bytes[25] ?? -1] ?? 0) * (bytes[24] ?? 0);
  if (!bitsPerPixel) throw new Error("PNG 픽셀 형식을 확인하지 못했어요.");
  const passes = bytes[28] === 1 ? ADAM7 : [[0, 0, 1, 1]] as const;
  return passes.reduce((total, [x, y, dx, dy]) => {
    const width = Math.max(0, Math.ceil((size.width - x) / dx));
    const height = Math.max(0, Math.ceil((size.height - y) / dy));
    return total + (width && height ? (Math.ceil(width * bitsPerPixel / 8) + 1) * height : 0);
  }, 0);
}

/** 압축 메타데이터는 원본에 보존하고, 픽셀 해제 길이를 검사한 입력만 이미지 디코더에 보낸다. */
async function pixelPng(bytes: Uint8Array, size: PngSize, signal: AbortSignal): Promise<Uint8Array> {
  inspectStudioPngStructure(bytes, size.width, size.height);
  const expected = expectedInflatedBytes(bytes, size); const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { Unzlib } = await import("fflate"); assertActive(signal);
  let inflated = 0;
  const inflater = new Unzlib((chunk) => {
    inflated += chunk.byteLength;
    if (inflated > expected) throw new Error("PNG 압축 해제 길이가 원본 픽셀 수를 넘어 파일을 만들지 않았어요.");
  });
  const chunks: Uint8Array[] = [bytes.subarray(0, 8)]; let outputBytes = 8; let processed = 0;
  for (let offset = 8; offset < bytes.length;) {
    assertActive(signal);
    const length = view.getUint32(offset, false); const end = offset + length + 12;
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (PIXEL_CHUNKS.has(type)) { chunks.push(bytes.subarray(offset, end)); outputBytes += end - offset; }
    if (type === "IDAT") {
      // 한 번에 1KiB만 풀어 잘못된 압축 스트림도 거대한 출력 사본을 만들기 전에 중단한다.
      for (let inputOffset = offset + 8; inputOffset < end - 4; inputOffset += 1024) {
        inflater.push(bytes.subarray(inputOffset, Math.min(end - 4, inputOffset + 1024)), false);
        processed += 1024; assertActive(signal);
        if (processed >= 256 * 1024) { processed = 0; await new Promise<void>((resolve) => setTimeout(resolve, 0)); assertActive(signal); }
      }
    }
    offset = end;
  }
  inflater.push(new Uint8Array(), true); assertActive(signal);
  if (inflated !== expected) throw new Error("PNG 압축 해제 길이가 원본 픽셀 수와 달라 파일을 만들지 않았어요.");
  const output = new Uint8Array(outputBytes); let offset = 0;
  for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; }
  return output;
}

export async function decodeCreativeLayerPng(blob: Blob, size: PngSize, signal: AbortSignal): Promise<Uint8Array> {
  assertActive(signal);
  const bytes = new Uint8Array(await blob.arrayBuffer()); assertActive(signal);
  const input = await pixelPng(bytes, size, signal); assertActive(signal);
  const { decode } = await import("image-js"); assertActive(signal);
  let decoded = decode(input); assertActive(signal);
  if (decoded.width !== size.width || decoded.height !== size.height) throw new Error("레이어의 실제 크기가 헤더와 달라 파일을 만들지 않았어요.");
  // Canvas의 premultiplied alpha 변환 없이 숨은 RGB까지 보존한다. PSD 계약은 8비트다.
  if (decoded.bitDepth !== 8) decoded = decoded.convertBitDepth(8); assertActive(signal);
  if (decoded.colorModel !== "RGBA") decoded = decoded.convertColor("RGBA"); assertActive(signal);
  const raw = decoded.getRawImage();
  if (raw.bitDepth !== 8 || raw.channels !== 4 || !(raw.data instanceof Uint8Array || raw.data instanceof Uint8ClampedArray)) throw new Error("PNG 레이어의 8비트 RGBA 픽셀을 확인하지 못했어요.");
  const pixels = new Uint8Array(raw.data); assertActive(signal);
  return pixels;
}
