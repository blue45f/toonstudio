/**
 * Export package preflight: page-range selection, dialogue TXT inclusion, trim/bleed/DPI.
 *
 * Blocks invalid packages with explicit Korean reasons. Pure — no canvas/DOM I/O.
 * Complements destination-aware publish preflight (`studio-publish-preflight.ts`) with
 * print/export geometry checks that the image pipeline needs before encoding.
 */
import {
  collectDialogueItems,
  type DialoguePageLike,
} from "../lettering/studio-dialogue-batch";
import {
  serializeStudioDialogueInterchange,
  studioDialogueItemsToInterchange,
} from "../lettering/studio-dialogue-interchange";
import { resolveStudioExportPageSelection } from "./studio-export-page-selection";
import {
  STUDIO_EXPORT_BLEED_MM_RANGE,
  STUDIO_EXPORT_DPI_RANGE,
  STUDIO_EXPORT_MAX_CANVAS_DIM,
  STUDIO_EXPORT_MAX_CANVAS_PIXELS,
  STUDIO_EXPORT_TRIM_MM_RANGE,
  createExportPackageIssue as issue,
  enrichDialogueItemsWithRubyPreview,
  finiteExportNumber as finiteNumber,
  mmToPxAtDpi,
  planStudioExportPrintGeometry,
  pxToMmAtDpi,
  recommendExportScaleForPrint,
  studioExportGeometryPreset,
  studioExportMaxSafeScale,
  type StudioExportGeometryInput,
  type StudioExportGeometryPresetId,
  type StudioExportPackageIssue,
  type StudioExportPackageIssueCode,
  type StudioExportPackageIssueSeverity,
  type StudioExportPrintPlan,
  type StudioExportPrintPlanInput,
} from "./studio-export-package-print-math";

export {
  STUDIO_EXPORT_BLEED_MM_RANGE,
  STUDIO_EXPORT_DPI_RANGE,
  STUDIO_EXPORT_MAX_CANVAS_DIM,
  STUDIO_EXPORT_MAX_CANVAS_PIXELS,
  STUDIO_EXPORT_TRIM_MM_RANGE,
  mmToPxAtDpi,
  planStudioExportPrintGeometry,
  pxToMmAtDpi,
  recommendExportScaleForPrint,
  studioExportGeometryPreset,
  studioExportMaxSafeScale,
  type StudioExportGeometryInput,
  type StudioExportGeometryPresetId,
  type StudioExportPackageIssue,
  type StudioExportPackageIssueCode,
  type StudioExportPackageIssueSeverity,
  type StudioExportPrintPlan,
  type StudioExportPrintPlanInput,
};

export type StudioExportPageRange = {
  /** Inclusive 0-based index into the page list. */
  fromIndex: number;
  /** Inclusive 0-based index into the page list. */
  toIndex: number;
};

export type StudioExportPackagePreflightInput = {
  pageCount: number;
  /** When omitted, the full range [0, pageCount-1] is used. */
  pageRange?: StudioExportPageRange | null;
  /** Optional explicit page list, e.g. "1, 3–5, 8". When present, replaces pageRange. */
  pageSelection?: string;
  geometry?: StudioExportGeometryInput | null;
  /** When true, package must include a non-empty dialogue TXT when pages have dialogue. */
  requireDialogueTxt?: boolean;
  pagesForDialogue?: readonly DialoguePageLike[] | null;
  dialogueTitle?: string;
  /**
   * Export scale currently selected in the menu. Supplied together with print geometry
   * (trim W/H), it makes the preflight evaluate the real output resolution, so a package that
   * cannot deliver the requested DPI is blocked instead of merely annotated.
   */
  exportScale?: number;
};

export interface StudioExportDialogueTxtPlan {
  readonly fileName: string;
  readonly mimeType: "text/plain;charset=utf-8";
  readonly text: string;
  readonly cueCount: number;
}

