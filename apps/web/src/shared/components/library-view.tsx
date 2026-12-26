import { restStatusText } from "../rest-status-i18n";
import { apiFetch } from "@/platform/api";
import { BookHeart, ChevronDown, Star, Compass, BellRing, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { CollectionsTab } from "./library-view-collections";
import { MoreMenu } from "./scene/MoreMenu";
import { PageExtra } from "./scene/PageExtras";
import { LibraryCatalogNotice } from "./library-view-catalog-notice";
import {
  RATED_SORTS,
  DAY_FROM_GETDAY,
  READ_TABS,
  EMPTY_PROFILE,
} from "./library-view-constants";
import { EmptyTeach } from "./library-view-empty";
import { MiniPoster } from "./rank-row";
import { TitleCard } from "./title-card";
import { useLibraryCatalogTitles } from "./use-library-catalog-titles";
import { Segmented } from "./ui/segmented";
import { MeterBar } from "./ui/spectrum-bar";
import { Stars, RatingInline } from "./ui/stars";

import type {
  Tab,
  RatedSort,
  TasteProfile,
  TasteRec,
} from "./library-view-constants";
import type { ReadState, Title } from "@/shared/lib/types";

import { withCsrfProtection } from "@/shared/lib/csrf";
import { statsAreEstimated } from "@/shared/lib/estimate";
import { genreColor, spectrumGradient } from "@/shared/lib/genre-color";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useApp, useHydrated } from "@/shared/lib/store";
import { WEEK_DAYS } from "@/shared/lib/taxonomy";
import { cn } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";

const LIBRARY_TABS: readonly Tab[] = ["shelf", "rated", "diary", "taste", "collections", "alerts"];
const INITIAL_SHELF_CARDS_LIMIT = 3;

