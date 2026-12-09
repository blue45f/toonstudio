import { BadRequestException, PayloadTooLargeException, UnsupportedMediaTypeException } from "@nestjs/common";
import { Image, decodePng, encodePng } from "image-js";
import { decode as decodeJpegPixels } from "jpeg-js";

import { inspectStrictJpegDimensions } from "@toonstudio/contracts/strict-raster-image-inspector";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";

import { guardPng, PNG_SIGNATURE } from "../../platform/images/guard-png";
import { jpegOrientation, orientJpeg } from "../../platform/images/jpeg-orientation";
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
