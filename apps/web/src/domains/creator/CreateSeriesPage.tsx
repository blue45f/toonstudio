import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
// 연재 시리즈 상세 — 회차 목록(episodeNo 순) + 첫화부터/최신화 보기 + 소유자 관리.
import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  Check,
  ChevronDown,
  Eye,
  FileSpreadsheet,
  Heart,
  Layers,
  Link2,
  MessageCircle,
  Pencil,
  PenLine,
  Play,
  RotateCcw,
  Search,
  SkipForward,
  Trash2,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { AuthorAvatar, SeriesForm } from "./creator-community-ui";
import { CreateSeriesAudioVisualHero } from "./workspace/CreateSeriesAudioVisualHero";
import { StudioPageIntro } from "./page-intro/StudioPageIntro";
import { SeriesEpisodeCadenceVisualHud } from "./publishing/SeriesEpisodeCadenceVisualHud";
import { buildSeriesEpisodesCsv, parseSeriesEpisodeSortOrder, type SeriesEpisodeSortOrder } from "./publishing/series-episodes-csv";
import {
  creatorProfileHref,
  creatorSeriesHref,
  creatorWorkHref,
  SHOWCASE_HOME_PATH,
  showcaseGalleryHref,
} from "./publishing/showcase-links";
import { SERIES_STATUS_CLASS } from "./workspace/creator-community-utils";
import { buildStudioHref } from "./creator-studio-links";
import { spatialShowcaseSeriesObjects } from "./workspace/spatial-showcase-placement";
import { confirmStudioDestructiveAction } from "./workspace/destructive-action-preview";
import { studioDeleteSeriesRequest } from "./workspace/destructive-command-catalog";
import { StudioDestructiveConfirmHost } from "./workspace/StudioDestructiveConfirmHost";

