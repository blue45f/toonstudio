import { isStoryRasterDataUrl, MAX_STORY_IMAGE_BYTES } from "./story-image-model";
import { storyImageText as t } from "./story-image-copy";

export function assertStoryImageNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
}

/** 원본 바이트는 변환하지 않고 실제 브라우저 해독으로 크기와 손상 여부를 확인한다. */
export function decodeStoryImage(dataUrl: string, signal?: AbortSignal): Promise<{ width: number; height: number }> {
  assertStoryImageNotAborted(signal);
  if (!isStoryRasterDataUrl(dataUrl)) return Promise.reject(new Error(t("PNG·JPEG·WebP 원본 이미지(최대 12MiB)가 필요해요.", "An embedded PNG, JPEG or WebP image up to 12 MiB is required.")));
  return new Promise((resolve, reject) => {
    const img = new Image();
    const cleanup = () => { clearTimeout(timer); img.onload = null; img.onerror = null; signal?.removeEventListener("abort", abort); };
    const fail = () => { cleanup(); reject(new Error(t("이미지를 해독하지 못했어요. 원본 파일을 확인해 주세요.", "Could not decode the image. Check the original file."))); };
    const abort = () => { cleanup(); img.src = ""; reject(new DOMException("Aborted", "AbortError")); };
    const timer = setTimeout(fail, 15_000);
    img.onload = () => {
      const width = img.naturalWidth; const height = img.naturalHeight;
      if (!width || !height || width > 16_384 || height > 16_384 || width * height > 64_000_000) { fail(); return; }
      cleanup(); resolve({ width, height });
    };
    img.onerror = fail; signal?.addEventListener("abort", abort, { once: true }); img.src = dataUrl;
  });
}

export async function readStoryImageFileDetails(file: File, signal?: AbortSignal): Promise<{ dataUrl: string; width: number; height: number }> {
  assertStoryImageNotAborted(signal);
  if (!file.size || file.size > MAX_STORY_IMAGE_BYTES || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    throw new Error(t("PNG·JPEG·WebP 파일을 12MiB 이하로 선택해 주세요.", "Choose a PNG, JPEG or WebP file no larger than 12 MiB."));
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    const cleanup = () => signal?.removeEventListener("abort", abort);
    const abort = () => { reader.abort(); cleanup(); reject(new DOMException("Aborted", "AbortError")); };
    reader.onload = () => { cleanup(); if (typeof reader.result === "string") resolve(reader.result); else reject(new Error("Invalid image data")); };
    reader.onerror = () => { cleanup(); reject(reader.error ?? new Error("Image read failed")); };
    signal?.addEventListener("abort", abort, { once: true }); reader.readAsDataURL(file);
  });
  return { dataUrl, ...await decodeStoryImage(dataUrl, signal) };
}

export async function readStoryImageFile(file: File, signal?: AbortSignal): Promise<string> {
  return (await readStoryImageFileDetails(file, signal)).dataUrl;
}
