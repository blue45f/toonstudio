import type { StudioAdvancedColorRgbaImage } from "../studio-advanced-color-filter-kernels";

/** 비교용 버퍼만 작게 샘플링하며, 적용할 원본·결과 버퍼는 바꾸지 않는다. */
export function paintStudioColorMatchPreview(
  canvas: HTMLCanvasElement,
  source: StudioAdvancedColorRgbaImage,
  result: StudioAdvancedColorRgbaImage,
  splitPercent: number | null,
): boolean {
  if (source.width !== result.width || source.height !== result.height || source.width < 1 || source.height < 1) return false;
  const scale = Math.min(1, 384 / source.width, 256 / source.height);
  const width = Math.max(1, Math.round(source.width * scale));
  const height = Math.max(1, Math.round(source.height * scale));
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return false;
  const pixels = context.createImageData(width, height);
  const splitX = splitPercent === null ? 0 : width * Math.max(0, Math.min(100, splitPercent)) / 100;
  for (let y = 0; y < height; y += 1) {
    const sourceY = Math.min(source.height - 1, Math.floor(y * source.height / height));
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(source.width - 1, Math.floor(x * source.width / width));
      const from = (sourceY * source.width + sourceX) * 4;
      const to = (y * width + x) * 4;
      const data = x < splitX ? source.data : result.data;
      pixels.data.set(data.subarray(from, from + 4), to);
    }
  }
  context.putImageData(pixels, 0, 0);
  return true;
}