export interface StudioExportPackagePreflightResult {
  readonly canExport: boolean;
  /** Normalized inclusive page indices that will be encoded. */
  readonly pageIndices: readonly number[];
  readonly errors: readonly StudioExportPackageIssue[];
  readonly warnings: readonly StudioExportPackageIssue[];
  readonly issues: readonly StudioExportPackageIssue[];
  readonly dialogueTxt: StudioExportDialogueTxtPlan | null;
  /** Physical output size after bleed when geometry is valid. */
  readonly outputSizeMm: { width: number; height: number } | null;
  /**
   * Print resolution plan for the selected scale — null for screen/webtoon packs or when the
   * geometry did not validate. Single source of truth for what the UI displays and what the
   * exporter records, so the panel never recomputes it and cannot drift.
   */
  readonly printPlan: StudioExportPrintPlan | null;
}

const MIN_DPI = STUDIO_EXPORT_DPI_RANGE.min;
const MAX_DPI = STUDIO_EXPORT_DPI_RANGE.max;
const MIN_PX = 1;
const MAX_PX = 32_768;
const MAX_MM = STUDIO_EXPORT_TRIM_MM_RANGE.max;
const MAX_BLEED_MM = STUDIO_EXPORT_BLEED_MM_RANGE.max;

/** Resolve and validate an inclusive page range against a page list length. */
export function resolveStudioExportPageRange(
  pageCount: number,
  range?: StudioExportPageRange | null
): { ok: true; indices: number[] } | { ok: false; issues: StudioExportPackageIssue[] } {
  if (!Number.isSafeInteger(pageCount) || pageCount < 1) {
    return {
      ok: false,
      issues: [
        issue(
          "PAGE_COUNT_INVALID",
          "error",
          "내보낼 페이지가 없어요. 페이지를 하나 이상 만든 뒤 다시 시도해 주세요."
        ),
      ],
    };
  }
  const from = range == null ? 0 : range.fromIndex;
  const to = range == null ? pageCount - 1 : range.toIndex;
  if (
    !Number.isSafeInteger(from)
    || !Number.isSafeInteger(to)
    || from < 0
    || to < 0
    || from >= pageCount
    || to >= pageCount
    || from > to
  ) {
    return {
      ok: false,
      issues: [
        issue(
          "PAGE_RANGE_INVALID",
          "error",
          `페이지 범위가 올바르지 않아요. 1~${pageCount} 사이의 시작·끝 번호를 지정해 주세요.`
        ),
      ],
    };
  }
  const indices: number[] = [];
  for (let index = from; index <= to; index += 1) indices.push(index);
  if (indices.length === 0) {
    return {
      ok: false,
      issues: [
        issue("PAGE_RANGE_EMPTY", "error", "선택한 페이지 범위에 내보낼 페이지가 없어요."),
      ],
    };
  }
  return { ok: true, indices };
}

/**
 * Validate print/export geometry. Screen webtoon packs may omit trim/bleed; when provided they
 * must be finite, positive, and bleed must not dominate the trim box.
 */
