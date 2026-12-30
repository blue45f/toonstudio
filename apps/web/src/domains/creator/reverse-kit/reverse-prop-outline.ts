import { STUDIO_LIFT3D_LIMITS } from "../lift3d/studio-lift3d-contract";
import type { StudioLift3dDecodedFile } from "../lift3d/studio-lift3d-image-decode";
import {
  extractStudioLift3dMask, keepLargestStudioLift3dPart, studioLift3dHasUsableAlpha, type StudioLift3dSampleGrid,
} from "../lift3d/studio-lift3d-mask";

/** 권리와 원본을 확인한 뒤에만 표시하는 선택지다. 사용자 선택 전에는 입체화하지 않는다. */
export class ReversePropPlateRequired extends Error {
  constructor(readonly decoded: StudioLift3dDecodedFile) {
    super("투명 배경이 없어요. 그림 전체를 판으로 만들거나, 위 그림에서 소품만 골라 주세요.");
  }
}

export interface ReversePropOutline {
  readonly width: number;
  readonly height: number;
  readonly cells: Uint8Array;
}

/** 입체화와 같은 격자에서만 판정한다. 구멍이나 얇은 손잡이를 임의로 메우거나 지우지 않는다. */
export function reversePropOutline(decoded: StudioLift3dDecodedFile, grid: StudioLift3dSampleGrid): ReversePropOutline | null {
  const mask = extractStudioLift3dMask(grid, { mode: "alpha", despeckle: false, keepLargestPart: false });
  if (mask.coverage === 1) throw new ReversePropPlateRequired(decoded);
  if (!mask.bounds || !studioLift3dHasUsableAlpha(grid)) {
    throw new Error("투명 배경과 소품이 함께 보여야 해요. 위 그림에서 소품을 눌러 배경을 지워 주세요.");
  }
  const { width, height } = mask;
  const { cells, droppedRatio } = keepLargestStudioLift3dPart(mask.cells, width, height);
  return droppedRatio > 0 ? { cells, width, height } : null;
}

// resampleStudioLift3dImage가 [floor(i*w/n), floor((i+1)*w/n))로 묶은 픽셀을 되짚는다.
function cellMap(length: number, sampled: number, cells: number) {
  const map = new Uint16Array(length);
  for (let i = 0; i < length; i++) {
    const pixel = Math.floor((i + 0.5) * sampled / length);
    map[i] = Math.ceil((pixel + 1) * cells / sampled) - 1;
  }
  return map;
}

function clearExcluded(
  pixels: Uint8Array | Uint8ClampedArray, outline: ReversePropOutline,
  columns: Uint16Array, rows: Uint16Array, startRow = 0,
) {
  for (let row = startRow, offset = 0; offset < pixels.length; row++) {
    const base = (rows[row] ?? -1) * outline.width;
    for (const column of columns) {
      if (!outline.cells[base + column] || !pixels[offset + 3]) {
        pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = pixels[offset + 3] = 0;
      }
      offset += 4;
    }
  }
}

const failed = () => new Error("소품의 나머지 조각을 안전하게 지우지 못했어요.");

async function canvasPng(canvas: HTMLCanvasElement, signal: AbortSignal) {
  let abort: (() => void) | undefined;
  return new Promise<Blob | null>(resolve => {
    abort = () => resolve(null);
    signal.addEventListener("abort", abort, { once: true });
    canvas.toBlob(resolve, "image/png");
  }).finally(() => { if (abort) signal.removeEventListener("abort", abort); });
}

