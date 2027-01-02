import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { restStatusText } from "../rest-status-i18n";
import { publicCatalogFetch } from "@/platform/api";
import {
  AlertCircle,
  BookOpen,
  Flag,
  Flame,
  ArrowUpRight,
  FunctionSquare,
  Gem,
  Grid2X2,
  Heart,
  LayoutGrid,
  LayoutList,
  RefreshCw,
  Rows3,
  Sprout,
  Star,
  TrendingUp,
  Waves,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType } from "react";

import { PlatformTags } from "./availability";
import { InfiniteScrollFooter } from "./infinite-scroll-footer";
import {
  RankRow,
  MiniPoster,
  RANK_ENTRY_STAGGER_CAP,
  RANK_ENTRY_STAGGER_STEP_MS,
} from "./rank-row";
import { RANK_AXIS_EN } from "./ranking-axis-names";
import { SignalWorkbench } from "./ranking-board-signal";
import { completeRankingInsights } from "./ranking-insights";
import { RankingPeriodSelect, RankingPrimaryControls } from "./ranking-primary-controls";
import { RankingSkeleton } from "./ranking-board-skeleton";
import { LoadErrorLine } from "./feedback/load-error-line";
import { metricFor, formatUpdatedAt } from "./ranking-board-utils";
import { StaggerReveal } from "./stagger-reveal";
import { TitleCard } from "./title-card";
import { TitleFilterPanel } from "./title-filter-panel";
import { Segmented } from "./ui/segmented";
import { Select } from "./ui/select";
import { RatingInline } from "./ui/stars";

import type { View, LoadState, RankingMeta, RankingInsights, RankingResponse } from "./ranking-board-types";
import type { WorkType, PlatformId, Pricing, SerialStatus } from "@/shared/lib/types";

import { useInfiniteScrollSentinel } from "@/shared/hooks/use-infinite-scroll-sentinel";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { genreEn, PLATFORM_EN } from "@/shared/lib/catalog-names-en";
import { ratingIsEstimated, statsAreEstimated } from "@/shared/lib/estimate";
import { PLATFORM_LIST } from "@/shared/lib/platforms";
import {
  RANK_AXES,
  axisMeta,
  rankingItemListJsonLd,
  type RankedTitle,
  type RankAxis,
  type RankPeriod,
} from "@/shared/lib/ranking";
import { useSavedTitleIds } from "@/shared/lib/store";
import { GENRES } from "@/shared/lib/taxonomy";
import { applyTitleFilters, countActiveTitleFilters, EMPTY_TITLE_FILTERS } from "@/shared/lib/title-filters";
import { useRememberedFilters } from "@/shared/lib/use-remembered-filters";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { useJsonLd } from "@/shared/seo/use-document-title";


const axisIcons: Record<RankAxis, ComponentType<{ size?: number; className?: string }>> = {
  popular: Flame,
  trending: TrendingUp,
  favorites: Heart,
  rating: Star,
  hidden: Gem,
  binge: Waves,
  completed: Flag,
  rookie: Sprout,
};
const RANKING_DEFAULT_LIMIT = "200";
const RANKING_MOBILE_BATCH_SIZE = 12;
const RANKING_DESKTOP_BATCH_SIZE = 16;
// 진입 스태거의 마지막 지연 — 캡 마지막 행(11번째)이 기존 수제 스태거와 같은
// 시점에 등장하도록 (캡-1)×간격으로 고정한다.
const RANK_ENTRY_STAGGER_MAX_DELAY_MS =
  (RANK_ENTRY_STAGGER_CAP - 1) * RANK_ENTRY_STAGGER_STEP_MS;
const PLATFORM_FILTER_ITEMS: { value: PlatformId | "all"; label: string; en: string }[] = [
  { value: "all", label: "전체 플랫폼", en: "All platforms" },
  ...PLATFORM_LIST.map((platform) => ({ value: platform.id, label: platform.short, en: PLATFORM_EN[platform.id] })),
];

