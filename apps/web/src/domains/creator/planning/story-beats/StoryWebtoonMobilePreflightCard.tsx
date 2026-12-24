/**
 * 이야기 카드로 그린 콘티를 휴대폰 폭으로 점검하고, 작은 미리보기로 저장하는 카드.
 *
 * 여기서 나오는 그림은 편집기의 원고가 아니다. 폭이 250px 안팎이고 말풍선 글자는 막대로
 * 그린다. 그래서 «원고», «출고»라고 하지 않고 콘티라고 적는다.
 */
import { Archive, BookOpen, CheckCircle2, ChevronDown, Download, Globe, Image, Layers, Scissors, ShieldCheck, Smartphone } from "lucide-react";
import { useMemo, useState } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { PlotrDocumentState } from "./story-beat-types";
import { StoryCompliancePreflightBadge } from "./StoryCompliancePreflightBadge";
import { buildEpisodeDigitalComicCbz } from "./story-cbz-and-provenance-watermark";
import { triggerStoryPsdDownload } from "./story-cut-layered-psd";
import { buildGlobalLetteringLocalizationTsv } from "./story-localization-vtt-exporter";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
import { buildEpisodeMultiplaneParallaxRigJson } from "./story-multiplane-parallax-rig-exporter";
import { buildEpisodeOpenRasterOraBytes, triggerStoryOraDownload } from "./story-openraster-ora-exporter";
import { buildStandaloneDocumentProvenanceJson } from "./story-submission-sha256-provenance";
import {
  WEBTOON_SUBMISSION_PLATFORMS,
  buildEpisodeSubmissionMasterZip,
  triggerStoryZipDownload,
  type WebtoonSubmissionPlatformId,
} from "./story-platform-submission-zip";
import {
  compositeEpisodePlatformThumbnails,
  type EpisodePlatformThumbnailPack,
} from "./story-platform-thumbnail-compositor";
import {
  compositePrintMangaPagesPng,
  type MangaReadingDirection,
  type RenderedPrintMangaPagePng,
} from "./story-print-manga-page-compositor";
import {
  compositeVerticalWebtoonEpisodeStrip,
  exportVerticalWebtoonEpisodePsdBytes,
  type CompositedVerticalWebtoonEpisode,
} from "./story-vertical-webtoon-strip-compositor";
import {
  auditWebtoonMobilePreflight,
  autoSplitDenseCutDialoguesForMobile,
} from "./story-webtoon-mobile-preflight";

export interface StoryWebtoonMobilePreflightCardProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

function triggerPngDataUrlDownload(filename: string, dataUrl: string): boolean {
  if (typeof document === "undefined") return false;
  try {
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = filename;
    link.click();
    return true;
  } catch {
    return false;
  }
}

