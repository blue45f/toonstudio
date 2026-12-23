import { BookOpen, ExternalLink, Film, Headphones, Library, Link2, Newspaper, Play, Search, X } from "lucide-react";
import { QueryInput } from "@/shared/components/QueryInput";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import type { SceneId } from "@/shared/components/scene/scene-media";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { SiteShowMoreButton } from "@/domains/legal/public/site-rail";
import { useShowMore } from "@/domains/legal/public/site-show-more";
import { useApiResource } from "@/platform/use-api-resource";
import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { LoadErrorLine } from "@/shared/components/feedback/load-error-line";
import { Container } from "@/shared/components/section";
import { SiteContextualSubNav } from "@/shared/components/site-contextual-subnav";
import { formatI18nTemplate, getCurrentUiLocale, useBilingual, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { relativeDate } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { copyText } from "@/shared/lib/copy-text";
import { toast } from "@/shared/lib/toast-store";

type NewsCategory = "industry" | "adaptation" | "event" | "novel" | "title";
type CategoryFilter = NewsCategory | "all";

interface NewsRelatedTitle {
  slug: string;
  title: string;
}
interface NewsItem {
  title: string;
  source: string;
  url: string;
  date: string;
  category?: NewsCategory;
  related?: NewsRelatedTitle[];
}
interface NewsResponse {
  items: NewsItem[];
  generatedAt: string;
}

const NEWS_PAGE_SIZE = 8;
const NEWS_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["news-editorial"];
const NEWS_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-discover-ranking-cuts")
  ?? NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const NEWS_VIDEO_OVERVIEW =
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5.find((item) => item.id === "nbvid-catalog-reading")
  ?? NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5[0];
const NEWS_VIDEO_CAPTIONS_SRC = "data:text/vtt;charset=utf-8,WEBVTT";

const CATEGORY_LABEL: Readonly<Record<NewsCategory, readonly [ko: string, en: string]>> = {
  industry: ["산업", "Industry"],
  adaptation: ["영상화", "Adaptations"],
  event: ["공모전·행사", "Contests & events"],
  novel: ["웹소설", "Web novels"],
  title: ["신작", "New releases"],
};
const CATEGORY_SCENE: Readonly<Record<NewsCategory, SceneId>> = {
  industry: "printing", adaptation: "filming", event: "fest", novel: "bookstacks", title: "unveil",
};
const CATEGORY_ORDER: readonly NewsCategory[] = ["industry", "adaptation", "event", "novel", "title"];

function parseNewsCategoryParam(raw: string | null): CategoryFilter {
  return raw && (CATEGORY_ORDER as readonly string[]).includes(raw) ? (raw as NewsCategory) : "all";
}

function newsDateLabel(raw: string, locale: string): string {
  const time = new Date(raw).getTime();
  if (Number.isNaN(time)) return "";
  return relativeDate(new Date(time).toISOString(), new Date(), locale);
}

function fmtGeneratedAt(raw: string): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function sourceInitial(source: string): string {
  const match = /[\p{L}\p{N}]/u.exec(source);
  return match ? match[0].toUpperCase() : "N";
}

function NewsRow({ item, categoryLabel, dateLabel, openLabel }: {
  readonly item: NewsItem;
  readonly categoryLabel: string | null;
  readonly dateLabel: string;
  readonly openLabel: string;
}) {
  const related = item.related ?? [];
  return (
    <li className="rounded-2xl border border-line bg-card/40 transition-colors hover:border-line-strong hover:bg-card/70">
      <a href={item.url} target="_blank" rel="noopener noreferrer" className="group flex min-h-11 items-start gap-3 rounded-2xl p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl border border-accent/25 bg-accent-soft text-base font-bold text-accent">
          {sourceInitial(item.source)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-3 block text-pretty break-keep text-base font-semibold leading-snug text-fg group-hover:text-accent">
            {item.title}
            <span className="sr-only"> ({openLabel})</span>
          </span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-2">
            {categoryLabel ? <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2">{categoryLabel}</span> : null}
            {item.source ? <span className="font-medium">{item.source}</span> : null}
            {dateLabel ? <span className="tnum">{dateLabel}</span> : null}
          </span>
        </span>
        <ExternalLink size={15} className="mt-1 shrink-0 text-fg-3 transition-colors group-hover:text-accent" aria-hidden="true" />
      </a>
      {related.length > 0 ? (
        <div className="flex flex-wrap gap-x-4 gap-y-1.5 px-4 pb-3.5 pl-[4.25rem]">
          {related.map((entry) => (
            <span
              key={entry.slug}
              className="inline-flex max-w-full items-center gap-1.5 text-sm font-medium text-fg-2"
            >
              <BookOpen size={13} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{entry.title}</span>
            </span>
          ))}
        </div>
      ) : null}
    </li>
  );
}

export function NewsPage() {
  useBilingualI18nRevision();
  const bt = useBilingual("NewsPage");
  const { data, loading, error, reload } = useApiResource<NewsResponse>(
    "/data/news.json",
    bt("뉴스를 불러오지 못했어요.", "Couldn't load the news."),
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = parseNewsCategoryParam(searchParams.get("cat"));
  const q = searchParams.get("q") ?? "";
  const urlRelatedOnly = searchParams.get("withWorks") === "1";

  const [tab, setTab] = useState<CategoryFilter>(() => urlTab);
  const [relatedOnly, setRelatedOnly] = useState<boolean>(() => urlRelatedOnly);
  const [heroVideoOpen, setHeroVideoOpen] = useState(false);
  const [heroAudioOpen, setHeroAudioOpen] = useState(false);

  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);
  useEffect(() => {
    setRelatedOnly(urlRelatedOnly);
  }, [urlRelatedOnly]);

  const syncNewsParams = (patch: {
    readonly cat?: CategoryFilter;
    readonly q?: string;
    readonly withWorks?: boolean;
  }) => {
    if (patch.cat !== undefined) setTab(patch.cat);
    if (patch.withWorks !== undefined) setRelatedOnly(patch.withWorks);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (patch.cat !== undefined) {
          if (patch.cat !== "all") next.set("cat", patch.cat);
          else next.delete("cat");
        }
        if (patch.q !== undefined) {
          if (patch.q.trim()) next.set("q", patch.q);
          else next.delete("q");
        }
        if (patch.withWorks !== undefined) {
          if (patch.withWorks) next.set("withWorks", "1");
          else next.delete("withWorks");
        }
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  };

  const items = data?.items ?? [];
  const query = q.trim().toLowerCase();

  const countByCategory: Partial<Record<NewsCategory, number>> = {};
  let relatedMatchCount = 0;
  for (const item of items) {
    if (item.category) countByCategory[item.category] = (countByCategory[item.category] ?? 0) + 1;
    if ((item.related?.length ?? 0) > 0) relatedMatchCount += 1;
  }

  const filtered = items.filter((item) => {
    if (tab !== "all" && item.category !== tab) return false;
    if (relatedOnly && (item.related?.length ?? 0) === 0) return false;
    if (!query) return true;
    const haystack = `${item.title} ${item.source} ${(item.related ?? []).map((entry) => entry.title).join(" ")}`.toLowerCase();
    return haystack.includes(query);
  });
  const feed = useShowMore(filtered.length, NEWS_PAGE_SIZE, `${tab}|${query}|${relatedOnly ? "1" : "0"}`);

  const filterActive = tab !== "all" || query.length > 0 || relatedOnly;
  const generatedAtLabel = data?.generatedAt ? fmtGeneratedAt(data.generatedAt) : "";
  const categoryItems: MoreItem[] = [
    { id: "all", label: `${bt("전체", "All")} ${items.length}`, scene: "kiosk", active: tab === "all", onSelect: () => syncNewsParams({ cat: "all" }) },
    ...CATEGORY_ORDER.map((id) => ({
      id, label: `${bt(...CATEGORY_LABEL[id])} ${countByCategory[id] ?? 0}`, scene: CATEGORY_SCENE[id], active: tab === id, onSelect: () => syncNewsParams({ cat: id }),
    })),
  ];
  const tabLabel = tab === "all" ? bt("전체", "All") : bt(...CATEGORY_LABEL[tab]);
  // 소식 카드는 원문 하나로만 이어지므로, 소식에 나온 작품은 목록 아래에 모아 둔다.
  const relatedTitles = [...new Map(filtered.flatMap((item) => item.related ?? []).map((entry) => [entry.slug, entry])).values()];
  const resetFilters = () => {
    setTab("all");
    setRelatedOnly(false);
    setSearchParams(new URLSearchParams(), { replace: true, preventScrollReset: true });
  };

  const handleCopyNewsLink = async () => {
    const qs = searchParams.toString();
    const shareUrl = `${window.location.origin}/news${qs ? `?${qs}` : ""}`;
    if (await copyText(shareUrl)) {
      toast(bt("소식 링크를 복사했어요", "News link copied"), { tone: "success" });
    } else {
      toast(bt("주소창에서 직접 복사해 주세요", "Copy the link from the address bar"), { tone: "error" });
    }
  };

  const discoverStep = { href: "/discover", scene: "cards", title: bt("작품 탐색", "Discover stories"), body: bt("소식에 나온 작품을 검색하고 비슷한 작품을 찾아요.", "Search the stories in the news and find similar ones.") } as const;
  const opportunityStep = { href: "/opportunities", scene: "summit", title: bt("공모·지원", "Opportunities"), body: bt("공모전·지원사업을 저장하고 접수를 준비해요.", "Save contests and grants and prepare your entry.") } as const;
  const communityStep = { href: "/community", scene: "together", title: bt("커뮤니티", "Community"), body: bt("읽은 소식과 작품 이야기를 함께 나눠요.", "Talk about what you read with other fans and creators.") } as const;
  const nextSteps = tab === "event" ? [opportunityStep, discoverStep, communityStep] : [discoverStep, opportunityStep, communityStep];
  const locale = getCurrentUiLocale();
  const moreItems: MoreItem[] = [
    ...(relatedMatchCount > 0 || relatedOnly
      ? [{
          id: "related-only",
          label: bt("작품 소식만", "Story news only"),
          icon: BookOpen,
          active: relatedOnly,
          onSelect: () => syncNewsParams({ withWorks: !relatedOnly }),
        }]
      : []),
    ...(relatedTitles.length > 0
      ? [{ id: "related-titles", label: bt("소식 속 작품", "Stories in the news"), icon: Library, href: "#news-stories" }]
      : []),
    { id: "copy-link", label: bt("링크 복사", "Copy link"), icon: Link2, onSelect: () => void handleCopyNewsLink() },
  ];

  return (
    <Container size="wide" className="py-4 sm:py-6">
      <SceneHead
        scene="kiosk"
        size="strip"
        title={bt("소식", "News")}
        titleId="news-title"
        corner={<SiteContextualSubNav pathnameOverride="/news" />}
        action={items.length > 0 || loading
          ? { label: bt("읽기", "Read"), icon: Newspaper, href: "#news-latest", disabled: items.length === 0 }
          : undefined}
        more={items.length > 0 ? moreItems : undefined}
        moreLabel={bt("더보기", "More")}
      />

      <div className="mt-4">
        <AtelierPageVisualHero
          testId="news-atelier-visual-hero"
          imageSrc={NEWS_HERO.src}
          imageAlt={bt(NEWS_HERO.altKo, NEWS_HERO.altEn)}
          eyebrow={bt(NEWS_HERO.eyebrowKo, NEWS_HERO.eyebrowEn)}
          title={bt(NEWS_HERO.titleKo, NEWS_HERO.titleEn)}
          subtitle={bt(NEWS_HERO.subtitleKo, NEWS_HERO.subtitleEn)}
          chips={NEWS_HERO.chips.map((chip) => ({
            label: bt(chip.labelKo, chip.labelEn),
            value: bt(chip.valueKo, chip.valueEn),
          }))}
          disclosureLabel={bt("출처 안내 · 시청각 브리핑", "Source notice & audiovisual briefing")}
          disclosureCount={2}
        >
          <p className="m-0">
            {bt("헤드라인·출처·날짜만 표기하며 본문은 각 발행처에 있어요. 출처: Google News.", "Only headlines, sources and dates are shown; full articles stay with each publisher. Source: Google News.")}
            {generatedAtLabel ? <span className="tnum"> · {generatedAtLabel} {bt("갱신", "updated")}</span> : null}
          </p>
          <div className="flex flex-wrap gap-2">
            {NEWS_VIDEO_OVERVIEW ? (
              <button
                type="button"
                data-testid="news-video-brief-toggle"
                aria-pressed={heroVideoOpen}
                onClick={() => setHeroVideoOpen((open) => !open)}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                  heroVideoOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {heroVideoOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                <Film size={14} aria-hidden="true" className="shrink-0" />
                <span>
                  {heroVideoOpen
                    ? bt("동영상 브리핑 닫기", "Close video briefing")
                    : `${bt(NEWS_VIDEO_OVERVIEW.titleKo, NEWS_VIDEO_OVERVIEW.titleEn)} (${NEWS_VIDEO_OVERVIEW.durationLabel})`}
                </span>
              </button>
            ) : null}
            {NEWS_AUDIO_GUIDE ? (
              <button
                type="button"
                data-testid="news-audio-guide-toggle"
                aria-pressed={heroAudioOpen}
                onClick={() => setHeroAudioOpen((open) => !open)}
                className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                  heroAudioOpen
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-card text-fg hover:border-accent hover:bg-accent-soft hover:text-accent"
                }`}
              >
                {heroAudioOpen ? <X size={14} aria-hidden="true" className="shrink-0" /> : <Play size={14} aria-hidden="true" className="shrink-0" />}
                <Headphones size={14} aria-hidden="true" className="shrink-0" />
                <span>
                  {heroAudioOpen
                    ? bt("오디오 가이드 닫기", "Close audio guide")
                    : bt(NEWS_AUDIO_GUIDE.titleKo, NEWS_AUDIO_GUIDE.titleEn)}
                </span>
              </button>
            ) : null}
          </div>
          {heroVideoOpen && NEWS_VIDEO_OVERVIEW ? (
            <video
              controls
              playsInline
              preload="none"
              poster={NEWS_VIDEO_OVERVIEW.posterSrc}
              src={NEWS_VIDEO_OVERVIEW.videoSrc}
              aria-label={bt(NEWS_VIDEO_OVERVIEW.titleKo, NEWS_VIDEO_OVERVIEW.titleEn)}
              className="aspect-video w-full max-w-md rounded-lg border border-line bg-card"
            >
              <track
                kind="captions"
                src={NEWS_VIDEO_CAPTIONS_SRC}
                srcLang="ko"
                label={bt("한국어 자막", "Korean captions")}
                default
              />
            </video>
          ) : null}
          {heroAudioOpen && NEWS_AUDIO_GUIDE ? (
            <audio
              controls
              preload="none"
              src={NEWS_AUDIO_GUIDE.src}
              aria-label={bt(NEWS_AUDIO_GUIDE.titleKo, NEWS_AUDIO_GUIDE.titleEn)}
              className="w-full"
            >
              <track
                kind="captions"
                src={NEWS_AUDIO_GUIDE.captionsSrc}
                srcLang="ko"
                label={bt("한국어 자막", "Korean captions")}
                default
              />
            </audio>
          ) : null}
        </AtelierPageVisualHero>
      </div>

      {!loading && !error && items.length > 0 ? (
        <div className="mt-5 flex flex-col gap-3" data-news-filters="">
          <PageExtra>
          <SurfaceTelemetryAudioHud
            testId="news-telemetry-hud"
            audioButtonTestId="news-telemetry-audio-btn"
            locale={locale === "en" ? "en" : "ko"}
            title={bt("웹툰·웹소설 소식 분포", "Industry news feed distribution")}
            summaryBadge={tab === "all" ? bt("전체 분야", "All categories") : bt(...CATEGORY_LABEL[tab])}
            segments={[
              { id: "matched", label: bt("일치 소식", "Matched"), value: filtered.length, tone: "accent" },
              { id: "linked", label: bt("작품 연결", "Catalog-linked"), value: relatedMatchCount, tone: "good" },
              { id: "visible", label: bt("현재 표시", "Visible now"), value: feed.visible, tone: "cool" },
            ]}
          />
          </PageExtra>
          <div className="flex flex-wrap items-center gap-2">
            <MoreMenu label={`${bt("소식 카테고리", "News categories")}: ${tabLabel}`} text={tab === "all" ? bt("갈래", "Topics") : tabLabel} items={categoryItems} />
            <label className="flex min-h-12 min-w-[12rem] flex-1 max-w-md items-center gap-2.5 rounded-2xl border border-line bg-canvas px-4 transition-colors focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/25">
              <Search size={16} className="shrink-0 text-fg-3" aria-hidden="true" />
              <span className="sr-only">{bt("뉴스 키워드 검색", "Search the news")}</span>
              <QueryInput
                type="search"
                value={q}
                onChange={(event) => syncNewsParams({ q: event.target.value })}
                placeholder={bt("헤드라인·매체·작품 검색", "Search headlines, outlets or stories")}
                autoComplete="off"
                enterKeyHint="search"
                className="min-w-0 flex-1 bg-transparent text-base text-fg outline-none placeholder:text-fg-3"
              />
            </label>

            {relatedOnly ? (
              <button
                type="button"
                data-testid="news-related-only-clear"
                aria-label={bt("작품 소식만 보기 끄기", "Turn off story news only")}
                onClick={() => syncNewsParams({ withWorks: false })}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-accent/55 bg-accent-soft px-3.5 text-sm font-semibold text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                <BookOpen size={14} aria-hidden="true" />
                {bt("작품 소식만", "Story news only")}
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <section className="mt-5" aria-label={bt("소식 목록", "News list")}>
        {loading ? (
          <ul className="grid gap-2.5 lg:grid-cols-2" aria-hidden="true">
            {Array.from({ length: 4 }).map((_, index) => (
              <li key={index} className="skeleton h-20 rounded-2xl" />
            ))}
          </ul>
        ) : error ? (
          <LoadErrorLine title={bt("뉴스를 불러오지 못했어요.", "Couldn't load the news.")} detail={error} onRetry={reload} />
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line bg-card/40 px-6 py-14 text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-raised text-fg-3"><Newspaper size={22} aria-hidden="true" /></span>
            <div>
              <p className="font-semibold text-fg">{bt("표시할 소식이 없어요", "No news to show")}</p>
              <p className="mt-1 max-w-xs text-sm text-fg-2">{bt("새 헤드라인이 모이면 이곳에 표시돼요. 잠시 후 다시 확인해 주세요.", "New headlines will appear here. Please check back in a moment.")}</p>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line bg-card/40 px-6 py-12 text-center" role="status">
            <span className="grid size-12 place-items-center rounded-2xl bg-raised text-fg-3"><Search size={20} aria-hidden="true" /></span>
            <div>
              <p className="font-semibold text-fg">{bt("조건에 맞는 소식이 없어요", "No news matches")}</p>
              <p className="mt-1 max-w-xs text-sm text-fg-2">{bt("다른 카테고리를 고르거나 검색어를 바꿔 보세요.", "Pick another category or change the search.")}</p>
            </div>
            {filterActive ? (
              <button type="button" onClick={resetFilters} className="min-h-11 rounded-full border border-line bg-card px-4 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70">
                {bt("필터 초기화", "Reset filters")}
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <p className="mb-2.5 text-sm text-fg-2" role="status">
              {formatI18nTemplate(bt("소식 {v0}건 중 {v1}건 표시", "Showing {v1} of {v0} stories"), { v0: filtered.length, v1: feed.visible })}
            </p>
            <ul id="news-latest" className="grid scroll-mt-24 gap-2.5 lg:grid-cols-2" aria-label={bt("소식 목록", "News list")}>
              {filtered.slice(0, feed.visible).map((item, index) => {
                const label = item.category ? bt(...CATEGORY_LABEL[item.category]) : null;
                return (
                  <NewsRow
                    key={`${index}-${item.url}`}
                    item={item}
                    categoryLabel={label}
                    dateLabel={newsDateLabel(item.date, locale)}
                    openLabel={bt("새 창에서 열림", "opens in a new tab")}
                  />
                );
              })}
            </ul>
            <SiteShowMoreButton
              remaining={feed.remaining}
              onClick={() => feed.showMore()}
              label={formatI18nTemplate(bt("소식 더 보기 · {v0}건 남음", "Show more · {v0} left"), { v0: feed.remaining })}
            />
          </>
        )}
      </section>

      {!loading && !error && relatedTitles.length > 0 ? (
        <section id="news-stories" tabIndex={-1} className="mt-8 scroll-mt-24" aria-labelledby="news-stories-title">
          <h2 id="news-stories-title" className="text-lg font-bold text-fg sm:text-xl">{bt("소식 속 작품", "Stories in the news")}</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {relatedTitles.map((entry) => (
              <li key={entry.slug} className="max-w-full">
                <Link
                  href={`/title/${encodeURIComponent(entry.slug)}`}
                  className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full border border-accent/25 bg-accent-soft/40 px-3 text-sm font-medium text-accent transition-colors hover:border-accent/60 hover:bg-accent-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                >
                  <BookOpen size={13} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{entry.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-10 sm:mt-12" aria-labelledby="news-next-title">
        <h2 id="news-next-title" className="text-lg font-bold text-fg sm:text-xl">{bt("소식을 읽은 다음엔", "After the news")}</h2>
        <PictureGrid className="mt-3 max-w-3xl grid-cols-3!">
          {nextSteps.map((step) => (
            <PictureTile key={step.href} to={step.href} scene={step.scene} label={step.title} description={step.body} />
          ))}
        </PictureGrid>
      </section>
    </Container>
  );
}
