function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
export async function decodeTiledHarnessPng(
  png: Blob,
  expected: { readonly width: number; readonly height: number },
) {
  const bytes = new Uint8Array(await png.arrayBuffer()),
    view = new DataView(bytes.buffer);
  const width = view.getUint32(16),
    height = view.getUint32(20),
    idat: Uint8Array<ArrayBuffer>[] = [];
  // The harness requests an exact image geometry. Check it before any
  // decompressed allocation; an IHDR cannot choose the byte budget.
  assert(width === expected.width && height === expected.height, "Unexpected tiled PNG dimensions.");
  assert(bytes[24] === 8 && bytes[25] === 6, "Expected RGBA8 PNG.");
  for (let offset = 8; offset < bytes.length; ) {
    const size = view.getUint32(offset);
    if (view.getUint32(offset + 4) === 0x49444154)
      idat.push(bytes.slice(offset + 8, offset + 8 + size));
    offset += size + 12;
  }
  const maxOutputBytes = (width * 4 + 1) * height;
  assert(
    Number.isSafeInteger(maxOutputBytes) && maxOutputBytes > 0,
    "Invalid PNG dimensions.",
  );
  const stream = new Blob(idat)
    .stream()
    .pipeThrough(new DecompressionStream("deflate"));
  const reader = stream.getReader();
  const raw = new Uint8Array(maxOutputBytes);
  let decodedBytes = 0;
  try {
    let done = false;
    while (!done) {
      const chunk = await reader.read();
      done = chunk.done;
      const value = chunk.value;
      if (!value || value.byteLength === 0) continue;
      if (decodedBytes + value.byteLength > maxOutputBytes) {
        await reader.cancel();
        throw new Error(
          `PNG decompression exceeded ${String(maxOutputBytes)} bytes.`,
        );
      }
      raw.set(value, decodedBytes);
      decodedBytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  assert(decodedBytes === maxOutputBytes, "Invalid PNG row stream.");
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const stride = width * 4;
    assert(raw[y * (stride + 1)] === 1, "Unexpected PNG filter.");
    for (let x = 0; x < stride; x++)
      rgba[y * stride + x] =
        (raw[y * (stride + 1) + 1 + x]! +
          (x >= 4 ? rgba[y * stride + x - 4]! : 0)) &
        255;
  }
  return { width, height, rgba };
}
