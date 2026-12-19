/**
 * 375px 모바일 웹툰 출고 프리플라이트 & 스마트 여백 분할 카드
 * (WCAG AAA 말풍선 명암비 · 긴 대사 1클릭 호흡 분할 · 컷 관통 0건 슬라이스 매니페스트 내보내기 · Rights BOM 점검).
 */
import { CheckCircle2, Download, Scissors, ShieldCheck, Smartphone } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";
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

export function StoryWebtoonMobilePreflightCard({
  document,
  disabled = false,
  onUpdateDocument,
}: StoryWebtoonMobilePreflightCardProps) {
  const report = useMemo(() => auditWebtoonMobilePreflight(document), [document]);

  if (document.cuts.length === 0) return null;

  const handleAutoSplitDenseBubbles = () => {
    if (disabled) return;
    onUpdateDocument((prev) => {
      const res = autoSplitDenseCutDialoguesForMobile(prev);
      return res.nextDocument;
    }, `모바일에서 길었던 말풍선 ${report.denseBubbles.length}건을 한국어 호흡 단위로 깔끔하게 나눴어요.`);
  };

  const handleExportSliceManifest = () => {
    if (disabled) return;
    const payload = JSON.stringify(
      {
        schemaVersion: 1,
        kind: "toonstudio-webtoon-mobile-preflight",
        projectId: document.projectId,
        title: document.title,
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
    const safeName = (document.title.trim() || "webtoon-episode").replace(/[^가-힣A-Za-z0-9_-]+/gu, "-");
    triggerStoryTextDownload(`${safeName}-mobile-preflight-slices.json`, payload);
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
            <span>375px 모바일 웹툰 프리플라이트 · 스마트 여백 분할</span>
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

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {report.denseBubbles.length > 0 ? (
            <button
              type="button"
              data-testid="story-preflight-autosplit-bubbles-btn"
              disabled={disabled}
              onClick={handleAutoSplitDenseBubbles}
              className={`${BTN} border-accent bg-accent text-on-accent`}
            >
              <Scissors className="size-3.5" aria-hidden="true" />
              <span className="tabular-nums">긴 말풍선 호흡 자동 분할 ({report.denseBubbles.length}건)</span>
            </button>
          ) : (
            <span className="text-fg-2">모든 말풍선이 모바일 한눈 가독 길이(44자 이하) 안에 들어와 있어요.</span>
          )}
        </div>

        <button
          type="button"
          data-testid="story-preflight-export-manifest-btn"
          disabled={disabled}
          onClick={handleExportSliceManifest}
          className={`${BTN} border-line bg-card text-fg hover:bg-raised`}
        >
          <Download className="size-3.5 text-accent" aria-hidden="true" />
          <span>분할 매니페스트(.json) 내려받기</span>
        </button>
      </div>
    </section>
  );
}
