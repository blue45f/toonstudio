import {
  STUDIO_PROJECT_MAX_CANVAS_HEIGHT,
  STUDIO_PROJECT_MAX_PAGES,
} from "./project-file";

import { resolveStudioCbzWarning } from "../status-i18n/studio-producer-error-i18n-interchange-cbz";
import { resolveStudioOpenRasterWarning } from "../status-i18n/studio-producer-error-i18n-interchange-ora";
import {
  resolveStudioPsdDecision,
  resolveStudioPsdDecisionAlternative,
  resolveStudioPsdSkipEntry,
} from "../status-i18n/studio-producer-error-i18n-psd-import";
import type { StudioCbzImportResult } from "../workspace/cbz-interchange";
import type {
  StudioInterchangeLossConstraint,
  StudioInterchangeLossPreviewInput,
} from "../workspace/interchange-loss-preview";
import type { StudioOpenRasterImportResult } from "../studio-openraster-interchange";
import { formatPsdAdjustmentReportLines } from "../export/psd-adjustment-report";
import type {
  PsdImportResult,
  PsdInterchangeFeature,
} from "../studio-psd-import";

export interface StudioDocumentInterchangePreviewOptions {
  readonly canvasWidth: number;
  readonly maxEmbeddedBytes: number;
  readonly currentPageCount?: number;
}

