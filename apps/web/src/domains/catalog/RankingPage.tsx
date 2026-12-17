import "./catalog-page-controls.css";
import "./ranking-page-density.css";
import "./ranking-podium.css";

import { ArrowDown, ArrowUp, BookOpen, Calculator, Compass, GitCompare, HelpCircle, Link2, PenLine, Trophy } from "lucide-react";
import { useCallback, useState, type CSSProperties } from "react";
import { useSearchParams } from "react-router-dom";

import type { PlatformId } from "@/shared/lib/types";
import type { RankingResponse } from "@/shared/components/ranking-board-types";

import { DiscoverHubNavTabs } from "./DiscoverHubNavTabs";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { CoverCard } from "@/shared/components/cover-card";
import { RankingBoard } from "@/shared/components/ranking-board";
import { RankingMethod } from "@/shared/components/ranking-method";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { ScoreBreakdown } from "@/shared/components/score-breakdown";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useApiResource } from "@/platform/use-api-resource";
import { copyText } from "@/shared/lib/copy-text";
import { PLATFORM_LIST } from "@/shared/lib/platforms";
import { PERIODS, RANK_AXES, type RankAxis, type RankPeriod, type RankedTitle } from "@/shared/lib/ranking";
import { formatI18nTemplate, useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";
import { armTitleCoverTransition, canUseSafeCoverViewTransition } from "@/shared/navigation/title-cover-transition-name";

import { useInstallLocalSearchBridge, useLocalCatalogFallback } from "./local-catalog-fallback";

/** 시상대 자리: 가운데가 1위, 왼쪽 2위, 오른쪽 3위. */
const STEP_ORDER = [1, 0, 2] as const;

function RankMove({ delta }: { readonly delta: number }) {
  const bt = useBilingual("RankingPage");
  if (!delta) return null;
  const up = delta > 0;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className="podium__move" data-dir={up ? "up" : "down"}>
      <Icon size={14} strokeWidth={2.6} aria-hidden="true" />
      <span className="sr-only">{up ? bt(`${delta}계단 올랐어요`, `Up ${delta}`) : bt(`${-delta}계단 내려갔어요`, `Down ${-delta}`)}</span>
    </span>
  );
}

