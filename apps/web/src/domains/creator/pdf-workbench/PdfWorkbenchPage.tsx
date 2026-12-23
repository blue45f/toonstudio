/**
 * PDF 워크벤치 페이지 — 발행·가져온 PDF의 페이지를 카드로 정리하는 후단 작업 화면.
 *
 * 할 수 있는 것: PDF 여러 개 추가(병합), 페이지 순서 재배열(버튼·드래그), 페이지
 * 회전·제거, 전체를 한 PDF로 내려받기, 페이지 범위별로 나눠 내려받기, 결과 PDF의
 * 문서 속성(제목·저자·주제·키워드) 기록과 가져온 PDF의 기존 속성 확인.
 * 모든 처리는 이 기기 안에서 끝나고 파일은 서버로 가지 않는다.
 *
 * 상태 정본은 pdf-workbench-model(순수 상태), 바이트 연산은 pdf-workbench-engine,
 * 썸네일은 pdf-workbench-thumbnails가 맡는다. 이 파일은 조립과 상호작용만 담당한다.
 */

import { ArrowLeft, ArrowRight, BookOpen, Download, FileText, FileUp, Link2, LoaderCircle, RotateCw, Ruler, Scissors, Table, Trash2, X } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";

import { Container } from "@/shared/components/section";
import { copyText } from "@/shared/lib/copy-text";
import { useI18n } from "@/shared/lib/i18n";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";
import { resolveJosa } from "@/shared/lib/resolve-josa";

import { downloadBlob } from "../export/studio-export";
import {
  buildPdfWorkbenchPlanCsv,
  downloadPdfWorkbenchCsv,
  readPdfWorkbenchUrlState,
  syncPdfWorkbenchUrlState,
  type PdfInkProfileId,
  type PdfTrimSpecId,
} from "./pdf-workbench-csv";
import {
  PdfWorkbenchLoadError,
  buildMergedPdfBytes,
  buildSplitPdfFiles,
  inspectPdfSource,
} from "./pdf-workbench-engine";
import {
  addPdfSource,
  createPdfWorkbenchState,
  movePdfPage,
  movePdfPageTo,
  parsePdfPageRanges,
  removePdfPage,
  removePdfSource,
  rotatePdfPage,
  suggestPdfOutputName,
  type PdfWorkbenchPageEntry,
  type PdfWorkbenchState,
} from "./pdf-workbench-model";
import {
  EMPTY_PDF_METADATA_FORM,
  metadataFromFormValue,
  type PdfMetadataFormValue,
  type PdfSourceMetadata,
} from "./pdf-workbench-metadata";
import { WorkbenchSheet } from "../studio-shell/WorkbenchSheet";
import { PdfTrimBleedPreviewSvg } from "./PdfBleedVisualDiagram";
import { PdfPrintBleedVisualStrip } from "./PdfPrintBleedVisualStrip";
import { PdfWorkbenchMetadataPanel } from "./pdf-workbench-metadata-panel";
import { renderPdfPageThumbnail } from "./pdf-workbench-thumbnails";

const THUMBNAIL_WIDTH = 220;

const TRIM_SPECS: readonly { readonly id: PdfTrimSpecId; readonly ko: string; readonly en: string }[] = [
  { id: "b5-manga-bleed3mm", ko: "B5 만화 원고 3mm 도련", en: "B5 Manga 3mm Bleed" },
  { id: "a5-tankobon-spread", ko: "A5 단행본 펼침면", en: "A5 Tankobon Spread" },
  { id: "webtoon-scroll-to-page", ko: "웹툰 스크롤 → 지면 분할", en: "Webtoon Scroll-to-Page" },
];

const INK_PROFILES: readonly { readonly id: PdfInkProfileId; readonly ko: string; readonly en: string }[] = [
  { id: "cmyk-japan-color-300pct", ko: "CMYK Japan Color 총잉크 300%", en: "CMYK Japan Color TAC 300%" },
  { id: "monochrome-600dpi-screentone", ko: "흑백 600dpi 망점 보존", en: "Monochrome 600dpi Screentone" },
  { id: "pdfx4-font-outline", ko: "PDF/X-4 폰트 아웃라인", en: "PDF/X-4 Font Outline" },
];

