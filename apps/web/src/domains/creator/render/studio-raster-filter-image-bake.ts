import { hasActiveImageFilters, type ImageFilterFields } from "./studio-konva-filter-fields";
import type { El, ImageEl } from "../studio-element-model";
import { STUDIO_OFFSCREEN_RASTER_MAX_DIMENSION } from "../workspace/offscreen-raster-worker-protocol";

const IMAGE_FILTER_FIELD_KEYS = [
  "blur", "brightness", "contrast", "grayscale", "sepia", "screentone", "lineart",
  "lineCleanup", "screentoneRemoval", "jpegArtifactReduction", "edgeAwareDenoise",
  "lensBlur", "fieldIrisBlur", "tiltShiftBlur", "selectiveGaussianBlur",
  "differenceOfGaussians", "dustScratches", "tileableBlur",
  "chromatic", "posterize", "noise", "noiseSeed", "saturation", "hue", "temperature",
  "sharpen", "pixelate", "invert", "inkThreshold", "duotoneShadow", "duotoneHighlight",
  "levelsBlack", "levelsWhite", "levelsGamma", "levelsOutBlack", "levelsOutWhite", "levelsCh",
  "curve", "curveCh", "colorBalance", "channelMixer", "selectiveHsl", "vibrance",
  "gradientMap", "photoFilter", "colorToAlpha", "autoAdjust", "clarity", "shadowHighlight",
  "outline", "borderEffect", "glow", "halftone", "grain", "inkWash", "blurFx", "distort",
  "stylize", "glitchFx", "vignetteFx", "filterUnionWave", "filterGallery", "light",
  "sketch", "detail", "exposureAdjustment", "unsharpMask", "morphology", "pixelOffset",
  "convolution", "clouds", "smartFilters", "smartFilterOperations",
] as const satisfies readonly (keyof ImageFilterFields)[];

export type StudioPageFilterImageBaker = (
  element: ImageEl & El,
  signal?: AbortSignal,
) => Promise<string | null>;

export type StudioBakeFilteredImageResult =
  | { readonly ok: true; readonly dataUrl: string }
  | { readonly ok: false };

export function hasActiveStudioImageFilterMask(element: ImageEl & El): boolean {
  if (element.filterMaskEnabled === false) return false;
  return Boolean(element.filterMaskSrc?.trim() || element.filterMaskSurfaceId?.trim());
}

function resolveCurrentOrigin(explicitOrigin?: string): string | null {
  const raw = explicitOrigin
    ?? (typeof globalThis.location === "object" && typeof globalThis.location?.origin === "string"
      ? globalThis.location.origin
      : null);
  if (!raw || raw === "null") return null;
  try {
    const parsed = new URL(raw);
    return parsed.origin !== "null" ? parsed.origin : null;
  } catch {
    return null;
  }
}

export function isBakeableStudioImageSource(
  src: string,
  explicitOrigin?: string,
): boolean {
  const trimmed = src.trim();
  if (!trimmed) return false;
  if (/^data:image\//iu.test(trimmed)) return true;
  if (trimmed.startsWith("/")) {
    return !trimmed.startsWith("//") && !trimmed.startsWith("/\\");
  }
  const currentOrigin = resolveCurrentOrigin(explicitOrigin);
  if (trimmed.startsWith("blob:")) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.origin === "null") return false;
      return currentOrigin === null ? true : parsed.origin === currentOrigin;
    } catch {
      return false;
    }
  }
  if (/^https?:/iu.test(trimmed)) {
    if (!currentOrigin) return false;
    try {
      return new URL(trimmed).origin === currentOrigin;
    } catch {
      return false;
    }
  }
  return false;
}

export function stripStudioImageFilterFields(element: ImageEl & El): ImageEl & El {
  const clone = { ...element } as Record<string, unknown>;
  for (const key of IMAGE_FILTER_FIELD_KEYS) {
    Reflect.deleteProperty(clone, key);
  }
  Reflect.deleteProperty(clone, "filterMaskSrc");
  Reflect.deleteProperty(clone, "filterMaskEnabled");
  Reflect.deleteProperty(clone, "filterMaskSurfaceId");
  return clone as unknown as ImageEl & El;
}

