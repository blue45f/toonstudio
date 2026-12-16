export interface SharedAssetBitmapSource {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly kind: string;
}

export interface SharedAssetBinaryPayload {
  readonly id: string;
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly kind: string;
  readonly mimeType: "image/png" | "image/jpeg" | "image/webp";
  readonly byteSize: number;
  readonly contentHash: string;
}

interface DecodedBitmap {
  readonly width: number;
  readonly height: number;
  close(): void;
}

export interface SharedAssetDecodeRuntime {
  decode(blob: Blob): Promise<DecodedBitmap>;
}

const IMAGE_DATA_URL_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/u;

function defaultDecodeRuntime(): SharedAssetDecodeRuntime {
  return {
    async decode(blob) {
      if (typeof globalThis.createImageBitmap !== "function") {
        throw new Error("이 브라우저에서는 공유 소재의 실제 픽셀을 검증할 수 없어요.");
      }
      return globalThis.createImageBitmap(blob);
    },
  };
}

function decodeBase64(encoded: string): string {
  try {
    const decoded = globalThis.atob(encoded);
    if (!decoded) throw new Error("empty");
    return decoded;
  } catch (error) {
    throw new Error("공유 소재 원본 데이터가 손상됐어요.", { cause: error });
  }
}

function decodeContentBlob(content: SharedAssetBinaryPayload): Blob {
  const fragmentIndex = content.dataUrl.indexOf("#");
  if (fragmentIndex !== -1 && content.kind !== "vrm_pose") {
    throw new Error("공유 소재 원본에 허용되지 않은 메타데이터가 들어 있어요.");
  }
  const imageDataUrl = fragmentIndex === -1 ? content.dataUrl : content.dataUrl.slice(0, fragmentIndex);
  const match = IMAGE_DATA_URL_RE.exec(imageDataUrl);
  if (!match) throw new Error("공유 소재 원본의 이미지 형식이 올바르지 않아요.");
  const binary = decodeBase64(match[2] ?? "");
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: match[1] });
}

export async function verifyStudioSharedAssetContent(
  asset: SharedAssetBitmapSource,
  content: SharedAssetBinaryPayload,
  runtime: SharedAssetDecodeRuntime = defaultDecodeRuntime(),
): Promise<SharedAssetBinaryPayload> {
  if (
    content.id !== asset.id
    || content.width !== asset.width
    || content.height !== asset.height
    || content.kind !== asset.kind
  ) {
    throw new Error("공유 소재 원본이 현재 카탈로그 정보와 일치하지 않아요.");
  }
  const bitmap = await runtime.decode(decodeContentBlob(content));
  try {
    if (bitmap.width !== content.width || bitmap.height !== content.height) {
      throw new Error("공유 소재 원본의 실제 크기가 카탈로그 정보와 일치하지 않아요.");
    }
  } finally {
    bitmap.close();
  }
  return content;
}
