import { Check, ChevronDown, Copy } from "lucide-react";
import { useId, useRef, type ReactNode, type RefObject } from "react";

import { cx } from "@/shared/lib/cx";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { EXPORT_FORMATS, EXPORT_SCALES, canCopyImageToClipboard, exportFormatLabel } from "./studio-export";
import { exportMenuText } from "./studio-export-menu-i18n";
import { StudioExportFormatArt } from "./StudioExportFormatArt";
import { StudioExportMoreSection } from "./StudioExportMoreSection";
import { StudioExportOutputDetails, StudioExportOutputSummary } from "./StudioExportOutputSummary";
import { StudioExportAppearanceOptions } from "./StudioExportAppearanceOptions";
import { StudioExportCompositePreview } from "./StudioExportCompositePreview";
import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import type { StudioExportMenuPanelProps } from "./StudioExportMenuPanel";
import "./studio-export-visual-controls.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioExportBasicOptions", ko, en);

// headingId: 시트 머리 제목(없으면 같은 이름을 접근성 이름으로만). downloadRef: 바닥 행동 줄의 내려받기 단추.
type StudioExportBasicOptionsProps = Pick<StudioExportMenuPanelProps, "canvasWidth" | "canvasHeight" | "exportScale" | "exportFormat" | "exportTransparent" | "watermark" | "isExporting" | "setExportScale" | "setExportFormat" | "setExportTransparent" | "setExportPresetId" | "setWatermark" | "onCopyToClipboard">
  & { busy: boolean; activePage?: StudioExportPreviewPageLike | null; headingId?: string; downloadRef?: RefObject<HTMLButtonElement | null>; quality?: number; children?: ReactNode;
    /** 접지 않고 형식·크기 바로 뒤에 두는 내보내기(여러 페이지 작품의 전체 저장). */ front?: ReactNode;
    /** `자세히` 안 다른 설정이 기본값과 다른지와, 처음부터 펼칠지. */ changedSettings?: readonly boolean[]; moreOpen?: boolean };