export function validateStudioExportGeometry(
  geometry: StudioExportGeometryInput
): {
  issues: StudioExportPackageIssue[];
  outputSizeMm: { width: number; height: number } | null;
} {
  const issues: StudioExportPackageIssue[] = [];
  const widthPx = finiteNumber(geometry.widthPx);
  const heightPx = finiteNumber(geometry.heightPx);
  const dpi = finiteNumber(geometry.dpi);

  if (
    widthPx == null
    || heightPx == null
    || widthPx < MIN_PX
    || heightPx < MIN_PX
    || widthPx > MAX_PX
    || heightPx > MAX_PX
    || !Number.isSafeInteger(widthPx)
    || !Number.isSafeInteger(heightPx)
  ) {
    issues.push(
      issue(
        "DIMENSIONS_INVALID",
        "error",
        `페이지 크기가 안전 범위(${MIN_PX}~${MAX_PX}px)를 벗어났어요.`
      )
    );
  }

  if (dpi == null || dpi < MIN_DPI || dpi > MAX_DPI) {
    issues.push(
      issue(
        "DPI_INVALID",
        "error",
        `해상도(DPI)는 ${MIN_DPI}~${MAX_DPI} 사이여야 해요. 웹툰은 72, 인쇄 원고는 300을 권장해요.`
      )
    );
  } else if (dpi < 72) {
    issues.push(
      issue(
        "DPI_INVALID",
        "warning",
        "DPI가 72 미만이에요. 화면용 미리보기에는 쓸 수 있지만 게시·인쇄 품질이 낮을 수 있어요."
      )
    );
  }

  const trimW = geometry.trimWidthMm == null ? null : finiteNumber(geometry.trimWidthMm);
  const trimH = geometry.trimHeightMm == null ? null : finiteNumber(geometry.trimHeightMm);
  const bleed = geometry.bleedMm == null ? 0 : finiteNumber(geometry.bleedMm);

  if (geometry.trimWidthMm != null || geometry.trimHeightMm != null) {
    if (
      trimW == null
      || trimH == null
      || trimW <= 0
      || trimH <= 0
      || trimW > MAX_MM
      || trimH > MAX_MM
    ) {
      issues.push(
        issue(
          "TRIM_INVALID",
          "error",
          `재단(트림) 크기가 올바르지 않아요. 0보다 크고 ${MAX_MM}mm 이하여야 해요.`
        )
      );
    }
  }

  if (geometry.bleedMm != null) {
    if (bleed == null || bleed < 0 || bleed > MAX_BLEED_MM) {
      issues.push(
        issue(
          "BLEED_INVALID",
          "error",
          `도련(블리드)은 0~${MAX_BLEED_MM}mm 사이여야 해요.`
        )
      );
    }
  }

  let outputSizeMm: { width: number; height: number } | null = null;
  if (
    trimW != null
    && trimH != null
    && trimW > 0
    && trimH > 0
    && bleed != null
    && bleed >= 0
  ) {
    if (bleed * 2 >= trimW || bleed * 2 >= trimH) {
      issues.push(
        issue(
          "BLEED_EXCEEDS_TRIM",
          "error",
          "도련이 재단 크기보다 크거나 같아 유효 인쇄 영역이 없어요. 도련을 줄이거나 트림을 키워 주세요."
        )
      );
    } else {
      outputSizeMm = {
        width: trimW + bleed * 2,
        height: trimH + bleed * 2,
      };
    }
  }

  return { issues, outputSizeMm };
}

/** 1-based inclusive range label for status / button chrome (Korean UX). */
export function formatExportPageRangeLabel(fromPage: number, toPage: number): string {
  if (fromPage === toPage) return `페이지 ${fromPage}`;
  return `페이지 ${fromPage}–${toPage}`;
}

/**
 * Decide how multi-page archive/PDF/preset capture should honor package pageIndices.
 * Prefers parent `capturePagesForIndices` when provided; otherwise capture-all, and slice
 * when the selected range is a proper subset (panel-only residual without StudioPage glue).
 */
export function planMultiPageExportCapture(input: {
  pageIndices: readonly number[];
  pageCount: number;
  hasIndicesCapture: boolean;
}): {
  mode: "indices" | "all" | "all-then-slice";
  indices: number[];
} {
  const pageCount = Math.max(0, Math.floor(input.pageCount));
  // Empty package pageIndices means preflight rejected the range — do not invent full-doc indices.
  if (input.pageIndices.length === 0) {
    return { mode: "all", indices: [] };
  }
  const indices = [...input.pageIndices];

  if (input.hasIndicesCapture) {
    return { mode: "indices", indices };
  }

  const isFullRange =
    indices.length === pageCount && indices.every((value, index) => value === index);

  if (isFullRange) {
    return { mode: "all", indices };
  }

  return { mode: "all-then-slice", indices };
}

/** Build a plain-text dialogue export from story pages (TXT interchange). */
export function planStudioExportDialogueTxt(input: {
  pages: readonly DialoguePageLike[];
  title?: string;
  pageIndices?: readonly number[];
}): StudioExportDialogueTxtPlan | null {
  const sourceIndices = input.pageIndices != null
    ? input.pageIndices.filter((index) => input.pages[index] != null)
    : input.pages.map((_, index) => index);
  const pages = sourceIndices.map((index) => input.pages[index]!);
  if (pages.length === 0) return null;
  // TXT page markers must still identify the original manuscript pages on translation import.
  const items = collectDialogueItems(pages).map((item) => ({
    ...item,
    pageIndex: sourceIndices[item.pageIndex]!,
  }));
  if (items.length === 0) return null;
  const enriched = enrichDialogueItemsWithRubyPreview(items, pages);
  const document = studioDialogueItemsToInterchange(enriched, {
    title: input.title?.trim() || "toonstudio-dialogue",
  });
  const serialized = serializeStudioDialogueInterchange("txt", document);
  return {
    fileName: `${(input.title?.trim() || "toonstudio-dialogue").slice(0, 80)}.txt`,
    mimeType: "text/plain;charset=utf-8",
    text: serialized.text,
    cueCount: document.cues.length,
  };
}

