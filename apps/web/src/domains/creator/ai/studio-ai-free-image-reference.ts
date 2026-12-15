/**
 * 무료 참조 이미지 생성(FLUX.2 klein)에 보낼 참조 준비 — 참조 data URL을 가로·세로 상한 안으로 줄이고
 * 흰 바탕 위 JPEG로 바꾼다. 공식 문서상 참조는 512x512보다 작아야 해서, 상한에서 8px 여유를 둔다.
 * 투명 배경 캐릭터 시트가 검게 칠해지지 않도록 흰색을 먼저 깐다. 브라우저 캔버스가 필요하다.
 */
import type { StudioServerFreeImageReference } from "../workspace/server-ai-client";

const FREE_IMAGE_REFERENCE_EDGE_MARGIN = 8;
const FREE_IMAGE_REFERENCE_JPEG_QUALITY = 0.9;

function loadImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new globalThis.Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}

/** 줄인 JPEG의 base64. 이미지를 읽지 못하면 null(그 참조는 빼고 보낸다). */
export async function prepareStudioFreeImageReference(
  dataUrl: string,
  maxEdge: number,
): Promise<StudioServerFreeImageReference | null> {
  if (!dataUrl.startsWith("data:image/")) return null;
  const image = await loadImage(dataUrl);
  const sourceWidth = image?.naturalWidth ?? 0;
  const sourceHeight = image?.naturalHeight ?? 0;
  if (!image || sourceWidth < 1 || sourceHeight < 1) return null;
  const targetEdge = Math.max(16, maxEdge - FREE_IMAGE_REFERENCE_EDGE_MARGIN);
  const scale = Math.min(1, targetEdge / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  const jpeg = canvas.toDataURL("image/jpeg", FREE_IMAGE_REFERENCE_JPEG_QUALITY);
  const prefix = "data:image/jpeg;base64,";
  return jpeg.startsWith(prefix) && jpeg.length > prefix.length
    ? { contentType: "image/jpeg", base64: jpeg.slice(prefix.length) }
    : null;
}
