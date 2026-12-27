import { Copy } from "lucide-react";
import { useId, useRef, useState, type ReactNode, type RefObject } from "react";

import { publishStudioExportResolutionDpi } from "../render/studio-raster-resolution-metadata";
import { StudioDraftExportOption } from "./StudioDraftExportOption";
import { canCopyImageToClipboard, type ExportFormat } from "./studio-export";
import { writeStudioExportGeometryDraft } from "./studio-export-geometry-draft";
import { exportMenuText } from "./studio-export-menu-i18n";
import { studioExportGeometryPreset, type StudioExportGeometryPresetId } from "./studio-export-package-preflight";
import {
  resolveStudioExportDestinationPatch,
  type StudioExportDestinationId,
} from "./studio-export-destinations";
import type { PreflightAssetLicense } from "./studio-commercial-preflight-gate";
import { StudioExportDestinationCards } from "./StudioExportDestinationCards";
import { StudioExportManualControls } from "./StudioExportManualControls";
import { StudioExportMoreSection } from "./StudioExportMoreSection";
import { StudioExportOutputDetails, StudioExportOutputSummary } from "./StudioExportOutputSummary";
import { StudioExportAppearanceOptions } from "./StudioExportAppearanceOptions";
import { StudioExportCompositePreview } from "./StudioExportCompositePreview";
import type { StudioExportPreviewPageLike } from "./studio-export-composite-preview";
import type { StudioExportMenuPanelProps } from "./StudioExportMenuPanel";
import "./studio-export-visual-controls.css";

// headingId: 시트 머리 제목(없으면 같은 이름을 접근성 이름으로만). downloadRef: 바닥 행동 줄의 내려받기 단추.
type StudioExportBasicOptionsProps = Pick<StudioExportMenuPanelProps, "canvasWidth" | "canvasHeight" | "exportScale" | "exportFormat" | "exportTransparent" | "watermark" | "isExporting" | "setExportScale" | "setExportFormat" | "setExportTransparent" | "setExportPresetId" | "setWatermark" | "onCopyToClipboard">
  & { busy: boolean; activePage?: StudioExportPreviewPageLike | null; documentPages?: readonly object[] | null; headingId?: string; downloadRef?: RefObject<HTMLButtonElement | null>; quality?: number; children?: ReactNode;
    front?: ReactNode; changedSettings?: readonly boolean[]; moreOpen?: boolean; exportPresetId?: string | null; geometryPresetId?: StudioExportGeometryPresetId | null; geometryDpi?: number; sourceWorkId?: string | null;
    rightsAssets?: readonly PreflightAssetLicense[]; rightsBlocked?: boolean; onApplyGeometryPreset?: (id: StudioExportGeometryPresetId) => void; onNavigateToPublish?: (href: string) => void; onOpenRightsFix?: () => void; onExportPsd?: () => void; onRunWebtoonSlice?: () => void };

