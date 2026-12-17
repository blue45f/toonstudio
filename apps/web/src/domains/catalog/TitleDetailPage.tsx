import { catalogStatusText } from "./catalog-status-i18n";
import {
  formatI18nTemplate,
  translateBilingualValueForActiveLocale,
  translateCurrentStaticSourceText,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { SITE_URL } from "@toonstudio/contracts/business";
import { canonicalCatalogSlug } from "@toonstudio/contracts/public-share-path";
import { ArrowRight, Bookmark, Eye, Heart, Layers, MapPin, MessageSquareText, PenLine, Star } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigationType, useParams } from "react-router-dom";

import type { StudioPublicWiki } from "@/domains/creator/public/world-wiki";
import { SiteSectionTabs, SiteTabPanel, type SiteSectionTab } from "@/domains/legal/public/site-section-tabs";

import { TitleDetailBreadcrumb } from "./TitleDetailBreadcrumb";
import { TitleDetailCreationBridgeCard } from "./TitleDetailCreationBridgeCard";
import { TitleDetailHero } from "./TitleDetailHero";
import { TitleVisualSummaryStrip } from "./TitleVisualSummaryStrip";
import { TitleDetailQuickDecisionRibbon } from "./discovery-ribbons/TitleDetailQuickDecisionRibbon";
import { TitleEpisodeSection } from "./TitleEpisodeSection";
import { TitleNotFound } from "./TitleNotFound";
import { WorldWikiSection } from "./WorldWikiSection";
import { snapshotDateLabel } from "./discover-home";
import { isPlaceholderAuthorName, useLocalCatalogFallback } from "./local-catalog-fallback";
import {
  buildTitleDetailJsonLd,
  buildTitleMetaDescription,
  buildTitlePricingTransitions,
  buildTitleTrustSignals,
} from "./title-detail-meta";
import { resolveTitleEpisodes } from "./title-episodes";
import { readTitleEpisodeRowState, titleEpisodeRowId } from "./title-episode-navigation";
import { useTitleTrustSeal } from "./use-title-trust-seal";
import { TitleEarlyAccessNotice } from "@/domains/monetization/public/title-early-access";
import { AuthorNoticeSection } from "@/domains/author-notices/public/author-notices";


import type { SeedReview, Title } from "@/shared/lib/types";

