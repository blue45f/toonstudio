import { loadPixelEditImage } from "../canvas/studio-canvas-image-io";
import type { StudioOpenCvConnectedComponentsArtifact } from "../workspace/opencv-image-provider";
import { createStudioOpenCvImageWorkerClient } from "../workspace/opencv-image-worker-client";
import { assertExactSelectionSize, exactSelectionFromMask } from "./studio-selection-exact-mask";

export type StudioSmallRegionKind = "opaque" | "ink" | "gap";
export const DEFAULT_STUDIO_SMALL_REGION_WHITE_TOLERANCE = 24;

export interface StudioSmallRegionSelectionOptions {
  kind: StudioSmallRegionKind;
  maxExtent: number;
  flipX?: boolean;
  flipY?: boolean;
  whiteTolerance?: number;
}

/** 종이의 RGB와 배경 알파를 구분한 후 연결성 판정은 프로젝트 공통 OpenCV 워커에 맡긴다. */
export function markStudioSmallRegionCandidates(
  data: Uint8ClampedArray,
  kind: StudioSmallRegionKind,
  output: Uint8Array,
  start = 0,
  whiteTolerance = DEFAULT_STUDIO_SMALL_REGION_WHITE_TOLERANCE,
) {
  const tolerance = Math.max(
    0,
    Math.min(128, Math.round(Number.isFinite(whiteTolerance) ? whiteTolerance : DEFAULT_STUDIO_SMALL_REGION_WHITE_TOLERANCE)),
  );
  const whiteFloor = 255 - tolerance;
  for (let i = 0; i < data.length; i += 4) {
    const opaque = (data[i + 3] ?? 0) > 0;
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const paper = r >= whiteFloor && g >= whiteFloor && b >= whiteFloor;
    const candidate = kind === "gap" ? !opaque : opaque && (kind === "opaque" || !paper);
    output[start + i / 4] = candidate ? 255 : 0;
  }
}

export function studioSmallRegionSelection(
  result: Pick<StudioOpenCvConnectedComponentsArtifact, "labels" | "components" | "width" | "height">,
  { kind, maxExtent, flipX, flipY }: StudioSmallRegionSelectionOptions,
) {
  const { width, height, labels, components } = result;
  const keep = new Set<number>();
  for (const { label, bounds } of components) {
    if (bounds.width > maxExtent || bounds.height > maxExtent) continue;
    // 원고 경계까지 열린 투명 영역은 선으로 둘러싸인 빈틈이 아니다.
    if (kind === "gap" && (bounds.x === 0 || bounds.y === 0
      || bounds.x + bounds.width === width || bounds.y + bounds.height === height)) continue;
    keep.add(label);
  }
  if (!keep.size) return null;
  const alpha = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    const targetY = flipY ? height - 1 - y : y;
    for (let x = 0; x < width; x++) {
      if (keep.has(labels[y * width + x] ?? 0)) alpha[targetY * width + (flipX ? width - 1 - x : x)] = 255;
    }
  }
  return exactSelectionFromMask({ width, height, alpha });
}

export async function selectStudioSmallRegions(src: string, options: StudioSmallRegionSelectionOptions, signal: AbortSignal) {
  const image = await loadPixelEditImage(src, signal);
  signal.throwIfAborted();
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  assertExactSelectionSize(width, height);
  const data = new Uint8Array(width * height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.min(256, height);
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("원고의 픽셀을 읽을 수 없어요.");
    for (let y = 0; y < height; y += canvas.height) {
      signal.throwIfAborted();
      const rows = Math.min(canvas.height, height - y);
      ctx.clearRect(0, 0, width, rows);
      ctx.drawImage(image, 0, y, width, rows, 0, 0, width, rows);
      markStudioSmallRegionCandidates(
        ctx.getImageData(0, 0, width, rows).data,
        options.kind,
        data,
        y * width,
        options.whiteTolerance,
      );
      if (y + rows < height) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    canvas.width = canvas.height = 1;
  }
  signal.throwIfAborted();
  const worker = createStudioOpenCvImageWorkerClient({ requestEpoch: 0 });
  try {
    const result = await worker.execute({ operation: "connected-components", requestEpoch: 0, connectivity: 8, image: { width, height, channels: 1, data } }, signal);
    signal.throwIfAborted();
    if (!result.ok) throw new Error(result.detail);
    if (result.artifact.operation !== "connected-components") throw new Error("픽셀 영역을 확인할 수 없어요.");
    return studioSmallRegionSelection(result.artifact, options);
  } finally {
    worker.dispose();
  }
}
