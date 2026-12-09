import { createHash } from "node:crypto";

import { BadRequestException, PayloadTooLargeException, UnsupportedMediaTypeException } from "@nestjs/common";
import { Image, decodePng, encodePng } from "image-js";
import { decode as decodeJpegPixels } from "jpeg-js";

import {
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_PIXELS,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_OUTPUT_BYTES,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_OUTPUT_DIMENSION,
  CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES,
} from "@toonstudio/contracts/creator-marketplace-review-attachment-contract";
import { inspectStrictJpegDimensions } from "@toonstudio/contracts/strict-raster-image-inspector";
import { inspectStudioPngStructure } from "@toonstudio/contracts/studio-png-structure";

import { guardPng, PNG_SIGNATURE } from "../../platform/images/guard-png";
import { jpegOrientation, orientJpeg } from "../../platform/images/jpeg-orientation";
import { guardJpeg } from "../catalog/cover-jpeg-guard";

export interface MarketplaceReviewUploadFile {
  readonly buffer: Buffer;
  readonly size: number;
  readonly mimetype: string;
}

export interface PreparedMarketplaceReviewImage {
  readonly bytes: Buffer;
  readonly digest: string;
  readonly width: number;
  readonly height: number;
  readonly byteLength: number;
  readonly contentType: "image/png";
}

export const MARKETPLACE_REVIEW_IMAGE_DECODE_LIMITS = Object.freeze({
  rawBytes: 32 * 1024 * 1024,
  jpegMemoryMb: 128,
  jpegPixels: CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_PIXELS / 1_000_000,
});

function invalidImage(): never {
  throw new BadRequestException({ code: "review_attachment_invalid_image" });
}

function assertDimensions(width: number, height: number): void {
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height)
    || width < 1 || height < 1
    || width > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION
    || height > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_DIMENSION
    || width * height > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_PIXELS) {
    invalidImage();
  }
}

function resizeWithin(image: Image, edge: number): Image {
  const scale = Math.min(1, edge / Math.max(image.width, image.height));
  return scale < 1 ? image.resize({
    width: Math.max(1, Math.round(image.width * scale)),
    height: Math.max(1, Math.round(image.height * scale)),
    preserveAspectRatio: false,
  }) : image;
}

/** 원본/파일명/EXIF/GPS는 저장하지 않고, 제한된 디코더가 재인코딩한 PNG 화소만 보관한다. */
export function prepareMarketplaceReviewImage(
  file: MarketplaceReviewUploadFile | undefined,
): PreparedMarketplaceReviewImage {
  if (!file || !Buffer.isBuffer(file.buffer) || file.size <= 0
    || file.size !== file.buffer.byteLength) {
    throw new BadRequestException({ code: "review_attachment_file_required" });
  }
  if (file.size > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_UPLOAD_BYTES) {
    throw new PayloadTooLargeException({ code: "review_attachment_too_large" });
  }
  const contentType = file.mimetype.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "image/png" && contentType !== "image/jpeg") {
    throw new UnsupportedMediaTypeException({ code: "review_attachment_media_type" });
  }

  try {
    const input = file.buffer;
    let image: Image;
    let width: number;
    let height: number;
    if (contentType === "image/png") {
      if (input.length < 33 || !input.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) invalidImage();
      width = input.readUInt32BE(16);
      height = input.readUInt32BE(20);
      assertDimensions(width, height);
      inspectStudioPngStructure(input, width, height);
      const guarded = guardPng(input, CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_INPUT_PIXELS,
        MARKETPLACE_REVIEW_IMAGE_DECODE_LIMITS.rawBytes);
      if (!guarded) invalidImage();
      image = decodePng(guarded.sanitized);
    } else {
      const dimensions = inspectStrictJpegDimensions(input);
      width = dimensions.width;
      height = dimensions.height;
      assertDimensions(width, height);
      if (!guardJpeg(input)) invalidImage();
      const pixels = decodeJpegPixels(input, {
        useTArray: true,
        maxResolutionInMP: MARKETPLACE_REVIEW_IMAGE_DECODE_LIMITS.jpegPixels,
        maxMemoryUsageInMB: MARKETPLACE_REVIEW_IMAGE_DECODE_LIMITS.jpegMemoryMb,
        tolerantDecoding: false,
      });
      image = new Image(pixels.width, pixels.height, { data: pixels.data, colorModel: "RGBA" });
    }
    if (image.width !== width || image.height !== height) invalidImage();
    if (contentType === "image/jpeg") image = orientJpeg(image, jpegOrientation(input));
    let output = resizeWithin(image, CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_OUTPUT_DIMENSION);
    if (output.bitDepth !== 8) output = output.convertBitDepth(8);
    let bytes = Buffer.from(encodePng(output));
    if (bytes.byteLength > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_OUTPUT_BYTES) {
      // 무압축 RGBA의 크기도 출력 한도 안에 들어오도록 한 차례 더 축소한다.
      output = resizeWithin(output, 960);
      bytes = Buffer.from(encodePng(output));
    }
    if (bytes.byteLength < 1 || bytes.byteLength > CREATOR_MARKETPLACE_REVIEW_ATTACHMENT_MAX_OUTPUT_BYTES) invalidImage();
    return {
      bytes,
      digest: createHash("sha256").update(bytes).digest("hex"),
      width: output.width,
      height: output.height,
      byteLength: bytes.byteLength,
      contentType: "image/png",
    };
  } catch {
    return invalidImage();
  }
}
