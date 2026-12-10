import { STUDIO_BG3D_BACKPLATE_MAX_BYTES, STUDIO_BG3D_BACKPLATE_MAX_PIXELS, STUDIO_BG3D_BACKPLATE_MAX_SIDE } from "../contracts/studio-bg3d-scenery-settings";

export interface StudioBg3dBackplateImageHeader { readonly mime: "image/png" | "image/jpeg"; readonly width: number; readonly height: number }

function dimensions(mime: StudioBg3dBackplateImageHeader["mime"], width: number, height: number): StudioBg3dBackplateImageHeader {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1
    || width > STUDIO_BG3D_BACKPLATE_MAX_SIDE || height > STUDIO_BG3D_BACKPLATE_MAX_SIDE
    || width * height > STUDIO_BG3D_BACKPLATE_MAX_PIXELS) throw new TypeError("배경 이미지는 한 변 8192px, 총 1677만 화소 이하여야 해요.");
  return { mime, width, height };
}

/** 압축 본문을 디코드하기 전에 매직·헤더·바이트·화소 예산을 확인한다. */
export function inspectStudioBg3dBackplateImage(bytes: Uint8Array): StudioBg3dBackplateImageHeader {
  if (bytes.byteLength < 24 || bytes.byteLength > STUDIO_BG3D_BACKPLATE_MAX_BYTES) throw new TypeError("배경 이미지는 8MiB 이하의 PNG 또는 JPEG여야 해요.");
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a) {
    if (data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452) throw new TypeError("PNG 헤더가 올바르지 않아요.");
    return dimensions("image/png", data.getUint32(16), data.getUint32(20));
  }
  if (data.getUint16(0) === 0xffd8) {
    let offset = 2;
    while (offset + 4 <= bytes.byteLength) {
      if (bytes[offset] !== 0xff) break;
      while (offset < bytes.byteLength && bytes[offset] === 0xff) offset += 1;
      const marker = bytes[offset]; offset += 1;
      if (marker === undefined || marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.byteLength) break;
      const size = data.getUint16(offset);
      if (size < 2 || offset + size > bytes.byteLength) break;
      if ([0xc0, 0xc1, 0xc2].includes(marker)) {
        if (size < 8) break;
        return dimensions("image/jpeg", data.getUint16(offset + 5), data.getUint16(offset + 3));
      }
      offset += size;
    }
  }
  throw new TypeError("지원하는 PNG/JPEG 이미지 헤더를 찾지 못했어요.");
}

export interface StudioBg3dDecodedBackplate {
  readonly image: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  close(): void;
}

export async function decodeStudioBg3dBackplateImage(blob: Blob, signal?: AbortSignal): Promise<StudioBg3dDecodedBackplate> {
  signal?.throwIfAborted();
  if (typeof createImageBitmap === "function") {
    const image = await createImageBitmap(blob, { imageOrientation: "from-image", premultiplyAlpha: "none" });
    if (signal?.aborted) { image.close(); signal.throwIfAborted(); }
    try { dimensions(blob.type === "image/jpeg" ? "image/jpeg" : "image/png", image.width, image.height); }
    catch (error) { image.close(); throw error; }
    return { image, width: image.width, height: image.height, close: () => image.close() };
  }
  const url = URL.createObjectURL(blob);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => {
      const cleanup = () => { image.onload = null; image.onerror = null; signal?.removeEventListener("abort", abort); };
      const abort = () => { cleanup(); image.src = ""; reject(signal?.reason ?? new DOMException("이미지 읽기를 취소했어요.", "AbortError")); };
      image.onload = () => { cleanup(); resolve(); };
      image.onerror = () => { cleanup(); reject(new TypeError("배경 이미지 디코딩에 실패했어요.")); };
      signal?.addEventListener("abort", abort, { once: true });
      image.src = url;
      if (signal?.aborted) abort();
    });
    dimensions(blob.type === "image/jpeg" ? "image/jpeg" : "image/png", image.naturalWidth, image.naturalHeight);
    return { image, width: image.naturalWidth, height: image.naturalHeight, close: () => { image.src = ""; } };
  } finally { URL.revokeObjectURL(url); }
}

/** EXIF 방향·색상 프로파일·애니메이션을 첫 표시 프레임의 정적 PNG로 고정한다. */
export async function normalizeStudioBg3dBackplateUpload(file: Blob, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
  if (file.size > STUDIO_BG3D_BACKPLATE_MAX_BYTES) throw new TypeError("배경 이미지는 8MiB 이하여야 해요.");
  signal?.throwIfAborted();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const header = inspectStudioBg3dBackplateImage(bytes);
  const decoded = await decodeStudioBg3dBackplateImage(new Blob([bytes], { type: header.mime }), signal);
  const canvas = document.createElement("canvas");
  try {
    canvas.width = decoded.width; canvas.height = decoded.height;
    const context = canvas.getContext("2d");
    if (!context) throw new TypeError("배경 이미지를 준비할 2D 캔버스를 사용할 수 없어요.");
    context.drawImage(decoded.image, 0, 0);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new TypeError("배경 이미지를 PNG로 저장하지 못했어요.")), "image/png"));
    signal?.throwIfAborted();
    if (blob.size > STUDIO_BG3D_BACKPLATE_MAX_BYTES) throw new TypeError("방향을 정리한 PNG가 8MiB를 넘어요. 이미지 크기를 줄여 주세요.");
    const normalized = new Uint8Array(await blob.arrayBuffer());
    inspectStudioBg3dBackplateImage(normalized);
    signal?.throwIfAborted();
    return normalized;
  } finally { decoded.close(); canvas.width = 0; canvas.height = 0; }
}
