/** Bound native inflation before the PNG codec, and omit compressed ancillary metadata. */
export async function boundedStoryColorPngInput(bytes: Uint8Array<ArrayBuffer>, width: number, height: number): Promise<Uint8Array<ArrayBuffer>> {
  // The caller has already checked the PNG signature, chunk CRCs, geometry and ordering.
  if (bytes[24] !== 8) throw new Error("보관된 채색 레이어는 8비트 PNG여야 해요.");
  const maxRawBytes = (width * 4 + 7) * height;
  const pixelParts: Uint8Array<ArrayBuffer>[] = [], kept: Uint8Array<ArrayBuffer>[] = [bytes.subarray(0, 8)];
  let compressedBytes = 0, keptBytes = 8;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 8; offset < bytes.length;) {
    const length = view.getUint32(offset), end = offset + length + 12;
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]);
    if (type === "tRNS" && length > 256) throw new RangeError("PNG 투명도 표가 허용 크기를 넘어요.");
    if (["IHDR", "PLTE", "tRNS", "IDAT", "IEND"].includes(type)) { kept.push(bytes.subarray(offset, end)); keptBytes += end - offset; }
    if (type === "IDAT") { pixelParts.push(bytes.subarray(offset + 8, end - 4)); compressedBytes += length; }
    offset = end;
  }
  if (compressedBytes > maxRawBytes * 2 + 1024) throw new RangeError("PNG 픽셀 압축 데이터가 원고 크기 예산을 넘어요.");
  if (typeof DecompressionStream !== "function") throw new Error("이 브라우저는 PNG 픽셀 압축 해제를 지원하지 않아요.");
  const reader = new Blob(pixelParts).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  let size = 0, complete = false;
  try {
    for (;;) {
      const item = await reader.read(); if (item.done) { complete = true; break; }
      size += item.value.byteLength;
      if (size > maxRawBytes) throw new RangeError("PNG 압축 해제 데이터가 원고 크기 예산을 넘어요.");
    }
  } finally { if (!complete) await reader.cancel().catch(() => undefined); reader.releaseLock(); }
  const channels = bytes[25] === 6 ? 4 : bytes[25] === 2 ? 3 : bytes[25] === 4 ? 2 : 1;
  if (bytes[28] === 0 && size !== (width * channels + 1) * height) throw new Error("PNG 픽셀 행의 실제 길이가 원고 크기와 달라요.");
  const sanitized = new Uint8Array(keptBytes); let offset = 0;
  for (const part of kept) { sanitized.set(part, offset); offset += part.length; }
  return sanitized;
}
