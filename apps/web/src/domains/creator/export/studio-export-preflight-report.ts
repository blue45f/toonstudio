/**
 * 출고 프리플라이트 단일 보고서.
 *
 * 흩어져 있던 점검을 한 결과 모델로 묶는다. 새 규격 수치를 만들지 않고
 * 기존 검증기를 재사용한다.
 * - 규격: `export-preflight`의 출고 대상 프로필 + 플랫폼 규격 검증기 감사
 * - 스마트폰: 상용 게이트의 안전 분할 좌표와 375px 글자 기준
 * - 출처 표시: 형식별 파일 안 임베딩 가능 여부와 별도 기록 파일 경로
 * - 미리보기: 스마트폰·플랫폼 규격·인쇄 페이지 3종 모델
 */

import { resolveJosa } from "@/shared/lib/resolve-josa";
import {
  WEBTOON_PLATFORM_SPECS,
  WebtoonPlatformSpecValidator,
  type SpecProvenance,
  type WebtoonImageFormat,
  type WebtoonPlatformId,
} from "../assistant/webtoon-platform-spec-validator";
import {
  STUDIO_EXPORT_TARGET_PROFILES,
  type StudioExportTargetId,
} from "./export-preflight";
import {
  computeSafeSliceYs,
  type PreflightBubbleBox,
} from "./studio-commercial-preflight-gate";
import {
  buildExportPlatformPreview,
  buildExportPrintPreview,
  type ExportPlatformPreview,
  type ExportPrintPreview,
  type ExportPrintPreviewInput,
} from "./studio-export-preview-model";
import { PROVENANCE_EMBED_CAPABILITIES } from "./studio-export-provenance-capabilities";

export type {
  ExportPlatformPreview,
  ExportPrintPreview,
  ExportPrintPreviewInput,
} from "./studio-export-preview-model";

export type ExportPreflightGrade = "pass" | "warn" | "blocked";
export type ExportPreflightArea = "spec" | "phone" | "provenance";

export interface ExportPreflightItem {
  readonly id: string;
  readonly area: ExportPreflightArea;
  readonly grade: ExportPreflightGrade;
  readonly labelKo: string;
  readonly detailKo: string;
  /** 한 번에 고칠 행동. 통과 항목은 없다. */
  readonly fixKo: string | null;
}

export interface ExportPreflightCutBox {
  readonly id: string;
  readonly topY: number;
  readonly bottomY: number;
}

export interface ExportPreflightPhoneInput {
  readonly viewportWidthPx?: number;
  readonly viewportHeightPx?: number;
  readonly cuts?: readonly ExportPreflightCutBox[];
  readonly bubbles?: readonly PreflightBubbleBox[];
  /** 비우면 안전 분할 좌표로 계산한다. */
  readonly sliceBoundaryYsPx?: readonly number[];
}

export type ExportProvenanceMethod = "embedded" | "sidecar-manual" | "missing";

export interface ExportProvenanceRoute {
  readonly format: string;
  readonly method: ExportProvenanceMethod;
  readonly labelKo: string;
  /** 파일 안에 심을 수 없을 때의 이유. */
  readonly reasonKo?: string;
}

/**
 * 형식별 출처 표시 경로. 임베딩 가능 여부는 임베더의 능력 표가 근거다.
 * 심을 수 있는 형식은 내보내기 토글이 켜져 있을 때 파일 안에 표시가 들어간다.
 */
export const EXPORT_PROVENANCE_ROUTES: readonly ExportProvenanceRoute[] = Object.freeze(
  Object.entries(PROVENANCE_EMBED_CAPABILITIES).map(([format, capability]) =>
    Object.freeze({
      format,
      method: capability.supported
        ? "embedded" as const
        : "sidecar-manual" as const,
      labelKo: `${format.toUpperCase()} ${capability.methodKo}`,
      ...(capability.reasonKo ? { reasonKo: capability.reasonKo } : {}),
    }),
  ),
);

