import { BadRequestException, PayloadTooLargeException, UnsupportedMediaTypeException } from "@nestjs/common";
import { Image, decodePng, encodePng } from "image-js";
import { decode as decodeJpegPixels } from "jpeg-js";

import { inspectStrictJpegDimensions } from "@toonstudio/contracts/strict-raster-image-inspector";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";

import { guardPng, PNG_SIGNATURE } from "../../platform/images/guard-png";
import { COVER_JPEG_DECODE_OPTIONS } from "../catalog/cover-jpeg-guard";
import { COVER_MAX_DECODE_PIXELS, COVER_MAX_DECODE_RAW_BYTES } from "../catalog/cover-decode-limits";
import type { StudioWorkAssetUploadFile } from "../creator/studio-work-asset.service";

export const PRODUCTION_PROJECT_COVER_MAX_BYTES = 5 * 1024 * 1024;
export const PRODUCTION_PROJECT_COVER_MAX_EDGE = 512;
export const PRODUCTION_PROJECT_COVER_MAX_DATA_URL_CHARS = 2_000_000;

export interface PreparedProductionProjectCover {
  readonly coverImageUrl: string;
  readonly width: number;
  readonly height: number;
  readonly byteSize: number;
  readonly mimeType: "image/png";
}

function invalidImage(): never {
  throw new BadRequestException({ code: "production_project_cover_invalid_image" });
}

/** JPEG의 첫 EXIF 방향 태그만 경계 안에서 읽는다. 개인정보·내장 썸네일 메타데이터는 파생본에 옮기지 않는다. */
function jpegOrientation(bytes: Buffer): number {
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || marker === undefined) break;
    if (marker === 0x01) continue;
    if (offset + 2 > bytes.length) break;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) break;
    if (marker === 0xe1 && length >= 16 && bytes.toString("ascii", offset + 2, offset + 8) === "Exif\0\0") {
      const view = new DataView(bytes.buffer, bytes.byteOffset + offset + 8, length - 8);
      const byteOrder = view.getUint16(0);
      if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return 1;
      const little = byteOrder === 0x4949;
      if (view.getUint16(2, little) !== 42) return 1;
      const directory = view.getUint32(4, little);
      if (directory < 8 || directory + 2 > view.byteLength) return 1;
      const count = view.getUint16(directory, little);
      if (count > 1024 || directory + 2 + count * 12 > view.byteLength) return 1;
      for (let index = 0; index < count; index += 1) {
        const entry = directory + 2 + index * 12;
        if (view.getUint16(entry, little) !== 0x0112) continue;
        const orientation = view.getUint16(entry + 8, little);
        return view.getUint16(entry + 2, little) === 3 && view.getUint32(entry + 4, little) === 1
          && orientation >= 1 && orientation <= 8 ? orientation : 1;
      }
      return 1;
    }
    offset += length;
  }
  return 1;
}

function orientJpeg(image: Image, orientation: number): Image {
  switch (orientation) {
    case 2: return image.flip({ axis: "horizontal" });
    case 3: return image.rotate(180);
    case 4: return image.flip({ axis: "vertical" });
    case 5: return image.rotate(90).flip({ axis: "horizontal" });
    case 6: return image.rotate(90);
    case 7: return image.rotate(90).flip({ axis: "vertical" });
    case 8: return image.rotate(270);
    default: return image;
  }
}

/** 원본은 보관하지 않는다. 실제 파일을 검사·디코드한 표지 파생본만 기존 표지 명령으로 저장한다. */
export function prepareProductionProjectCover(
  file: StudioWorkAssetUploadFile | undefined,
): PreparedProductionProjectCover {
  if (!file || !Buffer.isBuffer(file.buffer) || file.size <= 0 || file.size !== file.buffer.byteLength) {
    throw new BadRequestException({ code: "production_project_cover_file_required" });
  }
  if (file.size > PRODUCTION_PROJECT_COVER_MAX_BYTES) {
    throw new PayloadTooLargeException({ code: "production_project_cover_too_large" });
  }
  const mimeType = file.mimetype.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (mimeType !== "image/png" && mimeType !== "image/jpeg") {
    throw new UnsupportedMediaTypeException({ code: "production_project_cover_media_type" });
  }

  try {
    const bytes = file.buffer;
    let image: Image;
    let width: number;
    let height: number;
    if (mimeType === "image/png") {
      if (bytes.length < 33 || !bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) invalidImage();
      width = bytes.readUInt32BE(16);
      height = bytes.readUInt32BE(20);
      if (width < 1 || height < 1 || width * height > COVER_MAX_DECODE_PIXELS) invalidImage();
      inspectStudioPngStructure(bytes, width, height);
      const guarded = guardPng(bytes, COVER_MAX_DECODE_PIXELS, COVER_MAX_DECODE_RAW_BYTES);
      if (!guarded) invalidImage();
      image = decodePng(guarded.sanitized);
    } else {
      const dimensions = inspectStrictJpegDimensions(bytes);
      width = dimensions.width;
      height = dimensions.height;
      if (width * height > COVER_MAX_DECODE_PIXELS) invalidImage();
      // image-js의 JPEG 디코더는 메모리 상한을 해제하므로 기존 표지의 제한된 디코더를 사용한다.
      const pixels = decodeJpegPixels(bytes, { ...COVER_JPEG_DECODE_OPTIONS, tolerantDecoding: false });
      image = new Image(pixels.width, pixels.height, { data: pixels.data, colorModel: "RGBA" });
    }
    if (image.width !== width || image.height !== height) invalidImage();
    if (mimeType === "image/jpeg") image = orientJpeg(image, jpegOrientation(bytes));
    width = image.width;
    height = image.height;
    const scale = Math.min(1, PRODUCTION_PROJECT_COVER_MAX_EDGE / Math.max(width, height));
    const resized = scale < 1
      ? image.resize({
          width: Math.max(1, Math.round(width * scale)),
          height: Math.max(1, Math.round(height * scale)),
          preserveAspectRatio: false,
        })
      : image;
    const output = resized.bitDepth === 8 ? resized : resized.convertBitDepth(8);
    const encoded = Buffer.from(encodePng(output));
    const coverImageUrl = `data:image/png;base64,${encoded.toString("base64")}`;
    if (coverImageUrl.length > PRODUCTION_PROJECT_COVER_MAX_DATA_URL_CHARS) invalidImage();
    return { coverImageUrl, width: output.width, height: output.height, byteSize: encoded.byteLength, mimeType: "image/png" };
  } catch {
    return invalidImage();
  }
}
