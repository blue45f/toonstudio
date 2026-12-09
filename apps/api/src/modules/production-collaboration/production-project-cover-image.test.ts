import { BadRequestException, PayloadTooLargeException, UnsupportedMediaTypeException } from "@nestjs/common";
import { Image, decodePng, encodeJpeg, encodePng } from "image-js";
import { describe, expect, it } from "vitest";

import type { StudioWorkAssetUploadFile } from "../creator/studio-work-asset.service";
import { ProductionCoverImageUrlSchema } from "./production-collaboration.dto";
import { prepareProductionProjectCover, PRODUCTION_PROJECT_COVER_MAX_BYTES } from "./production-project-cover-image";

function raster(width: number, height: number, alpha = 128): Image {
  const data = new Uint8Array(width * height * 4);
  for (let index = 0; index < data.length; index += 4) data.set([200, 100, 50, alpha], index);
  return new Image(width, height, { data, colorModel: "RGBA" });
}
function file(buffer: Buffer, mimetype = "image/png"): StudioWorkAssetUploadFile {
  return { buffer, mimetype, size: buffer.byteLength };
}
function decoded(dataUrl: string): Image {
  const encoded = dataUrl.split(",", 2)[1];
  if (!encoded) throw new Error("prepared image missing");
  return decodePng(Buffer.from(encoded, "base64"));
}

describe("제작 프로젝트 표지 파일 준비", () => {
  it("실제 PNG를 비율 유지 512px로 줄이고 알파와 정본 2M자 계약을 보존한다", () => {
    const result = prepareProductionProjectCover(file(Buffer.from(encodePng(raster(1024, 256, 96)))));
    expect(result).toMatchObject({ width: 512, height: 128, mimeType: "image/png" });
    const image = decoded(result.coverImageUrl);
    expect(image.width).toBe(512);
    expect(image.height).toBe(128);
    expect(image.alpha).toBe(true);
    expect(image.getValueByIndex(512 * 64 + 256, image.channels - 1)).toBe(96);
    expect(ProductionCoverImageUrlSchema.safeParse(result.coverImageUrl).success).toBe(true);
  });
  it("작은 이미지도 실제 디코드하며 확대하지 않는다", () => {
    const result = prepareProductionProjectCover(file(Buffer.from(encodePng(raster(4, 2, 0)))));
    expect(result).toMatchObject({ width: 4, height: 2 });
    expect(decoded(result.coverImageUrl).getValueByIndex(1, 3)).toBe(0);
  });
  it("JPEG 파일도 제한된 디코더로 읽어 세로 긴 표지를 512px 이내로 만든다", () => {
    const result = prepareProductionProjectCover(file(Buffer.from(encodeJpeg(raster(200, 800, 255))), "image/jpeg"));
    expect(result).toMatchObject({ width: 128, height: 512 });
    expect(decoded(result.coverImageUrl).alpha).toBe(true);
  });
  it("5MiB 초과·비어 있거나 불완전한 파일을 디코드 전에 거부한다", () => {
    expect(() => prepareProductionProjectCover(file(Buffer.alloc(PRODUCTION_PROJECT_COVER_MAX_BYTES + 1)))).toThrow(PayloadTooLargeException);
    expect(() => prepareProductionProjectCover(file(Buffer.alloc(0)))).toThrow(BadRequestException);
    expect(() => prepareProductionProjectCover({ ...file(Buffer.from([1])), size: 2 })).toThrow(BadRequestException);
  });
  it("MIME/매직바이트 불일치, 미지원 GIF/WebP와 손상된 파일을 거부한다", () => {
    const png = Buffer.from(encodePng(raster(2, 2)));
    expect(() => prepareProductionProjectCover(file(png, "image/jpeg"))).toThrow(BadRequestException);
    expect(() => prepareProductionProjectCover(file(png, "image/webp"))).toThrow(UnsupportedMediaTypeException);
    expect(() => prepareProductionProjectCover(file(png, "image/gif"))).toThrow(UnsupportedMediaTypeException);
    const corrupt = Buffer.from(png);
    corrupt[29] = (corrupt[29] ?? 0) ^ 1;
    expect(() => prepareProductionProjectCover(file(corrupt))).toThrow(BadRequestException);
  });
  it("작은 압축 파일의 과도한 PNG 선언 화소를 디코드 전에 거부한다", () => {
    const bytes = Buffer.from(encodePng(raster(2, 2)));
    bytes.writeUInt32BE(100_000, 16);
    bytes.writeUInt32BE(100_000, 20);
    expect(() => prepareProductionProjectCover(file(bytes))).toThrow(BadRequestException);
  });
});

it("JPEG EXIF 회전 방향을 픽셀에 적용하고 메타데이터는 PNG 파생본으로 옮기지 않는다", () => {
  const jpeg = Buffer.from(encodeJpeg(raster(8, 4, 255)));
  const exif = Buffer.alloc(32);
  exif.write("Exif", 0, "ascii");
  exif.write("II", 6, "ascii");
  exif.writeUInt16LE(42, 8);
  exif.writeUInt32LE(8, 10);
  exif.writeUInt16LE(1, 14);
  exif.writeUInt16LE(0x0112, 16);
  exif.writeUInt16LE(3, 18);
  exif.writeUInt32LE(1, 20);
  exif.writeUInt16LE(6, 24);
  const marker = Buffer.from([0xff, 0xe1, 0, exif.length + 2]);
  const result = prepareProductionProjectCover(file(Buffer.concat([jpeg.subarray(0, 2), marker, exif, jpeg.subarray(2)]), "image/jpeg"));
  expect(result).toMatchObject({ width: 4, height: 8, mimeType: "image/png" });
  expect(decoded(result.coverImageUrl).width).toBe(4);
});
