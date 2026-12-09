import { crc32 } from "node:zlib";

import { BadRequestException, PayloadTooLargeException, UnsupportedMediaTypeException } from "@nestjs/common";
import { Image, decodePng, encodePng } from "image-js";
import { encode as encodeJpeg } from "jpeg-js";
import { describe, expect, it } from "vitest";

import { prepareMarketplaceReviewImage } from "./creator-marketplace-review-image";

function png(width = 2, height = 3) {
  return Buffer.from(encodePng(new Image(width, height, { colorModel: "RGBA" })));
}
function upload(bytes: Buffer, mimetype = "image/png") {
  return { buffer: bytes, size: bytes.byteLength, mimetype };
}
function pngChunk(type: string, data: Buffer) {
  const result = Buffer.alloc(data.length + 12);
  result.writeUInt32BE(data.length, 0);
  result.write(type, 4, "ascii");
  data.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
  return result;
}

describe("review image normalization", () => {
  it("PNG 실제 화소만 재인코딩하고 사진 표시용 metadata를 만든다", () => {
    const result = prepareMarketplaceReviewImage(upload(png()));
    expect(result).toMatchObject({ width: 2, height: 3, contentType: "image/png" });
    expect(result.digest).toMatch(/^[a-f0-9]{64}$/u);
    expect(result.byteLength).toBe(result.bytes.byteLength);
    expect(decodePng(result.bytes).height).toBe(3);
  });

  it("PNG 텍스트 metadata와 원본 파일명은 파생 이미지에 남기지 않는다", () => {
    const original = png();
    const privateText = pngChunk("tEXt", Buffer.from("Comment\0GPS private location", "utf8"));
    const bytes = Buffer.concat([original.subarray(0, -12), privateText, original.subarray(-12)]);
    const result = prepareMarketplaceReviewImage(upload(bytes));
    expect(result.bytes.includes(Buffer.from("GPS private location"))).toBe(false);
    expect(result.bytes.includes(Buffer.from("tEXt"))).toBe(false);
  });

  it("JPEG 실제 디코더를 통과한 사진도 PNG로 바꾼다", () => {
    const jpeg = encodeJpeg({ width: 2, height: 3, data: Buffer.alloc(2 * 3 * 4, 200) }, 80).data;
    const result = prepareMarketplaceReviewImage(upload(Buffer.from(jpeg), "image/jpeg"));
    expect(result).toMatchObject({ width: 2, height: 3, contentType: "image/png" });
  });

  it("출력의 긴 변은 1600픽셀 이하로 줄인다", () => {
    const result = prepareMarketplaceReviewImage(upload(png(2000, 2)));
    expect(result.width).toBe(1600);
    expect(result.height).toBeGreaterThan(0);
  });

  it("MIME 자기 신고와 다른 형식·SVG·GIF를 거부한다", () => {
    expect(() => prepareMarketplaceReviewImage(upload(png(), "image/jpeg"))).toThrow(BadRequestException);
    for (const type of ["image/svg+xml", "image/gif", "image/webp"]) {
      expect(() => prepareMarketplaceReviewImage(upload(png(), type))).toThrow(UnsupportedMediaTypeException);
    }
  });

  it("누락·크기 불일치·업로드 5MiB 초과를 디코드 전에 거부한다", () => {
    expect(() => prepareMarketplaceReviewImage(undefined)).toThrow(BadRequestException);
    expect(() => prepareMarketplaceReviewImage({ ...upload(png()), size: 1 })).toThrow(BadRequestException);
    expect(() => prepareMarketplaceReviewImage(upload(Buffer.alloc(5 * 1024 * 1024 + 1))))
      .toThrow(PayloadTooLargeException);
  });

  it.each([[4097, 1], [2049, 2048]])("입력 edge/pixel 선언 %s×%s를 inflate 전에 거부한다", (width, height) => {
    const bytes = png();
    bytes.writeUInt32BE(width, 16);
    bytes.writeUInt32BE(height, 20);
    bytes.writeUInt32BE(crc32(bytes.subarray(12, 29)), 29);
    expect(() => prepareMarketplaceReviewImage(upload(bytes))).toThrow(BadRequestException);
  });

  it("APNG와 손상된 PNG CRC를 허용하지 않는다", () => {
    const bytes = png();
    const animation = pngChunk("acTL", Buffer.from([0, 0, 0, 2, 0, 0, 0, 0]));
    expect(() => prepareMarketplaceReviewImage(upload(Buffer.concat([
      bytes.subarray(0, 33), animation, bytes.subarray(33),
    ])))).toThrow(BadRequestException);
    bytes[29] = (bytes[29] ?? 0) ^ 1;
    expect(() => prepareMarketplaceReviewImage(upload(bytes))).toThrow(BadRequestException);
  });
});
