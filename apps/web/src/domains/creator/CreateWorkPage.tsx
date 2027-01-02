import { parseCreatorStoryDocument } from "@toonstudio/contracts/creator-story-document";
import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowLeft, Bookmark, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Download, ExternalLink, Eye, Flag,
  Heart, Layers, Link2, Mail, MessageCircle, Pencil, PenTool, Settings2, Share2, Trash2, Trophy,
} from "lucide-react";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { buildCreatorReaderManagementHref, buildCreatorPublicReaderPreviewHref, resolveCreatorReaderPreviewMode } from "./workspace/creator-public-reader-preview";
import { SERIES_STATUS_LABEL } from "./workspace/creator-community-utils";
import { frozenStatus3Text } from "./studio-authoring-tools-status-i18n";
import { resolveCreatorPublicationReaderPolicy } from "./workspace/creator-publication-reader";
import { useCreatorPublicationPageMeta } from "./workspace/creator-publication-page-meta";
import { CREATOR_COMMUNITY_KIND_LABEL, CREATOR_COMMUNITY_PROVENANCE_LABEL } from "./workspace/creator-community-labels";
import { CreatorCommunityPublicationPanel, CreatorWorkReportControl } from "./CreatorCommunityPublicationPanel";
import { WorkComments, WorkCommunityPanel, WorkInspector } from "./publishing/CreateWorkPageSections";
import { CreatorWorkRightsAside } from "./ai-training-consent/CreatorWorkRightsAside";
import { PublishedWorkReader } from "./PublishedWorkReader";
import { creatorProfileHref, creatorSeriesHref, creatorWorkHref, SHOWCASE_HOME_PATH, showcaseChallengeHref, showcaseGalleryHref } from "./publishing/showcase-links";
import { buildStudioHref } from "./creator-studio-links";
import { confirmStudioDestructiveAction } from "./workspace/destructive-action-preview";
import { destructiveCommandText, studioDeleteWorkRequest } from "./workspace/destructive-command-catalog";
import { readWorkFx } from "./timeline/motion-fx";
import { StudioDestructiveConfirmHost } from "./workspace/StudioDestructiveConfirmHost";
import { WorkFxPanel } from "./WorkFxPanel";
import { spatialShowcaseObjects } from "./workspace/spatial-showcase-placement";
import { downloadCreateWorkMetadataCsv } from "./publishing/create-work-csv";
import { CreatorWorkEngagementVisualBar } from "./publishing/CreatorWorkEngagementVisualBar";
import { CreateWorkAudioVisualHero } from "./workspace/CreateWorkAudioVisualHero";

import { CoverImage } from "@/shared/components/cover-image";
import { Container } from "@/shared/components/section";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra, PageExtrasDock } from "@/shared/components/scene/PageExtras";
import { usePageExtrasMenu } from "@/shared/components/scene/use-page-extras-menu";
import { SceneAction } from "@/shared/components/scene/SceneAction";
import type { SceneActionSpec } from "@/shared/components/scene/SceneAction";
import { openTuckedFold, TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { toast } from "@/shared/lib/toast-store";
import { CommentFold } from "@/domains/community/public/CommentFold";
import { openFold } from "@/domains/community/public/open-fold";
import { ShareRequest } from "@/domains/community/public/ShareRequest";
import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { canShareCreatorWork, compactPublicShareDescription, publicShareImageUrl } from "@/shared/lib/public-share-policy";
import { resolveCreatorCommunityAiTraining } from "@/shared/lib/creator-community-publication-contract";
import { readCreatorPublicationSource } from "@toonstudio/contracts/creator-publication-integrity";
import { useApp } from "@/shared/lib/store";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn, formatCount, relativeDate } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import { ErrorState } from "@/shared/components/feedback/error-state";
import { NotFoundPage } from "@/shared/components/feedback/NotFoundPage";
import "./publishing/work-stage.css";
import { deleteWork, getWork, toggleWorkBookmark, toggleWorkLike, type WorkDetail } from "@/platform/creator-client";

