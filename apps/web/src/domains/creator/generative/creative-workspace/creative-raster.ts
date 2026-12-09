import { inspectStudioUploadSourceImage } from "../../studio-upload-image-safety";

export const CREATIVE_RASTER_PIXEL_LIMIT = 4_194_304;
export const CREATIVE_RASTER_EDGE_LIMIT = 4096;
export const CREATIVE_RASTER_HISTORY_LIMIT = 24;
const DATA_URL_LIMIT = 24 * 1024 * 1024;

export interface CreativeRaster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
}
export type CreativeRasterOperation =
  | { readonly type: "rotate"; readonly direction: "clockwise" | "counterclockwise" }
  | { readonly type: "flip"; readonly axis: "horizontal" | "vertical" }
  | { readonly type: "crop"; readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  | { readonly type: "resize"; readonly width: number; readonly height: number }
  | { readonly type: "adjust"; readonly exposure: number; readonly contrast: number; readonly saturation: number }
  | { readonly type: "remove-color"; readonly color: readonly [number, number, number]; readonly tolerance: number; readonly feather: number };

export class CreativeRasterError extends Error {
  constructor(readonly code: "dimensions" | "pixels" | "operation" | "crop" | "history" | "decode" | "canvas" | "format") {
    super("creative-raster:" + code);
    this.name = "CreativeRasterError";
  }
}

function validDimensions(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
    || width > CREATIVE_RASTER_EDGE_LIMIT || height > CREATIVE_RASTER_EDGE_LIMIT || width * height > CREATIVE_RASTER_PIXEL_LIMIT) {
    throw new CreativeRasterError("dimensions");
  }
}
export function assertCreativeRaster(source: CreativeRaster): void {
  validDimensions(source.width, source.height);
  if (!(source.data instanceof Uint8ClampedArray) || source.data.length !== source.width * source.height * 4) {
    throw new CreativeRasterError("pixels");
  }
}
function bounded(value: number, min: number, max: number): boolean {
  return Number.isFinite(value) && value >= min && value <= max;
}
function createRaster(width: number, height: number): CreativeRaster {
  validDimensions(width, height);
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}
function copyPixel(source: CreativeRaster, target: CreativeRaster, sx: number, sy: number, tx: number, ty: number): void {
  const from = (sy * source.width + sx) * 4; const to = (ty * target.width + tx) * 4;
  for (let channel = 0; channel < 4; channel += 1) target.data[to + channel] = source.data[from + channel];
}

/** 투명 픽셀의 숨은 색이 가장자리로 번지지 않도록 알파를 미리 곱해 보간한다. */
function resize(source: CreativeRaster, width: number, height: number): CreativeRaster {
  const result = createRaster(width, height);
  for (let y = 0; y < height; y += 1) {
    const sy = Math.max(0, Math.min(source.height - 1, (y + 0.5) * source.height / height - 0.5));
    const y0 = Math.floor(sy); const y1 = Math.min(source.height - 1, y0 + 1); const fy = sy - y0;
    for (let x = 0; x < width; x += 1) {
      const sx = Math.max(0, Math.min(source.width - 1, (x + 0.5) * source.width / width - 0.5));
      const x0 = Math.floor(sx); const x1 = Math.min(source.width - 1, x0 + 1); const fx = sx - x0;
      const p0 = (y0 * source.width + x0) * 4; const p1 = (y0 * source.width + x1) * 4;
      const p2 = (y1 * source.width + x0) * 4; const p3 = (y1 * source.width + x1) * 4;
      const a0 = source.data[p0 + 3] * (1 - fx) * (1 - fy); const a1 = source.data[p1 + 3] * fx * (1 - fy);
      const a2 = source.data[p2 + 3] * (1 - fx) * fy; const a3 = source.data[p3 + 3] * fx * fy;
      const alpha = a0 + a1 + a2 + a3; const to = (y * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        result.data[to + channel] = alpha > 0
          ? (source.data[p0 + channel] * a0 + source.data[p1 + channel] * a1 + source.data[p2 + channel] * a2 + source.data[p3 + channel] * a3) / alpha : 0;
      }
      result.data[to + 3] = alpha;
    }
  }
  return result;
}