// 자동 갱신 카운트다운 — 1초 틱 상태를 이 소형 컴포넌트 안에 격리한다.
// 이전에는 틱 상태가 보드 루트에 있어 매초 보드 전체(최대 200행)가
// 리렌더됐다. 이제 틱으로 다시 그려지는 것은 이 텍스트뿐이다.
function RefreshCountdown({ nextRefreshAt }: { nextRefreshAt: number | null }) {
  const bt = useBilingual("RankingBoard");
  const secondsUnit = bt("초", "s");
  const [countdown, setCountdown] = useState<number | null>(null);

  useEffect(() => {
    if (!nextRefreshAt) {
      setCountdown(null);
      return;
    }
    const tick = () => {
      setCountdown(Math.max(0, Math.floor((nextRefreshAt - Date.now()) / 1000)));
    };
    tick();
    const t = globalThis.setInterval(tick, 1000);
    return () => globalThis.clearInterval(t);
  }, [nextRefreshAt]);

  return <>{countdown === null ? bt("자동 갱신 대기", "pending") : `${countdown}${secondsUnit}`}</>;
}

export function RankingBoard({
  initialAxis = "popular",
  initialPeriod,
  initialPlatform = "all",
  onQuerySync,
}: {
  initialAxis?: RankAxis;
  initialPeriod?: RankPeriod;
  initialPlatform?: PlatformId | "all";
  onQuerySync?: (patch: {
    axis?: RankAxis;
    period?: RankPeriod;
    platform?: PlatformId | "all";
  }) => void;
}) {
  const bt = useBilingual("RankingBoard");
  const [axis, setAxis] = useState<RankAxis>(initialAxis);
  const [period, setPeriod] = useState<RankPeriod>(initialPeriod ?? "weekly");
  const [type, setType] = useState<WorkType | "all">("all");
  const [genre, setGenre] = useState<string>("all");
  const [platform, setPlatform] = useState<PlatformId | "all">(initialPlatform);
  // 주소 이동·뒤로 가기로 바뀐 진입 조건을 보드 선택에도 반영한다.
  useEffect(() => setAxis(initialAxis), [initialAxis]);
  useEffect(() => {
    if (initialPeriod) setPeriod(initialPeriod);
  }, [initialPeriod]);
  useEffect(() => setPlatform(initialPlatform), [initialPlatform]);
  const handleAxisChange = (nextAxis: RankAxis) => {
    setAxis(nextAxis);
    onQuerySync?.({ axis: nextAxis });
  };
  const handlePeriodChange = (nextPeriod: RankPeriod) => {
    setPeriod(nextPeriod);
    onQuerySync?.({ period: nextPeriod });
  };
  const handlePlatformChange = (nextPlatform: PlatformId | "all") => {
    setPlatform(nextPlatform);
    onQuerySync?.({ platform: nextPlatform });
  };
  const [status, setStatus] = useState<SerialStatus | "all">("all");
  const [pricing, setPricing] = useState<Pricing | "all">("all");
  const [minRating, setMinRating] = useState(0);
  const [risingOnly, setRisingOnly] = useState(false);
  const {
    filters: clientFilters,
    setFilters: setClientFilters,
    remember: rememberFilters,
    toggleRemember: toggleRememberFilters,
  } = useRememberedFilters("ranking");
  const [showFilters, setShowFilters] = useState(false);
  const savedIds = useSavedTitleIds();
  const isMobileViewport = useMediaQuery("(max-width: 639px)");
  const batchSize = isMobileViewport ? RANKING_MOBILE_BATCH_SIZE : RANKING_DESKTOP_BATCH_SIZE;
  const [view, setView] = useState<View>("list");
  const [windowLimit, setWindowLimit] = useState<number>(batchSize);
  const [ranked, setRanked] = useState<RankedTitle[]>([]);
  const [rankingMeta, setRankingMeta] = useState<RankingMeta | null>(null);
  const [insights, setInsights] = useState<RankingInsights | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const forceRefresh = useRef(false);
  const [nextRefreshAt, setNextRefreshAt] = useState<number | null>(null);

  const axisDetail = axisMeta(axis);
  // metricFor(axis)는 호출마다 새 함수를 만들므로 useMemo로 축 단위 고정한다.
  // 이 동일성이 RankRow(memo)의 props 비교를 성립시키는 전제다.
  const metric = useMemo(() => metricFor(axis), [axis]);

  // /ranking 구조화 데이터 — 현재 축의 서버 순위 상위권을 ItemList로 노출(이 보드는 랭킹 페이지 전용 마운트).
  // 구글이 JS 렌더링으로 수집해 '웹툰 랭킹' 계열 질의의 사이트 구조 이해·사이트링크 노출에 쓰인다.
  useJsonLd(rankingItemListJsonLd(ranked, axisDetail.label));

  const query = (() => {
    const params = new URLSearchParams({
      axis,
      period,
      type,
      genre,
      platform,
      status,
      pricing,
      minRating: String(minRating),
      rising: String(risingOnly),
      limit: RANKING_DEFAULT_LIMIT,
      refresh: "false",
    });
    return params.toString();
  })();

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    let timer: ReturnType<typeof globalThis.setTimeout> | null = null;

    const scheduleNext = (delayMs: number) => {
      if (!alive) return;
      if (timer !== null) globalThis.clearTimeout(timer);
      timer = globalThis.setTimeout(() => {
        timer = null;
        void load(true);
      }, delayMs);
    };

    async function load(silent = false) {
      const shouldForce = forceRefresh.current;
      setState((prev) => (silent && prev === "ready" ? "refreshing" : "loading"));
      setError(null);
      const url = new URLSearchParams(query);
      if (shouldForce) {
        url.set("refresh", "true");
      } else {
        url.delete("refresh");
      }

      try {
        const res = await publicCatalogFetch(`/api/ranking?${url.toString()}`, {
          ...(shouldForce ? { cache: "no-store" } : {}),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(restStatusText("rest.status.ranking.apiFailed", "랭킹 API 응답을 받지 못했어요."));
        const data = (await res.json()) as RankingResponse;
        if (!alive) return;
        setRanked(data.items);
        setRankingMeta(data.meta);
        setInsights(completeRankingInsights(data.insights));
        // 스냅샷 산식 운영 — 폴링 주기는 서버 refreshSeconds 기준(외부 실시간 TTL 없음).
        // 주기가 바뀌어도 첫 로드 직후 스켈레톤으로 재요청하지 않고 다음 백그라운드 갱신에만 반영한다.
        const pollMs = Math.max(30_000, Math.min(300_000, data.meta.refreshSeconds * 1000));
        setNextRefreshAt(Date.now() + pollMs);
        setState("ready");
        scheduleNext(pollMs);
      } catch (err) {
        if (!alive || controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : restStatusText("rest.status.ranking.loadFailed", "랭킹을 불러오지 못했어요."));
        setState("error");
        scheduleNext(60_000);
      } finally {
        forceRefresh.current = false;
      }
    }

    void load();
    return () => {
      alive = false;
      controller.abort();
      if (timer !== null) globalThis.clearTimeout(timer);
    };
  }, [query, refreshKey]);

  const isLoading = state === "loading";
  const isRefreshing = state === "refreshing";
  const retry = () => {
    forceRefresh.current = true;
    setRefreshKey((current) => current + 1);
  };

  // 서버가 매긴 순위/순서는 유지하고, 클라이언트 보조 필터(찜·장르·이용가)에 안 맞는 행만 숨긴다.
  const clientFilterCount = countActiveTitleFilters(clientFilters);
  // 필터 적용 결과는 입력이 바뀔 때만 재계산한다(렌더마다 Set 재생성 방지).
  const visibleIds = useMemo(
    () =>
      new Set(
        applyTitleFilters(
          ranked.map((r) => r.title),
          clientFilters,
          savedIds
        ).map((t) => t.id)
      ),
    [ranked, clientFilters, savedIds]
  );
  const visibleRanked = useMemo(
    () => (clientFilterCount > 0 ? ranked.filter((r) => visibleIds.has(r.title.id)) : ranked),
    [ranked, visibleIds, clientFilterCount]
  );
  const windowedRanked = useMemo(
    () => visibleRanked.slice(0, windowLimit),
    [visibleRanked, windowLimit]
  );

  // 축·기간·플랫폼·필터 조건이 바뀌면 첫 배치(모바일 12행 / 데스크톱 16행)부터 즉시 렌더한다.
  const batchFilterKey = `${query}|${clientFilterCount}`;
  const prevBatchFilterKeyRef = useRef(batchFilterKey);
  useEffect(() => {
    if (prevBatchFilterKeyRef.current !== batchFilterKey) {
      prevBatchFilterKeyRef.current = batchFilterKey;
      setWindowLimit(batchSize);
      return;
    }
    setWindowLimit((current) => Math.max(current, batchSize));
  }, [batchFilterKey, batchSize]);

  const hasMoreRanked =
    !isLoading
    && state !== "error"
    && visibleRanked.length > windowedRanked.length;
  const loadMoreRanked = useCallback(() => {
    setWindowLimit((prev) => Math.min(visibleRanked.length, prev + batchSize));
  }, [batchSize, visibleRanked.length]);
  const {
    sentinelRef: rankingSentinelRef,
    isEnd: isRankingEnd,
    triggerManualLoad: triggerRankingLoadMore,
  } = useInfiniteScrollSentinel({
    hasMore: hasMoreRanked,
    isLoading: isLoading || isRefreshing,
    disabled: state === "error",
    itemCount: windowedRanked.length,
    onLoadMore: loadMoreRanked,
  });

  // 수신한 플랫폼 범위 밖의 현재 선택도 남겨 조건이 조용히 바뀌지 않게 한다.
  const presentPlatforms = rankingMeta?.availablePlatforms;
  const platformItems = presentPlatforms?.length
    ? PLATFORM_FILTER_ITEMS.filter((item) => item.value === "all" || item.value === platform || presentPlatforms.includes(item.value))
    : PLATFORM_FILTER_ITEMS;
  const resetAllFilters = () => {
    setType("all");
    setGenre("all");
    setStatus("all");
    setPricing("all");
    setMinRating(0);
    setRisingOnly(false);
    setPlatform("all");
    setPeriod("weekly");
    // 주소는 한 번에 고친다. 나눠 부르면 뒤의 것이 앞의 것을 되돌린다.
    onQuerySync?.({ platform: "all", period: "weekly" });
    setClientFilters(EMPTY_TITLE_FILTERS);
  };
  const advancedFilterCount = clientFilterCount
    + Number(type !== "all") + Number(genre !== "all") + Number(status !== "all")
    + Number(pricing !== "all") + Number(minRating > 0) + Number(risingOnly)
    + Number(platform !== "all");

  return (
    <div className="ranking-board-content-first flex flex-col gap-3">
      <RankingPrimaryControls
        axis={axis}
        onAxisChange={handleAxisChange}
        filtersOpen={showFilters}
        filterCount={advancedFilterCount + Number(period !== "weekly")}
        onToggleFilters={() => setShowFilters((current) => !current)}
      />

      {showFilters && (
      <section id="ranking-client-filters" aria-label={bt("추가 랭킹 조건과 보기", "Additional ranking filters and display")} className="grid gap-3 rounded-2xl border border-line bg-panel/40 p-4 sm:p-5">
      {/* 보조 유형·조건·보기 설정은 요청할 때만 펼친다. */}
      <div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
          <RankingPeriodSelect period={period} onPeriodChange={handlePeriodChange} />
          <Segmented
            size="sm"
            value={type}
            ariaLabel={bt("작품 유형", "Work type")}
            onChange={setType}
            items={[
              { value: "all", label: bt("전체", "All") },
              { value: "webtoon", label: bt("웹툰", "Webtoon") },
              { value: "webnovel", label: bt("웹소설", "Web novel") },
            ]}
          />

        </div>
      </div>

      {/* 필터(장르·플랫폼) + 보기 방식 */}
      <div className="grid gap-3 lg:grid-cols-[1fr_auto] lg:items-start">
        <div className="grid min-w-0 gap-2 sm:flex sm:flex-wrap">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-8 items-center rounded-full border border-accent/35 bg-accent-soft px-3 text-xs font-semibold text-accent">
              {bt("장르·운영 조건", "Genre and more")}
            </span>
          </div>

          <Select
            value={genre}
            onValueChange={setGenre}
            ariaLabel={bt("장르 필터", "Genre filter")}
            triggerClassName="min-h-11 min-w-36 rounded-lg border border-line bg-card px-2.5 text-sm text-fg-2"
            options={[
              { value: "all", label: bt("전체 장르", "All genres") },
              ...GENRES.map((g) => ({ value: g, label: bt(g, genreEn(g)) })),
            ]}
          />
          <Select
            value={platform}
            onValueChange={(value) => {
              const selected = platformItems.find((item) => item.value === value);
              if (selected) handlePlatformChange(selected.value);
            }}
            ariaLabel={bt("플랫폼 필터", "Platform filter")}
            triggerClassName="min-h-11 min-w-36 rounded-lg border border-line bg-card px-2.5 text-sm text-fg-2"
            options={platformItems.map((item) => ({ value: item.value, label: bt(item.label, item.en) }))}
          />
          <details className="min-w-0 rounded-xl border border-line bg-card px-3">
            <summary className="flex min-h-11 cursor-pointer items-center text-xs font-medium">{bt("상태·가격·평점·상승 조건", "Status, price, rating, rising")}</summary>
            <div className="flex flex-wrap items-center gap-2 pb-3">
          <Segmented
            size="sm"
            value={status}
            ariaLabel={bt("연재 상태", "Status")}
            onChange={(v) => setStatus(v as SerialStatus | "all")}
            items={[
              { value: "all", label: bt("전체 상태", "Any status") },
              { value: "ongoing", label: bt("연재중", "Ongoing") },
              { value: "completed", label: bt("완결", "Completed") },
              { value: "hiatus", label: bt("휴재", "On hiatus") },
            ]}
          />
          <Segmented
            size="sm"
            value={pricing}
            ariaLabel={bt("가격", "Pricing")}
            onChange={(v) => setPricing(v as Pricing | "all")}
            items={[
              { value: "all", label: bt("전체 가격", "Any price") },
              { value: "free", label: bt("무료", "Free") },
              { value: "wait-free", label: bt("기다무", "Wait for free") },
              { value: "paid", label: bt("유료", "Paid") },
            ]}
          />
          <label className="inline-flex min-h-11 min-w-0 items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 text-xs text-fg-2 sm:justify-start">
            <Star size={14} className="text-accent" />
            <span className="whitespace-nowrap">{bt("평점", "Rating")} {minRating.toFixed(1)}+</span>
            <input
              type="range"
              min="0"
              max="5"
              step="0.1"
              value={minRating}
              onChange={(event) => setMinRating(Number(event.target.value))}
              className="h-1 w-24 accent-[oklch(0.72_0.185_42)]"
              aria-label={bt("최소 평점", "Minimum rating")}
            />
          </label>
          <button
            type="button"
            aria-pressed={risingOnly}
            onClick={() => setRisingOnly((current) => !current)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3 text-xs font-medium transition-colors",
              risingOnly
                ? "border-good/40 bg-good/10 text-good"
                : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
            )}
          >
            <TrendingUp size={14} />
            {bt("상승작", "Rising only")}
          </button>
            </div>
          </details>
        </div>
        <div className="grid min-w-0 gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-end xl:justify-end">
          <button
            type="button"
            onClick={retry}
            className="inline-flex size-11 items-center justify-center rounded-xl border border-line bg-card text-fg-2 transition-colors hover:border-line-strong hover:text-fg"
            title={bt("랭킹 새로고침", "Refresh rankings")}
            aria-label={bt("랭킹 새로고침", "Refresh rankings")}
          >
            <RefreshCw size={14} className={cn(isRefreshing && "animate-spin")} />
          </button>
          <Segmented
            size="sm"
            value={view}
            onChange={(v) => setView(v as View)}
            items={[
              { value: "list", label: <LayoutList size={15} />, hint: bt("리스트 보기", "List view") },
              { value: "poster", label: <LayoutGrid size={15} />, hint: bt("포스터 보기", "Poster view") },
              { value: "compact", label: <Rows3 size={15} />, hint: bt("컴팩트 보기", "Compact view") },
            ]}
          />
        </div>
      </div>

      {/* 보조 클라이언트 필터(내 찜·장르·이용가) — 서버 순위는 유지하고 비매칭 행만 숨김 */}
        <div>
          <TitleFilterPanel
            value={clientFilters}
            onChange={setClientFilters}
            facets={["saved", "genre", "age"]}
            savedCount={savedIds.size}
            remember={rememberFilters}
            onToggleRemember={toggleRememberFilters}
          />
        </div>
      </section>
      )}

      {/* 랭킹 — 3가지 표시 방식 */}
      {isLoading ? (
        <RankingSkeleton />
      ) : state === "error" ? (
        <LoadErrorLine
          title={restStatusText("rest.status.ranking.loadFailed", "랭킹을 불러오지 못했어요.")}
          detail={restStatusText("rest.status.ranking.loadFailedMessage", "연결 상태를 확인한 뒤 다시 시도해 주세요.")}
          onRetry={retry}
          className="py-4"
        />
      ) : visibleRanked.length === 0 ? (
        <div className="rounded-xl border border-line bg-panel/30 px-5 py-14 text-center">
          <BookOpen className="mx-auto mb-3 text-fg-3" size={24} />
          {ranked.length === 0 && advancedFilterCount === 0 ? (
            <>
              <p className="text-sm font-medium text-fg">{bt("아직 집계된 랭킹이 없어요.", "No rankings yet.")}</p>
              <p className="mt-1 text-sm text-fg-3">{bt("잠시 뒤 다시 불러와 주세요.", "Try loading again shortly.")}</p>
              <button type="button" onClick={retry} className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-fg-2 hover:bg-raised">
                {bt("다시 불러오기", "Load again")}
              </button>
            </>
          ) : (
            <>
              <p className="text-sm font-medium text-fg">{restStatusText("rest.status.ranking.emptyFiltered", "해당 조건의 작품이 없어요.")}</p>
              <p className="mt-1 text-sm text-fg-3">
                {bt(`적용 중인 조건 ${advancedFilterCount}개 때문에 결과가 비었어요. 조건을 넓히거나 모두 초기화해 보세요.`, `Nothing matches the filters you set (${advancedFilterCount}). Widen or clear them.`)}
              </p>
              <button type="button" onClick={resetAllFilters} className="mt-4 inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-4 text-sm font-semibold text-fg-2 hover:bg-raised">
                {bt("조건 모두 초기화", "Clear all filters")}
              </button>
            </>
          )}
        </div>
      ) : view === "list" ? (
        <StaggerReveal
          className="rounded-xl border border-line bg-panel/30 p-2 sm:p-3"
          stepMs={RANK_ENTRY_STAGGER_STEP_MS}
          maxDelayMs={RANK_ENTRY_STAGGER_MAX_DELAY_MS}
          limit={RANK_ENTRY_STAGGER_CAP}
          itemClassName="mb-2 last:mb-0"
        >
          {windowedRanked.map((r, i) => (
            <RankRow key={r.title.id} ranked={r} axis={axis} metric={metric} entryIndex={i} />
          ))}
        </StaggerReveal>
      ) : view === "poster" ? (
        <StaggerReveal
          className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
          stepMs={RANK_ENTRY_STAGGER_STEP_MS}
          maxDelayMs={RANK_ENTRY_STAGGER_MAX_DELAY_MS}
          limit={RANK_ENTRY_STAGGER_CAP}
        >
          {/* 진입 스태거 — TitleCard API는 그대로 두고 StaggerReveal 래퍼에 지연만 입힌다(캡 밖은 즉시). */}
          {windowedRanked.map((r, index) => (
            <TitleCard key={r.title.id} title={r.title} rank={r.rank} index={index} />
          ))}
        </StaggerReveal>
      ) : (
        <StaggerReveal
          className="grid gap-2 sm:grid-cols-2"
          stepMs={RANK_ENTRY_STAGGER_STEP_MS}
          maxDelayMs={RANK_ENTRY_STAGGER_MAX_DELAY_MS}
          limit={RANK_ENTRY_STAGGER_CAP}
        >
          {windowedRanked.map((r) => {
            const mm = metric(r.title);
            // 별점 축은 RatingInline이 ≈를 붙이므로 지표 컬럼 중복 표기를 피한다.
            const mmEstimated = statsAreEstimated(r.title) && axis !== "rating" && axis !== "hidden";
            return (
              <Link
                key={r.title.id}
                href={`/title/${r.title.slug}`}
                className="group flex h-full items-center gap-3 rounded-xl border border-line bg-card px-3 py-2 transition-colors hover:border-line-strong"
              >
                <span
                  className={cn(
                    "numeral w-7 shrink-0 text-center text-lg",
                    r.rank <= 3 ? "text-accent" : "text-fg-3"
                  )}
                >
                  {r.rank}
                </span>
                <MiniPoster title={r.title} className="w-7 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-fg group-hover:text-accent">
                    {r.title.title}
                  </span>
                  <span className="mt-1 flex items-center gap-1.5">
                    <RatingInline value={r.title.stats.ratingAvg} estimated={ratingIsEstimated(r.title)} size="xs" />
                    <PlatformTags availability={r.title.availability} max={1} />
                  </span>
                </span>
                <span className="numeral shrink-0 text-xs text-fg-2">
                  {mmEstimated && <span className="text-fg-3" aria-hidden>≈</span>}
                  {mm.value}
                </span>
              </Link>
            );
          })}
        </StaggerReveal>
      )}
      {!isLoading && state !== "error" && visibleRanked.length > 0 ? (
        <InfiniteScrollFooter
          sentinelRef={rankingSentinelRef}
          hasMore={hasMoreRanked}
          isLoading={isRefreshing}
          isEnd={isRankingEnd}
          onLoadMore={triggerRankingLoadMore}
          loadMoreLabel={bt("더 불러오기", "Load more")}
          shownCount={windowedRanked.length}
          totalCount={visibleRanked.length}
          testId="ranking-dom-windowing-bar"
          className="mt-2"
        />
      ) : null}
      <details data-testid="ranking-supporting-details" className="rounded-2xl border border-line bg-panel/40 p-4">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium [word-break:keep-all]">{bt("랭킹 신호·산식·데이터 출처", "Signals, formula and sources")}</summary>
        <div className="mt-3 flex flex-col gap-4">
          <SignalWorkbench insights={insights} meta={rankingMeta} />
          <div className="flex min-w-0 items-start gap-2.5">
            <FunctionSquare size={16} className="mt-0.5 shrink-0 text-accent" />
            <div className="min-w-0">
              <p className="text-sm font-medium text-fg [word-break:keep-all]">{bt(axisDetail.desc, RANK_AXIS_EN[axis].desc)}</p>
              <p className="mt-0.5 font-mono text-xs leading-relaxed text-fg-3">
                <span className="eyebrow mr-1.5 text-xs text-accent">{bt("산식", "Formula")}</span>
                {bt(axisDetail.formula, RANK_AXIS_EN[axis].formula)}
              </p>
              <Link
                href="/guide"
                className="mt-1 inline-flex min-h-11 items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                {bt("산정 방식 자세히 보기", "How scores are worked out")}
                <ArrowUpRight size={12} />
              </Link>
            </div>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {RANK_AXES.map((a) => {
              const active = a.key === axis;
              const Icon = axisIcons[a.key];
              return (
                <button
                  key={a.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleAxisChange(a.key)}
                  className={cn(
                    "group flex min-w-36 shrink-0 items-center gap-3 rounded-2xl border px-3.5 py-3 text-left text-sm font-medium transition-[background,border-color,color,transform,box-shadow] duration-150 ease-out-expo sm:min-w-0",
                    active
                      ? "border-accent/55 bg-accent-soft text-accent shadow-[0_10px_30px_-18px_oklch(0.72_0.185_42/0.75)]"
                      : "border-line bg-card text-fg-2 hover:-translate-y-0.5 hover:border-line-strong hover:text-fg"
                  )}
                >
                  <span
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-xl border transition-colors duration-150",
                      active ? "border-accent/45 bg-canvas/45" : "border-line bg-raised/60"
                    )}
                  >
                    <Icon size={17} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 leading-tight">
                    <span className="whitespace-nowrap">{bt(a.label, RANK_AXIS_EN[a.key].label)}</span>
                    <span className="mt-0.5 hidden truncate text-xs font-normal text-fg-3 sm:block">
                      {bt(a.desc, RANK_AXIS_EN[a.key].desc)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="space-y-2 border-t border-line/70 pt-3">
            <h3 className="text-xs font-semibold text-fg-2 [word-break:keep-all]">{bt("데이터 출처·갱신 정보", "Sources and updates")}</h3>
            <div className="flex flex-wrap items-center gap-2">
              <div
                className={cn(
                  "inline-flex min-h-11 min-w-0 items-center gap-2 rounded-full border border-line bg-card/90 px-3 text-xs text-fg-3",
                  state === "error" && "border-bad/40 bg-bad/10 text-bad"
                )}
              >
                {state === "error" ? (
                  <AlertCircle size={14} className="shrink-0" />
                ) : (
                  <Grid2X2 size={14} className="shrink-0 text-fg-2" />
                )}
                <span className="truncate">
                  {state === "error"
                    ? error
                    : bt(`스냅샷 산식 · 신뢰 ${rankingMeta?.reliability.confidence ?? 0}/100 · 업데이트 ${formatUpdatedAt(rankingMeta?.generatedAt)}`, `Snapshot formula · confidence ${rankingMeta?.reliability.confidence ?? 0}/100 · updated ${formatUpdatedAt(rankingMeta?.generatedAt, "en")}`)}
                </span>
              </div>
              <span className="inline-flex min-h-11 flex-wrap items-center rounded-xl border border-line bg-card px-3 py-1.5 text-xs text-fg-3 sm:text-sm">
                <span className="sr-only">{bt("자동 갱신 예정", "Updates automatically")}</span>
                <span aria-hidden="true" className="mr-1 text-fg">{bt("다음 갱신:", "Next update:")}</span>
                <span aria-hidden="true" className="numeral mr-1 text-fg"><RefreshCountdown nextRefreshAt={nextRefreshAt} /></span>
                {ranked.length > 0 ? (
                  <span aria-live="polite">
                    <span aria-hidden="true">·</span>
                    <span className="numeral mr-1 text-fg">{visibleRanked.length}</span>{bt("편", "titles")}
                    {clientFilterCount > 0 && <span className="ml-1 text-fg-3">/ {ranked.length}</span>}
                  </span>
                ) : null}
              </span>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
