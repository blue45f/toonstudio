import { Check, ChevronDown, Layers } from "lucide-react";

import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { exportScaleLabel } from "./export-scale-label";
import { EXPORT_FORMATS, exportFormatLabel, type ExportFormat } from "./studio-export";
import { exportMenuText } from "./studio-export-menu-i18n";
import type { StudioExportGeometryPresetId } from "./studio-export-package-preflight";
import { StudioExportFormatArt } from "./StudioExportFormatArt";
import { StudioExportScaleOptions } from "./StudioExportScaleOptions";

interface StudioExportManualControlsProps {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly exportScale: number;
  readonly exportFormat: ExportFormat;
  readonly quality?: number;
  readonly geometryDpi: number;
  readonly locked: boolean;
  readonly describedBy: string;
  readonly formatHelpId: string;
  readonly formatHelp: string;
  readonly onSelectFormat: (format: ExportFormat) => void;
  readonly setExportScale: (scale: number | null) => void;
  readonly setExportPresetId: (presetId: string | null) => void;
  readonly onApplyGeometryPreset: (presetId: StudioExportGeometryPresetId) => void;
  readonly onExportPsd?: () => void;
  readonly onOpenExchange?: () => void;
}

/**
 * 형식(PNG·JPG·WebP·PSD), 배율·픽셀 크기, DPI, 압축 품질을 기본 접힘 단일 깊이 `<details>`("직접 고르기") 안에 둔다.
 * 중첩 `<details>`를 쓰지 않는다.
 */
export function StudioExportManualControls({
  canvasWidth,
  canvasHeight,
  exportScale,
  exportFormat,
  quality,
  geometryDpi,
  locked,
  describedBy,
  formatHelpId,
  formatHelp,
  onSelectFormat,
  setExportScale,
  setExportPresetId,
  onApplyGeometryPreset,
  onExportPsd,
  onOpenExchange,
}: StudioExportManualControlsProps) {
  const bt = useBilingual("StudioExportManualControls");
  const outputWidth = Math.max(1, Math.round(canvasWidth * exportScale));
  const outputHeight = Math.max(1, Math.round(canvasHeight * exportScale));
  const canOpenPsd = Boolean(onExportPsd || onOpenExchange);

  return (
    <details
      data-testid="studio-export-manual-controls"
      data-studio-export-manual="true"
      className="group/manual mt-2.5 min-w-0 rounded-xl border border-line bg-card/30 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <span>{bt("직접 고르기", "Choose manually")}</span>
        <span className="flex shrink-0 items-center gap-1.5 font-semibold tabular-nums text-fg">
          <span>
            {exportFormatLabel(exportFormat)} · {exportScaleLabel(exportScale)} · {Math.round(geometryDpi)} DPI
          </span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            className="shrink-0 text-fg-2 transition-transform group-open/manual:rotate-180 motion-reduce:transition-none"
          />
        </span>
      </summary>

      <div className="space-y-3 border-t border-line/60 px-3 py-3">
        <fieldset className="min-w-0" disabled={locked} aria-describedby={describedBy}>
          <legend className="mb-1.5 text-xs font-semibold text-fg-2">{exportMenuText("format")}</legend>
          <div className="grid min-w-0 grid-cols-3 gap-1.5">
            {EXPORT_FORMATS.map((format) => (
              <button
                key={format}
                type="button"
                disabled={locked}
                onClick={() => {
                  if (!locked) onSelectFormat(format);
                }}
                aria-pressed={exportFormat === format}
                aria-label={exportFormatLabel(format)}
                className={cx(
                  "studio-export-format-choice min-h-11 min-w-11 rounded-xl border px-2 py-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
                  exportFormat === format
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-card text-fg-2 hover:bg-raised",
                )}
              >
                <StudioExportFormatArt format={format} />
                <span className="flex items-center justify-center gap-1">
                  {exportFormatLabel(format)}
                  {exportFormat === format ? <Check size={12} aria-hidden="true" /> : null}
                </span>
                <span aria-hidden="true" className="mt-0.5 block text-[11px] font-normal text-fg-2">
                  {format === "png"
                    ? bt("무손실", "Lossless")
                    : format === "jpg"
                      ? bt("불투명", "Opaque")
                      : bt("웹용", "For web")}
                </span>
              </button>
            ))}
          </div>
          <p id={formatHelpId} className="sr-only">{formatHelp}</p>
          {canOpenPsd ? (
            <button
              type="button"
              data-testid="studio-export-manual-psd"
              aria-label="PSD"
              disabled={locked}
              onClick={() => {
                if (locked) return;
                if (onExportPsd) onExportPsd();
                else onOpenExchange?.();
              }}
              className="mt-1.5 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
            >
              <Layers size={14} aria-hidden="true" />
              <span>PSD</span>
              <span aria-hidden="true" className="font-normal text-fg-3">
                · {bt("레이어별", "Layered")}
              </span>
            </button>
          ) : null}
        </fieldset>

        <div className="border-t border-line/60 pt-2.5">
          <StudioExportScaleOptions
            embedded
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            exportScale={exportScale}
            setExportScale={setExportScale}
            setExportPresetId={setExportPresetId}
            locked={locked}
            describedBy={describedBy}
          />
        </div>

        <div className="space-y-1.5 border-t border-line/60 pt-2.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-fg-2">{bt("해상도 · 품질", "DPI & quality")}</span>
            <span className="tabular-nums text-fg-2">
              {outputWidth} × {outputHeight} px ·{" "}
              {quality !== undefined
                ? bt(`품질 ${Math.round(quality * 100)}%`, `Quality ${Math.round(quality * 100)}%`)
                : bt("무손실", "Lossless")}
            </span>
          </div>
          <div role="group" aria-label={bt("해상도 DPI", "Resolution DPI")} className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: "webtoon72" as const, dpi: 72, label: bt("화면 72 DPI", "Screen 72 DPI") },
                { id: "print300-b6" as const, dpi: 300, label: bt("인쇄 300 DPI", "Print 300 DPI") },
              ] as const
            ).map((option) => {
              const pressed = option.dpi === 300 ? geometryDpi >= 300 : geometryDpi < 300;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={locked}
                  aria-pressed={pressed}
                  onClick={() => {
                    if (!locked) onApplyGeometryPreset(option.id);
                  }}
                  className={cx(
                    "min-h-11 rounded-lg border px-2 text-xs font-semibold tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
                    pressed
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-line bg-card text-fg-2 hover:bg-raised",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          {onOpenExchange ? (
            <button
              type="button"
              disabled={locked}
              onClick={onOpenExchange}
              className="flex min-h-11 w-full items-center justify-center rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"
            >
              {bt("교환·전문 형식 열기 (SVG · ORA · CBZ)", "Open interchange formats (SVG · ORA · CBZ)")}
            </button>
          ) : null}
        </div>
      </div>
    </details>
  );
}
