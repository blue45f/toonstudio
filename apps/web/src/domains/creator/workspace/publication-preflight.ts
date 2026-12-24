import {
  normalizeCreatorPublicationDirective,
  normalizeCreatorPublicationSlug,
  validateCreatorPublicationDirective,
  type CreatorPublicationDirective,
  type CreatorPublicationValidationSeverity,
} from "@/shared/lib/creator-publication-contract";
import {
  validateCreatorCommunityMetadata,
  type CreatorCommunityMetadata,
} from "@/shared/lib/creator-community-publication-contract";
import { resolveJosa } from "@/shared/lib/resolve-josa";

import {
  evaluateRightsBomXRay,
  type RightsAssetCategory,
  type RightsBomEntryInput,
} from "../ecosystem/creator-multiformat-rights-model";
import { resolveStudioReleaseUtc } from "./release-schedule";

export const STUDIO_PUBLICATION_MAX_PAGES = 40;

export const STUDIO_PUBLICATION_PREFLIGHT_CODES = [
  "TITLE_REQUIRED",
  "PAGES_REQUIRED",
  "TOO_MANY_PAGES",
  "PAGE_ID_DUPLICATE",
  "PAGE_DIMENSIONS_INVALID",
  "DESCRIPTION_MISSING",
  "TAGS_MISSING",
  "TAG_DUPLICATE",
  "VERTICAL_LANDSCAPE_PAGE",
  "VERTICAL_WIDTHS_INCONSISTENT",
  "PAGED_EXTREME_ASPECT_RATIO",
  "SERIES_METADATA_RECOMMENDED",
  "ALT_TEXT_REQUIRED",
  "ASSISTANCE_DISCLOSURE_REQUIRED",
  "RIGHTS_ATTRIBUTION_RECOMMENDED",
  "NON_COMMERCIAL_BLOCK",
  "RENTAL_EXPIRED_BLOCK",
] as const;

export interface StudioPublicationRightsReceiptCandidate {
  readonly id: string;
  readonly name: string;
  readonly license: string;
  readonly author?: string;
  readonly expiresAtMs?: number;
}

export type StudioPublicationPreflightCode =
  | (typeof STUDIO_PUBLICATION_PREFLIGHT_CODES)[number]
  | string;

export interface StudioPublicationPageCandidate {
  id: string;
  name?: string;
  width: number;
  height: number;
}

export interface StudioPublicationPreflightInput {
  title: string;
  description: string;
  tags: readonly string[];
  pages: readonly StudioPublicationPageCandidate[];
  directive: CreatorPublicationDirective;
  community?: CreatorCommunityMetadata;
  challengeLinked?: boolean;
  seriesLinked?: boolean;
  now?: Date;
  /**
   * 검수 QC(deriveEpisodeQcChecklist)에서 인계된 막힌 항목.
   * 검수에서 이미 막힌 항목을 게시 사전검사가 모른 채 통과시키면
   * 검수→게시 흐름이 끊기므로, 막힌 항목은 여기서도 오류로 반영한다.
   * 통과 항목은 오류가 아니라 게시 센터의 QC 인계 표시가 담당한다.
   */
  episodeQc?: {
    readonly blocked: readonly { readonly id: string; readonly label: string }[];
  } | null;
  rightsBomItems?: readonly RightsBomEntryInput[];
  rightsBomReceipts?: readonly StudioPublicationRightsReceiptCandidate[];
}

export interface StudioPublicationPreflightIssue {
  code: StudioPublicationPreflightCode;
  severity: CreatorPublicationValidationSeverity;
  message: string;
  path: string;
}

export interface StudioPublicationPreflightResult {
  canPublish: boolean;
  issues: StudioPublicationPreflightIssue[];
  errors: StudioPublicationPreflightIssue[];
  warnings: StudioPublicationPreflightIssue[];
  directive: CreatorPublicationDirective;
}

export interface StudioPublicationScheduleResolution {
  ok: boolean;
  iso: string | null;
  message: string | null;
}

