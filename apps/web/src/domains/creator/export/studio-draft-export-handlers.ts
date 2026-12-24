/** 작가가 누르는 내보내기마다 «밑그림을 뺄지»를 붙인다. 색 확인·AI 입력·검토·애니매틱처럼 화면을 그대로 찍는 일은 붙이지 않은 것을 쓴다. */
import { isStudioDraftElement, STUDIO_EMPTY_LAYER_SRC } from "../layer/studio-draft-layers";
import { countDrawnStudioDrafts, countStudioPublicationDrafts, countVisibleStudioDrafts, exportWithStudioDraftChoice, STUDIO_DRAFT_EXPORT_DISMISSED, type StudioDraftExportScope } from "./studio-draft-export";

import type { PageState } from "../project/page-state";
import type { StudioRasterExportOrchestration } from "../render/studio-raster-export-orchestration-runtime";
import type { El } from "../studio-element-model";
import type { StudioInkMlExportResult } from "../workspace/inkml-interchange";
import type { PsdExportResult } from "./studio-psd-export";
import type { SvgExportResult } from "./studio-svg-export";
import type { StudioVectorPdfExportResult } from "./studio-vector-pdf-product";
import type { StudioWillV1PageExportResult } from "./studio-will-v1-export-bridge";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export type StudioDraftHandoffDecision = "include" | "exclude";
export interface StudioArtistExports extends Omit<StudioRasterExportOrchestration, "handleCapturePagesForPreset" | "handleCapturePagesForIndices"> {
  /** `publish`면 게시 화면으로 보낼 그림이다. 내보내며 고른 답을 쓰지 않고 다시 묻는다. */
  readonly handleCapturePagesForPreset: (scope: "current" | "all", purpose?: "publish", onDraftDecision?: (decision: StudioDraftHandoffDecision) => void) => Promise<HTMLCanvasElement[]>;
  readonly handleCapturePagesForIndices: (indices: number[], purpose?: "publish", onDraftDecision?: (decision: StudioDraftHandoffDecision) => void) => Promise<HTMLCanvasElement[]>;
  readonly exportCurrentPageToSvg: () => Promise<SvgExportResult>;
  readonly exportCurrentPageToVectorPdf: () => Promise<StudioVectorPdfExportResult>;
  readonly exportCurrentPageToInkMl: () => Promise<StudioInkMlExportResult>;
  readonly exportCurrentPageToWillV1: () => Promise<StudioWillV1PageExportResult>;
  readonly exportCurrentPageToPsd: () => Promise<PsdExportResult>;
  readonly executePublishPackageExport: () => Promise<void>;
}

type StudioScopedArtistExports = {
  readonly exportCurrentPageToSvg: (scope?: StudioDraftExportScope) => Promise<SvgExportResult>;
  readonly exportCurrentPageToVectorPdf: (scope?: StudioDraftExportScope) => Promise<StudioVectorPdfExportResult>;
  readonly exportCurrentPageToInkMl: (scope?: StudioDraftExportScope) => Promise<StudioInkMlExportResult>;
  readonly exportCurrentPageToWillV1: (scope?: StudioDraftExportScope) => Promise<StudioWillV1PageExportResult>;
  readonly exportCurrentPageToPsd: (scope?: StudioDraftExportScope) => Promise<PsdExportResult>;
  readonly executePublishPackageExport: (scope?: StudioDraftExportScope) => Promise<void>;
};