function loadImageElement(src: string, signal?: AbortSignal): Promise<HTMLImageElement | null> {
  if (typeof Image === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve(null); return; }
    const img = new Image();
    img.decoding = "async";
    const cleanup = () => {
      img.onload = null;
      img.onerror = null;
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => { cleanup(); resolve(null); };
    signal?.addEventListener("abort", onAbort, { once: true });
    img.onload = () => { cleanup(); resolve(img); };
    img.onerror = () => { cleanup(); resolve(null); };
    img.src = src;
  });
}

export async function bakeFilteredImageInBrowser(
  element: ImageEl & El,
  signal?: AbortSignal,
): Promise<StudioBakeFilteredImageResult> {
  if (
    typeof document === "undefined"
    || hasActiveStudioImageFilterMask(element)
    || !isBakeableStudioImageSource(element.src)
  ) {
    return { ok: false };
  }
  const img = await loadImageElement(element.src, signal);
  if (!img || signal?.aborted) return { ok: false };
  const rawW = img.naturalWidth > 0 ? img.naturalWidth : Math.max(1, Math.round(element.width));
  const rawH = img.naturalHeight > 0 ? img.naturalHeight : Math.max(1, Math.round(element.height));
  const maxDim = STUDIO_OFFSCREEN_RASTER_MAX_DIMENSION;
  const scale = Math.min(1, maxDim / Math.max(1, rawW, rawH));
  const width = Math.max(1, Math.round(rawW * scale));
  const height = Math.max(1, Math.round(rawH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return { ok: false };
    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const { applyImageFilters, buildImageFilters, registerStudioKonvaFilters } = await import("./studio-konva-filters");
    if (signal?.aborted) return { ok: false };
    const konva = { Filters: {} };
    registerStudioKonvaFilters(konva);
    const built = buildImageFilters(element, konva);
    if (built.filters.length > 0) {
      applyImageFilters(imageData, built.filters, built.attrs);
      ctx.putImageData(imageData, 0, 0);
    }
    const dataUrl = canvas.toDataURL("image/png");
    return dataUrl.startsWith("data:image/png;base64,") ? { ok: true, dataUrl } : { ok: false };
  } catch {
    return { ok: false };
  } finally {
    canvas.width = 1;
    canvas.height = 1;
  }
}

/**
 * 페이지 필터를 중첩할 때 이미 커밋된 필터 ImageEl의 실시간 픽셀 필터를
 * SVG 직렬화 전에 오프스크린 캔버스에 구워 1차 필터 결과를 그대로 보존한다.
 */
export async function bakeFilteredImagesForPageFilterExport(
  elements: readonly El[],
  options?: {
    readonly signal?: AbortSignal;
    readonly bakeFilteredImage?: StudioPageFilterImageBaker;
  },
): Promise<readonly El[]> {
  let hasFilteredImage = false;
  for (const element of elements) {
    if (element.type === "image" && hasActiveImageFilters(element)) {
      hasFilteredImage = true;
      break;
    }
  }
  if (!hasFilteredImage) return elements;
  const bake: StudioPageFilterImageBaker = options?.bakeFilteredImage
    ?? (async (element, signal) => {
      const baked = await bakeFilteredImageInBrowser(element, signal);
      return baked.ok ? baked.dataUrl : null;
    });
  return Promise.all(
    elements.map(async (element) => {
      if (element.type !== "image" || !hasActiveImageFilters(element)) return element;
      if (hasActiveStudioImageFilterMask(element) || !isBakeableStudioImageSource(element.src)) {
        return element;
      }
      const bakedSrc = await bake(element, options?.signal);
      if (!bakedSrc || !bakedSrc.startsWith("data:image/png;base64,")) return element;
      return { ...stripStudioImageFilterFields(element), src: bakedSrc };
    }),
  );
}
