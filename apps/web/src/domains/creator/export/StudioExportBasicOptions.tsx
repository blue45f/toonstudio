import { Check, Copy } from "lucide-react";
import { useId, useRef, useState, type ReactNode, type RefObject } from "react";

import { cx } from "@/shared/lib/cx";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { StudioDraftExportOption } from "./StudioDraftExportOption";
import { StudioExportScaleOptions } from "./StudioExportScaleOptions";
import { EXPORT_FORMATS, canCopyImageToClipboard, exportFormatLabel } from "./studio-export";
import { exportMenuText } from "./studio-export-menu-i18n";
import { StudioExportFormatArt } from "./StudioExportFormatArt";
import { StudioExportMoreSection } from "./StudioExportMoreSection";
import { StudioExportOutputDetails, StudioExportOutputSummary } from "./StudioExportOutputSummary";
import { StudioExportAppearanceOptions } from "./StudioExportAppearanceOptions";
import { StudioExportCompositePreview } from "./StudioExportCompositePreview";
import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import type { StudioExportMenuPanelProps } from "./StudioExportMenuPanel";
import "./studio-export-visual-controls.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo => translateBilingualValueForActiveLocale("StudioExportBasicOptions", ko, en);

// headingId: 시트 머리 제목(없으면 같은 이름을 접근성 이름으로만). downloadRef: 바닥 행동 줄의 내려받기 단추.
type StudioExportBasicOptionsProps = Pick<StudioExportMenuPanelProps, "canvasWidth" | "canvasHeight" | "exportScale" | "exportFormat" | "exportTransparent" | "watermark" | "isExporting" | "setExportScale" | "setExportFormat" | "setExportTransparent" | "setExportPresetId" | "setWatermark" | "onCopyToClipboard">
  & { busy: boolean; activePage?: StudioExportPreviewPageLike | null; documentPages?: readonly object[] | null; headingId?: string; downloadRef?: RefObject<HTMLButtonElement | null>; quality?: number; children?: ReactNode;
    front?: ReactNode; changedSettings?: readonly boolean[]; moreOpen?: boolean };

