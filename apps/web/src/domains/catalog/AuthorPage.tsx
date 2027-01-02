import { catalogStatusText } from "./catalog-status-i18n";
import { snapshotDateLabel } from "./discover-home";
import { filterTitlesByLocalQuery, normalizePlatformId, useLocalCatalogFallback } from "./local-catalog-fallback";
import { translateCurrentStaticSourceText } from "@/shared/lib/i18n-bilingual-copy";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { SITE_URL } from "@toonstudio/contracts/business";
import { ArrowLeftRight, Link2, PenLine, Search, SlidersHorizontal, UsersRound, X } from "lucide-react";
import { useParams, useSearchParams } from "react-router-dom";

import type { PlatformId, Title } from "@/shared/lib/types";

import { AuthorPortfolioVisualHud } from "./AuthorPortfolioVisualHud";
import { FanCafePanel } from "@/domains/community/public/fan-cafe-panel";
import { NewsletterSubscribeButton } from "@/domains/newsletter/public/newsletter-subscribe-button";
import { AuthorNoticeSection } from "@/domains/author-notices/public/author-notices";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { Container } from "@/shared/components/section";
import { TitleCard } from "@/shared/components/title-card";
import { GenreChip } from "@/shared/components/ui/chip";
import { Stars } from "@/shared/components/ui/stars";
import { compactPublicShareDescription } from "@/shared/lib/public-share-policy";
import { useI18n } from "@/shared/lib/i18n";
import { PLATFORMS } from "@/shared/lib/platforms";
import { formatCount } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { NotFoundPage } from "@/shared/components/feedback/NotFoundPage";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import {
  useDocumentTitle,
  useJsonLd,
  useMetaDescription,
  useMetaRobots,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import { useApiResource } from "@/platform/use-api-resource";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import { copyText } from "@/shared/lib/copy-text";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { toast } from "@/shared/lib/toast-store";

const SharePageButton = lazyRetry(async () => {
  const module = await import("@/shared/components/share-page-button");
  return { default: module.SharePageButton };
}, "AuthorSharePageButton");

interface AuthorResponse {
  author: string;
  works: Title[];
  totalViews: number;
  avg: number;
  genres: string[];
  platforms?: PlatformId[];
  generatedAt: string;
  source: string;
}

type AuthorWorkMedium = "all" | "webtoon" | "webnovel";
type AuthorWorkSort = "default" | "rating" | "views";

function parseWorkMedium(raw: string | null): AuthorWorkMedium {
  return raw === "webtoon" || raw === "webnovel" ? raw : "all";
}

function parseWorkSort(raw: string | null): AuthorWorkSort {
  return raw === "rating" || raw === "views" ? raw : "default";
}

/** 처음 보여 줄 표지 수. 나머지는 "더 보기"로 편다. */
const FIRST_WORKS = 12;

const AUTHOR_WORKS_GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5";

export function AuthorPage() {
  const { name } = useParams();
  const lang = useI18n((state) => state.lang);
  const isKo = lang.startsWith("ko");
  const pickLang = (ko: string, en: string) => (isKo ? ko : en);

  const authorParam = name ?? "";
  const decodedAuthor = authorParam;
  const authorApiPath = authorParam ? `/api/authors/${encodeURIComponent(decodedAuthor)}` : null;
  const apiState = useApiResource<AuthorResponse>(
    authorApiPath,
    catalogStatusText("catalog.status.author.loadFailed", "작가 데이터를 불러오지 못했어요."),
  );
  const { data, loading, error, notFound, reload } = useLocalCatalogFallback(authorApiPath, apiState);

  const [searchParams, setSearchParams] = useSearchParams();
  const urlWorkQuery = searchParams.get("q") ?? "";
  const mediumFilter = parseWorkMedium(searchParams.get("type"));
  const sortOrder = parseWorkSort(searchParams.get("sort"));
  const [workQuery, setWorkQuery] = useState(() => urlWorkQuery);
  const [searchOpen, setSearchOpen] = useState(() => Boolean(urlWorkQuery));
  const [showAllWorks, setShowAllWorks] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setWorkQuery(urlWorkQuery);
  }, [urlWorkQuery]);
  useEffect(() => {
    if (searchOpen && !urlWorkQuery) searchInput.current?.focus();
    // 찾기 칸을 연 순간에만 초점을 준다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchOpen]);

  const updateWorkParams = (patch: {
    readonly q?: string;
    readonly type?: AuthorWorkMedium;
    readonly sort?: AuthorWorkSort;
  }) => {
    if (patch.q !== undefined) setWorkQuery(patch.q);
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

  const resetWorkFilters = () => {
    setWorkQuery("");
    setSearchParams(new URLSearchParams(), { replace: true, preventScrollReset: true });
  };

  const rawAuthor = data?.author as string | { readonly name?: string } | undefined;
  const author =
    typeof rawAuthor === "string" && rawAuthor.trim()
      ? rawAuthor
      : typeof rawAuthor === "object" && rawAuthor !== null && typeof rawAuthor.name === "string" && rawAuthor.name.trim()
        ? rawAuthor.name
        : decodedAuthor;
  const works = useMemo(() => data?.works ?? [], [data?.works]);
  const filteredWorks = useMemo(() => {
    const byQuery = filterTitlesByLocalQuery(works, workQuery);
    const byMedium = mediumFilter === "all" ? byQuery : byQuery.filter((w) => w.type === mediumFilter);
    if (sortOrder === "default") return byMedium;
    return [...byMedium].sort((a, b) => {
      if (sortOrder === "rating") return (b.stats?.ratingAvg ?? 0) - (a.stats?.ratingAvg ?? 0);
      return (b.stats?.views ?? 0) - (a.stats?.views ?? 0);
    });
  }, [works, workQuery, mediumFilter, sortOrder]);

  const totalViews = typeof data?.totalViews === "number" && Number.isFinite(data.totalViews) ? data.totalViews : 0;
  const avg = typeof data?.avg === "number" && Number.isFinite(data.avg) ? data.avg : 0;
  const genres = Array.isArray(data?.genres) ? data.genres : [];
  const rawPlatformSource = Array.isArray(data?.platforms)
    ? data.platforms
    : works.flatMap((w) => (w.availability ?? []).map((a) => a?.platformId));
  const platforms = [
    ...new Set(
      rawPlatformSource
        .map((item) => normalizePlatformId(item))
        .filter((id): id is PlatformId => id !== null),
    ),
  ];
  const snapDate = data?.generatedAt ? snapshotDateLabel(data.generatedAt) : null;

  const sharePath = authorParam ? `/author/${encodeURIComponent(decodedAuthor)}` : "/authors";
  const shareDescription = compactPublicShareDescription(
    data
      ? `${author} 작가의 작품 ${works.length}편${genres.length ? ` · ${genres.slice(0, 3).join("·")}` : ""}`
      : null,
    `${author} 작가의 작품과 장르별 활동을 한곳에서 확인해 보세요.`,
  );

  const handleCopyAuthorViewLink = async () => {
    const qs = searchParams.toString();
    const fullUrl = `${window.location.origin}${sharePath}${qs ? `?${qs}` : ""}`;
    if (await copyText(fullUrl)) toast(pickLang("작가 주소를 복사했어요", "Author link copied"), { tone: "success" });
    else toast(pickLang("주소창에서 직접 복사해 주세요", "Copy the link from the address bar"), { tone: "error" });
  };

  const compareHref =
    filteredWorks.length >= 2
      ? `/compare?a=${encodeURIComponent(filteredWorks[0]!.slug)}&b=${encodeURIComponent(filteredWorks[1]!.slug)}`
      : null;

  useDocumentTitle(author || "작가");
  useMetaDescription(data ? `${shareDescription} — 툰스튜디오에서 작가별로 모아 봐요.` : null);
  usePageSocialMeta({
    canonicalPath: sharePath,
    title: `${author} 작가`,
    description: shareDescription,
    type: "website",
  });
  const canonicalUrl = `${SITE_URL}${sharePath}`;
  const missingAuthor = notFound || (!loading && !error && authorParam && data === null);
  useMetaRobots(missingAuthor ? NOINDEX_PRIVATE_ROBOTS : null);
  useJsonLd(data ? {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "ProfilePage",
        "@id": `${canonicalUrl}#profile`,
        url: canonicalUrl,
        name: `${author} 작가`,
        description: shareDescription,
        mainEntity: {
          "@type": "Person",
          "@id": `${canonicalUrl}#person`,
          name: author,
          url: canonicalUrl,
          knowsAbout: genres,
        },
        hasPart: works.slice(0, 20).map((work) => ({
          "@type": work.type === "webtoon" ? "ComicSeries" : "CreativeWorkSeries",
          name: work.title,
          url: `${SITE_URL}/title/${encodeURIComponent(work.slug)}`,
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "작가", item: `${SITE_URL}/authors` },
          { "@type": "ListItem", position: 2, name: author, item: canonicalUrl },
        ],
      },
    ],
  } : null);

  if (missingAuthor) return <NotFoundPage />;

  const ready = !loading && !error && Boolean(data);
  const mediumOptions = [
    ["all", pickLang("전체", "All")],
    ["webtoon", pickLang("웹툰", "Webtoon")],
    ["webnovel", pickLang("웹소설", "Web novel")],
  ] as const;
  const sortOptions = [
    ["default", pickLang("기본 순서", "Default order")],
    ["rating", pickLang("평점 높은 순", "Highest rated")],
    ["views", pickLang("조회 많은 순", "Most views")],
  ] as const;
  const filterName = [
    mediumOptions.find(([id]) => id === mediumFilter)?.[1],
    ...(sortOrder === "default" ? [] : [sortOptions.find(([id]) => id === sortOrder)?.[1]]),
  ].join(" · ");
  const canFilter = ready && (works.length >= 2 || Boolean(workQuery) || mediumFilter !== "all");
  const visibleWorks = showAllWorks ? filteredWorks : filteredWorks.slice(0, FIRST_WORKS);
  const hiddenWorks = filteredWorks.length - visibleWorks.length;

  return (
    <Container size="wide" className="py-4 sm:py-6">
      <SceneHead
        scene="nightboat"
        size="strip"
        title={author}
        moreLabel={pickLang("더보기", "More")}
        more={[
          ...(canFilter ? [{ id: "search", label: pickLang("작품 안에서 찾기", "Search works"), icon: Search, onSelect: () => setSearchOpen(true), opensPanel: true }] : []),
          ...(compareHref ? [{ id: "compare", label: pickLang("대표 2작 비교", "Compare top 2"), icon: ArrowLeftRight, to: compareHref }] : []),
          { id: "copy", label: pickLang("주소 복사", "Copy link"), icon: Link2, onSelect: () => void handleCopyAuthorViewLink() },
          { id: "authors", label: pickLang("다른 작가", "Other authors"), icon: UsersRound, to: "/authors" },
        ]}
      />

      {ready ? (
        <PageExtra>
          <dl className="mb-4 flex flex-wrap items-center gap-6">
            <div>
              <dt className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.catalog.AuthorPage", "ko", "참여작")}</dt>
              <dd className="numeral text-2xl text-fg">{works.length}</dd>
            </div>
            <div>
              <dt className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.catalog.AuthorPage", "ko", "평균 별점")}</dt>
              <dd className="flex items-center gap-1.5">
                <span className="numeral text-2xl text-fg">{avg.toFixed(1)}</span>
                <Stars value={avg} size="sm" />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-fg-3">{translateCurrentStaticSourceText("domains.catalog.AuthorPage", "ko", "누적 조회")}</dt>
              <dd className="numeral text-2xl text-fg">{formatCount(totalViews)}</dd>
            </div>
          </dl>
          <AuthorPortfolioVisualHud author={author} works={works} avgRating={avg} totalViews={totalViews} genres={genres} isKo={isKo} />
          <div className="flex flex-wrap gap-1.5">
            {genres.map((genre) => (
              <GenreChip key={genre} genre={genre} size="sm" />
            ))}
          </div>
          {platforms.length > 0 && (
            <div data-testid="author-platform-list" className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {platforms.map((pid) => {
                const p = PLATFORMS[pid];
                if (!p) return null;
                return (
                  <Link
                    key={pid}
                    href={`/explore?platforms=${encodeURIComponent(pid)}`}
                    className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line bg-card/60 px-3 py-1 text-xs text-fg-2 transition-colors hover:border-accent/50 hover:text-accent"
                  >
                    <span className="size-1.5 rounded-full" style={{ background: p.color }} aria-hidden="true" />
                    {p.short}
                  </Link>
                );
              })}
            </div>
          )}
          <div className="mt-4 max-w-sm">
            <NewsletterSubscribeButton authorName={author} />
          </div>
          <Suspense fallback={null}>
            <SharePageButton
              path={sharePath}
              text={`${author} 작가`}
              description={shareDescription}
              label="작가 페이지 공유"
              actionLabel="작가 작품 보기"
              className="mt-4"
            />
          </Suspense>
          <p data-testid="catalog-provenance-meta" className="mt-3 text-xs text-fg-3">
            {snapDate ? `${snapDate} 기준 공개 카탈로그 스냅샷` : "공개 카탈로그 스냅샷 기준"} · 참여작 집계(추정 지표 포함)
          </p>
        </PageExtra>
      ) : null}

      <section aria-labelledby="author-works-title" className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="author-works-title" className="text-xl font-bold tracking-tight text-fg">
            {translateCurrentStaticSourceText("domains.catalog.AuthorPage", "ko", "작품 목록")}
            {!loading && !error && works.length > 0 ? <span className="numeral ml-2 text-base font-semibold text-fg-3">{filteredWorks.length.toLocaleString(pickLang("ko-KR", "en-US"))}</span> : null}
          </h2>
          {canFilter ? (
            <MoreMenu
              label={pickLang("참여작 거르기와 순서", "Filter and sort works")}
              text={filterName}
              icon={SlidersHorizontal}
              items={[
                ...mediumOptions.map(([id, label]) => ({ id, label, active: mediumFilter === id, onSelect: () => updateWorkParams({ type: id }) })),
                ...sortOptions.map(([id, label]) => ({ id: `sort-${id}`, label, active: sortOrder === id, onSelect: () => updateWorkParams({ sort: id }) })),
              ]}
            />
          ) : null}
        </div>
        {canFilter && (searchOpen || workQuery) ? (
          <label className="mt-3 flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3 text-xs text-fg-2 focus-within:border-accent/55">
            <Search size={14} className="shrink-0 text-fg-3" aria-hidden="true" />
            <span className="sr-only">{pickLang("작가 작품 내 검색", "Search author works")}</span>
            <input
              ref={searchInput}
              type="search"
              value={workQuery}
              onChange={(event) => updateWorkParams({ q: event.target.value })}
              placeholder={pickLang("참여작 제목·장르·태그 검색", "Search titles, genres, tags")}
              className="min-w-0 flex-1 bg-transparent text-xs text-fg outline-none placeholder:text-fg-3"
            />
            {workQuery ? (
              <button
                type="button"
                onClick={() => updateWorkParams({ q: "" })}
                aria-label={pickLang("참여작 검색 지우기", "Clear work search")}
                className="grid min-h-11 min-w-11 -mr-2 shrink-0 place-items-center rounded-lg text-fg-3 hover:bg-panel hover:text-fg"
              >
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </label>
        ) : null}
        <div className="mt-4">
          {loading ? (
            <div className={AUTHOR_WORKS_GRID}>
              {Array.from({ length: 10 }).map((_, index) => (
                <div key={index} className="space-y-2.5">
                  <span className="skeleton block aspect-[3/4] rounded-xl" />
                  <span className="skeleton block h-4 w-3/4" />
                  <span className="skeleton block h-3 w-1/2" />
                </div>
              ))}
            </div>
          ) : error ? (
            <ErrorState title={translateCurrentStaticSourceText("domains.catalog.AuthorPage", "ko", "작가 데이터를 불러오지 못했어요.")} message={error} onRetry={reload} />
          ) : works.length === 0 ? (
            <ActionableEmptyState
              icon={PenLine}
              title={translateCurrentStaticSourceText("domains.catalog.AuthorPage", "ko", "등록된 작품이 아직 없어요")}
              description={translateCurrentStaticSourceText("domains.catalog.AuthorPage", "ko", "이 작가의 공개 작품이 등록되면 여기에 표시돼요. 다른 작가의 작품을 둘러보세요.")}
              primary={{ href: "/authors", label: translateCurrentStaticSourceText("domains.catalog.AuthorPage", "ko", "다른 작가 둘러보기") }}
              secondary={{ href: "/explore", label: translateCurrentStaticSourceText("domains.catalog.AuthorPage", "ko", "작품 탐색하기") }}
              art="library"
            />
          ) : filteredWorks.length === 0 ? (
            <div
              role="status"
              data-testid="author-works-search-empty"
              className="rounded-2xl border border-dashed border-line bg-card/50 p-8 text-center"
            >
              <p className="text-sm font-semibold text-fg">
                {pickLang(
                  `“${workQuery.trim() || mediumFilter}” 조건에 맞는 참여작이 없어요.`,
                  `No works matched "${workQuery.trim() || mediumFilter}".`,
                )}
              </p>
              <p className="mt-1 text-xs text-fg-3">
                {pickLang(
                  "다른 키워드나 매체 필터로 바꾸거나 초기화해 전체 참여작을 확인해 보세요.",
                  "Try another keyword or medium filter, or reset to see all works.",
                )}
              </p>
              <button
                type="button"
                onClick={resetWorkFilters}
                className="mt-4 inline-flex min-h-11 items-center rounded-xl border border-line bg-card px-4 text-xs font-bold text-accent hover:border-accent/50"
              >
                {pickLang("참여작 검색 초기화", "Reset work filters")}
              </button>
            </div>
          ) : (
            <>
              <div className={AUTHOR_WORKS_GRID}>
                {visibleWorks.map((title, index) => (
                  <TitleCard key={title.id} title={title} index={index} />
                ))}
              </div>
              {hiddenWorks > 0 ? (
                <button
                  type="button"
                  onClick={() => setShowAllWorks(true)}
                  className="mt-4 inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-line bg-card px-4 text-sm font-semibold text-fg hover:bg-raised"
                >
                  {pickLang(`작품 ${hiddenWorks}편 더 보기`, `Show ${hiddenWorks} more works`)}
                </button>
              ) : null}
            </>
          )}
        </div>
      </section>

      <AuthorNoticeSection authorName={author} className="mt-6" />

      {!loading && !error && works.length > 0 && (
        <SiteDisclosure title={pickLang("팬카페", "Fan cafe")} className="mt-6">
          <FanCafePanel scope="author" targetId={author} targetLabel={author} compact />
        </SiteDisclosure>
      )}
    </Container>
  );
}
