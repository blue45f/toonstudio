import "./catalog-page-controls.css";
import "./ranking-page-density.css";
import { Calculator, Check, ChevronDown, Compass, GitCompare, Headphones, HelpCircle, PenLine, Play, Share2, Trophy, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";

import type { RankingResponse } from "@/shared/components/ranking-board-types";
import type { PlatformId } from "@/shared/lib/types";

import { DiscoverHubNavTabs } from "./DiscoverHubNavTabs";
import { useInstallLocalSearchBridge, useLocalCatalogFallback } from "./local-catalog-fallback";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { AvailabilityDots } from "@/shared/components/availability";
import { CoverCard } from "@/shared/components/cover-card";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { RankingBoard } from "@/shared/components/ranking-board";
import { RankingMethod } from "@/shared/components/ranking-method";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { ScoreBreakdown } from "@/shared/components/score-breakdown";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { RatingInline } from "@/shared/components/ui/stars";
import { useApiResource } from "@/platform/use-api-resource";
import { statsAreEstimated } from "@/shared/lib/estimate";
import { genreColor, spectrumGradient } from "@/shared/lib/genre-color";
import {
  formatI18nTemplate,
  getActiveI18nLocale,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { PLATFORM_LIST } from "@/shared/lib/platforms";
import { PERIODS, RANK_AXES, type RankAxis, type RankPeriod, type RankedTitle } from "@/shared/lib/ranking";
import Link from "@/shared/navigation/router-link";
import {
  armTitleCoverTransition,
  canUseSafeCoverViewTransition,
} from "@/shared/navigation/title-cover-transition-name";
import { SpectacleCountUp } from "@/shared/showcase-ui/ShowcaseCountUp";

type RankingDomainPigment = "draw" | "3d" | "character" | "market" | "collab";

const AXIS_DOMAIN_MAP: Readonly<Record<RankAxis, RankingDomainPigment>> = {
  popular: "draw",
  trending: "draw",
  favorites: "character",
  rating: "market",
  hidden: "collab",
  binge: "3d",
  completed: "market",
  rookie: "character",
};

const DOMAIN_PIGMENTS: Readonly<Record<RankingDomainPigment, { readonly main: string; readonly soft: string; readonly border: string }>> = {
  draw: { main: "var(--spectrum-pigment-draw)", soft: "var(--spectrum-pigment-draw-soft)", border: "var(--spectrum-pigment-draw-border)" },
  "3d": { main: "var(--spectrum-pigment-3d)", soft: "var(--spectrum-pigment-3d-soft)", border: "var(--spectrum-pigment-3d-border)" },
  character: { main: "var(--spectrum-pigment-character)", soft: "var(--spectrum-pigment-character-soft)", border: "var(--spectrum-pigment-character-border)" },
  market: { main: "var(--spectrum-pigment-market)", soft: "var(--spectrum-pigment-market-soft)", border: "var(--spectrum-pigment-market-border)" },
  collab: { main: "var(--spectrum-pigment-collab)", soft: "var(--spectrum-pigment-collab-soft)", border: "var(--spectrum-pigment-collab-border)" },
};

const MEDAL_CRESTS: readonly {
  readonly tierKo: string;
  readonly tierEn: string;
  readonly domain: RankingDomainPigment;
}[] = [
  { tierKo: "1위 골드", tierEn: "#1 Gold", domain: "character" },
  { tierKo: "2위 실버", tierEn: "#2 Silver", domain: "3d" },
  { tierKo: "3위 브론즈", tierEn: "#3 Bronze", domain: "draw" },
];

const RANKING_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["ranking-transparent"];
const RANKING_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-discover-ranking-cuts")
  ?? NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];

function PodiumMedalCrest({ rank, idx }: { readonly rank: number; readonly idx: number }) {
  const bt = useBilingual("RankingPage");
  const crest = MEDAL_CRESTS[idx] ?? MEDAL_CRESTS[2]!;
  const pigment = DOMAIN_PIGMENTS[crest.domain];
  const rankText = String(rank).padStart(2, "0");
  return (
    <span
      data-testid={`ranking-medal-crest-${idx + 1}`}
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold text-fg"
      style={{ borderColor: pigment.border, backgroundColor: pigment.soft }}
    >
      <svg viewBox="0 0 18 18" width={16} height={16} aria-hidden="true" className="shrink-0">
        <path d="M5 1.5h3l1 4.2-2.6 1.2L5 1.5Z" fill={pigment.main} opacity="0.72" />
        <path d="M13 1.5h-3l-1 4.2 2.6 1.2L13 1.5Z" fill={pigment.main} opacity="0.92" />
        <circle cx="9" cy="11.2" r="5.2" fill="var(--color-card)" stroke={pigment.main} strokeWidth="1.8" />
        <circle cx="9" cy="11.2" r="2.2" fill={pigment.main} />
      </svg>
      <span className={`font-display tabular-nums leading-none ${idx === 0 ? "text-base font-bold" : "text-sm font-semibold"}`}>
        {rankText}
      </span>
      <span className="sr-only">{bt(crest.tierKo, crest.tierEn)}</span>
    </span>
  );
}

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
  const axisDomain = AXIS_DOMAIN_MAP[axis];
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
      data-spectrum-domain={axisDomain}
      aria-label={bt("상위 3편 스포트라이트", "Top 3 spotlight")}
      className="ranking-top3-grid ink-cascade mb-5 w-full"
    >
      {items.slice(0, 3).map((entry, idx) => {
        const ratio = Math.min(100, Math.max(2, Math.round(((entry.score || 1) / maxScore) * 100)));
        const completionPct = Math.max(0, Math.min(100, Math.round(entry.title.stats.completionRate)));
        const isLead = idx === 0;
        const isExpanded = expandedId === entry.title.id;
        const primaryGenre = entry.title.genres[0];
        const podiumTint = primaryGenre ? genreColor(primaryGenre, 0.72) : undefined;
        const scoreSpectrum = spectrumGradient(entry.title.genres, 90);
        const crestDomain = (MEDAL_CRESTS[idx] ?? MEDAL_CRESTS[2]!).domain;
        const crestPigment = DOMAIN_PIGMENTS[crestDomain];
        return (
          <article
            key={entry.title.id}
            data-spectrum-domain={crestDomain}
            style={{
              "--ink-i": idx,
              "--ink-radius": "14px",
              "--spectrum-domain-pigment": podiumTint ?? crestPigment.main,
              "--spectrum-domain-pigment-soft": crestPigment.soft,
              "--spectrum-domain-pigment-border": crestPigment.border,
              ...(podiumTint ? { "--podium-tint": podiumTint } : {}),
            } as CSSProperties}
            className={`ranking-top3-card atelier-chromatic-card ink-frame flex w-full flex-col ${isLead ? "ranking-top3-card--lead" : ""}`}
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
                <div className="flex items-center justify-between gap-2">
                  <PodiumMedalCrest rank={entry.rank} idx={idx} />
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
                    <SpectacleCountUp
                      value={entry.score}
                      decimals={1}
                      duration={700}
                      className="font-display text-sm font-semibold tabular-nums text-fg"
                    />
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
  const [copiedShare, setCopiedShare] = useState(false);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const axis: RankAxis =
    RANK_AXES.find((entry) => entry.key === searchParams.get("axis"))?.key ?? "popular";
  const period: RankPeriod =
    PERIODS.find((entry) => entry.key === searchParams.get("period"))?.key ?? "weekly";
  const platformParam = searchParams.get("platform");
  const platformIds = new Set(PLATFORM_LIST.map((platform) => platform.id));
  const platform: PlatformId | "all" = platformIds.has(platformParam as PlatformId)
    ? (platformParam as PlatformId)
    : "all";
  const axisDomain = AXIS_DOMAIN_MAP[axis];
  const axisPigment = DOMAIN_PIGMENTS[axisDomain];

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
  const leadTitle = topItems[0]?.title ?? null;
  const shareQuery = searchParams.toString();
  const sharePath = shareQuery ? `/ranking?${shareQuery}` : "/ranking";

  const copyShareUrl = async () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${sharePath}`;
    try {
      await navigator.clipboard?.writeText?.(url);
      setCopiedShare(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      setCopiedShare(false);
    }
  };

  const moreItems: MoreItem[] = [
    { label: bt("조건으로 탐색", "Explore by filters"), icon: Compass, to: "/explore" },
    { label: bt("두 작품 비교", "Compare two"), icon: GitCompare, to: "/compare" },
    { label: bt("작품 이야기 나누기", "Talk about stories"), icon: Trophy, to: "/community" },
    { label: bt("작품 시작하기", "Start a story"), icon: PenLine, to: "/create" },
    {
      label: copiedShare ? bt("링크 복사됨", "Link copied") : bt("랭킹 공유", "Share rankings"),
      icon: copiedShare ? Check : Share2,
      onSelect: () => void copyShareUrl(),
    },
  ];

  return (
    <PageEntrance variant="slide">
      <Container size="wide" className="ranking-page-layout py-5 sm:py-7">
        <SceneHead
          scene="podium"
          title={bt("인기", "Popular")}
          titleId="ranking-title"
          className="mb-4"
          action={
            leadTitle
              ? { label: bt("1위 읽기", "Read #1"), icon: Trophy, to: `/title/${leadTitle.slug}` }
              : { label: bt("1위 읽기", "Read #1"), icon: Trophy, onSelect: () => undefined, disabled: true }
          }
          more={moreItems}
          moreLabel={bt("더보기", "More")}
        />

        <DiscoverHubNavTabs current="ranking" className="mb-5" />

        <div className="mb-5">
          <AtelierPageVisualHero
            testId="ranking-atelier-visual-hero"
            imageSrc={RANKING_HERO.src}
            imageAlt={bt(RANKING_HERO.altKo, RANKING_HERO.altEn)}
            eyebrow={bt(RANKING_HERO.eyebrowKo, RANKING_HERO.eyebrowEn)}
            title={bt(RANKING_HERO.titleKo, RANKING_HERO.titleEn)}
            subtitle={bt(RANKING_HERO.subtitleKo, RANKING_HERO.subtitleEn)}
            chips={RANKING_HERO.chips.map((chip) => ({
              label: bt(chip.labelKo, chip.labelEn),
              value: bt(chip.valueKo, chip.valueEn),
            }))}
            actions={
              RANKING_AUDIO_GUIDE ? (
                <div className="grid w-full gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-testid="ranking-audio-guide-toggle"
                      aria-pressed={heroAudioOpen}
                      onClick={() => setHeroAudioOpen((open) => !open)}
                      className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                        heroAudioOpen
                          ? "border-accent bg-accent text-on-accent"
                          : "border-line bg-panel text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                      }`}
                    >
                      {heroAudioOpen ? (
                        <X size={14} aria-hidden="true" className="shrink-0" />
                      ) : (
                        <Play size={14} aria-hidden="true" className="shrink-0" />
                      )}
                      <Headphones size={14} aria-hidden="true" className="shrink-0" />
                      <span>
                        {heroAudioOpen
                          ? bt("오디오 가이드 닫기", "Close audio guide")
                          : bt("투명 랭킹 오디오 가이드 듣기", "Listen to transparent ranking audio guide")}
                      </span>
                    </button>
                  </div>
                  {heroAudioOpen ? (
                    <div
                      data-testid="ranking-audio-guide-slot"
                      className="grid gap-1.5 rounded-xl border border-accent/40 bg-panel p-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-fg">
                          {bt(RANKING_AUDIO_GUIDE.titleKo, RANKING_AUDIO_GUIDE.titleEn)}
                        </span>
                        <span className="rounded-md border border-line bg-card px-2 py-0.5 font-mono text-[11px] text-accent">
                          {bt(RANKING_AUDIO_GUIDE.badgeKo, RANKING_AUDIO_GUIDE.badgeEn)}
                        </span>
                      </div>
                      <audio
                        controls
                        preload="none"
                        src={RANKING_AUDIO_GUIDE.src}
                        aria-label={bt(RANKING_AUDIO_GUIDE.titleKo, RANKING_AUDIO_GUIDE.titleEn)}
                        className="w-full"
                      >
                        <track
                          kind="captions"
                          src={RANKING_AUDIO_GUIDE.captionsSrc}
                          srcLang="ko"
                          label={bt("한국어 자막", "Korean captions")}
                          default
                        />
                      </audio>
                    </div>
                  ) : null}
                </div>
              ) : null
            }
          />
        </div>

        <section
          id="ranking-board"
          data-spectrum-domain={axisDomain}
          aria-labelledby="ranking-board-title"
          style={{
            "--spectrum-domain-pigment": axisPigment.main,
            "--spectrum-domain-pigment-soft": axisPigment.soft,
            "--spectrum-domain-pigment-border": axisPigment.border,
            borderTopColor: axisPigment.main,
          } as CSSProperties}
          className="border-t-2 pt-4"
        >
          <h2 id="ranking-board-title" className="sr-only">{bt("랭킹 보드", "Ranking board")}</h2>
          <RankingTopThreeSpotlight
            items={topItems}
            axis={axis}
            axisKey={`${axis}-${period}-${platform}`}
            loading={podium.loading}
          />
          <SurfaceTelemetryAudioHud
            className="mb-4"
            testId="ranking-telemetry-hud"
            audioButtonTestId="ranking-telemetry-audio-btn"
            locale={getActiveI18nLocale().startsWith("ko") ? "ko" : "en"}
            title={bt("통합 랭킹 신호 매트릭스", "Unified ranking signal matrix")}
            summaryBadge={platform === "all" ? bt("전체 플랫폼", "All platforms") : platform.toUpperCase()}
            segments={[
              { id: "axes", label: bt("분석 관점", "Perspectives"), value: RANK_AXES.length, tone: "accent" },
              { id: "periods", label: bt("집계 주기", "Periods"), value: PERIODS.length, tone: "cool" },
              { id: "platforms", label: bt("연동 플랫폼", "Platforms"), value: PLATFORM_LIST.length, tone: "good" },
            ]}
          />
          <RankingBoard
            initialAxis={axis}
            initialPeriod={period}
            initialPlatform={platform}
            onQuerySync={handleRankingQuerySync}
          />
        </section>

        <details className="ranking-page-support group mt-6 rounded-2xl border border-line bg-panel/60">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden">
            <span className="inline-flex min-w-0 flex-wrap items-center gap-2 [word-break:keep-all]">
              <Calculator size={16} className="shrink-0 text-accent" aria-hidden="true" />
              <span>{bt("순위는 어떻게 계산하나요?", "How is the ranking calculated?")}</span>
              <span className="text-xs font-normal text-fg-3">
                {formatI18nTemplate(
                  bt("{v0}가지 관점의 산식과 집계 기준", "{v0} perspectives & weighing criteria"),
                  { v0: RANK_AXES.length },
                )}
              </span>
            </span>
            <ChevronDown size={16} className="shrink-0 text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          <div className="border-t border-line p-3 sm:p-4">
            <RankingMethod />
          </div>
        </details>
      </Container>
    </PageEntrance>
  );
}