/** 첫 화면: 투고처 원탭 출고 카드 3종 · 내보낼 모습 · 요약 · 접힌 직접 고르기. 내려받기 단추는 시트 바닥 행동 줄에 있다. */
export function StudioExportBasicOptions({
  canvasWidth, canvasHeight, exportScale, exportFormat, exportTransparent, watermark, isExporting, busy, activePage, documentPages, headingId, downloadRef, quality,
  setExportScale, setExportFormat, setExportTransparent, setExportPresetId, setWatermark, onCopyToClipboard, children, front, changedSettings = [], moreOpen,
  exportPresetId = null, geometryPresetId, geometryDpi, sourceWorkId = null, rightsAssets, rightsBlocked = false, onApplyGeometryPreset, onNavigateToPublish, onOpenRightsFix, onExportPsd, onRunWebtoonSlice,
}: StudioExportBasicOptionsProps) {
  const instanceId = useId(), summaryId = `${instanceId}-output`, formatHelpId = `${instanceId}-format-help`, summaryRef = useRef<HTMLElement>(null), sectionRef = useRef<HTMLElement>(null);
  const busyHelpId = `${instanceId}-busy-help`, transparencyHelpId = `${instanceId}-transparency-help`, signatureHelpId = `${instanceId}-signature-help`;
  const [destination, setDestination] = useState<StudioExportDestinationId | null>(null);
  const [manualOverride, setManualOverride] = useState(false);
  const [localGeometryPresetId, setLocalGeometryPresetId] = useState<StudioExportGeometryPresetId | null>(null);
  const [localDpi, setLocalDpi] = useState<number>(72);
  const [lastFormat, setLastFormat] = useState<ExportFormat>(exportFormat);
  if (exportFormat !== lastFormat) {
    setLastFormat(exportFormat);
    if (exportFormat === "webp") setDestination(null);
  }
  const effectiveGeometryPresetId = geometryPresetId !== undefined ? geometryPresetId : localGeometryPresetId;
  const effectiveDpi = geometryDpi ?? localDpi;
  const [lastPresetId, setLastPresetId] = useState<string | null | undefined>(exportPresetId);
  if (exportPresetId !== lastPresetId) {
    setLastPresetId(exportPresetId);
    if (exportPresetId === null && (destination === "webtoon" || destination === "sns")) {
      setDestination(null);
    } else if (exportPresetId !== null) {
      setManualOverride(false);
    }
  }
  const [lastDpi, setLastDpi] = useState<number>(effectiveDpi);
  if (effectiveDpi !== lastDpi) {
    setLastDpi(effectiveDpi);
    if ((destination === "print" && effectiveDpi < 300) || ((destination === "webtoon" || destination === "sns") && effectiveDpi >= 300)) {
      setDestination(null);
    }
    if (effectiveDpi >= 300) setManualOverride(false);
  }
  const [lastGeometryPresetId, setLastGeometryPresetId] = useState<StudioExportGeometryPresetId | null | undefined>(effectiveGeometryPresetId);
  if (effectiveGeometryPresetId !== lastGeometryPresetId) {
    setLastGeometryPresetId(effectiveGeometryPresetId);
    if (destination === "print" && effectiveGeometryPresetId !== "print300-b6" && effectiveGeometryPresetId !== "print300-a4") {
      setDestination(null);
    }
    if (effectiveGeometryPresetId === "print300-b6" || effectiveGeometryPresetId === "print300-a4") {
      setManualOverride(false);
    }
  }
  const locked = busy || isExporting;
  const clipboardLocked = locked || rightsBlocked;
  const outputWidth = Math.max(1, Math.round(canvasWidth * exportScale)), outputHeight = Math.max(1, Math.round(canvasHeight * exportScale));
  const formatHelp = exportMenuText(exportFormat === "png" ? "pngHelp" : exportFormat === "jpg" ? "jpgHelp" : "webpHelp");
  const openExportSection = (sectionId: "print" | "exchange") => {
    for (const selector of ['[data-studio-export-more="true"]', `[data-studio-export-section="${sectionId}"]`]) {
      const details = sectionRef.current?.querySelector<HTMLDetailsElement>(selector);
      if (details && !details.open) details.querySelector<HTMLElement>(":scope > summary")?.click();
    }
  };
  const applyGeometry = (presetId: StudioExportGeometryPresetId) => {
    if (onApplyGeometryPreset) { onApplyGeometryPreset(presetId); return; }
    const spec = studioExportGeometryPreset(presetId);
    setLocalGeometryPresetId(presetId);
    setLocalDpi(spec.dpi);
    writeStudioExportGeometryDraft({ dpi: spec.dpi, trimWidthMm: spec.trimWidthMm ?? null, trimHeightMm: spec.trimHeightMm ?? null, bleedMm: spec.bleedMm ?? null, presetId });
    publishStudioExportResolutionDpi(spec.dpi);
  };
  const selectDestination = (next: StudioExportDestinationId) => {
    if (locked) return;
    const patch = resolveStudioExportDestinationPatch(next, canvasWidth, canvasHeight);
    setManualOverride(false);
    setDestination(next);
    setExportFormat(patch.exportFormat);
    setExportPresetId(patch.exportPresetId);
    setExportScale(patch.exportScale);
    applyGeometry(patch.geometryPresetId);
  };
  const returnToDownload = () => { const button = downloadRef?.current; if (button && !button.disabled) button.focus(); else summaryRef.current?.focus(); };

  return (
    <section ref={sectionRef} data-studio-export-basic="true" aria-labelledby={headingId} aria-label={headingId ? undefined : exportMenuText("title")} className="min-w-0">
      <StudioExportDestinationCards
        {...{ canvasWidth, canvasHeight, exportScale, exportFormat, exportPresetId, locked, activePage, documentPages, sourceWorkId, rightsAssets, onOpenRightsFix, onNavigateToPublish, onRunWebtoonSlice }}
        geometryPresetId={effectiveGeometryPresetId} geometryDpi={effectiveDpi} selectedDestination={destination} manualOverride={manualOverride} onSelectDestination={selectDestination}
      />
      {activePage ? (
        <div className="studio-export-live-preview mt-2.5">
          <StudioExportCompositePreview previewId={`${instanceId}-preview`} page={activePage} canvasWidth={canvasWidth} canvasHeight={canvasHeight}
            exportFormat={exportFormat} exportScale={exportScale} exportTransparent={exportTransparent} watermark={watermark} isPaused={locked} />
        </div>
      ) : null}
      {documentPages ? <StudioDraftExportOption pages={documentPages} disabled={locked} /> : null}
      {locked ? <p id={busyHelpId} aria-live="polite" className="mt-2 text-xs leading-5 text-fg-2">{exportMenuText("settingsBusy")}</p> : null}
      <StudioExportOutputSummary format={exportFormat} width={outputWidth} height={outputHeight} transparent={exportTransparent} watermark={watermark} summaryId={summaryId} summaryRef={summaryRef} />
      {front}
      <StudioExportManualControls
        {...{ canvasWidth, canvasHeight, exportScale, exportFormat, quality, locked, formatHelpId, formatHelp, onExportPsd }}
        setExportScale={(scale) => { setDestination(null); setManualOverride(true); setExportPresetId(null); setExportScale(scale); }}
        setExportPresetId={(presetId) => { if (presetId === null) setDestination(null); else setManualOverride(false); setExportPresetId(presetId); }}
        geometryDpi={effectiveDpi} describedBy={locked ? busyHelpId : formatHelpId}
        onSelectFormat={(format) => { setDestination(null); setManualOverride(true); setExportPresetId(null); setExportFormat(format); }}
        onApplyGeometryPreset={(presetId) => { setDestination(null); setManualOverride(false); setExportPresetId(null); applyGeometry(presetId); }}
        onOpenExchange={children ? () => openExportSection("exchange") : undefined}
      />
      <StudioExportMoreSection defaultOpen={moreOpen} changedCount={[exportTransparent && exportFormat !== "jpg", watermark.enabled, ...changedSettings].filter(Boolean).length}>
      <StudioExportAppearanceOptions {...{ exportFormat, exportTransparent, watermark, locked, busyHelpId, transparencyHelpId, signatureHelpId, setExportTransparent, setWatermark, returnToDownload }} />
      {canCopyImageToClipboard() ? (<>
        <button type="button" onClick={() => { if (!clipboardLocked) onCopyToClipboard(); }} disabled={clipboardLocked} aria-describedby={`${instanceId}-clipboard-help`}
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
