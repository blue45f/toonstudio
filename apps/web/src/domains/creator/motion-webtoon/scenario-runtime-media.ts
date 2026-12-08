import {
  inspectStrictJpegDimensions,
  inspectStrictStaticWebpDimensions,
} from "@toonstudio/contracts/strict-raster-image-inspector";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";

function dimensions(width: number, height: number): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 16_384 ||
    height > 16_384 ||
    width * height > 16_777_216
  )
    throw new Error("생성 이미지·영상의 화면 크기 제한을 넘었어요.");
}
export function inspectScenarioImage(
  bytes: Uint8Array,
  mime: string
): { readonly width: number; readonly height: number } {
  let size: { readonly width: number; readonly height: number };
  if (mime === "image/png") {
    if (bytes.length < 24) throw new Error("생성 PNG가 잘렸어요.");
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    size = {
      width: view.getUint32(16, false),
      height: view.getUint32(20, false),
    };
    dimensions(size.width, size.height);
    inspectStudioPngStructure(bytes, size.width, size.height);
  } else if (mime === "image/jpeg") size = inspectStrictJpegDimensions(bytes);
  else if (mime === "image/webp")
    size = inspectStrictStaticWebpDimensions(bytes);
  else throw new Error("PNG·JPEG·WebP 이미지만 지원해요.");
  dimensions(size.width, size.height);
  return size;
}
function dataUrl(bytes: Uint8Array, mime: string): string {
  const parts: string[] = [];
  for (let offset = 0; offset < bytes.length; offset += 8192)
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 8192)));
  return `data:${mime};base64,${btoa(parts.join(""))}`;
}
async function browserImageSize(
  blob: Blob,
  signal?: AbortSignal
): Promise<{ width: number; height: number }> {
  signal?.throwIfAborted();
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(blob);
    try {
      signal?.throwIfAborted();
      return { width: bitmap.width, height: bitmap.height };
    } finally {
      bitmap.close();
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      const cleanup = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", aborted);
        img.onload = null;
        img.onerror = null;
        img.src = "";
      };
      const fail = (error: unknown): void => {
        cleanup();
        reject(error);
      };
      const aborted = (): void =>
        fail(signal?.reason ?? new DOMException("취소", "AbortError"));
      const timer = setTimeout(
        () => fail(new Error("생성 이미지 디코딩 시간이 초과되었어요.")),
        15_000
      );
      img.onload = () => {
        const size = { width: img.naturalWidth, height: img.naturalHeight };
        cleanup();
        resolve(size);
      };
      img.onerror = () =>
        fail(new Error("생성 이미지 파일을 디코딩하지 못했어요."));
      signal?.addEventListener("abort", aborted, { once: true });
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
export async function validatedScenarioImage(
  bytes: Uint8Array<ArrayBuffer>,
  mime: string,
  signal?: AbortSignal
): Promise<string> {
  const size = inspectScenarioImage(bytes, mime);
  const decoded = await browserImageSize(
    new Blob([bytes], { type: mime }),
    signal
  );
  if (decoded.width !== size.width || decoded.height !== size.height)
    throw new Error("생성 이미지 헤더와 실제 화면 크기가 달라요.");
  signal?.throwIfAborted();
  return dataUrl(bytes, mime);
}

function videoSignature(bytes: Uint8Array, mime: string): boolean {
  if (mime === "video/webm")
    return (
      bytes.length > 16 &&
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3 &&
      new TextDecoder("latin1").decode(bytes.subarray(0, 256)).includes("webm")
    );
  if (mime !== "video/mp4" || bytes.length < 16) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (
    let position = 0, boxes = 0;
    position + 12 <= bytes.length && boxes < 8;
    boxes += 1
  ) {
    const size = view.getUint32(position, false);
    if (size < 8 || position + size > bytes.length) return false;
    if (
      bytes[position + 4] === 0x66 &&
      bytes[position + 5] === 0x74 &&
      bytes[position + 6] === 0x79 &&
      bytes[position + 7] === 0x70
    )
      return size >= 16;
    position += size;
  }
  return false;
}
export async function validatedScenarioVideo(
  bytes: Uint8Array<ArrayBuffer>,
  mime: string,
  signal?: AbortSignal
): Promise<string> {
  signal?.throwIfAborted();
  if (!videoSignature(bytes, mime))
    throw new Error("생성 파일이 유효한 MP4·WebM 영상이 아니에요.");
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    await new Promise<void>((resolve, reject) => {
      let metadataValid = false;
      const video = document.createElement("video");
      video.muted = true;
      video.preload = "auto";
      const cleanup = (): void => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", aborted);
        video.onloadedmetadata = null;
        video.onloadeddata = null;
        video.onerror = null;
        video.pause();
        video.removeAttribute("src");
        video.load();
      };
      const fail = (error: unknown): void => {
        cleanup();
        reject(error);
      };
      const aborted = (): void =>
        fail(signal?.reason ?? new DOMException("취소", "AbortError"));
      const timer = setTimeout(
        () => fail(new Error("영상 재생 확인 시간이 초과되었어요.")),
        15_000
      );
      video.onloadedmetadata = () => {
        try {
          dimensions(video.videoWidth, video.videoHeight);
          if (
            !Number.isFinite(video.duration) ||
            video.duration <= 0 ||
            video.duration > 120
          )
            throw new Error("영상 길이는 120초 이하여야 해요.");
          metadataValid = true;
        } catch (error) {
          fail(error);
        }
      };
      video.onloadeddata = () => {
        if (!metadataValid) {
          fail(new Error("영상 메타데이터를 확인하지 못했어요."));
          return;
        }
        cleanup();
        resolve();
      };
      video.onerror = () =>
        fail(new Error("생성 영상의 첫 화면을 디코딩하지 못했어요."));
      signal?.addEventListener("abort", aborted, { once: true });
      video.src = url;
    });
    signal?.throwIfAborted();
    return url;
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}
