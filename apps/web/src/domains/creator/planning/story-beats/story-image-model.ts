export const MAX_STORY_IMAGE_BYTES = 12 * 1024 * 1024;

/** 저장·내보내기는 포함된 래스터만 받는다. 실제 해독과 치수 검사는 사용 시 별도로 수행한다. */
export function isStoryRasterDataUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > Math.ceil(MAX_STORY_IMAGE_BYTES / 3) * 4 + 32) return false;
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/u.exec(value);
  if (!match) return false;
  const encoded = match[2];
  if (!encoded || encoded.length % 4 !== 0) return false;
  const size = encoded.length / 4 * 3 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
  if (size <= 0 || size > MAX_STORY_IMAGE_BYTES) return false;
  try {
    const header = atob(encoded.slice(0, 48));
    if (match[1] === "image/png") return header.startsWith("\x89PNG\r\n\x1a\n");
    if (match[1] === "image/jpeg") return header.startsWith("\xff\xd8\xff");
    return header.startsWith("RIFF") && header.slice(8, 12) === "WEBP";
  } catch { return false; }
}
