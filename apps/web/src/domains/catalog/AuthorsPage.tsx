import { catalogStatusText } from "./catalog-status-i18n";
import { isPlaceholderAuthorName, matchesHangulAwareQuery, useLocalCatalogFallback } from "./local-catalog-fallback";
import { Check, Link2, PenLine, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { ATELIER_DOMAIN_PAGE_HEROES_24 } from "@/shared/audio/atelier-saturation-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { CoverImage } from "@/shared/components/cover-image";
import { InfiniteScrollFooter } from "@/shared/components/infinite-scroll-footer";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { SectionArt } from "@/shared/components/section-art";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { useInfiniteScrollSentinel } from "@/shared/hooks/use-infinite-scroll-sentinel";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { genreTint, genreBorder, genreTextColor } from "@/shared/lib/genre-color";
import { useI18n, useT } from "@/shared/lib/i18n";
import { copyText } from "@/shared/lib/copy-text";
import { formatCount } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { EmptyTeach } from "@/shared/components/library-view-empty";
import { useApiResource } from "@/platform/use-api-resource";

interface AuthorEntry {
  name: string;
  workCount: number;
  totalViews: number;
  avgRating: number;
  topGenres: string[];
  types: ("webtoon" | "webnovel")[];
  cover: [string, string];
  coverImage?: string;
}
interface AuthorsResponse {
  total: number;
  authors: AuthorEntry[];
}

type AuthorMediumFilter = "all" | "webtoon" | "webnovel";
type AuthorSortAxis = "default" | "works" | "views" | "rating";

const AUTHORS_MOBILE_BATCH_SIZE = 24;
const AUTHORS_DESKTOP_BATCH_SIZE = 48;
const DEFAULT_AUTHOR_COVER: [string, string] = ["var(--color-raised)", "var(--color-panel)"];
const AUTHORS_HERO = ATELIER_DOMAIN_PAGE_HEROES_24["authors-directory"];

function parseAuthorMedium(raw: string | null): AuthorMediumFilter {
  return raw === "webtoon" || raw === "webnovel" ? raw : "all";
}

function parseAuthorSort(raw: string | null): AuthorSortAxis {
  return raw === "works" || raw === "views" || raw === "rating" ? raw : "default";
}

export function AuthorsPage() {
  const t = useT();
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);
  const fallbackName = t("authors.noName");
  const apiState = useApiResource<AuthorsResponse>(
    "/api/authors",
    t("authors.error"),
  );
  const { data, loading, error, reload } = useLocalCatalogFallback("/api/authors", apiState);
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get("q") ?? "";
  const mediumFilter = parseAuthorMedium(searchParams.get("type"));
  const sortAxis = parseAuthorSort(searchParams.get("sort"));
  const [q, setQ] = useState(() => urlQuery);
  const [copiedLink, setCopiedLink] = useState(false);
  const isMobileViewport = useMediaQuery("(max-width: 639px)");
  const authorsBatchSize = isMobileViewport ? AUTHORS_MOBILE_BATCH_SIZE : AUTHORS_DESKTOP_BATCH_SIZE;
  const [sectionArtFailed, setSectionArtFailed] = useState(false);
  const [visibleCount, setVisibleCount] = useState(authorsBatchSize);

  useEffect(() => {
    setQ(urlQuery);
  }, [urlQuery]);

  const updateParams = (patch: {
    readonly q?: string;
    readonly type?: AuthorMediumFilter;
    readonly sort?: AuthorSortAxis;
  }) => {
    if (patch.q !== undefined) setQ(patch.q);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (patch.q !== undefined) {
          if (patch.q.trim()) next.set("q", patch.q);
          else next.delete("q");
        }
        if (patch.type !== undefined) {
          if (patch.type !== "all") next.set("type", patch.type);
          else next.delete("type");
        }
        if (patch.sort !== undefined) {
          if (patch.sort !== "default") next.set("sort", patch.sort);
          else next.delete("sort");
        }
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  const resetAllFilters = () => {
    setQ("");
    setSearchParams(new URLSearchParams(), { replace: true, preventScrollReset: true });
  };

  const handleCopyDirectoryLink = async () => {
    const queryStr = searchParams.toString();
    const shareUrl = `${window.location.origin}/authors${queryStr ? `?${queryStr}` : ""}`;
    setCopiedLink(await copyText(shareUrl));
  };

  const rawAuthors = data?.authors;
  const authors = useMemo(
    () =>
      Array.isArray(rawAuthors)
        ? rawAuthors.filter((a) => Boolean(a) && !isPlaceholderAuthorName(a.name))
        : [],
    [rawAuthors],
  );

  const query = q.trim().normalize("NFC").toLowerCase();
  const filtered = useMemo(() => {
    const base = authors.filter((a) => {
      if (!a || typeof a !== "object") return false;
      if (mediumFilter !== "all") {
        const safeTypes = Array.isArray(a.types) ? a.types : [];
        if (!safeTypes.includes(mediumFilter)) return false;
      }
      if (!query) return true;
      const rawName = typeof a.name === "string" ? a.name : "";
      const nameMatch = matchesHangulAwareQuery(rawName, query);
      const safeGenres = Array.isArray(a.topGenres) ? a.topGenres : [];
      const genreMatch = safeGenres.some((g) => typeof g === "string" && matchesHangulAwareQuery(g, query));
      return nameMatch || genreMatch;
    });

    if (sortAxis === "default") return base;
    return [...base].sort((a, b) => {
      if (sortAxis === "works") return (b.workCount ?? 0) - (a.workCount ?? 0);
      if (sortAxis === "views") return (b.totalViews ?? 0) - (a.totalViews ?? 0);
      return (b.avgRating ?? 0) - (a.avgRating ?? 0);
    });
  }, [authors, mediumFilter, query, sortAxis]);

  const visible = filtered.slice(0, visibleCount);
  const filteredCount = filtered.length;
  const hasActiveFilter = Boolean(query) || mediumFilter !== "all" || sortAxis !== "default";
  const hasMoreAuthors = !loading && !error && visible.length < filteredCount;
  const loadMoreAuthors = () => {
    setVisibleCount((count) => Math.min(filteredCount, count + authorsBatchSize));
  };
  const {
    sentinelRef: authorsSentinelRef,
    isEnd: isAuthorsEnd,
    triggerManualLoad: triggerAuthorsLoadMore,
  } = useInfiniteScrollSentinel({
    hasMore: hasMoreAuthors,
    isLoading: loading,
    disabled: Boolean(error),
    itemCount: visible.length,
    onLoadMore: loadMoreAuthors,
  });

  useEffect(() => {
    setVisibleCount(authorsBatchSize);
  }, [query, mediumFilter, sortAxis, authorsBatchSize]);

  const formatNumber = (value: number) =>
    new Intl.NumberFormat(lang).format(typeof value === "number" && Number.isFinite(value) ? value : 0);
  const authorStats =
    data &&
    t("authors.stats")
      .replace("{total}", formatNumber(typeof data.total === "number" ? data.total : authors.length))
      .replace("{shown}", formatNumber(authors.length));

  const mediumOptions: readonly { readonly id: AuthorMediumFilter; readonly label: string }[] = [
    { id: "all", label: pickLang("전체 분야", "All media") },
    { id: "webtoon", label: pickLang("웹툰 작가", "Webtoon") },
    { id: "webnovel", label: pickLang("웹소설 작가", "Web novel") },
  ];

  return (
    <Container size="wide" className="py-6 sm:py-8">
      <SiteContextualSubNav pathnameOverride="/authors" className="mb-4" />
      <header className="mb-6 grid items-center gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="eyebrow inline-flex items-center gap-1.5 text-accent">
              <PenLine size={14} aria-hidden="true" /> {pickLang("작가 디렉터리", "Author directory")}
            </p>
            <Link
              href="/community/author"
              className="inline-flex min-h-11 items-center rounded-full border border-line bg-panel px-3 text-xs font-medium normal-case tracking-normal text-fg-2 transition-colors hover:border-accent/50 hover:text-accent"
            >
              {t("authors.pencafe")}
            </Link>
          </div>
          <h1 id="authors-title" className="mt-2 text-2xl font-bold tracking-tight sm:text-4xl [word-break:keep-all]">
            {t("authors.title")}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
            {t("authors.desc")}
            {authorStats ? <span className="text-fg-3">{` · ${authorStats}`}</span> : null}
          </p>
          {!loading && !error && (authors.length > 0 || hasActiveFilter) && (
            <div className="mt-4 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div
                  role="search"
                  className="flex min-h-11 min-w-[15rem] flex-1 max-w-sm items-center gap-2 rounded-xl border border-line-strong bg-card px-3.5 transition-colors focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/20"
                >
                  <Search size={15} className="shrink-0 text-fg-3" aria-hidden="true" />
                  <input
                    type="search"
                    value={q}
                    onChange={(e) => updateParams({ q: e.target.value })}
                    placeholder={t("authors.search")}
                    aria-label={t("authors.search")}
                    className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-3"
                  />
                  {q ? (
                    <button
                      type="button"
                      onClick={() => updateParams({ q: "" })}
                      aria-label={pickLang("작가 검색어 지우기", "Clear author search")}
                      className="grid min-h-11 min-w-11 -mr-2 shrink-0 place-items-center rounded-lg text-fg-3 hover:bg-panel hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                    >
                      <X size={14} aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                <select
                  aria-label={pickLang("작가 정렬 기준", "Sort authors")}
                  data-testid="authors-sort-select"
                  value={sortAxis}
                  onChange={(e) => updateParams({ sort: e.target.value as AuthorSortAxis })}
                  className="min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-medium text-fg"
                >
                  <option value="default">{pickLang("기본 추천순", "Recommended")}</option>
                  <option value="works">{pickLang("작품 많은 순", "Most works")}</option>
                  <option value="views">{pickLang("누적 조회순", "Most views")}</option>
                  <option value="rating">{pickLang("평균 평점순", "Highest rated")}</option>
                </select>

                <button
                  type="button"
                  data-testid="authors-copy-filter-link"
                  onClick={() => void handleCopyDirectoryLink()}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-medium text-fg-2 transition-colors hover:border-accent/50 hover:text-fg"
                >
                  {copiedLink ? <Check size={14} className="text-good" aria-hidden="true" /> : <Link2 size={14} aria-hidden="true" />}
                  <span>{copiedLink ? pickLang("링크 복사됨", "Link copied") : pickLang("필터 링크 복사", "Copy view link")}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={pickLang("연재 매체 필터", "Medium filter")}>
                {mediumOptions.map((opt) => {
                  const active = mediumFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      data-testid={`authors-type-${opt.id}`}
                      onClick={() => updateParams({ type: opt.id })}
                      className={
                        active
                          ? "min-h-11 rounded-full border border-accent/55 bg-accent-soft px-3.5 text-xs font-semibold text-accent"
                          : "min-h-11 rounded-full border border-line bg-card px-3.5 text-xs font-medium text-fg-2 hover:bg-raised"
                      }
                    >
                      {opt.label}
                    </button>
                  );
                })}
                {hasActiveFilter ? (
                  <span role="status" data-testid="authors-filtered-count" className="ml-1 font-mono text-xs tabular-nums text-fg-3">
                    {pickLang(`${formatNumber(filteredCount)}명 일치`, `${formatNumber(filteredCount)} matched`)}
                  </span>
                ) : null}
              </div>
            </div>
          )}
        </div>
        {sectionArtFailed ? (
          <div
            aria-hidden="true"
            data-testid="catalog-section-art-fallback"
            className="hidden aspect-[16/10] w-full place-items-center rounded-3xl border border-line bg-panel/70 px-4 text-center text-xs font-bold tracking-wider text-fg-3 lg:grid"
          >
            {pickLang("작가 디렉터리", "Author directory")}
          </div>
        ) : (
          <div
            ref={(node) => {
              const img = node?.querySelector("img");
              if (img && img.complete && img.naturalWidth === 0) {
                setSectionArtFailed(true);
              }
            }}
            onErrorCapture={() => setSectionArtFailed(true)}
            className="hidden lg:block"
          >
            <SectionArt
              image="community"
              className="aspect-[16/10] w-full rounded-3xl border border-line object-cover"
            />
          </div>
        )}
      </header>

      <div className="mb-6">
        <AtelierPageVisualHero
          testId="authors-atelier-visual-hero"
          imageSrc={AUTHORS_HERO.src}
          imageAlt={pickLang(AUTHORS_HERO.altKo, AUTHORS_HERO.altEn)}
          eyebrow={pickLang(AUTHORS_HERO.eyebrowKo, AUTHORS_HERO.eyebrowEn)}
          title={pickLang(AUTHORS_HERO.titleKo, AUTHORS_HERO.titleEn)}
          subtitle={pickLang(AUTHORS_HERO.subtitleKo, AUTHORS_HERO.subtitleEn)}
          chips={AUTHORS_HERO.chips.map((chip) => ({
            label: pickLang(chip.labelKo, chip.labelEn),
            value: pickLang(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={pickLang("작가 필터 · 정렬 활용 안내", "Directory filter & sort guide")}
          disclosureCount={2}
        >
          <p className="m-0">
            {pickLang(
              "웹툰·웹소설 매체 버튼과 정렬 기준을 조합하면 주소창에 바로 반영돼 필터 상태를 그대로 공유할 수 있어요.",
              "Combine medium filters and sort order to keep the URL synced and shareable.",
            )}
          </p>
          <p className="m-0">
            {pickLang(
              "각 작가 카드를 누르면 대표작 목록, 누적 조회, 평균 평점과 주요 장르를 상세 페이지에서 확인할 수 있어요.",
              "Select any creator card to view representative works, total views, average ratings, and top genres.",
            )}
          </p>
        </AtelierPageVisualHero>
      </div>

      <section aria-labelledby="authors-title">
        {error ? (
          <ErrorState title={t("authors.error")} message={error} onRetry={reload} />
        ) : loading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 12 }).map((_, i) => (
              <span key={i} className="skeleton h-[88px] rounded-xl" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="space-y-3">
            <EmptyTeach
              icon={Search}
              title={
                hasActiveFilter
                  ? catalogStatusText("catalog.status.authors.searchEmpty", { query: q.trim() || mediumFilter }, "“{query}” 작가를 찾지 못했어요")
                  : catalogStatusText("catalog.status.authors.empty", "등록된 작가가 없어요")
              }
              desc={
                hasActiveFilter
                  ? pickLang("이름 철자나 매체 필터를 조정해 다시 찾아보세요.", "Adjust your search keyword or medium filter.")
                  : pickLang("카탈로그에 작가 정보가 모이면 여기에 표시돼요.", "Authors will appear here once indexed.")
              }
            />
            <div className="flex justify-center">
              {hasActiveFilter ? (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="min-h-11 rounded-xl border border-line bg-card px-4 text-xs font-bold text-accent hover:border-accent/50"
                >
                  {pickLang("검색 초기화", "Reset filters")}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={reload}
                  className="min-h-11 rounded-xl border border-line bg-card px-4 text-xs font-bold text-fg-2 hover:border-accent/50 hover:text-accent"
                >
                  {pickLang("다시 시도", "Retry")}
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <SurfaceTelemetryAudioHud
              className="mb-4"
              testId="authors-telemetry-hud"
              audioButtonTestId="authors-telemetry-audio-btn"
              locale={isKo ? "ko" : "en"}
              title={pickLang("수록 작가 매체 분포", "Catalog author medium distribution")}
              summaryBadge={pickLang(`${formatNumber(filteredCount)}명 작가`, `${formatNumber(filteredCount)} authors`)}
              segments={[
                {
                  id: "webtoon",
                  label: pickLang("웹툰", "Webtoon"),
                  value: filtered.filter((a) => Array.isArray(a?.types) && a.types.includes("webtoon")).length,
                  tone: "accent",
                },
                {
                  id: "webnovel",
                  label: pickLang("웹소설", "Web novel"),
                  value: filtered.filter((a) => Array.isArray(a?.types) && a.types.includes("webnovel")).length,
                  tone: "cool",
                },
                {
                  id: "visible",
                  label: pickLang("화면 노출", "Rendered"),
                  value: visible.length,
                  tone: "good",
                },
              ]}
            />
            <div data-testid="authors-card-grid" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {visible.map((a, idx) => {
                const safeName = typeof a?.name === "string" && a.name.trim() ? a.name.trim() : fallbackName;
                const initial = safeName.replace(/[^가-힣A-Za-z0-9]/g, "").charAt(0) || "?";
                const safeCover =
                  Array.isArray(a?.cover) && typeof a.cover[0] === "string" && typeof a.cover[1] === "string"
                    ? a.cover
                    : DEFAULT_AUTHOR_COVER;
                const safeWorkCount = typeof a?.workCount === "number" && Number.isFinite(a.workCount) ? a.workCount : 0;
                const safeTotalViews = typeof a?.totalViews === "number" && Number.isFinite(a.totalViews) ? a.totalViews : 0;
                const safeAvgRating = typeof a?.avgRating === "number" && Number.isFinite(a.avgRating) ? a.avgRating : 0;
                const safeTopGenres = Array.isArray(a?.topGenres)
                  ? a.topGenres.filter((g): g is string => typeof g === "string" && g.trim().length > 0)
                  : [];
                return (
                  <Link
                    key={`${safeName}-${idx}`}
                    href={`/author/${encodeURIComponent(safeName)}`}
                    className="group flex min-h-11 items-center gap-3.5 rounded-xl border border-line bg-card/40 p-3 transition-colors hover:border-line-strong hover:bg-raised"
                  >
                    <div
                      className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-line/60 font-display text-lg font-bold text-on-accent"
                      style={{ background: `linear-gradient(145deg, ${safeCover[0]}, ${safeCover[1]})` }}
                    >
                      {a?.coverImage ? (
                        <CoverImage
                          src={a.coverImage}
                          alt=""
                          className="absolute inset-0 size-full object-cover"
                          fallback={<span data-testid="author-avatar-fallback">{initial}</span>}
                        />
                      ) : (
                        <span data-testid="author-avatar-fallback">{initial}</span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate font-semibold text-fg group-hover:text-accent" title={safeName}>{safeName}</h2>
                      <p className="mt-0.5 truncate text-xs text-fg-3">
                        {formatNumber(safeWorkCount)}
                        {t("authors.works")}
                        {" · "}
                        {formatCount(safeTotalViews)}
                        {" "}
                        {t("authors.views")}
                        {safeAvgRating > 0 && <> · ★{safeAvgRating.toFixed(1)}</>}
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {safeTopGenres.slice(0, 3).map((g) => (
                          <span
                            key={g}
                            className="rounded-full border px-1.5 py-0.5 text-xs font-medium leading-none"
                            style={{ color: genreTextColor(g, 0.85), backgroundColor: genreTint(g, 0.12), borderColor: genreBorder(g, 0.3) }}
                          >
                            {g}
                          </span>
                        ))}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
            <InfiniteScrollFooter
              sentinelRef={authorsSentinelRef}
              hasMore={hasMoreAuthors}
              isLoading={loading}
              isEnd={isAuthorsEnd}
              onLoadMore={triggerAuthorsLoadMore}
              loadMoreLabel={pickLang(
                `다음 ${Math.min(authorsBatchSize, Math.max(0, filtered.length - visible.length)).toLocaleString("ko-KR")}명 작가 더 보기`,
                `Load next ${Math.min(authorsBatchSize, Math.max(0, filtered.length - visible.length)).toLocaleString("en-US")} authors`,
              )}
              shownCount={visible.length}
              totalCount={filtered.length}
              className="mt-6"
            />
          </>
        )}
      </section>
    </Container>
  );
}