function normalizedTag(value: string): string {
  return value.trim().replace(/^#+/u, "").slice(0, 24);
}

export function parseStudioPublicationTags(value: string | readonly string[]): string[] {
  const source = typeof value === "string" ? value.split(/[,\s]+/u) : value;
  return source.map(normalizedTag).filter(Boolean).slice(0, 8);
}

function compactStudioSocialText(value: string, maximum: number): string {
  const normalized = value.trim().replace(/\s+/gu, " ");
  if (normalized.length <= maximum) return normalized;
  const contentLimit = Math.max(1, maximum - 1);
  const prefix = normalized.slice(0, contentLimit + 1);
  const sentenceMatches = [...prefix.matchAll(/[.!?。！？](?:\s|$)/gu)];
  const sentenceBoundary = sentenceMatches.at(-1)?.index;
  const minimumNaturalBoundary = Math.floor(contentLimit * 0.55);
  let boundary = sentenceBoundary !== undefined && sentenceBoundary >= minimumNaturalBoundary
    ? sentenceBoundary + 1
    : prefix.lastIndexOf(" ", contentLimit);
  if (boundary < minimumNaturalBoundary) boundary = contentLimit;
  const compact = normalized.slice(0, boundary).trimEnd().replace(/[,:;·\-–—]+$/gu, "");
  return `${compact}…`.slice(0, maximum);
}

export function suggestStudioPublicationSocialMetadata(
  title: string,
  description: string,
): Pick<CreatorPublicationDirective, "socialTitle" | "socialDescription" | "canonicalSlug"> {
  const cleanTitle = title.trim();
  const cleanDescription = description.trim().replace(/\s+/gu, " ");
  return {
    socialTitle: compactStudioSocialText(cleanTitle, 70),
    socialDescription: compactStudioSocialText(cleanDescription, 160),
    canonicalSlug: normalizeCreatorPublicationSlug(cleanTitle),
  };
}

export function resolveStudioPublicationSchedule(
  localDateTime: string,
  timeZone: string,
): StudioPublicationScheduleResolution {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/u.exec(localDateTime.trim());
  if (!match) {
    return { ok: false, iso: null, message: "예약 날짜와 시간을 모두 입력해 주세요." };
  }
  const resolution = resolveStudioReleaseUtc(
    { localDate: match[1], localTime: match[2], timeZone },
    { disambiguation: "reject" },
  );
  if (resolution.ok) return { ok: true, iso: resolution.utcIso, message: null };
  const messageByReason: Record<typeof resolution.reason, string> = {
    "invalid-local-date": "올바른 예약 날짜를 입력해 주세요.",
    "invalid-local-time": "올바른 예약 시간을 입력해 주세요.",
    "invalid-time-zone": "올바른 시간대를 선택해 주세요.",
    "nonexistent-local-time": "서머타임 전환 때문에 존재하지 않는 시각이에요. 다른 시간을 골라 주세요.",
    "ambiguous-local-time": "서머타임 전환 때문에 두 번 있는 시각이에요. 다른 시간을 골라 주세요.",
  };
  return { ok: false, iso: null, message: messageByReason[resolution.reason] };
}

export function formatStudioPublicationLocalDateTime(
  iso: string | null,
  timeZone: string,
): string {
  if (!iso) return "";
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(timestamp));
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((part) => part.type === type)?.value ?? "";
    const date = `${value("year")}-${value("month")}-${value("day")}`;
    const time = `${value("hour")}:${value("minute")}`;
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(`${date}T${time}`)
      ? `${date}T${time}`
      : "";
  } catch {
    return "";
  }
}

