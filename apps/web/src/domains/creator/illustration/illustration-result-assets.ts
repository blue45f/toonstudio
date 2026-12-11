import { inspectLayeredImageBytes } from "../generative/layered-stage-image-assets";

import { inspectIllustrationResultImage, type IllustrationRenderedResult } from "./illustration-workbench-bridge";
import { assertIllustrationDimensions, assertIllustrationRaster, throwIfIllustrationAborted, type IllustrationRaster } from "./illustration-raster";

const MAX_FILE_BYTES = 16 * 1024 * 1024;
const HISTORY_BYTES = 32 * 1024 * 1024;

export async function readIllustrationFile(file: File, signal?: AbortSignal): Promise<string> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > MAX_FILE_BYTES) {
    throw new Error("16MiB 이하의 PNG·JPEG·WebP 파일을 선택해 주세요.");
  }
  throwIfIllustrationAborted(signal);
  const bytes = new Uint8Array(await file.arrayBuffer());
  throwIfIllustrationAborted(signal);
  const size = inspectLayeredImageBytes(bytes, file.type);
  assertIllustrationDimensions(size.width, size.height);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return "data:" + file.type + ";base64," + btoa(binary);
}

/** 흰 바탕을 제거한 뒤 흰색 위에 다시 합성하면 원래 색과 알파가 유지된다. */
export function extractIllustrationInk(source: IllustrationRaster): IllustrationRaster {
  assertIllustrationRaster(source);
  const data = new Uint8ClampedArray(source.data.length);
  for (let offset = 0; offset < data.length; offset += 4) {
    const white = Math.min(source.data[offset], source.data[offset + 1], source.data[offset + 2]);
    const ink = 255 - white;
    if (ink === 0 || source.data[offset + 3] === 0) continue;
    data[offset + 3] = Math.round(source.data[offset + 3] * ink / 255);
    for (let channel = 0; channel < 3; channel += 1) {
      data[offset + channel] = Math.round((source.data[offset + channel] - white) * 255 / ink);
    }
  }
  return { width: source.width, height: source.height, data };
}

export function retainIllustrationHistory<T extends { readonly result: IllustrationRenderedResult; readonly sourceDataUrl?: string }>(entries: readonly T[]): readonly T[] {
  let bytes = 0;
  const retained: T[] = [];
  for (const entry of entries.slice(0, 4)) {
    const urls = new Set(entry.result.layers.map((layer) => layer.dataUrl));
    if (entry.result.previewDataUrl) urls.add(entry.result.previewDataUrl);
    if (entry.sourceDataUrl) urls.add(entry.sourceDataUrl);
    const size = [...urls].reduce((total, url) => total + url.length * 2, 0);
    if (bytes + size > HISTORY_BYTES) continue;
    retained.push(entry);
    bytes += size;
  }
  return retained;
}

export async function downloadIllustrationPng(dataUrl: string, name: string): Promise<void> {
  const image = inspectIllustrationResultImage(dataUrl);
  let blob = new Blob([image.bytes], { type: image.contentType });
  if (image.contentType !== "image/png") {
    const bitmap = await createImageBitmap(blob);
    try {
      if (bitmap.width !== image.width || bitmap.height !== image.height) throw new Error("이미지 크기가 일치하지 않아요.");
      const canvas = document.createElement("canvas");
      canvas.width = image.width; canvas.height = image.height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("PNG를 만들지 못했어요.");
      context.drawImage(bitmap, 0, 0);
      const png = inspectIllustrationResultImage(canvas.toDataURL("image/png"));
      blob = new Blob([png.bytes], { type: "image/png" });
    } finally { bitmap.close(); }
  }
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = (name.replace(/[^\w가-힣-]+/gu, "-").slice(0, 100) || "illustration") + ".png";
  document.body.append(anchor);
  anchor.click(); anchor.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
