import { STUDIO_3D_INLINE_INPUT_MAX_BYTES } from "./studio-3d-generation-input";
import type { Studio3dGenerationMode } from "./studio-3d-generation-provider";

export const VARCO_IMAGE_MAX_BYTES = 10_000_000;

// Buffer.from은 유효하지 않은 문자도 무시하므로 디코딩 전에 원본을 확인한다.
export function validModelImageBase64(encoded: string): boolean {
  const text = encoded.replace(/[ \t\n\r\f]/gu, "");
  if (!text || text.length % 4 === 1) return false;
  const padded = text.padEnd(Math.ceil(text.length / 4) * 4, "=");
  return /^[A-Za-z0-9+/_-]+={0,2}$/u.test(padded);
}

interface ModelViewInput {
  readonly mode: Studio3dGenerationMode;
  readonly images?: readonly {
    readonly label?: string;
    readonly mimeType: string;
    readonly bytes: Uint8Array;
  }[];
  readonly model?: { readonly bytes: Uint8Array };
  readonly options?: {
    readonly surface?: unknown;
    readonly meshMode?: unknown;
    readonly targetFaceCount?: unknown;
    readonly textureResolution?: unknown;
  };
}

// 원장 생성 전과 실제 업로드 직전의 판정이 같아야 한다.
export function varcoModelViewError(
  input: ModelViewInput,
  imageLimit = VARCO_IMAGE_MAX_BYTES,
): string | null {
  const { images = [], options = {} } = input;
  const studio = options.surface === "studio";
  if (!studio && options.surface !== undefined && options.surface !== "nc-openapi") {
    return "VARCO 3D API 종류가 올바르지 않아요.";
  }
  if (input.mode === "multiview-to-3d") {
    if (!studio || images.length < 2 || images.length > 4) {
      return "VARCO 3D Studio에서 방향을 지정한 사진 2~4장을 사용할 수 있어요.";
    }
    const [front, back, side, right] = images;
    if (
      front.label !== "front" || back.label !== "back" ||
      (side && side.label !== "left" && side.label !== "right") ||
      (right && (side.label !== "left" || right.label !== "right"))
    ) {
      return "정면과 뒷면을 먼저 지정하고 왼쪽과 오른쪽 사진은 방향별로 한 장씩 추가해 주세요.";
    }
  } else if (input.mode !== "image-to-3d" || images.length !== 1) {
    return "VARCO 3D는 한 장 또는 여러 방향의 사진으로 모델을 만들 수 있어요.";
  }
  let total = input.model?.bytes.byteLength ?? 0;
  for (const image of images) {
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(image.mimeType) ||
      image.bytes.byteLength === 0 || image.bytes.byteLength > VARCO_IMAGE_MAX_BYTES ||
      image.bytes.byteLength > imageLimit
    ) {
      return "PNG·JPEG·WebP 사진을 한 장에 10MB 이내로 준비해 주세요.";
    }
    total += image.bytes.byteLength;
  }
  if (total > STUDIO_3D_INLINE_INPUT_MAX_BYTES) return "3D 입력 파일 합계가 10MiB를 넘었어요.";
  const maxFaces = !studio ? 300_000 : options.meshMode === "Quad" ? 100_000 : 2_000_000;
  const faces = options.targetFaceCount;
  if (faces !== undefined && (
    typeof faces !== "number" || !Number.isSafeInteger(faces) || faces < 1_000 || faces > maxFaces
  )) {
    return "선택한 모델 형식에 맞는 면 수를 지정해 주세요.";
  }
  const size = options.textureResolution;
  if (studio && size !== undefined && size !== 1024 && size !== 2048 && size !== 4096) {
    return "텍스처는 1024, 2048, 4096 중 하나를 선택해 주세요.";
  }
  return null;
}
