import { upscaleImageNanopixel, type NanopixelScaleFactor } from "./studio-nanopixel-fractal-upscaler";

export interface StudioNanopixelBrowserUpscaleOptions {
  readonly scale: NanopixelScaleFactor;
  readonly edgeSharpenStrength?: number;
  readonly paperReliefStrength?: number;
  readonly granulationStrength?: number;
  readonly signal?: AbortSignal;
  readonly onProgress?: (completedTiles: number, totalTiles: number) => void;
}

export interface StudioNanopixelBrowserUpscaleResult {
  readonly width: number;
  readonly height: number;
  readonly scale: NanopixelScaleFactor;
  readonly tileCount: number;
  readonly dataUrl: string;
  readonly blob: Blob;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("나노픽셀 업스케일을 취소했어요.", "AbortError");
  }
}

async function loadRgbaFromSrc(
  src: string,
  signal?: AbortSignal,
): Promise<{ width: number; height: number; rgba: Uint8ClampedArray }> {
  throwIfAborted(signal);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = "anonymous";
    const onAbort = () => reject(new DOMException("나노픽셀 업스케일을 취소했어요.", "AbortError"));
    signal?.addEventListener("abort", onAbort, { once: true });
    el.onload = () => {
      signal?.removeEventListener("abort", onAbort);
      resolve(el);
    };
    el.onerror = () => {
      signal?.removeEventListener("abort", onAbort);
      reject(new Error("업스케일할 원본 이미지를 불러오지 못했어요."));
    };
    el.src = src;
  });
  throwIfAborted(signal);
  const width = Math.max(1, img.naturalWidth || img.width);
  const height = Math.max(1, img.naturalHeight || img.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("나노픽셀 업스케일용 2D 캔버스를 열지 못했어요.");
  ctx.drawImage(img, 0, 0, width, height);
  return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
}

export function upscaleCanvasPixelsWithNanopixel(
  sourceRgba: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  options: StudioNanopixelBrowserUpscaleOptions,
): Promise<StudioNanopixelBrowserUpscaleResult> {
  return upscaleRgbaBufferToResult(sourceRgba, sourceWidth, sourceHeight, options);
}

async function upscaleRgbaBufferToResult(
  sourceRgba: Uint8ClampedArray,
  sourceWidth: number,
  sourceHeight: number,
  options: StudioNanopixelBrowserUpscaleOptions,
): Promise<StudioNanopixelBrowserUpscaleResult> {
  throwIfAborted(options.signal);
  const result = upscaleImageNanopixel(
    sourceRgba,
    sourceWidth,
    sourceHeight,
    {
      scale: options.scale,
      tileSize: 256,
      edgeSharpenStrength: options.edgeSharpenStrength ?? 0.55,
      paperReliefStrength: options.paperReliefStrength ?? 0.35,
      granulationStrength: options.granulationStrength ?? 0.25,
      signal: options.signal,
    },
    (_tile, done, total) => {
      options.onProgress?.(done, total);
    },
  );
  throwIfAborted(options.signal);
  const outCanvas = document.createElement("canvas");
  outCanvas.width = result.width;
  outCanvas.height = result.height;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) throw new Error("출력 캔버스를 만들 수 없어요.");
  outCtx.putImageData(new ImageData(new Uint8ClampedArray(result.rgba), result.width, result.height), 0, 0);
  const dataUrl = outCanvas.toDataURL("image/png");
  const blob = await new Promise<Blob>((resolve, reject) => {
    if (typeof outCanvas.toBlob !== "function") {
      resolve(new Blob([], { type: "image/png" }));
      return;
    }
    outCanvas.toBlob((created) => {
      if (created) resolve(created);
      else reject(new Error("PNG 블롭을 만들지 못했어요."));
    }, "image/png");
  });
  return {
    width: result.width,
    height: result.height,
    scale: result.scale,
    tileCount: result.tileCount,
    dataUrl,
    blob,
  };
}

/** Rebelle 8 스타일 프랙탈 + 종이 질감 보존 오프라인 초고해상도 업스케일 (다운로드 0MB). */
export async function upscaleImageUrlWithNanopixel(
  src: string,
  options: StudioNanopixelBrowserUpscaleOptions,
): Promise<StudioNanopixelBrowserUpscaleResult> {
  if (!src) throw new TypeError("이미지 주소가 비어 있어요.");
  const { width, height, rgba } = await loadRgbaFromSrc(src, options.signal);
  return upscaleRgbaBufferToResult(rgba, width, height, options);
}
