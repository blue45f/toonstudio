/** DEV loopback 전용. 첨부 작성·업로드·게시·읽기와 인증 스토어는 제품 코드, HTTP만 명시적 fixture다. */
import { useState } from "react";
import type { FanCafePost } from "@/shared/lib/types";
import { CommunityAttachmentComposer } from "../attachments/CommunityAttachmentComposer";
import { CommunityPostAttachments } from "../attachments/CommunityPostAttachments";
import { useCommunityUploads } from "../attachments/use-community-uploads";
import { useCommunityActorKey } from "../components/community-draft-scope";
import { BoardPostLink } from "../components/BoardPostLink";
import { BoardManuscriptTools } from "../components/BoardManuscriptTools";
import { useFanCafeComposerDraft } from "../components/use-fan-cafe-composer-draft";
import { useFanCafePostSubmission } from "../components/use-fan-cafe-post-submission";
import { actorIdFromSnapshot, actors, recordCreatedPost, switchActor } from "./community-attachments-browser-runtime";
import type { Dispatch, SetStateAction } from "react";

const group = "browser-attachments";
const button = "min-h-11 min-w-11 rounded-lg border border-line px-3 text-sm text-fg disabled:opacity-45";

export function CommunityAttachmentBrowserComposer({ actorKey, setPosts }: { readonly actorKey: string; readonly setPosts: Dispatch<SetStateAction<FanCafePost[]>> }) {
  const userId = actorIdFromSnapshot(actorKey);
  const draft = useFanCafeComposerDraft(userId, "cafe", group, "talk");
  const uploads = useCommunityUploads({ actorKey, slug: group, enabled: Boolean(userId), headers: undefined,
    attachments: draft.attachments, onChange: draft.setAttachments });
  const [error, setError] = useState<string | null>(null);
  const submission = useFanCafePostSubmission({ actorKey, userId, scope: "cafe", targetId: group, targetLabel: "첨부 검증 그룹",
    draft, sort: "recent", setPosts, setError, canApplyList: () => true, matchesFilter: () => true,
    clearSubmittedDraft: draft.clearSubmittedDraft, canSubmitAttachments: uploads.canSubmit,
    onCreated: (post) => recordCreatedPost(post.id), onSaved: () => undefined });
  return <section className="space-y-3 rounded-xl border border-line bg-panel p-4" aria-labelledby="fixture-composer-title" data-testid="attachment-composer">
    <h2 id="fixture-composer-title" className="text-base font-semibold">그룹 게시물 작성</h2>
    {draft.pendingDraft && <div className="space-y-2 rounded-lg bg-accent-soft p-3"><p className="text-sm text-fg">이어서 쓸 원고가 있어요.</p>
      <button type="button" className={button} onClick={draft.applyPendingDraft}>이전 원고 이어쓰기</button></div>}
    <label className="block space-y-1 text-sm text-fg"><span>게시물 제목</span>
      <input value={draft.title} maxLength={80} onChange={(event) => draft.setTitle(event.currentTarget.value)}
        className="min-h-11 w-full min-w-0 rounded-lg border border-line bg-canvas px-3 text-fg" /></label>
    <label className="block space-y-1 text-sm text-fg"><span>게시물 본문</span>
      <textarea value={draft.text} maxLength={1200} onChange={(event) => draft.setText(event.currentTarget.value)}
        className="min-h-32 w-full min-w-0 resize-y rounded-lg border border-line bg-canvas p-3 text-fg" /></label>
    <BoardManuscriptTools text={draft.text} onChange={draft.setText} />
    <CommunityAttachmentComposer files={draft.attachments} uploads={uploads} disabled={submission.isSubmittingPost || Boolean(draft.pendingDraft)} />
    <output aria-label="게시 준비 완료 파일 수" data-testid="ready-attachment-count" className="block text-sm text-fg-2">{draft.attachments.length}</output>
    <button type="button" className={`${button} bg-accent text-on-accent`} disabled={!draft.title.trim() || !draft.text.trim() || uploads.blocked || submission.isSubmittingPost}
      onClick={(event) => { void submission.submit(event.currentTarget); }}>{submission.isSubmittingPost ? "게시 중…" : "그룹에 게시"}</button>
    {error && <p role="alert" className="text-sm text-bad">{error}</p>}
  </section>;
}

export function CommunityAttachmentsBrowserFixture() {
  const actorKey = useCommunityActorKey();
  const userId = actorIdFromSnapshot(actorKey);
  const [posts, setPosts] = useState<FanCafePost[]>([]);
  const [error, setError] = useState<string | null>(null);
  return <main className="mx-auto min-w-0 max-w-3xl space-y-4 p-4 text-fg [word-break:keep-all]" data-testid="community-attachments-fixture">
    <h1 className="text-xl font-semibold">그룹 영상·문서 첨부 화면 검증</h1>
    <p className="text-sm leading-6 text-fg-2">실제 첨부 컴포넌트·제품 CSS·인증 상태를 사용합니다. 계정과 HTTP 응답은 명시적 브라우저 fixture이며 운영 저장소·API 권한 검증을 대체하지 않습니다.</p>
    <nav aria-label="검증 계정 선택" className="flex flex-wrap gap-2">
      {(["a", "b"] as const).map((actor) => <button key={actor} type="button" className={button}
        aria-pressed={userId === actors[actor].id}
        onClick={() => { void switchActor(actor).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "계정 전환 오류")); }}>계정 {actor.toUpperCase()}로 전환</button>)}
    </nav>
    <p data-testid="fixture-actor" className="text-sm text-fg-2">현재 계정: {userId}</p>
    <CommunityAttachmentBrowserComposer key={actorKey} actorKey={actorKey} setPosts={setPosts} />
    <section aria-labelledby="fixture-posts-title" className="space-y-3" data-testid="published-attachments">
      <h2 id="fixture-posts-title" className="font-semibold">게시된 첨부</h2>
      {posts.map((post) => <article key={post.id} className="min-w-0 rounded-xl border border-line bg-panel p-4">
        <h3 className="break-words font-semibold">{post.title}</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm text-fg-2">{post.text}</p>
        {post.author.id === userId && <BoardPostLink postId={post.id} />}
        <CommunityPostAttachments post={post} />
      </article>)}
    </section>
    {error && <p role="alert" className="text-bad">{error}</p>}
  </main>;
}
