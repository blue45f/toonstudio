/**
 * 게시 패키지 설정 모델·정규화·파일명 정리 leaf 모듈.
 *
 * `studio-publish-package.ts`의 플랫폼 프리셋·슬라이스·검증·매니페스트 플래너를 초기 번들로
 * 끌어오지 않고 설정 스키마/정규화/파일 스템 정리만 공유하기 위해 분리했다.
 */

import { isRecord, normalizeText } from "./primitives";
import {
  DEFAULT_STUDIO_PUBLISH_PACKAGE_AI_TRAINING,
  normalizeStudioPublishPackageAiTraining,
  type StudioPublishPackageAiTraining,
} from "./rights";
import { StudioPublishPackageError } from "../studio-publish-package-error";
import {
  normalizeStudioReviewPdfProfileId,
  type StudioReviewPdfProfileId,
} from "../studio-review-pdf-profile";

export const STUDIO_PUBLISH_PACKAGE_SCHEMA = "toonstudio.publish-package" as const;
export const STUDIO_PUBLISH_PACKAGE_VERSION = 1 as const;
export const STUDIO_PUBLISH_PACKAGE_POLICY_SNAPSHOT = "2026-07-10" as const;

export const STUDIO_PUBLISH_DESTINATIONS = ["generic", "webtoon", "tapas"] as const;
export type StudioPublishPackageDestination = (typeof STUDIO_PUBLISH_DESTINATIONS)[number];

export const STUDIO_PUBLISH_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;
export type StudioPublishPackageImageMimeType = (typeof STUDIO_PUBLISH_IMAGE_MIME_TYPES)[number];

export const STUDIO_PUBLISH_THUMBNAIL_SLOTS = [
  "episode",
  "series-square",
  "series-vertical",
  "series-cover",
  "series-banner",
] as const;
export type StudioPublishThumbnailSlot = (typeof STUDIO_PUBLISH_THUMBNAIL_SLOTS)[number];

export type StudioPublishPackageAiUsage = "none" | "assisted" | "generated";
export type StudioPublishPackageFormat = "png" | "jpeg" | "webp" | "gif";

export interface StudioPublishPackageSettings {
  version: typeof STUDIO_PUBLISH_PACKAGE_VERSION;
  destination: StudioPublishPackageDestination;
  outputFormat: Exclude<StudioPublishPackageFormat, "gif">;
  requestedThumbnailSlots: StudioPublishThumbnailSlot[];
  includeReviewPdf: boolean;
  /** 내부 review.pdf에만 쓰는 구성. 공개 manifest에는 프로필이나 검토 메타데이터를 투영하지 않는다. */
  reviewPdfProfile: StudioReviewPdfProfileId;
  includeCredits: boolean;
  aiUsage: StudioPublishPackageAiUsage;
  aiDisclosure: string;
  /** 작가가 밝힌 AI 학습 허용 표기. manifest의 `rights.aiTraining`으로 내보낸다(기본 미지정). */
  aiTraining: StudioPublishPackageAiTraining;
  policyReviewConfirmed: boolean;
  thumbnailSafetyConfirmed: boolean;
}

export const DEFAULT_STUDIO_PUBLISH_PACKAGE_SETTINGS: StudioPublishPackageSettings = {
  version: STUDIO_PUBLISH_PACKAGE_VERSION,
  destination: "generic",
  outputFormat: "png",
  requestedThumbnailSlots: ["episode"],
  includeReviewPdf: false,
  reviewPdfProfile: "image-only",
  includeCredits: true,
  aiUsage: "none",
  aiDisclosure: "",
  aiTraining: DEFAULT_STUDIO_PUBLISH_PACKAGE_AI_TRAINING,
  policyReviewConfirmed: false,
  thumbnailSafetyConfirmed: false,
};