export interface ExportPreflightReportInput {
  readonly target: StudioExportTargetId;
  readonly format: string;
  readonly widthPx: number;
  readonly heightPx: number;
  /** 분할한 파일별 높이. 한 파일이면 전체 높이 하나. */
  readonly segmentHeightsPx: readonly number[];
  /** 파일별 실제 용량. 비우면 전체 추정치를 높이 비율로 나눈다. */
  readonly segmentBytes?: readonly number[];
  readonly estimatedTotalBytes?: number;
  /** 플랫폼 규격 프리셋을 고른 경우에만. */
  readonly platformId?: WebtoonPlatformId;
  readonly phone?: ExportPreflightPhoneInput;
  /** 인쇄 미리보기 판형. 비우면 첫 판형 프리셋·300dpi로 본다. */
  readonly print?: ExportPrintPreviewInput;
  readonly provenance: {
    readonly aiGeneratedCount: number;
    readonly disclosurePrepared: boolean;
    readonly plannedFormats?: readonly string[];
    readonly sidecarReceiptPlanned: boolean;
  };
}

export interface ExportPreflightPhonePreview {
  readonly viewportWidthPx: number;
  readonly viewportHeightPx: number;
  readonly scale: number;
  readonly screenCount: number;
  readonly smallestTextPx: number | null;
  readonly screens: readonly {
    readonly index: number;
    readonly topY: number;
    readonly bottomY: number;
    readonly cutIds: readonly string[];
  }[];
  readonly screensTruncated: boolean;
}

export interface ExportPreflightReport {
  readonly grade: ExportPreflightGrade;
  readonly headlineKo: string;
  readonly counts: Readonly<Record<ExportPreflightGrade, number>>;
  readonly items: readonly ExportPreflightItem[];
  /** 가장 먼저 고칠 행동 하나. */
  readonly nextFixKo: string | null;
  readonly fileCount: number;
  readonly totalBytes: number | null;
  readonly bytesEstimated: boolean;
  readonly phonePreview: ExportPreflightPhonePreview;
  readonly platformPreview: ExportPlatformPreview;
  readonly printPreview: ExportPrintPreview;
  readonly provenanceMissingFormats: readonly string[];
}

const PHONE_WIDTH_PX = 375;
const PHONE_HEIGHT_PX = 812;
const MIN_PHONE_TEXT_PX = 11;
const CUT_EDGE_MARGIN_PX = 24;
const MIN_PHONE_GUTTER_PX = 16;
const MAX_PREVIEW_SCREENS = 120;
const IMAGE_FORMATS: readonly string[] = ["jpg", "png", "webp", "gif"];

