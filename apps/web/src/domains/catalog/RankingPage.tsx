import "./catalog-page-controls.css";
import "./ranking-page-density.css";
import { Calculator, Compass, GitCompare, HelpCircle, Pause, PenLine, Play, Trophy, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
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
import { buttonClass } from "@/shared/components/ui/button-utils";
import { RatingInline } from "@/shared/components/ui/stars";
import { SpectacleCountUp } from "@/shared/showcase-ui/ShowcaseCountUp";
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

const GUIDE_STEPS: readonly {
  readonly id: string;
  readonly timeSec: number;
  readonly label: readonly [string, string];
}[] = [
  { id: "axes", timeSec: 0.45, label: ["8대 관점 전환", "Switch 8 axes"] },
  { id: "podium", timeSec: 1.85, label: ["포디움 신호 비교", "Inspect podium"] },
  { id: "compare", timeSec: 3.25, label: ["맞비교·산식 확인", "Compare & formula"] },
];

/** 랭킹을 보고 난 뒤 이어지는 다음 행동 — 막다른 화면이 되지 않게 탐색·비교·커뮤니티로 잇는다. */
const NEXT_STEPS: readonly {
  readonly href: string;
  readonly icon: LucideIcon;
  readonly domain: RankingDomainPigment;
  readonly title: readonly [string, string];
  readonly body: readonly [string, string];
}[] = [
  { href: "/explore", icon: Compass, domain: "3d", title: ["조건으로 탐색", "Explore by filters"], body: ["장르·태그·상태로 후보를 좁혀요", "Narrow candidates by genre, tag and status"] },
  { href: "/compare", icon: GitCompare, domain: "character", title: ["두 작품 비교", "Compare two"], body: ["고민되는 두 작품의 지표를 나란히", "Put two stories' signals side by side"] },
  { href: "/community", icon: Trophy, domain: "collab", title: ["작품 이야기 나누기", "Talk about stories"], body: ["순위 속 작품의 감상을 나눠요", "Share impressions of ranked stories"] },
];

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

function RankingVisualGuideCard({ domain }: { readonly domain: RankingDomainPigment }) {
  const bt = useBilingual("RankingPage");
  const pigment = DOMAIN_PIGMENTS[domain];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [activeStep, setActiveStep] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      setReducedMotion(mq.matches);
      if (mq.matches && videoRef.current) {
        videoRef.current.pause();
        setPlaying(false);
      }
    };
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  const jumpToStep = (index: number) => {
    setActiveStep(index);
    const node = videoRef.current;
    const target = GUIDE_STEPS[index];
    if (node && target && !reducedMotion) {
      try {
        node.currentTime = target.timeSec;
      } catch {
        // 메타데이터 로드 전에는 현재 위치만 갱신한다.
      }
    }
  };

  const togglePlayback = () => {
    const node = videoRef.current;
    if (!node || reducedMotion) return;
    if (node.paused) {
      void node.play?.().then(() => setPlaying(true)).catch(() => setPlaying(false));
    } else {
      node.pause();
      setPlaying(false);
    }
  };

  return (
    <aside
      data-testid="ranking-visual-guide"
      data-spectrum-domain={domain}
      aria-label={bt("랭킹 차트 시각 가이드", "Ranking chart visual guide")}
      style={{
        "--spectrum-domain-pigment": pigment.main,
        "--spectrum-domain-pigment-soft": pigment.soft,
        "--spectrum-domain-pigment-border": pigment.border,
      } as CSSProperties}
      className="atelier-chromatic-card my-4 grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:items-center"
    >
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold text-fg"
            style={{ borderColor: pigment.border, backgroundColor: pigment.soft }}
          >
            <span aria-hidden="true" className="size-1.5 rounded-full" style={{ backgroundColor: pigment.main }} />
            {bt("차트 활용 가이드", "Chart guide")}
          </span>
          <strong className="text-sm font-semibold text-fg [word-break:keep-all]">
            {bt("관점을 바꾸며 순위 근거를 바로 비교해요", "Switch perspectives and inspect score signals directly")}
          </strong>
        </div>
        <div role="group" aria-label={bt("차트 가이드 구간", "Chart guide steps")} className="flex flex-wrap gap-2">
          {GUIDE_STEPS.map((step, index) => (
            <button
              key={step.id}
              type="button"
              aria-pressed={activeStep === index}
              onClick={() => jumpToStep(index)}
              className="atelier-kinetic-pill min-h-11 px-3 text-xs font-semibold text-fg [word-break:keep-all]"
            >
              <span className="font-display tabular-nums" style={{ color: pigment.main }}>0{index + 1}</span>
              <span>{bt(...step.label)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="relative overflow-hidden rounded-xl border border-line bg-panel">
        {reducedMotion ? (
          <div className="aspect-video w-full overflow-hidden">
            <img
              src="/brand/page-guides/ranking-charts-steps.webp"
              alt={bt("랭킹 차트 3단계 안내 프레임", "Three-step ranking chart guide frame")}
              width={2880}
              height={540}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover"
              style={{ objectPosition: `${activeStep * 50}% 50%` }}
            />
          </div>
        ) : (
          <div className="relative aspect-video w-full">
            <video
              ref={videoRef}
              src="/brand/page-guides/ranking-charts.mp4"
              preload="metadata"
              muted
              playsInline
              loop
              width={960}
              height={540}
              aria-label={bt("랭킹 차트 조작 안내 영상", "Ranking chart motion guide video")}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              className="h-full w-full object-cover"
            />
            <button
              type="button"
              onClick={togglePlayback}
              aria-label={playing ? bt("가이드 영상 일시정지", "Pause guide video") : bt("가이드 영상 재생", "Play guide video")}
              className="absolute bottom-2 right-2 inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-card/90 px-3 text-xs font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              <span>{playing ? bt("정지", "Pause") : bt("미리보기", "Preview")}</span>
            </button>
          </div>
        )}
      </div>
    </aside>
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
          <p className="mt-4 text-sm text-fg-2 [word-break:keep-all]">{bt("여덟 가지 관점으로 작품을 찾아보세요.", "Find stories from eight perspectives.")}</p>
        </header>
      </div>

      <DiscoverHubNavTabs current="ranking" className="mb-5" />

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
        {topItems.length > 0 ? (
          <p className="-mt-3 mb-5 text-xs text-fg-3 [word-break:keep-all]">
            {bt(
              "상위 3편은 현재 관점·기간·플랫폼 기준이에요. 아래 보드의 장르 등 세부 필터는 반영되지 않아요.",
              "The top 3 follow the current view, period, and platform. Detailed board filters below do not apply to them.",
            )}
          </p>
        ) : null}
        <RankingBoard
          initialAxis={axis}
          initialPeriod={period}
          initialPlatform={platform}
          onQuerySync={handleRankingQuerySync}
        />
      </section>

      <RankingVisualGuideCard domain={axisDomain} />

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
        summary={bt("작품 시작이나 이 랭킹을 공유할 수 있어요.", "Start a story or share this ranking.")}
        bodyClassName="space-y-4 p-3 sm:p-4 [&_button]:min-h-11 [&_a]:min-h-11"
      >
        <div className="flex flex-wrap items-center gap-2">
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
        {NEXT_STEPS.map((step) => {
          const stepPigment = DOMAIN_PIGMENTS[step.domain];
          return (
            <Link
              key={step.href}
              href={step.href}
              data-spectrum-domain={step.domain}
              style={{
                "--spectrum-domain-pigment": stepPigment.main,
                "--spectrum-domain-pigment-soft": stepPigment.soft,
                "--spectrum-domain-pigment-border": stepPigment.border,
              } as CSSProperties}
              className="ranking-page-next-link atelier-kinetic-pill ink-arrow"
            >
              <span
                aria-hidden="true"
                className="grid size-6 shrink-0 place-items-center rounded-full"
                style={{ backgroundColor: stepPigment.soft, color: stepPigment.main }}
              >
                <step.icon size={14} strokeWidth={1.7} aria-hidden="true" />
              </span>
              <span>{bt(...step.title)}</span>
              <span className="sr-only">{bt(...step.body)}</span>
            </Link>
          );
        })}
      </nav>

    </Container>
    </PageEntrance>
  );
}