export const STUDIO_PUBLISH_PACKAGE_LIMITS = {
  maxCanvases: 500,
  maxImages: 1_000,
  maxThumbnails: 20,
  maxArtifacts: 1_100,
  maxTitleCodeUnits: 200,
  maxDisclosureCodeUnits: 1_000,
  maxCreditsCodeUnits: 20_000,
  maxIdCodeUnits: 160,
  maxFileNameCodeUnits: 180,
  maxCanvasDimension: 100_000,
  maxByteSize: 10_000_000_000,
} as const;

const DESTINATION_ALIASES: Record<string, StudioPublishPackageDestination> = {
  generic: "generic",
  general: "generic",
  png: "generic",
  webtoon: "webtoon",
  "webtoon-canvas": "webtoon",
  canvas: "webtoon",
  tapas: "tapas",
};

const WINDOWS_RESERVED_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu;

function normalizeDestination(value: unknown): StudioPublishPackageDestination {
  if (typeof value !== "string") return "generic";
  return DESTINATION_ALIASES[value.trim().toLowerCase()] ?? "generic";
}

function normalizeOutputFormat(value: unknown): Exclude<StudioPublishPackageFormat, "gif"> {
  if (value === "jpg" || value === "jpeg" || value === "image/jpeg") return "jpeg";
  if (value === "webp" || value === "image/webp") return "webp";
  return "png";
}

function normalizeAiUsage(value: unknown): StudioPublishPackageAiUsage {
  return value === "assisted" || value === "generated" ? value : "none";
}

function normalizeThumbnailSlot(value: unknown): StudioPublishThumbnailSlot | null {
  return STUDIO_PUBLISH_THUMBNAIL_SLOTS.includes(value as StudioPublishThumbnailSlot)
    ? (value as StudioPublishThumbnailSlot)
    : null;
}

function normalizeRequestedThumbnailSlots(value: unknown): StudioPublishThumbnailSlot[] {
  if (!Array.isArray(value)) return ["episode"];
  const unique = new Set<StudioPublishThumbnailSlot>();
  for (const candidate of value.slice(0, STUDIO_PUBLISH_PACKAGE_LIMITS.maxThumbnails)) {
    const slot = normalizeThumbnailSlot(candidate);
    if (slot) unique.add(slot);
  }
  return [...unique].sort(
    (left, right) =>
      STUDIO_PUBLISH_THUMBNAIL_SLOTS.indexOf(left) - STUDIO_PUBLISH_THUMBNAIL_SLOTS.indexOf(right)
  );
}

function decodeJson(value: unknown, label: string): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    throw new StudioPublishPackageError("jsonReadFailed", { label });
  }
}

function rejectFutureVersion(record: Record<string, unknown>, label: string): void {
  const version = record.version ?? record.schemaVersion;
  const numericVersion =
    typeof version === "number"
      ? version
      : typeof version === "string" && /^\d+$/u.test(version.trim())
        ? Number(version)
        : undefined;
  if (
    numericVersion !== undefined &&
    Number.isFinite(numericVersion) &&
    numericVersion > STUDIO_PUBLISH_PACKAGE_VERSION
  ) {
    throw new StudioPublishPackageError("newerVersion", { label });
  }
}

function cloneDefaultStudioPublishPackageSettings(): StudioPublishPackageSettings {
  return {
    ...DEFAULT_STUDIO_PUBLISH_PACKAGE_SETTINGS,
    requestedThumbnailSlots: [...DEFAULT_STUDIO_PUBLISH_PACKAGE_SETTINGS.requestedThumbnailSlots],
  };
}

/**
 * Reads v1 and conservative unversioned/legacy settings. Unknown fields are dropped, so API keys,
 * raw prompts, provider request IDs, local paths, and other unrelated fields cannot survive.
 */
