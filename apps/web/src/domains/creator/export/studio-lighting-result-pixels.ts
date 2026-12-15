import { assertStudioCanvasDecodedImageSize, loadPixelEditImage, studioCanvasDecodedPixelLimit } from "../canvas/studio-canvas-image-io";
import { readBoundedStudioAssetResponse } from "../workspace/bounded-asset-response";
import { encodeStudioLosslessCanvasSource } from "../workspace/lossless-canvas-source";
import { StudioImageLayerExportError, throwIfStudioImageExportAborted, type StudioExportImageLayer } from "./studio-image-layer-export-contract";
import type { StudioImageLayerSourceLease } from "./studio-image-layer-raster";

const MAX_BYTES = 64 * 1024 * 1024;
interface PixelDependencies {
  readonly readBlob?: (lease: StudioImageLayerSourceLease, signal?: AbortSignal) => Promise<Blob>;
  readonly loadImage?: typeof loadPixelEditImage;
  readonly encodeSource?: typeof encodeStudioLosslessCanvasSource;
}

/** 정본 자산 또는 길이가 확인된 응답만 복사하며 데이터 URL도 크기를 먼저 제한한다. */
async function sourceBlob(lease: StudioImageLayerSourceLease, signal?: AbortSignal): Promise<Blob> {
  if (lease.blob) return lease.blob;
  if (lease.src.startsWith("data:")) {
    if (lease.src.length > Math.ceil(MAX_BYTES * 4 / 3) + 256) throw new StudioImageLayerExportError("원본 이미지 파일 크기가 너무 커요.");
    return (await fetch(lease.src, { signal })).blob();
  }
  const response = await fetch(lease.src, { signal });
  const length = Number(response.headers.get("content-length"));
  if (!response.ok || !Number.isSafeInteger(length) || length < 1 || length > MAX_BYTES) {
    throw new StudioImageLayerExportError("원본 데이터 파일의 크기를 확인하지 못했어요.");
  }
  const bytes = await readBoundedStudioAssetResponse(response, length, MAX_BYTES, signal);
  return new Blob([bytes], { type: response.headers.get("content-type")?.split(";")[0] || "application/octet-stream" });
}

/** 재사용 데이터: PNG는 원본 바이트를 그대로 보존하고 다른 정지 형식만 무손실 PNG로 변환한다. */
export async function renderStudioLightingSourcePng(
  layer: StudioExportImageLayer,
  lease: StudioImageLayerSourceLease,
  signal?: AbortSignal,
  dependencies: PixelDependencies = {},
): Promise<Blob> {
  throwIfStudioImageExportAborted(signal);
  if (layer.frames?.length || layer.isAnimatedGif || /^data:image\/gif[;,]/iu.test(layer.src)) {
    throw new StudioImageLayerExportError("움직이는 조명 자산은 정지 이미지로 확정해 주세요.");
  }
  const blob = await (dependencies.readBlob ?? sourceBlob)(lease, signal);
  throwIfStudioImageExportAborted(signal);
  if (blob.type === "image/gif") throw new StudioImageLayerExportError("GIF 조명 자산은 정지 이미지로 확정해 주세요.");
  if (blob.size < 1 || blob.size > MAX_BYTES) throw new StudioImageLayerExportError("원본 이미지 파일 크기가 올바르지 않아요.");
  const image = await (dependencies.loadImage ?? loadPixelEditImage)(lease.src, signal);
  throwIfStudioImageExportAborted(signal);
  assertStudioCanvasDecodedImageSize(image.naturalWidth, image.naturalHeight, studioCanvasDecodedPixelLimit());
  const header = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => header[index] === byte);
  throwIfStudioImageExportAborted(signal);
  if (png) return blob.type === "image/png" ? blob : new Blob([blob], { type: "image/png" });
  if (blob.type === "image/png") throw new StudioImageLayerExportError("원본 PNG 서명이 올바르지 않아요.");
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new StudioImageLayerExportError("원본 데이터 PNG 표면을 만들지 못했어요.");
    context.drawImage(image, 0, 0);
    const dataUrl = await (dependencies.encodeSource ?? encodeStudioLosslessCanvasSource)(canvas, signal);
    throwIfStudioImageExportAborted(signal);
    return sourceBlob({ src: dataUrl, release: () => undefined }, signal);
  } finally {
    canvas.width = canvas.height = 1;
  }
}