/** 1·2·3위가 크기가 다른 시상대에 올라선다. 누르면 그 순위의 근거가 펼쳐진다. */
export function RankingTopThreeSpotlight({
  items, axis, axisKey, loading = false,
}: {
  readonly items: readonly RankedTitle[];
  readonly axis: RankAxis;
  readonly axisKey: string;
  readonly loading?: boolean;
}) {
  const bt = useBilingual("RankingPage");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const top = items.slice(0, 3);
  if (top.length === 0) {
    if (!loading) return null;
    return (
      <ol aria-hidden="true" data-testid="ranking-top3-skeleton" className="podium">
        {STEP_ORDER.map((slot) => (
          <li key={slot} className="podium__place" data-place={slot + 1}>
            <span className="skeleton podium__cover-skeleton" />
            <span className="podium__step" />
          </li>
        ))}
      </ol>
    );
  }
  const expanded = top.find((entry) => entry.title.id === expandedId);
  return (
    <div data-testid="ranking-top3-spotlight" className="mb-5">
      <ol key={axisKey} className="podium" aria-label={bt("1·2·3위", "Top 3")}>
        {STEP_ORDER.filter((slot) => top[slot]).map((slot) => {
          const entry = top[slot]!;
          const open = expandedId === entry.title.id;
          return (
            <li key={entry.title.id} className="podium__place" data-place={slot + 1} style={{ "--rise-delay": `${(2 - slot) * 90}ms` } as CSSProperties}>
              <Link
                href={`/title/${entry.title.slug}`}
                aria-label={formatI18nTemplate(bt("{v0}위 {v1}", "#{v0} {v1}"), { v0: entry.rank, v1: entry.title.title })}
                viewTransition={canUseSafeCoverViewTransition()}
                onClick={(event) => armTitleCoverTransition(event.currentTarget, entry.title.slug)}
                className="podium__cover"
              >
                <CoverCard title={entry.title} size={slot === 0 ? "md" : "sm"} priority interactiveTilt as="div" titleAs="div" hideOverlayText
                  sizes={slot === 0 ? "(min-width: 1024px) 12rem, 9rem" : "(min-width: 1024px) 9rem, 6.5rem"} className="w-full" />
              </Link>
              <span className="podium__name">
                <span className="podium__title">{entry.title.title}</span>
                <RankMove delta={entry.delta} />
              </span>
              <span className="podium__step">
                <span className="podium__rank numeral" aria-hidden="true">{entry.rank}</span>
                <button
                  type="button"
                  aria-expanded={open}
                  data-testid={`ranking-top3-why-${entry.title.id}`}
                  onClick={() => setExpandedId(open ? null : entry.title.id)}
                  className="podium__why"
                  aria-label={formatI18nTemplate(bt("{v0} 왜 이 순위?", "Why is {v0} here?"), { v0: entry.title.title })}
                >
                  <HelpCircle size={16} aria-hidden="true" />
                </button>
              </span>
            </li>
          );
        })}
      </ol>
      {expanded ? (
        <div data-testid={`ranking-top3-breakdown-${expanded.title.id}`} className="mt-3 rounded-lg border border-line bg-panel p-3">
          <ScoreBreakdown title={expanded.title} axis={axis} allowAxisSwitch compact />
        </div>
      ) : null}
      {top.length >= 2 ? (
        <div className="mt-2 flex justify-end">
          <Link
            href={`/compare?a=${encodeURIComponent(top[0]!.title.slug)}&b=${encodeURIComponent(top[1]!.title.slug)}`}
            data-testid="ranking-top2-compare-link"
            className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-11 gap-1.5 rounded-lg px-3" })}
          >
            <GitCompare size={14} strokeWidth={1.6} aria-hidden="true" />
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
  const [copied, setCopied] = useState(false);
  const axis: RankAxis = RANK_AXES.find((entry) => entry.key === searchParams.get("axis"))?.key ?? "popular";
  const period: RankPeriod = PERIODS.find((entry) => entry.key === searchParams.get("period"))?.key ?? "weekly";
  const platformParam = searchParams.get("platform");
  const platformIds = new Set(PLATFORM_LIST.map((platform) => platform.id));
  const platform: PlatformId | "all" = platformIds.has(platformParam as PlatformId) ? (platformParam as PlatformId) : "all";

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

  const isJsdom = typeof navigator !== "undefined" && /jsdom/iu.test(navigator.userAgent);
  const podiumApiUrl = isJsdom
    ? null
    : `/api/ranking?axis=${encodeURIComponent(axis)}&platform=${encodeURIComponent(platform)}&period=${encodeURIComponent(period)}&type=all&limit=6`;
  const rawPodium = useApiResource<RankingResponse>(podiumApiUrl, bt("상위 순위를 불러오지 못했어요.", "Couldn't load top rankings."));
  const podium = useLocalCatalogFallback(podiumApiUrl, rawPodium);
  const topItems = podium.data?.items?.slice(0, 3) ?? [];
  const first = topItems[0];
  const shareQuery = searchParams.toString();
  const sharePath = shareQuery ? `/ranking?${shareQuery}` : "/ranking";

  const copyShareLink = async () => {
    setCopied(await copyText(`${window.location.origin}${sharePath}`));
  };

  return (
    <Container size="wide" className="ranking-page-layout py-4 sm:py-6">
      <SceneHead
        scene="podium"
        size="strip"
        title={bt("인기", "Popular")}
        titleId="ranking-title"
        corner={<DiscoverHubNavTabs current="ranking" />}
        action={{ label: bt("1위 읽기", "Read #1"), icon: BookOpen, to: first ? `/title/${first.title.slug}` : undefined, disabled: !first }}
        moreLabel={bt("더보기", "More")}
        more={[
          { label: bt("조건으로 탐색", "Explore by filters"), icon: Compass, to: "/explore" },
          { label: bt("두 작품 비교", "Compare two"), icon: GitCompare, to: "/compare" },
          { label: bt("작품 이야기", "Talk about stories"), icon: Trophy, to: "/community" },
          { id: "create", label: bt("작품 시작하기", "Start a story"), icon: PenLine, to: "/create" },
          { label: copied ? bt("주소 복사됨", "Link copied") : bt("랭킹 공유", "Share rankings"), icon: Link2, onSelect: () => void copyShareLink() },
        ]}
      />

      <section id="ranking-board" data-axis={axis} aria-labelledby="ranking-board-title" className="mt-5">
        <h2 id="ranking-board-title" className="sr-only">{bt("랭킹 보드", "Ranking board")}</h2>
        <RankingTopThreeSpotlight items={topItems} axis={axis} axisKey={`${axis}-${period}-${platform}`} loading={podium.loading} />
        <RankingBoard initialAxis={axis} initialPeriod={period} initialPlatform={platform} onQuerySync={handleRankingQuerySync} />
      </section>

      <SiteDisclosure
        className="ranking-page-support"
        icon={Calculator}
        title={bt("순위 계산법", "How it's ranked")}
        summary={formatI18nTemplate(bt("{v0}가지 관점", "{v0} views"), { v0: RANK_AXES.length })}
        bodyClassName="space-y-4 p-3 sm:p-4"
      >
        <RankingMethod />
      </SiteDisclosure>
    </Container>
  );
}