/** 첫 화면: 용도 선택 · 내보낼 모습 · 형식 · 크기 · 요약. 나머지 설정은 `자세히` 하나에 모은다. 내려받기 단추는 시트 바닥 행동 줄에 있다. */
export function StudioExportBasicOptions({
  canvasWidth, canvasHeight, exportScale, exportFormat, exportTransparent, watermark, isExporting, busy, activePage, documentPages, headingId, downloadRef, quality,
  setExportScale, setExportFormat, setExportTransparent, setExportPresetId, setWatermark, onCopyToClipboard, children, front, changedSettings = [], moreOpen,
}: StudioExportBasicOptionsProps) {
  const instanceId = useId(), summaryId = `${instanceId}-output`, formatHelpId = `${instanceId}-format-help`, summaryRef = useRef<HTMLElement>(null), sectionRef = useRef<HTMLElement>(null);
  const busyHelpId = `${instanceId}-busy-help`, transparencyHelpId = `${instanceId}-transparency-help`, signatureHelpId = `${instanceId}-signature-help`;
  const [purpose, setPurpose] = useState<"image" | "webtoon" | "print" | null>(null);
  const [lastFormat, setLastFormat] = useState(exportFormat);
  if (exportFormat !== lastFormat) { setLastFormat(exportFormat); if (purpose !== "print") setPurpose(null); }
  const activePurpose = purpose ?? (exportFormat === "png" ? "image" : exportFormat === "jpg" ? "webtoon" : null), locked = busy || isExporting;
  const outputWidth = Math.max(1, Math.round(canvasWidth * exportScale)), outputHeight = Math.max(1, Math.round(canvasHeight * exportScale));
  const formatHelp = exportMenuText(exportFormat === "png" ? "pngHelp" : exportFormat === "jpg" ? "jpgHelp" : "webpHelp");
  const openExportSection = (sectionId: "print" | "exchange") => {
    for (const selector of ['[data-studio-export-more="true"]', `[data-studio-export-section="${sectionId}"]`]) {
      const details = sectionRef.current?.querySelector<HTMLDetailsElement>(selector);
      if (details && !details.open) details.querySelector<HTMLElement>(":scope > summary")?.click();
    }
  };
  const selectPurpose = (next: "image" | "webtoon" | "print") => {
    if (locked) return;
    setPurpose(next);
    if (next === "image") { setExportFormat("png"); setExportPresetId(null); }
    else if (next === "webtoon") { setExportFormat("jpg"); setExportPresetId("webtoon-canvas"); }
    else { setExportPresetId(null); openExportSection("print"); }
  };
  const returnToDownload = () => { const button = downloadRef?.current; if (button && !button.disabled) button.focus(); else summaryRef.current?.focus(); };
  const purposeChoices = [
    { id: "image", label: bi("이미지 바로 저장 (PNG)", "Save image now (PNG)") },
    { id: "webtoon", label: bi("웹툰 연재 분할 (JPG)", "Webtoon slice (JPG)") },
    { id: "print", label: bi("인쇄·PDF 묶음", "Print & PDF bundle") },
  ] as const;

  return (
    <section ref={sectionRef} data-studio-export-basic="true" aria-labelledby={headingId} aria-label={headingId ? undefined : exportMenuText("title")} className="min-w-0">
      <div data-testid="studio-export-purpose-bar" role="group" aria-label={bi("내보내기 용도", "Export purpose")} className="mb-2.5 grid min-w-0 grid-cols-3 gap-1.5">
        {purposeChoices.map((choice) => (
          <button key={choice.id} type="button" disabled={locked} aria-pressed={activePurpose === choice.id} onClick={() => selectPurpose(choice.id)}
            className={cx("min-h-11 min-w-0 rounded-xl border px-1.5 py-2 text-center text-xs font-semibold leading-snug [word-break:keep-all] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
              activePurpose === choice.id ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}>{choice.label}</button>
        ))}
      </div>
      {activePage ? (
        <div className="studio-export-live-preview">
          <StudioExportCompositePreview previewId={`${instanceId}-preview`} page={activePage} canvasWidth={canvasWidth} canvasHeight={canvasHeight}
            exportFormat={exportFormat} exportScale={exportScale} exportTransparent={exportTransparent} watermark={watermark} isPaused={locked} />
        </div>
      ) : null}
      {documentPages ? <StudioDraftExportOption pages={documentPages} disabled={locked} /> : null}
      {locked ? <p id={busyHelpId} aria-live="polite" className="mt-2 text-xs leading-5 text-fg-2">{exportMenuText("settingsBusy")}</p> : null}
      <fieldset className="mt-3 min-w-0" disabled={locked} aria-describedby={locked ? busyHelpId : formatHelpId}>
        <legend className="mb-1 text-xs font-semibold text-fg-2">{exportMenuText("format")}</legend>
        <div className="grid min-w-0 grid-cols-3 gap-1.5">
          {EXPORT_FORMATS.map((format) => (
            <button key={format} type="button" disabled={locked} onClick={() => { if (!locked) { setPurpose(null); setExportFormat(format); } }}
              aria-pressed={exportFormat === format} aria-label={exportFormatLabel(format)}
              className={cx("studio-export-format-choice min-h-11 min-w-11 rounded-xl border px-2 py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50",
                exportFormat === format ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}>
              <StudioExportFormatArt format={format} />
              <span className="flex items-center justify-center gap-1">{exportFormatLabel(format)}{exportFormat === format ? <Check size={12} aria-hidden="true" /> : null}</span>
              <span aria-hidden="true" className="mt-0.5 block text-[11px] font-normal text-fg-2">{format === "png" ? bi("무손실", "Lossless") : format === "jpg" ? bi("불투명", "Opaque") : bi("웹용", "For web")}</span>
            </button>
          ))}
        </div>
        <p id={formatHelpId} className="sr-only">{formatHelp}</p>
      </fieldset>
      <StudioExportScaleOptions {...{ canvasWidth, canvasHeight, exportScale, setExportScale, setExportPresetId, locked }} {...(locked ? { describedBy: busyHelpId } : {})} />
      <StudioExportOutputSummary format={exportFormat} width={outputWidth} height={outputHeight} transparent={exportTransparent} watermark={watermark} summaryId={summaryId} summaryRef={summaryRef} />
      {front}
      <details data-testid="studio-export-expert-formats" className="mt-2 min-w-0 rounded-xl border border-line bg-card/30">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-fg-2 [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{bi("전문가 · 호환 형식", "Expert & interchange formats")}</summary>
        <div className="space-y-2 border-t border-line/60 px-3 py-2 text-xs leading-snug text-fg-2 [word-break:keep-all]">
          <p>{bi("PSD · SVG · ORA · CBZ · InkML · WILL · QOI · TGA · PAM 형식은 아래 교환 메뉴에서 내보낼 수 있어요.", "Export PSD, SVG, ORA, CBZ, InkML, WILL, QOI, TGA, and PAM from the exchange menu below.")}</p>
          {children ? <button type="button" disabled={locked} onClick={() => openExportSection("exchange")} className="flex min-h-11 w-full items-center justify-center rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:opacity-50">{bi("교환·전문 형식 열기", "Open interchange formats")}</button> : null}
        </div>
      </details>
      <StudioExportMoreSection defaultOpen={moreOpen} changedCount={[exportTransparent && exportFormat !== "jpg", watermark.enabled, ...changedSettings].filter(Boolean).length}>
      <StudioExportAppearanceOptions {...{ exportFormat, exportTransparent, watermark, locked, busyHelpId, transparencyHelpId, signatureHelpId, setExportTransparent, setWatermark, returnToDownload }} />
      {canCopyImageToClipboard() ? (<>
        <button type="button" onClick={() => { if (!locked) onCopyToClipboard(); }} disabled={locked} aria-describedby={`${instanceId}-clipboard-help`}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50">
          <Copy size={14} aria-hidden />{exportMenuText("clipboard")}</button>
        <p id={`${instanceId}-clipboard-help`} className="sr-only">{exportMenuText("clipboardPngHelp")}</p>
      </>) : null}
      {/* 취소·진행 동작을 잠그지 않도록 여러 페이지 내보내기는 disabled fieldset 밖에 둔다. */}
      {children}
      <StudioExportOutputDetails format={exportFormat} width={outputWidth} height={outputHeight} transparent={exportTransparent} quality={quality} />
      </StudioExportMoreSection>
    </section>
  );
}
