import { lazyRetry } from "@/shared/lib/lazy-retry";
import { Suspense, useEffect, useEffectEvent, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { isStudioModalPress } from "./runtime/useStudioMenuPopoverDismiss";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

const ExportPanel = lazyRetry(() => import("../export/StudioExportMenuPanel").then((module) => ({ default: module.StudioExportMenuPanel })), "ExportPanel");
const ImageLayerExportSection = lazyRetry(() => import("../export/StudioImageLayerExportSection").then(module => ({ default: module.StudioImageLayerExportSection })), "ImageLayerExportSection");
const PromoHandoffSection = lazyRetry(() => import("../export/StudioPromoHandoffSection").then((module) => ({ default: module.StudioPromoHandoffSection })), "PromoHandoffSection");

/** 메뉴 항목으로 열면 그 항목은 메뉴와 함께 사라진다. 그때 초점을 돌려줄 단추를 앞에서부터 찾는다. */
const EXPORT_FOCUS_FALLBACKS = ["[data-studio-clarity-menu-trigger]", "[data-studio-clarity-export-btn]", "[data-studio-clarity-export-trigger]"];

function restoreExportFocus(trigger: HTMLElement | null) {
  const candidates = EXPORT_FOCUS_FALLBACKS.flatMap((selector) => [...document.querySelectorAll<HTMLElement>(selector)]);
  if (trigger?.isConnected) candidates.unshift(trigger);
  const target = candidates.find((element) => element.getClientRects().length > 0) ?? candidates[0];
  target?.focus({ preventScroll: true });
}

/** 기존 내보내기 시트에 원고 캡처·내보내기 명령을 그대로 전달한다. 닫기는 시트 머리의 X 하나다. */
export function StudioDrawingClarityExport({ session: s, triggerRef }: {
  readonly session: StudioCuttoonEditorViewSession;
  readonly triggerRef: RefObject<HTMLElement | null>;
}) {
  const bt = useBilingual("studio.drawingClarity"), handlers = s.studioMenubarContentHandlers;
  const { setExportMenuOpen } = s;
  // 편집기가 다시 그려질 때마다 닫기 함수가 새로 온다. 그때마다 아래 effect가 다시 돌면 초점이 '닫기'로 튄다.
  const closeExport = useEffectEvent(() => setExportMenuOpen(false));
  const [promoBusy, setPromoBusy] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  useEffect(() => {
    let pressedOutside = false;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault(); event.stopPropagation(); closeExport();
    };
    const isOutside = (event: PointerEvent) => event.target instanceof Element && !isStudioModalPress(event.target)
      && !event.target.closest("[data-studio-export-menu-panel],[data-studio-clarity-export-trigger]");
    const notePress = (event: PointerEvent) => { pressedOutside = isOutside(event); };
    const outside = (event: PointerEvent) => { if (isOutside(event)) closeExport(); };
    // 편집기의 Esc 처리기나 다른 화면이 먼저 창을 닫기도 한다. 누가 닫았든 초점이 창과 함께 사라졌으면 연 단추로 돌려준다.
    // 바깥을 눌러 닫은 때는 그대로 둔다. 캔버스를 누른 뒤의 단축키가 단추로 가면 안 된다.
    const returnFocus = () => {
      if (!pressedOutside && document.activeElement === document.body) restoreExportFocus(triggerRef.current);
    };
    const focus = () => {
      const first = document.querySelector<HTMLElement>("[data-studio-export-menu-panel] button,[data-studio-export-menu-panel] input,[data-studio-export-menu-panel] select");
      if (!first) return false;
      first.focus({ preventScroll: true }); return true;
    };
    const observer = focus() ? null : new MutationObserver(() => { if (focus()) observer?.disconnect(); });
    observer?.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", notePress, true); document.addEventListener("pointerdown", outside);
    return () => {
      observer?.disconnect(); document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", notePress, true); document.removeEventListener("pointerdown", outside);
      returnFocus();
    };
  }, [triggerRef]);
  return createPortal(<div role="dialog" aria-modal="false" aria-label={bt("내보내기", "Export")}><Suspense fallback={<div role="status" className="fixed right-3 top-20 z-[100] rounded-xl border border-line bg-panel p-4 text-sm text-fg">{bt("내보내기를 여는 중…", "Opening export…")}</div>}>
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
      onRequestCloseAndReturn={() => setExportMenuOpen(false)}
      renderAdditionalExports={(context) => (
        <Suspense fallback={null}>
          <ImageLayerExportSection context={context} pageId={s.activePage.id} elements={s.activePage.elements} groups={s.activePage.groups}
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
