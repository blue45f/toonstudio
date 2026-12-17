import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import "./catalog-page-controls.css";
import { BookmarkCheck, CalendarDays, CalendarPlus, Check, ChevronDown, Link2, RotateCcw } from "lucide-react";
import { Suspense, useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import type { PlatformId, Title, TitleCard } from "@/shared/lib/types";

import { DiscoverHubNavTabs } from "./DiscoverHubNavTabs";
import { AdultOverlay } from "@/shared/components/adult-overlay";
import { AvailabilityDots } from "@/shared/components/availability";
import { CoverImage } from "@/shared/components/cover-image";
import { EditorialCoverMotif } from "@/shared/components/editorial-cover-motif";
import { InfiniteScrollFooter } from "@/shared/components/infinite-scroll-footer";
import { MiniPoster } from "@/shared/components/rank-row";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { RatingInline } from "@/shared/components/ui/stars";
import { useInfiniteScrollSentinel } from "@/shared/hooks/use-infinite-scroll-sentinel";
import { buildSafeCoverBackground } from "@/shared/lib/cover-fallback-palette";
import { coverStandardSrcSet, isRenderableCoverUrl } from "@/shared/lib/cover-proxy";
import { statsAreEstimated } from "@/shared/lib/estimate";
import { buildWeeklyIcs, downloadIcs, titleToWeeklyIcsEvent } from "@/shared/lib/ics";
import { useSavedTitleIds } from "@/shared/lib/store";
import { WEEK_DAYS } from "@/shared/lib/taxonomy";
import {
  EMPTY_TITLE_FILTERS,
  applyTitleFilters,
  countActiveTitleFilters,
  type TitleFilterState,
} from "@/shared/lib/title-filters";
import { useRememberedFilters } from "@/shared/lib/use-remembered-filters";
import {
  formatI18nTemplate,
  getCurrentUiLocale,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { cn, kstTodayIdx } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import {
  CALENDAR_BM_FILTERS,
  runSameDocumentViewTransition,
  type CalendarBmFilterId,
} from "@/shared/navigation/webtoon-platform-router-ux-model";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { useApiResource } from "@/platform/use-api-resource";

import { CalendarFilters } from "./CalendarFilters";
import { useLocalCatalogFallback } from "./local-catalog-fallback";
import { useWeekWallDrag } from "./use-week-wall-drag";
import "./calendar-week-wall.css";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const LazyCalendarTodayPulseRibbon = lazyRetry(
  () => import("./discovery-ribbons/CalendarTodayPulseRibbon").then((m) => ({ default: m.CalendarTodayPulseRibbon })),
  "CalendarTodayPulseRibbon",
);

interface CalendarResponse {
  todayIdx: number;
  todayDay: string;
  todayCount: number;
  totalScheduled: number;
  platformCoverage: { id: PlatformId; label: string; color: string; count: number; share: number }[];
  days: { day: string; items: TitleCard[] }[];
  generatedAt: string;
}

const WEEK_DAY_LABEL: Readonly<Record<string, readonly [string, string]>> = {
  "월": ["월요일", "Monday"],
  "화": ["화요일", "Tuesday"],
  "수": ["수요일", "Wednesday"],
  "목": ["목요일", "Thursday"],
  "금": ["금요일", "Friday"],
  "토": ["토요일", "Saturday"],
  "일": ["일요일", "Sunday"],
};
const CALENDAR_DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

function parseCalendarBmQuery(raw: string | null): CalendarBmFilterId | null {
  if (!raw) return null;
  const found = CALENDAR_BM_FILTERS.find((item) => item.id === raw);
  return found ? found.id : null;
}

function buildBmFilterNextState(current: TitleFilterState, bmId: CalendarBmFilterId): TitleFilterState {
  if (bmId === "all") return { ...current, pricing: [], status: [], yearRange: null };
  if (bmId === "wait-free") return { ...current, pricing: ["wait-free"], status: [], yearRange: null };
  if (bmId === "free") return { ...current, pricing: ["free"], status: [], yearRange: null };
  if (bmId === "new") {
    const currentYear = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric" }).format(new Date()));
    return { ...current, pricing: [], status: ["ongoing"], yearRange: [currentYear - 1, currentYear] };
  }
  return { ...current, pricing: [], status: ["completed"], yearRange: null };
}

const asTitle = (card: TitleCard) => card as unknown as Title;
const asTitleList = (cards: TitleCard[]) => cards as unknown as Title[];

/** 선택한 요일의 표지 그리드 카드 — 아트워크가 색을 담고 메타는 조용히 받친다. */
function CalendarCoverTile({
  title,
  day,
  index,
}: {
  readonly title: TitleCard;
  readonly day: string;
  readonly index: number;
}) {
  const safeBackground = buildSafeCoverBackground({ cover: title.cover, genres: title.genres, angleDeg: 145 });
  const glyph = title.title.replace(/[^\p{L}\p{N}]/gu, "").charAt(0) || "T";
  const tileFallback = (
    <span
      aria-hidden="true"
      data-cover-fallback="true"
      className="relative grid size-full place-items-center overflow-hidden p-2 text-center"
    >
      <EditorialCoverMotif genres={title.genres} className="absolute inset-0 size-full text-on-scrim/30" />
      <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,transparent_20%,color-mix(in_oklch,var(--color-scrim)_72%,transparent)_100%)]" />
      <span className="relative font-display text-3xl font-bold text-on-scrim drop-shadow-[0_1px_8px_var(--color-scrim)]">
        {glyph}
      </span>
    </span>
  );

  return (
    <Link
      href={`/title/${title.slug}`}
      data-route-return-focus={`catalog-calendar:${day}:${title.id}`}
      style={{ "--ink-i": Math.min(index, 8), "--ink-radius": "12px" } as CSSProperties}
      className="ink-frame group flex flex-col gap-2 rounded-xl border border-line bg-card p-2 transition-colors duration-150 hover:border-line-strong hover:bg-raised motion-reduce:transition-none"
    >
      <span
        className="ink-cover ink-sheen relative block aspect-[3/4] w-full overflow-hidden rounded-lg bg-panel"
        style={{ background: safeBackground }}
      >
        {isRenderableCoverUrl(title.coverImage) ? (
          <CoverImage
            src={title.coverImage}
            alt=""
            priority={index < 6}
            srcSet={coverStandardSrcSet(title.coverImage)}
            sizes="(max-width: 639px) 46vw, (max-width: 1023px) 30vw, 14rem"
            fallback={tileFallback}
            className="absolute inset-0 size-full object-cover"
          />
        ) : (
          tileFallback
        )}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2 top-2 rounded-md bg-scrim/85 px-1.5 py-0.5 font-display text-xs font-medium tabular-nums text-on-scrim"
        >
          {String(index + 1).padStart(2, "0")}
        </span>
        {title.ageRating === "19" ? <AdultOverlay compact hasCover={isRenderableCoverUrl(title.coverImage)} /> : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col justify-between gap-1 px-0.5">
        <span className="line-clamp-2 text-xs font-medium leading-snug text-fg transition-colors duration-150 group-hover:text-accent [word-break:keep-all]">
          {title.title}
        </span>
        <span className="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 pt-0.5">
          <span className="whitespace-nowrap">
            <RatingInline value={title.stats.ratingAvg} estimated={statsAreEstimated(asTitle(title))} size="xs" />
          </span>
          <AvailabilityDots availability={title.availability} max={2} />
        </span>
      </span>
    </Link>
  );
}

// 주간 7열 요약 행 — 데스크톱 주간 전체 보드용 컴팩트 행.
function CalItem({ title, day, className }: { title: TitleCard; day: string; className?: string }) {
  return (
    <Link
      href={`/title/${title.slug}`}
      data-route-return-focus={`catalog-calendar:${day}:${title.id}`}
      className={cn(
        "group flex min-h-11 gap-2.5 rounded-lg p-1.5 transition-colors duration-150 hover:bg-raised motion-reduce:transition-none",
        className,
      )}
    >
      <MiniPoster title={title} className="w-9 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        <span className="line-clamp-2 text-xs font-medium leading-tight text-fg group-hover:text-accent">
          {title.title}
        </span>
        <span className="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5">
          <span className="whitespace-nowrap">
            <RatingInline value={title.stats.ratingAvg} estimated={statsAreEstimated(asTitle(title))} size="xs" />
          </span>
          <AvailabilityDots availability={title.availability} max={2} />
        </span>
      </span>
    </Link>
  );
}

function CalendarDayItems({ items, day, compact = false }: { items: TitleCard[]; day: string; compact?: boolean }) {
  const bt = useBilingual("CalendarPage");
  const locale = getCurrentUiLocale();
  const dayPair = WEEK_DAY_LABEL[day];
  const dayLabel = dayPair ? bt(...dayPair) : day;
  const [limit, setLimit] = useState(compact ? 10 : 18);
  const listId = useId();
  const visible = items.slice(0, limit);
  const pageStep = compact ? 16 : 18;
  const hasMore = limit < items.length;
  const loadMoreDayItems = useCallback(() => {
    setLimit((current) => Math.min(items.length, current + pageStep));
  }, [items.length, pageStep]);
  const {
    sentinelRef: daySentinelRef,
    isEnd: isDayEnd,
    triggerManualLoad: triggerDayLoadMore,
  } = useInfiniteScrollSentinel({
    hasMore: !compact && hasMore,
    disabled: compact,
    itemCount: visible.length,
    onLoadMore: loadMoreDayItems,
  });

  return (
    <>
      {compact ? (
        <div id={listId} className="flex flex-col gap-2">
          {visible.map((title) => (
            <CalItem key={title.id} title={title} day={day} />
          ))}
        </div>
      ) : (
        <div
          id={listId}
          data-ink-stagger="panel"
          className="ink-cascade grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6"
        >
          {visible.map((title, idx) => (
            <CalendarCoverTile key={title.id} title={title} day={day} index={idx} />
          ))}
        </div>
      )}
      {compact ? (
        items.length > 10 && (
          <div className="mt-4 border-t border-line pt-3">
            <p role="status" className="mb-2 text-xs tabular-nums text-fg-3">
              {formatI18nTemplate(bt("{v0} {v1} / {v2}편", "{v0} · {v1} / {v2} stories"), {
                v0: dayLabel,
                v1: visible.length.toLocaleString(locale),
                v2: items.length.toLocaleString(locale),
              })}
            </p>
            {hasMore && (
              <button
                type="button"
                aria-controls={listId}
                onClick={loadMoreDayItems}
                className="min-h-11 w-full rounded-lg bg-raised/70 px-3 py-2 text-xs font-medium text-fg-2 transition-colors duration-150 hover:bg-raised hover:text-fg motion-reduce:transition-none"
              >
                {formatI18nTemplate(bt("{v0} {v1}편 더 보기", "Show {v1} more on {v0}"), {
                  v0: dayLabel,
                  v1: Math.min(pageStep, items.length - limit),
                })}
              </button>
            )}
          </div>
        )
      ) : items.length > 18 ? (
        <InfiniteScrollFooter
          sentinelRef={daySentinelRef}
          hasMore={hasMore}
          isEnd={isDayEnd}
          onLoadMore={triggerDayLoadMore}
          ariaControls={listId}
          loadMoreLabel={formatI18nTemplate(bt("{v0} {v1}편 더 보기", "Show {v1} more on {v0}"), {
            v0: dayLabel,
            v1: Math.min(pageStep, Math.max(0, items.length - limit)),
          })}
          shownCount={visible.length}
          totalCount={items.length}
          className="mt-4"
        />
      ) : null}
    </>
  );
}

export function CalendarPage() {
  useBilingualI18nRevision();
  const bt = useBilingual("CalendarPage");
  const locale = getCurrentUiLocale();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const rawResource = useApiResource<CalendarResponse>(
    "/api/calendar",
    bt("연재 캘린더를 불러오지 못했어요.", "Couldn't load the release calendar."),
  );
  const { data, loading, error, reload } = useLocalCatalogFallback("/api/calendar", rawResource);
  const countsReady = !loading && !error && !!data;
  const { filters, setFilters, remember, toggleRemember } = useRememberedFilters("calendar");
  const [todayPulseOpen, setTodayPulseOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const platformFilterActive = filters.platforms.length > 0;

  const dayTabsId = useId();
  const dayTabListRef = useRef<HTMLDivElement>(null);
  const searchParams = new URLSearchParams(search);
  const requestedDay = searchParams.get("day");
  const requestedBm = parseCalendarBmQuery(searchParams.get("bm"));
  const syncedBmRef = useRef<CalendarBmFilterId | null>(null);
  const selectedDayIdx = CALENDAR_DAY_KEYS.findIndex((day) => day === requestedDay);

  useEffect(() => {
    if (!requestedBm) {
      syncedBmRef.current = null;
      return;
    }
    if (syncedBmRef.current === requestedBm) return;
    syncedBmRef.current = requestedBm;
    setFilters(buildBmFilterNextState(filters, requestedBm));
  }, [requestedBm, filters, setFilters]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const selectDay = (index: number | null) => {
    const day = index === null ? null : CALENDAR_DAY_KEYS[index];
    if (index !== null && !day) return;
    const next = new URLSearchParams(search);
    if (day) next.set("day", day);
    else next.delete("day");
    const nextSearch = next.toString();
    navigate({ pathname, search: nextSearch ? `?${nextSearch}` : "", hash }, { replace: true, preventScrollReset: true });
  };
  const applyBmPreset = (nextBmId: CalendarBmFilterId) => {
    syncedBmRef.current = nextBmId === "all" ? null : nextBmId;
    const next = new URLSearchParams(search);
    if (nextBmId === "all") next.delete("bm");
    else next.set("bm", nextBmId);
    const nextSearch = next.toString();
    navigate({ pathname, search: nextSearch ? `?${nextSearch}` : "", hash }, { replace: true, preventScrollReset: true });
    runSameDocumentViewTransition(() => {
      setFilters(buildBmFilterNextState(filters, nextBmId));
    });
  };
  const resetAllFilters = () => {
    syncedBmRef.current = null;
    const next = new URLSearchParams(search);
    if (next.has("bm")) {
      next.delete("bm");
      const nextSearch = next.toString();
      navigate({ pathname, search: nextSearch ? `?${nextSearch}` : "", hash }, { replace: true, preventScrollReset: true });
    }
    setFilters(EMPTY_TITLE_FILTERS);
  };
  const copyShareLink = async () => {
    const url = `${window.location.origin}${pathname}${search}${hash}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setCopiedLink(false);
    }
  };
  const savedIds = useSavedTitleIds();
  const titleFilterCount = countActiveTitleFilters(filters) - filters.platforms.length;
  const titleFilterActive = titleFilterCount > 0;
  const anyFilterActive = platformFilterActive || titleFilterActive;

  const todayIdx = kstTodayIdx();
  const todayDay = WEEK_DAYS[todayIdx];
  const todayPair = WEEK_DAY_LABEL[todayDay];
  const todayLabel = todayPair ? bt(...todayPair) : todayDay;
  const todayDateLabel = new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Seoul", month: "long", day: "numeric",
  }).format(new Date());
  const rawDays = data?.days ?? WEEK_DAYS.map((day) => ({ day, items: [] }));
  const days = anyFilterActive
    ? rawDays.map((d) => ({
        day: d.day,
        items: applyTitleFilters(asTitleList(d.items), filters, savedIds),
      }))
    : rawDays;
  const totalScheduled = anyFilterActive
    ? days.reduce((n, d) => n + d.items.length, 0)
    : data?.totalScheduled ?? 0;
  const todayCount = days[todayIdx]?.items.length ?? 0;
  const selDay = Math.min(selectedDayIdx < 0 ? todayIdx : selectedDayIdx, Math.max(0, days.length - 1));
  const selItems = days[selDay]?.items ?? [];
  const selDayPair = WEEK_DAY_LABEL[days[selDay]?.day ?? ""];
  const selDayLabel = selDayPair ? bt(...selDayPair) : (days[selDay]?.day ?? "");
  const filterIdentity = JSON.stringify(filters);
  const wallDrag = useWeekWallDrag(dayTabListRef, selDay);

  const onDayKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = event.key === "ArrowRight" ? (index + 1) % days.length
      : event.key === "ArrowLeft" ? (index + days.length - 1) % days.length
        : event.key === "Home" ? 0 : event.key === "End" ? days.length - 1 : null;
    if (next === null) return;
    event.preventDefault();
    selectDay(next);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]').item(next).focus();
  };

  const exportable = new Map<string, { title: TitleCard; days: string[] }>();
  for (const { day, items } of days) {
    for (const title of items) {
      const entry = exportable.get(title.id);
      if (entry) entry.days.push(day);
      else exportable.set(title.id, { title, days: [day] });
    }
  }
  const exportIcs = () => {
    if (exportable.size === 0) return;
    const events = [...exportable.values()].map(({ title, days: titleDays }) =>
      titleToWeeklyIcsEvent(asTitle(title), titleDays),
    );
    downloadIcs(
      buildWeeklyIcs(events, { calendarName: bt("툰스튜디오 연재 캘린더", "ToonStudio Release Calendar") }),
      "toonstudio-calendar.ics",
    );
  };

  const jumpToToday = () => {
    selectDay(null);
    const target =
      document.getElementById(`${dayTabsId}-panel`) ??
      document.getElementById("calendar-today-col");
    target?.scrollIntoView({ behavior: preferredScrollBehavior(), block: "nearest", inline: "center" });
  };

  return (
    <Container size="wide" className="calendar-page-layout py-5 sm:py-7">
      <div className="calendar-page-heading-wrap mb-4 flex flex-wrap items-end justify-between gap-3">
        <header className="min-w-0">
          <h1 data-ink="line" className="text-2xl font-semibold tracking-tight text-fg [word-break:keep-all] sm:text-3xl">
            {bt("연재 캘린더", "Release Calendar")}
          </h1>
          <p className="mt-4 text-sm text-fg-2 [word-break:keep-all]">
            {bt("오늘은", "Today is")} <span className="font-medium text-fg">{todayDateLabel} {todayLabel}</span>
            {" · "}{bt("한국 시간 기준", "Korea time")}{" · "}
            {loading
              ? bt("연재 정보를 확인하고 있어요.", "Checking release information.")
              : countsReady
                ? <>{todayCount.toLocaleString(locale)}{bt("편의 새 회차", " stories with new episodes")}</>
                : bt("연재 편수를 확인할 수 없어요.", "Release counts are unavailable.")}
          </p>
        </header>

        {!loading && !error && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={filters.savedOnly}
              onClick={() => setFilters({ ...filters, savedOnly: !filters.savedOnly })}
              className={cn(
                "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 [word-break:keep-all] motion-reduce:transition-none",
                filters.savedOnly
                  ? "border-accent bg-accent-soft text-accent"
                  : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
              )}
            >
              <BookmarkCheck size={14} strokeWidth={1.6} aria-hidden="true" />
              <span>{bt("내 서재만", "My library only")}</span>
              {savedIds.size > 0 && (
                <span className="numeral text-xs tabular-nums text-fg-3">
                  {savedIds.size.toLocaleString(locale)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={jumpToToday}
              className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-panel px-3 text-xs font-medium text-accent transition-colors duration-150 hover:border-accent/50 hover:bg-accent-soft [word-break:keep-all] motion-reduce:transition-none"
            >
              {bt("오늘 보기", "View today")}
            </button>
            <button
              type="button"
              data-testid="calendar-copy-share-link"
              onClick={() => void copyShareLink()}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg [word-break:keep-all] motion-reduce:transition-none"
            >
              {copiedLink ? <Check size={14} strokeWidth={1.7} aria-hidden="true" className="text-good" /> : <Link2 size={14} strokeWidth={1.6} aria-hidden="true" />}
              <span>
                {copiedLink
                  ? bt("일정 링크 복사됨", "Schedule link copied")
                  : bt("일정 링크 복사", "Copy schedule link")}
              </span>
            </button>
          </div>
        )}
      </div>

      <CalendarFilters
        filters={filters}
        onChange={setFilters}
        onPreset={applyBmPreset}
        platforms={data?.platformCoverage ?? []}
        savedCount={savedIds.size}
        remember={remember}
        onToggleRemember={toggleRemember}
        actions={
          <button
            type="button"
            onClick={exportIcs}
            disabled={loading || !!error || exportable.size === 0}
            title={bt("현재 필터 기준 연재 일정을 캘린더 앱용 .ics 파일로 저장 (주간 반복 일정)", "Save the release schedule for the current filters as an .ics file for calendar apps (weekly repeating schedule)")}
            className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 min-w-11 gap-1.5 rounded-lg" })}
          >
            <CalendarPlus size={14} strokeWidth={1.5} aria-hidden="true" />
            {bt("내보내기 (.ics)", "Export (.ics)")}
            {exportable.size > 0 && (
              <span className="numeral text-xs tabular-nums text-fg-3">
                {exportable.size.toLocaleString(locale)}
              </span>
            )}
          </button>
        }
      />

      <DiscoverHubNavTabs current="calendar" className="mb-4" />

      {!loading && !error ? (
        <details
          data-testid="calendar-today-pulse-disclosure"
          className="group mb-4 rounded-xl border border-line bg-panel p-3"
          onToggle={(event) => {
            if (event.currentTarget.open) setTodayPulseOpen(true);
          }}
        >
          <summary
            onClick={() => setTodayPulseOpen(true)}
            className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised motion-reduce:transition-none [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden"
          >
            <span>{bt("오늘의 연재 펄스 · 7요일 컬러 리듬", "Today's release pulse · 7-day color rhythm")}</span>
            <span className="inline-flex items-center gap-1.5 text-xs tabular-nums text-fg-3">
              <span>{todayLabel} · {todayCount.toLocaleString(locale)}{bt("편", "")}</span>
              <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
            </span>
          </summary>
          {todayPulseOpen ? (
            <div className="mt-3 border-t border-line pt-3">
              <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("오늘의 연재 현황을 여는 중…", "Opening today's release pulse…")}</p>}>
                <LazyCalendarTodayPulseRibbon
                  days={days}
                  rawDays={rawDays}
                  todayIdx={todayIdx}
                  selectedDayIdx={selDay}
                  savedIds={savedIds}
                  savedOnly={filters.savedOnly}
                  onSelectDay={(idx) => selectDay(idx)}
                  onJumpToToday={jumpToToday}
                  onToggleSavedOnly={() => setFilters({ ...filters, savedOnly: !filters.savedOnly })}
                />
              </Suspense>
            </div>
          ) : null}
        </details>
      ) : null}

      {error ? (
        <ErrorState title={bt("연재 캘린더를 불러오지 못했어요.", "Couldn't load the release calendar.")} message={error} onRetry={reload} />
      ) : loading ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-7">
          {WEEK_DAYS.map((day) => (
            <section key={day} data-calendar-loading-day={day} className={cn("rounded-xl bg-panel/60 p-3", day === WEEK_DAYS[selDay] ? "block" : "hidden xl:block")}>
              <div className="mb-3 flex items-center justify-between">
                <span className="font-display text-sm font-semibold">{day}</span>
                <span className="skeleton h-4 w-8" />
              </div>
              <div className="space-y-2.5">
                {Array.from({ length: 8 }).map((_, index) => (
                  <div key={index} className="flex gap-2.5">
                    <span className="skeleton h-12 w-10 rounded-lg" />
                    <span className="flex-1 space-y-2 py-1">
                      <span className="skeleton block h-3 w-full" />
                      <span className="skeleton block h-3 w-2/3" />
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <>
          <div>
            <div
              ref={dayTabListRef}
              role="tablist"
              aria-label={bt("요일 선택", "Choose a day")}
              {...wallDrag}
              className="week-wall"
            >
              {days.map(({ day, items }, index) => {
                const on = index === selDay;
                const isToday = index === todayIdx;
                return (
                  <button
                    key={day}
                    type="button"
                    role="tab"
                    id={`${dayTabsId}-tab-${index}`}
                    aria-selected={on}
                    aria-current={isToday ? "date" : undefined}
                    aria-label={isToday ? bt(`오늘 ${WEEK_DAY_LABEL[day]?.[0] ?? day}`, `Today, ${WEEK_DAY_LABEL[day]?.[1] ?? day}`) : undefined}
                    aria-controls={`${dayTabsId}-panel`}
                    tabIndex={on ? 0 : -1}
                    onKeyDown={(event) => onDayKey(event, index)}
                    onClick={() => selectDay(index)}
                    className={cn(
                      "week-wall__col",
                      on && "is-selected",
                      isToday && "is-today",
                    )}
                  >
                    <span className="week-wall__day">
                      {WEEK_DAY_LABEL[day] ? bt(...WEEK_DAY_LABEL[day]) : day}
                      {isToday && <span aria-hidden="true" className="ml-1 align-top text-xs text-accent">●</span>}
                    </span>
                    <span className="week-wall__covers" aria-hidden="true">
                      {items.slice(0, on ? 3 : 1).map((item) => (
                        <span key={item.id} className="week-wall__cover">
                          {isRenderableCoverUrl(item.coverImage) && item.coverImage
                            ? <img src={item.coverImage} alt="" loading="lazy" decoding="async" draggable={false} className="size-full object-cover" />
                            : <EditorialCoverMotif genres={item.genres} className="size-full text-fg-3" />}
                        </span>
                      ))}
                    </span>
                    <span className="numeral text-xs tabular-nums text-fg-3">{items.length}</span>
                  </button>
                );
              })}
            </div>

            <div
              className="mt-5 scroll-mt-[calc(var(--site-header-sticky-offset,5rem)+5rem)]"
              id={`${dayTabsId}-panel`}
              role="tabpanel"
              aria-labelledby={`${dayTabsId}-tab-${selDay}`}
              tabIndex={0}
            >
              <div className="mb-4 flex items-baseline justify-between gap-3">
                <h2 className="text-base font-semibold text-fg [word-break:keep-all] sm:text-lg">
                  {formatI18nTemplate(bt("{v0} 연재 ({v1}편)", "{v0} releases ({v1} stories)"), {
                    v0: selDayLabel,
                    v1: selItems.length.toLocaleString(locale),
                  })}
                </h2>
              </div>
              {selItems.length === 0 ? (
                totalScheduled > 0 ? (
                <div
                  data-testid="calendar-empty-day-launcher"
                  className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-card/40 px-4 py-10 text-center"
                >
                  <p className="text-sm font-medium text-fg [word-break:keep-all]">
                    {anyFilterActive
                      ? formatI18nTemplate(bt("적용한 조건에 맞는 {v0} 연재가 없어요.", "No {v0} releases match your current filters."), { v0: selDayLabel })
                      : formatI18nTemplate(bt("{v0} 연재 없음", "No releases on {v0}"), { v0: selDayLabel })}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {anyFilterActive ? (
                      <button
                        type="button"
                        onClick={resetAllFilters}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-on-accent hover:bg-accent-2"
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        {bt("필터 초기화", "Reset filters")}
                      </button>
                    ) : null}
                    {selDay !== todayIdx ? (
                      <button
                        type="button"
                        onClick={jumpToToday}
                        className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-4 text-xs font-semibold text-fg-2 hover:border-line-strong hover:text-fg"
                      >
                        {bt("오늘 연재 보기", "View today's releases")}
                      </button>
                    ) : null}
                    <Link
                      href="/explore"
                      className="inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-4 text-xs font-semibold text-fg-2 hover:border-line-strong hover:text-fg"
                    >
                      {bt("탐색으로 작품 찾기", "Find stories in Explore")}
                    </Link>
                  </div>
                </div>
                ) : null
              ) : (
                <CalendarDayItems key={`${selDay}-${filterIdentity}`} items={selItems} day={days[selDay]?.day ?? ""} />
              )}
            </div>
          </div>

          <details className="group mt-10 hidden rounded-2xl border border-line bg-panel p-4 xl:block">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-2 text-sm font-semibold text-fg transition-colors hover:bg-raised [&::-webkit-details-marker]:hidden">
              <span>{bt("주간 전체 시간표 펼쳐 보기 (7요일 한눈에)", "Expand full weekly board (all 7 days)")}</span>
              <span className="inline-flex items-center gap-1.5 text-xs tabular-nums text-fg-3">
                <span>{totalScheduled.toLocaleString(locale)}{bt("편", " series")}</span>
                <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
              </span>
            </summary>
            <div className="mt-4 grid gap-3 border-t border-line pt-4 xl:grid-cols-7">
              {days.map(({ day, items }, index) => {
                const isToday = index === todayIdx;
                return (
                  <section
                    key={day}
                    id={isToday ? "calendar-today-col" : undefined}
                    className={cn(
                      "relative flex scroll-mt-[calc(var(--site-header-sticky-offset,5rem)+5rem)] flex-col overflow-hidden rounded-xl",
                      isToday
                        ? "bg-card shadow-[inset_0_2px_0_var(--color-accent)]"
                        : "bg-canvas/70",
                    )}
                  >
                    <header
                      className={cn(
                        "flex items-center justify-between px-3 py-2.5",
                        isToday ? "bg-accent-soft/45" : "bg-raised/45",
                      )}
                    >
                      <span className={cn("font-display text-sm font-semibold", isToday ? "text-accent" : "text-fg")}>
                        {day}
                        {isToday && <span className="ml-1.5 text-xs font-medium">{bt("오늘", "Today")}</span>}
                      </span>
                      <span className="numeral text-xs tabular-nums text-fg-3">{items.length}</span>
                    </header>
                    <div className="flex flex-col gap-2 p-2">
                      {items.length === 0 ? (
                        <p className="px-1 py-6 text-center text-xs text-fg-3">{bt("연재 없음", "No releases")}</p>
                      ) : (
                        <CalendarDayItems key={`${day}-${filterIdentity}`} items={items} day={day} compact />
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </details>
        </>
      )}

      {!loading && !error && totalScheduled === 0 && (
        <div className="mt-4 flex flex-col items-center gap-3 rounded-xl bg-panel/65 p-10 text-center">
          <span className="grid size-12 place-items-center rounded-xl bg-raised text-fg-3">
            <CalendarDays size={22} strokeWidth={1.5} aria-hidden="true" />
          </span>
          {anyFilterActive ? (
            <>
              <div>
                <p className="text-sm font-medium text-fg [word-break:keep-all]">{bt("선택한 조건에 맞는 연재 작품이 없어요.", "No series match the selected filters.")}</p>
                <p className="mt-1 text-xs text-fg-3 [word-break:keep-all]">{bt("필터를 초기화하면 전체 연재 일정을 볼 수 있어요.", "Reset the filters to see the full release schedule.")}</p>
              </div>
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3.5 py-1.5 text-xs font-medium text-fg-2 transition-colors hover:bg-raised"
              >
                <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
                {bt("필터 초기화", "Reset filters")}
              </button>
            </>
          ) : (
            <>
              <div>
                <p className="text-sm font-medium text-fg [word-break:keep-all]">{bt("연재요일 정보가 있는 작품이 없어요.", "No stories have release-day information.")}</p>
                <p className="mt-1 text-xs text-fg-3 [word-break:keep-all]">{bt("새 연재 일정이 반영되면 이곳에서 요일별로 바로 확인할 수 있어요.", "Weekly schedules will appear here as soon as updates are reflected.")}</p>
              </div>
              <Link
                href="/explore"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3.5 py-1.5 text-xs font-medium text-fg-2 transition-colors hover:bg-raised"
              >
                {bt("탐색으로 작품 찾기", "Find stories in Explore")}
              </Link>
            </>
          )}
        </div>
      )}
    </Container>
  );
}
