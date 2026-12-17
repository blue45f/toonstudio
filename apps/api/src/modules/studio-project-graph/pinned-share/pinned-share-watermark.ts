import { decode, encodePng, Image } from "image-js";

/**
 * 워터마크·다운로드 차단 링크에는 원본 바이트를 내지 않는다.
 * 대각선 띠와 하단 띠를 화소에 직접 섞은 PNG 파생본만 돌려준다.
 * 디코딩할 수 없는 형식(WebP 등)은 원본으로 폴백하지 않고 실패한다.
 */
export function burnPinnedShareWatermark(input: {
  readonly bytes: Uint8Array;
  readonly mediaType: "image/png" | "image/jpeg" | "image/webp";
  readonly width: number;
  readonly height: number;
}): Buffer {
  if (input.mediaType === "image/webp") {
    throw new Error("webp watermark derivative is not available");
  }
  const decoded = decode(input.bytes);
  if (decoded.width !== input.width || decoded.height !== input.height) {
    throw new Error("decoded page size does not match the pinned page");
  }
  const rgba = decoded.convertColor("RGBA");
  const { width, height, data } = rgba;
  const bandHeight = Math.max(12, Math.round(height * 0.045));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const diagonal = (x + y) % 180 < 26;
      const bottomBand = y >= height - bandHeight;
      if (!diagonal && !bottomBand) continue;
      const offset = (y * width + x) * 4;
      const strength = bottomBand ? 0.42 : 0.2;
      // 밝은 원고와 어두운 원고 모두에서 보이도록 중간 회색 쪽으로 섞는다.
      for (let channel = 0; channel < 3; channel += 1) {
        const value = data[offset + channel]!;
        data[offset + channel] = Math.round(value * (1 - strength) + 96 * strength);
      }
      data[offset + 3] = 255;
    }
  }
  const image = new Image(width, height, { colorModel: "RGBA", data });
  return Buffer.from(encodePng(image));
}
