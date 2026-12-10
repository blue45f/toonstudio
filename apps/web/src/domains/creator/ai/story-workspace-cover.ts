import { z } from "zod";

import { parseStudioUploadImageDimensions } from "../studio-upload-image-safety";

export const STORY_COVER_MAX_BYTES = 2 * 1024 * 1024;
export const STORY_COVER_MAX_PIXELS = 16_777_216;
export const STORY_COVER_MAX_EDGE = 2048;
const DATA_PREFIX = /^data:image\/(png|jpeg|webp);base64,/u;

export function isStoryCoverDataUrl(value: string): boolean {
  const prefix = DATA_PREFIX.exec(value);
  if (!prefix || value.length > Math.ceil(STORY_COVER_MAX_BYTES / 3) * 4 + 64) return false;
  const encoded = value.slice(prefix[0].length);
  if (!encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(encoded)) return false;
  try {
    const decoded = atob(encoded);
    if (!decoded.length || decoded.length > STORY_COVER_MAX_BYTES) return false;
    const dimensions = parseStudioUploadImageDimensions(Uint8Array.from(decoded, (char) => char.charCodeAt(0)));
    return dimensions.format === prefix[1] && dimensions.pixels <= STORY_COVER_MAX_PIXELS
      && dimensions.width <= STORY_COVER_MAX_EDGE && dimensions.height <= STORY_COVER_MAX_EDGE;
  } catch { return false; }
}

export function isStoredStoryCover(source: string, workId: string): boolean {
  return source.startsWith(`/api/creator/works/${encodeURIComponent(workId)}/media/cover/`)
    && /^\/api\/creator\/works\/[^/]+\/media\/cover\/[a-f0-9]{64}$/u.test(source);
}

export const storyCoverSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("upload"), source: z.string().refine(isStoryCoverDataUrl),
    width: z.number().int().min(1).max(STORY_COVER_MAX_EDGE),
    height: z.number().int().min(1).max(STORY_COVER_MAX_EDGE), altText: z.string().max(1000),
  }),
  z.object({ kind: z.literal("stored"), source: z.string(), workId: z.string().min(1).max(128), altText: z.string().max(1000) }),
]).refine((cover) => cover.kind !== "stored" || isStoredStoryCover(cover.source, cover.workId));

export type StoryCover = z.infer<typeof storyCoverSchema>;

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("표지를 읽지 못했습니다. 손상되지 않은 PNG, JPG, WebP를 선택해 주세요."));
    image.src = source;
  });
}

/** 헤더로 디코딩 예산을 확인하고, 메타데이터를 제거한 실제 픽셀만 표지에 담는다. */
export async function readStoryCover(file: File): Promise<StoryCover> {
  if (!file.size || file.size > STORY_COVER_MAX_BYTES) throw new Error("표지는 2MB 이하의 이미지로 선택해 주세요.");
  if (file.type && !["image/png", "image/jpeg", "image/webp"].includes(file.type)) throw new Error("표지는 PNG, JPG, WebP만 지원합니다.");
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size) throw new Error("표지 파일의 크기를 확인하지 못했습니다.");
  const dimensions = parseStudioUploadImageDimensions(bytes);
  if (dimensions.pixels > STORY_COVER_MAX_PIXELS) throw new Error("표지의 원본 해상도가 너무 큽니다. 1,600만 픽셀 이하로 줄여 주세요.");
  const source = URL.createObjectURL(new Blob([bytes], { type: `image/${dimensions.format}` }));
  try {
    const image = await loadImage(source);
    if (!image.naturalWidth || !image.naturalHeight) throw new Error("표지의 실제 크기를 확인하지 못했습니다.");
    if (image.naturalWidth * image.naturalHeight > STORY_COVER_MAX_PIXELS) throw new Error("표지의 실제 해상도가 너무 큽니다.");
    const scale = Math.min(1, STORY_COVER_MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("이 브라우저에서 표지를 처리하지 못했습니다.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL(`image/${dimensions.format}`, 0.88);
    if (!isStoryCoverDataUrl(dataUrl)) throw new Error("변환한 표지가 2MB를 넘거나 저장할 수 없는 형식입니다. 더 작은 이미지를 선택해 주세요.");
    return { kind: "upload", source: dataUrl, width: canvas.width, height: canvas.height, altText: "" };
  } finally { URL.revokeObjectURL(source); }
}
