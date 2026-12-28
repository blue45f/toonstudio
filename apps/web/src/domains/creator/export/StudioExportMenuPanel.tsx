import { FileImage, FileText, Layers, Loader2, Scissors, Send } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { publishStudioExportPrintBoxMm, publishStudioExportResolutionDpi } from "../render/studio-raster-resolution-metadata";
import { CONTACT_SHEET_PAGE_PRESETS, contactSheetResultMessage, DEFAULT_CONTACT_SHEET_COLUMNS, DEFAULT_CONTACT_SHEET_ROWS, exportContactSheetPdf } from "./pdf-contact-sheet";
import type { WatermarkSettings } from "../publishing/watermark";
import { resolveStudioCbzWarning, resolveStudioInterchangeExportErrorMessage, resolveStudioOpenRasterWarning } from "./studio-interchange-display-message";
import { StudioContactSheetPanel } from "../StudioContactSheetPanel";
import { frozenStatusText } from "../studio-library-export-status-i18n";
import { resolveStudioPsdExportErrorFromCause, resolveSvgExportSkipLabel } from "../status-i18n/studio-producer-error-i18n-exports";
import { resolveStudioPdfVectorErrorFromCause } from "../status-i18n/studio-producer-error-i18n-exports-raster";
import { loadStudioPsdExportModule, loadStudioSvgExportModule, preloadStudioPsdExportModule, preloadStudioSvgExportModule } from "./studio-document-export-loaders";
import { canvasToBlob, downloadBlob, blobWithProvenance, exportQuality, safeExportBaseName, type ExportFormat } from "./studio-export";
import { exportScaleLabel } from "./export-scale-label";
import { readStudioExportGeometryDraft, writeStudioExportGeometryDraft } from "./studio-export-geometry-draft";
import { StudioExportEpubAndShieldHost } from "./StudioExportEpubAndShieldHost";
import {
  planMultiPageExportCapture,
  planStudioExportDialogueTxt,
  preflightStudioExportPackage,
  STUDIO_EXPORT_BLEED_MM_RANGE,
  STUDIO_EXPORT_DPI_RANGE,
  STUDIO_EXPORT_TRIM_MM_RANGE,
  studioExportGeometryPreset,
  type StudioExportGeometryPresetId,
  type StudioExportPackageIssue,
} from "./studio-export-package-preflight";
import { assertStudioExportCaptureComplete, formatStudioExportPageSelection, STUDIO_EXPORT_PAGE_SELECTION_MAX_LENGTH } from "./studio-export-page-selection";
import { prepareStudioExportPublishHandoff } from "./studio-export-publish-handoff";
import { readInitialExportPageSelectionFromSearch } from "./studio-export-url-handoff";
import {
  EXPORT_PRESETS,
  exportPresetSlices,
  planStripSlices,
  presetExportResultMessage,
  PresetSliceExportCancelledError,
  PresetSlicePartialExportError,
  recommendScale,
  validateExport,
  type PresetExportScope,
  type PresetExportResult,
  type PresetSliceExportOptions,
} from "./studio-export-presets";
import { StudioExportLayoutVisualStrip } from "./StudioExportLayoutVisualStrip";
import { StudioExportInFlightCancelBar } from "./StudioExportInFlightCancelBar";
import { formatStudioExportInPanelAbortMessage, isStudioExportAbortError, useStudioExportCancelController } from "./studio-export-cancel-controller";
import { exportPagesToPdf, pdfExportResultMessage } from "./studio-pdf-export";
import {
  DEFAULT_STUDIO_PDF_PRINT_SPEC,
  describePdfPrintSpec,
  readStudioPdfPrintSpecDraft,
  resolvePdfPrintOptions,
  writeStudioPdfPrintSpecDraft,
  type StudioPdfPrintSpecState,
} from "./studio-export-print-spec";
import { StudioExportOpenRasterSection } from "./StudioExportOpenRasterSection";
import { StudioExportPrintSpecSection } from "./StudioExportPrintSpecSection";
import {
  DEFAULT_STUDIO_BOOK_LAYOUT_SPEC,
  describeBookLayoutSpec,
  readStudioBookLayoutSpecDraft,
  resolveBookPrintRequest,
  writeStudioBookLayoutSpecDraft,
  type StudioBookLayoutSpecState,
} from "./studio-export-book-spec";
import { StudioExportBookLayoutSection } from "./StudioExportBookLayoutSection";
import { askStudioDialoguePages, studioDialoguePagesAsChosen } from "./studio-draft-text-export";
import { createStudioPackageDialogueTxtResolver } from "./studio-export-package-dialogue";
import { StudioExportDialogueTxtSection } from "./StudioExportDialogueTxtSection";
import { useStudioExportedPages } from "./use-studio-draft-export";

import type { StudioRasterEncoded, StudioRasterInterchangeFormat } from "../render/studio-raster-interchange";
import type { StudioInkMlExportResult } from "../workspace/inkml-interchange";
import type { PsdExportResult } from "./studio-psd-export";
import type { SvgExportResult } from "./studio-svg-export";
import type { StudioVectorPdfExportResult } from "./studio-vector-pdf-product";
import type { StudioWillV1PageExportResult } from "./studio-will-v1-export-bridge";
import type { Dispatch, ReactNode, SetStateAction } from "react";

import { StudioPanelDeliverySection } from "./StudioPanelDeliverySection";
import { StudioExportBasicOptions } from "./StudioExportBasicOptions";
import { StudioExportSection } from "./StudioExportSection";
import { downloadStudioLayeredPsd } from "./studio-psd-download";
import { StudioExportSheetHeader } from "./StudioExportSheetHeader";
import { StudioExportPrimaryActionBar } from "./StudioExportPrimaryActionBar";
import { StudioExportProvenanceOptions } from "./StudioExportProvenanceOptions";
import { StudioSliceBoundaryInspector, type StudioResolvedPresetSlices } from "./StudioSliceBoundaryInspector";
import { exportMenuText } from "./studio-export-menu-i18n";
import { inferStudioExportDestination, useStudioExportRightsGate } from "./studio-export-destinations";
import type { PreflightAssetLicense } from "./studio-commercial-preflight-gate";

import { cx } from "@/shared/lib/cx";
import { translateBilingualValueForActiveLocale } from "@/shared/lib/i18n-bilingual-copy";
import { formatNumber } from "@/shared/lib/format"; import { resolveJosa } from "@/shared/lib/resolve-josa";

const bi = (ko: string, en: string): string => translateBilingualValueForActiveLocale("StudioExportMenuPanel", ko, en);

/** 내보내기 진행/결과 안내(규격 슬라이스·PDF 공용) — tone에 따라 색을 달리해 표시한다. */
interface ExportRunStatus {
  tone: "info" | "good" | "warn";
  text: string;
}

export interface StudioExportMenuPackageContext {
  pageIndices: readonly number[];
  canExport: boolean;
  busy: boolean;
  rangeLabel: string;
  cancelSignal?: AbortSignal | null;
  includeDialogueTxt?: boolean;
  resolveDialogueTxt?: () => Promise<{ readonly fileName: string; readonly text: string } | null>;
  capturePages: () => Promise<{ pages: HTMLCanvasElement[]; indices: number[]; rangeLabel: string }>;
}

export interface StudioExportMenuPanelProps {
  canvasWidth: number;
  canvasHeight: number;
  exportScale: number;
  exportFormat: ExportFormat;
  exportTransparent: boolean;
  exportPresetId: string | null;
  watermark: WatermarkSettings;
  isExporting: boolean;
  /** 규격 슬라이스 파일명에 쓸 작품 제목(비어 있으면 기본 파일명). */
  exportTitle: string;
  /** 전체 페이지 수 — 2 이상이면 "전체 페이지" 규격 내보내기 버튼을 보여준다. */
  pageCount: number;
  activePageIndex?: number;
  /** 페이지별 표시 이름(pageDisplayName 결과) — 콘택트시트 라벨에 쓴다. pages와 같은 순서/길이. */
  pageLabels: string[];
  /**
   * Optional package preflight inputs for page-range / DPI / dialogue TXT checks.
   * When omitted, the panel keeps legacy full-range export behavior.
   */
  exportDpi?: number;
  exportTrimWidthMm?: number;
  exportTrimHeightMm?: number;
  exportBleedMm?: number;
  /** When provided, enables 대사 TXT package export and composite preview for the selected page range. */
  dialoguePages?: readonly (
    import("../lettering/studio-dialogue-batch").DialoguePageLike
    & Partial<Omit<import("./studio-export-composite-preview").StudioExportPreviewPageLike, "id" | "elements" | "groups">>
  )[] | null;
  setExportScale: (scale: number | null) => void;
  setExportFormat: Dispatch<SetStateAction<ExportFormat>>;
  setExportTransparent: Dispatch<SetStateAction<boolean>>;
  setExportPresetId: Dispatch<SetStateAction<string | null>>;
  setWatermark: (next: WatermarkSettings) => void;
  onCopyToClipboard: () => void;
  /** 툴바와 같은 현재 페이지 다운로드 경로(형식·배율·워터마크 계약 유지). */
  onDownloadCurrentPage?: () => void;
  /**
   * 규격 슬라이스용 페이지 캡처 — 현재 페이지("current") 또는 전체 페이지("all")를
   * 내보내기 배율·색보정 합성으로 캡처해 페이지 순서대로 반환한다. 워터마크는 여기서
   * 찍지 않는다(슬라이스 단계에서 장마다 합성 — 절단면에서 잘리지 않게).
   */
  capturePagesForPreset: (scope: PresetExportScope, purpose?: "publish", onDraftDecision?: (decision: "include" | "exclude") => void) => Promise<HTMLCanvasElement[]>;
  /**
   * Optional range-aware capture — 0-based page indices in document order.
   * When provided, multi-page CBZ/PDF/preset/contact-sheet paths prefer this over
   * capturePagesForPreset("all") so only the package page range is rasterized.
   * Parent (StudioPage) may omit this; the panel then falls back to "all" (+ slice).
   */
  capturePagesForIndices?: (indices: number[], purpose?: "publish", onDraftDecision?: (decision: "include" | "exclude") => void) => Promise<HTMLCanvasElement[]>;
  exportPresetSlicesFromDocument?: (
    indices: readonly number[] | null,
    options: Omit<PresetSliceExportOptions, "pages">,
  ) => Promise<PresetExportResult>;
  /**
   * 현재 페이지를 벡터 SVG로 직렬화 — 요소 데이터가 필요하므로 StudioPage가 페이지
   * elements/배경/그룹/테마를 넘겨 studio-svg-export.exportPageToSvg 를 호출해 결과를 준다.
   * (래스터 캡처와 달리 원본 벡터를 보존하되, 픽셀 필터·톤 등 일부는 스킵 집계로 고지.)
   */
  exportCurrentPageToSvg?: () => Promise<SvgExportResult>;
  /** 현재 렌더 화면을 보존하면서 지원되는 펜 선화를 PDF 1.7 벡터 패스로 함께 기록합니다. */
  exportCurrentPageToVectorPdf?: () => Promise<StudioVectorPdfExportResult>;
  /** 현재 페이지의 보이는 펜 자유곡선을 검증된 bounded InkML로 내보냅니다. */
  exportCurrentPageToInkMl?: () => Promise<StudioInkMlExportResult>;
  /** 보이는 펜 자유곡선을 ToonStudio bounded public-spec WILL v1 Annex B로 내보냅니다. */
  exportCurrentPageToWillV1?: () => Promise<StudioWillV1PageExportResult>;
  /**
   * 현재 페이지를 레이어를 나눈 PSD로 캡처 — Konva 스테이지에서 레이어를 하나씩
   * 래스터화해야 하므로(여러 번의 toCanvas) SVG와 달리 비동기다. StudioPage가 stage/요소/
   * 배율을 묶어 studio-psd-export.exportPagePsd 를 호출해 결과를 준다.
   */
  exportCurrentPageToPsd?: () => Promise<PsdExportResult>;
  /** 브라우저 Canvas가 직접 인코딩하지 못하는 공개 래스터 포맷을 Worker/코덱 경계로 출력한다. */
  exportCurrentPageToRasterInterchange?: (
    format: StudioRasterInterchangeFormat
  ) => Promise<StudioRasterEncoded>;
  /** 현재 편집 중인 서버 작품 ID. 기존 작품 게시 화면으로 연결할 때만 쓰며 권한 확인을 대신하지 않는다. */
  sourceWorkId?: string | null;
  /** SPA host가 제공하면 전체 새로고침 없이 게시 명령 센터로 이동한다. */
  onNavigateToPublish?: (href: string) => void;
  rightsAssets?: readonly PreflightAssetLicense[];
  onOpenRightsFix?: () => void;
  /** Additional delivery formats share this panel's selection, preflight, and capture lock. */
  renderPrimaryExport?: (context: StudioExportMenuPackageContext) => ReactNode; renderAdditionalExports?: (context: StudioExportMenuPackageContext) => ReactNode;
  externalCancellableBusy?: boolean; onRequestCloseAndReturn?: () => void; onWorkspaceAbortNotice?: (message: string) => void;
}

