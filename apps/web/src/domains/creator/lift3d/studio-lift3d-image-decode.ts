/**
 * Studio Lift 3D — 업로드한 이미지 파일을 파이프라인이 먹는 RGBA 로 푸는 브라우저 경계.
 *
 * 디코드 자체는 브라우저 API 가 하지만, "얼마나 크게 풀 것인가"와 "어떤 형식을 텍스처로
 * 실어보낼 것인가"는 순수 함수로 떼어 뒀다. 그 두 판단이 결과 품질과 메모리를 좌우한다.
 */

import {
  STUDIO_LIFT3D_LIMITS,
  type StudioLift3dSourceImage,
  type StudioLift3dTexture,
} from "./studio-lift3d-contract";

export const STUDIO_LIFT3D_ACCEPTED_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
] as const;

/**
 * 형상 분석에 필요한 RGBA만 이 크기로 줄인다. 원고 소품의 텍스처는 원래 해상도를 유지한다.
 */
export const STUDIO_LIFT3D_DECODE_MAX_DIMENSION = 1600;

export function studioLift3dTextureMimeType(
  type: string | undefined,
): StudioLift3dTexture["mimeType"] | null {
  return (STUDIO_LIFT3D_ACCEPTED_MIME_TYPES as readonly string[]).includes(type ?? "")
    ? type as StudioLift3dTexture["mimeType"]
    : null;
}

/** 종횡비를 지키면서 한 변이 상한을 넘지 않는 디코드 크기. 확대는 하지 않는다. */
export function studioLift3dDecodeSize(
  width: number,
  height: number,
  maxDimension: number = STUDIO_LIFT3D_DECODE_MAX_DIMENSION,
): { readonly width: number; readonly height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxDimension) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

export interface StudioLift3dDecodedFile {
  readonly source: StudioLift3dSourceImage;
  /** 화면 미리보기용 바이트. 원고 소품에는 정리한 PNG만 남긴다. */
  readonly bytes: Uint8Array;
  readonly mimeType: StudioLift3dTexture["mimeType"];
  /** 일반 업로드는 한도를 넘으면 형상만 내보낸다. 원고 소품은 텍스처가 필수다. */
  readonly texture: StudioLift3dTexture | null;
  readonly fileName: string;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
}

export type StudioLift3dDecodeErrorCode =
  | "decode-failed"
  | "too-large"
  | "too-narrow"
  | "too-small"
  | "unsupported-type";

export class StudioLift3dDecodeError extends Error {
  readonly code: StudioLift3dDecodeErrorCode;

  constructor(code: StudioLift3dDecodeErrorCode, message: string) {
    super(message);
    this.name = "StudioLift3dDecodeError";
    this.code = code;
  }
}

const DECODE_ERROR_MESSAGES: Readonly<Record<StudioLift3dDecodeErrorCode, string>> = Object.freeze({
  "decode-failed": "이미지를 읽지 못했어요. 파일이 손상되지 않았는지 확인해 주세요.",
  "too-large": "이미지가 너무 커요. 한 변 8192px, 32MP 이하로 줄여 주세요.",
  "too-narrow": "가로세로 비가 너무 극단적이에요. 긴 스트립은 장면 단위로 잘라서 올려 주세요.",
  "too-small": "이미지가 너무 작아요. 한 변 8px 이상이어야 해요.",
  "unsupported-type": "PNG · JPEG · WebP 이미지만 변환할 수 있어요.",
});

export function studioLift3dDecodeErrorMessage(code: StudioLift3dDecodeErrorCode): string {
  return DECODE_ERROR_MESSAGES[code];
}

interface StudioLift3dDecodeOptions {
  /** 원고 소품으로 직접 받은 PNG는 보이는 픽셀만 새 파일에 담는다. */
  readonly cleanPngTexture?: boolean;
  readonly signal?: AbortSignal;
}

function decodeFailure() {
  return new StudioLift3dDecodeError("decode-failed", DECODE_ERROR_MESSAGES["decode-failed"]);
}

function checkedDecodeSize(width: number, height: number, cleanPng: boolean) {
  const { maxSourceDimension, maxSourcePixels, minSourceDimension } = STUDIO_LIFT3D_LIMITS;
  if (width < minSourceDimension || height < minSourceDimension) {
    throw new StudioLift3dDecodeError("too-small", DECODE_ERROR_MESSAGES["too-small"]);
  }
  if (width > maxSourceDimension || height > maxSourceDimension || width * height > maxSourcePixels) {
    throw new StudioLift3dDecodeError("too-large", DECODE_ERROR_MESSAGES["too-large"]);
  }
  // 원고 소품은 원래 크기의 캔버스도 필요하므로 추출기와 같은 픽셀 예산을 지킨다.
  if (cleanPng && width * height > 4096 * 4096) {
    throw new StudioLift3dDecodeError("too-large", "소품 그림의 전체 픽셀 수를 4096 × 4096 이하로 줄여 주세요.");
  }
  const size = studioLift3dDecodeSize(width, height);
  // 8192×30 같은 스트립은 축소하면 한 변이 8px보다 작아진다.
  if (size.width < minSourceDimension || size.height < minSourceDimension) {
    throw new StudioLift3dDecodeError("too-narrow", DECODE_ERROR_MESSAGES["too-narrow"]);
  }
  return size;
}

function checkPngLength(length: number) {
  if (length > STUDIO_LIFT3D_LIMITS.maxTextureBytes) {
    throw new StudioLift3dDecodeError("too-large", "소품 PNG가 16MB를 넘어요. 그림 크기를 줄여 주세요.");
  }
  if (length < 57) throw decodeFailure();
}

