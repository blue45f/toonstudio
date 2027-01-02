import { QueryInput } from "@/shared/components/QueryInput";
import {
  BookOpen,
  BriefcaseBusiness,
  EyeOff,
  Mail,
  MessageSquareText,
  PenLine,
  RefreshCw,
  Search,
  Compass,
  UserCheck,
  UserPlus,
} from "lucide-react";

// account·settings·userProfile 사전은 셸 번들에서 분리돼 이 모듈 평가 시점에 동기 등록된다.
import "./account-i18n";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";

import type { SeedReview, Title } from "@/shared/lib/types";

import Link from "@/shared/navigation/router-link";

import { ReviewCard, useCommunityResource } from "@/domains/community/public/reviews";
import { NewsletterSubscribeButton } from "@/domains/newsletter/public/newsletter-subscribe-button";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { CoverImage } from "@/shared/components/cover-image";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { Container } from "@/shared/components/section";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { Stars } from "@/shared/components/ui/stars";
import {
  CREATOR_COLLABORATION_LABELS,
  CREATOR_EXPERIENCE_LABELS,
  creatorRoleDefinition,
  creatorSpecialtyDefinition,
  creatorText,
  normalizePublicCreatorRoleProfile,
  type CreatorRoleLocale,
} from "@/shared/lib/creator-role-contract";
import { useT } from "@/shared/lib/i18n";
import { spectrumGradient } from "@/shared/lib/genre-color";
import { compactPublicShareDescription, publicShareImageUrl } from "@/shared/lib/public-share-policy";
import { useApp } from "@/shared/lib/store";
import { cn, formatCount } from "@/shared/lib/utils";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { SeriesCard, WorkCard, WorkGridSkeleton } from "@/domains/creator/public/community-ui";
import { useDocumentTitle, useMetaDescription, usePageSocialMeta } from "@/shared/seo/use-document-title";
import {
  getCreatorProfile,
  listSeries,
  listWorks,
  toggleFollow,
  type CreatorProfile,
  type SeriesSummary,
  type WorkSummary,
} from "@/platform/creator-client";
import { buildCreatorProfileShowcase } from "./creator-profile-showcase";
import {
  getActiveI18nLocale,
  translateCurrentStaticSourceText,
  useBilingual,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const SharePageButton = lazyRetry(async () => {
  const module = await import("@/shared/components/share-page-button");
  return { default: module.SharePageButton };
}, "UserProfileSharePageButton");

interface ReviewsResponse {
  feed: Array<SeedReview & { title: Title }>;
  stats: { total: number; avg: number; spoilerPct: number; distinctTitles: number };
}

type ProfileTab = "reviews" | "works" | "series";

const TABS: { value: ProfileTab; labelKey: string }[] = [
  { value: "reviews", labelKey: "userProfile.tabs.reviews" },
  { value: "works", labelKey: "userProfile.tabs.works" },
  { value: "series", labelKey: "userProfile.tabs.series" },
];

function isTab(value: string | null): value is ProfileTab {
  return value === "reviews" || value === "works" || value === "series";
}

function ProfileWorksTab({
  works,
  loading,
  error,
  query,
  onQueryChange,
  onRetry,
}: {
  works: readonly WorkSummary[];
  loading: boolean;
  error: string | null;
  query: string;
  onQueryChange: (next: string) => void;
  onRetry: () => void;
}) {
  useBilingualI18nRevision();
  const t = useT();
  const bt = useBilingual("domains.account.UserProfilePage");

  const filteredWorks = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return works;
    return works.filter((work) =>
      `${work.title} ${work.description} ${work.tags.join(" ")}`.toLowerCase().includes(needle),
    );
  }, [query, works]);

  if (loading) return <WorkGridSkeleton count={5} />;
  if (error) {
    return <ErrorState title={t("userProfile.fetchError")} message={error} onRetry={onRetry} />;
  }
  if (works.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-card/40 p-10 text-center text-sm text-fg-2 sm:p-12">
        <PenLine size={24} className="mx-auto mb-2.5 text-fg-3" />
        {t("userProfile.works.empty")}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden="true" />
          <QueryInput
            type="search"
            data-testid="user-profile-works-search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            placeholder={bt("작품명·태그 검색", "Search title or tag")}
            aria-label={bt("작품명·태그 검색", "Search title or tag")}
            className="min-h-11 w-full rounded-xl border border-line bg-card pl-8 pr-3 text-xs text-fg outline-none focus:border-accent"
          />
        </label>
        <span className="text-xs text-fg-3">
          {bt(`${filteredWorks.length} / ${works.length}편`, `${filteredWorks.length} of ${works.length} works`)}
        </span>
      </div>
      {filteredWorks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-card/40 p-8 text-center">
          <p className="text-sm text-fg-2">{bt("검색어와 일치하는 작품이 없어요.", "No works match this search.")}</p>
          <button
            type="button"
            onClick={() => onQueryChange("")}
            className={buttonClass({ size: "sm", variant: "outline", className: "mt-3 min-h-11" })}
          >
            {bt("검색 초기화", "Clear search")}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {filteredWorks.map((work) => (
            <WorkCard key={work.id} work={work} showAuthor={false} />
          ))}
        </div>
      )}
    </div>
  );
}

