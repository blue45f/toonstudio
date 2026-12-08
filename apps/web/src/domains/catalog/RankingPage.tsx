import "./catalog-page-controls.css";
import "./ranking-page-density.css";
import { Calculator, Compass, GitCompare, HelpCircle, PenLine, Trophy, type LucideIcon } from "lucide-react";
import { useCallback, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";

import type { PlatformId } from "@/shared/lib/types";
import type { RankingResponse } from "@/shared/components/ranking-board-types";

import { DiscoverHubNavTabs } from "./DiscoverHubNavTabs";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { AvailabilityDots } from "@/shared/components/availability";
import { CoverCard } from "@/shared/components/cover-card";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { RankingBoard } from "@/shared/components/ranking-board";
import { RankingMethod } from "@/shared/components/ranking-method";
import { ScoreBreakdown } from "@/shared/components/score-breakdown";
import { Container } from "@/shared/components/section";
import { SharePageButton } from "@/shared/components/share-page-button";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { RatingInline } from "@/shared/components/ui/stars";
import { useApiResource } from "@/platform/use-api-resource";
import { statsAreEstimated } from "@/shared/lib/estimate";
import { genreColor, spectrumGradient } from "@/shared/lib/genre-color";
import { PLATFORM_LIST } from "@/shared/lib/platforms";
import { PERIODS, RANK_AXES, type RankAxis, type RankPeriod, type RankedTitle } from "@/shared/lib/ranking";
import {
  formatI18nTemplate,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import {
  armTitleCoverTransition,
  canUseSafeCoverViewTransition,
} from "@/shared/navigation/title-cover-transition-name";
import { useInstallLocalSearchBridge, useLocalCatalogFallback } from "./local-catalog-fallback";

/** 랭킹을 보고 난 뒤 이어지는 다음 행동 — 막다른 화면이 되지 않게 탐색·비교·커뮤니티로 잇는다. */
const NEXT_STEPS: readonly { readonly href: string; readonly icon: LucideIcon; readonly title: readonly [string, string]; readonly body: readonly [string, string] }[] = [
  { href: "/explore", icon: Compass, title: ["조건으로 탐색", "Explore by filters"], body: ["장르·태그·상태로 후보를 좁혀요", "Narrow candidates by genre, tag and status"] },
  { href: "/compare", icon: GitCompare, title: ["두 작품 비교", "Compare two"], body: ["고민되는 두 작품의 지표를 나란히", "Put two stories' signals side by side"] },
  { href: "/community", icon: Trophy, title: ["작품 이야기 나누기", "Talk about stories"], body: ["순위 속 작품의 감상을 나눠요", "Share impressions of ranked stories"] },
];

export function RankingTopThreeSpotlight({
  items,
  axis,
  axisKey,
  loading = false,
}: {
  readonly items: readonly RankedTitle[];
  readonly axis: RankAxis;
  readonly axisKey: string;
  readonly loading?: boolean;
}) {
  const bt = useBilingual("RankingPage");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (items.length === 0) {
    if (!loading) return null;
    return (
      <div
        aria-hidden="true"
        data-testid="ranking-top3-skeleton"
        className="ranking-top3-grid mb-5 w-full"
      >
        {[0, 1, 2].map((slot) => (
          <div
            key={slot}
            className={`ranking-top3-card flex min-h-[16.5rem] w-full flex-col ${slot === 0 ? "ranking-top3-card--lead" : ""}`}
          >
            <div className="ranking-top3-main">
              <div className="skeleton aspect-[3/4] w-full rounded-lg" />
              <div className="flex flex-1 flex-col gap-2.5">
                <span className="skeleton h-5 w-16 rounded" />
                <span className="skeleton h-5 w-4/5 rounded" />
                <span className="skeleton h-3.5 w-1/2 rounded" />
                <span className="skeleton mt-auto h-2 w-full rounded" />
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }
  const maxScore = Math.max(...items.map((entry) => entry.score || 1), 1);

  return (
    <div
      key={axisKey}
      data-testid="ranking-top3-spotlight"
      data-ink-stagger="panel"
      aria-label={bt("상위 3편 스포트라이트", "Top 3 spotlight")}
      className="ranking-top3-grid ink-cascade mb-5 w-full"
    >
      {items.slice(0, 3).map((entry, idx) => {
        const ratio = Math.min(100, Math.max(24, Math.round(((entry.score || 1) / maxScore) * 100)));
        const completionPct = Math.max(0, Math.min(100, Math.round(entry.title.stats.completionRate)));
        const rankText = String(entry.rank).padStart(2, "0");
        const isLead = idx === 0;
        const isExpanded = expandedId === entry.title.id;
        const primaryGenre = entry.title.genres[0];
        const podiumTint = primaryGenre ? genreColor(primaryGenre, 0.72) : undefined;
        const scoreSpectrum = spectrumGradient(entry.title.genres, 90);
        return (
          <article
            key={entry.title.id}
            style={{
              "--ink-i": idx,
              "--ink-radius": "14px",
              ...(podiumTint ? { "--podium-tint": podiumTint } : {}),
            } as CSSProperties}
            className={`ranking-top3-card ink-frame flex w-full flex-col ${isLead ? "ranking-top3-card--lead" : ""}`}
          >
            <div className="ranking-top3-main">
              <Link
                href={`/title/${entry.title.slug}`}
                aria-label={`${entry.title.title} ${bt("작품 상세", "title details")}`}
                viewTransition={canUseSafeCoverViewTransition()}
                onClick={(event) => armTitleCoverTransition(event.currentTarget, entry.title.slug)}
                className="ranking-top3-cover block w-full shrink-0"
              >
                <CoverCard
                  title={entry.title}
                  size={isLead ? "md" : "sm"}
                  priority
                  interactiveTilt
                  tint={podiumTint}
                  as="div"
                  titleAs="div"
                  hideOverlayText
                  sizes={isLead ? "(min-width: 1024px) 7.75rem, 5.5rem" : "5.5rem"}
                  className="w-full"
                />
              </Link>
              <div className="ranking-top3-body min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={`font-display tabular-nums leading-none ${isLead ? "text-2xl font-semibold text-accent" : "text-xl font-medium text-fg-2"}`}>
                    {rankText}
                  </span>
                  <span className="truncate text-xs text-fg-3">
                    {entry.title.genres.slice(0, 2).join(" · ")}
                  </span>
                </div>
                <Link
                  href={`/title/${entry.title.slug}`}
                  className="group mt-1 inline-flex min-h-11 max-w-full items-center rounded-md py-1"
                >
                  <h3 className="line-clamp-2 text-pretty text-base font-semibold leading-snug text-fg transition-colors duration-150 group-hover:text-accent [word-break:keep-all]">
                    {entry.title.title}
                  </h3>
                </Link>
                <p className="mt-0.5 truncate text-xs text-fg-2">{entry.title.author}</p>
                {isLead && entry.title.synopsis ? (
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-fg-2 break-keep">
                    {entry.title.synopsis}
                  </p>
                ) : null}

                <div className="mt-auto pt-3">
                  <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                    <span className="text-fg-3">{bt("종합 신호", "Signal index")}</span>
                    <span className="font-display tabular-nums font-medium text-fg">
                      {entry.score.toFixed(1)}
                    </span>
                  </div>
                  <div className="ranking-score-track" aria-hidden="true">
                    <span
                      className={`ranking-score-bar ink-bar-fill ${isLead ? "is-lead" : ""}`}
                      style={{
                        "--ink-i": idx,
                        "--ranking-score-spectrum": scoreSpectrum,
                        width: `${ratio}%`,
                      } as CSSProperties}
                    />
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <RatingInline
                      value={entry.title.stats.ratingAvg}
                      estimated={statsAreEstimated(entry.title)}
                      size="xs"
                    />
                    <div className="flex items-center gap-2">
                      {completionPct > 0 ? (
                        <span className="text-xs tabular-nums text-fg-3">
                          {bt("완독", "Read")} {completionPct}%
                        </span>
                      ) : null}
                      <AvailabilityDots availability={entry.title.availability} max={2} />
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-end">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      data-testid={`ranking-top3-why-${entry.title.id}`}
                      onClick={() => setExpandedId(isExpanded ? null : entry.title.id)}
                      className={`ranking-top3-why-chip inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors duration-150 active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none ${
                        isExpanded
                          ? "border-accent bg-accent-soft text-accent"
                          : "border-line bg-panel/70 text-fg-2 hover:border-accent/50 hover:text-fg"
                      }`}
                    >
                      <HelpCircle size={13} aria-hidden="true" />
                      {bt("왜 이 순위?", "Why this rank?")}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {isExpanded ? (
              <div
                data-testid={`ranking-top3-breakdown-${entry.title.id}`}
                className="border-t border-line/60 pt-3"
              >
                <ScoreBreakdown title={entry.title} axis={axis} allowAxisSwitch compact />
              </div>
            ) : null}
          </article>
        );
      })}
      {items.length >= 2 ? (
        <div className="col-span-full flex justify-end pt-1">
          <Link
            href={`/compare?a=${encodeURIComponent(items[0]!.title.slug)}&b=${encodeURIComponent(items[1]!.title.slug)}`}
            data-testid="ranking-top2-compare-link"
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 rounded-lg px-3.5" })}
          >
            <GitCompare size={14} strokeWidth={1.5} aria-hidden="true" />
            {bt("1·2위 맞비교", "Compare #1 vs #2")}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export function RankingPage() {
  useBilingualI18nRevision();
  useInstallLocalSearchBridge();
  const bt = useBilingual("RankingPage");
  const [searchParams, setSearchParams] = useSearchParams();
  const axis: RankAxis =
    RANK_AXES.find((entry) => entry.key === searchParams.get("axis"))?.key ?? "popular";
  const period: RankPeriod =
    PERIODS.find((entry) => entry.key === searchParams.get("period"))?.key ?? "weekly";
  const platformParam = searchParams.get("platform");
  const platformIds = new Set(PLATFORM_LIST.map((platform) => platform.id));
  const platform: PlatformId | "all" = platformIds.has(platformParam as PlatformId)
    ? (platformParam as PlatformId)
    : "all";

  const handleRankingQuerySync = useCallback(
    (patch: { axis?: RankAxis; period?: RankPeriod; platform?: PlatformId | "all" }) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (patch.axis !== undefined) {
            if (patch.axis === "popular") next.delete("axis");
            else next.set("axis", patch.axis);
          }
          if (patch.period !== undefined) {
            if (patch.period === "weekly") next.delete("period");
            else next.set("period", patch.period);
          }
          if (patch.platform !== undefined) {
            if (patch.platform === "all") next.delete("platform");
            else next.set("platform", patch.platform);
          }
          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [setSearchParams],
  );

  const isJsdom =
    typeof navigator !== "undefined" && /jsdom/iu.test(navigator.userAgent);
  const podiumApiUrl = isJsdom
    ? null
    : `/api/ranking?axis=${encodeURIComponent(axis)}&platform=${encodeURIComponent(platform)}&period=${encodeURIComponent(period)}&type=all&limit=6`;
  const rawPodium = useApiResource<RankingResponse>(
    podiumApiUrl,
    bt("상위 순위를 불러오지 못했어요.", "Couldn't load top rankings."),
  );
  const podium = useLocalCatalogFallback(podiumApiUrl, rawPodium);
  const topItems = podium.data?.items?.slice(0, 3) ?? [];
  const shareQuery = searchParams.toString();
  const sharePath = shareQuery ? `/ranking?${shareQuery}` : "/ranking";

  return (
    <PageEntrance variant="slide">
    <Container size="wide" className="ranking-page-layout py-6 sm:py-8">
      <div className="ranking-page-heading-wrap mb-5 flex flex-wrap items-start justify-between gap-4">
        <header className="min-w-0 flex-1">
          <h1 data-ink="line" className="text-2xl font-semibold tracking-tight text-fg [word-break:keep-all] sm:text-3xl">
            {bt("통합 랭킹", "Rankings")}
          </h1>
          <p className="mt-4 text-sm text-fg-2">{bt("여덟 가지 관점으로 작품을 찾아보세요.", "Find stories from eight perspectives.")}</p>
        </header>
      </div>

      <DiscoverHubNavTabs current="ranking" className="mb-5" />

      <section id="ranking-board" aria-labelledby="ranking-board-title">
        <h2 id="ranking-board-title" className="sr-only">{bt("랭킹 보드", "Ranking board")}</h2>
        <RankingTopThreeSpotlight
          items={topItems}
          axis={axis}
          axisKey={`${axis}-${period}-${platform}`}
          loading={podium.loading}
        />
        <RankingBoard
          initialAxis={axis}
          initialPeriod={period}
          initialPlatform={platform}
          onQuerySync={handleRankingQuerySync}
        />
      </section>

      <SiteDisclosure
        className="ranking-page-support"
        icon={Calculator}
        title={bt("순위는 어떻게 계산하나요?", "How is the ranking calculated?")}
        summary={formatI18nTemplate(bt("{v0}가지 관점의 산식과 집계 기준·데이터 한계를 한곳에서 확인하세요.", "See the formulas, weighing criteria, and data limits behind the {v0} views in one place."), { v0: RANK_AXES.length })}
        bodyClassName="space-y-4 p-3 sm:p-4"
      >
        <RankingMethod />
      </SiteDisclosure>

      <SiteDisclosure
        className="ranking-page-support"
        icon={Compass}
        title={bt("다른 화면 · 공유", "Related pages · Share")}
        summary={bt("작품 찾기의 다른 화면으로 가거나 이 랭킹을 공유해요.", "Go to other discovery pages or share this ranking.")}
        bodyClassName="space-y-4 p-3 sm:p-4 [&_button]:min-h-11 [&_a]:min-h-11"
      >
        <SiteContextualSubNav pathnameOverride="/ranking" />

        <div className="flex flex-wrap items-center gap-2 border-t border-line/70 pt-3">
          <Link
            href="/create"
            data-testid="ranking-create-bridge"
            className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 gap-1.5 rounded-lg px-4" })}
          >
            <PenLine size={14} strokeWidth={1.5} aria-hidden="true" />
            {bt("작품 시작하기", "Start a story")}
          </Link>
          <SharePageButton path={sharePath} text={bt("툰스튜디오 통합 랭킹", "ToonStudio rankings")} label={bt("랭킹 공유", "Share rankings")} />
        </div>
      </SiteDisclosure>
      <nav className="ranking-page-next-actions" aria-label={bt("랭킹 다음 행동", "After the ranking")}>
        {NEXT_STEPS.map((step) => (
          <Link key={step.href} href={step.href} className="ranking-page-next-link ink-arrow">
            <step.icon size={16} strokeWidth={1.5} aria-hidden="true" />
            <span>{bt(...step.title)}</span>
            <span className="sr-only">{bt(...step.body)}</span>
          </Link>
        ))}
      </nav>

    </Container>
    </PageEntrance>
  );
}