export function StoryWebtoonMobilePreflightCard({
  document: storyDoc,
  disabled = false,
  onUpdateDocument,
}: StoryWebtoonMobilePreflightCardProps) {
  const bt = useBilingual("StoryWebtoonMobilePreflightCard");
  const report = useMemo(() => auditWebtoonMobilePreflight(storyDoc), [storyDoc]);
  const [stripPreview, setStripPreview] = useState<CompositedVerticalWebtoonEpisode | null>(null);
  const [readingDir, setReadingDir] = useState<MangaReadingDirection>("ltr");
  const [platformId, setPlatformId] = useState<WebtoonSubmissionPlatformId>("naver-690");
  const [mangaPages, setMangaPages] = useState<readonly RenderedPrintMangaPagePng[] | null>(null);
  const [thumbPack, setThumbPack] = useState<EpisodePlatformThumbnailPack | null>(null);
  const [psdBusy, setPsdBusy] = useState(false);
  const [localStatusKo, setLocalStatusKo] = useState<string | null>(null);

  if (storyDoc.cuts.length === 0) return null;

  const safeBaseName = (storyDoc.title.trim() || "webtoon-episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  const handleAutoSplitDenseBubbles = () => {
    if (disabled) return;
    onUpdateDocument((prev) => {
      const res = autoSplitDenseCutDialoguesForMobile(prev);
      return res.nextDocument;
    }, `모바일에서 길었던 말풍선 ${report.denseBubbles.length}건을 한국어 호흡 단위로 깔끔하게 나눴어요.`);
  };

  const handleComposeVerticalStrip = () => {
    if (disabled) return;
    const composed = compositeVerticalWebtoonEpisodeStrip(storyDoc, { scaleFactor: 0.35 });
    setStripPreview(composed);
    setLocalStatusKo(formatI18nTemplate(
      bt("콘티를 세로로 잇고 {slices}장으로 나눴어요({width}×{height}px).", "Joined the storyboard vertically and split it into {slices} images ({width}×{height}px)."),
      { slices: composed.slices.length, width: composed.widthPx, height: composed.heightPx },
    ));
  };

  const handleComposePrintMangaPages = () => {
    if (disabled) return;
    const pages = compositePrintMangaPagesPng(storyDoc, { readingDirection: readingDir, cutsPerPage: 4 });
    setMangaPages(pages);
    setLocalStatusKo(formatI18nTemplate(bt("콘티를 B5 {pages}쪽에 배치했어요.", "Placed the storyboard on {pages} B5 pages."), { pages: pages.length }));
  };

  const handleComposePlatformThumbnails = () => {
    if (disabled) return;
    const pack = compositeEpisodePlatformThumbnails(storyDoc);
    setThumbPack(pack);
    setLocalStatusKo(formatI18nTemplate(
      bt("{cut}번 컷으로 썸네일 구도 3가지(1:1·16:10·3:4)를 만들었어요.", "Made 3 thumbnail layouts (1:1, 16:10, 3:4) from panel {cut}."),
      { cut: pack.heroCutNumber },
    ));
  };

  const handleExportVerticalPsd = async () => {
    if (disabled || psdBusy) return;
    setPsdBusy(true);
    try {
      const psdBytes = await exportVerticalWebtoonEpisodePsdBytes(storyDoc, { scaleFactor: 0.35 });
      triggerStoryPsdDownload(`${safeBaseName}-vertical-episode.psd`, psdBytes);
      setLocalStatusKo(bt("여백, 컷, 말풍선을 레이어 3장으로 나눈 콘티 PSD를 저장했어요.", "Saved a storyboard PSD with 3 layers: gutters, panels and balloons."));
    } catch (err) {
      setLocalStatusKo(err instanceof Error ? err.message : bt("콘티 PSD를 만들지 못했어요.", "Could not create the storyboard PSD."));
    } finally {
      setPsdBusy(false);
    }
  };

  const handleExportSubmissionMasterZip = () => {
    if (disabled) return;
    const built = buildEpisodeSubmissionMasterZip(storyDoc, {
      platformId,
      previewScaleFactor: 0.3,
    });
    triggerStoryZipDownload(`${safeBaseName}-${platformId}-storyboard.zip`, built.zipBytes);
    const omitted = built.omittedSoundPaths.length;
    setLocalStatusKo([
      formatI18nTemplate(
        bt("콘티 묶음 ZIP(파일 {files}개 · 나눈 그림 {slices}장)을 저장했어요. 연재처에 올릴 원고는 아니에요.", "Saved the storyboard ZIP ({files} files, {slices} split images). It is not the finished episode."),
        { files: built.entries.length, slices: built.sliceCount },
      ),
      omitted > 0
        ? formatI18nTemplate(bt("2분이 넘는 회차라 소리 분석 파일 {count}개는 뺐어요.", "Left out {count} sound analysis files because the episode is longer than 2 minutes."), { count: omitted })
        : "",
    ].filter(Boolean).join(" "));
  };

  const handleExportDigitalComicCbz = () => {
    if (disabled) return;
    const cbz = buildEpisodeDigitalComicCbz(storyDoc, { readingDirection: readingDir, cutsPerPage: 4 });
    triggerStoryZipDownload(`${safeBaseName}-${readingDir}.cbz`, cbz.cbzBytes);
    setLocalStatusKo(formatI18nTemplate(
      bt("콘티를 전자책 파일(.cbz · {pages}쪽)로 저장했어요.", "Saved the storyboard as an e-book file (.cbz, {pages} pages)."),
      { pages: cbz.pageCount },
    ));
  };

  const handleExportSliceManifest = () => {
    if (disabled) return;
    const payload = JSON.stringify(
      {
        schemaVersion: 1,
        kind: "toonstudio-webtoon-mobile-preflight",
        projectId: storyDoc.projectId,
        title: storyDoc.title,
        stripWidthPx: report.stripWidthPx,
        totalStripHeightPx: report.totalStripHeightPx,
        bubbleContrastRatio: report.bubbleContrastRatio,
        wcagAaaPassed: report.wcagAaaPassed,
        estimatedReadTimeSec: report.estimatedReadTimeSec,
        rightsBomClean: report.rightsBomClean,
        midPanelViolationCount: report.midPanelViolationCount,
        slices: report.slices,
        panelSpans: report.panelSpans,
      },
      null,
      2,
    );
    triggerStoryTextDownload(`${safeBaseName}-mobile-preflight-slices.json`, payload);
  };

  const handleExportLocalizationTsv = () => {
    if (disabled) return;
    const tsv = buildGlobalLetteringLocalizationTsv(storyDoc);
    triggerStoryTextDownload(
      `${safeBaseName}-global-lettering-sheet.tsv`,
      tsv,
      "text/tab-separated-values;charset=utf-8",
    );
    setLocalStatusKo(bt("대사별 글자 수 한도와 효과음 번역 후보를 적은 표(.tsv)를 저장했어요. 대사 번역 칸은 비어 있어요.", "Saved a table (.tsv) with length limits per line and sound effect suggestions. The dialogue translation columns are empty."));
  };

  const totalHeight = Math.max(1, report.totalStripHeightPx);

  return (
    <section
      aria-label="375px 모바일 웹툰 프리플라이트 및 스마트 여백 분할"
      data-testid="story-webtoon-mobile-preflight-card"
      className="space-y-2.5 rounded-xl border border-line bg-panel p-3.5 text-xs [word-break:keep-all]"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-fg">
            <Smartphone className="size-4 text-accent" aria-hidden="true" />
            <span>{bt("콘티 점검 · 미리보기 저장", "Storyboard check and preview files")}</span>
          </h3>
          <span
            data-testid="story-preflight-contrast-badge"
            className="rounded-md border border-accent/40 bg-accent-soft px-2 py-0.5 font-semibold text-accent tabular-nums"
          >
            말풍선 명암비 {report.bubbleContrastRatio}:1 ({report.wcagAaaPassed ? "WCAG AAA" : "점검 필요"})
          </span>
          <span
            data-testid="story-preflight-rights-badge"
            className="inline-flex items-center gap-1 rounded-md border border-line bg-card px-2 py-0.5 font-semibold text-fg"
          >
            <ShieldCheck className="size-3.5 text-accent" aria-hidden="true" />
            <span>{report.rightsBomClean ? bt("비상업 표기 없음", "No non-commercial labels") : formatI18nTemplate(bt("비상업 표기 {count}건", "{count} non-commercial labels"), { count: report.rightsBomIssues.length })}</span>
          </span>
        </div>

        <span className="text-fg-2 tabular-nums">
          열람 {report.estimatedReadTimeSec}초 · {report.totalStripHeightPx.toLocaleString()}px
        </span>
      </header>

      <p className="leading-relaxed text-fg-2">
        {bt("이야기 카드로 그린 작은 콘티예요. 말풍선 글자는 막대로 나와요. 연재처에 올릴 원고는 편집기에서 내보내세요.", "These are small storyboards drawn from your story cards, with bars in place of the lettering. Export the finished episode from the editor.")}
      </p>

      <StoryCompliancePreflightBadge document={storyDoc} disabled={disabled} onUpdateDocument={onUpdateDocument} />

      {/* 텍스트 좌표 나열 대신 비례 세로 분할 미니맵으로 시각화 */}
      <div className="flex items-center gap-1.5 rounded-xl bg-card p-2.5" aria-label="세로 원고 여백 분할 미니맵">
        {report.slices.slice(0, 8).map((sl) => {
          const flexWeight = Math.max(1, Math.round((sl.heightPx / totalHeight) * 100));
          return (
            <div
              key={sl.sliceIndex}
              style={{ flexGrow: flexWeight }}
              className="flex min-w-0 flex-col justify-between rounded-lg border border-line bg-panel px-2 py-1.5 tabular-nums"
            >
              <span className="inline-flex items-center justify-between gap-1 font-semibold text-fg">
                <span>#{sl.sliceIndex}</span>
                <CheckCircle2 className="size-3 shrink-0 text-accent" aria-hidden="true" />
              </span>
              <span className="truncate text-fg-3">{sl.cutIds.length}컷 · {sl.heightPx}px</span>
            </div>
          );
        })}
      </div>

      {stripPreview ? (
        <div data-testid="story-vertical-strip-preview" className="space-y-2 rounded-xl border border-line bg-card p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-fg tabular-nums">
              {formatI18nTemplate(bt("콘티 세로 미리보기 ({width}×{height}px · {slices}장)", "Vertical storyboard preview ({width}×{height}px, {slices} images)"), { width: stripPreview.widthPx, height: stripPreview.heightPx, slices: stripPreview.slices.length })}
            </span>
            <button type="button" onClick={() => triggerPngDataUrlDownload(`${safeBaseName}-strip-full.png`, stripPreview.compositePngDataUrl)} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <Download className="size-3.5 text-accent" aria-hidden="true" />
              <span>{bt("미리보기 PNG 저장", "Save preview PNG")}</span>
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {stripPreview.slices.map((sl) => (
              <figure key={sl.sliceIndex} className="space-y-1 rounded-lg border border-line bg-panel p-2">
                <img src={sl.dataUrl} alt={formatI18nTemplate(bt("콘티 분할 {index}번 미리보기", "Storyboard part {index} preview"), { index: sl.sliceIndex })} className="max-h-44 w-full rounded border border-line object-contain" />
                <figcaption className="flex items-center justify-between text-xs text-fg-2 tabular-nums">
                  <span>#{sl.sliceIndex} ({sl.widthPx}×{sl.heightPx})</span>
                  <button type="button" onClick={() => triggerPngDataUrlDownload(`${safeBaseName}-slice-${sl.sliceIndex}.png`, sl.dataUrl)} className="min-h-11 px-2 font-semibold text-accent hover:underline">
                    PNG 저장
                  </button>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      ) : null}

      {thumbPack ? (
        <div data-testid="story-platform-thumbnails-preview" className="space-y-2 rounded-xl border border-line bg-card p-2.5">
          <span className="block font-semibold text-fg tabular-nums">
            {bt("썸네일 구도 미리보기", "Thumbnail layouts")} (#{thumbPack.heroCutNumber} {thumbPack.heroSceneTitle})
          </span>
          <div className="grid gap-2 sm:grid-cols-3">
            {thumbPack.thumbnails.map((th) => (
              <figure key={th.formatId} className="space-y-1 rounded-lg border border-line bg-panel p-2">
                <img src={th.dataUrl} alt={th.labelKo} className="max-h-36 w-full rounded border border-line object-contain" />
                <figcaption className="flex items-center justify-between text-xs text-fg-2 tabular-nums">
                  <span>{th.labelKo}</span>
                  <button type="button" onClick={() => triggerPngDataUrlDownload(`${safeBaseName}-${th.formatId}.png`, th.dataUrl)} className="min-h-11 px-2 font-semibold text-accent hover:underline">
                    PNG 저장
                  </button>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      ) : null}

      {mangaPages && mangaPages.length > 0 ? (
        <div data-testid="story-print-manga-preview" className="space-y-2 rounded-xl border border-line bg-card p-2.5">
          <span className="block font-semibold text-fg tabular-nums">
            {bt("콘티 B5 배치 미리보기", "Storyboard on B5 pages")} ({mangaPages.length}쪽 · {mangaPages[0]!.readingDirection === "ltr" ? "좌→우" : "우→좌"})
          </span>
          <div className="grid gap-2 sm:grid-cols-2">
            {mangaPages.map((pg) => (
              <figure key={pg.pageNumber} className="space-y-1 rounded-lg border border-line bg-panel p-2">
                <img src={pg.dataUrl} alt={formatI18nTemplate(bt("콘티 B5 {page}쪽 미리보기", "Storyboard B5 page {page} preview"), { page: pg.pageNumber })} className="max-h-52 w-full rounded border border-line object-contain" />
                <figcaption className="flex items-center justify-between text-xs text-fg-2 tabular-nums">
                  <span>{pg.pageNumber}쪽 ({pg.cutIds.length}칸 · {pg.widthPx}×{pg.heightPx})</span>
                  <button type="button" onClick={() => triggerPngDataUrlDownload(`${safeBaseName}-b5-p${pg.pageNumber}.png`, pg.dataUrl)} className="min-h-11 px-2 font-semibold text-accent hover:underline">
                    B5 PNG 저장
                  </button>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {report.denseBubbles.length > 0 ? (
            <button type="button" data-testid="story-preflight-autosplit-bubbles-btn" disabled={disabled} onClick={handleAutoSplitDenseBubbles} className={`${BTN} border-accent bg-accent text-on-accent`}>
              <Scissors className="size-3.5" aria-hidden="true" />
              <span className="tabular-nums">긴 말풍선 자동 분할 ({report.denseBubbles.length}건)</span>
            </button>
          ) : null}
          <button type="button" data-testid="story-compose-vertical-strip-btn" disabled={disabled} onClick={handleComposeVerticalStrip} className={`${BTN} border-accent/50 bg-accent-soft text-accent`}>
            <Smartphone className="size-3.5" aria-hidden="true" />
            <span>{bt("콘티 세로 미리보기", "Vertical storyboard preview")}</span>
          </button>
          <select
            aria-label={bt("미리보기를 나눌 비율", "Split ratio for the preview")}
            data-testid="story-submission-platform-select"
            disabled={disabled}
            value={platformId}
            onChange={(e) => setPlatformId(e.target.value as WebtoonSubmissionPlatformId)}
            className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg"
          >
            {(Object.keys(WEBTOON_SUBMISSION_PLATFORMS) as WebtoonSubmissionPlatformId[]).map((pid) => (
              <option key={pid} value={pid}>{WEBTOON_SUBMISSION_PLATFORMS[pid].labelKo}</option>
            ))}
          </select>
          <button type="button" data-testid="story-export-submission-master-zip-btn" disabled={disabled} onClick={handleExportSubmissionMasterZip} className={`${BTN} border-accent bg-accent text-on-accent`}>
            <Archive className="size-3.5" aria-hidden="true" />
            <span>{bt("콘티 묶음 ZIP 저장", "Save storyboard ZIP")}</span>
          </button>
        </div>

        <details className="rounded-lg border border-line bg-card">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 px-3 text-xs font-semibold text-fg-2 hover:text-fg">
            <Layers className="size-3.5 text-accent" aria-hidden="true" />
            <span>{bt("콘티를 다른 형식으로 저장 9종", "Save the storyboard in 9 other formats")}</span>
            <ChevronDown className="size-3.5" aria-hidden="true" />
          </summary>
          <div className="flex flex-wrap items-center gap-1.5 border-t border-line p-2">
            <button type="button" data-testid="story-compose-thumbnails-btn" disabled={disabled} onClick={handleComposePlatformThumbnails} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <Image className="size-3.5 text-accent" aria-hidden="true" />
              <span>{bt("썸네일 구도 3종", "3 thumbnail layouts")}</span>
            </button>
            <button type="button" data-testid="story-export-vertical-strip-psd-btn" disabled={disabled || psdBusy} onClick={() => { void handleExportVerticalPsd(); }} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <Layers className="size-3.5 text-accent" aria-hidden="true" />
              <span>{psdBusy ? bt("PSD 만드는 중…", "Creating PSD…") : bt("콘티 PSD(레이어 3장)", "Storyboard PSD (3 layers)")}</span>
            </button>
            <button type="button" data-testid="story-export-openraster-ora-btn" disabled={disabled} onClick={() => { const ora = buildEpisodeOpenRasterOraBytes(storyDoc, { scaleFactor: 0.35 }); triggerStoryOraDownload(`${safeBaseName}-layered.ora`, ora); setLocalStatusKo(bt("콘티를 레이어 4장으로 나눈 OpenRaster(.ora) 파일을 저장했어요.", "Saved the storyboard as an OpenRaster (.ora) file with 4 layers.")); }} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <Layers className="size-3.5 text-accent" aria-hidden="true" />
              <span>{bt("콘티 오픈래스터(.ora)", "Storyboard OpenRaster (.ora)")}</span>
            </button>
            <select
              aria-label="출판만화 읽기 방향"
              data-testid="story-print-manga-reading-dir"
              disabled={disabled}
              value={readingDir}
              onChange={(e) => setReadingDir(e.target.value as MangaReadingDirection)}
              className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg"
            >
              <option value="ltr">좌→우 (한국 만화)</option>
              <option value="rtl">우→좌 (일본 단행본)</option>
            </select>
            <button type="button" data-testid="story-compose-print-manga-btn" disabled={disabled} onClick={handleComposePrintMangaPages} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <BookOpen className="size-3.5" aria-hidden="true" />
              <span>{bt("콘티 B5 배치", "Storyboard on B5 pages")}</span>
            </button>
            <button type="button" data-testid="story-export-cbz-archive-btn" disabled={disabled} onClick={handleExportDigitalComicCbz} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <BookOpen className="size-3.5 text-accent" aria-hidden="true" />
              <span>{bt("콘티 전자책(.cbz)", "Storyboard e-book (.cbz)")}</span>
            </button>
            <button type="button" data-testid="story-export-localization-tsv-btn" disabled={disabled} onClick={handleExportLocalizationTsv} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <Globe className="size-3.5 text-accent" aria-hidden="true" />
              <span>{bt("번역 준비표(.tsv)", "Translation prep table (.tsv)")}</span>
            </button>
            <button
              type="button"
              data-testid="story-export-multiplane-rig-btn"
              disabled={disabled}
              onClick={() => {
                const json = buildEpisodeMultiplaneParallaxRigJson(storyDoc);
                triggerStoryTextDownload(`${safeBaseName}-2.5d-parallax-rig.json`, json);
                setLocalStatusKo("Spine · After Effects 호환 4평면 광학 보정 2.5D 패럴랙스 카메라 리그(.json)를 내려받았어요.");
              }}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <Layers className="size-3.5 text-accent" aria-hidden="true" />
              <span>2.5D 패럴랙스 리그(.json)</span>
            </button>
            <button
              type="button"
              data-testid="story-export-sha256-provenance-btn"
              disabled={disabled}
              onClick={() => {
                const json = buildStandaloneDocumentProvenanceJson(storyDoc);
                triggerStoryTextDownload(`${safeBaseName}-sha256-provenance.json`, json);
                setLocalStatusKo(bt("대본과 컷 내용을 나중에 대조할 수 있는 SHA-256 값을 저장했어요. 누가 만들었는지 증명하지는 않아요.", "Saved SHA-256 values you can compare with the script and panels later. They do not prove who made them."));
              }}
              className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
            >
              <ShieldCheck className="size-3.5 text-accent" aria-hidden="true" />
              <span>{bt("SHA-256 대조값(.json)", "SHA-256 values (.json)")}</span>
            </button>
            <button type="button" data-testid="story-preflight-export-manifest-btn" disabled={disabled} onClick={handleExportSliceManifest} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <Download className="size-3.5 text-accent" aria-hidden="true" />
              <span>분할 매니페스트(.json)</span>
            </button>
          </div>
        </details>
      </div>

      {localStatusKo ? <p role="status" className="text-fg-2">{localStatusKo}</p> : null}
    </section>
  );
}