/** 큰 원화는 형상용 축소본과 별개로 원래 크기의 PNG를 유지한다. 출력에는 정리한 띠만 전달한다. */
async function cleanLargeTexture(decoded: StudioLift3dDecodedFile, outline: ReversePropOutline, signal: AbortSignal) {
  const { source, naturalWidth: width, naturalHeight: height, bytes } = decoded;
  if (!(bytes.buffer instanceof ArrayBuffer)) throw failed();
  const file = new Blob([new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)], { type: "image/png" });
  const canvas = document.createElement("canvas");
  const streaming = typeof CompressionStream === "function" && Math.max(width, height) <= 4096;
  const writer = streaming ? new (await import("../bg3d/studio-bg3d-streaming-png"))
    .StudioBg3dStreamingPng(width, height, STUDIO_LIFT3D_LIMITS.maxTextureBytes) : null;
  const output = writer ? null : document.createElement("canvas");
  try {
    signal.throwIfAborted();
    if (output) {
      output.width = width;
      output.height = height;
    }
    const destination = output?.getContext("2d");
    if (output && !destination) throw failed();
    canvas.width = width;
    canvas.height = Math.min(height, 128);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw failed();
    const columns = cellMap(width, source.width, outline.width);
    const rows = cellMap(height, source.height, outline.height);
    const bitmap = await createImageBitmap(file);
    try {
      if (bitmap.width !== width || bitmap.height !== height) throw failed();
      for (let y = 0; y < height; y += canvas.height) {
        signal.throwIfAborted();
        const count = Math.min(canvas.height, height - y);
        context.clearRect(0, 0, width, count);
        context.drawImage(bitmap, 0, y, width, count, 0, 0, width, count);
        const strip = context.getImageData(0, 0, width, count);
        if (context.isContextLost?.()) throw failed();
        clearExcluded(strip.data, outline, columns, rows, y);
        if (writer) await writer.appendRows(strip.data, count);
        else destination?.putImageData(strip, 0, y);
      }
    } finally {
      bitmap.close();
    }
    signal.throwIfAborted();
    if (destination?.isContextLost?.()) throw failed();
    const blob = output ? await canvasPng(output, signal) : await writer?.finish();
    signal.throwIfAborted();
    if (blob?.type !== "image/png" || blob.size < 57 || blob.size > STUDIO_LIFT3D_LIMITS.maxTextureBytes) throw failed();
    return new Uint8Array(await blob.arrayBuffer());
  } catch (cause) {
    await writer?.abort();
    throw cause;
  } finally {
    canvas.width = canvas.height = 0;
    if (output) output.width = output.height = 0;
  }
}

/** 원고와 추출 PNG는 그대로 둔다. 미리보기, 장면 배치와 반출은 모두 이 파생본 하나에서 만든다. */
export async function isolateReversePropBody(
  decoded: StudioLift3dDecodedFile, outline: ReversePropOutline, signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { width, height } = decoded.source;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
    || width * height * 4 !== decoded.source.pixels.length || outline.width * outline.height !== outline.cells.length
    || !outline.width || !outline.height || decoded.naturalWidth * decoded.naturalHeight > 4096 * 4096) throw failed();
  const pixels = decoded.source.pixels.slice();
  clearExcluded(pixels, outline, cellMap(width, width, outline.width), cellMap(height, height, outline.height));
  let bytes: Uint8Array<ArrayBuffer>;
  if (width === decoded.naturalWidth && height === decoded.naturalHeight) {
    const { encodeStudioBg3dSceneGlbRgbaPng } = await import("../bg3d/studio-bg3d-scene-glb-exact-images");
    signal.throwIfAborted();
    bytes = encodeStudioBg3dSceneGlbRgbaPng({
      width, height, rgba: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength),
      maximumBytes: STUDIO_LIFT3D_LIMITS.maxTextureBytes, signal,
    });
  } else {
    bytes = await cleanLargeTexture(decoded, outline, signal);
  }
  signal.throwIfAborted();
  const mimeType = "image/png";
  const body: StudioLift3dDecodedFile = {
    ...decoded, source: { width, height, pixels }, bytes, mimeType, texture: { bytes, mimeType },
  };
  return { body, preview: new Blob([bytes], { type: mimeType }) };
}