// 모션툰 영상(WebM) 내보내기 패널 — 작성자에게만 보이므로 녹화 엔진 청크를 지연 로드한다.
const StudioMotionExportPanel = lazyRetry(
  () => import("./StudioMotionExportPanel").then((mod) => ({ default: mod.StudioMotionExportPanel })),
  "StudioMotionExportPanel",
);

const COMMENTS = "create-work-comments";
const REPORT = "create-work-report";

export function CreateWorkPage() {
  const t = useBilingual("CreateWorkPage");
  const extras = usePageExtrasMenu();
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const previewSearch = searchParams.toString();
  const { readerView, publicPreview } = useMemo(
    () => resolveCreatorReaderPreviewMode(previewSearch),
    [previewSearch],
  );
  const userId = useApp((s) => s.userId);
  const interactionUserId = publicPreview ? null : userId;

  const [work, setWork] = useState<WorkDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [liking, setLiking] = useState(false);
  const [bookmarking, setBookmarking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [shareRequest, setShareRequest] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const publicationPolicy = useMemo(
    () => resolveCreatorPublicationReaderPolicy(work?.doc),
    [work?.doc],
  );
  const story = useMemo(() => parseCreatorStoryDocument(work?.doc.story), [work?.doc.story]);
  const shareable = work ? canShareCreatorWork(work, publicationPolicy.directive) : false;
  const publicCanonicalSlug =
    publicationPolicy.directive.visibility === "public"
      ? publicationPolicy.directive.canonicalSlug.trim()
      : "";
  const sharePath = work ? creatorWorkHref(publicCanonicalSlug || work.id) : SHOWCASE_HOME_PATH;
  const shareTitle = publicationPolicy.directive.socialTitle.trim() || work?.title || "창작 작품";
  const shareDescription = compactPublicShareDescription(
    publicationPolicy.directive.socialDescription || work?.description,
    work
      ? `${work.author.name} 창작자의 ${work.title} 작품을 감상해 보세요.`
      : "툰스튜디오 창작 게시판의 작품을 감상해 보세요.",
  );
  const shareImage = publicShareImageUrl(work?.cover);
  const publicationSource = useMemo(
    () => readCreatorPublicationSource(work?.doc),
    [work?.doc],
  );
  const sessionOwnsWork = Boolean(userId && work?.author.id === userId);
  const ownerControlsVisible = Boolean(work?.isOwner && !readerView);

  useCreatorPublicationPageMeta({
    workId: work?.id ?? id ?? null,
    title: work?.title ?? null,
    description: work?.description ?? null,
    cover: work?.cover ?? null,
    authorName: work?.author.name ?? null,
    createdAt: work?.createdAt ?? null,
    status: work?.status ?? null,
    directive: work ? publicationPolicy.directive : null,
  });

  useEffect(() => {
    if (!work || !id || !publicCanonicalSlug || id === publicCanonicalSlug) return;
    const query = previewSearch ? `?${previewSearch}` : "";
    navigate(`${creatorWorkHref(publicCanonicalSlug)}${query}`, { replace: true });
  }, [id, navigate, previewSearch, publicCanonicalSlug, work]);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setNotFound(false);
    getWork(id, controller.signal, { publicPreview })
      .then((result) => {
        if (alive) setWork(result);
      })
      .catch((err: unknown) => {
        if (!alive || controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : frozenStatus3Text("studio.frozenStatus3.work.workLoadFailed", "창작물을 불러오지 못했어요.");
        if (/\(404\)/.test(message)) setNotFound(true);
        else setError(message);
        setWork(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [id, publicPreview, reloadKey]);

  async function onToggleLike() {
    if (!work || !interactionUserId || liking) return;
    setLiking(true);
    setActionError(null);
    // 낙관적 토글 — 실패하면 서버 응답이 아닌 이전 상태로 되돌린다.
    const prev = { liked: work.liked, likes: work.likes };
    setWork({ ...work, liked: !prev.liked, likes: prev.likes + (prev.liked ? -1 : 1) });
    try {
      const result = await toggleWorkLike(work.id);
      setWork((current) => (current ? { ...current, liked: result.liked, likes: result.likes } : current));
    } catch (err) {
      setWork((current) => (current ? { ...current, ...prev } : current));
      setActionError(err instanceof Error ? err.message : frozenStatus3Text("studio.frozenStatus3.work.likeFailed", "좋아요를 처리하지 못했어요."));
    } finally {
      setLiking(false);
    }
  }

  async function onToggleBookmark() {
    if (!work || !interactionUserId || bookmarking) return;
    setBookmarking(true);
    setActionError(null);
    const previous = {
      bookmarked: Boolean(work.bookmarked),
      bookmarks: work.bookmarks ?? 0,
    };
    setWork({
      ...work,
      bookmarked: !previous.bookmarked,
      bookmarks: Math.max(0, previous.bookmarks + (previous.bookmarked ? -1 : 1)),
    });
    try {
      const result = await toggleWorkBookmark(work.id);
      setWork((current) => current ? { ...current, ...result } : current);
    } catch (caught) {
      setWork((current) => current ? { ...current, ...previous } : current);
      setActionError(caught instanceof Error ? caught.message : frozenStatus3Text("studio.frozenStatus3.work.bookmarkFailed", "북마크를 처리하지 못했어요."));
    } finally {
      setBookmarking(false);
    }
  }

  async function onDelete() {
    if (!work || deleting) return;
    if (!(await confirmStudioDestructiveAction(studioDeleteWorkRequest(work.title || destructiveCommandText("name.work"))))) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteWork(work.id);
      navigate(SHOWCASE_HOME_PATH, { replace: true });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : frozenStatus3Text("studio.frozenStatus3.work.deleteFailed", "창작물을 삭제하지 못했어요."));
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <Container size="wide" className="py-5 lg:py-10">
        <div className="skeleton mb-4 h-7 w-2/3" />
        <span className="skeleton block aspect-[3/4] max-w-3xl rounded-2xl" />
      </Container>
    );
  }

  if (notFound || (!work && !error)) {
    return <NotFoundPage />;
  }

  if (error || !work) {
    return (
      <Container size="default" className="py-10">
        <ErrorState
          title={translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "창작물을 불러오지 못했어요.")}
          message={error}
          onRetry={() => setReloadKey((value) => value + 1)}
        />
      </Container>
    );
  }

  const editHref = story ? `/studio/work/${encodeURIComponent(work.id)}/stories` : buildStudioHref({ workId: work.id, mode: work.format === "upload" ? "upload" : null });
  const remixHref = story ? `/studio/remix/${encodeURIComponent(work.id)}/stories` : buildStudioHref({ remixId: work.id });
  const remixable = publicationPolicy.remixAllowed && !readerView;
  const signInHint = interactionUserId ? undefined : translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "비로그인 독자 보기에서는 로그인이 필요한 기능을 쓰지 않아요.");
  const copyLink = () => {
    void navigator.clipboard?.writeText?.(`${window.location.origin}${sharePath}`);
    toast(t("링크 복사됨", "Link copied"), { tone: "success" });
  };
  const action: SceneActionSpec | null = ownerControlsVisible ? { label: t("고치기", "Edit"), icon: Pencil, to: editHref }
    : work.nextEpisode ? { label: t("다음 화 보기", "Next episode"), icon: ChevronRight, to: creatorWorkHref(work.nextEpisode.id) }
      : work.series ? { label: t("회차 고르기", "All episodes"), icon: BookOpen, to: creatorSeriesHref(work.series.id) }
        : publicationPolicy.commentsAllowed ? { label: t("댓글 남기기", "Leave a comment"), icon: MessageCircle, onSelect: () => openFold(COMMENTS) }
          : remixable ? { label: t("이어 그리기", "Remix"), icon: PenTool, to: remixHref } : null;
  const more: MoreItem[] = [
    ...(shareable ? [{ label: t("작품 공유", "Share"), icon: Share2, opensPanel: true, onSelect: () => setShareRequest((count) => count + 1) }] : []),
    { label: t("작품 링크 복사", "Copy link"), icon: Link2, onSelect: copyLink },
    ...(work.prevEpisode ? [{ label: t("이전 화 보기", "Previous episode"), icon: ChevronLeft, to: creatorWorkHref(work.prevEpisode.id) }] : []),
    ...(ownerControlsVisible && work.nextEpisode ? [{ label: t("다음 화 보기", "Next episode"), icon: ChevronRight, to: creatorWorkHref(work.nextEpisode.id) }] : []),
    ...(remixable ? [{ label: t("이어 그리기", "Remix"), icon: PenTool, to: remixHref }] : []),
    { label: t("작품 메타 CSV", "Metadata CSV"), icon: Download, onSelect: () => downloadCreateWorkMetadataCsv(work, sharePath) },
    ...(!work.isOwner && interactionUserId && work.author.id ? [{
      label: t("작가에게 문의", "Message the creator"),
      icon: Mail,
      to: `/messages/new?${new URLSearchParams({ to: work.author.id, name: work.author.name, contextType: "work", contextId: work.id, contextLabel: work.title }).toString()}`,
    }] : []),
    ...(!work.isOwner ? [{ label: t("작품 신고", "Report"), icon: Flag, opensPanel: true, onSelect: () => openTuckedFold(REPORT) }] : []),
    ...(ownerControlsVisible ? [{ label: t("삭제", "Delete"), icon: Trash2, danger: true, disabled: deleting, opensPanel: true, onSelect: () => void onDelete() }] : []),
  ];

  return (
    <Container size="wide" className="py-4 lg:py-10">
      {/* 스튜디오 밖 라우트에도 승인 표면을 둔다 — 없으면 네이티브 confirm 으로 떨어진다. */}
      <StudioDestructiveConfirmHost />
      {!readerView ? <CampusObjectSource objects={spatialShowcaseObjects([work])} /> : null}
      {readerView ? (
        <section
          role="status"
          data-public-reader-preview={publicPreview ? "anonymous" : "reader"}
          className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-accent/35 bg-accent-soft/20 px-4 py-3 text-sm text-fg-2"
        >
          <Eye size={17} className="shrink-0 text-accent" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="font-bold text-fg [word-break:keep-all]">
              {publicPreview ? frozenStatus3Text("studio.frozenStatus3.work.readerChecking", "실제 비로그인 독자 응답으로 확인 중") : t("독자 집중 보기", "Reader focus view")}
            </div>
            <details className="group mt-1">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-xs font-medium text-fg-3 [word-break:keep-all] [&::-webkit-details-marker]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                <span>{t("미리보기 범위 안내", "Preview scope details")}</span>
                <ChevronDown size={13} aria-hidden className="transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <p className="m-0 pt-1 text-xs leading-relaxed text-fg-3 [word-break:keep-all]">
                {publicPreview
                  ? t("지금 로그인한 세션을 빼고 서버에서 불러와, 공개 범위와 비로그인 독자 화면을 그대로 확인해요.", "Loaded from the server without your signed-in session to verify public visibility and anonymous reader output.")
                  : t("창작자 관리 도구와 공간 지도를 접고 작품 감상 흐름만 보여 줘요.", "Hides creator management controls and spatial map to focus on reading.")}
              </p>
            </details>
          </div>
          {sessionOwnsWork ? (
            <Link
              href={buildCreatorReaderManagementHref(work.id)}
              className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
            >
              <Settings2 size={14} aria-hidden />
              {t("관리 보기로 돌아가기", "Back to creator view")}
            </Link>
          ) : null}
        </section>
      ) : null}

      <article className="work-stage">
        <header className="work-stage__head">
          <div className="work-stage__bar">
            <Link href={SHOWCASE_HOME_PATH} aria-label={translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "창작 갤러리")} title={translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "창작 갤러리")} className="work-stage__back min-h-11 min-w-11"><ArrowLeft size={20} aria-hidden /></Link>
            <h1 className="work-stage__title scene-head__title [word-break:keep-all]">{work.title}</h1>
            <MoreMenu label={t("더보기", "More")} items={extras.append(more)} className="scene-head__more" />
          </div>
          <div className="work-stage__byline [word-break:keep-all]">
            {work.author.id ? (
              <Link href={creatorProfileHref(work.author.id)} className="inline-flex min-h-11 items-center font-semibold text-fg">{work.author.name}</Link>
            ) : (
              <span className="font-semibold text-fg">{work.author.name}</span>
            )}
            {work.series ? (
              <Link href={creatorSeriesHref(work.series.id)} className="inline-flex min-h-11 items-center gap-1">
                <Layers size={14} aria-hidden />
                {work.series.title}
                {work.episodeNo != null ? ` · ${t(`${work.episodeNo}화`, `Ep. ${work.episodeNo}`)}` : ""}
                {work.series.status !== "ongoing" ? ` (${SERIES_STATUS_LABEL[work.series.status]})` : ""}
              </Link>
            ) : null}
            {work.remixFromId ? (
              <Link href={creatorWorkHref(work.remixFromId)} className="inline-flex min-h-11 items-center gap-1">
                <PenTool size={14} aria-hidden />
                {t("원작", "Original")} · {work.remixFromTitle || t("원본 작품", "Original work")}
              </Link>
            ) : null}
          </div>
        </header>

        {/* 게시 계약을 소비하는 독자 보기 — 세로 효과툰 또는 LTR/RTL 페이지 모드 */}
        <div className="work-stage__art">
          <PageExtrasDock control={extras.control} inMenu={more.length > 0} />
          <PublishedWorkReader
            key={work.id}
            workId={work.id}
            pages={work.pages}
            story={story}
            cover={work.cover}
            fx={readWorkFx(work.doc)}
            title={work.title}
            policy={publicationPolicy}
            isOwner={readerView ? false : work.isOwner}
            altText={work.community?.altText ?? ""}
            contentKind={work.community?.kind ?? "webtoon_episode"}
            aiTraining={resolveCreatorCommunityAiTraining(work.community)}
          />
        </div>

        <div className="work-stage__do">
          {action ? <SceneAction {...action} /> : null}
          <button
            type="button"
            onClick={onToggleLike}
            disabled={!interactionUserId || liking}
            aria-pressed={work.liked}
            aria-label={t(`좋아요 ${formatCount(work.likes)}개`, `Likes ${formatCount(work.likes)}`)}
            title={signInHint}
            className={buttonClass({ size: "sm", variant: "outline", className: cn("min-h-14 min-w-14 gap-1.5", work.liked && "text-accent") })}
          >
            <Heart size={18} className={cn(work.liked && "fill-current")} />
            <span className="numeral tabular-nums">{formatCount(work.likes)}</span>
          </button>
          <button
            type="button"
            onClick={onToggleBookmark}
            disabled={!interactionUserId || bookmarking}
            aria-pressed={Boolean(work.bookmarked)}
            aria-label={t(`북마크 ${formatCount(work.bookmarks ?? 0)}개`, `Bookmarks ${formatCount(work.bookmarks ?? 0)}`)}
            title={signInHint}
            className={buttonClass({ size: "sm", variant: "outline", className: cn("min-h-14 min-w-14 gap-1.5", work.bookmarked && "text-accent") })}
          >
            <Bookmark size={18} className={cn(work.bookmarked && "fill-current")} />
            <span className="numeral tabular-nums">{formatCount(work.bookmarks ?? 0)}</span>
          </button>
        </div>
      </article>
      {actionError && <div role="alert" className="mt-3 text-sm text-bad [word-break:keep-all]">{actionError}</div>}

      <PageExtra>
        <div className="space-y-3">
          {work.community ? (
            <p className="m-0 text-sm text-fg-2 [word-break:keep-all]">
              {[
                CREATOR_COMMUNITY_KIND_LABEL[work.community.kind],
                CREATOR_COMMUNITY_PROVENANCE_LABEL[work.community.provenance],
                ...(work.community.portfolio ? [translateCurrentStaticSourceText("domains.creator.CreateWorkPage", "ko", "포트폴리오 · 전시")] : []),
              ].join(" · ")}
            </p>
          ) : null}
          <p className="m-0 inline-flex items-center gap-1.5 text-sm text-fg-2" aria-label={t(`조회 ${formatCount(work.views)}회`, `Views ${formatCount(work.views)}`)}>
            <Eye size={15} aria-hidden />
            <span className="numeral tabular-nums">{formatCount(work.views)}</span>
            <span>{relativeDate(work.createdAt)}</span>
          </p>
          {!readerView ? (
            <CreatorWorkEngagementVisualBar
              title={work.title}
              pageCount={Math.max(1, work.pages.length)}
              likes={work.likes}
              bookmarks={work.bookmarks ?? 0}
              views={work.views}
              remixAllowed={publicationPolicy.remixAllowed}
            />
          ) : null}
        </div>
      </PageExtra>
      {!readerView ? (
        <CreateWorkAudioVisualHero
          title={work.title}
          pageCount={Math.max(1, work.pages.length)}
          hasMotionFx={Boolean(readWorkFx(work.doc))}
          remixAllowed={publicationPolicy.remixAllowed}
          description={work.description}
        />
      ) : null}

      <div className="mt-6 grid items-start gap-3">
        {(work.description || work.community || publicationSource || work.tags.length > 0 || work.titleId || work.challenge) && (
          <SiteDisclosure icon={BookOpen} title={t("작품 소개", "About this work")}>
            <div className="space-y-3">
              {work.description && (
                <p className="m-0 whitespace-pre-wrap text-pretty text-sm leading-relaxed text-fg-2 [word-break:keep-all]">{work.description}</p>
              )}
              {(work.community || publicationSource) && (
                <CreatorWorkRightsAside community={work.community} source={publicationSource} />
              )}
              {(work.tags.length > 0 || work.titleId || work.challenge) && (
                <div className="flex flex-wrap items-center gap-2">
                  {work.tags.map((tag) => (
                    <Link
                      key={tag}
                      href={showcaseGalleryHref({ tag })}
                      className="inline-flex min-h-11 items-center rounded-full border border-line bg-card px-3 text-xs text-fg-2 transition-colors hover:border-accent/50 hover:text-accent"
                    >
                      #{tag}
                    </Link>
                  ))}
                  {work.titleId && (
                    <Link
                      href={`/title/${encodeURIComponent(work.titleId)}`}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-2 text-xs text-fg-2 transition-colors hover:border-accent/50 hover:text-accent"
                    >
                      <Link2 size={14} className="text-accent" />
                      {t("연관 웹툰 보러 가기", "View linked webtoon")}
                    </Link>
                  )}
                  {work.challenge && (
                    <Link
                      href={showcaseChallengeHref(work.challenge.slug)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent/40 bg-accent-soft/40 px-3 py-2 text-xs text-accent transition-colors hover:bg-accent-soft"
                    >
                      <Trophy size={14} />
                      {work.challenge.title} {t("챌린지 참여작", "challenge entry")}
                    </Link>
                  )}
                </div>
              )}
            </div>
          </SiteDisclosure>
        )}
        {publicationPolicy.commentsAllowed ? (
          <CommentFold id={COMMENTS} title={t("댓글", "Comments")} count={work.comments ?? 0}>
            <WorkComments workId={work.id} anonymous={publicPreview} />
          </CommentFold>
        ) : (
          <p className="m-0 flex min-h-14 items-center gap-3 rounded-2xl border border-line px-4 text-sm font-bold text-fg-2 [word-break:keep-all]">
            <MessageCircle size={17} aria-hidden />
            {t("댓글이 닫혀 있어요", "Comments are closed")}
          </p>
        )}
        {work.remixedChildren && work.remixedChildren.length > 0 && (
          <SiteDisclosure icon={PenTool} title={t("이어 그린 작품", "Remixes of this work")} badge={<span className="numeral tabular-nums text-sm font-bold text-fg-2">{work.remixedChildren.length}</span>}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {work.remixedChildren.map((child) => (
                <Link
                  key={child.id}
                  href={creatorWorkHref(child.id)}
                  className="group flex min-h-11 flex-col overflow-hidden rounded-xl border border-line bg-card/60 transition-colors hover:border-line-strong"
                >
                  <div className="relative aspect-[3/4] overflow-hidden bg-raised/40">
                    <CoverImage
                      src={child.cover}
                      alt={child.title}
                      className="h-full w-full object-cover transition-opacity duration-200 group-hover:opacity-90 motion-reduce:transition-none"
                    />
                  </div>
                  <div className="flex flex-col gap-1 p-2">
                    <h3 className="line-clamp-1 text-xs font-semibold leading-tight text-fg group-hover:text-accent [word-break:keep-all]">
                      {child.title}
                    </h3>
                    <span className="truncate text-xs text-fg-3">by {child.author.name}</span>
                  </div>
                </Link>
              ))}
            </div>
          </SiteDisclosure>
        )}
        {ownerControlsVisible ? (
          <SiteDisclosure icon={Settings2} title="창작자 관리 도구" bodyClassName="space-y-4">
            <Link
              href={buildCreatorPublicReaderPreviewHref(work.id)}
              target="_blank"
              rel="noreferrer"
              className={buttonClass({ size: "sm", variant: "outline", className: "min-h-11 gap-1.5" })}
            >
              <ExternalLink size={14} />
              비로그인 독자 보기
            </Link>
            <WorkCommunityPanel
              work={work}
              onUpdated={(patch) => {
                setWork((current) => (current ? { ...current, ...patch } : current));
                setReloadKey((value) => value + 1);
              }}
            />
            <CreatorCommunityPublicationPanel
              work={work}
              onUpdated={(patch) =>
                setWork((current) => current ? { ...current, ...patch } : current)
              }
            />
            <WorkFxPanel
              work={work}
              onUpdated={(doc, revision) =>
                setWork((current) => current ? { ...current, doc, revision: revision ?? current.revision } : current)
              }
            />
            <Suspense fallback={<div className="skeleton h-10 rounded-xl" aria-hidden />}>
              <StudioMotionExportPanel work={work} />
            </Suspense>
            {/* 개체/레이어 탐색기는 관리 보기에서만 노출한다. */}
            <WorkInspector doc={work.doc} />
          </SiteDisclosure>
        ) : null}
        {!work.isOwner ? (
          <SiteDisclosure id={REPORT} icon={Flag} title={t("작품 신고", "Report")} className={TUCKED_FOLD}>
            <CreatorWorkReportControl workId={work.id} authenticated={Boolean(interactionUserId)} />
          </SiteDisclosure>
        ) : null}
      </div>
      {shareable ? (
        <ShareRequest
          request={shareRequest}
          payload={{ title: shareTitle, text: shareDescription, url: sharePath, imageUrl: shareImage, buttonLabel: t("작품 감상하기", "Read the work") }}
        />
      ) : null}
    </Container>
  );
}
