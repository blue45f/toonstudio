import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import { communityStatusText } from "./community-status-i18n";
import {
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import { ArrowLeft, Check, Link2, MessageCircle, Trash2 } from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import type { FanCafePost } from "@/shared/lib/types";

import { FanPostImages, FanPostReplySection } from "./components/fan-cafe-panel";
import { CommunityPostAttachments } from "./attachments/CommunityPostAttachments";
import { KIND_LABEL } from "./components/fan-cafe-utils";
import { PostLikeButton } from "./components/post-like-button";
import { PostReportForm } from "./components/post-report-form";
import { MemberBlockButton } from "./components/member-block-button";
import { Container } from "@/shared/components/section";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { COMMUNITY_SCOPE_LABEL, getCommunityScopeTargetLink } from "@/shared/lib/community-ui";
import {
  canShareCommunityPost,
  compactPublicShareDescription,
} from "@/shared/lib/public-share-policy";
import { useApp } from "@/shared/lib/store";
import { relativeDate } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import {
  useDocumentTitle,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import { api } from "@/platform/api";
import { useCommunityResource } from "./use-community-resource";

// 토론 스레드 상세 — 목록 카드에서 진입하는 분할 라우트(/community/post/:id).
// 글 전문 + 첨부 + 답글 트리를 한 화면에 모으고, 보드(작품/작가/펜카페/카페)로 돌아가는 길을 연다.
const SharePageButton = lazy(async () => {
  const module = await import("@/shared/components/share-page-button");
  return { default: module.SharePageButton };
});

export function CommunityPostPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const userId = useApp((s) => s.userId);
  const sessionToken = useApp((s) => s.sessionToken);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [replyCount, setReplyCount] = useState<number | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  const { data: post, loading, error, notFound, reload } = useCommunityResource<FanCafePost>(
    id ? `/api/community/posts/${encodeURIComponent(id)}` : null,
    communityStatusText("community.status.post.loadFailed", "토론 글을 불러오지 못했어요.")
  );

  const shareable = post ? canShareCommunityPost(post) : false;
  const sharePath = id ? `/community/post/${encodeURIComponent(id)}` : "/community";
  const shareDescription = compactPublicShareDescription(
    shareable && post ? `${post.targetLabel} · ${post.text}` : null,
    translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "웹툰 작품과 작가를 주제로 나누는 커뮤니티 토론이에요."),
  );
  const publicMetaTitle = shareable && post ? post.title : translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "커뮤니티 토론");
  const publicMetaDescription = shareable
    ? shareDescription
    : translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "웹툰 작품과 작가를 주제로 이야기를 나누는 커뮤니티예요.");

  useDocumentTitle(post ? post.title : notFound ? communityStatusText("community.status.post.notFoundTitle", "토론 글을 찾을 수 없어요") : translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "커뮤니티 토론"));
  useMetaDescription(post ? publicMetaDescription : null);
  usePageSocialMeta({
    canonicalPath: sharePath,
    title: publicMetaTitle,
    description: publicMetaDescription,
    type: "article",
  });

  if (loading) {
    return (
      <Container size="default" className="py-10">
        {/* 글 상세 실루엣 — 이동 경로·머리말·이미지 무대·본문 줄의 골격을 미리 보여준다. */}
        <div aria-hidden="true">
          <div className="skeleton h-4 w-44 rounded-md" />
          <div className="mt-6 rounded-3xl border border-line bg-card p-5 sm:p-7">
            <div className="flex items-start gap-3">
              <div className="skeleton size-11 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1">
                <div className="skeleton h-4 w-28 rounded-md" />
                <div className="skeleton mt-2 h-6 w-3/5 rounded-md" />
                <div className="skeleton mt-1.5 h-3 w-16 rounded-md" />
              </div>
            </div>
            <div className="skeleton mt-5 aspect-[16/10] w-full rounded-xl" />
            <div className="skeleton mt-5 h-3.5 w-full rounded-md" />
            <div className="skeleton mt-1.5 h-3.5 w-5/6 rounded-md" />
            <div className="skeleton mt-1.5 h-3.5 w-4/6 rounded-md" />
          </div>
        </div>
      </Container>
    );
  }

  if (notFound || (!post && !error)) {
    return (
      <Container size="default" className="py-16">
        <div className="rounded-2xl border border-dashed border-line bg-panel/35 px-6 py-12 text-center">
          <MessageCircle className="mx-auto mb-3 text-fg-3" size={22} />
          <p className="text-xs font-medium text-accent">{translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "커뮤니티 대화")}</p>
          <h1 className="mt-1.5 text-xl font-semibold text-fg">{translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "토론 글을 찾을 수 없어요")}</h1>
          <p className="mt-2 text-sm text-fg-3">{translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "삭제됐거나 비공개 처리된 글일 수 있어요.")}</p>
          <Link
            href="/community"
            className="mt-6 inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent"
          >
            <ArrowLeft size={15} />
            {translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "커뮤니티로 돌아가기")}</Link>
        </div>
      </Container>
    );
  }

  if (error || !post) {
    return (
      <Container size="default" className="py-16">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel/50 px-5 py-4">
          <p className="text-sm font-medium text-fg">{error ?? translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "토론 글을 불러오지 못했어요.")}</p>
          <button
            type="button"
            onClick={reload}
            className="min-h-11 rounded-lg border border-line bg-raised px-3.5 py-2 text-xs font-medium text-fg hover:border-accent/50"
          >
            {translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "다시 시도")}</button>
        </div>
      </Container>
    );
  }

  const boardHref = getCommunityScopeTargetLink(post.scope, post.targetId, post.targetLabel);
  const isOwner = Boolean(userId) && post.author.id === userId;
  const displayReplyCount = replyCount ?? post.replyCount;

  async function confirmDeletePost() {
    if (!userId || deleting || !post) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.delete(`/community/posts/${encodeURIComponent(post.id)}`, {
        headers: sessionToken ? { "x-user-id": sessionToken } : undefined,
      });
      setDeleteConfirmOpen(false);
      navigate(boardHref, { replace: true });
    } catch {
      setDeleteError(communityStatusText("community.status.post.deleteFailed", "글을 삭제하지 못했어요."));
      setDeleting(false);
      setDeleteConfirmOpen(false);
    }
  }

  async function handleCopyPostLink() {
    if (!shareable) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${sharePath}`);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1800);
    } catch {
      setLinkCopied(false);
    }
  }

  function jumpToReplies() {
    const target = document.getElementById("community-post-replies");
    target?.scrollIntoView?.({ behavior: preferredScrollBehavior(), block: "start" });
  }

  return (
    <Container size="default" className="py-8 lg:py-10">
      <nav aria-label={translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "이동 경로")} className="mb-5 flex flex-wrap items-center gap-2 text-xs text-fg-3">
        <Link href="/community" className="inline-flex min-h-11 items-center transition-colors hover:text-fg">
          {translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "커뮤니티")}</Link>
        <span aria-hidden>/</span>
        <Link href={boardHref} className="inline-flex min-h-11 items-center gap-1 transition-colors hover:text-fg">
          {COMMUNITY_SCOPE_LABEL[post.scope]} · {post.targetLabel}
        </Link>
      </nav>

      <article className="rounded-3xl border border-line bg-card p-5 sm:p-7">
        <header className="flex flex-wrap items-start gap-3">
          <span
            className="grid size-11 shrink-0 place-items-center rounded-full text-sm font-bold text-[oklch(0.97_0.012_85)] ring-1 ring-[oklch(0.95_0.01_85/0.14)]"
            style={{ background: `linear-gradient(140deg, ${post.author.avatar}, oklch(0.26 0.04 60))` }}
          >
            {post.author.name.charAt(0)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md border border-accent/35 bg-accent-soft px-1.5 py-0.5 text-xs font-semibold text-accent">
                {KIND_LABEL[post.kind]}
              </span>
              <span className="text-xs text-fg-3">
                {COMMUNITY_SCOPE_LABEL[post.scope]} · {post.targetLabel}
              </span>
              <span className="text-xs text-fg-3">{relativeDate(post.createdAt)}</span>
            </div>
            <h1 className="mt-1.5 [overflow-wrap:anywhere] text-xl font-bold leading-snug text-fg sm:text-2xl">
              {post.title}
            </h1>
            <p className="mt-1 text-xs text-fg-3">{post.author.name}</p>
          </div>
          {(shareable || isOwner) && (
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              {shareable && (
                <>
                  <Suspense fallback={null}>
                    <SharePageButton
                      path={sharePath}
                      text={post.title}
                      description={shareDescription}
                      label={translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "글 공유")}
                      actionLabel={translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "토론 보기")}
                      className="rounded-lg px-2.5"
                    />
                  </Suspense>
                  <button
                    type="button"
                    data-testid="community-post-copy-link"
                    onClick={() => void handleCopyPostLink()}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-fg-2 transition-colors hover:border-accent/45 hover:text-fg"
                  >
                    {linkCopied ? <Check size={13} aria-hidden /> : <Link2 size={13} aria-hidden />}
                    {linkCopied
                      ? translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "주소 복사됨")
                      : translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "글 주소 복사")}
                  </button>
                </>
              )}
              {isOwner && (
                <button
                  type="button"
                  onClick={() => setDeleteConfirmOpen(true)}
                  disabled={deleting}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-fg-3 transition-colors hover:border-bad/45 hover:text-bad disabled:opacity-45"
                >
                  <Trash2 size={13} />
                  {deleting ? translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "삭제 중...") : translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "글 삭제")}
                </button>
              )}
            </div>
          )}
        </header>

        <MemberBlockButton userId={post.author.id} name={post.author.name} />

        {/* 첨부 이미지가 본체인 글(팬아트·코스프레)은 아트가 본문보다 먼저 닿게 한다. */}
        <FanPostImages title={post.title} images={post.images} />
        <CommunityPostAttachments post={post} />
        <p className="mt-5 whitespace-pre-wrap break-words text-[0.95rem] leading-relaxed text-fg-2">{post.text}</p>
        {post.tags.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {post.tags.map((tag) => (
              <Link
                key={tag}
                href={`/search?q=${encodeURIComponent(tag)}`}
                data-testid={`community-post-tag-${tag}`}
                className="inline-flex min-h-11 items-center rounded-md border border-line bg-raised/70 px-2.5 py-1 text-xs text-fg-2 transition-colors hover:border-accent/45 hover:text-accent"
              >
                #{tag}
              </Link>
            ))}
          </div>
        )}
        {deleteError && <p role="alert" className="mt-3 text-xs text-bad">{deleteError}</p>}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          <PostLikeButton
            key={post.id}
            postId={post.id}
            userId={userId}
            sessionToken={sessionToken}
            initialLiked={post.viewerLiked ?? false}
            initialCount={post.likeCount ?? 0}
          />
          <button
            type="button"
            data-testid="community-post-jump-replies"
            onClick={jumpToReplies}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-raised/50 px-3 py-1.5 text-xs font-medium text-fg-2 transition-colors hover:border-accent/45 hover:text-fg"
          >
            <MessageCircle size={14} aria-hidden />
            {translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "댓글 바로가기")} ({displayReplyCount})
          </button>
        </div>
      </article>

      <SurfaceTelemetryAudioHud
        testId="community-post-telemetry-hud"
        audioButtonTestId="community-post-audio-btn"
        className="mt-4"
        title={translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "토론 스레드 반응·첨부 분포")}
        summaryBadge={`${displayReplyCount}`}
        segments={[
          { id: "likes", label: translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "공감 수"), value: post.likeCount ?? 0, tone: "good" },
          { id: "replies", label: translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "답글 수"), value: displayReplyCount, tone: "accent" },
          { id: "assets", label: translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "이미지·태그"), value: (post.images?.length ?? 0) + (post.tags?.length ?? 0), tone: "cool" },
        ]}
      />

      {userId && <PostReportForm postId={post.id} sessionToken={sessionToken} />}

      <section id="community-post-replies" className="mt-6" aria-label={translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "댓글")}>
        <h2 className="mb-3 inline-flex items-center gap-2 text-sm font-semibold text-fg">
          <MessageCircle size={15} className="text-accent" />
          {translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "댓글 ")}{displayReplyCount}
        </h2>
        <FanPostReplySection
          key={post.id}
          postId={post.id}
          initialReplies={post.replies}
          onCountChange={setReplyCount}
        />
      </section>

      {/* 본문과 댓글을 다 읽은 자리에서도 상단까지 되돌아가지 않고 보드로 나갈 수 있게 한다. */}
      <div className="mt-8 border-t border-line pt-5">
        <Link
          href={boardHref}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-fg-2 transition-colors hover:text-fg"
        >
          <ArrowLeft size={15} aria-hidden />
          {COMMUNITY_SCOPE_LABEL[post.scope]} · {post.targetLabel}
        </Link>
      </div>

      <DeletePostConfirmDialog
        open={deleteConfirmOpen}
        busy={deleting}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => void confirmDeletePost()}
      />
    </Container>
  );
}

function DeletePostConfirmDialog({
  open,
  busy,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancelRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => !el.hasAttribute("disabled"));
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "취소")}
        onClick={onCancel}
        className="absolute inset-0 cursor-default bg-canvas/80"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        data-testid="community-post-delete-dialog"
        aria-labelledby="community-post-delete-title"
        aria-describedby="community-post-delete-desc"
        className="relative w-full max-w-md rounded-2xl border border-bad/30 bg-panel p-6 shadow-2xl"
      >
        <span className="grid size-11 place-items-center rounded-2xl bg-bad/10 text-bad">
          <Trash2 size={20} aria-hidden />
        </span>
        <h2 id="community-post-delete-title" className="mt-4 text-lg font-bold text-fg">
          {translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "이 글을 삭제할까요?")}
        </h2>
        <p id="community-post-delete-desc" className="mt-2 text-sm leading-6 text-fg-2">
          {translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "삭제하면 답글도 함께 사라지며 되돌릴 수 없어요.")}
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised disabled:opacity-50"
          >
            {translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "취소")}
          </button>
          <button
            type="button"
            data-testid="community-post-confirm-delete"
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-bad px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Trash2 size={15} aria-hidden />
            {busy
              ? translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "삭제 중...")
              : translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", "삭제하기")}
          </button>
        </div>
      </div>
    </div>
  );
}