export function validateStudioPublicationPreflight(
  input: StudioPublicationPreflightInput,
): StudioPublicationPreflightResult {
  const directive = normalizeCreatorPublicationDirective(input.directive);
  const issues: StudioPublicationPreflightIssue[] = [];
  const add = (
    code: StudioPublicationPreflightCode,
    severity: CreatorPublicationValidationSeverity,
    message: string,
    path: string,
  ) => issues.push({ code, severity, message, path });

  if (!input.title.trim()) {
    add("TITLE_REQUIRED", "error", "작품 제목을 입력해 주세요.", "title");
  }
  if (input.pages.length === 0) {
    add("PAGES_REQUIRED", "error", "이미지를 1장 이상 추가해 주세요.", "pages");
  }
  if (input.pages.length > STUDIO_PUBLICATION_MAX_PAGES) {
    add(
      "TOO_MANY_PAGES",
      "error",
      `한 작품에는 이미지를 ${STUDIO_PUBLICATION_MAX_PAGES}장까지 게시할 수 있어요.`,
      "pages",
    );
  }

  const pageIds = new Set<string>();
  const widths: number[] = [];
  let landscapePages = 0;
  let extremePagedPages = 0;
  input.pages.forEach((page, index) => {
    if (pageIds.has(page.id)) {
      add(
        "PAGE_ID_DUPLICATE",
        "error",
        `${index + 1}번째 이미지의 내부 ID가 겹쳐요. 다시 추가해 주세요.`,
        `pages[${index}].id`,
      );
    }
    pageIds.add(page.id);
    if (
      !Number.isFinite(page.width) ||
      !Number.isFinite(page.height) ||
      page.width < 1 ||
      page.height < 1
    ) {
      add(
        "PAGE_DIMENSIONS_INVALID",
        "error",
        `${index + 1}번째 이미지의 크기 정보를 확인하지 못했어요.`,
        `pages[${index}]`,
      );
      return;
    }
    widths.push(page.width);
    if (page.width > page.height) landscapePages += 1;
    if (page.height / page.width > 4) extremePagedPages += 1;
  });

  const tags = input.tags.map(normalizedTag).filter(Boolean);
  if (!input.description.trim()) {
    add(
      "DESCRIPTION_MISSING",
      "warning",
      "작품 소개가 비어 있어요. 소개가 없으면 독자가 작품을 고르기 어려워요.",
      "description",
    );
  }
  if (tags.length === 0) {
    add("TAGS_MISSING", "warning", "검색과 추천에 쓸 태그가 없어요.", "tags");
  }
  const seenTags = new Set<string>();
  tags.forEach((tag, index) => {
    const key = tag.toLocaleLowerCase("ko-KR");
    if (seenTags.has(key)) {
      add(
        "TAG_DUPLICATE",
        "warning",
        resolveJosa(`중복 태그 “${tag}”을(를) 정리해 주세요.`),
        `tags[${index}]`,
      );
    }
    seenTags.add(key);
  });

  if (directive.readingMode === "vertical" && landscapePages > 0) {
    add(
      "VERTICAL_LANDSCAPE_PAGE",
      "warning",
      `세로 스크롤 작품에 가로 이미지가 ${landscapePages}장 있어요. 모바일에서 잘 읽히는지 미리 확인하세요.`,
      "pages",
    );
  }
  if (directive.readingMode === "vertical" && widths.length > 1) {
    const minimum = Math.min(...widths);
    const maximum = Math.max(...widths);
    if (maximum > 0 && maximum - minimum > maximum * 0.15) {
      add(
        "VERTICAL_WIDTHS_INCONSISTENT",
        "warning",
        "페이지 폭 차이가 15%를 넘어요. 세로 리더에서 확대·축소가 눈에 띌 수 있어요.",
        "pages",
      );
    }
  }
  if (directive.readingMode === "paged" && extremePagedPages > 0) {
    add(
      "PAGED_EXTREME_ASPECT_RATIO",
      "warning",
      `페이지 넘김 모드에 매우 긴 이미지가 ${extremePagedPages}장 있어요. 세로 스크롤 모드를 검토하세요.`,
      "pages",
    );
  }
  if (input.seriesLinked && !input.description.trim()) {
    add(
      "SERIES_METADATA_RECOMMENDED",
      "warning",
      "연재 회차라면 설명에 이번 화의 핵심 내용을 적어 두세요.",
      "description",
    );
  }

  if (input.community) {
    const communityIssues = validateCreatorCommunityMetadata(input.community, {
      format: "upload",
      pageCount: input.pages.length,
    });
    for (const issue of communityIssues) {
      const publiclyReadable = directive.visibility !== "private";
      const blocksPublication = publiclyReadable && (
        issue.code === "ALT_TEXT_REQUIRED"
        || issue.code === "ASSISTANCE_DISCLOSURE_REQUIRED"
        || issue.code === "RIGHTS_ATTRIBUTION_RECOMMENDED"
      );
      add(
        issue.code,
        blocksPublication ? "error" : "warning",
        issue.message,
        `community.${issue.path}`,
      );
    }
  }

  const policy = validateCreatorPublicationDirective(directive, {
    now: input.now,
    challengeLinked: input.challengeLinked,
  });
  for (const issue of policy.issues) {
    add(issue.code, issue.severity, issue.message, issue.path);
  }

  for (const blocked of input.episodeQc?.blocked ?? []) {
    add(
      `EPISODE_QC_BLOCKED_${blocked.id.toUpperCase().replace(/-/gu, "_")}`,
      "error",
      `검수 QC에서 아직 막힌 항목이 있어요: ${blocked.label}. 검수에서 해결한 뒤 다시 게시해 주세요.`,
      `episodeQc.${blocked.id}`,
    );
  }

  if (input.rightsBomItems?.length) {
    const rightsReport = evaluateRightsBomXRay(input.rightsBomItems);
    for (const item of rightsReport.items) {
      if (!item.commercialAllowed) {
        add(
          "NON_COMMERCIAL_BLOCK",
          directive.visibility === "private" ? "warning" : "error",
          resolveJosa(`${item.name}(${item.license})은(는) 비상업·미확인 라이선스라 상업 게시가 차단돼요. 상업 허용 소재로 교체하거나 출고 전 권리 X-Ray에서 크레딧 시트를 확인해 주세요.`),
          `rightsBom.${item.id}`,
        );
      } else if (item.attributionRequired && !input.community?.attributionText?.trim()) {
        add(
          "RIGHTS_ATTRIBUTION_RECOMMENDED",
          "warning",
          resolveJosa(`${item.name}(${item.license})은(는) 저작자(${item.author}) 표기가 권장돼요. 제작 참여·출처란이나 크레딧 시트에 반영해 주세요.`),
          `rightsBom.${item.id}`,
        );
      }
    }
  }

  if (input.rightsBomReceipts?.length) {
    const nowMs = (input.now ?? new Date()).getTime();
    for (const receipt of input.rightsBomReceipts) {
      if (
        typeof receipt.expiresAtMs === "number" &&
        Number.isFinite(receipt.expiresAtMs) &&
        receipt.expiresAtMs <= nowMs
      ) {
        add(
          "RENTAL_EXPIRED_BLOCK",
          "error",
          `${receipt.name}(${receipt.license})의 대여·사용 기간이 만료되어 게시가 차단돼요. 라이선스를 갱신하거나 대체 소재로 교체해 주세요.`,
          `rightsBom.receipt.${receipt.id}`,
        );
      }
    }
  }

  const deduplicated = issues.filter(
    (issue, index, all) =>
      all.findIndex(
        (candidate) => candidate.code === issue.code && candidate.path === issue.path,
      ) === index,
  );
  const errors = deduplicated.filter((issue) => issue.severity === "error");
  const warnings = deduplicated.filter((issue) => issue.severity === "warning");
  return {
    canPublish: errors.length === 0,
    issues: deduplicated,
    errors,
    warnings,
    directive,
  };
}

