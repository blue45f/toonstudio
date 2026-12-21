/**
 * 웹툰·애니매틱 출고용 예상 연령 등급(전체/12세/15세/19세 주의) &
 * ITU-R BT.1702 광과민성 연속 점멸 안전 프리플라이트 배지 · 1클릭 자동 완화 ·
 * ISO 32000-1 PDF 1.4 스토리보드 피칭 북(`.pdf`) & ACBF 1.1/OPDS 2.0 디지털 코믹북(`.cbz`) 출고 컨트롤.
 */
import { AlertTriangle, BookOpen, FileText, ShieldAlert, ShieldCheck } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  buildEpisodeComicBookCbzBytes,
  triggerStoryCbzDownload,
} from "./story-cbz-and-opds-catalog-exporter";
import {
  buildEpisodeStoryboardPdf14Bytes,
  triggerStoryPdfDownload,
} from "./story-pdf14-storyboard-exporter";
import {
  auditEpisodePlatformCompliance,
  sanitizeEpisodeBroadcastCompliance,
} from "./story-platform-compliance-auditor";

export interface StoryCompliancePreflightBadgeProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryCompliancePreflightBadge({
  document: storyDoc,
  disabled = false,
  onUpdateDocument,
}: StoryCompliancePreflightBadgeProps) {
  const audit = useMemo(() => auditEpisodePlatformCompliance(storyDoc), [storyDoc]);

  const hasSanitizableIssue =
    !audit.photosensitiveSafe ||
    audit.findings.some((f) => f.category === "trademark-quote");

  const safeBaseName = (storyDoc.title.trim() || "webtoon-episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  const handleSanitize = () => {
    if (disabled) return;
    onUpdateDocument(
      (prev) => sanitizeEpisodeBroadcastCompliance(prev).nextDocument,
      "연속 플래시 광과민성 위험과 노출된 실존 상표 표기를 플랫폼 심의 안전 기준으로 완화했어요.",
    );
  };

  const handleExportStoryboardPdf = () => {
    if (disabled || storyDoc.cuts.length === 0) return;
    const pdfBytes = buildEpisodeStoryboardPdf14Bytes(storyDoc);
    triggerStoryPdfDownload(`${safeBaseName}-storyboard-pitch.pdf`, pdfBytes);
  };

  const handleExportComicCbz = () => {
    if (disabled || storyDoc.cuts.length === 0) return;
    const cbz = buildEpisodeComicBookCbzBytes(storyDoc);
    triggerStoryCbzDownload(`${safeBaseName}-digital-comic.cbz`, cbz.cbzBytes);
  };

  return (
    <div
      data-testid="story-compliance-preflight-bar"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 py-2 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span
          data-testid="story-compliance-rating-badge"
          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-semibold ${
            audit.predictedRating === "age-19-review" || !audit.photosensitiveSafe
              ? "border-warn/45 bg-warn/10 text-warn"
              : "border-good/45 bg-good/10 text-good"
          }`}
        >
          {audit.photosensitiveSafe ? (
            <ShieldAlert className="size-3.5" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-3.5" aria-hidden="true" />
          )}
          <span>{audit.ratingLabelKo}</span>
        </span>
        <span className="text-fg-2 tabular-nums">{audit.summaryKo}</span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {hasSanitizableIssue ? (
          <button
            type="button"
            data-testid="story-compliance-sanitize-btn"
            disabled={disabled}
            onClick={handleSanitize}
            className={`${BTN} border-accent/50 bg-accent-soft text-accent`}
          >
            <ShieldCheck className="size-3.5" aria-hidden="true" />
            <span>점멸·상표 심의 안전 자동 완화</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-cbz-archive-btn"
          disabled={disabled || storyDoc.cuts.length === 0}
          onClick={handleExportComicCbz}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <BookOpen className="size-3.5 text-accent" aria-hidden="true" />
          <span>디지털 코믹북(.cbz)</span>
        </button>

        <button
          type="button"
          data-testid="story-export-storyboard-pdf14-btn"
          disabled={disabled || storyDoc.cuts.length === 0}
          onClick={handleExportStoryboardPdf}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <FileText className="size-3.5 text-accent" aria-hidden="true" />
          <span>스토리보드 연출 북(.pdf)</span>
        </button>
      </div>
    </div>
  );
}