/** Full package preflight used before export/download commits. */
export function preflightStudioExportPackage(
  input: StudioExportPackagePreflightInput
): StudioExportPackagePreflightResult {
  const issues: StudioExportPackageIssue[] = [];
  const selection = input.pageSelection == null
    ? null
    : resolveStudioExportPageSelection(input.pageCount, input.pageSelection);
  const range = selection == null
    ? resolveStudioExportPageRange(input.pageCount, input.pageRange)
    : selection.ok
      ? selection
      : { ok: false as const, issues: [issue(input.pageCount < 1 ? "PAGE_COUNT_INVALID" : "PAGE_RANGE_INVALID", "error", selection.message)] };
  let pageIndices: number[] = [];
  if (!range.ok) {
    issues.push(...range.issues);
  } else {
    pageIndices = range.indices;
  }

  let outputSizeMm: { width: number; height: number } | null = null;
  let printPlan: StudioExportPrintPlan | null = null;
  if (input.geometry) {
    const geometry = validateStudioExportGeometry(input.geometry);
    issues.push(...geometry.issues);
    outputSizeMm = geometry.outputSizeMm;

    // Only plan print resolution once the geometry itself is sound — planning on top of an
    // invalid trim/DPI would stack a second, confusing message on the same root cause.
    const geometrySound = geometry.issues.every((entry) => entry.severity !== "error");
    const { trimWidthMm, trimHeightMm } = input.geometry;
    if (geometrySound && trimWidthMm != null && trimHeightMm != null) {
      printPlan = planStudioExportPrintGeometry({
        canvasWidthPx: input.geometry.widthPx,
        canvasHeightPx: input.geometry.heightPx,
        dpi: input.geometry.dpi,
        trimWidthMm,
        trimHeightMm,
        ...(input.geometry.bleedMm != null ? { bleedMm: input.geometry.bleedMm } : {}),
        exportScale: input.exportScale != null && Number.isFinite(input.exportScale) && input.exportScale > 0 ? input.exportScale : 1,
      });
      // An error-severity resolution issue has to block. Showing a red "300DPI를 만들 수
      // 없습니다" next to a green "통과" chip is the same dishonesty in a different place.
      if (printPlan?.issue) issues.push(printPlan.issue);
    }
  }

  let dialogueTxt: StudioExportDialogueTxtPlan | null = null;
  if (input.pagesForDialogue) {
    dialogueTxt = planStudioExportDialogueTxt({
      pages: input.pagesForDialogue,
      title: input.dialogueTitle,
      pageIndices,
    });
  }

  if (input.requireDialogueTxt) {
    if (!input.pagesForDialogue) {
      issues.push(
        issue(
          "DIALOGUE_TXT_REQUIRED",
          "error",
          "대사 TXT를 포함하도록 선택했지만 페이지 문서가 없어 내보낼 수 없어요."
        )
      );
    } else if (!dialogueTxt || dialogueTxt.cueCount === 0) {
      issues.push(
        issue(
          "DIALOGUE_TXT_EMPTY",
          "error",
          "선택한 페이지 범위에 내보낼 대사가 없어요. 말풍선·텍스트를 추가하거나 대사 TXT 옵션을 끄세요."
        )
      );
    }
  }

  const errors = issues.filter((entry) => entry.severity === "error");
  const warnings = issues.filter((entry) => entry.severity === "warning");
  return {
    canExport: errors.length === 0 && pageIndices.length > 0,
    pageIndices,
    errors,
    warnings,
    issues,
    dialogueTxt: errors.some((entry) => entry.code.startsWith("DIALOGUE_"))
      ? null
      : dialogueTxt,
    outputSizeMm,
    printPlan,
  };
}
