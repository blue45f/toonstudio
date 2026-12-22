import type { RefObject } from "react";

import Link from "@/shared/navigation/router-link";

import type { SpatialBook } from "./spatial-book";
import { readerChoiceClass, stepRovingChip } from "./spatial-reader-choices";
import {
  buildSpatialReaderShareHref,
  downloadSpatialBookPanelsCsv,
  SPATIAL_CURVATURE_MODES,
  SPATIAL_GAZE_FOCUSES,
} from "./spatial-reader-csv";
import type { SpatialFocus, SpatialSurface } from "./spatial-reader-surface";
import { SpatialCurvaturePreviewSvg } from "./SpatialReaderVisualGlyphs";

export interface SpatialReaderViewSettingsBarProps {
  readonly curvatureMode: SpatialSurface;
  readonly gazeFocus: SpatialFocus;
  readonly copiedPresetLink: boolean;
  readonly viewerBook: SpatialBook | null;
  readonly isKo: boolean;
  readonly curveChipRefs: RefObject<Record<SpatialSurface, HTMLButtonElement | null>>;
  readonly gazeChipRefs: RefObject<Record<SpatialFocus, HTMLButtonElement | null>>;
  readonly onSelectCurvature: (next: SpatialSurface) => void;
  readonly onSelectGaze: (next: SpatialFocus) => void;
  readonly onCopiedPresetLink: () => void;
}

/**
 * 공간 리더 곡률 모드·시선 포커스·공유 링크·CSV 내보내기 설정 바 순수 UI 슬라이스.
 */
export function SpatialReaderViewSettingsBar({
  curvatureMode,
  gazeFocus,
  copiedPresetLink,
  viewerBook,
  isKo,
  curveChipRefs,
  gazeChipRefs,
  onSelectCurvature,
  onSelectGaze,
  onCopiedPresetLink,
}: SpatialReaderViewSettingsBarProps) {
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const activeCurvature =
    SPATIAL_CURVATURE_MODES.find((item) => item.id === curvatureMode) ?? SPATIAL_CURVATURE_MODES[0];
  const activeGaze =
    SPATIAL_GAZE_FOCUSES.find((item) => item.id === gazeFocus) ?? SPATIAL_GAZE_FOCUSES[0];

  return (
    <section
      data-testid="spatial-reader-rea-webxr-fov-bar"
      aria-label={pickLang("공간 보기 설정", "Spatial view settings")}
      className="rounded-2xl border border-line bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <SpatialCurvaturePreviewSvg curvature={curvatureMode} gaze={gazeFocus} />
          <h2 className="text-base font-semibold text-fg">
            {pickLang("공간 보기 설정", "Spatial view settings")}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2" data-testid="spatial-reader-studio-bridge">
          <button
            type="button"
            data-testid="spatial-reader-copy-link"
            onClick={() => {
              const href = buildSpatialReaderShareHref(
                window.location.origin,
                window.location.pathname,
                curvatureMode,
                gazeFocus,
              );
              void navigator.clipboard?.writeText?.(href);
              onCopiedPresetLink();
            }}
            className="inline-flex min-h-11 items-center rounded-full border border-line-strong/75 bg-card/90 px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {copiedPresetLink
              ? pickLang("설정 링크 복사됨", "Link copied")
              : pickLang("설정 링크 복사", "Copy view link")}
          </button>
          <button
            type="button"
            data-testid="spatial-reader-export-csv"
            onClick={() =>
              downloadSpatialBookPanelsCsv({
                book: viewerBook,
                curvature: curvatureMode,
                gaze: gazeFocus,
                isKo,
              })}
            className="inline-flex min-h-11 items-center rounded-full border border-line-strong/75 bg-card/90 px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {pickLang("컷 큐시트 CSV", "Panel Cue CSV")}
          </button>
          <Link
            href="/studio"
            className="inline-flex min-h-11 items-center rounded-full border border-line-strong/75 bg-card/90 px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:border-accent/60 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {pickLang("스튜디오 복귀", "Back to Studio")}
          </Link>
          <Link
            href="/studio/export"
            className="inline-flex min-h-11 items-center rounded-full border border-accent/45 bg-accent px-3.5 py-2 text-xs font-bold text-on-accent shadow-2xs transition-colors hover:bg-accent/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {pickLang("출고 규격 점검", "Export Check")}
          </Link>
        </div>
      </div>
      <div
        role="group"
        aria-label={pickLang("곡률 모드", "Curvature Mode")}
        className="mt-3.5 flex flex-wrap items-center gap-2"
      >
        <span className="text-xs font-semibold text-fg-2">
          {pickLang("곡률 모드:", "Curvature Mode:")}
        </span>
        {SPATIAL_CURVATURE_MODES.map((item) => (
          <button
            key={item.id}
            ref={(node) => {
              curveChipRefs.current[item.id] = node;
            }}
            type="button"
            data-testid={`spatial-rea-curve-${item.id}`}
            aria-pressed={curvatureMode === item.id}
            onClick={() => onSelectCurvature(item.id)}
            onKeyDown={(event) =>
              stepRovingChip(
                event,
                SPATIAL_CURVATURE_MODES.map((m) => m.id),
                curvatureMode,
                onSelectCurvature,
                curveChipRefs.current,
              )}
            className={readerChoiceClass(curvatureMode === item.id)}
          >
            {pickLang(item.ko, item.en)}
          </button>
        ))}
      </div>
      <div
        role="group"
        aria-label={pickLang("시선 포커스", "Gaze Focus")}
        className="mt-2 flex flex-wrap items-center gap-2"
      >
        <span className="text-xs font-semibold text-fg-2">
          {pickLang("시선 포커스:", "Gaze Focus:")}
        </span>
        {SPATIAL_GAZE_FOCUSES.map((item) => (
          <button
            key={item.id}
            ref={(node) => {
              gazeChipRefs.current[item.id] = node;
            }}
            type="button"
            data-testid={`spatial-rea-gaze-${item.id}`}
            aria-pressed={gazeFocus === item.id}
            onClick={() => onSelectGaze(item.id)}
            onKeyDown={(event) =>
              stepRovingChip(
                event,
                SPATIAL_GAZE_FOCUSES.map((m) => m.id),
                gazeFocus,
                onSelectGaze,
                gazeChipRefs.current,
              )}
            className={readerChoiceClass(gazeFocus === item.id)}
          >
            {pickLang(item.ko, item.en)}
          </button>
        ))}
      </div>
      <p
        data-testid="spatial-reader-rea-status"
        aria-live="polite"
        className="mt-3 rounded-xl border border-line/65 bg-card/85 px-3.5 py-2 font-mono text-xs text-fg-2"
      >
        {pickLang(
          `곡률: ${activeCurvature.ko} · 포커스: ${activeGaze.ko}`,
          `Curvature: ${activeCurvature.en} · Focus: ${activeGaze.en}`,
        )}
      </p>
    </section>
  );
}
