interface PreviewSize { readonly width: number; readonly height: number }

/** 화면이 넓어도 카드 안에서 전신이 작아지지 않도록 촬영이 끝난 뒤 투명한 테두리만 줄인다. */
export function frameCharacterThumbnail(rgba: Uint8ClampedArray, size: PreviewSize) {
  const { width, height } = size;
  if (width * height * 4 !== rgba.length) return { rgba, size, empty: true };
  let left = width, right = -1, top = height, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0, alpha = y * width * 4 + 3; x < width; x++, alpha += 4) {
      if (rgba[alpha] === 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  if (right < 0) return { rgba, size, empty: true };
  const pad = Math.ceil(Math.max(right - left + 1, bottom - top + 1) * 0.05);
  const x = Math.max(0, left - pad);
  const y = Math.max(0, top - pad);
  const w = Math.min(width, right + 1 + pad) - x;
  const h = Math.min(height, bottom + 1 + pad) - y;
  if (w === width && h === height) return { rgba, size, empty: false };
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++) {
    const start = ((row + y) * width + x) * 4;
    pixels.set(rgba.subarray(start, start + w * 4), row * w * 4);
  }
  return { rgba: pixels, size: { width: w, height: h }, empty: false };
}
