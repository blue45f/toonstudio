import type { PdfInkProfileId, PdfTrimSpecId } from "./pdf-workbench-csv";

export function PdfTrimBleedPreviewSvg({
  trimSpec,
  inkProfile,
  pageCount,
  isKo,
}: {
  readonly trimSpec: PdfTrimSpecId;
  readonly inkProfile: PdfInkProfileId;
  readonly pageCount: number;
  readonly isKo: boolean;
}) {
  return (
    <div
      data-testid="pdf-trim-bleed-preview"
      aria-label={isKo ? "재단 도련선 및 잉크 프로파일 시각 미리보기" : "Trim bleed guides and ink profile visual preview"}
      className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-card px-4 py-3"
    >
      <div className="flex items-center gap-3.5">
        <svg viewBox="0 0 92 56" fill="none" aria-hidden="true" className="h-12 w-24 shrink-0 text-fg">
          <rect
            x="4"
            y="4"
            width="84"
            height="48"
            rx="3"
            stroke="var(--color-accent)"
            strokeOpacity="0.65"
            strokeWidth="1.2"
            strokeDasharray="3 2"
          />
          {trimSpec === "a5-tankobon-spread" ? (
            <>
              <rect x="10" y="9" width="35" height="38" rx="1.5" fill="var(--color-panel)" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.2" />
              <rect x="47" y="9" width="35" height="38" rx="1.5" fill="var(--color-panel)" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.2" />
              <line x1="46" y1="8" x2="46" y2="48" stroke="var(--color-accent)" strokeWidth="1.4" />
            </>
          ) : trimSpec === "webtoon-scroll-to-page" ? (
            <>
              <rect x="24" y="8" width="44" height="40" rx="2" fill="var(--color-panel)" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1.2" />
              <line x1="20" y1="21" x2="72" y2="21" stroke="var(--color-accent)" strokeWidth="1.2" strokeDasharray="3 2" />
              <line x1="20" y1="35" x2="72" y2="35" stroke="var(--color-accent)" strokeWidth="1.2" strokeDasharray="3 2" />
            </>
          ) : (
            <>
              <rect x="22" y="8" width="48" height="40" rx="2" fill="var(--color-panel)" stroke="currentColor" strokeOpacity="0.65" strokeWidth="1.3" />
              <rect x="27" y="13" width="38" height="30" rx="1" stroke="currentColor" strokeOpacity="0.28" strokeDasharray="2 2" />
            </>
          )}
        </svg>

        <div className="space-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-1.5 font-semibold text-fg">
            <span className="rounded-md bg-accent-soft px-2 py-0.5 text-accent">
              {trimSpec === "b5-manga-bleed3mm"
                ? "B5 · +3mm"
                : trimSpec === "a5-tankobon-spread"
                  ? isKo ? "A5 펼침" : "A5 Spread"
                  : isKo ? "스크롤 분할" : "Scroll Slice"}
            </span>
            <span className="rounded-md bg-panel px-2 py-0.5 text-fg-2">
              {pageCount > 0
                ? isKo ? `${pageCount}장 적재` : `${pageCount} pages`
                : isKo ? "로컬 전용" : "Local only"}
            </span>
          </div>
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-fg-3">
            {inkProfile === "cmyk-japan-color-300pct" ? (
              <>
                <span className="size-2 rounded-full bg-cool" />
                <span className="size-2 rounded-full bg-accent" />
                <span className="size-2 rounded-full bg-warn" />
                <span className="size-2 rounded-full bg-fg" />
                <span>CMYK 300%</span>
              </>
            ) : inkProfile === "monochrome-600dpi-screentone" ? (
              <>
                <span className="size-2 rounded-full border border-fg bg-fg/40" />
                <span>600dpi Screentone</span>
              </>
            ) : (
              <>
                <span className="size-2 rounded-sm border border-accent bg-accent-soft" />
                <span>PDF/X-4 Outline</span>
              </>
            )}
          </div>
        </div>
      </div>

      <span className="rounded-full border border-line bg-panel px-2.5 py-1 font-mono text-xs text-fg-3">
        {isKo ? "무서버 브라우저 병합·분할" : "Zero-upload browser PDF"}
      </span>
    </div>
  );
}
