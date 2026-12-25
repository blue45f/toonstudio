import { QueryInput } from "@/shared/components/QueryInput";
import { r3c07StatusText } from "./studio-panel-extended-status-i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
// 연재 시리즈 상세 — 회차 목록(episodeNo 순) + 첫화부터/최신화 보기 + 소유자 관리.
import {
  ArrowUpDown, BookOpen, ChevronDown, Eye, FileSpreadsheet, Heart, Layers, Link2, Megaphone, MessageCircle, Pencil, PenLine, Play,
  RotateCcw, Search, SkipForward, Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { AuthorAvatar, SeriesForm } from "./creator-community-ui";
import { CreateSeriesAudioVisualHero } from "./workspace/CreateSeriesAudioVisualHero";
import { SeriesEpisodeCadenceVisualHud } from "./publishing/SeriesEpisodeCadenceVisualHud";
import { buildSeriesEpisodesCsv, parseSeriesEpisodeSortOrder, type SeriesEpisodeSortOrder } from "./publishing/series-episodes-csv";
import {
  creatorProfileHref,
  creatorSeriesHref,
  creatorWorkHref,
  SHOWCASE_HOME_PATH,
  showcaseGalleryHref,
} from "./publishing/showcase-links";
import { buildStudioHref } from "./creator-studio-links";
import { spatialShowcaseSeriesObjects } from "./workspace/spatial-showcase-placement";
import { confirmStudioDestructiveAction } from "./workspace/destructive-action-preview";
import { studioDeleteSeriesRequest } from "./workspace/destructive-command-catalog";
import { StudioDestructiveConfirmHost } from "./workspace/StudioDestructiveConfirmHost";

import { PostStage } from "@/domains/community/public/PostStage";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { toast } from "@/shared/lib/toast-store";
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


const EPISODES_SHOWN = 5;
const EDIT_FORM = "series-edit";

/** 시리즈 목록(창작 갤러리의 시리즈 탭) — 링크는 publishing/showcase-links 한 곳에서 만든다. */
const SERIES_LIST_HREF = showcaseGalleryHref({ tab: "series" });

// 회차 행 — 목록형(웹툰 회차 리스트 스타일).
function EpisodeRow({ episode }: { episode: WorkSummary }) {
  const t = useBilingual("CreateSeriesPage");
  return (
    <Link
      href={creatorWorkHref(episode.id)}
      className="group flex min-h-11 items-center gap-3 rounded-xl py-1.5 pr-2 transition-colors hover:bg-raised"
    >
      <span className="relative aspect-[4/3] w-28 shrink-0 sm:w-36 overflow-hidden rounded-lg bg-raised/40">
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
        <span className="block truncate text-base font-bold text-fg [word-break:keep-all]">
          {episode.title}
          {episode.status === "draft" && <span className="ml-1.5 text-xs text-warn">{t("(초안)", "(Draft)")}</span>}
        </span>
        <span className="mt-0.5 block text-xs text-fg-3">{relativeDate(episode.createdAt)}</span>
      </span>
      <span className="flex shrink-0 items-center gap-2.5 text-xs tabular-nums text-fg-3">
        <span className="inline-flex items-center gap-1">
          <Heart size={12} aria-hidden className={cn(episode.liked && "fill-accent text-accent")} />
          <span className="sr-only">{t("좋아요", "Likes")}</span>
          <span className="numeral tabular-nums">{formatCount(episode.likes)}</span>
        </span>
        <span className="hidden items-center gap-1 sm:inline-flex">
          <MessageCircle size={12} aria-hidden />
          <span className="sr-only">{t("댓글", "Comments")}</span>
          <span className="numeral tabular-nums">{formatCount(episode.comments)}</span>
        </span>
        <span className="hidden items-center gap-1 sm:inline-flex">
          <Eye size={12} aria-hidden />
          <span className="sr-only">{t("조회", "Views")}</span>
          <span className="numeral tabular-nums">{formatCount(episode.views)}</span>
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
  const [allEpisodes, setAllEpisodes] = useState(false);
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
    toast(ok ? t("시리즈 주소 복사됨", "Series link copied") : t("주소를 복사하지 못했어요.", "Couldn't copy the link."), { tone: ok ? "success" : "error" });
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
  const seriesDetailCount = (series.tags.length > 0 ? 1 : 0) + 1;

  const shownEpisodes = allEpisodes ? visibleEpisodes : visibleEpisodes.slice(0, EPISODES_SHOWN);
  const openEditing = () => {
    setEditing(true);
    requestAnimationFrame(() => document.getElementById(EDIT_FORM)?.scrollIntoView?.({ block: "start" }));
  };
  const read: SceneActionSpec = firstEpisode
    ? { label: t("첫 화 읽기", "Read episode 1"), icon: Play, to: creatorWorkHref(firstEpisode.id) }
    : { label: t("첫 화 준비 중", "Episode 1 is coming"), icon: BookOpen, disabled: true };
  const action: SceneActionSpec = series.isOwner
    ? { label: series.episodeList.length > 0 ? t("다음화 만들기", "Create next episode") : t("1화 만들기", "Create Ep. 1"), icon: PenLine, to: buildStudioHref({ seriesId: series.id }) }
    : read;
  const more: MoreItem[] = [
    ...(series.isOwner && firstEpisode ? [read] : []),
    ...(latestEpisode && latestEpisode.id !== firstEpisode?.id ? [{ label: t("최신화 보기", "Latest episode"), icon: SkipForward, to: creatorWorkHref(latestEpisode.id) }] : []),
    { label: t("시리즈 주소 복사", "Copy series link"), icon: Link2, onSelect: () => { void handleCopySeriesLink(); } },
    { label: t("회차 목록 CSV", "Episodes CSV"), icon: FileSpreadsheet, onSelect: handleExportEpisodesCsv },
    ...(series.isOwner ? [
      { label: t("정보 수정", "Edit info"), icon: Pencil, opensPanel: true, onSelect: openEditing },
      { label: t("삭제", "Delete"), icon: Trash2, danger: true, disabled: deleting, opensPanel: true, onSelect: () => { void onDelete(); } },
    ] : []),
  ];

  return (
    <Container size="wide" className="py-5 lg:py-10 [word-break:keep-all]">
      {/* 스튜디오 밖 라우트에도 승인 표면을 둔다 — 없으면 네이티브 confirm 으로 떨어진다. */}
      <StudioDestructiveConfirmHost />
      <CampusObjectSource objects={spatialShowcaseSeriesObjects([series])} />
      <PostStage
        className="post-stage--tall"
        back={{ to: SERIES_LIST_HREF, label: t("시리즈 목록", "Series list") }}
        picture={
          <CoverImage
            src={series.cover}
            alt={series.title}
            className="h-full w-full object-contain"
            fallback={<ScenePanel scene="scroll" ratio="fill" decorative />}
          />
        }
        title={series.title}
        byline={<>
          <Link
            href={series.author.id ? creatorProfileHref(series.author.id) : SHOWCASE_HOME_PATH}
            className="inline-flex min-h-11 items-center gap-2 font-semibold text-fg hover:underline"
          >
            <AuthorAvatar name={series.author.name} avatar={series.author.avatar} size="sm" />
            {series.author.name}
          </Link>
          <span>{statusLabel}</span>
          <span><span className="numeral tabular-nums">{series.episodes}</span>{t("화", " eps")}</span>
        </>}
        action={action}
        moreLabel={t("더보기", "More")}
        more={more}
        share={shareable ? {
          label: t("시리즈 공유", "Share series"),
          payload: { title: shareTitle, text: shareDescription, url: sharePath, imageUrl: shareImage, buttonLabel: t("시리즈 감상하기", "Read series") },
        } : undefined}
      >
        {series.description ? <p className="m-0 max-w-[62ch] whitespace-pre-wrap text-base leading-relaxed text-fg-2 [word-break:keep-all]">{series.description}</p> : null}
        {actionError && <div role="alert" className="text-sm text-bad [word-break:keep-all]">{actionError}</div>}
      </PostStage>

      {editing && series.isOwner && (
        <div id={EDIT_FORM} className="mt-6 scroll-mt-24">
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

      <CreateSeriesAudioVisualHero
        seriesTitle={series.title}
        episodeCount={series.episodes}
        views={series.views}
        likes={series.likes}
        disclosureCount={seriesDetailCount}
        disclosureBody={
          <div className="space-y-3">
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
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums text-fg-3">
              <span className="inline-flex items-center gap-1">
                <Eye size={13} />
                <span className="numeral tabular-nums">{formatCount(series.views)}</span> {t("조회", "views")}
              </span>
              <span className="inline-flex items-center gap-1">
                <Heart size={13} />
                <span className="numeral tabular-nums">{formatCount(series.likes)}</span> {t("좋아요", "likes")}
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
          className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-accent/40 bg-accent-soft/40 px-4 py-3 text-sm text-fg [word-break:keep-all]"
        >
          {t("연재 상태가 바뀌어 공지 초안을 만들었어요. 독자에게는 보이지 않으니 글을 복사해 연재처에도 알려 주세요.", "The status changed, so a notice draft is ready. Readers can't see it, so copy the text and post it on your platform too.")}
          <a href="#author-notices" className="inline-flex min-h-11 items-center font-semibold text-accent hover:underline">
            {t("공지 보러 가기", "View notices")}
          </a>
          <button
            type="button"
            onClick={() => setTransitionNoticeCreated(false)}
            className="ml-auto inline-flex min-h-11 min-w-11 items-center justify-center px-2 text-xs font-medium text-fg-3 hover:text-fg"
          >
            {t("닫기", "Close")}
          </button>
        </div>
      )}

      <section className="mt-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-fg [word-break:keep-all]">
            <Layers size={15} className="text-accent" />
            {t("회차 목록", "Episodes")}<span className="numeral tabular-nums text-fg-3">{series.episodeList.length}</span>
          </h2>
        </div>
        {series.episodeList.length > 0 && (
          <details className="group" open={hasEpisodeFilter ? true : undefined}>
            <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-fg-2 [word-break:keep-all] [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-accent">
              <Search size={16} aria-hidden />
              {t("찾기·정렬", "Find & sort")}
            </summary>
            <QueryInput
              type="search"
              data-testid="series-episode-search"
              value={episodeQuery}
              onChange={(event) => updateEpisodeParams(event.target.value, episodeOrder)}
              aria-label={t("회차 제목 또는 번호 검색", "Search episode title or number")}
              placeholder={t("회차 제목 또는 번호 검색", "Search episode title or number")}
              className="min-h-11 w-full rounded-xl border border-line-strong bg-canvas px-3 text-sm text-fg placeholder:text-fg-3 focus:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <button
                type="button"
                data-testid="series-episode-order-toggle"
                onClick={() => updateEpisodeParams(episodeQuery, episodeOrder === "asc" ? "desc" : "asc")}
                className={buttonClass({ size: "sm", variant: "quiet", className: "min-h-11 gap-1.5" })}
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
          </details>
        )}
        {series.episodeList.length > 0 ? (
          <PageExtra>
            <SeriesEpisodeCadenceVisualHud
              seriesTitle={series.title}
              episodes={visibleEpisodes.length > 0 ? visibleEpisodes : series.episodeList}
            />
          </PageExtra>
        ) : null}
        {series.episodeList.length === 0 ? (
          <SceneEmpty scene="drying" text={series.isOwner ? t("첫 화를 그려 볼까요?", "Ready to draw episode 1?") : t("첫 화를 준비하고 있어요.", "Episode 1 is on the way.")} />
        ) : visibleEpisodes.length === 0 ? (
          <div role="status" className="mt-3 py-8 text-center text-sm text-fg-2 [word-break:keep-all]">
            {t("입력한 검색 조건과 일치하는 회차가 없어요.", "No episodes match your filter.")}
          </div>
        ) : (
          <>
          <ol className="m-0 grid list-none gap-1 p-0 lg:grid-cols-2 lg:gap-x-8" aria-label={t("회차 목록", "Episode list")}>
            {shownEpisodes.map((episode) => (
              <li key={episode.id}>
                <EpisodeRow episode={episode} />
              </li>
            ))}
          </ol>
          {shownEpisodes.length < visibleEpisodes.length ? (
            <button
              type="button"
              onClick={() => setAllEpisodes(true)}
              className={buttonClass({ size: "sm", variant: "outline", className: "mt-3 min-h-11 w-full gap-1.5 tabular-nums sm:w-auto [word-break:keep-all]" })}
            >
              <ChevronDown size={16} aria-hidden />
              {t(`${visibleEpisodes.length - shownEpisodes.length}화 더 보기`, `${visibleEpisodes.length - shownEpisodes.length} more`)}
            </button>
          ) : null}
          </>
        )}
      </section>

      <SiteDisclosure
        id="author-notices"
        icon={Megaphone}
        title={t("작가 공지", "Author notices")}
        defaultOpen={transitionNoticeCreated}
        className="mt-6"
      >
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
      </SiteDisclosure>
    </Container>
  );
}