function scaledDimensions(
  width: number,
  height: number,
  canvasWidth: number,
): { width: number; height: number } {
  const scale = Math.min(1, canvasWidth / Math.max(1, width));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function embeddedBudgetConstraint(
  bytes: number,
  maximum: number,
): StudioInterchangeLossConstraint | null {
  if (bytes <= maximum) return null;
  return {
    category: "editability",
    gate: "blocking",
    message: `검증된 이미지 ${Math.ceil(bytes / 1024 / 1024)}MB가 이 기기의 프로젝트 포함 한도 ${Math.round(maximum / 1024 / 1024)}MB를 넘어요. 파일을 나누거나 이미지를 줄여 주세요.`,
  };
}

function estimateDataUrlStorageBytes(value: unknown): number {
  if (typeof value !== "string") return 0;
  // PSD proxy sources are data URLs already. Their ASCII string length, rather than decoded
  // pixels, is the durable JSON payload that counts against the project budget.
  return value.length;
}

function estimateBlobDataUrlStorageBytes(rawBytes: number, itemCount: number): number {
  if (!Number.isSafeInteger(rawBytes) || rawBytes < 0) return Number.POSITIVE_INFINITY;
  return Math.ceil(rawBytes / 3) * 4 + Math.max(0, itemCount) * 128;
}

function boundedMessages(
  messages: readonly string[],
  category: StudioInterchangeLossConstraint["category"],
  severity: "notice" | "warning" = "warning",
): StudioInterchangeLossConstraint[] {
  const visible = messages.slice(0, 12).map((message) => ({ category, severity, message }) as const);
  if (messages.length > visible.length) {
    visible.push({
      category,
      severity,
      message: `같은 유형의 추가 알림 ${messages.length - visible.length}건은 가져오기 결과에서 확인할 수 있어요.`,
    });
  }
  return visible;
}

/**
 * 집계자 예외 (A4 D4, R12): cbz/ora 경고 채널은 생산자가 구조화 코드+variant+params만
 * 방출하므로, 문자열로 고정된 이 집계 경계에서 리졸버로 해석해 기존 message 합성
 * 형태(withWarningCount 포함)를 그대로 유지한다. Dialog 렌더는 무변경이다.
 */
function aggregateCodecWarnings<T extends Readonly<{ code: string }>>(
  warnings: readonly T[],
  map: (warning: T, count: number) => StudioInterchangeLossConstraint,
): StudioInterchangeLossConstraint[] {
  const groups = new Map<string, { first: T; count: number }>();
  for (const warning of warnings) {
    const current = groups.get(warning.code);
    if (current) current.count += 1;
    else groups.set(warning.code, { first: warning, count: 1 });
  }
  return [...groups.values()].map(({ first, count }) => map(first, count));
}

function withWarningCount(message: string, count: number): string {
  return count > 1 ? `${message} · 같은 유형 ${count.toLocaleString("ko-KR")}건` : message;
}

function canvasHeightConstraint(height: number): StudioInterchangeLossConstraint | null {
  if (height <= STUDIO_PROJECT_MAX_CANVAS_HEIGHT) return null;
  return {
    category: "resolution",
    gate: "blocking",
    message: `적용될 페이지 높이 ${height.toLocaleString("ko-KR")}px가 프로젝트 저장 한도 ${STUDIO_PROJECT_MAX_CANVAS_HEIGHT.toLocaleString("ko-KR")}px를 넘어요. 원본을 나누거나 크기를 줄여 주세요.`,
  };
}

function psdFeatureCategory(
  feature: PsdInterchangeFeature,
): StudioInterchangeLossConstraint["category"] {
  if (feature === "layers" || feature === "groups" || feature === "blend-mode") return "layers";
  if (feature === "resolution") return "resolution";
  if (feature === "layer-mask" || feature === "clipping") return "alpha";
  if (feature === "color-space" || feature === "bit-depth") return "color-space";
  return "editability";
}

export function createStudioPsdImportLossPreview(
  fileName: string,
  result: PsdImportResult,
  options: StudioDocumentInterchangePreviewOptions,
): StudioInterchangeLossPreviewInput {
  const displayed = scaledDimensions(result.sourceWidth, result.sourceHeight, options.canvasWidth);
  const originalLayerPixels = result.layerPixelStorage === "native-png";
  const constraints: StudioInterchangeLossConstraint[] =
    result.lossManifest?.decisions
      .filter((decision) => decision.disposition !== "preserved")
      .map((decision) => {
        // A4 D4 (R15): 가져오기 결정은 코드로, 내보내기 결정은 message로 해석한다.
        const message = resolveStudioPsdDecision(decision);
        const alternative = resolveStudioPsdDecisionAlternative(decision);
        return {
          category: psdFeatureCategory(decision.feature),
          ...(decision.disposition === "blocked" ? { gate: "blocking" as const } : {}),
          severity: "warning" as const,
          message: alternative ? `${message} 대안: ${alternative}` : message,
        };
      }) ?? [];
  // 조정 레이어 대응표·충실도 리포트는 손실 고지와 별개로 항상 보여 준다 —
  // "전부 복원됨"으로 읽히지 않게 정확/근사/파라미터만 보존/제외를 나눠 표기한다.
  if (result.adjustmentReport) {
    const reportLines = formatPsdAdjustmentReportLines(result.adjustmentReport);
    reportLines.forEach((line, index) => {
      constraints.push({
        category: "editability",
        severity: index < 2 ? "notice" : "warning",
        message: line,
      });
    });
  }
  constraints.push(...boundedMessages(result.skipped.map(resolveStudioPsdSkipEntry), "editability"));
  if (result.originalFile) constraints.push({
    category: "editability", severity: "notice",
    message: "적용하면 원본 PSD를 이 기기에 그대로 보관하고 프로젝트에 연결해요. 다른 기기로 옮길 때는 원본이 들어 있는 프로젝트 아카이브를 써 주세요.",
  });
  if (result.compositeElement) constraints.push({
    category: "editability", severity: "notice",
    message: "원본에 저장된 합성본을 고르면 조정, 효과, 그룹 합성 결과를 한 장의 이미지로 그대로 가져와요. 개별 레이어 편집과 텍스트 편집본은 레이어 방식에서 쓸 수 있어요.",
  });
  if (originalLayerPixels) constraints.push({
    category: "resolution", severity: "notice",
    message: "각 레이어의 원본 픽셀을 무손실 PNG로 보관해요. 페이지에 맞춘 배치 크기는 저장 픽셀 크기와 달라요. 원본 PSD의 편집 구조가 모두 그대로 남는다는 뜻은 아니에요.",
  });
  const embeddedBytes = result.elements.reduce(
    (total, element) =>
      total
      + estimateDataUrlStorageBytes(element.src)
      + estimateDataUrlStorageBytes(element.maskSrc),
    0,
  );
  const budget = embeddedBudgetConstraint(embeddedBytes, options.maxEmbeddedBytes);
  if (budget) constraints.push(budget);
  const height = canvasHeightConstraint(displayed.height);
  if (height) constraints.push(height);
  return {
    format: "psd",
    fileName,
    source: {
      pageCount: 1,
      layerCount: result.elements.length + (result.adjustmentLayers?.length ?? 0),
      width: result.sourceWidth,
      height: result.sourceHeight,
      alpha: "unknown",
      colorSpace: result.lossManifest
        ? `${result.lossManifest.source.colorMode} ${result.lossManifest.source.bitsPerChannel}bit`
        : "PSD 내장 프로필 또는 미확인",
      editability: "layered",
    },
    result: {
      pageCount: 1,
      layerCount: result.elements.length + (result.adjustmentLayers?.length ?? 0),
      width: displayed.width,
      height: displayed.height,
      alpha: "present",
      colorSpace: result.lossManifest
        ? `${result.lossManifest.target.colorMode} ${result.lossManifest.target.bitsPerChannel}bit`
        : "sRGB 캔버스",
      editability: "layered",
    },
    proxy: {
      enabled: !originalLayerPixels && (result.scale < 1 || result.sourceWidth > 1_280 || result.sourceHeight > 1_280),
      format: originalLayerPixels
        ? "원본 해상도 PNG 레이어"
        : result.elements.some((element) => element.maskSrc)
          ? "WebP 레이어 + 무손실 PNG 마스크"
          : "WebP 레이어",
      width: displayed.width,
      height: displayed.height,
      originalRetained: !!result.originalFile,
    },
    constraints,
  };
}

function openRasterAlpha(result: StudioOpenRasterImportResult) {
  const colorType = result.mergedImageInfo.colorType;
  if (colorType === 4 || colorType === 6) return "present" as const;
  return colorType === 0 || colorType === 2
    ? "opaque" as const
    : "unknown" as const;
}

export function createStudioOpenRasterImportLossPreview(
  fileName: string,
  result: StudioOpenRasterImportResult,
  options: StudioDocumentInterchangePreviewOptions,
): StudioInterchangeLossPreviewInput {
  const displayed = scaledDimensions(result.width, result.height, options.canvasWidth);
  const layerBytes = result.layers.reduce((total, layer) => total + layer.byteLength, 0);
  const embeddedBytes = estimateBlobDataUrlStorageBytes(layerBytes, result.layers.length);
  const constraints = aggregateCodecWarnings(result.warnings, (warning, count) => ({
    category: warning.code === "GROUPS_FLATTENED"
      ? "layers"
      : warning.code === "PREVIEW_DIMENSION_MISMATCH"
        ? "resolution"
        : warning.code === "MASKS_IGNORED"
          ? "alpha"
          : "editability",
    severity: warning.code === "UNSUPPORTED_XML_ATTRIBUTE" || warning.code === "UNSUPPORTED_XML_ELEMENT"
      ? "notice"
      : "warning",
    message: withWarningCount(resolveStudioOpenRasterWarning(warning), count),
  }));
  const budget = embeddedBudgetConstraint(embeddedBytes, options.maxEmbeddedBytes);
  if (budget) constraints.push(budget);
  if (
    result.groups.some((group) => group.depth > 1) &&
    !result.warnings.some((warning) => warning.code === "GROUPS_FLATTENED")
  ) {
    constraints.push({
      category: "layers",
      severity: "warning",
      message: "중첩된 ORA 그룹은 보이는 불투명도와 표시 상태를 그대로 두고 ‘상위 / 하위’ 이름의 Studio 그룹 하나로 합쳐져요.",
    });
  }
  if (result.groups.some((group) => group.opacity < 1 || group.blendMode !== "normal")) {
    constraints.push({
      category: "layers",
      severity: "warning",
      message: "그룹 단위 opacity와 blend 합성은 자식 레이어의 실제 값으로 근사해요. 반투명 자식 레이어가 겹치면 픽셀 결과가 원본과 달라질 수 있어요.",
    });
  }
  const height = canvasHeightConstraint(displayed.height);
  if (height) constraints.push(height);
  return {
    format: "ora",
    fileName,
    source: {
      pageCount: 1,
      layerCount: result.layers.length,
      width: result.width,
      height: result.height,
      alpha: openRasterAlpha(result),
      colorSpace: "PNG 내장 프로필 또는 sRGB",
      editability: "layered",
    },
    result: {
      pageCount: 1,
      layerCount: result.layers.length,
      width: displayed.width,
      height: displayed.height,
      alpha: openRasterAlpha(result),
      colorSpace: "sRGB 캔버스",
      editability: "layered",
    },
    proxy: {
      enabled: false,
      originalRetained: true,
    },
    constraints,
  };
}

export function createStudioCbzImportLossPreview(
  fileName: string,
  result: StudioCbzImportResult,
  options: StudioDocumentInterchangePreviewOptions,
): StudioInterchangeLossPreviewInput {
  const representativePage = result.pages.reduce(
    (largest, page) => (
      page.width * page.height > largest.width * largest.height ? page : largest
    ),
    result.pages[0]!,
  );
  const sourceWidth = representativePage.width;
  const sourceHeight = representativePage.height;
  const displayed = scaledDimensions(sourceWidth, sourceHeight, options.canvasWidth);
  const constraints = aggregateCodecWarnings(result.warnings, (warning, count) => ({
    category: warning.code === "COMICINFO_MISSING" ? "editability" : "pages",
    severity: warning.code === "PAGE_COUNT_MISMATCH" ? "warning" : "notice",
    message: withWarningCount(resolveStudioCbzWarning(warning), count),
  }));
  const embeddedBytes = estimateBlobDataUrlStorageBytes(
    result.summary.totalEncodedBytes,
    result.pages.length,
  );
  const budget = embeddedBudgetConstraint(embeddedBytes, options.maxEmbeddedBytes);
  if (budget) constraints.push(budget);
  const currentPageCount = options.currentPageCount ?? 0;
  if (
    !Number.isSafeInteger(currentPageCount) ||
    currentPageCount < 0 ||
    result.pages.length > STUDIO_PROJECT_MAX_PAGES ||
    currentPageCount > STUDIO_PROJECT_MAX_PAGES - result.pages.length
  ) {
    constraints.push({
      category: "pages",
      gate: "blocking",
      message: `현재 ${Number.isSafeInteger(currentPageCount) && currentPageCount >= 0 ? currentPageCount.toLocaleString("ko-KR") : "확인 불가"}페이지에 CBZ ${result.pages.length.toLocaleString("ko-KR")}페이지를 더하면 프로젝트 저장 한도 ${STUDIO_PROJECT_MAX_PAGES.toLocaleString("ko-KR")}페이지를 넘어요. 파일을 나누거나 기존 페이지를 정리해 주세요.`,
    });
  }
  const maximumAppliedHeight = Math.max(
    ...result.pages.map((page) => (
      scaledDimensions(page.width, page.height, options.canvasWidth).height
    )),
  );
  const height = canvasHeightConstraint(maximumAppliedHeight);
  if (height) constraints.push(height);
  const minWidth = Math.min(...result.pages.map((page) => page.width));
  const minHeight = Math.min(...result.pages.map((page) => page.height));
  if (
    minWidth !== result.summary.maxWidth ||
    minHeight !== result.summary.maxHeight
  ) {
    constraints.push({
      category: "resolution",
      severity: "notice",
      message: `대표 페이지 ${sourceWidth.toLocaleString("ko-KR")}×${sourceHeight.toLocaleString("ko-KR")}px로 비교해요. 전체 페이지는 너비 ${minWidth.toLocaleString("ko-KR")}–${result.summary.maxWidth.toLocaleString("ko-KR")}px, 높이 ${minHeight.toLocaleString("ko-KR")}–${result.summary.maxHeight.toLocaleString("ko-KR")}px 사이에 있어요.`,
    });
  }
  if (displayed.width !== sourceWidth || displayed.height !== sourceHeight) {
    constraints.push({
      category: "resolution",
      severity: "notice",
      message: `원본 픽셀은 보관하지만 ${options.canvasWidth.toLocaleString("ko-KR")}px Studio 페이지 폭에 맞춰 표시 크기를 조정해요.`,
    });
  }
  return {
    format: "cbz",
    fileName,
    source: {
      pageCount: result.pages.length,
      layerCount: null,
      width: sourceWidth,
      height: sourceHeight,
      alpha: "unknown",
      colorSpace: "페이지 이미지 내장 프로필 또는 미확인",
      editability: "page-images",
    },
    result: {
      pageCount: result.pages.length,
      layerCount: null,
      width: displayed.width,
      height: displayed.height,
      alpha: "unknown",
      colorSpace: "sRGB 캔버스",
      editability: "page-images",
    },
    proxy: {
      enabled: false,
      originalRetained: true,
    },
    constraints,
  };
}