const VALID_RIGHTS_CATEGORIES = new Set<RightsAssetCategory>([
  "3d",
  "brush",
  "font",
  "texture",
  "audio",
  "ai",
]);

export function extractRightsBomFromPublicationDocument(
  doc: Record<string, unknown> | null | undefined,
): {
  readonly rightsBomItems: readonly RightsBomEntryInput[];
  readonly rightsBomReceipts: readonly StudioPublicationRightsReceiptCandidate[];
} {
  if (!doc || typeof doc !== "object") {
    return { rightsBomItems: [], rightsBomReceipts: [] };
  }
  const rawItems = Array.isArray(doc.rightsBom)
    ? doc.rightsBom
    : Array.isArray(doc.assets)
      ? doc.assets
      : [];
  const rightsBomItems: RightsBomEntryInput[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const rec = raw as Record<string, unknown>;
    const name = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : null;
    const license = typeof rec.license === "string" && rec.license.trim() ? rec.license.trim() : null;
    if (!name && !license) continue;
    const rawCat = typeof rec.category === "string" ? rec.category.trim().toLowerCase() : "texture";
    const category: RightsAssetCategory = VALID_RIGHTS_CATEGORIES.has(rawCat as RightsAssetCategory)
      ? (rawCat as RightsAssetCategory)
      : "texture";
    rightsBomItems.push({
      id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `asset-${rightsBomItems.length + 1}`,
      name: name ?? "이름 없는 소재",
      category,
      author: typeof rec.author === "string" && rec.author.trim() ? rec.author.trim() : "저작자 미기재",
      license: license ?? "UNKNOWN",
      sourceUrl: typeof rec.sourceUrl === "string" ? rec.sourceUrl.trim() : undefined,
    });
  }

  const rawReceipts = Array.isArray(doc.rightsBomReceipts)
    ? doc.rightsBomReceipts
    : Array.isArray(doc.rightsReceipts)
      ? doc.rightsReceipts
      : [];
  const rightsBomReceipts: StudioPublicationRightsReceiptCandidate[] = [];
  for (const raw of rawReceipts) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const rec = raw as Record<string, unknown>;
    const id = typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `receipt-${rightsBomReceipts.length + 1}`;
    const name = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim() : "대여 소재";
    const license = typeof rec.license === "string" && rec.license.trim() ? rec.license.trim() : "RENTAL";
    const expiresAtMs =
      typeof rec.expiresAtMs === "number" && Number.isFinite(rec.expiresAtMs)
        ? rec.expiresAtMs
        : typeof rec.expiresAt === "string" && Number.isFinite(Date.parse(rec.expiresAt))
          ? Date.parse(rec.expiresAt)
          : undefined;
    rightsBomReceipts.push({
      id,
      name,
      license,
      author: typeof rec.author === "string" ? rec.author.trim() : undefined,
      expiresAtMs,
    });
  }

  return { rightsBomItems, rightsBomReceipts };
}

