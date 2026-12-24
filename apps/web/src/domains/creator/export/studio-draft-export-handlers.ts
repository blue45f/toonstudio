/** 작가가 누르는 내보내기마다 «밑그림을 뺄지»를 붙인다. 색 확인·AI 입력·검토·애니매틱처럼 화면을 그대로 찍는 일은 붙이지 않은 것을 쓴다. */
import { isStudioDraftElement } from "../layer/studio-draft-layers";
import { countVisibleStudioDrafts, exportWithStudioDraftChoice } from "./studio-draft-export";

import type { PageState } from "../project/page-state";
import type { StudioRasterExportOrchestration } from "../render/studio-raster-export-orchestration-runtime";
import type { El } from "../studio-element-model";
import type { StudioInkMlExportResult } from "../workspace/inkml-interchange";
import type { PsdExportResult } from "./studio-psd-export";
import type { SvgExportResult } from "./studio-svg-export";
import type { StudioVectorPdfExportResult } from "./studio-vector-pdf-product";
import type { StudioWillV1PageExportResult } from "./studio-will-v1-export-bridge";

export interface StudioArtistExports extends StudioRasterExportOrchestration {
  readonly exportCurrentPageToSvg: () => Promise<SvgExportResult>;
  readonly exportCurrentPageToVectorPdf: () => Promise<StudioVectorPdfExportResult>;
  readonly exportCurrentPageToInkMl: () => Promise<StudioInkMlExportResult>;
  readonly exportCurrentPageToWillV1: () => Promise<StudioWillV1PageExportResult>;
  readonly exportCurrentPageToPsd: () => Promise<PsdExportResult>;
  readonly executePublishPackageExport: () => Promise<void>;
}

export function askingAboutStudioDrafts(
  exports: StudioArtistExports,
  { pages, activePage, masterElements }: { readonly pages: readonly PageState[]; readonly activePage: PageState; readonly masterElements: readonly El[] },
): StudioArtistExports {
  const asking = <Args extends unknown[], Result>(run: (...args: Args) => Promise<Result>, countDrafts: (args: Args) => number) =>
    (...args: Args): Promise<Result> => exportWithStudioDraftChoice(countDrafts(args), () => run(...args));
  /** 화면을 찍는 형식에는 전체 페이지 공통 요소도 나간다. */
  const drawn = (list: readonly PageState[]) =>
    countVisibleStudioDrafts(list.some((page) => !page.hideMaster) ? [{ elements: masterElements }, ...list] : list);
  const drawnAt = (indices: readonly number[] | null) => drawn(indices === null ? [activePage] : indices.flatMap((index) => pages[index] ?? []));
  const current = () => drawn([activePage]);
  const everyPage = () => drawn(pages);
  const written = () => countVisibleStudioDrafts([activePage]);
  const strokes = () => countVisibleStudioDrafts([{ ...activePage, elements: activePage.elements.filter(({ type }) => type === "draw") }]);
  /** 이미지 레이어 묶음에는 숨긴 레이어도 담긴다. */
  const images = () => activePage.elements.filter((element) => element.type === "image" && isStudioDraftElement(element, activePage.groups ?? [])).length;
  return {
    handleDownload: asking(exports.handleDownload, current),
    handleCopyToClipboard: asking(exports.handleCopyToClipboard, current),
    handleDownloadAll: asking(exports.handleDownloadAll, everyPage),
    handleExportPresetSlices: asking(exports.handleExportPresetSlices, ([indices]) => drawnAt(indices)),
    handleCapturePagesForPreset: asking(exports.handleCapturePagesForPreset, ([scope]) => (scope === "all" ? everyPage() : current())),
    handleCapturePagesForIndices: asking(exports.handleCapturePagesForIndices, ([indices]) => drawnAt(indices)),
    exportCurrentPageToRasterInterchange: asking(exports.exportCurrentPageToRasterInterchange, current),
    exportCurrentPageImageAssets: asking(exports.exportCurrentPageImageAssets, ([{ kind }]) => (kind === "layers" ? images() : 0)),
    exportCurrentPageToVectorPdf: asking(exports.exportCurrentPageToVectorPdf, current),
    exportCurrentPageToSvg: asking(exports.exportCurrentPageToSvg, written),
    exportCurrentPageToPsd: asking(exports.exportCurrentPageToPsd, written),
    exportCurrentPageToInkMl: asking(exports.exportCurrentPageToInkMl, strokes),
    exportCurrentPageToWillV1: asking(exports.exportCurrentPageToWillV1, strokes),
    executePublishPackageExport: asking(exports.executePublishPackageExport, everyPage),
  };
}