export function askingAboutStudioDrafts(
  exports: StudioRasterExportOrchestration & Pick<StudioScopedArtistExports, "exportCurrentPageToSvg" | "exportCurrentPageToVectorPdf" | "exportCurrentPageToInkMl" | "exportCurrentPageToWillV1" | "exportCurrentPageToPsd" | "executePublishPackageExport">,
  { pages, activePage, masterElements, onError }: { readonly pages: readonly PageState[]; readonly activePage: PageState; readonly masterElements: readonly El[]; readonly onError?: (error: string) => void },
): StudioArtistExports {
  /** 결과를 기다리는 화면이 있는 내보내기. 창을 닫았으면 그 화면이 «취소했다»고 알리도록 취소 오류를 준다. */
  const ask = async <Result>(drafts: number, run: (scope: StudioDraftExportScope) => Promise<Result>, purpose?: "publish"): Promise<Result> => {
    const result = await exportWithStudioDraftChoice(drafts, run, purpose);
    if (result === STUDIO_DRAFT_EXPORT_DISMISSED) throw new DOMException(translateBilingualPair("studio.draftExport", "내보내기를 취소했어요.", "Export cancelled."), "AbortError");
    return result;
  };
  /** 메뉴와 단추가 부르고 잊는 내보내기. 창을 닫았으면 그대로 끝난다. */
  const askingFirst = async (drafts: number, run: (scope: StudioDraftExportScope) => Promise<void>): Promise<void> => {
    try { await exportWithStudioDraftChoice(drafts, run); }
    catch (error) {
      if (error instanceof DOMException && error.name === "AbortError" && onError) onError(error.message);
      else throw error;
    }
  };
  // 게시 인계는 캡처가 실제로 끝난 범위의 답만 전달하고, 다른 페이지의 편집 원본도 공개될 수 있으므로 원고 전체를 확인한다.
  const captureWithDecision = async (drafts: number, run: (scope: StudioDraftExportScope) => Promise<HTMLCanvasElement[]>, purpose?: "publish", onDraftDecision?: (decision: StudioDraftHandoffDecision) => void) => {
    if (purpose !== "publish") return ask(drafts, run);
    const result = await exportWithStudioDraftChoice(countStudioPublicationDrafts(pages, masterElements), async (scope) => {
      const canvases = await run(scope);
      if (canvases.length > 0) onDraftDecision?.(scope.exclude ? "exclude" : "include");
      return canvases;
    }, "handoff");
    if (result === STUDIO_DRAFT_EXPORT_DISMISSED) throw new DOMException(translateBilingualPair("studio.draftExport", "내보내기를 취소했어요.", "Export cancelled."), "AbortError");
    return result;
  };
  const drawn = (list: readonly PageState[]) => countDrawnStudioDrafts(list, masterElements);
  const drawnAt = (indices: readonly number[] | null) => drawn(indices === null ? [activePage] : indices.flatMap((index) => pages[index] ?? []));
  const current = () => drawn([activePage]);
  const everyPage = () => drawn(pages);
  const written = () => countVisibleStudioDrafts([activePage]);
  const strokes = () => countVisibleStudioDrafts([{ ...activePage, elements: activePage.elements.filter(({ type }) => type === "draw") }]);
  /** 이미지 레이어 묶음에는 숨긴 레이어도 담긴다. */
  const images = () => activePage.elements.filter((element) =>
    element.type === "image" && element.src !== STUDIO_EMPTY_LAYER_SRC && isStudioDraftElement(element, activePage.groups ?? [])).length;
  return {
    handleDownload: () => askingFirst(current(), exports.handleDownload),
    handleCopyToClipboard: () => askingFirst(current(), exports.handleCopyToClipboard),
    handleDownloadAll: (spacing) => askingFirst(everyPage(), (scope) => exports.handleDownloadAll(spacing, scope)),
    handleExportPresetSlices: (indices, options) => ask(drawnAt(indices), (scope) => exports.handleExportPresetSlices(indices, options, scope)),
    handleCapturePagesForPreset: (scope, purpose, onDraftDecision) => captureWithDecision(scope === "all" ? everyPage() : current(), (owned) => exports.handleCapturePagesForPreset(scope, owned), purpose, onDraftDecision),
    handleCapturePagesForIndices: (indices, purpose, onDraftDecision) => captureWithDecision(drawnAt(indices), (owned) => exports.handleCapturePagesForIndices(indices, owned), purpose, onDraftDecision),
    exportCurrentPageToRasterInterchange: (format) => ask(current(), (scope) => exports.exportCurrentPageToRasterInterchange(format, scope)),
    exportCurrentPageImageAssets: (options) => ask(options.kind === "layers" ? images() : 0, (scope) => exports.exportCurrentPageImageAssets(options, scope)),
    exportCurrentPageToVectorPdf: () => ask(current(), exports.exportCurrentPageToVectorPdf),
    exportCurrentPageToSvg: () => ask(written(), exports.exportCurrentPageToSvg),
    exportCurrentPageToPsd: () => ask(written(), exports.exportCurrentPageToPsd),
    exportCurrentPageToInkMl: () => ask(strokes(), exports.exportCurrentPageToInkMl),
    exportCurrentPageToWillV1: () => ask(strokes(), exports.exportCurrentPageToWillV1),
    executePublishPackageExport: () => askingFirst(everyPage(), exports.executePublishPackageExport),
  };
}