import { CoverImage } from "@/shared/components/cover-image";
import { Container } from "@/shared/components/section";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { copyText } from "@/shared/lib/copy-text";
import {
  canShareCreatorSeries,
  compactPublicShareDescription,
  publicShareImageUrl,
} from "@/shared/lib/public-share-policy";
import { cn, formatCount, relativeDate } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { NotFoundPage } from "@/shared/components/feedback/NotFoundPage";
import {
  useDocumentTitle,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import { httpStatus } from "@/platform/api";
import { deleteSeries, getSeries, type SeriesDetail, type WorkSummary } from "@/platform/creator-client";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import {
  AuthorNoticeManager,
  AuthorNoticeSection,
  createStatusTransitionNoticeDraft,
} from "@/domains/author-notices/public/author-notices";


const SharePageButton = lazy(async () => {
  const module = await import("@/shared/components/share-page-button");
  return { default: module.SharePageButton };
});

/** 시리즈 목록(창작 갤러리의 시리즈 탭) — 링크는 publishing/showcase-links 한 곳에서 만든다. */
const SERIES_LIST_HREF = showcaseGalleryHref({ tab: "series" });

// 회차 행 — 목록형(웹툰 회차 리스트 스타일).
function EpisodeRow({ episode }: { episode: WorkSummary }) {
  const t = useBilingual("CreateSeriesPage");
  return (
    <Link
      href={creatorWorkHref(episode.id)}
      className="group flex min-h-11 items-center gap-3 rounded-xl border border-line bg-card/50 px-3 py-2.5 transition-colors hover:border-line-strong hover:bg-card"
    >
      <span className="numeral w-10 shrink-0 text-center font-display text-lg font-bold text-accent">
        {episode.episodeNo != null ? episode.episodeNo : "—"}
      </span>
      <span className="relative aspect-[4/3] w-16 shrink-0 overflow-hidden rounded-lg bg-raised/40">
        <CoverImage
          src={episode.cover}
          alt=""
          className="h-full w-full object-cover"
          fallback={
            <span className="grid h-full w-full place-items-center text-fg-3">
              <PenLine size={14} />
            </span>
          }
        />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-fg group-hover:text-accent">
          {episode.title}
          {episode.status === "draft" && <span className="ml-1.5 text-xs text-warn">{t("(초안)", "(Draft)")}</span>}
        </span>
        <span className="mt-0.5 block text-xs text-fg-3">{relativeDate(episode.createdAt)}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2.5 text-xs text-fg-3">
        <span className="inline-flex items-center gap-1">
          <Heart size={12} aria-hidden className={cn(episode.liked && "fill-accent text-accent")} />
          <span className="sr-only">{t("좋아요", "Likes")}</span>
          <span className="numeral">{formatCount(episode.likes)}</span>
        </span>
        <span className="hidden items-center gap-1 sm:inline-flex">
          <MessageCircle size={12} aria-hidden />
          <span className="sr-only">{t("댓글", "Comments")}</span>
          <span className="numeral">{formatCount(episode.comments)}</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <Eye size={12} aria-hidden />
          <span className="sr-only">{t("조회", "Views")}</span>
          <span className="numeral">{formatCount(episode.views)}</span>
        </span>
      </span>
    </Link>
  );
}

export function CreateSeriesPage() {
  const t = useBilingual("CreateSeriesPage");
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const actorId = useAuthActorId();
  const episodeQuery = searchParams.get("q") ?? "";
  const episodeOrder: SeriesEpisodeSortOrder = parseSeriesEpisodeSortOrder(searchParams.get("order"));

  const [series, setSeries] = useState<SeriesDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copiedSeriesLink, setCopiedSeriesLink] = useState(false);
  /** 연재 상태 전환으로 공지 초안이 자동 생성됐을 때만 보이는 안내. */
  const [transitionNoticeCreated, setTransitionNoticeCreated] = useState(false);
  const publishedEpisodes = series?.episodeList.filter((episode) => episode.status === "published") ?? [];
  const shareable = canShareCreatorSeries(publishedEpisodes);
  const sharePath = series ? creatorSeriesHref(series.id) : SERIES_LIST_HREF;
  const shareTitle = series ? `${series.title} · ${t("연재 시리즈", "Webtoon series")}` : t("연재 시리즈", "Webtoon series");
  const shareDescription = compactPublicShareDescription(
    shareable ? series?.description : null,
    shareable && series
      ? t(
          `${series.author.name} 작가의 ${series.title} 시리즈 ${publishedEpisodes.length}화를 감상해 보세요.`,
          `Read ${publishedEpisodes.length} episodes of ${series.title} by ${series.author.name}.`,
        )
      : t("툰스튜디오의 공개 연재 시리즈를 감상해 보세요.", "Explore public webtoon series on ToonStudio."),
  );
  const shareImage = publicShareImageUrl(shareable ? series?.cover : null);

  useDocumentTitle(shareTitle);
  useMetaDescription(series ? shareDescription : null);
  usePageSocialMeta({
    canonicalPath: sharePath,
    title: shareable ? shareTitle : t("연재 시리즈", "Webtoon series"),
    description: shareDescription,
    type: "website",
    image: shareImage,
  });

  useEffect(() => {
    if (!id) return;
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setNotFound(false);
    getSeries(id, controller.signal)
      .then((result) => {
        if (alive) setSeries(result);
      })
      .catch((err: unknown) => {
        if (!alive || controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : r3c07StatusText("studio.panelStatus.r3c07.createSeries.loadFailed", "시리즈를 불러오지 못했어요.");
        if (httpStatus(err) === 404) setNotFound(true);
        else setError(message);
        setSeries(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [id, reloadKey]);

  const visibleEpisodes = useMemo(() => {
    if (!series) return [];
    const normalized = episodeQuery.trim().toLowerCase();
    const filtered = series.episodeList.filter((episode) => {
      if (!normalized) return true;
      const epNoText = episode.episodeNo != null ? `${episode.episodeNo}화 ${episode.episodeNo}` : "";
      return `${episode.title} ${epNoText}`.toLowerCase().includes(normalized);
    });
    return episodeOrder === "desc" ? [...filtered].reverse() : filtered;
  }, [episodeOrder, episodeQuery, series]);

  function updateEpisodeParams(nextQuery: string, nextOrder: SeriesEpisodeSortOrder) {
    const next = new URLSearchParams(searchParams);
    if (nextQuery.trim()) next.set("q", nextQuery);
    else next.delete("q");
    if (nextOrder === "desc") next.set("order", "desc");
    else next.delete("order");
    setSearchParams(next, { replace: true });
  }

  async function handleCopySeriesLink() {
    const qs = searchParams.toString();
    const ok = await copyText(`${window.location.origin}${sharePath}${qs ? `?${qs}` : ""}`);
    if (ok) {
      setCopiedSeriesLink(true);
      window.setTimeout(() => setCopiedSeriesLink(false), 2000);
    }
  }

  function handleExportEpisodesCsv() {
    if (!series) return;
    const source = visibleEpisodes.length > 0 ? visibleEpisodes : series.episodeList;
    const csv = buildSeriesEpisodesCsv(series, source);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `toonstudio-series-${series.id}-episodes.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function onDelete() {
    if (!series || deleting) return;
    if (
      !(await confirmStudioDestructiveAction(
        studioDeleteSeriesRequest(series.title || t("이 시리즈", "this series"))
      ))
    ) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteSeries(series.id);
      navigate(SERIES_LIST_HREF, { replace: true });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : r3c07StatusText("studio.panelStatus.r3c07.createSeries.deleteFailed", "시리즈를 삭제하지 못했어요."));
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <Container size="wide" className="py-10">
        <div className="skeleton mb-4 h-7 w-1/3" />
        <div className="flex gap-5">
          <span className="skeleton block aspect-[3/4] w-40 rounded-2xl" />
          <div className="flex-1 space-y-3 py-2">
            <span className="skeleton block h-6 w-1/2" />
            <span className="skeleton block h-4 w-2/3" />
            <span className="skeleton block h-4 w-1/3" />
          </div>
        </div>
      </Container>
    );
  }

  if (notFound || (!series && !error)) return <NotFoundPage />;

  if (error || !series) {
    return (
      <Container size="wide" className="py-10">
        <ErrorState
          title={r3c07StatusText("studio.panelStatus.r3c07.createSeries.loadFailed", "시리즈를 불러오지 못했어요.")}
          message={error}
          onRetry={() => setReloadKey((value) => value + 1)}
        />
      </Container>
    );
  }

  // 공개 회차 기준 첫화/최신화 — 목록은 episodeNo 오름차순.
  const published = publishedEpisodes;
  const firstEpisode = published[0] ?? null;
  const latestEpisode = published.length > 0 ? published[published.length - 1] : null;
  const hasEpisodeFilter = Boolean(episodeQuery.trim() || episodeOrder === "desc");
  const statusLabel = series.status === "ongoing"
    ? t("연재중", "Ongoing")
    : series.status === "hiatus"
      ? t("휴재", "On hiatus")
      : t("완결", "Completed");
  const seriesDetailCount = (series.description ? 1 : 0) + (series.tags.length > 0 ? 1 : 0) + 1;

  return (
    <Container size="wide" className="py-8 lg:py-10">
      {/* 스튜디오 밖 라우트에도 승인 표면을 둔다 — 없으면 네이티브 confirm 으로 떨어진다. */}
      <StudioDestructiveConfirmHost />
      <CampusObjectSource objects={spatialShowcaseSeriesObjects([series])} />
      <Link
        href={SERIES_LIST_HREF}
        className="mb-4 inline-flex min-h-11 items-center gap-1.5 rounded-lg pr-2 text-sm text-fg-2 transition-colors hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <ArrowLeft size={15} aria-hidden />
        {t("시리즈 목록", "Series list")}
      </Link>

      <header className="overflow-hidden rounded-2xl border border-line bg-panel/45 p-5 surface-hl sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row">
          <div className="relative aspect-[3/4] w-36 shrink-0 overflow-hidden rounded-xl bg-raised/40 sm:w-44">
            <CoverImage
              src={series.cover}
              alt={series.title}
              className="h-full w-full object-cover"
              fallback={
                <span className="grid h-full w-full place-items-center bg-gradient-to-br from-raised to-card text-fg-3">
                  <BookOpen size={32} />
                </span>
              }
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs font-medium leading-none",
                  SERIES_STATUS_CLASS[series.status]
                )}
              >
                {statusLabel}
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-fg-3">
                <Layers size={12} />
                <span className="numeral">{series.episodes}</span>{t("화", " eps")}
              </span>
            </div>
            <h1 className="mt-2 text-pretty text-2xl font-bold leading-tight tracking-tight sm:text-3xl">
              {series.title}
            </h1>
            <StudioPageIntro motif="cards" className="mt-1" />
            <Link
              href={series.author.id ? creatorProfileHref(series.author.id) : SHOWCASE_HOME_PATH}
              className="mt-2.5 inline-flex min-h-11 items-center gap-2 text-sm text-fg-2 transition-colors hover:text-accent"
            >
              <AuthorAvatar name={series.author.name} avatar={series.author.avatar} size="sm" />
              {series.author.name}
            </Link>

            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-4">
              {firstEpisode && (
                <Link
                  href={creatorWorkHref(firstEpisode.id)}
                  className={buttonClass({ size: "sm", variant: "solid", className: "min-h-11 gap-1.5" })}
                >
                  <Play size={14} />
                  {t("첫화부터 보기", "Read from Ep. 1")}
                </Link>
              )}
              {latestEpisode && latestEpisode.id !== firstEpisode?.id && (
                <Link
                  href={creatorWorkHref(latestEpisode.id)}
                  className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
                >
                  <SkipForward size={14} />
                  {t("최신화 보기", "Latest episode")}
                </Link>
              )}
              {shareable && (
                <Suspense fallback={null}>
                  <SharePageButton
                    path={sharePath}
                    text={shareTitle}
                    description={shareDescription}
                    imageUrl={shareImage}
                    label={t("시리즈 공유", "Share series")}
                    actionLabel={t("시리즈 감상하기", "Read series")}
                    className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
                  />
                </Suspense>
              )}
              <button
                type="button"
                data-testid="series-copy-link"
                onClick={() => { void handleCopySeriesLink(); }}
                className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
              >
                {copiedSeriesLink ? <Check size={14} /> : <Link2 size={14} />}
                {copiedSeriesLink ? t("시리즈 주소 복사됨", "Series link copied") : t("시리즈 주소 복사", "Copy series link")}
              </button>
              <button
                type="button"
                data-testid="series-export-episodes-csv"
                onClick={handleExportEpisodesCsv}
                className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
              >
                <FileSpreadsheet size={14} />
                {t("회차 목록 CSV", "Episodes CSV")}
              </button>
              {series.isOwner && (
                <Link
                  href={buildStudioHref({ seriesId: series.id })}
                  className={buttonClass({ size: "sm", variant: "solid", className: "min-h-11 gap-1.5" })}
                >
                  <PenLine size={14} />
                  {t("다음화 만들기", "Create next episode")}
                </Link>
              )}
              {series.isOwner && (
                <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing((value) => !value)}
                    className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 gap-1.5" })}
                  >
                    <Pencil size={14} />
                    {t("정보 수정", "Edit info")}
                  </button>
                  <button
                    type="button"
                    onClick={onDelete}
                    disabled={deleting}
                    className={buttonClass({
                      size: "sm",
                      variant: "quiet",
                      className: "min-h-11 gap-1.5 text-bad hover:text-bad",
                    })}
                  >
                    <Trash2 size={14} />
                    {t("삭제", "Delete")}
                  </button>
                </div>
              )}
            </div>
            {actionError && <div role="alert" className="mt-2 text-xs text-bad">{actionError}</div>}
          </div>
        </div>

        {editing && series.isOwner && (
          <div className="mt-5 border-t border-line pt-5">
            <SeriesForm
              initial={series}
              onSaved={(saved) => {
                const previousStatus = series.status;
                setEditing(false);
                setSeries((current) => (current ? { ...current, ...saved } : current));
                // 휴재 진입·연재 재개로 상태가 바뀌면 공지 초안을 제안한다(자동 게시 아님).
                if (saved.status !== previousStatus) {
                  const draft = createStatusTransitionNoticeDraft({
                    actorId,
                    authorName: series.author.name,
                    workId: series.id,
                    workTitle: series.title,
                    from: previousStatus,
                    to: saved.status,
                  });
                  if (draft) setTransitionNoticeCreated(true);
                }
              }}
              onCancel={() => setEditing(false)}
            />
          </div>
        )}
      </header>

      <CreateSeriesAudioVisualHero
        seriesTitle={series.title}
        episodeCount={series.episodes}
        views={series.views}
        likes={series.likes}
        disclosureCount={seriesDetailCount}
        disclosureBody={
          <div className="space-y-3">
            {series.description ? (
              <p className="m-0 whitespace-pre-wrap text-pretty text-xs leading-relaxed text-fg-2">
                {series.description}
              </p>
            ) : null}
            {series.tags.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {series.tags.map((tag) => (
                  <Link
                    key={tag}
                    href={showcaseGalleryHref({ tag })}
                    className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-3.5 text-xs text-fg-2 transition-colors hover:border-accent/50 hover:text-accent"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-fg-3">
              <span className="inline-flex items-center gap-1">
                <Eye size={13} />
                <span className="numeral">{formatCount(series.views)}</span> {t("조회", "views")}
              </span>
              <span className="inline-flex items-center gap-1">
                <Heart size={13} />
                <span className="numeral">{formatCount(series.likes)}</span> {t("좋아요", "likes")}
              </span>
              {series.latestEpisodeAt ? (
                <span>{relativeDate(series.latestEpisodeAt)} {t("갱신", "updated")}</span>
              ) : null}
            </div>
          </div>
        }
      />

      {transitionNoticeCreated && (
        <div
          role="status"
          className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-accent/40 bg-accent-soft/40 px-4 py-3 text-sm text-fg"
        >
          {t("연재 상태가 바뀌어 공지 초안을 만들었어요. 내용을 확인하고 게시해 주세요.", "A status notice draft is ready. Review and publish it below.")}
          <a href="#author-notices" className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
            {t("공지 보러 가기", "View notices")}
          </a>
          <button
            type="button"
            onClick={() => setTransitionNoticeCreated(false)}
            className="ml-auto inline-flex min-h-11 items-center px-2 text-xs font-medium text-fg-3 hover:text-fg"
          >
            {t("닫기", "Close")}
          </button>
        </div>
      )}

      <section className="mt-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-fg">
            <Layers size={15} className="text-accent" />
            {t("회차 목록", "Episodes")}<span className="numeral text-fg-3">{series.episodeList.length}</span>
          </h2>
          {series.episodeList.length > 0 && (
            <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2 sm:max-w-xl">
              <div className="relative min-w-[180px] flex-1">
                <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" />
                <input
                  type="search"
                  data-testid="series-episode-search"
                  value={episodeQuery}
                  onChange={(event) => updateEpisodeParams(event.target.value, episodeOrder)}
                  aria-label={t("회차 제목 또는 번호 검색", "Search episode title or number")}
                  placeholder={t("회차 제목 또는 번호 검색", "Search episode title or number")}
                  className="min-h-11 w-full rounded-xl border border-line-strong bg-canvas pl-9 pr-3 text-sm text-fg placeholder:text-fg-3 focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                />
              </div>
              <button
                type="button"
                data-testid="series-episode-order-toggle"
                onClick={() => updateEpisodeParams(episodeQuery, episodeOrder === "asc" ? "desc" : "asc")}
                className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
              >
                <ArrowUpDown size={14} />
                {episodeOrder === "desc" ? t("최신화부터", "Latest first") : t("1화부터", "From Ep. 1")}
              </button>
              {hasEpisodeFilter && (
                <button
                  type="button"
                  data-testid="series-episode-filter-reset"
                  onClick={() => updateEpisodeParams("", "asc")}
                  className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 gap-1.5" })}
                >
                  <RotateCcw size={14} />
                  {t("조건 초기화", "Reset filters")}
                </button>
              )}
            </div>
          )}
        </div>
        {series.episodeList.length > 0 ? (
          <SeriesEpisodeCadenceVisualHud
            seriesTitle={series.title}
            episodes={visibleEpisodes.length > 0 ? visibleEpisodes : series.episodeList}
          />
        ) : null}
        {series.episodeList.length === 0 ? (
          <div className="mt-3 rounded-2xl border border-dashed border-line bg-card/40 p-10 text-center">
            <PenLine size={24} className="mx-auto mb-2.5 text-fg-3" />
            <div className="text-sm font-medium text-fg">{t("아직 등록된 회차가 없어요.", "No episodes published yet.")}</div>
            <details className="group mx-auto mt-3 max-w-md rounded-xl border border-line bg-panel/70 px-3 py-1 text-left">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-fg-2 [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                <span>{t("첫 회차 등록 안내 보기", "First episode guide")}</span>
                <ChevronDown size={15} aria-hidden className="shrink-0 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <p className="m-0 border-t border-line/70 py-2.5 text-xs text-fg-3">
                {series.isOwner
                  ? t("‘다음화 만들기’를 누르면 이 시리즈에 연결된 채로 스튜디오가 열려요.", "Selecting Create next episode opens Studio linked directly to this series.")
                  : t("창작자가 첫 회차를 준비하고 있어요.", "The creator is preparing the first episode.")}
              </p>
            </details>
            {series.isOwner && (
              <Link
                href={buildStudioHref({ seriesId: series.id })}
                className={buttonClass({ size: "sm", variant: "outline", className: "mt-4 min-h-11 gap-1.5" })}
              >
                <PenLine size={14} />
                {t("1화 만들기", "Create Ep. 1")}
              </Link>
            )}
          </div>
        ) : visibleEpisodes.length === 0 ? (
          <div role="status" className="mt-3 rounded-2xl border border-dashed border-line bg-card/40 p-8 text-center text-sm text-fg-3">
            {t("입력한 검색 조건과 일치하는 회차가 없어요.", "No episodes match your filter.")}
          </div>
        ) : (
          <ol className="mt-3 flex flex-col gap-2" aria-label={t("회차 목록", "Episode list")}>
            {visibleEpisodes.map((episode) => (
              <li key={episode.id}>
                <EpisodeRow episode={episode} />
              </li>
            ))}
          </ol>
        )}
      </section>

      <details
        id="author-notices"
        open={transitionNoticeCreated}
        className="group mt-7 scroll-mt-24 rounded-2xl border border-line bg-panel/40 px-4 py-1"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-bold text-fg [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          <span>{t("작가 공지", "Author notices")}</span>
          <ChevronDown size={15} aria-hidden className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <div className="border-t border-line/70 py-4">
          <AuthorNoticeSection
            authorName={series.author.name}
            workTitle={series.title}
          />
          {series.isOwner && actorId && (
            <AuthorNoticeManager
              authorName={series.author.name}
              actorId={actorId}
              works={[{ id: series.id, title: series.title }]}
              className="mt-5"
            />
          )}
        </div>
      </details>
    </Container>
  );
}
