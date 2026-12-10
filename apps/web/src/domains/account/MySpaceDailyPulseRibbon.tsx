/**
 * MySpaceDailyPulseRibbon.tsx — `/my` 내 공간 "내 기록" 목록.
 *
 * 읽기·창작·계정 세 영역에 실제로 남은 기록을 한 줄씩 사실대로 보여 주고, 줄을 누르면 아래
 * 바로가기를 그 묶음만 보이게 거른다(다시 누르면 전체). 다음 행동은 위쪽 이어서 하기 카드와
 * 다른 곳으로 갈 때만 한 줄 더 둔다. 카드 안에 카드를 두지 않고 구분선과 여백으로만 나눈다.
 */

import { ArrowRight, BookOpen, Check, Layers, SlidersHorizontal } from "lucide-react";
import { useMemo } from "react";

import type { CreatorRecentDestination } from "@/shared/lib/creator-continuity";
import { useI18n } from "@/shared/lib/i18n";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import {
  buildMySpaceDailyPulse,
  type MySpacePulseCategory,
  type MySpacePulseRole,
} from "./my-space-daily-pulse";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("MySpaceDailyPulseRibbon", ko, en);

const DOMAIN_ICONS: Readonly<Record<MySpacePulseRole, typeof BookOpen>> = {
  reader: BookOpen,
  creator: Layers,
  account: SlidersHorizontal,
};

export interface MySpaceDailyPulseRibbonProps {
  readonly hydrated: boolean;
  readonly readsCount: number;
  readonly ratingsCount: number;
  readonly collectionsCount: number;
  readonly recentEntries: readonly CreatorRecentDestination[];
  readonly sessionStatus: string;
  readonly activeCategory: string;
  readonly onSelectCategory: (nextRole: MySpacePulseCategory) => void;
}

export function MySpaceDailyPulseRibbon({
  hydrated,
  readsCount,
  ratingsCount,
  collectionsCount,
  recentEntries,
  sessionStatus,
  activeCategory,
  onSelectCategory,
}: MySpaceDailyPulseRibbonProps) {
  useBilingualI18nRevision();
  const isKorean = useI18n((state) => state.lang.startsWith("ko"));

  const pulse = useMemo(
    () =>
      buildMySpaceDailyPulse({
        hydrated,
        readsCount,
        ratingsCount,
        collectionsCount,
        recentEntries,
        sessionStatus,
        activeCategory,
      }),
    [hydrated, readsCount, ratingsCount, collectionsCount, recentEntries, sessionStatus, activeCategory],
  );

  const normalizedActive = activeCategory.trim().toLowerCase();
  const { topAction } = pulse;

  return (
    <section
      data-testid="my-space-daily-pulse-ribbon"
      aria-labelledby="my-space-daily-pulse-heading"
      className="mt-8 border-t border-line pt-5 [word-break:keep-all]"
    >
      <h2 id="my-space-daily-pulse-heading" className="text-base font-bold tracking-tight text-fg sm:text-lg">
        {bi("내 기록", "Your records")}
      </h2>

      {topAction.duplicatesContinueCard ? null : (
        <Link
          href={topAction.href}
          data-testid="my-space-pulse-top-cta"
          className="mt-2 flex min-h-11 items-center gap-3 rounded-[var(--site-control-radius)] px-2 py-3 transition-colors duration-150 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
        >
          <BookOpen size={16} strokeWidth={1.7} aria-hidden="true" className="shrink-0 text-fg-3" />
          <span className="min-w-0 flex-1">
            <strong data-testid="my-space-pulse-top-title" className="block text-sm font-semibold leading-snug text-fg">
              {isKorean ? topAction.titleKo : topAction.titleEn}
            </strong>
            <span className="mt-0.5 block text-xs leading-relaxed text-fg-2 tabular-nums">
              {isKorean ? topAction.detailKo : topAction.detailEn}
            </span>
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-fg">
            {isKorean ? topAction.ctaKo : topAction.ctaEn}
            <ArrowRight size={14} aria-hidden="true" />
          </span>
        </Link>
      )}

      <div
        role="group"
        aria-label={bi("바로가기 묶음 고르기", "Choose a shortcut group")}
        className="mt-2 divide-y divide-line lg:grid lg:grid-cols-3 lg:gap-x-6 lg:divide-y-0"
      >
        {pulse.domains.map((domain) => {
          const Icon = DOMAIN_ICONS[domain.role];
          const pressed = domain.isActiveFilter;
          return (
            <div key={domain.role} className="py-0.5">
              <button
                type="button"
                data-testid={`my-space-pulse-mode-${domain.role}`}
                aria-pressed={pressed}
                onClick={() => onSelectCategory(normalizedActive === domain.role ? "all" : domain.role)}
                className="flex min-h-11 w-full items-start gap-3 rounded-[var(--site-control-radius)] px-2 py-3 text-left transition-colors duration-150 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-pressed:bg-raised motion-reduce:transition-none"
              >
                <Icon size={16} strokeWidth={1.7} aria-hidden="true" className="mt-0.5 shrink-0 text-fg-3" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-semibold text-fg">{bi(domain.modeLabelKo, domain.modeLabelEn)}</span>
                    {domain.isRecommended ? (
                      <span data-testid={`my-space-pulse-recommended-${domain.role}`} className="text-xs text-fg-3">
                        {bi("추천", "Suggested")}
                      </span>
                    ) : null}
                  </span>
                  <span data-testid={`my-space-pulse-summary-${domain.role}`} className="mt-0.5 text-sm text-fg-2 tabular-nums">
                    {isKorean ? domain.summaryKo : domain.summaryEn}
                  </span>
                  <span className="mt-0.5 text-xs text-fg-3 tabular-nums">
                    {isKorean ? domain.hintKo : domain.hintEn}
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 pt-0.5 text-xs font-semibold text-fg-2">
                  {pressed ? <Check size={13} aria-hidden="true" /> : null}
                  {pressed ? bi("골라 보는 중", "Showing") : bi("이 묶음만 보기", "Show only these")}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      <p data-testid="my-space-pulse-recommendation-note" className="mt-2 px-2 text-xs leading-relaxed text-fg-3">
        {isKorean ? pulse.recommendedReasonKo : pulse.recommendedReasonEn}
      </p>
    </section>
  );
}
