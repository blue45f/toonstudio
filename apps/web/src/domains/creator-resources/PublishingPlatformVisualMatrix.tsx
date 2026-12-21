import { ChevronDown, Info, Layers } from "lucide-react";
import { useState } from "react";

import { useI18n } from "@/shared/lib/i18n";

type RegionFilter = "all" | "kr" | "global";

interface PlatformPrepSpec {
  readonly id: string;
  readonly nameKo: string;
  readonly nameEn: string;
  readonly region: "kr" | "global";
  readonly badgeKo: string;
  readonly badgeEn: string;
  readonly widthChip: string;
  readonly sliceKo: string;
  readonly sliceEn: string;
  readonly colorChip: string;
  readonly widthBarPct: number;
}

const PLATFORM_PREP_SPECS: readonly PlatformPrepSpec[] = Object.freeze([
  { id: "naver-webtoon", nameKo: "네이버 웹툰", nameEn: "NAVER Webtoon", region: "kr", badgeKo: "국내", badgeEn: "KR", widthChip: "690px+", sliceKo: "세로 분할", sliceEn: "Vertical slice", colorChip: "sRGB · JPG", widthBarPct: 48 },
  { id: "kakao-webtoon", nameKo: "카카오웹툰·페이지", nameEn: "Kakao Webtoon · Page", region: "kr", badgeKo: "국내", badgeEn: "KR", widthChip: "720-1440px", sliceKo: "고해상도 세로", sliceEn: "Hi-res scroll", colorChip: "sRGB · JPG/PNG", widthBarPct: 90 },
  { id: "webtoon-canvas", nameKo: "WEBTOON Canvas", nameEn: "WEBTOON Canvas", region: "global", badgeKo: "글로벌", badgeEn: "Global", widthChip: "800x1280px", sliceKo: "슬라이스 규격", sliceEn: "Per-slice cap", colorChip: "sRGB · JPG", widthBarPct: 56 },
  { id: "lezhin-comics", nameKo: "레진코믹스", nameEn: "Lezhin Comics", region: "kr", badgeKo: "국내·글로벌", badgeEn: "KR · Global", widthChip: "720px+", sliceKo: "세로 컷 분할", sliceEn: "Long scroll", colorChip: "sRGB · JPG/PNG", widthBarPct: 52 },
  { id: "tapas", nameKo: "타파스", nameEn: "Tapas", region: "global", badgeKo: "북미", badgeEn: "US", widthChip: "940px max", sliceKo: "1280px+ 분할", sliceEn: "1280px+ slice", colorChip: "sRGB · PNG/JPG", widthBarPct: 66 },
  { id: "piccoma", nameKo: "픽코마", nameEn: "Piccoma", region: "global", badgeKo: "일본", badgeEn: "JP", widthChip: "720-1440px", sliceKo: "SMARTOON 세로", sliceEn: "SMARTOON strip", colorChip: "sRGB · JPG", widthBarPct: 86 },
]);

const REGION_FILTERS: readonly { id: RegionFilter; ko: string; en: string }[] = Object.freeze([
  { id: "all", ko: "전체 6", en: "All 6" },
  { id: "kr", ko: "국내", en: "KR" },
  { id: "global", ko: "글로벌·일본", en: "Global · JP" },
]);

const FILTER_BTN =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border px-3 py-1.5 text-xs font-semibold [word-break:keep-all] tabular-nums transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function PublishingPlatformVisualMatrix() {
  const ko = useI18n((state) => state.lang.startsWith("ko"));
  const t = (koText: string, enText: string) => (ko ? koText : enText);
  const [regionFilter, setRegionFilter] = useState<RegionFilter>("all");

  const visiblePlatforms = regionFilter === "all"
    ? PLATFORM_PREP_SPECS
    : PLATFORM_PREP_SPECS.filter((item) => item.region === regionFilter);

  return (
    <section
      aria-labelledby="publishing-platform-matrix-title"
      data-testid="publishing-platform-visual-matrix"
      className="space-y-4 rounded-2xl border border-line bg-panel p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Layers size={16} aria-hidden="true" className="shrink-0 text-accent" />
          <h2 id="publishing-platform-matrix-title" className="m-0 text-base font-bold text-fg [word-break:keep-all]">
            {t("6대 플랫폼 세로 스크롤 준비 기준", "6-Platform Vertical-Scroll Prep Matrix")}
          </h2>
          <span className="rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent tabular-nums">
            {t("sRGB 공통 · 6곳", "sRGB · 6 platforms")}
          </span>
        </div>

        <div role="group" aria-label={t("플랫폼 권역 필터", "Filter platforms by region")} className="flex flex-wrap gap-1.5">
          {REGION_FILTERS.map((entry) => {
            const active = regionFilter === entry.id;
            return (
              <button
                key={entry.id}
                type="button"
                data-testid={`platform-matrix-filter-${entry.id}`}
                aria-pressed={active}
                onClick={() => setRegionFilter(entry.id)}
                className={`${FILTER_BTN} ${
                  active
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg-2 hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {t(entry.ko, entry.en)}
              </button>
            );
          })}
        </div>
      </div>

      <div data-testid="publishing-platform-cards" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visiblePlatforms.map((platform) => (
          <article key={platform.id} data-platform-id={platform.id} className="flex min-w-0 flex-col gap-2.5 rounded-xl border border-line bg-card p-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="m-0 truncate text-sm font-semibold text-fg [word-break:keep-all]">
                {ko ? platform.nameKo : platform.nameEn}
              </h3>
              <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent [word-break:keep-all]">
                {ko ? platform.badgeKo : platform.badgeEn}
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="text-fg-2 [word-break:keep-all]">{t("가로 폭 기준", "Width band")}</span>
                <strong className="font-mono font-semibold text-fg">{platform.widthChip}</strong>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full border border-line bg-canvas" aria-hidden="true">
                <div className="h-full rounded-full bg-accent" style={{ width: `${platform.widthBarPct}%` }} />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <span className="rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-xs text-fg-2 [word-break:keep-all] tabular-nums">
                {ko ? platform.sliceKo : platform.sliceEn}
              </span>
              <span className="rounded-md border border-line bg-panel px-2 py-0.5 font-mono text-xs text-fg-2 tabular-nums">
                {platform.colorChip}
              </span>
            </div>
          </article>
        ))}
      </div>

      <p data-testid="publishing-platform-official-notice" className="m-0 flex items-start gap-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
        <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
        <span>
          {t(
            "일반 공개 기준을 정리한 준비 참고표이며, 실제 투고·출고 시 각 플랫폼의 최신 공식 접수 안내가 우선합니다.",
            "General public prep reference only. Each platform's latest official submission notice takes precedence.",
          )}
        </span>
      </p>

      <details data-testid="publishing-platform-common-checks" className="rounded-xl border border-line bg-card">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2 text-xs font-semibold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden">
          <span>{t("공통 출고 체크칩 · 375px · sRGB · 용량", "Common export checks · 375px · sRGB · file size")}</span>
          <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-fg-2" />
        </summary>
        <ul className="m-0 flex list-none flex-wrap gap-1.5 border-t border-line px-3.5 py-2.5">
          {[
            t("375px 모바일 말풍선 여백", "375px mobile balloon margin"),
            t("sRGB ICC 프로필 확인", "Verify sRGB ICC profile"),
            t("슬라이스 경계선 대사 잘림 방지", "Keep dialogue clear of slice cuts"),
          ].map((tip) => (
            <li key={tip} className="rounded-md border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 [word-break:keep-all] tabular-nums">
              {tip}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
