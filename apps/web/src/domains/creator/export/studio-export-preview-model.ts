/**
 * 출고 미리보기 모델 — 스마트폰 세로 스크롤, 플랫폼 규격, 인쇄 페이지.
 *
 * 실제 픽셀 렌더가 아니라 표시 계층이 그릴 수 있는 좌표·비율·상태를
 * 계산한다. 규격 수치는 새로 만들지 않고 기존 플랫폼 규격표와 판형
 * 프리셋을 재사용한다.
 */

import {
  WEBTOON_PLATFORM_SPECS,
  type WebtoonPlatformId,
} from "../assistant/webtoon-platform-spec-validator";
import {
  STUDIO_EXPORT_TARGET_PROFILES,
  type StudioExportTargetId,
} from "./export-preflight";
import {
  BOOK_TRIM_PRESETS,
  bookPagePixelSize,
  findBookTrimPreset,
} from "./studio-book-layout-model";

export type ExportPreviewKind = "phone" | "platform" | "print";
export type ExportPreviewGrade = "pass" | "warn" | "blocked";

export interface ExportPreviewCutBox {
  readonly id: string;
  readonly topY: number;
  readonly bottomY: number;
}

export interface ExportPlatformPreviewFrame {
  readonly index: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly bytes: number | null;
  /** 규격 폭으로 줄였을 때의 세로 길이. */
  readonly heightAtSpecWidthPx: number;
  readonly grade: ExportPreviewGrade;
}

export interface ExportPlatformPreview {
  readonly specWidthPx: number;
  readonly maxSliceHeightPx: number | null;
  readonly maxFileSizeBytes: number | null;
  readonly allowedFormats: readonly string[];
  readonly formatOk: boolean;
  readonly widthOk: boolean;
  readonly frames: readonly ExportPlatformPreviewFrame[];
  readonly framesTruncated: boolean;
  readonly overCount: number;
}

export interface ExportPrintPreviewInput {
  /** BOOK_TRIM_PRESETS id. 비우면 첫 프리셋(신국판). */
  readonly presetId?: string;
  readonly dpi?: number;
  readonly bleedMm?: number;
}

export interface ExportPrintPreviewPage {
  readonly index: number;
  readonly topY: number;
  readonly bottomY: number;
  readonly cutIds: readonly string[];
  /** 안전 여백을 넘는 컷이 걸린 쪽인지. */
  readonly cutNearEdge: boolean;
}

export interface ExportPrintPreview {
  readonly presetLabel: string;
  readonly trimWidthMm: number;
  readonly trimHeightMm: number;
  readonly bleedMm: number;
  readonly safeMarginMm: number;
  readonly dpi: number;
  /** 도련까지 포함한 쪽 픽셀 크기. */
  readonly pageWidthPx: number;
  readonly pageHeightPx: number;
  /** 원고 폭을 판형 폭에 맞췄을 때의 실효 해상도. */
  readonly effectiveDpi: number;
  readonly grade: ExportPreviewGrade;
  readonly pageCount: number;
  readonly pages: readonly ExportPrintPreviewPage[];
  readonly pagesTruncated: boolean;
  /** 표시용 가이드 비율(쪽 폭·높이 대비). */
  readonly bleedRatioX: number;
  readonly bleedRatioY: number;
  readonly safeRatioX: number;
  readonly safeRatioY: number;
}

const MAX_PLATFORM_FRAMES = 60;
const MAX_PRINT_PAGES = 24;
const DEFAULT_PRINT_DPI = 300;