import { AdaptationGraph } from "@/shared/components/adaptation-graph";
import { AvailabilityRouter } from "@/shared/components/availability";
import { CollectionAdd } from "@/shared/components/collection-add";
import { FanCafePanel } from "@/domains/community/public/fan-cafe-panel";
import { PriceCompare } from "@/shared/components/price-compare";
import { PriceTransitionTimeline } from "@/shared/components/price-transition-timeline";
import { ReviewTrustCard } from "@/shared/components/review-trust-card";
import { AvailabilityHistoryPanel } from "@/domains/engagement/public/availability-history-panel";
import { useEngagement } from "@/domains/engagement/public/engagement-store";
import { PersonalContentPreferenceNotice } from "@/domains/engagement/public/personal-content-preference-notice";
import { ReadStateSelector } from "@/shared/components/read-state";
import { ReviewCard, ReviewForm, useCommunityResource } from "@/domains/community/public/reviews";
import { getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { buildThreeCutRemixBlueprint } from "@/shared/lib/title-to-three-cut-remix-bridge";
import { ScoreBreakdown } from "@/shared/components/score-breakdown";
import { PageEntrance } from "@/shared/components/page-entrance/PageEntrance";
import { Rail, Section, Container } from "@/shared/components/section";
import { ShareButton } from "@/shared/components/share-button";
import { SubscribeButton } from "@/shared/components/subscribe-button";
import { NewsletterSubscribeButton } from "@/domains/newsletter/public/newsletter-subscribe-button";
import { TitleCard } from "@/shared/components/title-card";
import { TitleExternal } from "@/shared/components/title-external";
import { TitleFanWorks } from "@/shared/components/title-fan-works";
import { TitleOst } from "@/shared/components/title-ost";
import { Badge, GenreChip } from "@/shared/components/ui/chip";
import { DistributionBars, GenreSpectrum, MeterBar } from "@/shared/components/ui/spectrum-bar";
import { Stars } from "@/shared/components/ui/stars";
import { statsAreEstimated } from "@/shared/lib/estimate";
import { useApp } from "@/shared/lib/store";
import { mergedUniverse } from "@/shared/lib/title-universe";
import { formatCount } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { useAppConfig } from "@/platform/environment/use-app-config";
import {
  useDocumentTitle,
  useJsonLd,
  useMetaDescription,
  useMetaRobots,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";


interface TitleDetailResponse {
  title: Title;
  reviews: SeedReview[];
  reviewsStatus?: "available" | "unavailable";
  similar: Title[];
  byAuthor?: Title[];
  original: Title;
  adaptations: Title[];
  hasFamily: boolean;
  reviewAvg: number;
  reviewCount: number;
  generatedAt: string;
  source: string;
  /**
   * 작가가 공개한 공식 설정 위키(경계 회차로 이미 잘린 공개 뷰).
   * 서버 게시 계약이 붙기 전에는 오지 않으며, 없으면 섹션 자체를 렌더하지 않는다.
   * 숨긴 설정은 이 페이로드에 문자열로도 포함되지 않는 것이 모델의 보장이다.
   */
  worldWiki?: StudioPublicWiki | null;
}

type SecondaryToolsTab = "availability" | "records" | "create";
type RelatedToolsTab = "metrics" | "community" | "more";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("TitleDetailPage", ko, en);

export function TitleDetailPage() {
  useBilingualI18nRevision();
  const viewerId = getAuthUserId();
  const { slug } = useParams();
  const { hash, state } = useLocation();
  const navigation = useNavigationType();
  const titleApiUrl = slug ? `/api/titles/${encodeURIComponent(slug)}` : null;
  const rawResource = useCommunityResource<TitleDetailResponse>(
    titleApiUrl,
    catalogStatusText("catalog.status.titleDetail.loadFailed", "작품 상세 데이터를 불러오지 못했어요.")
  );
  const { data, loading, error, notFound, reload } = useLocalCatalogFallback(titleApiUrl, rawResource);
  useDocumentTitle(data?.title?.title);
  // 시놉시스 원문은 저작권 리스크가 있어 관리자 킬스위치로 끌 수 있다(끄면 문단 자체를 숨김).
  const { showSynopsis, showAvailability } = useAppConfig();

  const t = data?.title;
  const explicitEpisodeReturn = navigation === "PUSH" && !loading && !error && !notFound && t?.slug === slug
    ? readTitleEpisodeRowState(state, slug)
    : null;
  // 운영자가 발급한 인증은 한 번만 조회해 히어로 배지와 리뷰 신뢰 카드가 함께 쓴다(외부 작품은 조회하지 않는다).
  const trustSeal = useTitleTrustSeal(t?.slug ?? "");
  const metaDesc = buildTitleMetaDescription(t);
  useMetaDescription(metaDesc);

  const detailSlug = t?.slug || slug;
  const canonicalPath = detailSlug
    ? `/title/${encodeURIComponent(canonicalCatalogSlug(detailSlug))}`
    : "/explore";
  const canonicalUrl = `${SITE_URL}${canonicalPath}`;
  const shareDescription = metaDesc || "웹툰과 웹소설 작품 정보, 작가, 장르와 감상 경로를 확인해 보세요.";
  usePageSocialMeta({
    canonicalPath,
    title: t?.title ?? "작품 정보",
    description: shareDescription,
    type: "article",
    image: t?.coverImage,
    imageAlt: t ? `${t.title} 표지` : "작품 표지",
  });
  useMetaRobots(
    notFound || t?.ageRating === "19" ? NOINDEX_PRIVATE_ROBOTS : null,
  );
  useJsonLd(buildTitleDetailJsonLd(t, canonicalUrl, shareDescription));

  const addRecentlyViewed = useApp((s) => s.addRecentlyViewed);
  const subscriptions = useApp((s) => s.subscriptions);
  const toggleSubscription = useApp((s) => s.toggleSubscription);
  const viewedId = data?.title?.id;
  const availabilityRecord = useEngagement((state) =>
    viewedId ? state.availabilityHistory[viewedId] : undefined,
  );
  useEffect(() => {
    if (viewedId) addRecentlyViewed(viewedId);
  }, [viewedId, addRecentlyViewed]);

  const [secondaryTab, setSecondaryTab] = useState<SecondaryToolsTab>("availability");
  const [relatedTab, setRelatedTab] = useState<RelatedToolsTab>("metrics");

  const openDetailsByAnchor = useCallback((anchorId: string, block: ScrollLogicalPosition = "start") => {
    if (anchorId === "title-availability") {
      setSecondaryTab("availability");
    } else if (anchorId === "metrics") {
      setRelatedTab("metrics");
    } else if (anchorId === "title-character-talk") {
      setRelatedTab("community");
    }
    const focusTarget = () => {
      const target = document.getElementById(anchorId);
      if (!(target instanceof HTMLElement)) return;
      let ancestor: HTMLElement | null = target;
      while (ancestor) {
        if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
        ancestor = ancestor.parentElement;
      }
      if (target.tabIndex < 0 && !target.hasAttribute("tabindex")) target.tabIndex = -1;
      target.scrollIntoView?.({ block, behavior: "instant" });
      target.focus({ preventScroll: true });
    };
    focusTarget();
    if (anchorId === "title-availability" || anchorId === "metrics" || anchorId === "title-character-talk") {
      requestAnimationFrame(focusTarget);
    }
  }, []);

  // 목적별 접기·단일 탭에서도 기존 직접 링크·뒤로/앞으로 이동은 해당 패널을 연다.
  useEffect(() => {
    const revealSection = (requestedHash: string) => {
      const id = requestedHash.slice(1);
      if (
        ![
          "episodes",
          "title-episodes-anchor",
          "title-introduction",
          "title-reviews",
          "title-availability",
          "title-detail-secondary-tools",
          "title-detail-related-tools",
          "metrics",
          "title-character-talk",
        ].includes(id)
      ) {
        return;
      }
      openDetailsByAnchor(id);
    };
    const revealWindowHash = () => revealSection(window.location.hash);
    revealSection(hash || window.location.hash);
    window.addEventListener("hashchange", revealWindowHash);
    window.addEventListener("popstate", revealWindowHash);
    return () => {
      window.removeEventListener("hashchange", revealWindowHash);
      window.removeEventListener("popstate", revealWindowHash);
    };
  }, [viewedId, hash, openDetailsByAnchor]);

  useEffect(() => {
    if (explicitEpisodeReturn === null || hash) return;
    const focus = document.activeElement;
    if (focus && focus !== document.body && focus !== document.documentElement && focus.id !== "main-content") return;
    const episodeList = document.getElementById("episodes");
    const row = document.getElementById(titleEpisodeRowId(explicitEpisodeReturn));
    if (row instanceof HTMLAnchorElement && episodeList?.contains(row)) {
      openDetailsByAnchor(row.id, "center");
    } else {
      openDetailsByAnchor("episodes");
    }
  }, [explicitEpisodeReturn, hash, openDetailsByAnchor]);

  if (loading) {
    return (
      <PageEntrance variant="pop">
      <Container size="wide" className="relative py-8 lg:py-10">
        <TitleDetailBreadcrumb />
        {/* 로딩 골격도 무대 구도(포스터 + 카피 열)를 따라 첫 화면이 흔들리지 않게 한다. */}
        <div role="status" aria-label={bi("작품 정보를 불러오는 중", "Loading title details")} aria-busy="true" className="flex flex-col gap-7 lg:flex-row lg:gap-10">
          <div className="skeleton aspect-[3/4] w-40 shrink-0 rounded-2xl sm:w-52 lg:w-72" />
          <div className="flex-1 space-y-5">
            <div className="skeleton h-8 w-40" />
            <div className="skeleton h-12 w-3/4" />
            <div className="skeleton h-5 w-64" />
            <div className="skeleton h-28 rounded-2xl" />
            <div className="skeleton h-24 rounded-2xl" />
          </div>
        </div>
      </Container>
      </PageEntrance>
    );
  }

  if ((notFound || !data) && !error) return <TitleNotFound slug={slug} />;

  if (error || !data) {
    return (
      <PageEntrance variant="pop">
      <Container size="wide" className="py-10">
        <TitleDetailBreadcrumb />
        <ErrorState className="[&>button]:[min-block-size:3rem]!" title={bi("작품 상세를 불러오지 못했어요.", "Couldn't load this title.")} message={bi("온라인 서비스에 잠시 연결할 수 없어요. 조금 뒤 다시 시도해 주세요.", "The online service isn't reachable right now. Try again in a moment.")} onRetry={reload} />
      </Container>
      </PageEntrance>
    );
  }

  const { title, reviews: fallbackReviews, similar, original, adaptations, hasFamily } = data;
  const reviews = rawResource.data?.reviews ?? (viewerId ? [] : fallbackReviews);
  const reviewsAvailable = data.reviewsStatus !== "unavailable" && (!viewerId || rawResource.data !== null);
  const byAuthor = data.byAuthor ?? [];
  // 영상화(드라마·영화·애니·OTT)는 통합 유니버스 데이터에서 조회(원작+현재작 합산).
  // 웹툰화 패밀리가 없어도(독립 작품) 영상화가 있으면 그래프를 노출한다.
  const externalMedia = mergedUniverse(title, original).adaptations;
  const hasExternalMedia = externalMedia.length > 0;
  const reviewCount = data.reviewCount || title.stats.ratingCount;
  const reviewAvg = data.reviewCount > 0 ? data.reviewAvg : title.stats.ratingAvg;
  const estimated = statsAreEstimated(title);
  const fmtStat = (value: number) => (estimated ? `≈${formatCount(value)}` : formatCount(value));
  const stats = [
    { icon: Eye, label: bi("조회", "Views"), value: fmtStat(title.stats.views) },
    { icon: Heart, label: bi("좋아요", "Likes"), value: fmtStat(title.stats.likes) },
    { icon: Bookmark, label: bi("관심", "Bookmarks"), value: fmtStat(title.stats.bookmarks) },
    { icon: Star, label: bi("평가", "Ratings"), value: fmtStat(reviewCount) },
  ];
  // 확인된 공개 회차만 내부 안내로 연결하며, 회차가 없는 카탈로그에 1화를 만들지 않는다.
  const episodes = resolveTitleEpisodes(data);
  const firstPublishedEpisode = episodes?.find((episode) => episode.status !== "scheduled");
  const firstEpisodeHref = firstPublishedEpisode
    ? `/title/${encodeURIComponent(title.slug)}/read/${firstPublishedEpisode.number}`
    : null;
  const remixBlueprint = buildThreeCutRemixBlueprint({ slug: title.slug, genres: title.genres });
  const { reviewTrustSummary, readerEcosystemIndex } = buildTitleTrustSignals(title, reviews, trustSeal);
  const pricingTransitionEvents = buildTitlePricingTransitions(title, availabilityRecord);
  const isPriceAlertEnabled = Boolean(subscriptions[title.id]);
  const hasAuthorWorks = byAuthor.length > 0 && !isPlaceholderAuthorName(title.author);
  const hasMoreStories = hasAuthorWorks || similar.length > 0;
  const activeRelatedTab: RelatedToolsTab =
    relatedTab === "more" && !hasMoreStories ? "metrics" : relatedTab;
  const secondaryToolTabs: readonly SiteSectionTab<SecondaryToolsTab>[] = [
    {
      id: "availability",
      label: bi("감상처·가격", "Platforms & price"),
      badge: title.availability.length > 0 ? title.availability.length : undefined,
    },
    { id: "records", label: bi("내 기록·태그", "My records & tags") },
    { id: "create", label: bi("창작·바로가기", "Create & shortcuts") },
  ];
  const relatedToolTabs: readonly SiteSectionTab<RelatedToolsTab>[] = [
    { id: "metrics", label: bi("작품 지표", "Metrics") },
    { id: "community", label: bi("유니버스·팬·캐릭터", "Universe & fans") },
    ...(hasMoreStories
      ? [{ id: "more" as const, label: bi("작가·비슷한 작품", "Related stories") }]
      : []),
  ];

  return (
    <PageEntrance variant="pop">
    <Container size="wide" className="relative py-8 lg:py-10">
      <TitleDetailBreadcrumb title={title.title} />
      <TitleDetailHero
        title={title}
        reviewAvg={reviewAvg}
        reviewCount={reviewCount}
        estimated={estimated}
        showSynopsis={showSynopsis}
        showAvailability={showAvailability}
        firstEpisodeHref={firstEpisodeHref}
        trustSeal={trustSeal}
      />
      <PersonalContentPreferenceNotice title={title} />
      <TitleEarlyAccessNotice titleId={title.id} />

      {/* 표지·제목·이어 보기 다음은 모두 펼쳐서 본다: 한눈에 보기 도식, 결정 띠, 어디서 봐·3컷 시작. */}
      <details id="title-at-a-glance" data-testid="title-at-a-glance" className="title-purpose-section">
        <summary>
          <span>{bi("한눈에 보기", "At a glance")}</span>
        </summary>
      <TitleVisualSummaryStrip title={title} reviewAvg={reviewAvg} reviewCount={reviewCount} estimated={estimated} remixBlueprint={remixBlueprint} />
      <TitleDetailQuickDecisionRibbon
        title={title}
        episodes={episodes}
        showAvailability={showAvailability}
        firstEpisodeHref={firstEpisodeHref}
        remixBlueprint={remixBlueprint}
      />

      {/* DESIGN.md 정본: '어디서 봐' 플랫폼 비교와 '이 연출 템플릿으로 3컷 시작' CTA를 접이식 밖 핵심 영역에 승격한다. */}
      {(() => {
        const hasAvailability = showAvailability !== false && title.availability.length > 0;
        const quickThreeCutHref = `${remixBlueprint.studioLaunchHref}&lane=storyboard`;
        return (
          <section
            aria-label={hasAvailability ? bi("어디서 봐 · 3컷 연출 시작", "Where to read & start 3-cut template") : bi("이 연출 템플릿으로 3컷 시작", "Start 3-cut template")}
            data-testid="title-where-to-read-highlight"
            className={hasAvailability ? "mt-5 grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]" : "mt-5"}
          >
            {hasAvailability ? (
              <div className="rounded-2xl border border-line bg-card p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MapPin size={15} strokeWidth={1.6} className="shrink-0 text-accent" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-fg [word-break:keep-all]">{bi("어디서 봐", "Where to read")}</h2>
                  </div>
                  <span className="text-xs font-medium tabular-nums text-fg-3">
                    {formatI18nTemplate(String(bi("{v0}개 공식 플랫폼", "{v0} official platforms")), { v0: String(title.availability.length) })}
                  </span>
                </div>
                <AvailabilityRouter availability={title.availability} />
              </div>
            ) : null}
            <div className={hasAvailability ? "flex flex-col justify-between gap-3 rounded-2xl border border-line bg-panel p-4" : "flex flex-col justify-between gap-3 rounded-2xl border border-line bg-panel p-4 sm:flex-row sm:items-center"}>
              <div className="space-y-1">
                <p className="text-xs font-semibold text-accent">{bi("연출 레퍼런스 → 바로 창작", "Reference to creation")}</p>
                <p className="text-sm font-semibold text-fg [word-break:keep-all]">{remixBlueprint.templateNameKo}</p>
                <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">
                  {remixBlueprint.panels.map((p) => `${p.index}. ${p.roleKo}`).join(" → ")}
                </p>
                <p className="text-xs leading-5 text-fg-3 [word-break:keep-all]">
                  {bi(
                    "장르 연출 템플릿만 가져와요. 원작 캐릭터·대사·설정 사용 허락은 포함되지 않으니 오리지널로 만들어 주세요.",
                    "Only the genre staging template carries over. It does not include permission to use the original characters, dialogue, or setting — please make it original.",
                  )}
                </p>
              </div>
              <Link
                href={quickThreeCutHref}
                data-testid="title-promoted-three-cut-cta"
                className="ink-arrow inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-line-strong px-4 py-2 text-xs font-semibold text-fg transition-colors hover:border-accent hover:text-accent"
              >
                <PenLine size={14} strokeWidth={1.6} aria-hidden="true" />
                <span>{bi("이 연출 템플릿으로 3컷 시작", "Start 3-cut with this template")}</span>
                <ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />
              </Link>
            </div>
          </section>
        );
      })()}
      </details>

      <div id="title-episodes-anchor" tabIndex={-1} className="title-primary-episodes">
        <TitleEpisodeSection title={title} episodes={episodes} />
      </div>

      <details id="title-introduction" className="title-purpose-section">
        <summary>
          <span>{bi("작품 소개", "About this story")}</span>
          {title.genres.length > 0 ? (
            <span className="title-purpose-summary-meta">
              {title.genres.slice(0, 2).map((genre) => <GenreChip key={genre} genre={genre} size="sm" />)}
            </span>
          ) : null}
        </summary>
        <div className="title-introduction-body">
          {showSynopsis && title.synopsis ? <p>{title.synopsis}</p> : <p className="text-fg-2">{bi("현재 제공되는 작품 소개가 없어요.", "A synopsis isn't available right now.")}</p>}
          <dl className="title-introduction-facts">
            {title.altTitles && title.altTitles.length > 0 && <div><dt>{bi("다른 제목", "Other titles")}</dt><dd>{title.altTitles.join(" · ")}</dd></div>}
            <div><dt>{bi("장르", "Genres")}</dt><dd>{title.genres.join(" · ") || bi("미정", "Unspecified")}</dd></div>
            <div><dt>{bi("발표 연도", "Release year")}</dt><dd>{title.releaseYear}</dd></div>
            {title.updateDays && title.updateDays.length > 0 && <div><dt>{bi("연재 일정", "Release days")}</dt><dd>{title.updateDays.join(" · ")}</dd></div>}
          </dl>
        </div>
      </details>

      <details id="title-reviews" className="title-purpose-section">
        <summary>
          <span>{bi("독자 리뷰", "Reader reviews")}</span>
          <span className="title-purpose-summary-meta tabular-nums">
            {reviewsAvailable ? `${reviews.length} · ${reviewAvg.toFixed(1)}` : bi("확인 불가", "Unavailable")}
          </span>
        </summary>
      <Section
        className="mt-6 sm:mt-8"
        title={
          <span className="flex items-baseline gap-3">
            {translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "리뷰")}
            {reviewsAvailable ? (
              <span className="numeral text-lg text-fg-3">{reviews.length}</span>
            ) : (
              <Badge tone="warn">{catalogStatusText("catalog.status.titleDetail.reviewsUnavailableBadge", "현재 확인 불가")}</Badge>
            )}
            {reviewsAvailable && reviews.length > 0 && (
              <span className="flex items-center gap-1.5 text-sm font-normal text-fg-3">
                <Stars value={reviewAvg} size="sm" /> {reviewAvg.toFixed(1)}
              </span>
            )}
          </span>
        }
      >
        {!reviewsAvailable ? (
          <div role="status" className="rounded-2xl border border-warn/35 bg-warn/10 p-6 text-sm text-fg-2">
            <p className="font-semibold text-fg">{catalogStatusText("catalog.status.titleDetail.reviewsUnavailableTitle", "리뷰 기능을 일시적으로 사용할 수 없어요.")}</p>
            <p className="mt-1 leading-relaxed">{catalogStatusText("catalog.status.titleDetail.reviewsUnavailableDescription", "리뷰 목록이 비어 있다는 뜻은 아니에요. 작품 정보와 다른 탐색 기능은 계속 사용할 수 있어요.")}</p>
            <Link href="/status" className="mt-3 inline-flex min-h-12 items-center text-sm font-semibold text-accent hover:text-accent-2">
              {bi("서비스 상태 확인", "Check service status")}
            </Link>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr] lg:items-start">
            <div className="flex flex-col gap-4 lg:sticky lg:top-[var(--site-header-sticky-offset,5rem)]">
              <ReviewTrustCard summary={reviewTrustSummary} ecosystemIndex={readerEcosystemIndex ?? undefined} />
              <ReviewForm titleId={title.id} />
            </div>
            <div className="flex flex-col gap-3">
              {reviews.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line bg-card/50 p-10 text-center">
                <span className="grid size-12 place-items-center rounded-2xl bg-raised text-fg-3">
                  <MessageSquareText size={22} aria-hidden="true" />
                </span>
                <div>
                  <p className="font-semibold text-fg">{translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "아직 리뷰가 없어요.")}</p>
                  <p className="mt-1 text-sm text-fg-3">{translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "첫 리뷰를 남기면 취향 분석에도 반영돼요.")}</p>
                </div>
                <button
                  type="button"
                  onClick={() => document.getElementById("review-text")?.focus()}
                  className="inline-flex min-h-12 items-center gap-1.5 rounded-lg border border-line bg-card px-3.5 py-1.5 text-xs font-medium text-fg-2 transition-colors hover:bg-raised"
                >
                  <PenLine size={14} aria-hidden="true" />
                  {translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "첫 리뷰 남기기")}
                </button>
              </div>
            ) : (
              reviews.map((review) => <ReviewCard key={review.id} review={review} enableReplies />)
              )}
            </div>
          </div>
        )}
      </Section>
      </details>

      <details id="title-detail-secondary-tools" data-testid="title-detail-secondary-tools" className="title-purpose-section">
        <summary className="min-h-12 cursor-pointer content-center text-sm font-semibold text-fg [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span>{bi("감상처 · 내 기록 · 창작 도구", "Platforms, records & create")}</span>
          <span className="title-purpose-summary-meta tabular-nums">
            {formatI18nTemplate(String(bi("{v0}곳 · 태그 {v1}", "{v0} platforms · {v1} tags")), { v0: String(title.availability.length), v1: String(title.tags.length) })}
          </span>
        </summary>
        <div className="pb-4 pt-3">
          <SiteSectionTabs
            tabs={secondaryToolTabs}
            value={secondaryTab}
            onChange={setSecondaryTab}
            label={bi("작품 보조 도구 선택", "Choose title tools")}
            idPrefix="title-secondary"
            className="mb-4"
          />

          <SiteTabPanel idPrefix="title-secondary" id="availability" active={secondaryTab === "availability"} mounted>
            <div id="title-availability" className="scroll-mt-24 space-y-4">
              <div
                data-title-where-to-read-router="true"
                className="relative scroll-mt-24 overflow-hidden rounded-2xl border border-line bg-card p-4"
              >
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0">
                  <GenreSpectrum genres={title.genres} height={2} />
                </div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-8 place-items-center rounded-lg bg-panel text-fg-2">
                      <MapPin size={15} strokeWidth={1.5} aria-hidden="true" />
                    </span>
                    <div>
                      <p className="text-xs font-medium text-fg-2">{bi("공식 감상처", "Official reading platforms")}</p>
                      <p className="text-sm font-semibold text-fg">{bi("어디서 봐", "Where to read")}</p>
                    </div>
                  </div>
                  <span className="rounded-lg bg-panel px-2.5 py-0.5 text-xs font-medium tabular-nums text-fg-2">
                    {formatI18nTemplate(String(bi("{v0}개 플랫폼", "{v0} platforms")), { v0: String(title.availability.length) })}
                  </span>
                </div>
                <AvailabilityRouter availability={title.availability} />
                <p className="mt-3 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                  {bi(
                    "플랫폼을 가로질러 가격(무료·기다무·유료)을 비교해요. 가장 저렴한 진입점을 위로 정렬했어요.",
                    "Compares free, wait-until-free, and paid pricing across platforms, ordered from lowest entry cost.",
                  )}
                </p>
                <p data-testid="catalog-provenance-meta" className="mt-2 text-xs leading-relaxed text-fg-3">
                  {snapshotDateLabel(data.generatedAt ?? "")
                    ? `${snapshotDateLabel(data.generatedAt ?? "")} ${bi("기준 공개 카탈로그 스냅샷", "public catalog snapshot")}`
                    : bi("공개 카탈로그 스냅샷 기준", "Based on public catalog snapshot")}
                  {estimated ? bi(" · 추정 지표 포함", " · includes estimated metrics") : ""}
                  {title.availability.some((a) => !a.url) ? bi(" · 일부 원출처 링크 준비 중", " · some source links pending") : ""}
                </p>
              </div>

              <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
                <div className="space-y-3 rounded-2xl border border-line bg-card p-4">
                  <PriceCompare availability={title.availability} />
                  <PriceTransitionTimeline
                    events={pricingTransitionEvents}
                    alertEnabled={isPriceAlertEnabled}
                    onEnableAlert={() => toggleSubscription(title.id)}
                  />
                </div>
                <section aria-labelledby="title-metrics-summary" className="rounded-2xl border border-line bg-card p-5">
                  <h3 id="title-metrics-summary" className="text-sm font-semibold text-fg [word-break:keep-all]">{bi("지표 요약", "Metrics summary")}</h3>
                  <dl className="mt-3.5 flex flex-col gap-2.5 text-sm">
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-fg-3">{bi("평점", "Rating")}</dt>
                      <dd className="numeral font-semibold text-fg">
                        {reviewAvg.toFixed(1)}
                        <span className="ml-1.5 text-xs font-normal text-fg-3">
                          {formatI18nTemplate(String(bi("{v0}개의 평가", "{v0} ratings")), { v0: String(formatCount(reviewCount)) })}
                        </span>
                      </dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-fg-3">{bi("완독률", "Completion rate")}</dt>
                      <dd className="numeral font-semibold text-fg">{Math.round(title.stats.completionRate)}%</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-fg-3">{bi("몰입 지수", "Binge index")}</dt>
                      <dd className="numeral font-semibold text-fg">{Math.round(title.stats.bingeIndex)}</dd>
                    </div>
                    <div className="flex items-baseline justify-between gap-3">
                      <dt className="text-fg-3">{bi("관심", "Bookmarks")}</dt>
                      <dd className="numeral font-semibold text-fg">{fmtStat(title.stats.bookmarks)}</dd>
                    </div>
                  </dl>
                  <a
                    href="#metrics"
                    onClick={() => openDetailsByAnchor("metrics")}
                    className="mt-4 inline-flex min-h-12 items-center text-xs font-semibold text-accent transition-colors hover:text-accent-2"
                  >
                    {bi("지표 자세히 보기", "View detailed metrics")}
                  </a>
                </section>
              </div>
            </div>
          </SiteTabPanel>

          <SiteTabPanel idPrefix="title-secondary" id="records" active={secondaryTab === "records"} mounted>
            <div className="space-y-6">
              <div className="grid gap-6 lg:grid-cols-[19rem_1fr]">
                <aside className="flex flex-col gap-4">
                  <ReadStateSelector titleId={title.id} />
                  <CollectionAdd titleId={title.id} />
                  {title.status === "ongoing" && title.updateDays && title.updateDays.length > 0 && (
                    <SubscribeButton titleId={title.id} days={title.updateDays} />
                  )}
                  <NewsletterSubscribeButton authorName={title.author} />
                  <ShareButton
                    title={title.title}
                    slug={title.slug}
                    description={metaDesc ?? undefined}
                    imageUrl={title.coverImage}
                    className="self-start"
                  />
                  <AvailabilityHistoryPanel title={title} />
                </aside>

                <div className="flex flex-col gap-5">
                  {title.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {title.tags.map((tag) => (
                        <Link
                          key={tag}
                          href={`/explore?tags=${encodeURIComponent(tag)}`}
                          className="inline-flex min-h-12 items-center rounded-lg border border-line bg-raised/50 px-2.5 py-1 text-xs text-fg-2 transition-colors hover:border-line-strong hover:bg-raised hover:text-fg pointer-coarse:px-3 pointer-coarse:py-1.5"
                        >
                          #{tag}
                        </Link>
                      ))}
                    </div>
                  )}

                  <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
                    {stats.map((item) => (
                      <div key={item.label} className="flex flex-col gap-1 bg-card p-4">
                        <dt className="flex items-center gap-1.5 text-xs text-fg-3">
                          <item.icon size={13} aria-hidden="true" /> {item.label}
                        </dt>
                        <dd className="numeral text-xl text-fg">{item.value}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>

              <AuthorNoticeSection authorName={title.author} workTitle={title.title} />
              {data.worldWiki ? <WorldWikiSection wiki={data.worldWiki} titleName={title.title} /> : null}
            </div>
          </SiteTabPanel>

          <SiteTabPanel idPrefix="title-secondary" id="create" active={secondaryTab === "create"} mounted>
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-card px-4 py-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-panel text-fg-2">
                    <PenLine size={16} strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-fg [word-break:keep-all]">{remixBlueprint.templateNameKo}</p>
                    <p className="text-xs text-fg-2 [word-break:keep-all]">
                      {remixBlueprint.panels.map((p) => `${p.index}. ${p.roleKo}`).join(" → ")}
                    </p>
                  </div>
                </div>
                <Link
                  href={remixBlueprint.studioLaunchHref}
                  className="ink-arrow inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-line-strong bg-panel px-3.5 py-2 text-xs font-medium text-fg transition-colors duration-150 hover:border-accent hover:text-accent motion-reduce:transition-none"
                >
                  {bi("3컷 템플릿으로 시작", "Start 3-cut template")}
                  <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
                </Link>
              </div>

              <TitleDetailCreationBridgeCard slug={title.slug} titleName={title.title} embedded />

              <nav aria-label={bi("관련 활동 바로가기", "Related activity shortcuts")} className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-card px-4 py-3 text-xs">
                <Link href="/cuts" className="inline-flex min-h-11 items-center rounded-lg border border-accent/40 bg-accent-soft px-3.5 font-semibold text-accent transition-colors duration-150 hover:border-accent motion-reduce:transition-none">
                  {bi("숏폼 컷츠 보기", "Watch short-form cuts")}
                </Link>
                <Link href="/compare" className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3.5 font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none">
                  {bi("작품 스펙 비교", "Compare title specs")}
                </Link>
                <Link href="/showcase/promo" className="inline-flex min-h-11 items-center rounded-lg border border-line bg-panel px-3.5 font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none">
                  {bi("트레일러 제작", "Create trailer")}
                </Link>
              </nav>
            </div>
          </SiteTabPanel>
        </div>
      </details>

      <details id="title-detail-related-tools" data-testid="title-detail-related-tools" className="title-purpose-section">
        <summary className="min-h-12 cursor-pointer content-center text-sm font-semibold text-fg [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <span>{translateBilingualValueForActiveLocale("TitleDetailPage", "작품 지표 · 관련 콘텐츠", "Title metrics and related content")}</span>
          <span className="title-purpose-summary-meta tabular-nums">
            {hasMoreStories ? formatI18nTemplate(String(bi("관련 {v0}편 · 지표", "{v0} related · metrics")), { v0: String(similar.length + (hasAuthorWorks ? byAuthor.length : 0)) }) : bi("평점·정주행 지표", "Ratings & binge metrics")}
          </span>
        </summary>
        <div className="pb-4 pt-3">
          <SiteSectionTabs tabs={relatedToolTabs} value={activeRelatedTab} onChange={setRelatedTab} label={bi("작품 지표 및 관련 콘텐츠 선택", "Choose metrics or related content")} idPrefix="title-related" className="mb-4" />

          <SiteTabPanel idPrefix="title-related" id="metrics" active={activeRelatedTab === "metrics"} mounted>
            <section id="metrics" className="scroll-mt-24">
              <h2 className="mb-1 text-base font-semibold text-fg">{bi("작품 지표", "Title metrics")}</h2>
              <p className="mb-4 text-xs text-fg-2">{translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "완독률·몰입·분포는 수집값과 추정값을 함께 사용해요.")}</p>
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-2xl border border-line bg-panel p-5">
                  <h3 className="mb-4 text-sm font-semibold text-fg">{translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "평점 분포")}</h3>
                  <DistributionBars dist={title.stats.ratingDist} />
                </div>
                <div className="flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5">
                  <h3 className="text-sm font-semibold text-fg">{translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "정주행 지표")}</h3>
                  <MeterBar label={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "완독률")} value={Math.round(title.stats.completionRate)} suffix="%" />
                  <MeterBar label={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "몰입 지수")} value={Math.round(title.stats.bingeIndex)} color="var(--color-cool)" />
                  <MeterBar label={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "트렌드 점수")} value={Math.round(title.stats.trendingScore)} color="var(--color-good)" />
                  <div className="mt-1">
                    <p className="mb-1.5 text-xs text-fg-3">{translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "장르 스펙트럼")}</p>
                    <GenreSpectrum genres={title.genres} height={6} />
                  </div>
                </div>
              </div>
            </section>
            <ScoreBreakdown title={title} className="mt-6" />
          </SiteTabPanel>

          <SiteTabPanel idPrefix="title-related" id="community" active={activeRelatedTab === "community"} mounted>
            <div className="space-y-8">
              {(hasFamily || hasExternalMedia) && (
                <Section title={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "같은 이야기, 다른 형태")} desc={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "원작·웹툰부터 드라마·영화·애니메이션까지, 하나의 우주로 연결했어요.")}>
                  <div className="rounded-2xl border border-line bg-panel p-5">
                    <div className="mb-4 flex items-center gap-2 text-fg-2">
                      <Layers size={15} strokeWidth={1.5} aria-hidden="true" />
                      <span className="text-xs font-medium">{original.title} {translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "유니버스")}</span>
                    </div>
                    <AdaptationGraph original={original} adaptations={adaptations} externalMedia={externalMedia} currentId={title.id} />
                  </div>
                </Section>
              )}

              <TitleOst title={title} original={original} />
              <TitleExternal title={title} />

              <Section title={formatI18nTemplate(translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "{v0} 팬카페"), { v0: String(title.title) })} desc={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "작품 해석, 정주행 메모, 팬아트 아이디어를 독자들과 나눠요.")}>
                <FanCafePanel scope="title" targetId={title.id} targetLabel={title.title} />
              </Section>

              <TitleFanWorks titleId={title.id} />

              <div id="title-character-talk" className="scroll-mt-24">
                <Section title={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "등장인물과 직접 대화해요")} desc={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "작가가 승인한 설정 그대로 캐릭터와 이야기하는 캐릭터 토크예요. 작가가 챗을 연 작품이면 바로 대화를 시작할 수 있어요.")}>
                  <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-panel p-5">
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-card text-fg-2">
                      <MessageSquareText size={18} strokeWidth={1.5} aria-hidden="true" />
                    </span>
                    <p className="min-w-0 flex-1 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">
                      {formatI18nTemplate(translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "「{v0}」의 캐릭터에게 궁금한 걸 직접 물어보세요."), { v0: String(title.title) })}
                    </p>
                    <Link href={`/character-chat?work=${encodeURIComponent(title.slug ?? slug ?? "")}`} className="inline-flex min-h-12 items-center rounded-lg bg-accent px-4 text-xs font-semibold text-on-accent transition-colors duration-150 hover:bg-accent/90 motion-reduce:transition-none">
                      {translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "캐릭터와 대화하기")}
                    </Link>
                  </div>
                </Section>
              </div>
            </div>
          </SiteTabPanel>

          {hasMoreStories ? (
            <SiteTabPanel idPrefix="title-related" id="more" active={activeRelatedTab === "more"} mounted>
              <div className="space-y-8">
                {hasAuthorWorks && (
                  <Section title={formatI18nTemplate(translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "{v0}의 다른 작품"), { v0: String(title.author) })} desc={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "같은 작가가 그린·쓴 다른 작품")}>
                    <div data-ink-stagger="panel"><Rail>{byAuthor.map((item, idx) => <TitleCard key={item.id} title={item} index={idx} />)}</Rail></div>
                  </Section>
                )}
                {similar.length > 0 && (
                  <Section title={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "이 작품과 비슷한")} desc={translateCurrentStaticSourceText("domains.catalog.TitleDetailPage", "ko", "장르·태그·어댑테이션 관계로 찾은 추천")}>
                    <div data-ink-stagger="panel"><Rail>{similar.map((item, idx) => <TitleCard key={item.id} title={item} index={idx} />)}</Rail></div>
                  </Section>
                )}
              </div>
            </SiteTabPanel>
          ) : null}
        </div>
      </details>
    </Container>
    </PageEntrance>
  );
}
