/**
 * 375px 모바일 웹툰 출고 프리플라이트 · 스마트 여백 분할 ·
 * SDF 말풍선 세로 원고 PNG & 3레이어 회차 PSD(8BPS) · B5 출판만화 조판 · 플랫폼별 마스터 ZIP 출고 카드.
 */
import { Archive, BookOpen, CheckCircle2, Download, Globe, Image, Layers, Scissors, ShieldCheck, Smartphone } from "lucide-react";
import { useMemo, useState } from "react";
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
    setLocalStatusKo(
      `세로 통합 원고(${composed.widthPx}×${composed.heightPx}px)와 여백 안전 슬라이스 PNG ${composed.slices.length}장을 합성했어요.`,
    );
  };

  const handleComposePrintMangaPages = () => {
    if (disabled) return;
    const pages = compositePrintMangaPagesPng(storyDoc, { readingDirection: readingDir, cutsPerPage: 4 });
    setMangaPages(pages);
    setLocalStatusKo(
      `B5 출판만화 페이지 ${pages.length}쪽(${readingDir === "ltr" ? "좌→우 한국 만화" : "우→좌 일본 단행본"} 읽기 순서)을 조판했어요.`,
    );
  };

  const handleComposePlatformThumbnails = () => {
    if (disabled) return;
    const pack = compositeEpisodePlatformThumbnails(storyDoc);
    setThumbPack(pack);
    setLocalStatusKo(
      `하이라이트 #${pack.heroCutNumber} 컷(${pack.heroSceneTitle}) 초점 크롭으로 플랫폼 대표 썸네일 3종(1:1·16:10·3:4)을 합성했어요.`,
    );
  };

  const handleExportVerticalPsd = async () => {
    if (disabled || psdBusy) return;
    setPsdBusy(true);
    try {
      const psdBytes = await exportVerticalWebtoonEpisodePsdBytes(storyDoc, { scaleFactor: 0.35 });
      triggerStoryPsdDownload(`${safeBaseName}-vertical-episode.psd`, psdBytes);
      setLocalStatusKo("배경여백·컷원화·말풍선 3개 레이어가 분리된 회차 세로 원고(.psd)를 내려받았어요.");
    } catch (err) {
      setLocalStatusKo(err instanceof Error ? err.message : "세로 원고 PSD 생성에 실패했어요.");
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
    triggerStoryZipDownload(`${safeBaseName}-${platformId}-master.zip`, built.zipBytes);
    setLocalStatusKo(
      `${built.platform.labelKo} 마스터 ZIP(파일 ${built.entries.length}개 · 슬라이스 ${built.sliceCount}장 · FCPXML/OTIO/립싱크 포함)을 패키징했어요.`,
    );
  };

  const handleExportDigitalComicCbz = () => {
    if (disabled) return;
    const cbz = buildEpisodeDigitalComicCbz(storyDoc, { readingDirection: readingDir, cutsPerPage: 4 });
    triggerStoryZipDownload(`${safeBaseName}-${readingDir}.cbz`, cbz.cbzBytes);
    setLocalStatusKo(
      `비가시 저작권 워터마크(서명 ${cbz.watermarkSignatureHex} · ${cbz.coverPsnrDb}dB)와 ComicInfo.xml이 포함된 전자책(.cbz · ${cbz.pageCount}쪽)을 내려받았어요.`,
    );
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
    setLocalStatusKo("한·영·일 식자 줄바꿈 예산과 의성어·의태어 대역이 담긴 글로벌 번역표(.tsv)를 내려받았어요.");
  };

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
            <span>375px 모바일 웹툰 프리플라이트 · 세로/B5 출판 조판</span>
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
            <span>{report.rightsBomClean ? "Rights BOM 상업 출고 클린" : `권리 확인 ${report.rightsBomIssues.length}건`}</span>
          </span>
        </div>

        <span className="text-fg-2 tabular-nums">
          예상 열람 {report.estimatedReadTimeSec}초 · 세로 {report.totalStripHeightPx.toLocaleString()}px
        </span>
      </header>

      <p className="text-fg-2">{report.summaryKo}</p>

      <StoryCompliancePreflightBadge document={storyDoc} disabled={disabled} onUpdateDocument={onUpdateDocument} />

      <div className="grid gap-2 sm:grid-cols-3">
        {report.slices.slice(0, 6).map((sl) => (
          <div key={sl.sliceIndex} className="rounded-lg border border-line bg-card px-2.5 py-2 tabular-nums">
            <div className="flex items-center justify-between font-semibold text-fg">
              <span>출고 분할 #{sl.sliceIndex}</span>
              <span className="inline-flex items-center gap-1 text-accent">
                <CheckCircle2 className="size-3" aria-hidden="true" />
                <span>여백 절단</span>
              </span>
            </div>
            <p className="mt-0.5 text-fg-2">
              Y {sl.startY}–{sl.endY}px ({sl.heightPx}px · {sl.cutIds.length}컷 포함)
            </p>
          </div>
        ))}
      </div>

      {stripPreview ? (
        <div data-testid="story-vertical-strip-preview" className="space-y-2 rounded-xl border border-line bg-card p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-fg tabular-nums">
              세로 통합 원고 미리보기 ({stripPreview.widthPx}×{stripPreview.heightPx}px · 슬라이스 {stripPreview.slices.length}장)
            </span>
            <button type="button" onClick={() => triggerPngDataUrlDownload(`${safeBaseName}-strip-full.png`, stripPreview.compositePngDataUrl)} className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}>
              <Download className="size-3.5 text-accent" aria-hidden="true" />
              <span>통합 세로 PNG 저장</span>
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            {stripPreview.slices.map((sl) => (
              <figure key={sl.sliceIndex} className="space-y-1 rounded-lg border border-line bg-panel p-2">
                <img src={sl.dataUrl} alt={`세로 원고 분할 ${sl.sliceIndex}번 미리보기`} className="max-h-44 w-full rounded border border-line object-contain" />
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
            플랫폼 출고 대표 썸네일 3종 (히어로 #{thumbPack.heroCutNumber} {thumbPack.heroSceneTitle} · {thumbPack.episodeBadgeText})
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
            B5 출판만화 다단 페이지 조판 ({mangaPages.length}쪽 · {mangaPages[0]!.readingDirection === "ltr" ? "좌→우" : "우→좌"})
          </span>
          <div className="grid gap-2 sm:grid-cols-2">
            {mangaPages.map((pg) => (
              <figure key={pg.pageNumber} className="space-y-1 rounded-lg border border-line bg-panel p-2">
                <img src={pg.dataUrl} alt={`출판만화 ${pg.pageNumber}쪽 미리보기`} className="max-h-52 w-full rounded border border-line object-contain" />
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
              <span className="tabular-nums">긴 말풍선 호흡 자동 분할 ({report.denseBubbles.length}건)</span>
            </button>
          ) : (
            <span className="text-fg-2">모든 말풍선이 모바일 한눈 가독 길이(44자 이하) 안에 들어와 있어요.</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" data-testid="story-compose-thumbnails-btn" disabled={disabled} onClick={handleComposePlatformThumbnails} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
            <Image className="size-3.5 text-accent" aria-hidden="true" />
            <span>대표 썸네일 3종 합성</span>
          </button>
          <button type="button" data-testid="story-compose-vertical-strip-btn" disabled={disabled} onClick={handleComposeVerticalStrip} className={`${BTN} border-accent/50 bg-accent-soft text-accent`}>
            <Smartphone className="size-3.5" aria-hidden="true" />
            <span>세로 원고 · 분할 PNG 합성</span>
          </button>
          <button type="button" data-testid="story-export-vertical-strip-psd-btn" disabled={disabled || psdBusy} onClick={() => { void handleExportVerticalPsd(); }} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
            <Layers className="size-3.5 text-accent" aria-hidden="true" />
            <span>{psdBusy ? "PSD 직렬화 중…" : "3레이어 세로 PSD 내려받기"}</span>
          </button>
          <button type="button" data-testid="story-export-openraster-ora-btn" disabled={disabled} onClick={() => { const ora = buildEpisodeOpenRasterOraBytes(storyDoc, { scaleFactor: 0.35 }); triggerStoryOraDownload(`${safeBaseName}-layered.ora`, ora); setLocalStatusKo("Krita · GIMP 표준 4레이어 분리 OpenRaster(.ora) 원고를 내려받았어요."); }} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
            <Layers className="size-3.5 text-accent" aria-hidden="true" />
            <span>오픈래스터 다중레이어(.ora)</span>
          </button>
          <select
            aria-label="웹툰 플랫폼 출고 규격"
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
            <span>플랫폼 마스터 ZIP 출고</span>
          </button>
          <select
            aria-label="출판만화 읽기 방향"
            data-testid="story-print-manga-reading-dir"
            disabled={disabled}
            value={readingDir}
            onChange={(e) => setReadingDir(e.target.value as MangaReadingDirection)}
            className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg"
          >
            <option value="ltr">좌→우 (한국 만화)</option>
            <option value="rtl">우→좌 (일본 단행본)</option>
          </select>
          <button type="button" data-testid="story-compose-print-manga-btn" disabled={disabled} onClick={handleComposePrintMangaPages} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
            <BookOpen className="size-3.5" aria-hidden="true" />
            <span>B5 출판 페이지 조판</span>
          </button>
          <button type="button" data-testid="story-export-cbz-archive-btn" disabled={disabled} onClick={handleExportDigitalComicCbz} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
            <BookOpen className="size-3.5 text-accent" aria-hidden="true" />
            <span>디지털 만화(.cbz)</span>
          </button>
          <button type="button" data-testid="story-export-localization-tsv-btn" disabled={disabled} onClick={handleExportLocalizationTsv} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
            <Globe className="size-3.5 text-accent" aria-hidden="true" />
            <span>글로벌 식자 번역표(.tsv)</span>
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
            className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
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
              setLocalStatusKo("FIPS 180-4 SHA-256 루트 해시가 서명된 콘텐츠 출처 증명 매니페스트(.json)를 내려받았어요.");
            }}
            className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
          >
            <ShieldCheck className="size-3.5 text-accent" aria-hidden="true" />
            <span>SHA-256 출처 증명(.json)</span>
          </button>
          <button type="button" data-testid="story-preflight-export-manifest-btn" disabled={disabled} onClick={handleExportSliceManifest} className={`${BTN} border-line bg-card text-fg hover:bg-raised`}>
            <Download className="size-3.5 text-accent" aria-hidden="true" />
            <span>분할 매니페스트(.json)</span>
          </button>
        </div>
      </div>

      {localStatusKo ? <p role="status" className="text-fg-2">{localStatusKo}</p> : null}
    </section>
  );
}
