/** 실제 이미지 픽셀로 컷을 검출하고, 사용자가 검수한 영역만 원본 크기로 자른다. */
import { detectSketchCuts, type SketchCutCandidate, type SketchGrayGrid } from "../studio-sketch-storyboard";
import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";
import { storyImageText as t } from "./story-image-copy";
import { isStoryRasterDataUrl, MAX_STORY_IMAGE_BYTES } from "./story-image-model";
import { readStoryImageFileDetails } from "./story-image-raster";

export interface PreparedContiPanelImage {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
}

function loadContiPageImage(dataUrl: string, signal?: AbortSignal): Promise<HTMLImageElement> {
  signal?.throwIfAborted();
  const error = () => new Error(t("콘티 이미지를 해독하지 못했어요.", "Could not decode the storyboard image."));
  if (!isStoryRasterDataUrl(dataUrl)) return Promise.reject(error());
  return new Promise((resolve, reject) => {
    const image = new Image();
    const cleanup = () => {
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      signal?.removeEventListener("abort", abort);
    };
    const fail = () => { cleanup(); image.removeAttribute("src"); reject(error()); };
    const abort = () => { cleanup(); image.removeAttribute("src"); reject(signal?.reason); };
    const timer = setTimeout(fail, 15_000);
    image.onload = () => {
      if (!image.naturalWidth || !image.naturalHeight) { fail(); return; }
      cleanup();
      resolve(image);
    };
    image.onerror = fail;
    signal?.addEventListener("abort", abort, { once: true });
    image.src = dataUrl;
  });
}

function readContiPixelGrid(image: HTMLImageElement): SketchGrayGrid {
  const scale = Math.min(1, 512 / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  try {
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error(t("이 기기에서 콘티 픽셀을 읽을 수 없어요.", "This device cannot read storyboard pixels."));
    context.drawImage(image, 0, 0, width, height);
    const rgba = context.getImageData(0, 0, width, height).data;
    const data = new Uint8ClampedArray(width * height);
    for (let i = 0; i < data.length; i += 1) {
      const off = i * 4;
      const alpha = (rgba[off + 3] ?? 0) / 255;
      const lum = 0.299 * (rgba[off] ?? 255) + 0.587 * (rgba[off + 1] ?? 255) + 0.114 * (rgba[off + 2] ?? 255);
      data[i] = Math.round(lum * alpha + 255 * (1 - alpha));
    }
    return { width, height, data };
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function decodeContiPageToDraft(
  file: File,
  seq: number,
  signal?: AbortSignal,
): Promise<HandDrawnContiPageDraft> {
  const { dataUrl, width, height } = await readStoryImageFileDetails(file, signal);
  const image = await loadContiPageImage(dataUrl, signal);
  try {
    const grid = readContiPixelGrid(image);
    const detected = detectSketchCuts(grid, { sensitivity: 50 });
    if (detected.cuts.length === 0) throw new Error(t(
      "콘티 이미지에서 읽을 수 있는 선을 찾지 못했어요. 원본을 확인해 주세요.",
      "No visible lines were found in the storyboard image. Check the source image.",
    ));
    return {
      pageId: `conti-page-${Date.now().toString(36)}-${seq}`,
      fileName: file.name,
      pageDataUrl: dataUrl,
      width,
      height,
      grid,
      sensitivity: 50,
      cuts: detected.cuts,
    };
  } finally {
    image.removeAttribute("src");
  }
}

function pixelBounds(rect: SketchCutCandidate["rect"], width: number, height: number) {
  if (![rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)) return null;
  const left = Math.max(0, Math.floor(rect.x * width));
  const top = Math.max(0, Math.floor(rect.y * height));
  const right = Math.min(width, Math.ceil((rect.x + rect.width) * width));
  const bottom = Math.min(height, Math.ceil((rect.y + rect.height) * height));
  if (right <= left || bottom <= top) return null;
  return { left, top, width: right - left, height: bottom - top };
}

function encodeContiCanvas(canvas: HTMLCanvasElement, signal: AbortSignal): Promise<string> {
  const fail = () => new Error(t(
    "컷을 PNG로 저장할 수 없어요. 컷 영역이나 이미지 크기를 줄여 다시 시도해 주세요.",
    "Could not encode the panel as PNG. Try a smaller crop or source image.",
  ));
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (signal.aborted) { reject(signal.reason); return; }
      if (!blob || blob.type !== "image/png" || !blob.size || blob.size > MAX_STORY_IMAGE_BYTES) {
        reject(fail());
        return;
      }
      const reader = new FileReader();
      const abort = () => { reader.abort(); reject(signal.reason); };
      reader.onloadend = () => {
        signal.removeEventListener("abort", abort);
        if (signal.aborted) reject(signal.reason);
        else if (isStoryRasterDataUrl(reader.result)) resolve(reader.result);
        else reject(fail());
      };
      signal.addEventListener("abort", abort, { once: true });
      reader.readAsDataURL(blob);
    }, "image/png");
  });
}

/** 순서대로 한 쪽씩 해독하고 PNG 인코딩 사이에 브라우저에 제어권을 돌려준다. */
export async function prepareContiPanelImages(
  pages: readonly HandDrawnContiPageDraft[],
  signal: AbortSignal,
  maxTotalCharacters = Number.MAX_SAFE_INTEGER,
): Promise<(page: HandDrawnContiPageDraft, cut: SketchCutCandidate) => PreparedContiPanelImage | null> {
  const crops = new Map<string, Map<string, PreparedContiPanelImage>>();
  let totalCharacters = 0;
  for (const page of pages) {
    signal.throwIfAborted();
    if (!page.cuts.length) continue;
    const image = await loadContiPageImage(page.pageDataUrl, signal);
    const canvas = document.createElement("canvas");
    try {
      const context = canvas.getContext("2d");
      if (!context) throw new Error(t("이 기기에서 콘티 컷을 자를 수 없어요.", "This device cannot crop storyboard panels."));
      const images = new Map<string, PreparedContiPanelImage>();
      for (const cut of page.cuts) {
        signal.throwIfAborted();
        const crop = pixelBounds(cut.rect, image.naturalWidth, image.naturalHeight);
        if (!crop) throw new Error(t("컷 영역이 비어 있어요. 컷 경계를 다시 확인해 주세요.", "A panel crop is empty. Check its borders."));
        canvas.width = crop.width;
        canvas.height = crop.height;
        context.drawImage(image, crop.left, crop.top, crop.width, crop.height, 0, 0, crop.width, crop.height);
        const dataUrl = await encodeContiCanvas(canvas, signal);
        totalCharacters += dataUrl.length;
        if (totalCharacters > maxTotalCharacters) throw new Error(t(
          "콘티 컷의 전체 저장 용량이 커요. 회차를 나눠 주세요.",
          "The cropped storyboard exceeds the storage limit. Split it into episodes.",
        ));
        images.set(cut.id, { dataUrl, width: crop.width, height: crop.height });
      }
      crops.set(page.pageId, images);
    } finally {
      image.removeAttribute("src");
      canvas.width = 0;
      canvas.height = 0;
    }
  }
  return (page, cut) => crops.get(page.pageId)?.get(cut.id) ?? null;
}