function ProfileSeriesTab({ userId }: { userId: string }) {
  useBilingualI18nRevision();
  const t = useT();
  const [series, setSeries] = useState<SeriesSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    listSeries({ userId }, controller.signal)
      .then((result) => {
        if (alive) setSeries(result);
      })
      .catch((failure: unknown) => {
        if (!alive) return;
        if (failure instanceof DOMException && failure.name === "AbortError") return;
        setSeries([]);
        setError(t("userProfile.series.error"));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [userId, retryNonce, t]);

  if (loading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, index) => (
          <div key={index} className="flex gap-3.5 rounded-2xl border border-line bg-panel/30 p-3">
            <span className="skeleton block aspect-[3/4] w-24 rounded-xl" />
            <div className="flex-1 space-y-2 py-1">
              <span className="skeleton block h-4 w-2/3" />
              <span className="skeleton block h-3 w-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (error) {
    return (
      <ErrorState
        title={t("userProfile.fetchError")}
        message={error}
        onRetry={() => setRetryNonce((nonce) => nonce + 1)}
      />
    );
  }
  if (series.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-card/40 p-10 text-center text-sm text-fg-2 sm:p-12">
        <BookOpen size={24} className="mx-auto mb-2.5 text-fg-3" />
        {t("userProfile.series.empty")}
      </div>
    );
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {series.map((item) => (
        <SeriesCard key={item.id} series={item} />
      ))}
    </div>
  );
}