function pngDimensions(header: DataView) {
  if (header.byteLength < 24 || header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a
    || header.getUint32(8) !== 13 || header.getUint32(12) !== 0x49484452) throw decodeFailure();
  return { width: header.getUint32(16), height: header.getUint32(20) };
}

function clearHiddenRgb(pixels: Uint8ClampedArray) {
  let changed = false;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0 && (pixels[i] || pixels[i + 1] || pixels[i + 2])) {
      pixels[i] = 0;
      pixels[i + 1] = 0;
      pixels[i + 2] = 0;
      changed = true;
    }
  }
  return changed;
}

/** 원본 파일을 복사하지 않는다. 새 캔버스의 픽셀에서만 PNG를 만든다. */
async function encodeCleanPng(canvas: HTMLCanvasElement, signal?: AbortSignal) {
  signal?.throwIfAborted();
  // 브라우저 압축 자체는 중단할 수 없어도 원고를 닫으면 표면을 즉시 놓고 결과를 버린다.
  let cancel: (() => void) | undefined;
  const blob = await new Promise<Blob | null>((resolve) => {
    cancel = () => resolve(null);
    signal?.addEventListener("abort", cancel, { once: true });
    canvas.toBlob(resolve, "image/png");
  }).finally(() => {
    if (cancel) signal?.removeEventListener("abort", cancel);
  });
  signal?.throwIfAborted();
  if (blob?.type !== "image/png") throw decodeFailure();
  checkPngLength(blob.size);
  const buffer = await blob.arrayBuffer();
  signal?.throwIfAborted();
  const { width, height } = pngDimensions(new DataView(buffer));
  if (buffer.byteLength !== blob.size || width !== canvas.width || height !== canvas.height) {
    throw decodeFailure();
  }
  return new Uint8Array(buffer);
}

/**
 * 파일 하나를 RGBA 원본과 텍스처 바이트로 푼다.
 *
 * 알파를 지켜야 하므로 캔버스는 `willReadFrequently` + 기본 알파 조합으로 쓰고, 배경을 칠하지
 * 않는다. 배경을 칠하면 컷아웃 PNG 의 실루엣이 그 순간 사라진다.
 */
export async function decodeStudioLift3dFile(
  file: File,
  { cleanPngTexture = false, signal }: StudioLift3dDecodeOptions = {},
): Promise<StudioLift3dDecodedFile> {
  signal?.throwIfAborted();
  const mimeType = studioLift3dTextureMimeType(file.type);
  if (mimeType === null || (cleanPngTexture && mimeType !== "image/png")) {
    throw new StudioLift3dDecodeError("unsupported-type", DECODE_ERROR_MESSAGES["unsupported-type"]);
  }

  let bitmap: ImageBitmap | undefined;
  let canvas: HTMLCanvasElement | undefined;
  try {
    let pngSize: ReturnType<typeof pngDimensions> | undefined;
    if (cleanPngTexture) {
      checkPngLength(file.size);
      const header = await file.slice(0, 24).arrayBuffer();
      signal?.throwIfAborted();
      pngSize = pngDimensions(new DataView(header));
      checkedDecodeSize(pngSize.width, pngSize.height, true);
    }

    const original = cleanPngTexture ? null : await file.arrayBuffer();
    signal?.throwIfAborted();
    bitmap = await createImageBitmap(original ? new Blob([original], { type: mimeType }) : file);
    signal?.throwIfAborted();
    const { width: naturalWidth, height: naturalHeight } = bitmap;
    const size = checkedDecodeSize(naturalWidth, naturalHeight, cleanPngTexture);
    // EXIF 회전으로 가로세로만 바뀐 경우는 표시 방향을 따라간다. 디코더가 축소한 그림은 거절한다.
    if (pngSize && !(pngSize.width === naturalWidth && pngSize.height === naturalHeight)
      && !(pngSize.width === naturalHeight && pngSize.height === naturalWidth)) throw decodeFailure();
    canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (context === null || (cleanPngTexture && typeof canvas.toBlob !== "function")) throw decodeFailure();
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const imageData = context.getImageData(0, 0, size.width, size.height);

    if (cleanPngTexture) {
      const changed = clearHiddenRgb(imageData.data);
      if (size.width !== naturalWidth || size.height !== naturalHeight) {
        // 형상용 축소본과 별개로 원래 해상도를 유지한다. 한 번에 최대 4MiB만 더 읽는다.
        canvas.width = naturalWidth;
        canvas.height = naturalHeight;
        context.drawImage(bitmap, 0, 0);
        for (let y = 0; y < naturalHeight; y += 128) {
          const strip = context.getImageData(0, y, naturalWidth, Math.min(128, naturalHeight - y));
          if (clearHiddenRgb(strip.data)) context.putImageData(strip, 0, y);
        }
      } else if (changed) {
        context.putImageData(imageData, 0, 0);
      }
      if (context.isContextLost?.()) throw decodeFailure();
    }
    bitmap.close();
    bitmap = undefined;
    const bytes = original ? new Uint8Array(original) : await encodeCleanPng(canvas, signal);
    signal?.throwIfAborted();

    return {
      source: { width: size.width, height: size.height, pixels: imageData.data },
      bytes,
      mimeType,
      texture: bytes.byteLength <= STUDIO_LIFT3D_LIMITS.maxTextureBytes
        ? { mimeType, bytes }
        : null,
      fileName: file.name.replace(/\.[^.]+$/u, ""),
      naturalWidth,
      naturalHeight,
    };
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof StudioLift3dDecodeError) throw error;
    throw decodeFailure();
  } finally {
    bitmap?.close();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