/** 원본 배열을 수정하지 않고 검증한 한 연산의 실제 픽셀 결과를 반환한다. */
export function applyCreativeRasterOperation(source: CreativeRaster, operation: CreativeRasterOperation): CreativeRaster {
  assertCreativeRaster(source);
  if (operation.type === "resize") return resize(source, operation.width, operation.height);
  if (operation.type === "crop") {
    validDimensions(operation.width, operation.height);
    if (!Number.isSafeInteger(operation.x) || !Number.isSafeInteger(operation.y) || operation.x < 0 || operation.y < 0
      || operation.x + operation.width > source.width || operation.y + operation.height > source.height) throw new CreativeRasterError("crop");
    const result = createRaster(operation.width, operation.height);
    for (let y = 0; y < result.height; y += 1) {
      const from = ((y + operation.y) * source.width + operation.x) * 4;
      result.data.set(source.data.subarray(from, from + result.width * 4), y * result.width * 4);
    }
    return result;
  }
  if (operation.type === "rotate" || operation.type === "flip") {
    if ((operation.type === "rotate" && !["clockwise", "counterclockwise"].includes(operation.direction))
      || (operation.type === "flip" && !["horizontal", "vertical"].includes(operation.axis))) throw new CreativeRasterError("operation");
    const result = operation.type === "rotate" ? createRaster(source.height, source.width) : createRaster(source.width, source.height);
    for (let y = 0; y < source.height; y += 1) for (let x = 0; x < source.width; x += 1) {
      if (operation.type === "rotate") {
        const clockwise = operation.direction === "clockwise";
        copyPixel(source, result, x, y, clockwise ? source.height - 1 - y : y, clockwise ? x : source.width - 1 - x);
      } else copyPixel(source, result, x, y, operation.axis === "horizontal" ? source.width - 1 - x : x, operation.axis === "vertical" ? source.height - 1 - y : y);
    }
    return result;
  }
  const result = { width: source.width, height: source.height, data: new Uint8ClampedArray(source.data) };
  if (operation.type === "adjust") {
    if (!bounded(operation.exposure, -3, 3) || !bounded(operation.contrast, 0, 2) || !bounded(operation.saturation, 0, 2)) throw new CreativeRasterError("operation");
    const gain = 2 ** operation.exposure;
    for (let i = 0; i < result.data.length; i += 4) {
      const red = (source.data[i] * gain - 128) * operation.contrast + 128;
      const green = (source.data[i + 1] * gain - 128) * operation.contrast + 128;
      const blue = (source.data[i + 2] * gain - 128) * operation.contrast + 128;
      const luma = red * 0.2126 + green * 0.7152 + blue * 0.0722;
      result.data[i] = luma + (red - luma) * operation.saturation;
      result.data[i + 1] = luma + (green - luma) * operation.saturation;
      result.data[i + 2] = luma + (blue - luma) * operation.saturation;
    }
    return result;
  }
  if (operation.type === "remove-color") {
    if (operation.color.length !== 3 || !operation.color.every((value) => Number.isInteger(value) && bounded(value, 0, 255))
      || !bounded(operation.tolerance, 0, 255) || !bounded(operation.feather, 0, 128)) throw new CreativeRasterError("operation");
    for (let i = 0; i < result.data.length; i += 4) {
      const distance = Math.sqrt(((source.data[i] - operation.color[0]) ** 2 + (source.data[i + 1] - operation.color[1]) ** 2 + (source.data[i + 2] - operation.color[2]) ** 2) / 3);
      const keep = distance <= operation.tolerance ? 0 : operation.feather === 0 ? 1 : Math.min(1, (distance - operation.tolerance) / operation.feather);
      result.data[i + 3] = source.data[i + 3] * keep;
    }
    return result;
  }
  throw new CreativeRasterError("operation");
}
export function renderCreativeRaster(source: CreativeRaster, operations: readonly CreativeRasterOperation[]): CreativeRaster {
  assertCreativeRaster(source);
  if (operations.length > CREATIVE_RASTER_HISTORY_LIMIT) throw new CreativeRasterError("history");
  return operations.reduce(applyCreativeRasterOperation, source);
}

export function paintCreativeRaster(canvas: HTMLCanvasElement, source: CreativeRaster): void {
  assertCreativeRaster(source); canvas.width = source.width; canvas.height = source.height;
  const context = canvas.getContext("2d");
  if (!context) throw new CreativeRasterError("canvas");
  context.putImageData(new ImageData(new Uint8ClampedArray(source.data), source.width, source.height), 0, 0);
}
/** 헤더와 실제 해독 크기를 모두 검증한다. 외부 URL은 받지 않는다. */
export async function readCreativeRaster(file: File): Promise<CreativeRaster> {
  const header = await inspectStudioUploadSourceImage(file, CREATIVE_RASTER_PIXEL_LIMIT);
  validDimensions(header.width, header.height);
  const source = URL.createObjectURL(file);
  try {
    const decoded = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image); image.onerror = () => reject(new CreativeRasterError("decode")); image.src = source;
    });
    validDimensions(decoded.naturalWidth, decoded.naturalHeight);
    const canvas = document.createElement("canvas"); canvas.width = decoded.naturalWidth; canvas.height = decoded.naturalHeight;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new CreativeRasterError("canvas");
    context.drawImage(decoded, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    return { width: canvas.width, height: canvas.height, data: new Uint8ClampedArray(pixels.data) };
  } finally { URL.revokeObjectURL(source); }
}
export async function decodeCreativeRaster(dataUrl: string): Promise<CreativeRaster> {
  if (dataUrl.length > DATA_URL_LIMIT) throw new CreativeRasterError("format");
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/u.exec(dataUrl);
  if (!match || match[2].length % 4 !== 0) throw new CreativeRasterError("format");
  let raw: string;
  try { raw = atob(match[2]); } catch { throw new CreativeRasterError("format"); }
  const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
  return readCreativeRaster(new File([bytes], "image", { type: match[1] }));
}
export function encodeCreativeRaster(source: CreativeRaster): { readonly dataUrl: string; readonly width: number; readonly height: number } {
  const canvas = document.createElement("canvas"); paintCreativeRaster(canvas, source);
  const dataUrl = canvas.toDataURL("image/png");
  if (!dataUrl.startsWith("data:image/png;base64,") || dataUrl.length > DATA_URL_LIMIT) throw new CreativeRasterError("format");
  return { dataUrl, width: source.width, height: source.height };
}

