import { communityStatusText } from "./community-status-i18n";
import {
  translateCurrentStaticSourceText,
} from "@/shared/lib/i18n-bilingual-copy";
import { ArrowLeft, Flag, Home, Link2, MessageCircle, Trash2, UserX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import type { FanCafePost } from "@/shared/lib/types";

import { FanPostImages, FanPostReplySection } from "./components/fan-cafe-panel";
import { CommunityPostAttachments } from "./attachments/CommunityPostAttachments";
import { KIND_LABEL, KIND_SCENE } from "./components/fan-cafe-utils";
import { PostLikeButton } from "./components/post-like-button";
import { PostReportForm } from "./components/post-report-form";
import { MemberBlockButton } from "./components/member-block-button";
import { CommentFold } from "./public/CommentFold";
import { openFold, splitOpening } from "./public/open-fold";
import { PostStage } from "./public/PostStage";
import { SceneEmpty } from "./public/SceneEmpty";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { ScenePanel } from "@/shared/components/scene/ScenePanel";
import { openTuckedFold, TUCKED_FOLD } from "@/shared/components/scene/tucked-fold";
import { Container } from "@/shared/components/section";
import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";
import { COMMUNITY_SCOPE_LABEL, getCommunityScopeTargetLink } from "@/shared/lib/community-ui";
import {
  canShareCommunityPost,
  compactPublicShareDescription,
} from "@/shared/lib/public-share-policy";
import { isAllowedImageDataUrl } from "@/shared/lib/image-attach";
import { useApp } from "@/shared/lib/store";
import { toast } from "@/shared/lib/toast-store";
import { relativeDate } from "@/shared/lib/utils";
import Link from "@/shared/navigation/router-link";
import {
  useDocumentTitle,
  useMetaDescription,
  usePageSocialMeta,
} from "@/shared/seo/use-document-title";
import { api } from "@/platform/api";
import { useCommunityResource } from "./use-community-resource";

const tx = (text: string) => translateCurrentStaticSourceText("domains.community.CommunityPostPage", "ko", text);
const REPLIES = "community-post-replies";
const BLOCK_FOLD = "community-post-block";
const REPORT_FOLD = "community-post-report";

// 글 하나(/community/post/:id). 그림이나 첫 문장이 먼저 보이고, 할 일은 답하기 하나다.
export function CommunityPostPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const userId = useApp((s) => s.userId);
  const sessionToken = useApp((s) => s.sessionToken);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [replyCount, setReplyCount] = useState<number | null>(null);

  const { data: post, loading, error, notFound, reload } = useCommunityResource<FanCafePost>(
    id ? `/api/community/posts/${encodeURIComponent(id)}` : null,
    communityStatusText("community.status.post.loadFailed", "토론 글을 불러오지 못했어요.")
  );

  const shareable = post ? canShareCommunityPost(post) : false;
  const sharePath = id ? `/community/post/${encodeURIComponent(id)}` : "/community";
  const shareDescription = compactPublicShareDescription(
    shareable && post ? `${post.targetLabel} · ${post.text}` : null,
    tx("웹툰 작품과 작가를 주제로 나누는 커뮤니티 토론이에요."),
  );
  const publicMetaTitle = shareable && post ? post.title : tx("커뮤니티 토론");
  const publicMetaDescription = shareable
    ? shareDescription
    : tx("웹툰 작품과 작가를 주제로 이야기를 나누는 커뮤니티예요.");

  useDocumentTitle(post ? post.title : notFound ? communityStatusText("community.status.post.notFoundTitle", "토론 글을 찾을 수 없어요") : tx("커뮤니티 토론"));
  useMetaDescription(post ? publicMetaDescription : null);
  usePageSocialMeta({
    canonicalPath: sharePath,
    title: publicMetaTitle,
    description: publicMetaDescription,
    type: "article",
  });

  if (loading) {
    return (
      <Container size="wide" className="py-6 lg:py-10">
        <div aria-hidden="true" className="post-stage" data-kind="picture">
          <div className="skeleton h-[46svh] w-full rounded-2xl" />
          <div className="space-y-4 pt-3">
            <div className="skeleton h-9 w-4/5 rounded-md" />
            <div className="skeleton h-4 w-2/5 rounded-md" />
            <div className="skeleton h-14 w-full max-w-72 rounded-full" />
          </div>
        </div>
      </Container>
    );
  }

  if (notFound || (!post && !error)) {
    return (
      <Container size="default" className="py-10">
        <h1 className="sr-only">{tx("커뮤니티")}</h1>
        <SceneEmpty scene="lost" text={tx("토론 글을 찾을 수 없어요")} action={{ label: tx("커뮤니티로 돌아가기"), to: "/community", icon: ArrowLeft }} />
      </Container>
    );
  }

  if (error || !post) {
    return (
      <Container size="default" className="py-10">
        <h1 className="sr-only">{tx("커뮤니티")}</h1>
        <SceneEmpty scene="lost" role="alert" text={error ?? tx("토론 글을 불러오지 못했어요.")} action={{ label: tx("다시 시도"), onSelect: reload }} />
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
      toast(tx("주소를 복사했어요."), { tone: "success" });
    } catch {
      toast(tx("주소를 복사하지 못했어요."), { tone: "error" });
    }
  }

  const boardLabel = `${COMMUNITY_SCOPE_LABEL[post.scope]} · ${post.targetLabel}`;
  const images = (post.images ?? []).filter(isAllowedImageDataUrl);
  const { opening, rest } = images.length > 0 ? { opening: "", rest: post.text } : splitOpening(post.text);
  const more: MoreItem[] = [
    ...(shareable ? [{ label: tx("글 주소 복사"), icon: Link2, onSelect: () => void handleCopyPostLink() }] : []),
    { label: tx("커뮤니티 홈"), icon: Home, to: "/community" },
    ...(userId && !isOwner ? [{ label: tx("작성자 차단"), icon: UserX, opensPanel: true, onSelect: () => openTuckedFold(BLOCK_FOLD) }] : []),
    ...(userId ? [{ label: tx("글 신고"), icon: Flag, opensPanel: true, onSelect: () => openTuckedFold(REPORT_FOLD) }] : []),
    ...(isOwner ? [{ label: deleting ? tx("삭제 중...") : tx("글 삭제"), icon: Trash2, danger: true, disabled: deleting, opensPanel: true, onSelect: () => setDeleteConfirmOpen(true) }] : []),
  ];

  return (
    <Container size="wide" className="py-5 lg:py-10">
      <article>
        <PostStage
          back={{ to: boardHref, label: boardLabel }}
          pictureKind={images.length > 0 || !opening ? "picture" : "words"}
          picture={images.length > 0 ? (
            <img src={images[0]} alt={`${post.title} ${tx("첨부 이미지")} 1`} data-fit="whole" decoding="async" />
          ) : opening ? (
            <>
              <p className="post-stage__words">{opening}</p>
              <ScenePanel scene={KIND_SCENE[post.kind]} ratio="fill" decorative className="post-stage__stamp" />
            </>
          ) : (
            <ScenePanel scene={KIND_SCENE[post.kind]} ratio="fill" decorative />
          )}
          title={post.title}
          byline={<>
            <span className="font-semibold text-fg">{post.author.name}</span>
            <span>{KIND_LABEL[post.kind]}</span>
            <span>{relativeDate(post.createdAt)}</span>
          </>}
          action={{ label: tx("답하기"), icon: MessageCircle, onSelect: () => openFold(REPLIES) }}
          aside={
            <PostLikeButton
              key={post.id}
              postId={post.id}
              userId={userId}
              sessionToken={sessionToken}
              initialLiked={post.viewerLiked ?? false}
              initialCount={post.likeCount ?? 0}
            />
          }
          moreLabel={tx("더보기")}
          more={more}
          share={shareable ? { label: tx("글 공유"), payload: { title: post.title, text: shareDescription, url: sharePath, buttonLabel: tx("토론 보기") } } : undefined}
        >
          {rest ? <p className="m-0 max-w-[62ch] whitespace-pre-wrap break-words text-base leading-relaxed text-fg-2">{rest}</p> : null}
          <CommunityPostAttachments post={post} />
          {deleteError && <p role="alert" className="m-0 text-sm text-bad">{deleteError}</p>}
        </PostStage>
        {images.length > 1 ? <FanPostImages title={post.title} images={images.slice(1)} firstNumber={2} /> : null}
      </article>

      {post.tags.length > 0 ? (
        <PageExtra>
          <div className="flex flex-wrap gap-1.5">
            {post.tags.map((tag) => (
              <Link
                key={tag}
                href={`/search?q=${encodeURIComponent(tag)}`}
                data-testid={`community-post-tag-${tag}`}
                className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-fg-2 underline-offset-4 hover:text-fg hover:underline"
              >
                #{tag}
              </Link>
            ))}
          </div>
        </PageExtra>
      ) : null}
      <SurfaceTelemetryAudioHud
        testId="community-post-telemetry-hud"
        audioButtonTestId="community-post-audio-btn"
        title={tx("토론 스레드 반응·첨부 분포")}
        summaryBadge={`${displayReplyCount}`}
        segments={[
          { id: "likes", label: tx("공감 수"), value: post.likeCount ?? 0, tone: "good" },
          { id: "replies", label: tx("답글 수"), value: displayReplyCount, tone: "accent" },
          { id: "assets", label: tx("이미지·태그"), value: (post.images?.length ?? 0) + (post.tags?.length ?? 0), tone: "cool" },
        ]}
      />

      <div className="mt-6 grid gap-3">
        <CommentFold id={REPLIES} title={tx("댓글")} count={displayReplyCount}>
          <FanPostReplySection
            key={post.id}
            postId={post.id}
            initialReplies={post.replies}
            onCountChange={setReplyCount}
          />
        </CommentFold>
        {userId && !isOwner ? (
          <details id={BLOCK_FOLD} className={`rounded-2xl border border-line bg-panel/60 px-4 pb-4 ${TUCKED_FOLD}`}>
            <summary className="flex min-h-14 cursor-pointer items-center text-sm font-bold text-fg">{post.author.name}</summary>
            <MemberBlockButton userId={post.author.id} name={post.author.name} />
          </details>
        ) : null}
        {userId ? <PostReportForm id={REPORT_FOLD} postId={post.id} sessionToken={sessionToken} /> : null}
      </div>

      {/* 댓글까지 읽은 자리에서도 온 곳으로 바로 돌아간다. */}
      <Link href={boardHref} className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-fg-2 hover:text-fg">
        <ArrowLeft size={15} aria-hidden />
        {boardLabel}
      </Link>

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
        aria-label={tx("취소")}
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
          {tx("이 글을 삭제할까요?")}
        </h2>
        <p id="community-post-delete-desc" className="mt-2 text-sm leading-6 text-fg-2">
          {tx("삭제하면 답글도 함께 사라지며 되돌릴 수 없어요.")}
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-semibold text-fg-2 transition-colors hover:bg-raised disabled:opacity-50"
          >
            {tx("취소")}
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
              ? tx("삭제 중...")
              : tx("삭제하기")}
          </button>
        </div>
      </div>
    </div>
  );
}