export function StudioExportMenuPanel({
  canvasWidth, canvasHeight, exportScale, exportFormat, exportTransparent, exportPresetId, watermark,
  isExporting: parentExporting, exportTitle, pageCount, activePageIndex = 0, pageLabels, exportDpi = 72,
  exportTrimWidthMm, exportTrimHeightMm, exportBleedMm, dialoguePages: documentPages = null, setExportScale,
  setExportFormat, setExportTransparent, setExportPresetId, setWatermark, onCopyToClipboard,
  onDownloadCurrentPage, capturePagesForPreset, capturePagesForIndices, exportPresetSlicesFromDocument,
  exportCurrentPageToSvg, exportCurrentPageToVectorPdf, exportCurrentPageToInkMl,
  exportCurrentPageToWillV1, exportCurrentPageToPsd, exportCurrentPageToRasterInterchange,
  sourceWorkId = null, onNavigateToPublish, rightsAssets, onOpenRightsFix, renderAdditionalExports, renderPrimaryExport,
  externalCancellableBusy = false, onRequestCloseAndReturn, onWorkspaceAbortNotice,
}: StudioExportMenuPanelProps) {
  const dialoguePages = useStudioExportedPages(documentPages);
  const activePreviewPage = dialoguePages?.[activePageIndex] ?? dialoguePages?.[0] ?? null;
  const rightsGate = useStudioExportRightsGate(documentPages, activePreviewPage, rightsAssets);
  const [panelDeliveryBusy, setPanelDeliveryBusy] = useState(false);
  const isExporting = parentExporting || panelDeliveryBusy;
  const cancelCtrl = useStudioExportCancelController({
    externalBusy: externalCancellableBusy || panelDeliveryBusy,
    onRequestCloseAndReturn,
    onWorkspaceAbortNotice,
  });
  // 규격 슬라이스 실행 상태 — 캡처·저장이 비동기라 패널 안에서 진행/결과를 안내한다.
  const [presetBusy, setPresetBusy] = useState(false);
  const [presetStatus, setPresetStatus] = useState<ExportRunStatus | null>(null);
  const [partialSliceResume, setPartialSliceResume] = useState<{
    readonly key: string;
    readonly scope: PresetExportScope;
    readonly completedIndices: readonly number[];
    readonly totalCount: number;
  } | null>(null);
  const resolvedPresetSlicesRef = useRef<StudioResolvedPresetSlices>({});
  const handleResolvedSlicesChange = useCallback((next: StudioResolvedPresetSlices) => {
    const sig = (v: StudioResolvedPresetSlices) =>
      `${(v.current ?? []).map((x) => `${x.y}:${x.height}`).join("|")}#${(v.all ?? []).map((x) => `${x.y}:${x.height}`).join("|")}`;
    const changed = sig(resolvedPresetSlicesRef.current) !== sig(next);
    resolvedPresetSlicesRef.current = next;
    if (changed) setPartialSliceResume(null);
  }, []);
  // PDF 내보내기 실행 상태 — 규격 슬라이스와 독립 실행이라 상태도 따로 안내한다.
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfStatus, setPdfStatus] = useState<ExportRunStatus | null>(null);
  const [vectorPdfBusy, setVectorPdfBusy] = useState(false);
  const [vectorPdfStatus, setVectorPdfStatus] = useState<ExportRunStatus | null>(null);
  // SVG(벡터) 내보내기 결과 안내 — 스킵/근사 집계를 사용자에게 고지한다.
  const [svgBusy, setSvgBusy] = useState(false);
  const [svgStatus, setSvgStatus] = useState<ExportRunStatus | null>(null);
  // PSD(레이어별) 내보내기 실행 상태 — 요소별 캡처가 여러 번 돌아 비동기라 진행/결과를 안내한다.
  const [psdBusy, setPsdBusy] = useState(false);
  const [psdStatus, setPsdStatus] = useState<ExportRunStatus | null>(null);
  const [openRasterFormat, setOpenRasterFormat] = useState<StudioRasterInterchangeFormat>("qoi");
  const [openRasterBusy, setOpenRasterBusy] = useState(false);
  const [openRasterStatus, setOpenRasterStatus] = useState<ExportRunStatus | null>(null);
  const [archiveBusy, setArchiveBusy] = useState<"cbz" | "inkml" | "ora" | "will" | null>(null);
  const [archiveStatus, setArchiveStatus] = useState<ExportRunStatus | null>(null);
  // 콘택트시트(다중 페이지 축소판을 인쇄용 한 장에 타일링) 실행 상태 — 다른 내보내기와 독립.
  const [contactColumns, setContactColumns] = useState<number>(DEFAULT_CONTACT_SHEET_COLUMNS);
  const [contactRows, setContactRows] = useState<number>(DEFAULT_CONTACT_SHEET_ROWS);
  const [contactPagePresetId, setContactPagePresetId] = useState<string>(CONTACT_SHEET_PAGE_PRESETS[0].id);
  const [contactShowLabels, setContactShowLabels] = useState(true);
  const [contactBusy, setContactBusy] = useState(false);
  const [contactStatus, setContactStatus] = useState<ExportRunStatus | null>(null);
  /** Inclusive 1-based page numbers for package range (user-facing). */
  const initialUrlSelection = typeof window !== "undefined" ? readInitialExportPageSelectionFromSearch(window.location.search, pageCount) : null;
  const [rangeFromPage, setRangeFromPage] = useState(initialUrlSelection?.rangeFromPage ?? 1);
  const [rangeToPage, setRangeToPage] = useState(initialUrlSelection?.rangeToPage ?? Math.max(1, pageCount));
  const [usePageSelection, setUsePageSelection] = useState(initialUrlSelection?.usePageSelection ?? false);
  const [pageSelection, setPageSelection] = useState(initialUrlSelection?.pageSelection ?? "");
  const [includeDialogueTxt, setIncludeDialogueTxt] = useState(false);
  const [packageStatus, setPackageStatus] = useState<ExportRunStatus | null>(null);
  const [publishHandoffBusy, setPublishHandoffBusy] = useState(false);
  const [publishHandoffStatus, setPublishHandoffStatus] = useState<ExportRunStatus | null>(null);
  const sheetTitleId = useId(), downloadRef = useRef<HTMLButtonElement>(null);
  /**
   * Editable print geometry for package preflight. Seeded from the surviving draft first —
   * this panel unmounts whenever the menu closes, and losing "인쇄 A4 300" on every close made
   * the geometry (and the resolution written into the file) silently fall back to 72 DPI.
   */
  const geometryDraft = readStudioExportGeometryDraft();
  const [geometryDpi, setGeometryDpi] = useState(geometryDraft?.dpi ?? exportDpi);
  const [geometryTrimW, setGeometryTrimW] = useState<number | null>(
    geometryDraft ? geometryDraft.trimWidthMm : exportTrimWidthMm ?? null
  );
  const [geometryTrimH, setGeometryTrimH] = useState<number | null>(
    geometryDraft ? geometryDraft.trimHeightMm : exportTrimHeightMm ?? null
  );
  const [geometryBleed, setGeometryBleed] = useState<number | null>(
    geometryDraft ? geometryDraft.bleedMm : exportBleedMm ?? null
  );
  const [geometryPresetId, setGeometryPresetId] = useState<StudioExportGeometryPresetId | null>(
    geometryDraft?.presetId ?? null
  );
  // 단행본 인쇄 스펙(PDF 전용) — 지오메트리와 달리 래스터 메타데이터가 아니라 인쇄용
  // 빌더(studio-pdf-print-export)의 실제 옵션이며, 초안으로 메뉴 개폐를 넘어 유지한다.
  const printSpecDraft = readStudioPdfPrintSpecDraft();
  const [pdfPrintSpec, setPdfPrintSpec] = useState<StudioPdfPrintSpecState>(
    printSpecDraft ?? DEFAULT_STUDIO_PDF_PRINT_SPEC
  );
  // 비활성이면 undefined — runPdfExport가 print 키 자체를 생략해 기본 경로를 그대로 탄다.
  const pdfPrintOptions = resolvePdfPrintOptions(pdfPrintSpec);
  // 단행본 조판(판형 프리셋) — 인쇄 스펙과 같은 초안 보존 관례. 둘 다 켜져 있으면
  // 단행본이 우선하고, 렌더러는 book+print 동시 지정을 throw로 막는다.
  const bookLayoutDraft = readStudioBookLayoutSpecDraft();
  const [bookLayoutSpec, setBookLayoutSpec] = useState<StudioBookLayoutSpecState>(
    bookLayoutDraft ?? DEFAULT_STUDIO_BOOK_LAYOUT_SPEC
  );
  const bookPrintRequest = resolveBookPrintRequest(bookLayoutSpec);
  // 페이지당 요소 수만큼 순차 캡처라 다른 내보내기보다 오래 걸린다 — 진행 중 패널이 닫히거나
  // 언마운트되면(다른 내보내기 형식으로 전환 등) 뒤늦게 도착한 결과가 상태를 덮어쓰지 않게 막는다.
  const mountedRef = useRef(true);
  useEffect(() => {
    // React StrictMode는 개발 환경에서 effect를 setup → cleanup → setup 순으로 재실행한다.
    // setup 때 다시 활성화하지 않으면 모든 비동기 내보내기 결과와 finally가 영구 폐기된다.
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const prevPageCountRef = useRef(Math.max(1, pageCount));
  useEffect(() => {
    const safeCount = Math.max(1, pageCount), prevCount = prevPageCountRef.current;
    prevPageCountRef.current = safeCount;
    setRangeFromPage((current) => Math.min(Math.max(1, current), safeCount));
    setRangeToPage((current) => (usePageSelection ? current : current === prevCount ? safeCount : Math.min(Math.max(1, current), safeCount)));
  }, [pageCount, usePageSelection]);
  const selectedPreset = exportPresetId ? EXPORT_PRESETS.find((preset) => preset.id === exportPresetId) : null;

  const packagePreflight = preflightStudioExportPackage({
    pageCount: Math.max(0, pageCount),
    pageRange: {
      fromIndex: Math.max(0, rangeFromPage - 1),
      toIndex: Math.max(0, rangeToPage - 1),
    },
    ...(usePageSelection ? { pageSelection } : {}),
    geometry: {
      widthPx: canvasWidth,
      heightPx: canvasHeight,
      dpi: geometryDpi,
      ...(geometryTrimW != null ? { trimWidthMm: geometryTrimW } : {}),
      ...(geometryTrimH != null ? { trimHeightMm: geometryTrimH } : {}),
      ...(geometryBleed != null ? { bleedMm: geometryBleed } : {}),
    },
    requireDialogueTxt: includeDialogueTxt,
    pagesForDialogue: documentPages ? studioDialoguePagesAsChosen(documentPages) : undefined,
    dialogueTitle: exportTitle,
    exportScale,
  });

  /**
   * 인쇄 지오메트리 계획 — 트림/도련은 픽셀에 굽지 않고(그림을 자르지 않기 위해) "지금 배율이
   * 실제로 몇 DPI인가"와 "목표 DPI에 닿으려면 무엇이 바뀌어야 하는가"만 계산한다.
   * 계획은 프리플라이트가 소유한다 — 여기서 다시 계산하면 표기와 차단 판정이 어긋날 수 있다.
   */
  const printPlan = packagePreflight.printPlan;
  /**
   * 해상도 오류는 지오메트리 섹션의 전용 알림(export-geometry-dpi-alert)이 이미 띄운다 —
   * 하단 차단 목록에서 한 번 더 반복하지 않는다.
   */
  const nonPrintDpiErrors = packagePreflight.errors.filter(
    (issue) => !issue.code.startsWith("PRINT_DPI_")
  );
  /**
   * 파일에 실제로 기록할 해상도 — 트림이 있으면 "출력 크기를 덮는 실측 DPI", 없으면 사용자가
   * 고른 DPI 그대로. UI 표기와 파일 바이트가 같은 값을 말하게 하는 단일 출처다.
   */
  const exportResolutionDpi = printPlan ? printPlan.currentDpi : geometryDpi;
  /**
   * 인쇄 출력 상자(트림+도련) — 이 값이 게시되면 파일에 박히는 DPI는 예측이 아니라 인코딩된
   * 픽셀에서 실측된다. 내보내기 픽셀 수는 편집기 줌(effectiveScale)에 따라 1px 달라질 수 있어
   * 순수 계산으로는 정확히 맞출 수 없기 때문이다.
   */
  const printBoxWidthMm = printPlan?.outputWidthMm ?? null;
  const printBoxHeightMm = printPlan?.outputHeightMm ?? null;

  useEffect(() => {
    // 언마운트(메뉴 닫힘)에서 지우지 않는다 — 툴바 다운로드는 이 패널이 닫힌 뒤에 눌린다.
    publishStudioExportResolutionDpi(exportResolutionDpi);
  }, [exportResolutionDpi]);

  useEffect(() => {
    publishStudioExportPrintBoxMm(
      printBoxWidthMm != null && printBoxHeightMm != null
        ? { widthMm: printBoxWidthMm, heightMm: printBoxHeightMm }
        : null
    );
  }, [printBoxWidthMm, printBoxHeightMm]);

  useEffect(() => {
    writeStudioExportGeometryDraft({
      dpi: geometryDpi,
      trimWidthMm: geometryTrimW,
      trimHeightMm: geometryTrimH,
      bleedMm: geometryBleed,
      presetId: geometryPresetId,
    });
  }, [geometryDpi, geometryTrimW, geometryTrimH, geometryBleed, geometryPresetId]);

  useEffect(() => {
    writeStudioPdfPrintSpecDraft(pdfPrintSpec);
  }, [pdfPrintSpec]);

  useEffect(() => {
    writeStudioBookLayoutSpecDraft(bookLayoutSpec);
  }, [bookLayoutSpec]);

  function applyGeometryPreset(id: StudioExportGeometryPresetId) {
    const preset = studioExportGeometryPreset(id);
    setGeometryPresetId(id);
    setGeometryDpi(preset.dpi);
    if (id === "webtoon72") {
      setGeometryTrimW(null);
      setGeometryTrimH(null);
      setGeometryBleed(null);
    } else {
      setGeometryTrimW(preset.trimWidthMm ?? null);
      setGeometryTrimH(preset.trimHeightMm ?? null);
      setGeometryBleed(preset.bleedMm ?? null);
    }
  }

  function clampGeometryNumber(
    value: number,
    range: { min: number; max: number }
  ): number {
    if (!Number.isFinite(value)) return range.min;
    return Math.min(range.max, Math.max(range.min, value));
  }

  function issueTone(issues: readonly StudioExportPackageIssue[]): ExportRunStatus["tone"] {
    if (issues.some((issue) => issue.severity === "error")) return "warn";
    if (issues.some((issue) => issue.severity === "warning")) return "warn";
    return "good";
  }

  /**
   * Multi-page capture for CBZ/PDF/preset/contact-sheet — honors package pageIndices.
   * Prefers capturePagesForIndices when the parent wired it; otherwise "all" (+ slice).
   */
  async function captureMultiPageExportCanvases(...purpose: [purpose?: "publish", onDraftDecision?: (decision: "include" | "exclude") => void]): Promise<{
    pages: HTMLCanvasElement[];
    indices: number[];
    rangeLabel: string;
  }> {
    if (!packagePreflight.canExport) {
      throw new Error(packagePreflight.errors[0]?.message ?? frozenStatusText("studio.frozenStatus.export.checkSettings", "내보내기 설정을 확인하세요."));
    }
    const plan = planMultiPageExportCapture({
      pageIndices: packagePreflight.pageIndices,
      pageCount,
      hasIndicesCapture: typeof capturePagesForIndices === "function",
    });
    if (plan.indices.length === 0) {
      const rangeError = packagePreflight.errors.find((issue) =>
        issue.code === "PAGE_RANGE_INVALID"
        || issue.code === "PAGE_RANGE_EMPTY"
        || issue.code === "PAGE_COUNT_INVALID"
      );
      throw new Error(
        rangeError?.message ?? frozenStatusText("studio.frozenStatus.export.noPagesInSelectedRange", "선택한 페이지 범위에 내보낼 페이지가 없어요.")
      );
    }
    const rangeLabel = formatStudioExportPageSelection(plan.indices);

    if (plan.mode === "indices" && capturePagesForIndices) {
      const pages = await capturePagesForIndices(plan.indices, ...purpose);
      assertStudioExportCaptureComplete(pages, plan.indices.length);
      return { pages, indices: plan.indices, rangeLabel };
    }

    const all = await capturePagesForPreset("all", ...purpose);
    // A missing page in an all-pages capture can shift every subsequent index. Reject the
    // complete capture before selecting, including missing pages outside the requested range.
    assertStudioExportCaptureComplete(all, pageCount);
    if (plan.mode === "all-then-slice") {
      const pages = plan.indices.map((index) => all[index]!);
      return { pages, indices: plan.indices, rangeLabel };
    }
    return { pages: all, indices: plan.indices, rangeLabel };
  }

  async function preparePublishingHandoff() {
    if (rightsGate.blocked || publishHandoffBusy || presetBusy || pdfBusy || vectorPdfBusy || svgBusy || psdBusy || openRasterBusy || archiveBusy !== null || contactBusy || isExporting) return;
    const ctrl = cancelCtrl.beginJob("게시 원고 준비");
    setPublishHandoffBusy(true);
    setPublishHandoffStatus({ tone: "info", text: frozenStatusText("studio.frozenStatus.export.handoffPreparing", "선택한 원고를 게시 화면용으로 준비하고 있어요...") });
    try {
      const prepared = await prepareStudioExportPublishHandoff({
        capture: captureMultiPageExportCanvases, title: exportTitle, sourceWorkId, pageLabels,
        isCurrent: () => !ctrl.signal.aborted && mountedRef.current,
      });
      if (!prepared) return;
      const { href, count, rangeLabel } = prepared;
      setPublishHandoffStatus({
        tone: "good",
        text: frozenStatusText("studio.frozenStatus.export.handoffReady", { count, range: rangeLabel }, "{count}페이지를 게시 명령 센터로 전달해요. ({range})"),
      });
      if (onNavigateToPublish) onNavigateToPublish(href);
      else window.location.assign(href);
    } catch (error) {
      if (!mountedRef.current) return;
      setPublishHandoffStatus({
        tone: "warn",
        text: isStudioExportAbortError(error)
          ? formatStudioExportInPanelAbortMessage(0, null)
          : error instanceof Error ? error.message : frozenStatusText("studio.frozenStatus.export.handoffFailed", "게시 화면으로 보낼 원고를 준비하지 못했어요."),
      });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setPublishHandoffBusy(false);
    }
  }

  async function exportDialogueTxtPackage() {
    const { canExport, errors, pageIndices, warnings } = packagePreflight;
    const pages = await askStudioDialoguePages(canExport ? documentPages ?? [] : [], pageIndices);
    if (!pages || !mountedRef.current) return;
    const file = planStudioExportDialogueTxt({ pages, title: exportTitle, pageIndices });
    if (!file) {
      const reason = errors[0]?.message ?? warnings[0]?.message;
      setPackageStatus({ tone: "warn", text: reason ?? frozenStatusText("studio.frozenStatus.export.dialogueTxtUnavailable", "대사 TXT를 내보낼 수 없어요.") });
      return;
    }
    downloadBlob(new Blob([file.text], { type: file.mimeType }), file.fileName);
    setPackageStatus({
      tone: issueTone(packagePreflight.issues),
      text: [
        frozenStatusText("studio.frozenStatus.export.dialogueTxtSaved", { count: file.cueCount, range: exportRangeLabel }, "대사 TXT {count}개 다운로드를 시작했어요. ({range})"),
        ...packagePreflight.warnings.map((issue) => issue.message),
      ].join(" "),
    });
  }

  async function runOpenRasterExport() {
    if (
      !exportCurrentPageToRasterInterchange || openRasterBusy || psdBusy || svgBusy || pdfBusy ||
      presetBusy || isExporting || contactBusy || (archiveBusy !== null || vectorPdfBusy)
    ) return;
    const ctrl = cancelCtrl.beginJob(`${openRasterFormat.toUpperCase()} 내보내기`);
    setOpenRasterBusy(true);
    setOpenRasterStatus({ tone: "info", text: frozenStatusText("studio.frozenStatus.export.rasterEncoding", { format: openRasterFormat.toUpperCase() }, "{format} 픽셀을 인코딩하는 중...") });
    try {
      const result = await exportCurrentPageToRasterInterchange(openRasterFormat);
      if (ctrl.signal.aborted || !mountedRef.current) return;
      const owned = new Uint8Array(result.bytes.byteLength);
      owned.set(result.bytes);
      const safeTitle = safeExportBaseName(exportTitle);
      downloadBlob(new Blob([owned.buffer], { type: result.mimeType }), `${safeTitle}${result.extension}`);
      setOpenRasterStatus({
        tone: result.lossy || result.warnings.length > 0 ? "warn" : "good",
        text: [frozenStatusText("studio.frozenStatus.export.rasterSaved", { format: openRasterFormat.toUpperCase() }, "{format} 파일 다운로드를 시작했어요."), ...result.warnings].join(" "),
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setOpenRasterStatus({
        tone: "warn",
        text: isStudioExportAbortError(error)
          ? formatStudioExportInPanelAbortMessage(0, null)
          : error instanceof Error ? error.message : frozenStatusText("studio.frozenStatus.export.rasterFailed", "공개 래스터 파일을 만들지 못했어요."),
      });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setOpenRasterBusy(false);
    }
  }

  async function runArchiveExport(kind: "cbz" | "ora") {
    if (
      (archiveBusy !== null || vectorPdfBusy) || openRasterBusy || psdBusy || svgBusy || pdfBusy || presetBusy ||
      isExporting || contactBusy
    ) return;
    const ctrl = cancelCtrl.beginJob(kind === "cbz" ? "CBZ 아카이브" : "ORA 패키지");
    setArchiveBusy(kind);
    setArchiveStatus({
      tone: "info",
      text: kind === "cbz"
        ? frozenStatusText("studio.frozenStatus.export.archiveCbzBusy", { range: exportRangeLabel }, "CBZ로 묶는 중… ({range})")
        : frozenStatusText("studio.frozenStatus.export.archiveOraBusy", "현재 페이지를 OpenRaster로 묶는 중…"),
    });
    try {
      let canvases: HTMLCanvasElement[];
      let rangeLabel = "현재 페이지";
      if (kind === "cbz") {
        const captured = await captureMultiPageExportCanvases();
        canvases = captured.pages;
        rangeLabel = captured.rangeLabel;
      } else {
        canvases = await capturePagesForPreset("current");
      }
      if (ctrl.signal.aborted || !mountedRef.current) return;
      if (canvases.length === 0) throw new Error(frozenStatusText("studio.frozenStatus.export.captureFailed", "내보낼 페이지를 캡처하지 못했어요."));
      const pngPages: Blob[] = [];
      for (let index = 0; index < canvases.length; index += 1) {
        if (ctrl.signal.aborted || !mountedRef.current) return;
        setArchiveStatus({
          tone: "info",
          text: frozenStatusText("studio.frozenStatus.export.archiveConverting", { current: index + 1, total: canvases.length, range: rangeLabel }, "{current}/{total}페이지를 무손실 PNG로 변환하는 중… ({range})"),
        });
        pngPages.push(await canvasToBlob(canvases[index]!, "image/png"));
      }
      if (ctrl.signal.aborted || !mountedRef.current) return;
      const safeTitle = safeExportBaseName(exportTitle);
      if (kind === "cbz") {
        const { buildStudioCbzBlob } = await import("../workspace/cbz-interchange");
        const result = await buildStudioCbzBlob(
          { pages: pngPages.map((image) => ({ image })), metadata: { title: exportTitle.trim() || safeTitle, count: pngPages.length, format: "Webtoon" } },
          { crc32ExecutionMode: "worker" },
        );
        if (ctrl.signal.aborted || !mountedRef.current) return;
        downloadBlob(result.blob, `${safeTitle}.cbz`);
        setArchiveStatus({
          tone: result.warnings.length > 0 ? "warn" : "good",
          text: [frozenStatusText("studio.frozenStatus.export.cbzSaved", { count: pngPages.length, range: rangeLabel }, "CBZ {count}페이지와 ComicInfo.xml 다운로드를 시작했어요. ({range})"), ...result.warnings.map((item) => resolveStudioCbzWarning(item))].join(" "),
        });
      } else {
        const { buildStudioOpenRasterBlob } = await import("../studio-openraster-interchange");
        const canvas = canvases[0]!, image = pngPages[0]!;
        const result = await buildStudioOpenRasterBlob(
          { width: canvas.width, height: canvas.height, name: exportTitle.trim() || safeTitle, layers: [{ name: "합성 페이지", png: image }], mergedImage: image, thumbnail: image },
          { crc32ExecutionMode: "worker" },
        );
        if (ctrl.signal.aborted || !mountedRef.current) return;
        downloadBlob(result.blob, `${safeTitle}.ora`);
        setArchiveStatus({
          tone: "warn",
          text: [frozenStatusText("studio.frozenStatus.export.oraSaved", "OpenRaster 다운로드를 시작했어요. 현재 메뉴 경로는 화면과 같은 합성 1레이어이며, 레이어를 나눠 옮기려면 PSD를 사용하세요."), ...result.warnings.map((item) => resolveStudioOpenRasterWarning(item))].join(" "),
        });
      }
    } catch (error) {
      if (!mountedRef.current) return;
      setArchiveStatus({
        tone: "warn",
        // A4 D4 (R12): cbz/ora 구조화 오류는 집계 해석 경계에서 문구로 바꾼다.
        text: isStudioExportAbortError(error) ? formatStudioExportInPanelAbortMessage(0, null) : resolveStudioInterchangeExportErrorMessage(error),
      });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setArchiveBusy(null);
    }
  }

  async function runInkMlExport() {
    if (
      !exportCurrentPageToInkMl || (archiveBusy !== null || vectorPdfBusy) || openRasterBusy || psdBusy || svgBusy ||
      pdfBusy || presetBusy || isExporting || contactBusy
    ) return;
    const ctrl = cancelCtrl.beginJob("InkML 내보내기");
    setArchiveBusy("inkml");
    setArchiveStatus({
      tone: "info",
      text: frozenStatusText("studio.frozenStatus.export.inkmlChecking", "자유곡선 채널과 InkML 왕복 적합성을 검사하는 중…"),
    });
    try {
      const result = await exportCurrentPageToInkMl();
      if (ctrl.signal.aborted || !mountedRef.current) return;
      downloadBlob(
        new Blob([result.xml], { type: `${result.mediaType};charset=utf-8` }),
        `${safeExportBaseName(exportTitle)}.inkml`,
      );
      setArchiveStatus({
        tone: result.skipped.length > 0 ? "warn" : "good",
        text: [
          frozenStatusText("studio.frozenStatus.export.inkmlSaved", { count: result.exportedStrokeIds.length }, "InkML {count}개 획을 검증해 다운로드를 시작했어요."),
          result.skipped.length > 0
            ? frozenStatusText("studio.frozenStatus.export.inkmlSkipped", { count: result.skipped.length }, "숨김·지우개·도형 {count}개는 의미 손실을 막기 위해 제외했어요.")
            : "",
        ].filter(Boolean).join(" "),
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setArchiveStatus({
        tone: "warn",
        text: isStudioExportAbortError(error) ? formatStudioExportInPanelAbortMessage(0, null) : error instanceof Error ? error.message : frozenStatusText("studio.frozenStatus.export.inkmlFailed", "InkML 파일을 만들지 못했어요."),
      });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setArchiveBusy(null);
    }
  }

  async function runWillV1Export() {
    if (
      !exportCurrentPageToWillV1 || (archiveBusy !== null || vectorPdfBusy) || openRasterBusy || psdBusy || svgBusy ||
      pdfBusy || presetBusy || isExporting || contactBusy
    ) return;
    const ctrl = cancelCtrl.beginJob("WILL v1 내보내기");
    setArchiveBusy("will");
    setArchiveStatus({
      tone: "info",
      text: frozenStatusText("studio.frozenStatus.export.willPackaging", "보이는 자유곡선을 bounded WILL v1 Annex B Worker로 패키징하는 중…"),
    });
    try {
      const result = await exportCurrentPageToWillV1();
      if (ctrl.signal.aborted || !mountedRef.current) return;
      const owned = Uint8Array.from(result.bytes);
      downloadBlob(
        new Blob([owned.buffer], { type: result.mediaType }),
        `${safeExportBaseName(exportTitle)}${result.extension}`,
      );
      const quantized = result.loss.items.reduce((total, item) => total + item.changedValues, 0);
      setArchiveStatus({
        tone: result.skipped.length > 0 || result.adaptations.length > 0 || quantized > 0 ? "warn" : "good",
        text: [
          frozenStatusText("studio.frozenStatus.export.willSaved", { count: result.exportedStrokeIds.length }, "WILL v1 {count}개 획 다운로드를 시작했어요."),
          result.skipped.length > 0
            ? frozenStatusText("studio.frozenStatus.export.willSkipped", { count: result.skipped.length }, "표현할 수 없는 {count}개 요소는 제외했어요.")
            : "",
          result.adaptations.length > 0 || quantized > 0
            ? frozenStatusText("studio.frozenStatus.export.willAdapted", { count: result.adaptations.length + quantized }, "bounded profile 변환 {count}건을 결과에 반영했어요.")
            : "",
          result.disclaimer,
        ].filter(Boolean).join(" "),
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setArchiveStatus({
        tone: "warn",
        text: isStudioExportAbortError(error) ? formatStudioExportInPanelAbortMessage(0, null) : error instanceof Error ? error.message : frozenStatusText("studio.frozenStatus.export.willFailed", "WILL v1 파일을 만들지 못했어요."),
      });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setArchiveBusy(null);
    }
  }
  const outW = Math.max(1, Math.round(canvasWidth * exportScale));
  const outH = Math.max(1, Math.round(canvasHeight * exportScale));
  const validation = selectedPreset
    ? validateExport({ width: outW, height: outH, format: exportFormat }, selectedPreset)
    : null;
  const maxH = selectedPreset?.maxImageHeight;
  const slices = maxH !== undefined && outH > maxH ? planStripSlices(outH, maxH) : null;
  const quality = exportQuality(exportFormat);
  const exportRangeCount = packagePreflight.pageIndices.length;
  const exportRangeLabel = formatStudioExportPageSelection(packagePreflight.pageIndices);
  const exportRangeIsPartial = exportRangeCount < Math.max(1, pageCount);

  // 선택 범위 페이지 캡처 → JPEG 인코드 → 미니멀 PDF 조립 → 한 파일 다운로드.
  async function runPdfExport() {
    if (pdfBusy || presetBusy || psdBusy || svgBusy || isExporting || contactBusy || (archiveBusy !== null || vectorPdfBusy)) return;
    const ctrl = cancelCtrl.beginJob("PDF 내보내기");
    setPdfBusy(true);
    const pendingRange = exportRangeLabel;
    setPdfStatus({
      tone: "info",
      text: pageCount > 1 ? frozenStatusText("studio.frozenStatus.export.capturingRange", { range: pendingRange }, "{range} 캡처 중…") : frozenStatusText("studio.frozenStatus.export.capturingPage", "페이지 캡처 중…"),
    });
    try {
      const captured = await captureMultiPageExportCanvases();
      if (ctrl.signal.aborted || !mountedRef.current) return;
      const result = await exportPagesToPdf({
        pages: captured.pages,
        title: exportTitle,
        watermark,
        signal: ctrl.signal,
        // 단행본 조판이 켜져 있으면 판형 경로가 우선한다(렌더러 동시 지정 가드와 정합).
        ...(bookPrintRequest ? { book: bookPrintRequest } : pdfPrintOptions ? { print: pdfPrintOptions } : {}),
        onProgress: (done, total) => {
          if (mountedRef.current && !ctrl.signal.aborted) {
            setPdfStatus({ tone: "info", text: frozenStatusText("studio.frozenStatus.export.pdfProgress", { done, total, range: captured.rangeLabel }, "{done}/{total}페이지 PDF 변환 중… ({range})") });
          }
        },
      });
      if (ctrl.signal.aborted || !mountedRef.current) return;
      setPdfStatus({
        tone: "good",
        text:
          `${pdfExportResultMessage(result)} (${captured.rangeLabel})` +
          (bookPrintRequest
            ? frozenStatusText("studio.frozenStatus.export.pdfBookApplied", { spec: describeBookLayoutSpec(bookLayoutSpec) }, " 단행본 조판 적용: {spec}.") +
              (result.bookWarnings && result.bookWarnings.length > 0
                ? frozenStatusText("studio.frozenStatus.export.pdfBookWarnings", { count: result.bookWarnings.length, message: result.bookWarnings[0]?.message ?? "" }, " 경고 {count}건: {message}")
                : "")
            : pdfPrintOptions
              ? frozenStatusText("studio.frozenStatus.export.pdfPrintApplied", { spec: describePdfPrintSpec(pdfPrintSpec) }, " 인쇄 스펙 적용: {spec}.")
              : ""),
      });
    } catch (err) {
      if (!mountedRef.current) return;
      setPdfStatus({
        tone: "warn",
        text: isStudioExportAbortError(err) ? formatStudioExportInPanelAbortMessage(0, null) : err instanceof Error ? err.message : frozenStatusText("studio.frozenStatus.export.pdfFailed", "PDF 내보내기에 실패했어요."),
      });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setPdfBusy(false);
    }
  }

  // 페이지 축소판 여러 장을 한 인쇄용 시트에 격자로 배치 → PDF 한 파일. PDF 바이트 조립은
  // exportPagesToPdf와 동일한 buildPdfFromJpegPages를 재사용(studio-pdf-contact-sheet 내부).
  async function runContactSheetExport() {
    if (contactBusy || pdfBusy || presetBusy || psdBusy || svgBusy || isExporting || (archiveBusy !== null || vectorPdfBusy)) return;
    const preset = CONTACT_SHEET_PAGE_PRESETS.find((p) => p.id === contactPagePresetId) ?? CONTACT_SHEET_PAGE_PRESETS[0];
    const ctrl = cancelCtrl.beginJob("콘택트시트 PDF");
    setContactBusy(true);
    const pendingRange = exportRangeLabel;
    setContactStatus({
      tone: "info",
      text: pageCount > 1 ? frozenStatusText("studio.frozenStatus.export.capturingRange", { range: pendingRange }, "{range} 캡처 중…") : frozenStatusText("studio.frozenStatus.export.capturingPage", "페이지 캡처 중…"),
    });
    try {
      const captured = await captureMultiPageExportCanvases();
      if (ctrl.signal.aborted || !mountedRef.current) return;
      const rangedLabels = captured.indices.map((index) => pageLabels[index] ?? String(index + 1));
      const result = await exportContactSheetPdf({
        pages: captured.pages, pageLabels: rangedLabels, columns: contactColumns, rows: contactRows,
        sheetWidth: preset.widthPx, sheetHeight: preset.heightPx, showLabels: contactShowLabels, title: exportTitle,
        download: (blob, filename) => {
          if (ctrl.signal.aborted || !mountedRef.current) throw new DOMException("콘택트시트 내보내기를 취소했어요.", "AbortError");
          downloadBlob(blob, filename);
        },
        onProgress: (done, total) => {
          if (mountedRef.current && !ctrl.signal.aborted) {
            setContactStatus({ tone: "info", text: frozenStatusText("studio.frozenStatus.export.contactProgress", { done, total, range: captured.rangeLabel }, "{done}/{total}장 합성 중… ({range})") });
          }
        },
      });
      if (ctrl.signal.aborted || !mountedRef.current) return;
      setContactStatus({ tone: "good", text: `${contactSheetResultMessage(result)} (${captured.rangeLabel})` });
    } catch (err) {
      if (!mountedRef.current) return;
      setContactStatus({
        tone: "warn",
        text: isStudioExportAbortError(err) ? formatStudioExportInPanelAbortMessage(0, null) : err instanceof Error ? err.message : frozenStatusText("studio.frozenStatus.export.contactFailed", "콘택트시트 내보내기에 실패했어요."),
      });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setContactBusy(false);
    }
  }

  // 현재 페이지 → 벡터 SVG 한 파일. 요소 직렬화는 StudioPage(exportCurrentPageToSvg)가 하고,
  // 여기선 Blob 다운로드 + 스킵/근사 고지만 담당한다.
  async function runVectorPdfExport() {
    if (
      !exportCurrentPageToVectorPdf || vectorPdfBusy || openRasterBusy || pdfBusy || presetBusy ||
      psdBusy || svgBusy || isExporting || contactBusy || (archiveBusy !== null || vectorPdfBusy)
    ) return;
    const ctrl = cancelCtrl.beginJob("벡터 PDF 내보내기");
    setVectorPdfBusy(true);
    setVectorPdfStatus({ tone: "info", text: frozenStatusText("studio.frozenStatus.export.vectorPreparing", "PDF 1.7 벡터 선화 출고를 준비하는 중…") });
    try {
      const result = await exportCurrentPageToVectorPdf();
      if (ctrl.signal.aborted || !mountedRef.current) return;
      const owned = new Uint8Array(result.bytes.byteLength);
      owned.set(result.bytes);
      downloadBlob(new Blob([owned.buffer], { type: "application/pdf" }), `${safeExportBaseName(exportTitle)}.vector.pdf`);
      setVectorPdfStatus({
        tone: result.skippedStrokeCount > 0 || result.warnings.length > 1 ? "warn" : "good",
        text: [frozenStatusText("studio.frozenStatus.export.vectorSaved", { count: result.vectorStrokeCount }, "벡터 선화 {count}개를 포함한 PDF 다운로드를 시작했어요."), ...result.warnings].join(" "),
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setVectorPdfStatus({ tone: "warn", text: isStudioExportAbortError(error) ? formatStudioExportInPanelAbortMessage(0, null) : resolveStudioPdfVectorErrorFromCause(error) ?? (error instanceof Error ? error.message : frozenStatusText("studio.frozenStatus.export.vectorFailed", "벡터 PDF를 만들지 못했어요.")) });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setVectorPdfBusy(false);
    }
  }

  async function runSvgExport() {
    if (
      !exportCurrentPageToSvg || svgBusy || psdBusy || pdfBusy || presetBusy || isExporting ||
      contactBusy || (archiveBusy !== null || vectorPdfBusy)
    ) return;
    const ctrl = cancelCtrl.beginJob("벡터 SVG 내보내기");
    setSvgBusy(true);
    setSvgStatus({ tone: "info", text: frozenStatusText("studio.frozenStatus.export.svgEnginePreparing", "벡터 내보내기 엔진을 준비하는 중…") });
    try {
      const [result, { SVG_EXPORT_MIME, svgExportFileName, svgExportResultMessage }] =
        await Promise.all([exportCurrentPageToSvg(), loadStudioSvgExportModule()]);
      if (ctrl.signal.aborted || !mountedRef.current) return;
      if (result.skipped.length > 0) {
        setSvgStatus({
          tone: "warn",
          text: frozenStatusText("studio.frozenStatus.export.svgAborted", { labels: [...new Set(result.skipped.map((item) => resolveSvgExportSkipLabel(item.label)))].join(" ") }, "외관이 달라지는 요소가 있어 벡터 SVG 저장을 중단했어요. {labels} 현재 원고의 질감·클리핑·혼합 결과를 유지하려면 외관 보존 SVG를 선택해 주세요."),
        });
        return;
      }
      downloadBlob(await blobWithProvenance(new Blob([result.svg], { type: SVG_EXPORT_MIME }), "svg"), svgExportFileName(exportTitle));
      setSvgStatus({ tone: result.skipped.length > 0 ? "warn" : "good", text: svgExportResultMessage(result) });
    } catch (err) {
      if (!mountedRef.current) return;
      setSvgStatus({ tone: "warn", text: isStudioExportAbortError(err) ? formatStudioExportInPanelAbortMessage(0, null) : err instanceof Error ? err.message : frozenStatusText("studio.frozenStatus.export.svgFailed", "SVG 내보내기에 실패했어요.") });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setSvgBusy(false);
    }
  }

  async function runAppearanceSvgExport() {
    if (
      svgBusy || psdBusy || pdfBusy || presetBusy || isExporting ||
      contactBusy || archiveBusy !== null || vectorPdfBusy
    ) return;
    const ctrl = cancelCtrl.beginJob("외관 보존 SVG 내보내기");
    setSvgBusy(true);
    setSvgStatus({ tone: "info", text: frozenStatusText("studio.frozenStatus.export.appearancePreparing", "질감과 클리핑을 보존하는 SVG를 준비하는 중…") });
    try {
      const [{ exportStudioAppearanceSvg }, canvases] = await Promise.all([
        import("./studio-svg-export-appearance"),
        capturePagesForPreset("current"),
      ]);
      if (ctrl.signal.aborted || !mountedRef.current) return;
      const canvas = canvases[0];
      if (!canvas || canvases.length !== 1) throw new Error(frozenStatusText("studio.frozenStatus.export.appearanceCaptureFailed", "외관 보존 SVG용 현재 페이지 캡처를 만들지 못했어요."));
      const result = await exportStudioAppearanceSvg(canvas, ctrl.signal);
      if (ctrl.signal.aborted || !mountedRef.current) return;
      downloadBlob(await blobWithProvenance(new Blob([result.svg], { type: "image/svg+xml;charset=utf-8" }), "svg"), `${safeExportBaseName(exportTitle)}.appearance.svg`);
      setSvgStatus({
        tone: "good",
        text: frozenStatusText("studio.frozenStatus.export.appearanceSaved", { width: result.pixelWidth, height: result.pixelHeight }, "외관 보존 SVG 다운로드를 시작했어요({width}×{height}px, 무손실 PNG 포함). 획과 글자는 벡터로 편집할 수 없어요."),
      });
    } catch (error) {
      if (!mountedRef.current) return;
      setSvgStatus({ tone: "warn", text: isStudioExportAbortError(error) ? formatStudioExportInPanelAbortMessage(0, null) : error instanceof Error ? error.message : frozenStatusText("studio.frozenStatus.export.appearanceFailed", "외관 보존 SVG를 만들지 못했어요.") });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setSvgBusy(false);
    }
  }

  // 현재 페이지 → 레이어를 나눈 PSD 한 파일. 캡처(stage.toCanvas 여러 번)는
  // StudioPage(exportCurrentPageToPsd)가 하고, 여기선 Blob 다운로드 + 스킵 고지만 담당한다.
  async function runPsdExport() {
    if (
      !exportCurrentPageToPsd || psdBusy || svgBusy || pdfBusy || presetBusy || isExporting ||
      contactBusy || (archiveBusy !== null || vectorPdfBusy)
    ) return;
    const ctrl = cancelCtrl.beginJob("PSD 내보내기");
    setPsdBusy(true);
    setPsdStatus({ tone: "info", text: frozenStatusText("studio.frozenStatus.export.psdCapturing", "레이어별로 캡처하는 중…") });
    try {
      const [result, { psdExportFileName, psdExportResultMessage }] = await Promise.all([
        exportCurrentPageToPsd(),
        loadStudioPsdExportModule(),
      ]);
      const status = await downloadStudioLayeredPsd(result, psdExportFileName(exportTitle), psdExportResultMessage(result), () => !ctrl.signal.aborted && mountedRef.current);
      if (status && mountedRef.current) setPsdStatus(status);
    } catch (err) {
      if (!mountedRef.current) return;
      setPsdStatus({ tone: "warn", text: isStudioExportAbortError(err) ? formatStudioExportInPanelAbortMessage(0, null) : resolveStudioPsdExportErrorFromCause(err) ?? (err instanceof Error ? err.message : frozenStatusText("studio.frozenStatus.export.psdFailed", "PSD 내보내기에 실패했어요.")) });
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setPsdBusy(false);
    }
  }

  const presetResumeSessionKey = (scope: PresetExportScope) => {
    const custom = scope === "all" ? resolvedPresetSlicesRef.current.all : resolvedPresetSlicesRef.current.current;
    const rangeToken = scope === "all" ? packagePreflight.pageIndices.join(",") : String(activePageIndex);
    const sliceToken = custom ? custom.map((s) => `${s.y}:${s.height}`).join("|") : "default";
    return `${scope}:${selectedPreset?.id ?? ""}:${exportFormat}:${exportScale}:${rangeToken}:${sliceToken}`;
  };

  // 규격 선택 → 캡처 → 리샘플·분할 → 순차 다운로드까지 한 번에 실행.
  // scope "all"은 패키지 페이지 범위를 존중(전체 문서가 아닌 선택 범위 가능).
  async function runPresetSliceExport(scope: PresetExportScope, mode: "fresh" | "resume" = "fresh") {
    if (!selectedPreset || rightsGate.blocked || presetBusy || pdfBusy || psdBusy || svgBusy || contactBusy || (archiveBusy !== null || vectorPdfBusy)) return;
    const sessionKey = presetResumeSessionKey(scope);
    const skipSliceIndices =
      mode === "resume" && partialSliceResume?.key === sessionKey
        ? new Set(partialSliceResume.completedIndices)
        : undefined;
    if (mode === "fresh") setPartialSliceResume(null);
    const customSlices = scope === "all" ? resolvedPresetSlicesRef.current.all : resolvedPresetSlicesRef.current.current;
    const plannedTotal = customSlices?.length ?? slices?.length ?? null;
    const ctrl = cancelCtrl.beginJob(`${selectedPreset.label} 분할 저장`, plannedTotal);
    let savedSoFar = skipSliceIndices?.size ?? 0;
    if (savedSoFar > 0) cancelCtrl.recordSavedFile(savedSoFar, plannedTotal);
    setPresetBusy(true);
    const pendingRange = exportRangeLabel;
    setPresetStatus({
      tone: "info",
      text: scope === "all" ? frozenStatusText("studio.frozenStatus.export.capturingRange", { range: pendingRange }, "{range} 캡처 중…") : frozenStatusText("studio.frozenStatus.export.capturingPage", "페이지 캡처 중…"),
    });
    try {
      let pages: HTMLCanvasElement[] = [];
      let rangeSuffix = "";
      let indices: readonly number[] | null = null;
      if (exportPresetSlicesFromDocument && scope === "all") {
        if (!packagePreflight.canExport) throw new Error(packagePreflight.errors[0]?.message ?? frozenStatusText("studio.frozenStatus.export.checkSettings", "내보내기 설정을 확인하세요."));
        indices = packagePreflight.pageIndices;
        if (indices.length === 0) throw new Error(frozenStatusText("studio.frozenStatus.export.noPagesInRange", "선택한 범위에 내보낼 페이지가 없어요."));
        rangeSuffix = ` (${formatStudioExportPageSelection(indices)})`;
      } else if (!exportPresetSlicesFromDocument && scope === "all") {
        const captured = await captureMultiPageExportCanvases();
        pages = captured.pages;
        rangeSuffix = ` (${captured.rangeLabel})`;
      } else if (!exportPresetSlicesFromDocument) {
        pages = await capturePagesForPreset("current");
      }
      if (ctrl.signal.aborted) {
        throw new PresetSliceExportCancelledError({ completedSliceIndices: [...(skipSliceIndices ?? [])], totalSliceCount: plannedTotal ?? 1 });
      }
      let latestTotal = plannedTotal;
      const options: Omit<PresetSliceExportOptions, "pages"> = {
        preset: selectedPreset, format: exportFormat, title: exportTitle, watermark,
        signal: ctrl.signal,
        ...(customSlices ? { customSlices } : {}),
        ...(skipSliceIndices ? { skipSliceIndices } : {}),
        onSliceSaved: () => {
          savedSoFar += 1;
          cancelCtrl.recordSavedFile(savedSoFar, latestTotal);
        },
        onProgress: (done, total) => {
          latestTotal = total;
          cancelCtrl.recordSavedFile(savedSoFar, total);
          if (mountedRef.current && !ctrl.signal.aborted) {
            setPresetStatus({ tone: "info", text: frozenStatusText("studio.frozenStatus.export.presetProgress", { done, total, suffix: rangeSuffix }, "{done}/{total}장 저장 중…{suffix}") });
          }
        },
      };
      const result = exportPresetSlicesFromDocument
        ? await exportPresetSlicesFromDocument(indices, options)
        : await exportPresetSlices({ ...options, pages });
      if (!mountedRef.current) return;
      setPartialSliceResume(null);
      setPresetStatus({
        tone: result.oversized > 0 ? "warn" : "good",
        text: `${presetExportResultMessage(result, selectedPreset)}${rangeSuffix}`,
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (err instanceof PresetSliceExportCancelledError) {
        if (err.completedSliceIndices.length > 0) {
          setPartialSliceResume({ key: sessionKey, scope, completedIndices: err.completedSliceIndices, totalCount: err.totalSliceCount });
        }
        setPresetStatus({ tone: "warn", text: formatStudioExportInPanelAbortMessage(err.completedSliceIndices.length, err.totalSliceCount) });
      } else if (isStudioExportAbortError(err)) {
        setPresetStatus({ tone: "warn", text: formatStudioExportInPanelAbortMessage(savedSoFar, plannedTotal) });
      } else if (err instanceof PresetSlicePartialExportError) {
        setPartialSliceResume({ key: sessionKey, scope, completedIndices: err.completedSliceIndices, totalCount: err.totalSliceCount });
        const remaining = err.totalSliceCount - err.completedSliceIndices.length;
        setPresetStatus({
          tone: "warn",
          text: frozenStatusText("studio.frozenStatus.export.presetPartialResume", { saved: err.completedSliceIndices.length, remaining, reason: err.message }, "성공한 {saved}장은 유지했어요. 아래 이어서 저장으로 실패·미완료 {remaining}장만 중복 없이 저장할 수 있어요. ({reason})"),
        });
      } else {
        setPresetStatus({ tone: "warn", text: err instanceof Error ? err.message : frozenStatusText("studio.frozenStatus.export.presetFailed", "규격 내보내기에 실패했어요.") });
      }
    } finally {
      cancelCtrl.finishJob(ctrl);
      if (mountedRef.current) setPresetBusy(false);
    }
  }

  const canExportNow = packagePreflight.canExport && !rightsGate.blocked;
  const includeDialogueTxtInPackage = Boolean(includeDialogueTxt && dialoguePages && canExportNow && packagePreflight.dialogueTxt);
  const packageContext: StudioExportMenuPackageContext = {
    pageIndices: packagePreflight.pageIndices, canExport: canExportNow,
    busy: isExporting || publishHandoffBusy || presetBusy || pdfBusy || svgBusy || psdBusy || openRasterBusy || contactBusy || archiveBusy !== null || vectorPdfBusy,
    rangeLabel: exportRangeLabel, cancelSignal: cancelCtrl.externalCancelSignal,
    includeDialogueTxt: includeDialogueTxtInPackage,
    resolveDialogueTxt: createStudioPackageDialogueTxtResolver({
      enabled: includeDialogueTxtInPackage,
      documentPages,
      exportTitle,
      pageIndices: packagePreflight.pageIndices,
    }),
    capturePages: () => captureMultiPageExportCanvases(),
  };

  const rangeNeedsAttention = Boolean(initialUrlSelection?.usePageSelection) || (!packagePreflight.canExport && nonPrintDpiErrors.length > 0);
  // Always fixed (never absolute): menubar uses overflow-x-auto which clips absolute
  // children to the chrome row — File → 내보내기 then looked like a dead click.
  return (
    <div data-studio-export-menu-panel="true" className="fixed inset-x-2 top-2 z-[100] max-h-[calc(100dvh-1rem)] max-w-[calc(100vw-1rem)] w-auto overflow-y-auto overscroll-contain rounded-xl border border-line bg-panel p-3 pb-4 shadow-2xl sm:inset-x-auto sm:right-3 sm:top-12 sm:max-h-[calc(100dvh-4.5rem)] sm:w-80">
      <StudioExportSheetHeader titleId={sheetTitleId} onClose={onRequestCloseAndReturn} />
      <StudioExportInFlightCancelBar
        activeJob={cancelCtrl.activeJob} externalBusy={externalCancellableBusy} cancelledSummary={cancelCtrl.cancelledSummary}
        canReturnToWorkspace={typeof onRequestCloseAndReturn === "function"} onCancel={() => { cancelCtrl.cancelActiveExport({ returnToWorkspace: false }); }}
        onCancelAndReturn={() => { cancelCtrl.cancelActiveExport({ returnToWorkspace: true }); }} onReturnToWorkspace={onRequestCloseAndReturn} onDismissCancelled={cancelCtrl.dismissCancelledSummary}
      />
      <StudioExportBasicOptions
        canvasWidth={canvasWidth} canvasHeight={canvasHeight} exportScale={exportScale} exportFormat={exportFormat} exportTransparent={exportTransparent}
        watermark={watermark} isExporting={isExporting} busy={packageContext.busy} activePage={activePreviewPage} documentPages={documentPages}
        headingId={sheetTitleId} downloadRef={downloadRef} quality={quality} exportPresetId={exportPresetId} geometryPresetId={geometryPresetId} geometryDpi={geometryDpi}
        sourceWorkId={sourceWorkId} rightsAssets={rightsAssets} rightsBlocked={rightsGate.blocked} onApplyGeometryPreset={applyGeometryPreset} onNavigateToPublish={onNavigateToPublish} onOpenRightsFix={onOpenRightsFix}
        onExportPsd={exportCurrentPageToPsd ? () => void runPsdExport() : undefined} onRunWebtoonSlice={selectedPreset ? () => void runPresetSliceExport(pageCount > 1 ? "all" : "current", "fresh") : undefined}
        {...{ setExportScale, setExportFormat, setExportTransparent, setExportPresetId, setWatermark, onCopyToClipboard }}
        moreOpen={rangeNeedsAttention} changedSettings={[usePageSelection || exportRangeIsPartial, exportPresetId !== null, geometryPresetId !== null, pdfPrintSpec.enabled, bookLayoutSpec.enabled, includeDialogueTxt]}
        front={pageCount > 1 ? renderPrimaryExport?.(packageContext) : undefined}
      >
        {pageCount > 1 ? null : renderPrimaryExport?.(packageContext)}
        <StudioPanelDeliverySection context={packageContext} pages={dialoguePages} documentPages={documentPages} title={exportTitle} width={canvasWidth}
          watermark={watermark} transparent={exportTransparent} onBusyChange={setPanelDeliveryBusy} />
      <StudioExportLayoutVisualStrip exportFormat={exportFormat} exportPresetId={exportPresetId} pageCount={Math.max(1, pageCount)} />

      <StudioExportSection id="range" title={exportMenuText("range")} description={exportMenuText("rangeHelp", { range: exportRangeLabel })}
        defaultOpen={rangeNeedsAttention}>
      <div data-studio-export-package-preflight="true" className="mb-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="block text-xs font-semibold text-fg-2">{bi("페이지 범위 · 사전검사", "Page range check")}</span>
          <span className="tabular-nums text-xs text-fg-3">
            {bi("선택", "Selected")} {exportRangeCount}P · {packagePreflight.canExport ? bi("통과", "Ready") : bi("차단", "Blocked")}
          </span>
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label={bi("범위 빠른 선택", "Quick range")}>
          <button
            type="button"
            onClick={() => {
              setRangeFromPage(1);
              setRangeToPage(Math.max(1, pageCount));
              setUsePageSelection(false);
            }}
            className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised"
          >
            {bi("전체", "All")}
          </button>
          <button
            type="button"
            onClick={() => {
              setRangeFromPage(1);
              setRangeToPage(1);
              setUsePageSelection(false);
            }}
            className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised"
          >
            {bi("1페이지만", "Page 1 only")}
          </button>
          {pageCount > 1 ? (
            <button
              type="button"
              onClick={() => {
                setRangeFromPage(pageCount);
                setRangeToPage(pageCount);
                setUsePageSelection(false);
              }}
              className="min-h-11 min-w-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 hover:bg-raised"
            >
              {bi("마지막", "Last")}
            </button>
          ) : null}
          <button
            type="button"
            aria-pressed={usePageSelection}
            onClick={() => {
              if (!usePageSelection && !pageSelection) {
                setPageSelection(rangeFromPage === rangeToPage
                  ? String(rangeFromPage)
                  : `${rangeFromPage}–${rangeToPage}`);
              }
              setUsePageSelection((current) => !current);
            }}
            className={cx(
              "min-h-11 min-w-11 rounded-lg border px-2 text-xs font-semibold",
              usePageSelection
                ? "border-accent bg-accent-soft text-fg"
                : "border-line bg-card text-fg-2 hover:bg-raised"
            )}
          >
            {bi("직접 지정", "Custom")}
          </button>
          {!usePageSelection && rangeFromPage > rangeToPage ? (
            <button
              type="button"
              onClick={() => {
                setRangeFromPage(rangeToPage);
                setRangeToPage(rangeFromPage);
              }}
              className="min-h-11 rounded-lg border border-warn/50 bg-warn/10 px-2 text-xs font-semibold text-warn hover:bg-warn/15"
            >
              {bi("시작·끝 맞바꾸기", "Swap start and end")}
            </button>
          ) : null}
        </div>
        {usePageSelection ? (
          <label className="block text-xs font-medium text-fg-3">
            {bi("내보낼 페이지", "Pages to export")}
            <input
              type="text"
              value={pageSelection}
              onChange={(event) => setPageSelection(event.target.value)}
              maxLength={STUDIO_EXPORT_PAGE_SELECTION_MAX_LENGTH}
              placeholder={bi("예: 1, 3–5, 8", "e.g. 1, 3–5, 8")}
              aria-label={bi("내보내기 페이지 직접 지정", "Custom pages to export")}
              aria-describedby="studio-export-page-selection-help"
              aria-invalid={packagePreflight.errors.some((issue) => issue.code.startsWith("PAGE_"))}
              className="mt-0.5 h-11 w-full rounded-lg border border-line bg-card px-2 text-base sm:text-xs text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
            />
            <span id="studio-export-page-selection-help" className="mt-1 block leading-snug">
              {bi("쉼표로 페이지를 고르고, 3–5처럼 범위를 함께 입력하세요. 중복을 빼고 원고 순서로 저장해요.", "Separate pages with commas and use ranges like 3–5. Duplicates are removed and pages keep manuscript order.")}
            </span>
          </label>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            <label className="text-xs font-medium text-fg-3">
              {bi("시작", "Start")} (1–{Math.max(1, pageCount)})
              <input
                type="number"
                min={1}
                max={Math.max(1, pageCount)}
                value={rangeFromPage}
                onChange={(event) => {
                  const next = Number(event.target.value) || 1;
                  setRangeFromPage(Math.min(Math.max(1, next), Math.max(1, pageCount)));
                }}
                className="mt-0.5 h-11 w-full rounded-lg border border-line bg-card px-2 text-base sm:text-xs text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                aria-label={bi("내보내기 시작 페이지", "First page to export")}
              />
            </label>
            <label className="text-xs font-medium text-fg-3">
              {bi("끝", "End")} (1–{Math.max(1, pageCount)})
              <input
                type="number"
                min={1}
                max={Math.max(1, pageCount)}
                value={rangeToPage}
                onChange={(event) => {
                  const next = Number(event.target.value) || 1;
                  setRangeToPage(Math.min(Math.max(1, next), Math.max(1, pageCount)));
                }}
                className="mt-0.5 h-11 w-full rounded-lg border border-line bg-card px-2 text-base sm:text-xs text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                aria-label={bi("내보내기 끝 페이지", "Last page to export")}
              />
            </label>
          </div>
        )}
        <p className="text-xs leading-snug text-fg-2" aria-live="polite">
          {exportRangeLabel} · {exportRangeCount}P
        </p>
        {!packagePreflight.canExport && nonPrintDpiErrors.length > 0 ? (
          <div role="alert" className="space-y-0.5 rounded-md bg-warn/10 px-2 py-1.5">
            {nonPrintDpiErrors.map((issue) => (
              <p key={issue.code} className="text-xs leading-snug text-warn">
                {issue.message}
              </p>
            ))}
          </div>
        ) : !packagePreflight.canExport ? null : packagePreflight.warnings[0] ? (
          <p role="status" className="rounded-md bg-raised/50 px-2 py-1.5 text-xs leading-snug text-fg-2">
            {packagePreflight.warnings[0].message}
          </p>
        ) : (
          <p role="status" className="rounded-md bg-good/10 px-2 py-1.5 text-xs leading-snug text-good">
            {packagePreflight.pageIndices.length}{bi("페이지 범위가 유효해요", " pages ready to export")}
            {packagePreflight.dialogueTxt
              ? ` · ${bi("대사", "Dialogue")} ${packagePreflight.dialogueTxt.cueCount}`
              : ""}
            .
          </p>
        )}
      </div>
      </StudioExportSection>
      <StudioExportSection id="print" title={exportMenuText("print")} description={exportMenuText("printHelp")}
        defaultOpen={Boolean(printPlan?.issue || pdfPrintOptions || bookPrintRequest)}>
        <div className="space-y-1.5 border-t border-line/50 pt-1.5">
          <span className="block text-xs font-semibold text-fg-2">인쇄 지오메트리</span>
          <div className="flex flex-wrap gap-1" role="group" aria-label="지오메트리 프리셋">
            {(
              [
                { id: "webtoon72" as const, label: "화면 72", testId: "export-geometry-preset-webtoon72" },
                { id: "print300-b6" as const, label: "인쇄 B6 300", testId: "export-geometry-preset-print300-b6" },
                { id: "print300-a4" as const, label: "인쇄 A4 300", testId: "export-geometry-preset-print300-a4" },
              ] as const
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                data-testid={preset.testId}
                onClick={() => { setExportPresetId(null); applyGeometryPreset(preset.id); }}
                aria-pressed={geometryPresetId === preset.id}
                className={cx(
                  "min-h-11 min-w-11 rounded-lg border px-2 text-xs font-semibold transition-colors",
                  geometryPresetId === preset.id
                    ? "border-accent bg-accent-soft text-fg"
                    : "border-line bg-card text-fg-2 hover:bg-raised"
                )}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="text-xs font-medium text-fg-3">
              DPI ({STUDIO_EXPORT_DPI_RANGE.min}–{STUDIO_EXPORT_DPI_RANGE.max})
              <input
                type="number"
                data-testid="export-geometry-dpi"
                min={STUDIO_EXPORT_DPI_RANGE.min}
                max={STUDIO_EXPORT_DPI_RANGE.max}
                step={1}
                value={geometryDpi}
                onChange={(event) => {
                  setExportPresetId(null); setGeometryPresetId(null);
                  setGeometryDpi(clampGeometryNumber(Number(event.target.value), STUDIO_EXPORT_DPI_RANGE));
                }}
                className="mt-0.5 h-11 w-full rounded-lg border border-line bg-card px-2 text-base sm:text-xs text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                aria-label="내보내기 해상도 DPI"
              />
            </label>
            <label className="text-xs font-medium text-fg-3">
              도련 (mm)
              <input
                type="number"
                data-testid="export-geometry-bleed"
                min={STUDIO_EXPORT_BLEED_MM_RANGE.min}
                max={STUDIO_EXPORT_BLEED_MM_RANGE.max}
                step={0.5}
                value={geometryBleed ?? ""}
                placeholder="없음"
                onChange={(event) => {
                  setGeometryPresetId(null);
                  const raw = event.target.value;
                  if (raw === "") {
                    setGeometryBleed(null);
                    return;
                  }
                  setGeometryBleed(
                    clampGeometryNumber(Number(raw), STUDIO_EXPORT_BLEED_MM_RANGE)
                  );
                }}
                className="mt-0.5 h-11 w-full rounded-lg border border-line bg-card px-2 text-base sm:text-xs text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                aria-label="도련 블리드 밀리미터"
              />
            </label>
            <label className="text-xs font-medium text-fg-3">
              트림 폭 (mm)
              <input
                type="number"
                data-testid="export-geometry-trim-w"
                min={STUDIO_EXPORT_TRIM_MM_RANGE.min}
                max={STUDIO_EXPORT_TRIM_MM_RANGE.max}
                step={0.1}
                value={geometryTrimW ?? ""}
                placeholder="없음"
                onChange={(event) => {
                  setGeometryPresetId(null);
                  const raw = event.target.value;
                  if (raw === "") {
                    setGeometryTrimW(null);
                    return;
                  }
                  setGeometryTrimW(
                    clampGeometryNumber(Number(raw), STUDIO_EXPORT_TRIM_MM_RANGE)
                  );
                }}
                className="mt-0.5 h-11 w-full rounded-lg border border-line bg-card px-2 text-base sm:text-xs text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                aria-label="재단 트림 폭 밀리미터"
              />
            </label>
            <label className="text-xs font-medium text-fg-3">
              트림 높이 (mm)
              <input
                type="number"
                data-testid="export-geometry-trim-h"
                min={STUDIO_EXPORT_TRIM_MM_RANGE.min}
                max={STUDIO_EXPORT_TRIM_MM_RANGE.max}
                step={0.1}
                value={geometryTrimH ?? ""}
                placeholder="없음"
                onChange={(event) => {
                  setGeometryPresetId(null);
                  const raw = event.target.value;
                  if (raw === "") {
                    setGeometryTrimH(null);
                    return;
                  }
                  setGeometryTrimH(
                    clampGeometryNumber(Number(raw), STUDIO_EXPORT_TRIM_MM_RANGE)
                  );
                }}
                className="mt-0.5 h-11 w-full rounded-lg border border-line bg-card px-2 text-base sm:text-xs text-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                aria-label="재단 트림 높이 밀리미터"
              />
            </label>
          </div>
          <p className="text-xs leading-snug text-fg-3">
            목표 DPI {geometryDpi}
            {geometryTrimW != null && geometryTrimH != null
              ? ` · 트림 ${geometryTrimW}×${geometryTrimH}mm`
              : " · 웹툰 화면용(트림 없음)"}
            {geometryBleed != null ? ` · 도련 ${geometryBleed}mm` : ""}
            {packagePreflight.outputSizeMm
              ? ` · 출력 ${packagePreflight.outputSizeMm.width}×${packagePreflight.outputSizeMm.height}mm`
              : ""}
          </p>
          <p data-testid="export-geometry-actual" className="text-xs leading-snug text-fg-2">
            {printPlan
              ? `실제 저장: ${exportScaleLabel(exportScale)} → 약 ${printPlan.currentWidthPx}×${printPlan.currentHeightPx}px `
                + `· 약 ${Math.round(printPlan.currentDpi)}DPI 기록`
              : `실제 저장: ${exportScaleLabel(exportScale)} → ${outW}×${outH}px `
                + `· ${Math.round(geometryDpi)}DPI 기록`}
          </p>
          <p className="text-xs leading-snug text-fg-3">
            트림과 도련은 픽셀에 적용하지 않아요. 캔버스 비율을 유지해 그림을 자르지 않고, 출력
            크기에 맞춘 해상도만 PNG(pHYs), JPG(JFIF), PSD에 기록해요. WebP와 QOI는 규격상 해상도
            태그를 담지 못해요. 위 픽셀과 DPI는 예상치라 화면 배율에 따라 1px 차이가 날 수
            있고, 파일에는 저장된 실제 픽셀에서 잰 DPI가 기록돼요.
            {printPlan && (printPlan.overflowWidthMm > 0.5 || printPlan.overflowHeightMm > 0.5)
              ? ` 캔버스 비율이 출력 비율과 달라 인쇄 시 ${
                  printPlan.overflowHeightMm >= printPlan.overflowWidthMm ? "세로" : "가로"
                }가 ${Math.round(Math.max(printPlan.overflowWidthMm, printPlan.overflowHeightMm))}mm 넘쳐요(재단 영역 밖).`
              : ""}
          </p>
          {printPlan?.issue ? (
            <p
              role="alert"
              data-testid="export-geometry-dpi-alert"
              className="rounded-md bg-warn/10 px-2 py-1.5 text-xs leading-snug text-warn"
            >
              {printPlan.issue.message}
            </p>
          ) : null}
          {printPlan ? (
            <button
              type="button"
              data-testid="export-geometry-recommend-scale"
              onClick={() => {
                setExportScale(printPlan.recommendedScale);
                setExportPresetId(null);
              }}
              className="flex min-h-11 w-full items-center justify-center rounded-lg border border-line bg-card text-xs font-semibold text-fg-2 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              title={
                printPlan.reachable
                  ? `${printPlan.recommendedScale}×(${printPlan.recommendedWidthPx}×${printPlan.recommendedHeightPx}px)에서 목표 ${Math.round(printPlan.targetDpi)}DPI를 채워요`
                  : `안전 배율 상한 ${printPlan.maxSafeScale}×에서 낼 수 있는 최대 해상도(${Math.round(printPlan.recommendedDpi)}DPI)를 적용해요`
              }
            >
              배율 권장 {printPlan.recommendedScale}× · {Math.round(printPlan.recommendedDpi)}DPI
            </button>
          ) : null}
        </div>
      {/* 단행본 인쇄 스펙 — 켤 때만 PDF가 인쇄용 빌더(도련·재단 마크·CMYK·중철 스프레드)를 탄다. */}
      <StudioExportPrintSpecSection pdfPrintSpec={pdfPrintSpec} setPdfPrintSpec={setPdfPrintSpec} />

      {/* 단행본 조판 — 판형을 고르면 재단·도련·안전 박스가 판형 기준인 인쇄용 PDF를 만든다. */}
      <StudioExportBookLayoutSection
        bookLayoutSpec={bookLayoutSpec}
        setBookLayoutSpec={setBookLayoutSpec}
        sourceWorkId={sourceWorkId}
      />

      <StudioExportEpubAndShieldHost
        title={exportTitle}
        pageCount={pageCount}
        disabled={!packagePreflight.canExport || isExporting || pdfBusy || presetBusy}
        capturePages={() => capturePagesForPreset("all")}
        setPdfPrintSpec={setPdfPrintSpec}
      />

      {/* 선택 범위 페이지 → PDF 한 파일 — JPG(품질 92%)로 담는 규격 무관 백업·제출·공유용. */}
      <button
        type="button"
        onClick={() => void runPdfExport()}
        disabled={!packagePreflight.canExport || openRasterBusy || pdfBusy || presetBusy || psdBusy || svgBusy || isExporting || contactBusy || (archiveBusy !== null || vectorPdfBusy)}
        className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card min-h-11 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
        title={resolveJosa`${exportRangeLabel}(${exportRangeCount}장)을(를) JPG로 담은 PDF 한 파일로 저장`}
      >
        <FileText size={13} />{" "}
        {exportRangeIsPartial
          ? `PDF (${exportRangeLabel} · ${exportRangeCount}장)`
          : `PDF (전체 ${pageCount}페이지)`}
      </button>
      <p
        aria-live="polite"
        className={cx(
          pdfStatus ? "mt-1.5 rounded-md border px-2 py-1 text-xs leading-snug" : "sr-only",
          pdfStatus?.tone === "info" && "border-line bg-card text-fg-3",
          pdfStatus?.tone === "good" && "border-good/40 bg-good/10 text-good",
          pdfStatus?.tone === "warn" && "border-warn/40 bg-warn/10 text-warn"
        )}
      >
        {pdfStatus?.text}
      </p>

      {exportCurrentPageToVectorPdf ? (
        <button
          type="button"
          onClick={() => void runVectorPdfExport()}
          disabled={vectorPdfBusy || isExporting}
          className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-accent/35 bg-accent-soft/20 min-h-11 py-1.5 text-xs font-semibold text-fg-2 disabled:opacity-50"
          title="현재 화면을 보존하고 지원되는 펜 선화를 PDF 벡터 패스로 함께 기록"
        >
          <FileText size={13} aria-hidden /> PDF 1.7 · 벡터 선화
        </button>
      ) : null}
      {vectorPdfStatus ? (
        <p aria-live="polite" className="mt-1.5 rounded-md border border-line px-2 py-1 text-xs leading-snug text-fg-3">
          {vectorPdfStatus.text}
        </p>
      ) : null}

      <StudioContactSheetPanel
        columns={contactColumns}
        rows={contactRows}
        pagePresetId={contactPagePresetId}
        showLabels={contactShowLabels}
        pageCount={exportRangeCount}
        busy={contactBusy}
        disabled={!packagePreflight.canExport || openRasterBusy || pdfBusy || presetBusy || psdBusy || svgBusy || isExporting || (archiveBusy !== null || vectorPdfBusy)}
        status={contactStatus}
        setColumns={setContactColumns}
        setRows={setContactRows}
        setPagePresetId={setContactPagePresetId}
        setShowLabels={setContactShowLabels}
        onExport={() => void runContactSheetExport()}
      />

      </StudioExportSection>
      <StudioExportSection id="exchange" title={exportMenuText("exchange")} description={exportMenuText("exchangeHelp")}>
      <StudioExportProvenanceOptions canvasWidth={canvasWidth} canvasHeight={canvasHeight} outputWidth={outW} outputHeight={outH} exportTitle={exportTitle} />
      {exportCurrentPageToRasterInterchange && (
        <StudioExportOpenRasterSection
          openRasterFormat={openRasterFormat}
          setOpenRasterFormat={setOpenRasterFormat}
          openRasterBusy={openRasterBusy}
          isExporting={isExporting}
          disabled={
            openRasterBusy || pdfBusy || presetBusy || psdBusy || svgBusy || isExporting || contactBusy ||
            (archiveBusy !== null || vectorPdfBusy)
          }
          openRasterStatus={openRasterStatus}
          onExport={() => void runOpenRasterExport()}
        />
      )}

      <section className="mt-3 border-t border-line/60 pt-3" aria-label={bi("문서 교환 포맷", "Document exchange formats")}>
        <div className="mb-1.5 flex items-center gap-1.5">
          <Layers size={14} className="text-accent" aria-hidden />
          <span className="text-xs font-semibold text-fg-2">{bi("문서·만화 교환", "Comic and document exchange")}</span>
        </div>
        <div
          className={cx(
            "grid gap-1.5",
            exportCurrentPageToWillV1
              ? "grid-cols-2"
              : exportCurrentPageToInkMl
                ? "grid-cols-3"
                : "grid-cols-2",
          )}
        >
          <button
            type="button"
            onClick={() => void runArchiveExport("cbz")}
            disabled={
              !packagePreflight.canExport ||
              (archiveBusy !== null || vectorPdfBusy) || openRasterBusy || pdfBusy || presetBusy || psdBusy || svgBusy ||
              isExporting || contactBusy
            }
            className="flex min-h-11 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            title={bi(resolveJosa`${exportRangeLabel}(${exportRangeCount}장)을(를) ComicInfo.xml 메타데이터와 함께 CBZ로 저장`, `Save ${exportRangeLabel} (${exportRangeCount}) as CBZ with ComicInfo.xml`)}
          >
            <FileImage size={13} aria-hidden />
            {archiveBusy === "cbz" ? frozenStatusText("studio.frozenStatus.export.cbzBusyButton", "CBZ 생성 중") : `CBZ · ${exportRangeCount}P`}
          </button>
          <button
            type="button"
            onClick={() => void runArchiveExport("ora")}
            disabled={
              (archiveBusy !== null || vectorPdfBusy) || openRasterBusy || pdfBusy || presetBusy || psdBusy || svgBusy ||
              isExporting || contactBusy
            }
            className="flex min-h-11 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            title={bi("현재 페이지를 OpenRaster 합성 1레이어 파일로 저장", "Save the current page as a one-layer OpenRaster file")}
          >
            <Layers size={13} aria-hidden />
            {archiveBusy === "ora" ? frozenStatusText("studio.frozenStatus.export.oraBusyButton", "ORA 중") : "ORA"}
          </button>
          {exportCurrentPageToInkMl && (
            <button
              type="button"
              onClick={() => void runInkMlExport()}
              disabled={
                (archiveBusy !== null || vectorPdfBusy) || openRasterBusy || pdfBusy || presetBusy || psdBusy || svgBusy ||
                isExporting || contactBusy
              }
              className="flex min-h-11 items-center justify-center gap-1 rounded-lg border border-line bg-panel px-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
              title={bi("현재 페이지의 보이는 펜 자유곡선을 필압·기울기 채널이 있는 검증된 InkML로 저장", "Save visible pen strokes on this page as validated InkML with pressure and tilt")}
            >
              <FileText size={13} aria-hidden />
              {archiveBusy === "inkml" ? frozenStatusText("studio.frozenStatus.export.inkmlBusyButton", "검증 중") : "InkML"}
            </button>
          )}
          {exportCurrentPageToWillV1 && (
            <button
              type="button"
              onClick={() => void runWillV1Export()}
              disabled={
                (archiveBusy !== null || vectorPdfBusy) || openRasterBusy || pdfBusy || presetBusy || psdBusy || svgBusy ||
                isExporting || contactBusy
              }
              className="flex min-h-11 items-center justify-center gap-1 rounded-lg border border-accent/35 bg-accent-soft/35 px-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-accent-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
              title={bi("현재 페이지의 보이는 펜 자유곡선을 ToonStudio bounded WILL v1 Annex B .will 파일로 저장", "Save visible pen strokes on this page as a ToonStudio bounded WILL v1 Annex B .will file")}
            >
              <FileText size={13} aria-hidden />
              {archiveBusy === "will" ? frozenStatusText("studio.frozenStatus.export.willBusyButton", "WILL 생성 중") : "WILL v1"}
            </button>
          )}
        </div>
        <p className="mt-1 text-xs leading-relaxed text-fg-3">
          {bi("CBZ는 선택 범위와 ComicInfo.xml, ORA는 현재 화면의 합성을 보존해요.", "CBZ keeps the selected range and ComicInfo.xml. ORA keeps the current composite.")}
          {exportCurrentPageToInkMl ? bi(" InkML은 펜 자유곡선의 입력 채널을 검증해 교환해요.", " InkML keeps validated pen input channels.") : null}
          {exportCurrentPageToWillV1
            ? bi(" WILL v1은 ToonStudio bounded 공개 명세 프로필이며 Wacom 공식 SDK·인증 파일이 아니에요.", " WILL v1 uses the ToonStudio bounded public profile, not the official Wacom SDK or a certified file.")
            : null}
        </p>
        <p
          aria-live="polite"
          className={cx(
            archiveStatus ? "mt-1.5 rounded-md border px-2 py-1 text-xs leading-snug" : "sr-only",
            archiveStatus?.tone === "info" && "border-line bg-panel text-fg-3",
            archiveStatus?.tone === "good" && "border-good/40 bg-good/10 text-good",
            archiveStatus?.tone === "warn" && "border-warn/40 bg-warn/10 text-warn"
          )}
        >
          {archiveStatus?.text}
        </p>
      </section>

      {/* 현재 페이지 → 벡터 SVG — 도형·말풍선·텍스트를 벡터로 보존(픽셀 필터·톤 등 일부는 스킵 고지). */}
      {exportCurrentPageToSvg && (
        <>
          <button
            type="button"
            onClick={() => void runSvgExport()}
            onPointerEnter={preloadStudioSvgExportModule}
            onPointerDown={preloadStudioSvgExportModule}
            onFocus={preloadStudioSvgExportModule}
            disabled={
              svgBusy || psdBusy || pdfBusy || presetBusy || isExporting || contactBusy || (archiveBusy !== null || vectorPdfBusy)
            }
            className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card min-h-11 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
            title={bi("현재 페이지를 벡터 SVG 파일로 저장 (도형, 텍스트, 말풍선은 벡터로 보존)", "Save the current page as vector SVG (shapes, text and balloons stay vector)")}
          >
            <FileText size={13} /> {bi("SVG (벡터, 현재 페이지)", "SVG (vector, current page)")}
          </button>
          <button
            type="button"
            onClick={() => void runAppearanceSvgExport()}
            disabled={
              svgBusy || psdBusy || pdfBusy || presetBusy || isExporting || contactBusy || archiveBusy !== null || vectorPdfBusy
            }
            className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card min-h-11 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
            aria-describedby="studio-svg-appearance-description"
          >
            <FileImage size={13} /> {bi("SVG (외관 보존, 현재 페이지)", "SVG (looks as shown, current page)")}
          </button>
          <p id="studio-svg-appearance-description" className="mt-1.5 text-xs leading-snug text-fg-2">
            {bi("외관 보존 SVG는 선택한 내보내기 해상도의 PNG를 담아 질감·클리핑을 유지해요. 획과 글자는 벡터로 편집할 수 없어요.", "This SVG embeds a PNG at the chosen size to keep texture and clipping. Strokes and text are not editable vectors.")}
          </p>
          <p
            aria-live="polite"
            className={cx(
              svgStatus ? "mt-1.5 rounded-md border px-2 py-1 text-xs leading-snug" : "sr-only",
              svgStatus?.tone === "info" && "border-line bg-card text-fg-3",
              svgStatus?.tone === "good" && "border-good/40 bg-good/10 text-good",
              svgStatus?.tone === "warn" && "border-warn/40 bg-warn/10 text-warn"
            )}
          >
            {svgStatus?.text}
          </p>
        </>
      )}

      {/* 현재 페이지 → 레이어별 PSD — 획은 레이어마다 한 장, 나머지는 요소 하나당 레이어 하나(포토샵에서 개별 편집 가능). */}
      {exportCurrentPageToPsd && (
        <>
          <button
            type="button"
            onClick={() => void runPsdExport()}
            onPointerEnter={preloadStudioPsdExportModule}
            onPointerDown={preloadStudioPsdExportModule}
            onFocus={preloadStudioPsdExportModule}
            disabled={
              psdBusy || svgBusy || pdfBusy || presetBusy || isExporting || contactBusy || (archiveBusy !== null || vectorPdfBusy)
            }
            className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-line bg-card min-h-11 py-1.5 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
            title={bi("현재 페이지를 레이어를 나눈 PSD로 저장해요. 획은 레이어마다 한 장으로 합치고, 글자·말풍선·이미지는 하나씩 나눠요.", "Save the current page as a layered PSD. The strokes in each layer become one PSD layer; text, balloons and images stay separate.")}
          >
            <Layers size={13} /> {bi("PSD (레이어별)", "PSD (layered)")}
          </button>
          <p
            aria-live="polite"
            className={cx(
              psdStatus ? "mt-1.5 rounded-md border px-2 py-1 text-xs leading-snug" : "sr-only",
              psdStatus?.tone === "info" && "border-line bg-card text-fg-3",
              psdStatus?.tone === "good" && "border-good/40 bg-good/10 text-good",
              psdStatus?.tone === "warn" && "border-warn/40 bg-warn/10 text-warn"
            )}
          >
            {psdStatus?.text}
          </p>
        </>
      )}

      </StudioExportSection>
      <StudioExportSection id="publish" title={exportMenuText("publish")} description={exportMenuText("publishHelp")} defaultOpen={Boolean(initialUrlSelection?.usePageSelection && exportPresetId)}>
      <div data-studio-publish-handoff-action="true" className="mb-3 border-b border-line/60 pb-3">
        <div className="flex items-start gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><Send size={15} aria-hidden /></span>
          <span className="min-w-0">
            <strong className="block text-xs text-fg">게시 화면으로 바로 보내기</strong>
            <span className="mt-0.5 block text-xs leading-snug text-fg-2">선택한 페이지를 이 기기에 안전하게 준비하고, 제목과 순서를 그대로 둔 채 게시 명령 센터로 이동해요.</span>
          </span>
        </div>
        <button
          type="button"
          onClick={() => void preparePublishingHandoff()}
          disabled={!canExportNow || publishHandoffBusy || presetBusy || pdfBusy || vectorPdfBusy || svgBusy || psdBusy || openRasterBusy || archiveBusy !== null || contactBusy || isExporting}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-accent/60 bg-accent-soft px-3 text-xs font-bold text-fg transition-colors hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
        >
          {publishHandoffBusy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Send size={14} aria-hidden />}
          {publishHandoffBusy ? frozenStatusText("studio.frozenStatus.export.handoffBusyButton", "게시 원고 준비 중...") : `선택 ${exportRangeCount}페이지 보내기`}
        </button>
        {publishHandoffStatus ? (
          <p role="status" aria-live="polite" className={cx("mt-2 rounded-md px-2 py-1.5 text-xs leading-snug", publishHandoffStatus.tone === "good" ? "bg-good/10 text-good" : publishHandoffStatus.tone === "warn" ? "bg-warn/10 text-warn" : "bg-card/70 text-fg-2")}>
            {publishHandoffStatus.text}
          </p>
        ) : null}
      </div>
      <div className="mb-2.5">
        <span className="mb-1 block text-xs font-semibold text-fg-2">플랫폼 규격</span>
        <div className="flex flex-wrap gap-1">
          {EXPORT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => { setExportPresetId(preset.id); setPresetStatus(null); if (!preset.allowedFormats.includes(exportFormat)) setExportFormat(preset.recommendedFormat); if (preset.width > 0) setExportScale(recommendScale(canvasWidth, preset)); }}
              aria-pressed={exportPresetId === preset.id}
              title={preset.note}
              className={cx("min-h-11 min-w-11 rounded-lg border px-2 text-xs font-semibold transition-colors", exportPresetId === preset.id ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised")}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {selectedPreset && validation && (
        <div className="mt-2 space-y-1">
          {validation.warnings.map((warning) => (
            <p
              key={warning.code}
              className="rounded-md border border-warn/40 bg-warn/10 px-2 py-1 text-xs leading-snug text-warn"
            >
              ⚠ {warning.message}
            </p>
          ))}
          {slices && maxH !== undefined && (
            <p className="rounded-md border border-line bg-card px-2 py-1 text-xs leading-snug text-fg-3">
              규격 높이 {formatNumber(maxH)}px 기준 {slices.length}장으로 나눠 올리는 걸 권장해요.
            </p>
          )}
          {validation.ok && !slices && (
            <p className="rounded-md border border-good/40 bg-good/10 px-2 py-1 text-xs leading-snug text-good">
              {selectedPreset.label} 규격에 맞아요.
            </p>
          )}

          <StudioSliceBoundaryInspector
            preset={selectedPreset}
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            exportScale={exportScale}
            pageCount={pageCount}
            activePageIndex={activePageIndex}
            selectedPageIndices={packagePreflight.pageIndices}
            pages={dialoguePages}
            onResolvedSlicesChange={handleResolvedSlicesChange}
          />

          {/* 규격 실행 — 규격 폭 리샘플 + 규격 높이 자동 분할을 실제 파일 저장으로. */}
          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => void runPresetSliceExport("current", "fresh")}
              disabled={rightsGate.blocked || presetBusy || pdfBusy || psdBusy || svgBusy || isExporting || contactBusy || (archiveBusy !== null || vectorPdfBusy)}
              className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg border border-accent/30 bg-accent/10 px-2 text-xs font-semibold text-accent transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-50"
              title={`현재 페이지를 ${selectedPreset.label} 규격(폭 리샘플·세로 분할)으로 저장`}
            >
              <Scissors size={12} /> 규격으로 저장
            </button>
            {pageCount > 1 && (
              <button
                type="button"
                onClick={() => void runPresetSliceExport("all", "fresh")}
                disabled={!canExportNow || openRasterBusy || presetBusy || pdfBusy || psdBusy || svgBusy || isExporting || contactBusy || (archiveBusy !== null || vectorPdfBusy)}
                className="flex min-h-11 flex-1 items-center justify-center gap-1 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
                title={resolveJosa`${exportRangeLabel}(${exportRangeCount}장)을(를) 이어 붙여 ${selectedPreset.label} 규격으로 나눠 저장`}
              >
                <Scissors size={12} /> {exportRangeIsPartial ? `선택 ${exportRangeCount}페이지` : `전체 ${pageCount}페이지`}
              </button>
            )}
          </div>
          {partialSliceResume && partialSliceResume.key === presetResumeSessionKey(partialSliceResume.scope) ? (
            <button
              type="button"
              data-testid="studio-preset-slice-resume-retry"
              onClick={() => void runPresetSliceExport(partialSliceResume.scope, "resume")}
              disabled={presetBusy || pdfBusy || psdBusy || svgBusy || isExporting || contactBusy || (archiveBusy !== null || vectorPdfBusy)}
              className="flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-warn/45 bg-warn/15 px-2 text-xs font-bold text-warn transition-colors hover:bg-warn/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              실패한 {partialSliceResume.totalCount - partialSliceResume.completedIndices.length}장만 이어서 저장 (성공 {partialSliceResume.completedIndices.length}장 유지)
            </button>
          ) : null}
          <p aria-live="polite" className={cx(presetStatus ? "rounded-md border px-2 py-1 text-xs leading-snug" : "sr-only", presetStatus?.tone === "info" && "border-line bg-card text-fg-3", presetStatus?.tone === "good" && "border-good/40 bg-good/10 text-good", presetStatus?.tone === "warn" && "border-warn/40 bg-warn/10 text-warn")}>
            {presetStatus?.text}
          </p>
        </div>
      )}
      <StudioExportDialogueTxtSection
        hasDialoguePages={Boolean(dialoguePages)}
        includeDialogueTxt={includeDialogueTxt}
        onToggleIncludeDialogueTxt={setIncludeDialogueTxt}
        onExportDialogueTxt={() => void exportDialogueTxtPackage()}
        canExport={packagePreflight.canExport}
        cueCount={packagePreflight.dialogueTxt?.cueCount ?? null}
        packageStatus={packageStatus}
      />

        {renderAdditionalExports?.(packageContext)}
      </StudioExportSection>
      </StudioExportBasicOptions>
      {onDownloadCurrentPage ? <StudioExportPrimaryActionBar exportFormat={exportFormat} exportTransparent={exportTransparent} activePage={activePreviewPage} isExporting={isExporting} locked={packageContext.busy} commercialRightsLocked={rightsGate.blocked} documentRightsFindings={rightsGate.findings} personalBackupAllowed={!(selectedPreset && inferStudioExportDestination({ exportPresetId, exportFormat, geometryPresetId, geometryDpi }) === "webtoon")} buttonRef={downloadRef} onDownload={selectedPreset && inferStudioExportDestination({ exportPresetId, exportFormat, geometryPresetId, geometryDpi }) === "webtoon" ? () => void runPresetSliceExport(pageCount > 1 ? "all" : "current", "fresh") : onDownloadCurrentPage} /> : null}
    </div>
  );
}