function item(
  id: string,
  area: ExportPreflightArea,
  grade: ExportPreflightGrade,
  labelKo: string,
  detailKo: string,
  fixKo: string | null = null,
): ExportPreflightItem {
  return Object.freeze({ id, area, grade, labelKo, detailKo, fixKo });
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${Math.round(bytes)}B`;
}

/**
 * 근거가 약한 규격 수치로는 출고를 막지 않는다.
 * 플랫폼 규격 검증기의 심각도 상한 규칙과 같은 기준이다.
 */
function cappedGrade(provenance: SpecProvenance): ExportPreflightGrade {
  if (provenance.kind === "craft-guidance") return "warn";
  if (provenance.confidence === "official") return "blocked";
  if (provenance.confidence === "third-party" && provenance.corroborated === true) {
    return "blocked";
  }
  return "warn";
}

function validateInput(input: ExportPreflightReportInput): void {
  const badSegment = input.segmentHeightsPx.some(
    (height) => !Number.isFinite(height) || height <= 0,
  );
  if (
    !Number.isFinite(input.widthPx) || input.widthPx <= 0
    || !Number.isFinite(input.heightPx) || input.heightPx <= 0
    || input.segmentHeightsPx.length === 0 || badSegment
    || !input.format.trim()
    || !Number.isInteger(input.provenance.aiGeneratedCount)
    || input.provenance.aiGeneratedCount < 0
  ) {
    throw new RangeError("출고 프리플라이트 입력이 올바르지 않아요.");
  }
}

function segmentBytesOf(input: ExportPreflightReportInput): {
  readonly bytes: readonly number[] | null;
  readonly estimated: boolean;
} {
  if (
    input.segmentBytes
    && input.segmentBytes.length === input.segmentHeightsPx.length
    && input.segmentBytes.every((bytes) => Number.isFinite(bytes) && bytes > 0)
  ) {
    return { bytes: input.segmentBytes, estimated: false };
  }
  if (input.estimatedTotalBytes !== undefined && input.estimatedTotalBytes > 0) {
    const totalHeight = input.segmentHeightsPx.reduce((sum, height) => sum + height, 0);
    return {
      bytes: input.segmentHeightsPx.map(
        (height) => (input.estimatedTotalBytes as number) * (height / totalHeight),
      ),
      estimated: true,
    };
  }
  return { bytes: null, estimated: false };
}

function specItems(
  input: ExportPreflightReportInput,
  segmentBytes: readonly number[] | null,
  bytesEstimated: boolean,
): ExportPreflightItem[] {
  const profile = STUDIO_EXPORT_TARGET_PROFILES[input.target];
  const spec = input.platformId ? WEBTOON_PLATFORM_SPECS[input.platformId] : null;
  const format = input.format.trim().toLowerCase();
  const items: ExportPreflightItem[] = [];
  const fileCount = input.segmentHeightsPx.length;
  const maxSegmentHeight = Math.max(...input.segmentHeightsPx);

  // 형식·폭·회차 합계는 플랫폼 프리셋이 있으면 검증기 감사를 그대로 쓴다.
  // 규격표 자체의 출처 단서(provenance)와 전체 높이·장당 용량은 아래 항목과 겹쳐 뺀다.
  let auditCoveredWidth = false;
  let auditCoveredFormat = false;
  if (spec && input.platformId) {
    const audit = new WebtoonPlatformSpecValidator().audit(input.platformId, {
      width: input.widthPx,
      height: input.heightPx,
      ...(IMAGE_FORMATS.includes(format)
        ? { format: format as WebtoonImageFormat }
        : {}),
      ...(segmentBytes ? { estimatedSizeBytes: Math.max(...segmentBytes) } : {}),
      ...(segmentBytes
        ? { episodeTotalBytes: segmentBytes.reduce((sum, bytes) => sum + bytes, 0) }
        : {}),
      episodeImageCount: fileCount,
    });
    for (const issue of audit.issues) {
      if (issue.field === "provenance" || issue.field === "height" || issue.field === "size") {
        continue;
      }
      if (issue.field === "width") auditCoveredWidth = true;
      if (issue.field === "format") auditCoveredFormat = true;
      items.push(item(
        `spec:platform-${issue.field}`,
        "spec",
        issue.grade === "fail" ? "blocked" : "warn",
        `${spec.name} 규격`,
        issue.message,
        issue.recommendation,
      ));
    }
  }

  if (!auditCoveredFormat) {
    const allowed = profile.allowedFormats.includes(format);
    items.push(item(
      "spec:format",
      "spec",
      allowed ? "pass" : "blocked",
      "파일 형식",
      allowed
        ? `${format.toUpperCase()} · ${profile.labelKo}에서 쓸 수 있어요.`
        : resolveJosa(`${format.toUpperCase()}은(는) ${profile.labelKo}에서 쓸 수 없어요.`),
      allowed ? null : `${profile.allowedFormats.join(", ").toUpperCase()} 중 하나로 바꾸세요.`,
    ));
  }

  if (!auditCoveredWidth) {
    if (profile.exactWidth !== undefined && input.widthPx !== profile.exactWidth) {
      items.push(item(
        "spec:width",
        "spec",
        "warn",
        "가로 폭",
        `현재 ${input.widthPx}px · 권장 ${profile.exactWidth}px`,
        `가로 폭을 ${profile.exactWidth}px로 맞춰 내보내세요.`,
      ));
    } else if (profile.maxWidth !== undefined && input.widthPx > profile.maxWidth) {
      items.push(item(
        "spec:width",
        "spec",
        "blocked",
        "가로 폭",
        `현재 ${input.widthPx}px · 최대 ${profile.maxWidth}px`,
        `${profile.maxWidth}px 이하로 줄이세요.`,
      ));
    } else {
      items.push(item(
        "spec:width",
        "spec",
        "pass",
        "가로 폭",
        `${input.widthPx}px`,
      ));
    }
  }

  // 슬라이스 길이: 대상 프로필 상한과 플랫폼 상한 중 엄한 쪽으로 본다.
  const genericLimit = profile.maxSegmentHeight;
  const platformLimit = spec?.maxSliceHeightPx;
  const overGeneric = genericLimit !== undefined && maxSegmentHeight > genericLimit;
  const overPlatform = platformLimit !== undefined && maxSegmentHeight > platformLimit;
  if (overGeneric || overPlatform) {
    const grade: ExportPreflightGrade = overGeneric || !spec
      ? "blocked"
      : cappedGrade(spec.provenance.height);
    const limit = Math.min(genericLimit ?? Infinity, platformLimit ?? Infinity);
    items.push(item(
      "spec:slice-length",
      "spec",
      grade,
      "파일별 세로 길이",
      `가장 긴 파일 ${Math.round(maxSegmentHeight).toLocaleString("ko-KR")}px · 상한 ${limit.toLocaleString("ko-KR")}px`,
      "컷 사이 여백에서 더 잘게 나누세요.",
    ));
  } else {
    items.push(item(
      "spec:slice-length",
      "spec",
      "pass",
      "파일별 세로 길이",
      `가장 긴 파일 ${Math.round(maxSegmentHeight).toLocaleString("ko-KR")}px`,
    ));
  }

  const maxImageCount = spec?.episodeBudget?.maxImageCount;
  if (maxImageCount !== undefined && fileCount > maxImageCount && spec?.episodeBudget) {
    items.push(item(
      "spec:file-count",
      "spec",
      cappedGrade(spec.episodeBudget.provenance),
      "파일 수",
      `${fileCount}개 · 상한 ${maxImageCount}개`,
      "분할 높이를 키워 파일 수를 줄이세요.",
    ));
  } else {
    items.push(item(
      "spec:file-count",
      "spec",
      "pass",
      "파일 수",
      maxImageCount !== undefined ? `${fileCount}개 · 상한 ${maxImageCount}개` : `${fileCount}개`,
    ));
  }

  if (!segmentBytes) {
    items.push(item(
      "spec:file-size",
      "spec",
      "warn",
      "용량",
      "예상 용량 정보가 없어 확인하지 못했어요.",
      "내보내기 전에 예상 용량을 확인하세요.",
    ));
  } else {
    const maxBytes = Math.max(...segmentBytes);
    const totalBytes = segmentBytes.reduce((sum, bytes) => sum + bytes, 0);
    const genericByteLimit = profile.maxFileSizeBytes;
    const platformByteLimit = spec?.maxFileSizeBytes;
    const overGenericBytes = genericByteLimit !== undefined && maxBytes > genericByteLimit;
    const overPlatformBytes = platformByteLimit !== undefined && maxBytes > platformByteLimit;
    const estimateNote = bytesEstimated ? " (추정치)" : "";
    if (overGenericBytes || overPlatformBytes) {
      const grade: ExportPreflightGrade = overGenericBytes || !spec
        ? "blocked"
        : cappedGrade(spec.provenance.size);
      const limit = Math.min(genericByteLimit ?? Infinity, platformByteLimit ?? Infinity);
      items.push(item(
        "spec:file-size",
        "spec",
        grade,
        "용량",
        `가장 큰 파일 ${formatBytes(maxBytes)}${estimateNote} · 장당 상한 ${formatBytes(limit)} · 합계 ${formatBytes(totalBytes)}`,
        "품질을 낮추거나 파일을 더 나누세요.",
      ));
    } else {
      items.push(item(
        "spec:file-size",
        "spec",
        "pass",
        "용량",
        `가장 큰 파일 ${formatBytes(maxBytes)}${estimateNote} · 합계 ${formatBytes(totalBytes)}`,
      ));
    }
  }

  return items;
}

function phoneModel(input: ExportPreflightReportInput): {
  readonly preview: ExportPreflightPhonePreview;
  readonly items: ExportPreflightItem[];
} {
  const phone = input.phone ?? {};
  const viewportWidthPx = phone.viewportWidthPx ?? PHONE_WIDTH_PX;
  const viewportHeightPx = phone.viewportHeightPx ?? PHONE_HEIGHT_PX;
  const scale = viewportWidthPx / input.widthPx;
  const cuts = [...(phone.cuts ?? [])].sort((a, b) => a.topY - b.topY);
  const bubbles = phone.bubbles ?? [];
  const profile = STUDIO_EXPORT_TARGET_PROFILES[input.target];
  const boundaries = phone.sliceBoundaryYsPx
    ?? (profile.maxSegmentHeight
      ? computeSafeSliceYs(input.heightPx, profile.maxSegmentHeight, bubbles).sliceYs
      : []);

  const screenHeightDocPx = viewportHeightPx / scale;
  const screenCount = Math.max(1, Math.ceil(input.heightPx / screenHeightDocPx));
  const shownScreens = Math.min(screenCount, MAX_PREVIEW_SCREENS);
  const screens = Array.from({ length: shownScreens }, (_, index) => {
    const topY = Math.round(index * screenHeightDocPx);
    const bottomY = Math.round(Math.min(input.heightPx, (index + 1) * screenHeightDocPx));
    return Object.freeze({
      index,
      topY,
      bottomY,
      cutIds: Object.freeze(
        cuts.filter((cut) => cut.bottomY > topY && cut.topY < bottomY).map((cut) => cut.id),
      ),
    });
  });

  const renderedTextPx = bubbles.map((bubble) => bubble.fontSizePx * scale);
  const smallestTextPx = renderedTextPx.length > 0
    ? Math.round(Math.min(...renderedTextPx) * 10) / 10
    : null;
  const preview: ExportPreflightPhonePreview = Object.freeze({
    viewportWidthPx,
    viewportHeightPx,
    scale,
    screenCount,
    smallestTextPx,
    screens: Object.freeze(screens),
    screensTruncated: screenCount > shownScreens,
  });

  const items: ExportPreflightItem[] = [];

  if (bubbles.length === 0) {
    items.push(item(
      "phone:text",
      "phone",
      "warn",
      "말풍선 글자",
      "대사 정보가 없어 스마트폰 크기로 확인하지 못했어요.",
      "스마트폰 미리보기에서 가장 작은 대사를 직접 확인하세요.",
    ));
  } else {
    const smallCount = renderedTextPx.filter((px) => px < MIN_PHONE_TEXT_PX).length;
    items.push(item(
      "phone:text",
      "phone",
      smallCount > 0 ? "warn" : "pass",
      "말풍선 글자",
      smallCount > 0
        ? `가장 작은 글자 ${smallestTextPx}px · 권장 ${MIN_PHONE_TEXT_PX}px 미만 ${smallCount}곳`
        : `가장 작은 글자 ${smallestTextPx}px`,
      smallCount > 0 ? "작은 대사의 글자를 키우세요." : null,
    ));
  }

  const bubbleCuts = boundaries.filter((y) =>
    bubbles.some((bubble) => y > bubble.topY && y < bubble.bottomY));
  if (bubbleCuts.length > 0) {
    items.push(item(
      "phone:boundary-bubble",
      "phone",
      "blocked",
      "분할 경계",
      `파일 경계 ${bubbleCuts.length}곳이 말풍선을 가로질러요.`,
      "경계를 컷 사이 여백으로 옮기세요.",
    ));
  } else {
    const cutThrough = boundaries.filter((y) =>
      cuts.some((cut) => y > cut.topY + CUT_EDGE_MARGIN_PX && y < cut.bottomY - CUT_EDGE_MARGIN_PX));
    const unverified = boundaries.length > 0 && cuts.length === 0 && bubbles.length === 0;
    items.push(item(
      "phone:boundary-cut",
      "phone",
      cutThrough.length > 0 || unverified ? "warn" : "pass",
      "분할 경계",
      boundaries.length === 0
        ? "한 파일로 나가요."
        : unverified
          ? `파일 경계 ${boundaries.length}곳이 컷을 자르는지 확인할 정보가 없어요.`
          : cutThrough.length > 0
            ? `파일 경계 ${cutThrough.length}곳이 컷 중간을 지나요.`
            : `파일 경계 ${boundaries.length}곳 모두 컷 사이 여백에 있어요.`,
      cutThrough.length > 0
        ? "경계를 컷 사이 여백으로 옮기세요."
        : unverified
          ? "스마트폰 미리보기에서 경계 위치를 확인하세요."
          : null,
    ));
  }

  if (cuts.length === 0) {
    items.push(item(
      "phone:cut-flow",
      "phone",
      "warn",
      "컷 흐름",
      "컷 정보가 없어 세로 스크롤 흐름을 확인하지 못했어요.",
      "스마트폰 미리보기로 컷이 이어지는지 확인하세요.",
    ));
  } else {
    const tallCuts = cuts.filter(
      (cut) => (cut.bottomY - cut.topY) * scale > viewportHeightPx,
    ).length;
    const narrowGutters = cuts.slice(1).filter((cut, index) => {
      const gap = (cut.topY - (cuts[index]?.bottomY ?? cut.topY)) * scale;
      return gap >= 0 && gap < MIN_PHONE_GUTTER_PX;
    }).length;
    if (tallCuts > 0 || narrowGutters > 0) {
      const parts = [
        tallCuts > 0 ? `한 화면보다 긴 컷 ${tallCuts}개` : null,
        narrowGutters > 0 ? `컷 간격이 좁은 곳 ${narrowGutters}곳` : null,
      ].filter(Boolean).join(" · ");
      items.push(item(
        "phone:cut-flow",
        "phone",
        "warn",
        "컷 흐름",
        `${parts} · 전체 ${screenCount}화면`,
        "긴 컷을 나누거나 컷 사이 여백을 넓히세요.",
      ));
    } else {
      items.push(item(
        "phone:cut-flow",
        "phone",
        "pass",
        "컷 흐름",
        `컷 ${cuts.length}개 · 전체 ${screenCount}화면`,
      ));
    }
  }

  return { preview, items };
}

function provenanceItems(input: ExportPreflightReportInput): {
  readonly items: ExportPreflightItem[];
  readonly missingFormats: readonly string[];
} {
  const profile = STUDIO_EXPORT_TARGET_PROFILES[input.target];
  const { aiGeneratedCount, disclosurePrepared, sidecarReceiptPlanned } = input.provenance;
  const formats = [...new Set(
    (input.provenance.plannedFormats ?? [input.format])
      .map((format) => format.trim().toLowerCase())
      .filter(Boolean),
  )];
  const missingFormats: string[] = [];
  const items: ExportPreflightItem[] = [];

  if (aiGeneratedCount === 0) {
    items.push(item(
      "provenance:none",
      "provenance",
      "pass",
      "AI 출처 표시",
      "AI 생성물이 없어요.",
    ));
    return { items, missingFormats: Object.freeze(missingFormats) };
  }

  for (const format of formats) {
    const route = EXPORT_PROVENANCE_ROUTES.find((entry) => entry.format === format);
    const method = route?.method ?? "missing";
    if (method === "embedded" && disclosurePrepared) {
      items.push(item(
        `provenance:${format}`,
        "provenance",
        "pass",
        "AI 출처 표시",
        `${format.toUpperCase()} 파일 안에 표시가 들어가요 (${route?.labelKo ?? "파일 안 표시"}).`,
      ));
    } else if (method === "embedded") {
      missingFormats.push(format);
      items.push(item(
        `provenance:${format}`,
        "provenance",
        profile.requireAiDisclosure ? "blocked" : "warn",
        "AI 출처 표시",
        `${format.toUpperCase()} 파일 안 표시가 아직 준비되지 않았어요.`,
        "내보내기에서 출처 표시를 켜세요.",
      ));
    } else if (sidecarReceiptPlanned) {
      items.push(item(
        `provenance:${format}`,
        "provenance",
        "warn",
        "AI 출처 표시",
        `${format.toUpperCase()} 파일 안에는 표시가 없고 별도 기록 파일로만 남아요.`
          + (route?.reasonKo ? ` ${route.reasonKo}` : ""),
        "기록 파일을 결과물과 함께 보관하세요.",
      ));
    } else {
      missingFormats.push(format);
      items.push(item(
        `provenance:${format}`,
        "provenance",
        profile.requireAiDisclosure && !disclosurePrepared ? "blocked" : "warn",
        "AI 출처 표시",
        `${format.toUpperCase()} 경로에서는 표시가 누락돼요.`
          + (route?.reasonKo ? ` ${route.reasonKo}` : ""),
        "출처 기록 파일을 함께 받으세요.",
      ));
    }
  }

  return { items, missingFormats: Object.freeze(missingFormats) };
}

const GRADE_ORDER: Readonly<Record<ExportPreflightGrade, number>> = {
  blocked: 0,
  warn: 1,
  pass: 2,
};

/** 판정 하나에 문장 하나. 신호를 합쳐 보여 주는 화면도 같은 문장을 쓴다. */
export function exportPreflightHeadlineKo(grade: ExportPreflightGrade): string {
  if (grade === "pass") return "내보낼 준비가 됐어요.";
  if (grade === "warn") return "내보낼 수 있어요. 확인할 항목이 있어요.";
  return "먼저 고칠 항목이 있어요.";
}

/** 규격·스마트폰·출처 표시를 한 번에 검사한다. 내보내기 동작은 바꾸지 않는다. */
export function buildExportPreflightReport(
  input: ExportPreflightReportInput,
): ExportPreflightReport {
  validateInput(input);
  const { bytes: segmentBytes, estimated } = segmentBytesOf(input);
  const phone = phoneModel(input);
  const provenance = provenanceItems(input);
  const items = [
    ...specItems(input, segmentBytes, estimated),
    ...phone.items,
    ...provenance.items,
  ].sort((a, b) => GRADE_ORDER[a.grade] - GRADE_ORDER[b.grade]);

  const counts: Record<ExportPreflightGrade, number> = { pass: 0, warn: 0, blocked: 0 };
  for (const entry of items) counts[entry.grade] += 1;
  const grade: ExportPreflightGrade = counts.blocked > 0
    ? "blocked"
    : counts.warn > 0
      ? "warn"
      : "pass";
  const nextFix = items.find((entry) => entry.grade !== "pass" && entry.fixKo)?.fixKo ?? null;

  return Object.freeze({
    grade,
    headlineKo: exportPreflightHeadlineKo(grade),
    counts: Object.freeze(counts),
    items: Object.freeze(items.map((entry) => Object.freeze(entry))),
    nextFixKo: nextFix,
    fileCount: input.segmentHeightsPx.length,
    totalBytes: segmentBytes
      ? Math.round(segmentBytes.reduce((sum, bytes) => sum + bytes, 0))
      : null,
    bytesEstimated: estimated,
    phonePreview: phone.preview,
    platformPreview: buildExportPlatformPreview({
      target: input.target,
      format: input.format,
      widthPx: input.widthPx,
      segmentHeightsPx: input.segmentHeightsPx,
      segmentBytes,
      ...(input.platformId ? { platformId: input.platformId } : {}),
    }),
    printPreview: buildExportPrintPreview({
      widthPx: input.widthPx,
      heightPx: input.heightPx,
      cuts: input.phone?.cuts ?? [],
      ...(input.print ? { print: input.print } : {}),
    }),
    provenanceMissingFormats: provenance.missingFormats,
  });
}
