/**
 * 레이어 퀵 액션 실행기의 브라우저 기본 의존성.
 *
 * - 디코드: loadPixelEditImage → 해상도 한도 확인(캔버스를 만들기 전) → 자연 해상도 캔버스 → getImageData.
 *   쓴 캔버스는 곧바로 0×0으로 줄여 백킹 메모리를 돌려준다.
 * - 인코드: 같은 버퍼를 감싼 ImageData → putImageData → toBlob PNG(encodeStudioPixelEditCanvasPng).
 * - 모델: wasm64/onnx-foreground(U²-Net-p, 같은 출처 자산·sha256 고정)를 처음 쓸 때만 동적 import한다.
 *   네트워크로 내보내는 픽셀은 없다(추론은 브라우저 안에서만 돈다).
 */
import {
  createPixelEditCanvas,
  loadPixelEditImage,
  studioCanvasDecodedPixelLimit,
} from "../canvas/studio-canvas-image-io";
import { encodeStudioPixelEditCanvasPng, yieldStudioMainThread } from "../workspace/pixel-edit-async";
import {
  StudioQuickActionError,
  type StudioQuickActionRaster,
  type StudioQuickActionRunnerDeps,
} from "./studio-layer-quick-action-runner";

import type { StudioForegroundConfidenceMask } from "../workspace/bg-remove";

/** 피사체 모델 입력과 같은 축 한도(wasm64/onnx-foreground 입력 규약). */
export const STUDIO_LAYER_QUICK_ACTION_MAX_AXIS = 8192;

export function fitsStudioQuickActionLimit(width: number, height: number, maxPixels: number): boolean {
  return (
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= STUDIO_LAYER_QUICK_ACTION_MAX_AXIS &&
    height <= STUDIO_LAYER_QUICK_ACTION_MAX_AXIS &&
    width * height <= maxPixels
  );
}

type StudioQuickActionSegmenter = (
  src: string,
  options: { readonly signal?: AbortSignal },
) => Promise<StudioForegroundConfidenceMask>;

export interface StudioQuickActionBrowserDepsOptions {
  readonly maxPixels?: () => number;
  readonly loadImage?: (src: string, signal: AbortSignal) => Promise<HTMLImageElement>;
  readonly createCanvas?: typeof createPixelEditCanvas;
  readonly loadSegmenter?: () => Promise<StudioQuickActionSegmenter>;
}

async function loadDefaultSegmenter(): Promise<StudioQuickActionSegmenter> {
  const foreground = await import("../wasm64/onnx-foreground");
  return foreground.getGeneralForegroundConfidenceMask;
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

function toImageData(ctx: CanvasRenderingContext2D, raster: StudioQuickActionRaster): ImageData {
  if (typeof ImageData === "function" && raster.data.buffer instanceof ArrayBuffer) {
    // 같은 버퍼를 감싼다(복사 없음). SharedArrayBuffer가 아닌 것은 바로 위에서 확인했다.
    return new ImageData(raster.data as Uint8ClampedArray<ArrayBuffer>, raster.width, raster.height);
  }
  const imageData = ctx.createImageData(raster.width, raster.height);
  imageData.data.set(raster.data);
  return imageData;
}

export function createStudioQuickActionBrowserDeps(
  options: StudioQuickActionBrowserDepsOptions = {},
): StudioQuickActionRunnerDeps {
  const maxPixels = options.maxPixels ?? studioCanvasDecodedPixelLimit;
  const loadImage = options.loadImage ?? loadPixelEditImage;
  const createCanvas = options.createCanvas ?? createPixelEditCanvas;
  const loadSegmenter = options.loadSegmenter ?? loadDefaultSegmenter;
  return {
    async decode(src, signal) {
      const image = await loadImage(src, signal);
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!fitsStudioQuickActionLimit(width, height, maxPixels())) throw new StudioQuickActionError("too-large");
      const surface = createCanvas(width, height);
      if (!surface) throw new StudioQuickActionError("decode-failed");
      try {
        surface.ctx.clearRect(0, 0, width, height);
        surface.ctx.drawImage(image, 0, 0, width, height);
        const { data } = surface.ctx.getImageData(0, 0, width, height);
        return { width, height, data };
      } finally {
        releaseCanvas(surface.canvas);
      }
    },
    async encode(raster, signal) {
      const surface = createCanvas(raster.width, raster.height);
      if (!surface) throw new StudioQuickActionError("encode-failed");
      try {
        surface.ctx.putImageData(toImageData(surface.ctx, raster), 0, 0);
        return await encodeStudioPixelEditCanvasPng(surface.canvas, { signal });
      } finally {
        releaseCanvas(surface.canvas);
      }
    },
    async segment(src, signal) {
      const segment = await loadSegmenter();
      return segment(src, { signal });
    },
    yieldToUi: yieldStudioMainThread,
  };
}