export function UserProfilePage() {
  useBilingualI18nRevision();
  const t = useT();
  const bt = useBilingual("domains.account.UserProfilePage");
  const locale: CreatorRoleLocale = getActiveI18nLocale();
  const { userId = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab: ProfileTab = isTab(tabParam) ? tabParam : "reviews";
  const searchQuery = searchParams.get("q") ?? "";
  const hideSpoilers = searchParams.get("noSpoiler") === "1";
  const viewerId = useApp((s) => s.userId);
  const isSelf = !!viewerId && viewerId === userId;

  const { data, loading, error, reload } = useCommunityResource<ReviewsResponse>(
    `/api/reviews?userId=${encodeURIComponent(userId)}`,
    t("userProfile.fetchError"),
  );

  const [profile, setProfile] = useState<CreatorProfile | null>(null);
  const [followBusy, setFollowBusy] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const controller = new AbortController();
    getCreatorProfile(userId, controller.signal)
      .then((result) => {
        if (alive) setProfile(result);
      })
      .catch(() => {
        if (alive) setProfile(null);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [userId, viewerId]);

  const [works, setWorks] = useState<WorkSummary[]>([]);
  const [worksLoading, setWorksLoading] = useState(true);
  const [worksError, setWorksError] = useState<string | null>(null);
  const [worksRetryNonce, setWorksRetryNonce] = useState(0);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    const controller = new AbortController();
    setWorksLoading(true);
    setWorksError(null);
    void (async () => {
      try {
        const result = await listWorks({ userId }, controller.signal);
        if (alive) setWorks(Array.isArray(result) ? result : []);
      } catch (failure) {
        if (!alive) return;
        if (failure instanceof DOMException && failure.name === "AbortError") return;
        setWorks([]);
        setWorksError(t("userProfile.works.error"));
      } finally {
        if (alive) setWorksLoading(false);
      }
    })();
    return () => {
      alive = false;
      controller.abort();
    };
  }, [userId, worksRetryNonce, t]);

  const showcase = useMemo(() => buildCreatorProfileShowcase(works), [works]);
  const featuredWork = showcase.featured[0] ?? null;

  const feed = useMemo(() => data?.feed ?? [], [data]);
  const filteredFeed = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase();
    return feed.filter((review) => {
      if (hideSpoilers && review.spoiler) return false;
      if (!needle) return true;
      return `${review.title?.title ?? ""} ${review.text} ${review.tags.join(" ")}`
        .toLowerCase()
        .includes(needle);
    });
  }, [feed, hideSpoilers, searchQuery]);

  const author = profile?.name ?? feed[0]?.author ?? t("userProfile.authorFallback");
  const avatar = profile?.avatar ?? feed[0]?.avatar ?? "var(--color-accent)";
  const roleProfile = normalizePublicCreatorRoleProfile(profile?.creatorRoleProfile);
  const primaryRole = creatorRoleDefinition(roleProfile?.primaryRole);
  const secondaryRoles = (roleProfile?.secondaryRoles ?? [])
    .map((role) => creatorRoleDefinition(role))
    .filter((role): role is NonNullable<typeof role> => Boolean(role));
  const specialtyLabels = (roleProfile?.specialties ?? [])
    .map((specialty) => creatorSpecialtyDefinition(specialty))
    .filter((specialty): specialty is NonNullable<typeof specialty> => Boolean(specialty));
  const total = data?.stats.total ?? 0;
  const avg = data?.stats.avg ?? 0;
  const distinctTitles = data?.stats.distinctTitles ?? 0;
  const profileMetaDescription = data
    ? t("userProfile.metaTemplate")
        .replace("{author}", author)
        .replace("{reviews}", String(total))
        .replace("{works}", String(distinctTitles))
        .replace("{avg}", avg ? avg.toFixed(1) : "-")
    : compactPublicShareDescription(
        profile?.bio,
        `${author} 창작자의 작품, 시리즈와 커뮤니티 활동을 확인해 보세요.`,
      );
  const sharePath = userId ? `/u/${encodeURIComponent(userId)}` : "/community";
  const shareDescription = compactPublicShareDescription(profile?.bio, profileMetaDescription);
  const shareImage = publicShareImageUrl(profile?.avatar);

  useDocumentTitle(loading && !profile ? t("userProfile.eyebrow") : `${author}`);
  useMetaDescription(profileMetaDescription);
  usePageSocialMeta({
    canonicalPath: sharePath,
    title: `${author} 창작자 프로필`,
    description: shareDescription,
    type: "website",
    image: shareImage,
  });

  async function onToggleFollow() {
    if (!profile || !viewerId || isSelf || followBusy) return;
    setFollowBusy(true);
    const prev = { isFollowing: profile.isFollowing, followers: profile.followers };
    setProfile({
      ...profile,
      isFollowing: !prev.isFollowing,
      followers: prev.followers + (prev.isFollowing ? -1 : 1),
    });
    try {
      const result = await toggleFollow(profile.id);
      setProfile((current) =>
        current ? { ...current, isFollowing: result.following, followers: result.followers } : current,
      );
    } catch {
      setProfile((current) => (current ? { ...current, ...prev } : current));
    } finally {
      setFollowBusy(false);
    }
  }

  const updateFilterParams = (patch: { q?: string; noSpoiler?: boolean }) => {
    const params = new URLSearchParams(searchParams);
    const nextQ = patch.q ?? searchQuery;
    const nextNoSpoiler = patch.noSpoiler ?? hideSpoilers;
    if (!nextQ.trim()) params.delete("q");
    else params.set("q", nextQ);
    if (!nextNoSpoiler) params.delete("noSpoiler");
    else params.set("noSpoiler", "1");
    setSearchParams(params, { replace: true });
  };

  const setTab = (next: ProfileTab) => {
    const params = new URLSearchParams(searchParams);
    if (next === "reviews") params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params, { replace: true });
  };
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const onTabKeyDown = (index: number) => (event: React.KeyboardEvent) => {
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    if (next < 0) return;
    event.preventDefault();
    setTab(TABS[next].value);
    tabRefs.current[next]?.focus();
  };

  return (
    <div>
      <section className="relative overflow-hidden border-b border-line bg-ledger">
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-40 sm:h-48">
          <div
            className="absolute inset-0"
            style={{ background: spectrumGradient(featuredWork?.tags ?? [], 100) }}
          />
          {featuredWork?.cover ? (
            <div className="absolute inset-0 opacity-55 [mask-image:linear-gradient(to_bottom,black_45%,transparent_97%)]">
              <CoverImage
                src={featuredWork.cover}
                alt=""
                fallback={null}
                className="size-full object-cover"
              />
            </div>
          ) : null}
          <div className="absolute inset-0 bg-gradient-to-b from-canvas/30 via-canvas/55 to-canvas" />
        </div>
        <Container size="wide" className="relative py-8 sm:py-12 lg:py-16">
          <p className="eyebrow text-accent">{t("userProfile.eyebrow")}</p>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <span
              className="grid size-14 shrink-0 place-items-center rounded-full text-2xl font-bold text-[oklch(0.97_0.012_85)] ring-1 ring-[oklch(0.95_0.01_85/0.16)] shadow-[inset_0_1px_0_oklch(1_0_0/0.12)] sm:size-16"
              style={{ background: `linear-gradient(140deg, ${avatar}, oklch(0.3 0.05 60))` }}
              aria-hidden
            >
              {author.charAt(0)}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-2xl font-bold leading-tight sm:text-3xl">{author}</h1>
              <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-fg-2">
                {profile?.bio || t("userProfile.bioFallback")}
              </p>
              {roleProfile ? (
                <div className="mt-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {primaryRole ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent">
                        <BriefcaseBusiness size={12} aria-hidden="true" />
                        {creatorText(primaryRole.label, locale)}
                      </span>
                    ) : null}
                    {secondaryRoles.map((role) => (
                      <span key={role.id} className="inline-flex items-center rounded-full border border-line bg-card px-2.5 py-1 text-xs font-semibold text-fg-2">
                        {creatorText(role.shortLabel, locale)}
                      </span>
                    ))}
                    {roleProfile.experienceLevel ? (
                      <span className="text-xs font-semibold text-fg-3">
                        {creatorText(CREATOR_EXPERIENCE_LABELS[roleProfile.experienceLevel], locale)}
                      </span>
                    ) : null}
                    {roleProfile.collaborationStatus ? (
                      <span className="text-xs font-semibold text-accent">
                        {creatorText(CREATOR_COLLABORATION_LABELS[roleProfile.collaborationStatus], locale)}
                      </span>
                    ) : null}
                  </div>
                  {specialtyLabels.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-3">
                      <Compass size={12} className="text-accent" aria-hidden="true" />
                      {specialtyLabels.slice(0, 8).map((specialty) => (
                        <span key={specialty.id}>{creatorText(specialty.label, locale)}</span>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {(profile || data) && (
                <Suspense fallback={null}>
                  <SharePageButton
                    path={sharePath}
                    text={`${author} 창작자 프로필`}
                    description={shareDescription}
                    imageUrl={shareImage}
                    label="프로필 공유"
                    actionLabel="프로필 보기"
                    className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
                  />
                </Suspense>
              )}
              {profile && !isSelf && (
                <>
                  {viewerId && (
                    <Link
                      href={{
                        pathname: "/messages/new",
                        query: { to: profile.id, name: author },
                      }}
                      className={buttonClass({
                        size: "sm",
                        variant: "outline",
                        className: "min-h-11 gap-1.5",
                      })}
                    >
                      <Mail size={14} aria-hidden="true" />
                      {translateCurrentStaticSourceText("domains.account.UserProfilePage", "ko", "메시지")}
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={onToggleFollow}
                    disabled={!viewerId || followBusy}
                    aria-pressed={profile.isFollowing}
                    title={viewerId ? undefined : t("userProfile.followHint")}
                    className={buttonClass({
                      size: "sm",
                      variant: profile.isFollowing ? "outline" : "solid",
                      className: "min-h-11 gap-1.5",
                    })}
                  >
                    {profile.isFollowing ? <UserCheck size={14} /> : <UserPlus size={14} />}
                    {profile.isFollowing ? t("userProfile.following") : t("userProfile.follow")}
                  </button>
                </>
              )}
            </div>
          </div>
          {profile && !isSelf ? (
            <div className="mt-4 max-w-md">
              <NewsletterSubscribeButton authorName={author} authorId={profile.id} />
            </div>
          ) : null}

          <section aria-label={translateCurrentStaticSourceText("domains.account.UserProfilePage", "ko", "프로필 통계")}>
            <h2 className="sr-only">{translateCurrentStaticSourceText("domains.account.UserProfilePage", "ko", "프로필 통계")}</h2>
            <dl className="mt-7 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-6 sm:flex sm:flex-wrap sm:items-end sm:gap-x-9">
              <div className="flex flex-col gap-1">
                <dt className="text-xs text-fg-2">{t("userProfile.stat.followers")}</dt>
                <dd className="numeral tnum text-2xl text-fg">{formatCount(profile?.followers ?? 0)}</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-xs text-fg-2">{t("userProfile.stat.totalReviews")}</dt>
                <dd className="numeral tnum text-2xl text-fg">{total.toLocaleString(document.documentElement.lang || undefined)}</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-xs text-fg-2">{t("userProfile.stat.avgRating")}</dt>
                <dd className="flex items-center gap-2">
                  <Stars value={avg} size="sm" />
                  <span className="numeral tnum text-2xl text-fg">{avg > 0 ? avg.toFixed(1) : "—"}</span>
                </dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-xs text-fg-2">{t("userProfile.stat.works")}</dt>
                <dd className="numeral tnum text-2xl text-fg">{(profile?.works ?? 0).toLocaleString(document.documentElement.lang || undefined)}</dd>
              </div>
              <div className="flex flex-col gap-1">
                <dt className="text-xs text-fg-2">{t("userProfile.stat.series")}</dt>
                <dd className="numeral tnum text-2xl text-fg">{(profile?.series ?? 0).toLocaleString(document.documentElement.lang || undefined)}</dd>
              </div>
            </dl>
            <SurfaceTelemetryAudioHud
              className="mt-5"
              testId="user-profile-telemetry-hud"
              audioButtonTestId="user-profile-telemetry-audio-btn"
              locale={locale === "en" ? "en" : "ko"}
              title={bt("포트폴리오 활동 분포", "Portfolio activity distribution")}
              summaryBadge={bt(`${distinctTitles}개 작품 감상`, `${distinctTitles} reviewed titles`)}
              segments={[
                { id: "works", label: bt("공개 작품", "Published works"), value: profile?.works ?? works.length, tone: "good" },
                { id: "series", label: bt("연재 시리즈", "Series"), value: profile?.series ?? 0, tone: "accent" },
                { id: "reviews", label: bt("작성 리뷰", "Reviews"), value: total, tone: "cool" },
              ]}
            />
          </section>
        </Container>
      </section>

      <Container size="wide" className="py-8 sm:py-10 lg:py-12">
        <section aria-label={t("userProfile.tabsLabel")}>
          <h2 className="sr-only">{t("userProfile.tabsLabel")}</h2>
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label={t("userProfile.tabsLabel")} className="flex flex-wrap gap-1.5">
              {TABS.map((option, index) => {
                const on = option.value === tab;
                return (
                  <button
                    key={option.value}
                    ref={(el) => {
                      tabRefs.current[index] = el;
                    }}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    tabIndex={on ? 0 : -1}
                    onClick={() => setTab(option.value)}
                    onKeyDown={onTabKeyDown(index)}
                    className={cn(
                      "inline-flex min-h-11 items-center rounded-full border px-3.5 text-[0.8125rem] font-medium transition-colors",
                      on
                        ? "border-accent bg-accent text-on-accent"
                        : "border-line bg-card text-fg-2 hover:bg-raised",
                    )}
                  >
                    {t(option.labelKey)}
                  </button>
                );
              })}
            </div>
            {tab === "reviews" && (
              <button
                type="button"
                onClick={reload}
                className={buttonClass({ size: "sm", variant: "quiet", className: "ml-auto min-h-11 gap-1.5" })}
              >
                <RefreshCw size={14} className={loading ? translateCurrentStaticSourceText("domains.account.UserProfilePage", "en", "animate-spin") : ""} />
                {t("userProfile.refresh")}
              </button>
            )}
          </div>

          {tab === "works" ? (
            <ProfileWorksTab
              works={works}
              loading={worksLoading}
              error={worksError}
              query={searchQuery}
              onQueryChange={(next) => updateFilterParams({ q: next })}
              onRetry={() => setWorksRetryNonce((nonce) => nonce + 1)}
            />
          ) : tab === "series" ? (
            <ProfileSeriesTab userId={userId} />
          ) : loading ? (
            <div className="columns-1 gap-4 sm:columns-2 xl:columns-3 [&>*]:mb-4 [&>*]:break-inside-avoid">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="rounded-2xl border border-line bg-card p-5">
                  <span className="skeleton mb-2 block h-4 w-full" />
                  <span className="skeleton mb-2 block h-4 w-5/6" />
                  <span className="skeleton block h-4 w-2/3" />
                </div>
              ))}
            </div>
          ) : error ? (
            <ErrorState title={t("userProfile.fetchError")} message={error} onRetry={reload} />
          ) : feed.length === 0 ? (
            <ActionableEmptyState
              art="none"
              icon={MessageSquareText}
              title={t("userProfile.emptyReviews")}
              description={t("userProfile.emptyReviewsHint")}
              primary={{ href: "/community", label: t("userProfile.emptyReviewsCta") }}
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="relative min-w-0 flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-fg-3" aria-hidden="true" />
                  <QueryInput
                    type="search"
                    data-testid="user-profile-reviews-search"
                    value={searchQuery}
                    onChange={(event) => updateFilterParams({ q: event.target.value })}
                    placeholder={bt("작품명·리뷰 내용 검색", "Search title or review")}
                    aria-label={bt("작품명·리뷰 내용 검색", "Search title or review")}
                    className="min-h-11 w-full rounded-xl border border-line bg-card pl-8 pr-3 text-xs text-fg outline-none focus:border-accent"
                  />
                </label>
                <button
                  type="button"
                  data-testid="user-profile-hide-spoilers"
                  aria-pressed={hideSpoilers}
                  onClick={() => updateFilterParams({ noSpoiler: !hideSpoilers })}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors",
                    hideSpoilers
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-card text-fg-2 hover:border-accent/45",
                  )}
                >
                  <EyeOff size={13} aria-hidden="true" />
                  {bt("스포일러 제외", "Hide spoilers")}
                </button>
              </div>
              {filteredFeed.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-line bg-card/40 p-8 text-center">
                  <p className="text-sm text-fg-2">{bt("선택한 조건에 맞는 리뷰가 없어요.", "No reviews match these filters.")}</p>
                  <button
                    type="button"
                    onClick={() => updateFilterParams({ q: "", noSpoiler: false })}
                    className={buttonClass({ size: "sm", variant: "outline", className: "mt-3 min-h-11" })}
                  >
                    {bt("필터 초기화", "Reset filters")}
                  </button>
                </div>
              ) : (
                <div className="columns-1 gap-4 sm:columns-2 lg:columns-2 xl:columns-3 [&>*]:mb-4 [&>*]:break-inside-avoid">
                  {filteredFeed.map((review) => (
                    <ReviewCard key={review.id} review={review} title={review.title} showTitle />
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </Container>
    </div>
  );
}