export function buildExportPlatformPreview(input: {
  readonly target: StudioExportTargetId;
  readonly format: string;
  readonly widthPx: number;
  readonly segmentHeightsPx: readonly number[];
  readonly segmentBytes?: readonly number[] | null;
  readonly platformId?: WebtoonPlatformId;
}): ExportPlatformPreview {
  const profile = STUDIO_EXPORT_TARGET_PROFILES[input.target];
  const spec = input.platformId ? WEBTOON_PLATFORM_SPECS[input.platformId] : null;
  const format = input.format.trim().toLowerCase();
  const specWidthPx = spec?.recommendedWidthPx
    ?? profile.exactWidth
    ?? profile.maxWidth
    ?? input.widthPx;
  const maxSliceHeightPx = spec?.maxSliceHeightPx ?? profile.maxSegmentHeight ?? null;
  const maxFileSizeBytes = spec?.maxFileSizeBytes ?? profile.maxFileSizeBytes ?? null;
  const allowedFormats = spec
    ? spec.allowedFormats
    : profile.allowedFormats;
  const scale = specWidthPx / input.widthPx;

  const frames = input.segmentHeightsPx
    .slice(0, MAX_PLATFORM_FRAMES)
    .map((heightPx, index) => {
      const bytes = input.segmentBytes?.[index] ?? null;
      const overHeight = maxSliceHeightPx !== null && heightPx > maxSliceHeightPx;
      const overBytes = maxFileSizeBytes !== null && bytes !== null
        && bytes > maxFileSizeBytes;
      return Object.freeze({
        index,
        widthPx: input.widthPx,
        heightPx: Math.round(heightPx),
        bytes: bytes === null ? null : Math.round(bytes),
        heightAtSpecWidthPx: Math.round(heightPx * scale),
        grade: (overHeight || overBytes ? "blocked" : "pass") as ExportPreviewGrade,
      });
    });

  return Object.freeze({
    specWidthPx,
    maxSliceHeightPx,
    maxFileSizeBytes,
    allowedFormats: Object.freeze([...allowedFormats]),
    formatOk: allowedFormats.includes(format),
    widthOk: spec
      ? spec.allowedWidthsPx.includes(input.widthPx)
      : profile.exactWidth !== undefined
        ? input.widthPx === profile.exactWidth
        : profile.maxWidth === undefined || input.widthPx <= profile.maxWidth,
    frames: Object.freeze(frames),
    framesTruncated: input.segmentHeightsPx.length > frames.length,
    overCount: input.segmentHeightsPx.filter((heightPx, index) => {
      const bytes = input.segmentBytes?.[index] ?? null;
      return (maxSliceHeightPx !== null && heightPx > maxSliceHeightPx)
        || (maxFileSizeBytes !== null && bytes !== null && bytes > maxFileSizeBytes);
    }).length,
  });
}

export function buildExportPrintPreview(input: {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly cuts?: readonly ExportPreviewCutBox[];
  readonly print?: ExportPrintPreviewInput;
}): ExportPrintPreview {
  const preset = (input.print?.presetId
    ? findBookTrimPreset(input.print.presetId)
    : undefined) ?? BOOK_TRIM_PRESETS[0];
  if (!preset) throw new RangeError("인쇄 판형 프리셋이 없어요.");
  const dpi = input.print?.dpi ?? DEFAULT_PRINT_DPI;
  const bleedMm = input.print?.bleedMm ?? preset.spec.bleedMm;
  const spec = { ...preset.spec, bleedMm };
  const page = bookPagePixelSize(spec, dpi);

  // 원고 폭을 재단 폭에 맞추면 쪽 하나에 들어가는 원고 세로 길이가 정해진다.
  const trimWidthPx = (spec.trimWidthMm * dpi) / 25.4;
  const trimHeightPx = (spec.trimHeightMm * dpi) / 25.4;
  const scale = trimWidthPx / input.widthPx;
  const docHeightPerPage = trimHeightPx / scale;
  const pageCount = Math.max(1, Math.ceil(input.heightPx / docHeightPerPage));
  const shownPages = Math.min(pageCount, MAX_PRINT_PAGES);
  const safeDocPx = ((spec.safeMarginMm * dpi) / 25.4) / scale;
  const cuts = input.cuts ?? [];

  const pages = Array.from({ length: shownPages }, (_, index) => {
    const topY = Math.round(index * docHeightPerPage);
    const bottomY = Math.round(
      Math.min(input.heightPx, (index + 1) * docHeightPerPage),
    );
    const pageCuts = cuts.filter((cut) => cut.bottomY > topY && cut.topY < bottomY);
    return Object.freeze({
      index,
      topY,
      bottomY,
      cutIds: Object.freeze(pageCuts.map((cut) => cut.id)),
      cutNearEdge: pageCuts.some(
        (cut) => cut.topY - topY < safeDocPx || bottomY - cut.bottomY < safeDocPx,
      ),
    });
  });

  const effectiveDpi = Math.round(input.widthPx / (spec.trimWidthMm / 25.4));
  const minimumDpi = STUDIO_EXPORT_TARGET_PROFILES.print.minimumDpi ?? 300;
  const grade: ExportPreviewGrade = effectiveDpi >= minimumDpi
    ? "pass"
    : effectiveDpi >= minimumDpi / 2
      ? "warn"
      : "blocked";

  return Object.freeze({
    presetLabel: preset.label,
    trimWidthMm: spec.trimWidthMm,
    trimHeightMm: spec.trimHeightMm,
    bleedMm,
    safeMarginMm: spec.safeMarginMm,
    dpi,
    pageWidthPx: page.width,
    pageHeightPx: page.height,
    effectiveDpi,
    grade,
    pageCount,
    pages: Object.freeze(pages),
    pagesTruncated: pageCount > shownPages,
    bleedRatioX: bleedMm / (spec.trimWidthMm + bleedMm * 2),
    bleedRatioY: bleedMm / (spec.trimHeightMm + bleedMm * 2),
    safeRatioX: (bleedMm + spec.safeMarginMm) / (spec.trimWidthMm + bleedMm * 2),
    safeRatioY: (bleedMm + spec.safeMarginMm) / (spec.trimHeightMm + bleedMm * 2),
  });
}