/** 첫 화면: 내보낼 모습 · 형식 · 크기 · 요약. 나머지 설정은 `자세히` 하나에 모은다. 내려받기 단추는 시트 바닥 행동 줄에 있다. */
export function StudioExportBasicOptions({
  canvasWidth, canvasHeight, exportScale, exportFormat, exportTransparent, watermark, isExporting, busy, activePage, headingId, downloadRef, quality,
  setExportScale, setExportFormat, setExportTransparent, setExportPresetId, setWatermark, onCopyToClipboard, children, front, changedSettings = [], moreOpen,
}: StudioExportBasicOptionsProps) {
  const instanceId = useId(), summaryId = `${instanceId}-output`, formatHelpId = `${instanceId}-format-help`, summaryRef = useRef<HTMLElement>(null);
  const busyHelpId = `${instanceId}-busy-help`, transparencyHelpId = `${instanceId}-transparency-help`, signatureHelpId = `${instanceId}-signature-help`;
  const locked = busy || isExporting;
  const outputWidth = Math.round(canvasWidth * exportScale), outputHeight = Math.round(canvasHeight * exportScale);
  const formatHelp = exportMenuText(exportFormat === "png" ? "pngHelp" : exportFormat === "jpg" ? "jpgHelp" : "webpHelp");

  const returnToDownload = () => { const button = downloadRef?.current; if (button && !button.disabled) button.focus(); else summaryRef.current?.focus(); };

  return (
    <section data-studio-export-basic="true" aria-labelledby={headingId} aria-label={headingId ? undefined : exportMenuText("title")} className="min-w-0">
      {activePage ? (
        <div className="studio-export-live-preview">
          <StudioExportCompositePreview previewId={`${instanceId}-preview`} page={activePage} canvasWidth={canvasWidth} canvasHeight={canvasHeight} exportFormat={exportFormat} exportTransparent={exportTransparent} watermark={watermark} />
        </div>
      ) : null}
      {locked ? <p id={busyHelpId} aria-live="polite" className="mt-2 text-xs leading-5 text-fg-2">{exportMenuText("settingsBusy")}</p> : null}
      <fieldset className="mt-3 min-w-0" disabled={locked} aria-describedby={locked ? busyHelpId : formatHelpId}>
        <legend className="mb-1 text-xs font-semibold text-fg-2">{exportMenuText("format")}</legend>
        <div className="grid min-w-0 grid-cols-3 gap-1.5">
          {EXPORT_FORMATS.map((format) => (
            <button key={format} type="button" disabled={locked}
              onClick={() => { if (!locked) setExportFormat(format); }}
              aria-pressed={exportFormat === format} aria-label={exportFormatLabel(format)}
              className={cx(
                "studio-export-format-choice min-h-11 min-w-11 rounded-xl border px-2 py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
                exportFormat === format ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised",
              )}>
              <StudioExportFormatArt format={format} />
              <span className="flex items-center justify-center gap-1">
                {exportFormatLabel(format)}
                {exportFormat === format ? <Check size={12} aria-hidden="true" /> : null}
              </span>
              <span aria-hidden="true" className="mt-0.5 block text-[11px] font-normal text-fg-2">
                {format === "png" ? bi("무손실", "Lossless") : format === "jpg" ? bi("불투명", "Opaque") : bi("웹용", "For web")}
              </span>
            </button>
          ))}
        </div>
        <p id={formatHelpId} className="sr-only">{formatHelp}</p>
      </fieldset>
      <details className="studio-export-resolution group mt-2 min-w-0 rounded-lg border border-line" data-studio-export-resolution="true">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 py-3 text-xs text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span>{bi("이미지 크기 변경", "Change image size")}</span>
          <span className="flex shrink-0 items-center gap-2 font-semibold tabular-nums text-fg">
            {exportScale}×<ChevronDown size={16} aria-hidden="true" className="group-open:rotate-180" />
          </span>
        </summary>
        <fieldset className="min-w-0 px-2 pb-2" disabled={locked} aria-describedby={locked ? busyHelpId : undefined}>
        <legend className="sr-only">{exportMenuText("scale")}</legend>
        <div className="grid min-w-0 grid-cols-3 gap-1.5">
          {EXPORT_SCALES.map((scale) => (
            <button key={scale} type="button" disabled={locked}
              onClick={() => { if (!locked) { setExportScale(scale); setExportPresetId(null); } }}
              aria-pressed={exportScale === scale}
              className={cx(
                "min-h-11 min-w-11 rounded-lg border px-2.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
                exportScale === scale ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised",
              )}>{scale}×</button>
          ))}
        </div>
        </fieldset>
      </details>
      <StudioExportOutputSummary format={exportFormat} width={outputWidth} height={outputHeight}
        transparent={exportTransparent} watermark={watermark} summaryId={summaryId} summaryRef={summaryRef} />
      {front}
      <StudioExportMoreSection defaultOpen={moreOpen}
        changedCount={[exportTransparent && exportFormat !== "jpg", watermark.enabled, ...changedSettings].filter(Boolean).length}>
      <StudioExportAppearanceOptions {...{ exportFormat, exportTransparent, watermark, locked, busyHelpId,
        transparencyHelpId, signatureHelpId, setExportTransparent, setWatermark, returnToDownload }} />
      {canCopyImageToClipboard() ? (
        <>
          <button type="button" onClick={() => { if (!locked) onCopyToClipboard(); }} disabled={locked}
            aria-describedby={`${instanceId}-clipboard-help`}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50">
            <Copy size={14} aria-hidden />{exportMenuText("clipboard")}
          </button>
          <p id={`${instanceId}-clipboard-help`} className="sr-only">{exportMenuText("clipboardPngHelp")}</p>
        </>
      ) : null}
      {/* 취소·진행 동작을 잠그지 않도록 여러 페이지 내보내기는 disabled fieldset 밖에 둔다. */}
      {children}
      <StudioExportOutputDetails format={exportFormat} width={outputWidth} height={outputHeight} transparent={exportTransparent} quality={quality} />
      </StudioExportMoreSection>
    </section>
  );
}