const CONTENT_STEP_CODES = new Set<string>([
  "TITLE_REQUIRED",
  "PAGES_REQUIRED",
  "TOO_MANY_PAGES",
  "PAGE_ID_DUPLICATE",
  "PAGE_DIMENSIONS_INVALID",
  "DESCRIPTION_MISSING",
  "TAGS_MISSING",
  "TAG_DUPLICATE",
  "VERTICAL_LANDSCAPE_PAGE",
  "VERTICAL_WIDTHS_INCONSISTENT",
  "PAGED_EXTREME_ASPECT_RATIO",
  "SERIES_METADATA_RECOMMENDED",
]);

function isContentPreflightIssue(issue: StudioPublicationPreflightIssue): boolean {
  if (CONTENT_STEP_CODES.has(issue.code)) return true;
  if (issue.code.startsWith("EPISODE_QC_BLOCKED_")) return true;
  return (
    issue.path === "title" ||
    issue.path === "pages" ||
    issue.path.startsWith("pages[") ||
    issue.path === "description" ||
    issue.path.startsWith("tags") ||
    issue.path.startsWith("episodeQc.")
  );
}

export function resolveStudioPublicationErrorStep(
  issues: readonly StudioPublicationPreflightIssue[],
): "content" | "distribution" {
  const errors = issues.filter((issue) => issue.severity === "error");
  const pool = errors.length > 0 ? errors : issues;
  return pool.some(isContentPreflightIssue) ? "content" : "distribution";
}

export function formatStudioPreflightIssueSummary(
  issue: StudioPublicationPreflightIssue,
): {
  readonly categoryKo: string;
  readonly categoryEn: string;
  readonly guidanceKo: string;
  readonly guidanceEn: string;
} {
  if (issue.code === "NON_COMMERCIAL_BLOCK") {
    return {
      categoryKo: "상업 권리 차단",
      categoryEn: "Commercial rights block",
      guidanceKo: "비상업·미확인 소재 교체 또는 권리 X-Ray 확인",
      guidanceEn: "Replace restricted asset or inspect Rights X-Ray",
    };
  }
  if (issue.code === "RENTAL_EXPIRED_BLOCK") {
    return {
      categoryKo: "라이선스 기간 만료",
      categoryEn: "License expired",
      guidanceKo: "대여 기간 갱신 또는 대체 소재 적용",
      guidanceEn: "Renew asset license or swap asset",
    };
  }
  if (issue.code === "RIGHTS_ATTRIBUTION_RECOMMENDED") {
    return {
      categoryKo: "출처 표기 권장",
      categoryEn: "Attribution recommended",
      guidanceKo: "제작 참여·출처란 또는 크레딧 시트 반영",
      guidanceEn: "Add attribution to source note or credit sheet",
    };
  }
  if (isContentPreflightIssue(issue)) {
    return {
      categoryKo: "원고 · 작품 정보",
      categoryEn: "Content & pages",
      guidanceKo: "1단계 원고·작품 정보에서 수정",
      guidanceEn: "Edit in Step 1 (Content & Info)",
    };
  }
  if (issue.path.startsWith("community.")) {
    return {
      categoryKo: "접근성 · 제작 출처",
      categoryEn: "Accessibility & provenance",
      guidanceKo: "2단계 게시 설정의 접근성·권한 확인",
      guidanceEn: "Review Accessibility & Rights in Step 2",
    };
  }
  return {
    categoryKo: "공개 · 배포 정책",
    categoryEn: "Publishing & schedule",
    guidanceKo: "2단계 게시 설정에서 확인",
    guidanceEn: "Review Publishing Settings in Step 2",
  };
}