export function normalizeStudioPublishPackageSettings(value: unknown): StudioPublishPackageSettings {
  const decoded = decodeJson(value, "게시 패키지 설정");
  if (!isRecord(decoded)) return cloneDefaultStudioPublishPackageSettings();
  rejectFutureVersion(decoded, "게시 패키지 설정");
  const destination = normalizeDestination(decoded.destination ?? decoded.platform ?? decoded.profile);
  const requestedThumbnailSlots = normalizeRequestedThumbnailSlots(
    decoded.requestedThumbnailSlots ?? decoded.thumbnailSlots ?? decoded.thumbnails
  );
  return {
    version: STUDIO_PUBLISH_PACKAGE_VERSION,
    destination,
    outputFormat: normalizeOutputFormat(decoded.outputFormat ?? decoded.format),
    requestedThumbnailSlots,
    includeReviewPdf: decoded.includeReviewPdf === true || decoded.includePdf === true,
    reviewPdfProfile: normalizeStudioReviewPdfProfileId(
      decoded.reviewPdfProfile ?? decoded.reviewProfile ?? decoded.pdfProfile
    ),
    includeCredits: decoded.includeCredits !== false,
    aiUsage: normalizeAiUsage(decoded.aiUsage ?? decoded.aiContent),
    aiDisclosure: normalizeText(
      decoded.aiDisclosure ?? decoded.disclosure,
      STUDIO_PUBLISH_PACKAGE_LIMITS.maxDisclosureCodeUnits
    ),
    aiTraining: normalizeStudioPublishPackageAiTraining(decoded.aiTraining),
    policyReviewConfirmed:
      decoded.policyReviewConfirmed === true || decoded.policyReviewed === true,
    thumbnailSafetyConfirmed:
      decoded.thumbnailSafetyConfirmed === true || decoded.thumbnailReviewed === true,
  };
}

export function serializeStudioPublishPackageSettings(value: unknown): string {
  return JSON.stringify(normalizeStudioPublishPackageSettings(value));
}

export interface StudioPublishFileNameOptions {
  fallback?: string;
  asciiOnly?: boolean;
  alphanumericOnly?: boolean;
  maxCodeUnits?: number;
}

/**
 * Produces a path-free cross-platform file stem. It removes control/bidi characters, traversal,
 * Windows device names, trailing dots/spaces, and optionally all non-ASCII/non-alphanumeric text.
 */
export function sanitizeStudioPublishFileStem(
  value: unknown,
  options: StudioPublishFileNameOptions = {}
): string {
  const maxCodeUnits = Math.max(
    1,
    Math.min(
      STUDIO_PUBLISH_PACKAGE_LIMITS.maxFileNameCodeUnits,
      Math.floor(options.maxCodeUnits ?? STUDIO_PUBLISH_PACKAGE_LIMITS.maxFileNameCodeUnits)
    )
  );
  const fallback = normalizeText(options.fallback, maxCodeUnits) || "toonstudio";
  const prepare = (candidate: string): string => {
    let result = normalizeText(candidate, maxCodeUnits * 2)
      .replace(/[\\/:*?"<>|%#&{}$!'@+=`~;,()[\]]+/gu, "-")
      .replace(/\.+/gu, "-")
      .replace(/\s+/gu, "-")
      .replace(/-+/gu, "-")
      .replace(/^[\s.-]+|[\s.-]+$/gu, "");
    if (options.asciiOnly || options.alphanumericOnly) {
      result = result.normalize("NFKD").replace(/[\u0300-\u036f]/gu, "");
      result = options.alphanumericOnly
        ? result.replace(/[^A-Za-z0-9]/gu, "")
        : result.replace(/[^A-Za-z0-9_-]/gu, "-").replace(/-+/gu, "-");
    }
    result = result.slice(0, maxCodeUnits).replace(/[\s.-]+$/gu, "");
    if (!result || WINDOWS_RESERVED_NAMES.test(result)) return "";
    return result;
  };
  return prepare(normalizeText(value, maxCodeUnits * 2)) || prepare(fallback) || "toonstudio";
}
