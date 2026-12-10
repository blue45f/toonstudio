import { lazyRetry } from "@/shared/lib/lazy-retry";
import { Suspense, useEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

const ExportPanel = lazyRetry(() => import("../export/StudioExportMenuPanel").then((module) => ({ default: module.StudioExportMenuPanel })), "ExportPanel");
const ImageLayerExportSection = lazyRetry(() => import("../export/StudioImageLayerExportSection").then(module => ({ default: module.StudioImageLayerExportSection })), "ImageLayerExportSection");
const PromoHandoffSection = lazyRetry(() => import("../export/StudioPromoHandoffSection").then((module) => ({ default: module.StudioPromoHandoffSection })), "PromoHandoffSection");

function restoreExportFocus(trigger: HTMLElement | null) {
  const target = trigger?.isConnected ? trigger : document.querySelector<HTMLElement>("[data-studio-clarity-export-trigger]");
  target?.focus({ preventScroll: true });
}

/** 기존 출력 패널에 기존 원고 캡처·내보내기 명령을 그대로 전달한다. */
export function StudioDrawingClarityExport({ session: s, triggerRef }: {
  readonly session: StudioCuttoonEditorViewSession;
  readonly triggerRef: RefObject<HTMLElement | null>;
}) {
  const bt = useBilingual("studio.drawingClarity"), handlers = s.studioMenubarContentHandlers;
  const { setExportMenuOpen } = s;
  const [promoBusy, setPromoBusy] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  useEffect(() => {

    const close = () => { setExportMenuOpen(false); restoreExportFocus(triggerRef.current); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault(); event.stopPropagation(); close();
    };
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || event.target.closest("[data-studio-export-menu-panel],[data-studio-clarity-export-trigger]")) return;
      setExportMenuOpen(false);
    };
    const focus = () => {
      const first = document.querySelector<HTMLElement>("[data-studio-export-menu-panel] button,[data-studio-export-menu-panel] input,[data-studio-export-menu-panel] select");
      if (!first) return false;
      first.focus({ preventScroll: true }); return true;
    };
    const observer = focus() ? null : new MutationObserver(() => { if (focus()) observer?.disconnect(); });
    observer?.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("keydown", escape); document.addEventListener("pointerdown", outside);
    return () => { observer?.disconnect(); document.removeEventListener("keydown", escape); document.removeEventListener("pointerdown", outside); };
  }, [setExportMenuOpen, triggerRef]);
  return createPortal(<div role="dialog" aria-modal="false" aria-label={bt("출력 설정", "Export settings")}><Suspense fallback={<div role="status" className="fixed right-3 top-20 z-[100] rounded-xl border border-line bg-panel p-4 text-sm text-fg">{bt("출력 설정을 여는 중…", "Opening export settings…")}</div>}>
    <ExportPanel canvasWidth={studioPageCanvasWidth(s.activePage)} canvasHeight={s.canvasH} exportScale={s.exportScale}
      exportFormat={s.exportFormat} exportTransparent={s.exportTransparent} exportPresetId={s.exportPresetId}
      watermark={s.watermark} isExporting={s.isExporting || promoBusy || imageBusy} exportTitle={s.title}
      pageCount={s.studioMenubarPageLabels.length} activePageIndex={s.activePageIndex} pageLabels={s.studioMenubarPageLabels} dialoguePages={s.pages} sourceWorkId={s.workId}
      capturePagesForPreset={handlers.handleCapturePagesForPreset} capturePagesForIndices={handlers.handleCapturePagesForIndices}
      exportPresetSlicesFromDocument={handlers.handleExportPresetSlices} exportCurrentPageToInkMl={handlers.exportCurrentPageToInkMl}
      exportCurrentPageToWillV1={handlers.exportCurrentPageToWillV1} exportCurrentPageToSvg={handlers.exportCurrentPageToSvg}
      exportCurrentPageToVectorPdf={handlers.exportCurrentPageToVectorPdf} exportCurrentPageToPsd={handlers.exportCurrentPageToPsd}
      exportCurrentPageToRasterInterchange={handlers.exportCurrentPageToRasterInterchange}
      setExportScale={s.setExportScale} setExportFormat={s.setExportFormat} setExportTransparent={s.setExportTransparent}
      setExportPresetId={s.setExportPresetId} setWatermark={handlers.setWatermark}
      onCopyToClipboard={handlers.handleCopyToClipboard} onDownloadCurrentPage={handlers.handleDownload}
      externalCancellableBusy={promoBusy || imageBusy} onWorkspaceAbortNotice={s.setStudioStatusNotice}
      onRequestCloseAndReturn={() => {
        setExportMenuOpen(false); restoreExportFocus(triggerRef.current);
      }}
      renderPrimaryExport={() => <button type="button" className="studio-drawing-clarity-button w-full" onClick={() => {
        setExportMenuOpen(false); restoreExportFocus(triggerRef.current);
      }}>{bt("출력 설정 닫기", "Close export settings")}</button>}
      renderAdditionalExports={(context) => (
        <Suspense fallback={null}>
          <ImageLayerExportSection context={context} pageId={s.activePage.id} elements={s.activePage.elements}
            selectedId={s.selectedId} masterEditMode={s.masterEditMode} exportImages={handlers.exportCurrentPageImageAssets} onBusyChange={setImageBusy} />
          <PromoHandoffSection
            context={context}
            pages={s.pages}
            canvasWidth={studioPageCanvasWidth(s.activePage)}
            exportScale={s.exportScale}
            exportTitle={s.title}
            watermark={s.watermark}
            sourceWorkId={s.workId}
            onBusyChange={setPromoBusy}
          />
        </Suspense>
      )} />
  </Suspense></div>, document.body);
}