export function LibraryView({
  initialTab = "shelf",
  diaryEntries = [],
  renderDiaryTab,
}: {
  initialTab?: Tab;
  diaryEntries?: readonly { readonly titleId: string }[];
  renderDiaryTab?: (titlesById: Readonly<Record<string, Title>>) => ReactNode;
}) {
  const bt = useBilingual("LibraryView");
  const hydrated = useHydrated();
  const reads = useApp((s) => s.reads);
  const ratings = useApp((s) => s.ratings);
  const subscriptions = useApp((s) => s.subscriptions);
  const collections = useApp((s) => s.collections);
  const recentlyViewed = useApp((s) => s.recentlyViewed);
  const createCollection = useApp((s) => s.createCollection);
  const renameCollection = useApp((s) => s.renameCollection);
  const deleteCollection = useApp((s) => s.deleteCollection);
  const resetAll = useApp((s) => s.resetAll);

  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const tabValues = params.getAll("tab");
  const readValues = params.getAll("libraryRead");
  const tab = (tabValues.length === 1 ? LIBRARY_TABS.find((value) => value === tabValues[0]) : undefined) ?? initialTab;
  const readTab = (readValues.length === 1 ? READ_TABS.find((entry) => entry.value === readValues[0])?.value : undefined) ?? "want";
  // 화면 선택만 URL에 두고 작품 데이터나 브라우저의 뒤로 가기 기록은 늘리지 않는다.
  const setSelection = (key: "tab" | "libraryRead", value: Tab | ReadState) => {
    const next = new URLSearchParams(location.search);
    next.set(key, value);
    void navigate({ pathname: location.pathname, search: next.toString(), hash: location.hash }, {
      replace: true, state: location.state, preventScrollReset: true,
    });
  };
  const [ratedSort, setRatedSort] = useState<RatedSort>("high");
  const ratingsHeading = useRef<HTMLSpanElement>(null);
  const catalogPanel = useRef<HTMLDivElement>(null);
  const [profile, setProfile] = useState<TasteProfile>(EMPTY_PROFILE);
  const [recs, setRecs] = useState<TasteRec[]>([]);

  const titleIds = (() => {
    const ids = new Set<string>();
    Object.keys(reads).forEach((id) => ids.add(id));
    Object.keys(ratings).forEach((id) => ids.add(id));
    Object.entries(subscriptions).forEach(([id, on]) => {
      if (on) ids.add(id);
    });
    collections.forEach((collection) => collection.titleIds.forEach((id) => ids.add(id)));
    recentlyViewed.forEach((id) => ids.add(id));
    diaryEntries.forEach((entry) => ids.add(entry.titleId));
    return Array.from(ids).sort((a, b) => a.localeCompare(b));
  })();

  const titleIdsKey = titleIds.join(",");
  const { titlesById, status: catalogStatus, retry: retryCatalog } = useLibraryCatalogTitles(titleIdsKey, hydrated);

  useEffect(() => {
    if (!hydrated) return;
    const controller = new AbortController();

    async function loadRecommendations() {
      const response = await apiFetch("/api/recommend", withCsrfProtection({
        method: "POST",
        cache: "no-store",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ratings, reads }),
      }));
      const recommendation = response.ok ? await response.json() : null;
      if (controller.signal.aborted) return;
      setProfile((recommendation?.profile as TasteProfile | undefined) ?? EMPTY_PROFILE);
      setRecs((recommendation?.tasteRecs as TasteRec[] | undefined) ?? []);
    }

    void loadRecommendations().catch(() => {
      if (controller.signal.aborted) return;
      setProfile(EMPTY_PROFILE);
      setRecs([]);
    });

    return () => controller.abort();
  }, [hydrated, ratings, reads, titleIdsKey]);

  if (!hydrated) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="skeleton aspect-[3/4] w-full" />
        ))}
      </div>
    );
  }

  const readIds = Object.entries(reads);
  const ratedEntries = Object.entries(ratings);
  const missingRatings = ratedEntries.filter(([id]) => !Object.hasOwn(titlesById, id)).length;
  const ratedIds = [...ratedEntries].sort((a, b) => {
    if (ratedSort === "title") {
      const nameA = titlesById[a[0]]?.title ?? "";
      const nameB = titlesById[b[0]]?.title ?? "";
      return nameA.localeCompare(nameB, "ko-KR");
    }
    return ratedSort === "low" ? a[1] - b[1] : b[1] - a[1];
  });

  const counts: Record<ReadState, number> = { want: 0, reading: 0, paused: 0, hiatus: 0, done: 0, dropped: 0 };
  readIds.forEach(([, st]) => (counts[st] = (counts[st] ?? 0) + 1));
  const shelfTitles = readIds
    .filter(([, st]) => st === readTab)
    .map(([id]) => titlesById[id])
    .filter((title): title is Title => Boolean(title));

  // 최근 본 작품 — 상세 페이지 방문 순서(최신순), 서재에 담지 않은 것도 포함
  const recentTitles = recentlyViewed
    .map((id) => titlesById[id])
    .filter((title): title is Title => Boolean(title))
    .slice(0, 12);

  // 연재 알림 — 구독한 작품을 요일별로
  const subscribedIds = Object.keys(subscriptions).filter((id) => subscriptions[id]);
  const subTitles = subscribedIds
    .map((id) => titlesById[id])
    .filter((title): title is Title => Boolean(title));
  const todayDay = WEEK_DAYS[DAY_FROM_GETDAY[new Date().getDay()]];
  const todaySubs = subTitles.filter((t) => t.updateDays?.includes(todayDay));

  const withCount = (label: string, count: number) => (count > 0 ? `${label} ${count}` : label);
  const tabs: readonly { readonly value: Tab; readonly label: string }[] = [
    { value: "shelf", label: withCount(bt("서재", "Shelf"), readIds.length) },
    { value: "rated", label: withCount(bt("평가", "Ratings"), ratedIds.length) },
    { value: "diary", label: withCount(bt("감상 일기", "Diary"), diaryEntries.length) },
    { value: "alerts", label: withCount(bt("연재 알림", "Alerts"), subscribedIds.length) },
    { value: "taste", label: bt("취향 분석", "Taste") },
    { value: "collections", label: bt("컬렉션", "Collections") },
  ];
  const currentTab = tabs.find((entry) => entry.value === tab) ?? tabs[0]!;
  const currentRead = READ_TABS.find((entry) => entry.value === readTab) ?? READ_TABS[0]!;
  const readLabel = (entry: (typeof READ_TABS)[number]) => (counts[entry.value] ? `${entry.label} ${counts[entry.value]}` : entry.label);

  return (
    <div className="flex flex-col gap-6 pt-4">
      {/* 갈래와 읽기 상태는 지금 값이 적힌 단추 하나씩. 고를 때만 목록이 열린다. */}
      <div className="flex min-w-0 items-center gap-2">
        <MoreMenu
          className="shrink-0"
          label={`${bt("서재 갈래", "Library section")}: ${currentTab.label}`}
          text={currentTab.label}
          items={tabs.map((entry) => ({
            id: entry.value, label: entry.label, active: entry.value === tab, onSelect: () => setSelection("tab", entry.value),
          }))}
        />
        {tab === "shelf" ? (
          <MoreMenu
            className="shrink-0"
            label={`${bt("읽기 상태", "Reading status")}: ${readLabel(currentRead)}`}
            text={readLabel(currentRead)}
            items={READ_TABS.map((entry) => ({
              id: entry.value,
              label: readLabel(entry),
              active: entry.value === readTab,
              onSelect: () => setSelection("libraryRead", entry.value),
            }))}
          />
        ) : null}
      </div>

      {/* 서재 */}
      {tab === "shelf" && (
        <div ref={catalogPanel} tabIndex={-1} className="flex flex-col gap-5">
          {recentTitles.length > 0 && (
            <section className="flex flex-col gap-3" data-library-recent-section="true">
              <div className="flex items-baseline gap-2">
                <h3 className="text-sm font-semibold text-fg [word-break:keep-all]">{bt("최근 본 작품", "Recently viewed")}</h3>
                <span className="text-xs text-fg-3 [word-break:keep-all]">{bt("방문 순", "By visit")}</span>
              </div>
              <div
                data-library-recent-primary-list="true"
                className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {recentTitles.slice(0, INITIAL_SHELF_CARDS_LIMIT).map((t) => (
                  <Link
                    key={t.id}
                    href={`/title/${t.slug}`}
                    className="group min-h-11 w-[4.5rem] shrink-0"
                    title={t.title}
                  >
                    <MiniPoster title={t} className="w-full" />
                    <p className="mt-1.5 truncate text-xs text-fg-3 group-hover:text-accent">
                      {t.title}
                    </p>
                  </Link>
                ))}
              </div>
              {recentTitles.length > INITIAL_SHELF_CARDS_LIMIT ? (
                <details
                  className="group rounded-xl border border-line bg-card"
                  data-library-more-recent="true"
                >
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
                    <span className="inline-flex items-center gap-2">
                      <span>{bt("최근 본 작품 더 보기", "More recently viewed")}</span>
                      <span className="tabular-nums text-fg-3">
                        {bt(`${recentTitles.length - INITIAL_SHELF_CARDS_LIMIT}편`, `${recentTitles.length - INITIAL_SHELF_CARDS_LIMIT}`)}
                      </span>
                    </span>
                    <ChevronDown size={15} aria-hidden="true" className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                  </summary>
                  <div className="border-t border-line px-3.5 py-3">
                    <div className="flex flex-wrap gap-3">
                      {recentTitles.slice(INITIAL_SHELF_CARDS_LIMIT).map((t) => (
                        <Link
                          key={t.id}
                          href={`/title/${t.slug}`}
                          className="group min-h-11 w-[4.5rem] shrink-0"
                          title={t.title}
                        >
                          <MiniPoster title={t} className="w-full" />
                          <p className="mt-1.5 truncate text-xs text-fg-3 group-hover:text-accent">
                            {t.title}
                          </p>
                        </Link>
                      ))}
                    </div>
                  </div>
                </details>
              ) : null}
            </section>
          )}
          <LibraryCatalogNotice missing={counts[readTab] - shelfTitles.length} status={catalogStatus} onRetry={retryCatalog} resolvedFocus={catalogPanel} />
          {counts[readTab] === 0 ? (
            <EmptyTeach
              icon={BookHeart}
              title={restStatusText("rest.status.library.emptyShelf", "아직 담은 작품이 없어요")}
              desc={bt("작품 카드의 북마크나 상세 페이지의 상태 버튼으로 서재를 채워 보세요.", "Bookmark a title or set its status on the detail page to fill your library.")}
              cta={{ label: bt("작품 탐색하기", "Explore titles"), href: "/explore", returnFocusKey: `library:shelf:${readTab}:explore` }}
            />
          ) : shelfTitles.length > 0 ? (
            <div className="flex flex-col gap-4">
              <div
                data-library-shelf-primary-grid="true"
                className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4"
              >
                {shelfTitles.slice(0, INITIAL_SHELF_CARDS_LIMIT).map((t, index) => (
                  <TitleCard key={t.id} title={t} size="sm" index={index} />
                ))}
              </div>
              {shelfTitles.length > INITIAL_SHELF_CARDS_LIMIT ? (
                <details
                  className="group rounded-xl border border-line bg-card"
                  data-library-more-shelf="true"
                >
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-sm font-semibold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]">
                    <span className="inline-flex items-center gap-2">
                      <span>{bt("나머지 서재 작품 보기", "Show remaining shelf titles")}</span>
                      <span className="text-xs font-semibold tabular-nums text-fg-2">
                        {bt(`${shelfTitles.length - INITIAL_SHELF_CARDS_LIMIT}편`, `${shelfTitles.length - INITIAL_SHELF_CARDS_LIMIT}`)}
                      </span>
                    </span>
                    <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
                  </summary>
                  <div className="border-t border-line p-4">
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
                      {shelfTitles.slice(INITIAL_SHELF_CARDS_LIMIT).map((t, index) => (
                        <TitleCard key={t.id} title={t} size="sm" index={index + INITIAL_SHELF_CARDS_LIMIT} />
                      ))}
                    </div>
                  </div>
                </details>
              ) : null}
            </div>
          ) : null}
        </div>
      )}

      {/* 내 평가 */}
      {tab === "rated" && (
        <div>
          {ratedIds.length === 0 ? (
            <EmptyTeach
              icon={Star}
              title={restStatusText("rest.status.library.emptyRated", "평가한 작품이 없어요")}
              desc={bt("별점을 남길수록 취향 분석과 추천이 정확해져요.", "The more you rate, the better taste analysis and recommendations get.")}
              cta={{ label: bt("평가하러 가기", "Go rate titles"), href: "/ranking", returnFocusKey: "library:rated:ranking" }}
            />
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span ref={ratingsHeading} tabIndex={-1} className="rounded text-sm text-fg-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                  평가한 작품 <span className="numeral text-fg">{ratedIds.length}</span>편
                </span>
                <Segmented
                  value={ratedSort}
                  onChange={setRatedSort}
                  items={RATED_SORTS}
                  size="sm"
                />
              </div>
              <LibraryCatalogNotice missing={missingRatings} status={catalogStatus} onRetry={retryCatalog} resolvedFocus={ratingsHeading} />
              <ul className="flex flex-col gap-2.5">
                {ratedIds.map(([id, r]) => {
                  const t = titlesById[id];
                  if (!Object.hasOwn(titlesById, id) || !t) return (
                    <li key={id} className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-line bg-card p-3 text-sm">
                      <span className="text-fg-2">{catalogStatus === "loading" ? bt("작품 확인 중", "Checking story") : bt("작품 정보 없음", "Story information unavailable")}</span>
                      <span className="font-semibold text-fg">{bt("내 별점", "My rating")} <span className="numeral text-accent">{r.toFixed(1)}</span></span>
                    </li>
                  );
                  return (
                    <li key={id}>
                      <Link
                        href={`/title/${t.slug}`}
                        data-spectrum-domain="collab"
                        className="atelier-chromatic-card group flex min-h-14 items-center gap-4 p-3"
                      >
                        <MiniPoster title={t} className="w-10" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-fg group-hover:text-accent">
                            {t.title}
                          </p>
                          <p className="text-xs text-fg-3">{t.author}</p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="flex items-center gap-1.5">
                            <Stars value={r} size="sm" />
                            <span className="numeral text-sm text-accent">{r.toFixed(1)}</span>
                          </span>
                          <span className="text-xs text-fg-3">
                            평균 {statsAreEstimated(t) ? "≈" : ""}
                            {t.stats.ratingAvg.toFixed(1)}
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}


      {/* 감상 일기 */}
      {tab === "diary" && renderDiaryTab?.(titlesById)}

      {/* 취향 분석 */}
      {tab === "taste" && (
        <div className="flex flex-col gap-8">
          {profile.ratedCount === 0 && readIds.length === 0 ? (
            <EmptyTeach
              icon={Compass}
              title="취향 데이터를 모으는 중"
              desc="작품을 평가하거나 서재에 담으면 내 취향 스펙트럼을 분석해 드려요."
              cta={{ label: "지금 평가하기", href: "/ranking", returnFocusKey: "library:taste:ranking" }}
            />
          ) : (
            <>
              <div
                data-spectrum-domain="3d"
                className="atelier-chromatic-card flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between sm:gap-8"
              >
                <div className="min-w-0">
                  <p className="eyebrow text-fg-3">독자 유형</p>
                  <p className="mt-1.5 font-serif text-2xl italic text-accent sm:text-[1.75rem]">
                    {profile.affinityType === "webtoon"
                      ? "웹툰파"
                      : profile.affinityType === "webnovel"
                        ? "웹소설파"
                        : "균형 잡힌 독자"}
                  </p>
                </div>
                <dl className="flex shrink-0 divide-x divide-line border-line sm:border-l sm:pl-8">
                  <div className="pr-6 sm:px-6 sm:first:pl-0">
                    <dd className="numeral text-2xl text-fg">{profile.ratedCount}</dd>
                    <dt className="mt-0.5 text-xs text-fg-3">평가한 작품</dt>
                  </div>
                  <div className="pl-6 sm:px-6 sm:last:pr-0">
                    <dd className="numeral text-2xl text-fg">
                      {profile.avgRating ? profile.avgRating.toFixed(1) : "·"}
                    </dd>
                    <dt className="mt-0.5 text-xs text-fg-3">내 평균 별점</dt>
                  </div>
                </dl>
              </div>

              {profile.topGenres.length > 0 && (
                <div data-spectrum-domain="character" className="atelier-chromatic-card p-5">
                  <h3 className="mb-4 text-sm font-semibold [word-break:keep-all]">선호 장르 스펙트럼</h3>
                  <div
                    className="mb-4 h-1.5 w-full rounded-full"
                    style={{ background: spectrumGradient(profile.topGenres.map((g) => g.name)) }}
                  />
                  <div className="flex flex-col gap-2.5">
                    {profile.topGenres.map((g) => {
                      const max = profile.topGenres[0].weight || 1;
                      return (
                        <MeterBar
                          key={g.name}
                          label={g.name}
                          value={Math.round((g.weight / max) * 100)}
                          suffix=""
                          color={genreColor(g.name, 0.7)}
                        />
                      );
                    })}
                  </div>
                  {profile.topTags.length > 0 && (
                    <div className="mt-5 flex flex-wrap gap-1.5">
                      {profile.topTags.map((t) => (
                        <span
                          key={t.name}
                          className="rounded-full border border-line bg-raised/50 px-2.5 py-1 text-xs text-fg-2"
                        >
                          #{t.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {recs.length > 0 && (
                <div>
                  <div className="mb-4 flex items-center gap-2">
                    <Compass size={16} className="text-accent" aria-hidden="true" />
                    <h3 className="font-semibold">취향 저격 추천</h3>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
                    {recs.map(({ title, reason }, index) => (
                      <div key={title.id} className="flex flex-col gap-1.5">
                        <TitleCard title={title} size="sm" index={index} />
                        <p className="text-xs leading-snug text-accent">{reason}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 연재 알림 */}
      {tab === "alerts" && (
        <div ref={catalogPanel} tabIndex={-1} className="flex flex-col gap-6">
          <LibraryCatalogNotice missing={subscribedIds.length - subTitles.length} status={catalogStatus} onRetry={retryCatalog} resolvedFocus={catalogPanel} />
          {subscribedIds.length === 0 ? (
            <EmptyTeach
              icon={BellRing}
              art="notifications"
              title={restStatusText("rest.status.library.emptySubscriptions", "구독한 연재가 없어요")}
              desc="작품 상세에서 '연재 알림 받기'를 켜면 요일별 업데이트를 모아 보여 드려요."
              cta={{ label: "연재 캘린더 보기", href: "/calendar", returnFocusKey: "library:alerts:calendar" }}
            />
          ) : subTitles.length > 0 ? (
            <>
              {todaySubs.length > 0 && (
                <div data-spectrum-domain="draw" className="atelier-chromatic-card p-5">
                  <div className="mb-4 flex items-center gap-2">
                    <BellRing size={16} className="text-accent" />
                    <h3 className="font-semibold text-fg">
                      오늘({todayDay}) 새 회차 {todaySubs.length}편
                    </h3>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
                    {todaySubs.map((t) => (
                      <TitleCard key={t.id} title={t} size="sm" />
                    ))}
                  </div>
                </div>
              )}
              <div className="flex flex-col gap-5">
                {WEEK_DAYS.map((day) => {
                  const list = subTitles.filter((t) => t.updateDays?.includes(day));
                  if (list.length === 0) return null;
                  const isToday = day === todayDay;
                  return (
                    <div key={day}>
                      <h4
                        className={cn(
                          "mb-2.5 flex items-center gap-2 text-sm font-semibold",
                          isToday ? "text-accent" : "text-fg-2"
                        )}
                      >
                        <span className="font-display">{day}요일</span>
                        <span className="text-xs font-normal text-fg-3">{list.length}편</span>
                        {isToday && <span className="text-xs">· 오늘</span>}
                      </h4>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {list.map((t) => (
                          <Link
                            key={t.id}
                            href={`/title/${t.slug}`}
                            data-spectrum-domain={isToday ? "draw" : "character"}
                            className="atelier-chromatic-card group flex min-h-14 items-center gap-3 p-2.5"
                          >
                            <MiniPoster title={t} className="w-9" />
                            <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg group-hover:text-accent">
                              {t.title}
                            </span>
                            <RatingInline value={t.stats.ratingAvg} estimated={statsAreEstimated(t)} size="xs" />
                          </Link>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* 컬렉션 */}
      {tab === "collections" && (
        <CollectionsTab
          collections={collections}
          titlesById={titlesById}
          onCreate={createCollection}
          onRename={renameCollection}
          onDelete={deleteCollection}
        />
      )}

      <PageExtra>
        <p className="m-0 text-sm text-fg-2 [word-break:keep-all]">
          성인물 보호: 19세 이상 비노출 유지 (청소년보호법 제16조 · 공인 본인확인 연동 전)
        </p>
      </PageExtra>
      {(readIds.length > 0 || ratedIds.length > 0) && (
        <button
          type="button"
          onClick={() => confirm(bt("별점·리뷰·읽음·좋아요·구독·컬렉션·최근 기록을 모두 지울까요? 되돌릴 수 없어요.", "Delete all ratings, reviews, read marks, likes, subscriptions, collections and recent history? This cannot be undone.")) && resetAll()}
          className="mt-6 inline-flex min-h-11 items-center gap-1 self-start rounded-md px-1.5 text-xs text-fg-3 transition-colors hover:text-bad"
        >
          <Trash2 size={13} aria-hidden="true" />
          {bt("서재 데이터 초기화", "Reset library data")}
        </button>
      )}
    </div>
  );
}