export function PdfWorkbenchPage() {
  const bt = useBilingual("PdfWorkbenchPage");
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const initialUrlState = readPdfWorkbenchUrlState(
    typeof window !== "undefined" ? window.location.search : "",
  );
  const [trimSpec, setTrimSpec] = useState<PdfTrimSpecId>(initialUrlState.trim);
  const [inkProfile, setInkProfile] = useState<PdfInkProfileId>(initialUrlState.ink);
  const [sheet, setSheet] = useState<"spec" | "metadata" | "split" | null>(null);
  const activeTrim = TRIM_SPECS.find((item) => item.id === trimSpec) ?? TRIM_SPECS[0]!;
  const activeInk = INK_PROFILES.find((item) => item.id === inkProfile) ?? INK_PROFILES[0]!;
  const [wb, setWb] = useState<PdfWorkbenchState>(() => createPdfWorkbenchState());
  const [thumbs, setThumbs] = useState<ReadonlyMap<string, string>>(() => new Map());
  const [adding, setAdding] = useState(false);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [splitSpec, setSplitSpec] = useState("");
  const [splitError, setSplitError] = useState<string | null>(null);
  const [metadataForm, setMetadataForm] = useState<PdfMetadataFormValue>(EMPTY_PDF_METADATA_FORM);
  const [sourceMetadataById, setSourceMetadataById] = useState<ReadonlyMap<string, PdfSourceMetadata>>(
    () => new Map(),
  );
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const bytesBySourceIdRef = useRef(new Map<string, Uint8Array>());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hasPages = wb.pages.length > 0;
  const baseName = wb.sources[0]?.name ?? "워크벤치";
  const metadataPanelSources = wb.sources.map((source) => ({
    id: source.id,
    name: source.name,
    metadata: sourceMetadataById.get(source.id),
  }));

  const selectTrimSpec = (nextTrim: PdfTrimSpecId) => {
    setTrimSpec(nextTrim);
    syncPdfWorkbenchUrlState({ trim: nextTrim, ink: inkProfile });
  };

  const selectInkProfile = (nextInk: PdfInkProfileId) => {
    setInkProfile(nextInk);
    syncPdfWorkbenchUrlState({ trim: trimSpec, ink: nextInk });
  };

  const handleCopySpecLink = async () => {
    const url = syncPdfWorkbenchUrlState({ trim: trimSpec, ink: inkProfile });
    const ok = await copyText(url || window.location.href);
    if (ok) setNotice(bt("규격 링크를 복사했어요.", "Copied the settings link."));
    else setError(bt("링크를 복사하지 못했어요. 주소창의 주소를 복사해 주세요.", "Could not copy the link. Copy it from the address bar."));
  };

  const handleExportPlanCsv = () => {
    const csv = buildPdfWorkbenchPlanCsv(wb, trimSpec, inkProfile, metadataForm);
    downloadPdfWorkbenchCsv("toonstudio-pdf-workbench-plan.csv", csv);
  };

  useEffect(() => {
    let cancelled = false;
    const missing = wb.pages.filter((entry) => !thumbs.has(thumbnailKey(entry)));
    if (missing.length === 0) return;
    void (async () => {
      for (const entry of missing) {
        if (cancelled) return;
        const bytes = bytesBySourceIdRef.current.get(entry.sourceId);
        if (!bytes) continue;
        try {
          const url = await renderPdfPageThumbnail({
            bytes,
            pageIndex: entry.sourcePageIndex,
            rotationDelta: entry.rotationDelta,
            targetWidth: THUMBNAIL_WIDTH,
          });
          if (cancelled) return;
          setThumbs((current) => new Map(current).set(thumbnailKey(entry), url));
        } catch {
          // 썸네일 실패는 카드 자리표시로 대체한다.
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [wb.pages, thumbs]);

  const addFiles = async (files: readonly File[]) => {
    const pdfFiles = files.filter(
      (file) => file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"),
    );
    if (pdfFiles.length === 0) {
      setError(bt("PDF 파일을 선택해 주세요.", "Please choose PDF files."));
      return;
    }
    setAdding(true);
    setError(null);
    setNotice(null);
    try {
      for (const file of pdfFiles) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const inspected = await inspectPdfSource({
          id: "pending",
          name: file.name,
          bytes,
        });
        const sourceId = inspected.fingerprint;
        if (bytesBySourceIdRef.current.has(sourceId)) {
          setNotice(bt(`이미 추가된 파일이에요: ${file.name}`, `Already added: ${file.name}`));
          continue;
        }
        bytesBySourceIdRef.current.set(sourceId, bytes);
        setSourceMetadataById((current) => new Map(current).set(sourceId, inspected.metadata));
        setWb((current) => addPdfSource(current, { ...inspected.source, id: sourceId }));
      }
    } catch (caught) {
      setError(
        caught instanceof PdfWorkbenchLoadError
          ? caught.message
          : bt("파일을 읽는 중 문제가 생겼어요. 다른 PDF로 시도해 주세요.", "Something went wrong while reading the file. Please try another PDF."),
      );
    } finally {
      setAdding(false);
    }
  };

  const onFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files ? Array.from(event.target.files) : [];
    event.target.value = "";
    if (files.length > 0) void addFiles(files);
  };

  const onDropFiles = (event: DragEvent) => {
    event.preventDefault();
    if (event.dataTransfer.files.length > 0) void addFiles(Array.from(event.dataTransfer.files));
  };

  const removeSource = (sourceId: string, name: string) => {
    bytesBySourceIdRef.current.delete(sourceId);
    const removedPageIds = new Set(
      wb.pages.filter((page) => page.sourceId === sourceId).map((page) => page.id),
    );
    if (removedPageIds.size > 0) {
      setThumbs((current) => {
        const next = new Map<string, string>();
        for (const [key, url] of current.entries()) {
          const pageId = key.split("@")[0] ?? "";
          if (!removedPageIds.has(pageId)) next.set(key, url);
        }
        return next;
      });
    }
    setSourceMetadataById((current) => {
      const next = new Map(current);
      next.delete(sourceId);
      return next;
    });
    setWb((current) => removePdfSource(current, sourceId));
    setNotice(bt(resolveJosa(`${name}을(를) 워크벤치에서 뺐어요.`), `Removed ${name} from the workbench.`));
  };

  const clearAll = () => {
    bytesBySourceIdRef.current.clear();
    setThumbs(new Map());
    setWb(createPdfWorkbenchState());
    setSourceMetadataById(new Map());
    setMetadataForm(EMPTY_PDF_METADATA_FORM);
    setSplitSpec("");
    setSplitError(null);
    setNotice(null);
  };

  const downloadMerged = async () => {
    setBuilding(true);
    setError(null);
    try {
      const fallbackTitle = baseName.replace(/\.pdf$/iu, "");
      const formMetadata = metadataFromFormValue(metadataForm);
      const outputMetadata = formMetadata
        ? { ...formMetadata, title: formMetadata.title ?? fallbackTitle }
        : undefined;
      const bytes = await buildMergedPdfBytes({
        state: wb,
        bytesBySourceId: bytesBySourceIdRef.current,
        title: fallbackTitle,
        metadata: outputMetadata,
      });
      downloadBlob(
        toPdfBlob(bytes),
        suggestPdfOutputName(baseName, wb.sources.length > 1 ? "병합" : undefined),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : bt("PDF를 만들지 못했어요.", "Could not build the PDF."));
    } finally {
      setBuilding(false);
    }
  };

  const downloadSplit = async () => {
    const parsed = parsePdfPageRanges(splitSpec, wb.pages.length);
    if (!parsed.ok) {
      setSplitError(parsed.error);
      return;
    }
    setSplitError(null);
    setBuilding(true);
    setError(null);
    try {
      const files = await buildSplitPdfFiles({
        state: wb,
        bytesBySourceId: bytesBySourceIdRef.current,
        ranges: parsed.ranges,
        baseName,
        metadata: metadataFromFormValue(metadataForm) ?? undefined,
      });
      for (const file of files) {
        downloadBlob(toPdfBlob(file.bytes), file.name);
      }
      setNotice(bt(`${files.length}개 파일로 나눠 내려받았어요.`, `Downloaded ${files.length} split files.`));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : bt("PDF를 만들지 못했어요.", "Could not build the PDF."));
    } finally {
      setBuilding(false);
    }
  };

  const onCardDrop = (event: DragEvent, target: PdfWorkbenchPageEntry) => {
    event.preventDefault();
    const draggedId = event.dataTransfer.getData("text/plain") || draggingId;
    setDraggingId(null);
    if (!draggedId || draggedId === target.id) return;
    const targetIndex = wb.pages.findIndex((page) => page.id === target.id);
    if (targetIndex >= 0) setWb((current) => movePdfPageTo(current, draggedId, targetIndex));
  };

  return (
    <Container size="wide" className="space-y-5 break-keep py-5 sm:py-8">
      <SceneHead
        scene="bindery"
        size="strip"
        title={bt("PDF 정리", "PDF pages")}
        action={hasPages
          ? { label: bt("합쳐 받기", "Merge"), icon: Download, onSelect: () => void downloadMerged(), disabled: building }
          : { label: bt("PDF 고르기", "Choose PDFs"), icon: FileUp, onSelect: () => fileInputRef.current?.click(), disabled: adding }}
        moreLabel={bt("더보기", "More")}
        more={[
          ...(hasPages ? [
            { label: bt("PDF 더하기", "Add PDFs"), icon: FileUp, disabled: adding, onSelect: () => fileInputRef.current?.click() },
            { label: bt("나눠 받기", "Split"), icon: Scissors, opensPanel: true, onSelect: () => setSheet("split") },
            { label: bt("문서 속성", "Document properties"), icon: FileText, opensPanel: true, onSelect: () => setSheet("metadata") },
          ] : []),
          { label: bt("인쇄 규격", "Print settings"), icon: Ruler, opensPanel: true, onSelect: () => setSheet("spec") },
          { label: bt("규격 링크 복사", "Copy settings link"), icon: Link2, onSelect: () => void handleCopySpecLink() },
          { label: bt("페이지·규격 표 받기", "Download page table (CSV)"), icon: Table, onSelect: handleExportPlanCsv },
          ...(wb.sources.length > 0 ? [{ label: bt("전부 비우기", "Clear all"), icon: Trash2, danger: true, onSelect: clearAll }] : []),
        ]}
      />
      <PdfPrintBleedVisualStrip
        trimLabel={pickLang(activeTrim.ko, activeTrim.en)}
        inkLabel={pickLang(activeInk.ko, activeInk.en)}
        pageCount={wb.pages.length}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        aria-label={bt("PDF 파일 선택", "Select PDF files")}
        onChange={onFileInput}
      />

      {error ? (
        <p role="alert" className="m-0 rounded-2xl border border-bad/40 bg-bad-soft px-4 py-3 text-sm">{error}</p>
      ) : null}
      {notice ? <p role="status" className="m-0 text-center text-sm text-fg-2">{notice}</p> : null}

      <section data-own-control-size="" aria-label={bt("PDF 추가", "Add PDFs")} onDragOver={(event) => event.preventDefault()} onDrop={onDropFiles}>
        {hasPages ? null : (
          <div className="mx-auto grid max-w-2xl justify-items-center gap-5 rounded-3xl border-2 border-dashed border-line-strong px-4 py-10">
            <div className="flex items-center gap-3 text-fg-2 sm:gap-6" aria-hidden="true">
              <span className="relative grid h-20 w-16 place-items-center">
                <FileText size={52} strokeWidth={1.25} className="absolute -rotate-12 text-fg-3" />
                <FileText size={52} strokeWidth={1.25} className="absolute rotate-6 fill-card" />
              </span>
              <ArrowRight size={22} />
              <span className="grid grid-cols-2 gap-1.5">
                {[1, 2, 3, 4].map((page) => <span key={page} className="grid h-9 w-7 place-items-center rounded border-2 border-current text-xs font-bold tabular-nums">{page}</span>)}
              </span>
              <ArrowRight size={22} />
              {adding ? <LoaderCircle size={52} strokeWidth={1.25} className="animate-spin text-accent motion-reduce:animate-none" /> : <BookOpen size={56} strokeWidth={1.25} className="text-accent" />}
            </div>
            <p className="m-0 text-sm text-fg-2">{adding ? bt("여는 중…", "Opening…") : bt("여기에 끌어다 놓아요", "Drop PDFs here")}</p>
          </div>
        )}
        {wb.sources.length > 0 ? (
          <ul className="flex flex-wrap items-center gap-2" aria-label={bt("추가된 파일", "Added files")}>
            {wb.sources.map((source) => (
              <li
                key={source.id}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-panel py-1 pl-3.5 pr-1 text-sm"
              >
                <FileText size={14} aria-hidden="true" className="shrink-0" />
                <span className="max-w-56 truncate">{source.name}</span>
                <span className="text-xs text-fg-3">
                  {source.pageCount}
                  {bt("페이지", " pages")}
                </span>
                <button
                  type="button"
                  onClick={() => removeSource(source.id, source.name)}
                  aria-label={bt(`${source.name} 빼기`, `Remove ${source.name}`)}
                  className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {hasPages ? (
          <section data-own-control-size="" aria-label={bt("페이지 목록", "Pages")}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">
                {bt(`페이지 ${wb.pages.length}장`, `${wb.pages.length} pages`)}
              </h2>
            </div>
            <ul className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {wb.pages.map((entry, index) => {
                const source = wb.sources.find((candidate) => candidate.id === entry.sourceId);
                const thumb = thumbs.get(thumbnailKey(entry));
                return (
                  <li
                    key={entry.id}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData("text/plain", entry.id);
                      event.dataTransfer.effectAllowed = "move";
                      setDraggingId(entry.id);
                    }}
                    onDragEnd={() => setDraggingId(null)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => onCardDrop(event, entry)}
                    className={cn(
                      "group rounded-2xl border border-line bg-card p-2 shadow-sm transition-opacity",
                      draggingId === entry.id && "opacity-40",
                    )}
                  >
                    <div className="grid aspect-[3/4] place-items-center overflow-hidden rounded-xl bg-panel">
                      {thumb ? (
                        <img
                          src={thumb}
                          alt={bt(`${index + 1}번째 페이지 미리보기`, `Preview of page ${index + 1}`)}
                          className="h-full w-full object-contain"
                          draggable={false}
                        />
                      ) : (
                        <span className="grid place-items-center gap-1 text-fg-3">
                          <FileText size={28} aria-hidden="true" />
                          <span className="text-xs">{bt("미리보기 없음", "No preview")}</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-2 truncate px-1 text-xs text-fg-3" title={source?.name}>
                      {bt(
                        `${index + 1}. ${source?.name ?? ""} · 원본 ${entry.sourcePageIndex + 1}페이지`,
                        `${index + 1}. ${source?.name ?? ""} · original page ${entry.sourcePageIndex + 1}`,
                      )}
                      {entry.rotationDelta !== 0 ? ` · ${entry.rotationDelta}°` : ""}
                    </p>
                    <div
                      role="group"
                      aria-label={bt(`${index + 1}번째 페이지 조작`, `Page ${index + 1} actions`)}
                      className="mt-1.5 flex flex-wrap items-center justify-between gap-1 px-0.5 pb-0.5"
                    >
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={index === 0}
                          onClick={() => setWb((current) => movePdfPage(current, entry.id, -1))}
                          aria-label={bt(`${index + 1}번째 페이지를 앞으로`, `Move page ${index + 1} earlier`)}
                          className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-lg transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-30"
                        >
                          <ArrowLeft size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={index === wb.pages.length - 1}
                          onClick={() => setWb((current) => movePdfPage(current, entry.id, 1))}
                          aria-label={bt(`${index + 1}번째 페이지를 뒤로`, `Move page ${index + 1} later`)}
                          className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-lg transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-30"
                        >
                          <ArrowRight size={16} aria-hidden="true" />
                        </button>
                      </span>
                      <span className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setWb((current) => rotatePdfPage(current, entry.id, 1))}
                          aria-label={bt(`${index + 1}번째 페이지를 시계 방향으로 회전`, `Rotate page ${index + 1} clockwise`)}
                          className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-lg transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          <RotateCw size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setWb((current) => removePdfPage(current, entry.id))}
                          aria-label={bt(`${index + 1}번째 페이지를 목록에서 제거`, `Remove page ${index + 1} from the list`)}
                          className="grid size-11 min-h-11 min-w-11 shrink-0 place-items-center rounded-lg transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                        >
                          <X size={16} aria-hidden="true" />
                        </button>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
      ) : null}

      <WorkbenchSheet title={bt("인쇄 규격", "Print settings")} open={sheet === "spec"} onClose={() => setSheet(null)}>
        <section
        data-testid="pdf-workbench-rea-cmyk-bleed-bar"
        data-own-control-size=""
        aria-label={pickLang("PDF 워크벤치 인쇄 도련 및 CMYK 프로파일 점검", "PDF Workbench Print Bleed & CMYK Profile Preflight")}
        className="space-y-5"
      >
        <PdfTrimBleedPreviewSvg trimSpec={trimSpec} inkProfile={inkProfile} pageCount={wb.pages.length} isKo={isKo} />
        <div
          role="group"
          aria-label={pickLang("재단 및 도련 규격 프리셋", "Trim & Bleed Spec Presets")}
          className="flex flex-wrap items-center gap-2"
        >
          {TRIM_SPECS.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`pdf-rea-trim-${item.id}`}
              aria-pressed={trimSpec === item.id}
              onClick={() => selectTrimSpec(item.id)}
              className={
                trimSpec === item.id
                  ? "min-h-11 min-w-11 rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "min-h-11 min-w-11 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-accent-soft/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              }
            >
              {pickLang(item.ko, item.en)}
            </button>
          ))}
        </div>
        <div
          role="group"
          aria-label={pickLang("잉크 프로파일 프리셋", "Ink Profile Presets")}
          className="flex flex-wrap items-center gap-2"
        >
          {INK_PROFILES.map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`pdf-rea-ink-${item.id}`}
              aria-pressed={inkProfile === item.id}
              onClick={() => selectInkProfile(item.id)}
              className={
                inkProfile === item.id
                  ? "min-h-11 min-w-11 rounded-xl border border-accent bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  : "min-h-11 min-w-11 rounded-xl border border-line bg-panel px-3.5 py-2 text-xs font-semibold text-fg-2 transition-colors hover:bg-accent-soft/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              }
            >
              {pickLang(item.ko, item.en)}
            </button>
          ))}
        </div>
        <p className="m-0 text-xs text-fg-3">{pickLang("인쇄소 기준: 사방 3mm 여유 · 잉크 합 300% · 600dpi", "Print shop basics: 3 mm bleed · 300% total ink · 600 dpi")}</p>
        <p
          data-testid="pdf-workbench-rea-status"
          aria-live="polite"
          className="sr-only"
        >
          {pickLang(
            `규격: ${activeTrim.ko} (${trimSpec}) · 프로파일: ${activeInk.ko} (${inkProfile})`,
            `Trim: ${activeTrim.en} (${trimSpec}) · Profile: ${activeInk.en} (${inkProfile})`,
          )}
        </p>
        </section>
      </WorkbenchSheet>
      <WorkbenchSheet title={bt("문서 속성", "Document properties")} open={sheet === "metadata"} onClose={() => setSheet(null)}>
        <section data-own-control-size="" aria-label={bt("문서 속성", "Document properties")} className="[&_button]:min-h-11 [&_button]:min-w-11 [&_input]:min-h-11">
          <PdfWorkbenchMetadataPanel value={metadataForm} onChange={setMetadataForm} sources={metadataPanelSources} disabled={building} />
        </section>
      </WorkbenchSheet>
      <WorkbenchSheet title={bt("나눠 받기", "Split")} open={sheet === "split"} onClose={() => setSheet(null)}>
        <div className="space-y-2">
              <label htmlFor="pdf-workbench-split-spec" className="block text-sm text-fg-3">
                {bt("예: 1-3, 5 — 범위마다 파일이 하나씩 생겨요.", "Example: 1-3, 5 — one file per range.")}
              </label>
              <div className="flex gap-2">
                <input
                  id="pdf-workbench-split-spec"
                  type="text"
                  inputMode="numeric"
                  value={splitSpec}
                  onChange={(event) => setSplitSpec(event.target.value)}
                  placeholder="1-3, 5"
                  aria-invalid={splitError ? true : undefined}
                  aria-describedby={splitError ? "pdf-workbench-split-error" : undefined}
                  className="min-h-11 min-w-0 flex-1 rounded-xl border border-line bg-panel px-3 py-2.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
                <button
                  type="button"
                  disabled={building}
                  onClick={() => void downloadSplit()}
                  className="inline-flex min-h-11 min-w-11 shrink-0 items-center gap-2 rounded-xl border border-line px-4 py-2.5 text-sm font-semibold transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50"
                >
                  <Scissors size={16} aria-hidden="true" />
                  {bt("나눠 받기", "Split")}
                </button>
              </div>
              {splitError ? (
                <p id="pdf-workbench-split-error" role="alert" className="text-sm text-bad">
                  {splitError}
                </p>
              ) : null}
        </div>
      </WorkbenchSheet>
    </Container>
  );
}

function thumbnailKey(entry: PdfWorkbenchPageEntry): string {
  return `${entry.id}@${entry.rotationDelta}`;
}

function toPdfBlob(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new Blob([copy], { type: "application/pdf" });
}
