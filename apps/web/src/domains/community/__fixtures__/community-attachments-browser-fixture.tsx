/** DEV loopback 전용. 첨부 작성·업로드·게시·읽기와 인증 스토어는 제품 코드, HTTP만 명시적 fixture다. */
import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { FanCafePost } from "@/shared/lib/types";
import { getAuthUserId, persistSession } from "@/domains/auth/public/session/auth-session-state";
import { useApp } from "@/shared/lib/store";
import { useI18n } from "@/shared/lib/i18n-core";
import { useTheme } from "@/shared/lib/theme";
import { CommunityAttachmentComposer } from "../attachments/CommunityAttachmentComposer";
import { CommunityPostAttachments } from "../attachments/CommunityPostAttachments";
import { useCommunityUploads } from "../attachments/use-community-uploads";
import { useCommunityActorKey } from "../components/community-draft-scope";
import { useFanCafeComposerDraft } from "../components/use-fan-cafe-composer-draft";
import { useFanCafePostSubmission } from "../components/use-fan-cafe-post-submission";
import type { Dispatch, SetStateAction } from "react";

import "@/app/styles/globals.css";
import "@/app/styles/design-themes.css";
import "@/app/styles/unified-theme-contract.css";

const actors = { a: { id: "attachment-browser-a", name: "검증 회원 A" }, b: { id: "attachment-browser-b", name: "검증 회원 B" } } as const;
const group = "browser-attachments";
const button = "min-h-11 min-w-11 rounded-lg border border-line px-3 text-sm text-fg disabled:opacity-45";
const receipts: { readonly actorId: string | null; readonly postId: string }[] = [];

async function switchActor(actor: "a" | "b"): Promise<void> {
  const response = await fetch("/__community-attachments-fixture/session", {
    method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actor }),
  });
  if (!response.ok) throw new Error("검증 계정을 전환하지 못했어요.");
  persistSession({ user: { ...actors[actor], role: "user" }, token: null });
  useApp.getState().setSessionIdentity(actors[actor].id, null);
}
declare global {
  interface Window {
    communityAttachmentsBrowserFixture?: {
      readonly switchActor: typeof switchActor;
      readonly receipts: () => readonly { readonly actorId: string | null; readonly postId: string }[];
    };
  }
}

function Composer({ actorKey, setPosts }: { readonly actorKey: string; readonly setPosts: Dispatch<SetStateAction<FanCafePost[]>> }) {
  const userId = getAuthUserId();
  const draft = useFanCafeComposerDraft(userId, "cafe", group, "talk");
  const uploads = useCommunityUploads({ actorKey, slug: group, enabled: Boolean(userId), headers: undefined,
    attachments: draft.attachments, onChange: draft.setAttachments });
  const [error, setError] = useState<string | null>(null);
  const submission = useFanCafePostSubmission({ actorKey, userId, scope: "cafe", targetId: group, targetLabel: "첨부 검증 그룹",
    draft, sort: "recent", setPosts, setError, canApplyList: () => true, matchesFilter: () => true,
    clearSubmittedDraft: draft.clearSubmittedDraft, canSubmitAttachments: uploads.canSubmit,
    onCreated: (post) => receipts.push({ actorId: getAuthUserId(), postId: post.id }), onSaved: () => undefined });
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
    <CommunityAttachmentComposer files={draft.attachments} uploads={uploads} disabled={submission.isSubmittingPost || Boolean(draft.pendingDraft)} />
    <output aria-label="게시 준비 완료 파일 수" data-testid="ready-attachment-count" className="block text-sm text-fg-2">{draft.attachments.length}</output>
    <button type="button" className={`${button} bg-accent text-on-accent`} disabled={!draft.title.trim() || !draft.text.trim() || uploads.blocked || submission.isSubmittingPost}
      onClick={(event) => { void submission.submit(event.currentTarget); }}>{submission.isSubmittingPost ? "게시 중…" : "그룹에 게시"}</button>
    {error && <p role="alert" className="text-sm text-bad">{error}</p>}
  </section>;
}

function Fixture() {
  const actorKey = useCommunityActorKey();
  const [posts, setPosts] = useState<FanCafePost[]>([]);
  const [error, setError] = useState<string | null>(null);
  return <main className="mx-auto min-w-0 max-w-3xl space-y-4 p-4 text-fg [word-break:keep-all]" data-testid="community-attachments-fixture">
    <h1 className="text-xl font-semibold">그룹 영상·문서 첨부 화면 검증</h1>
    <p className="text-sm leading-6 text-fg-2">실제 첨부 컴포넌트·제품 CSS·인증 상태를 사용합니다. 계정과 HTTP 응답은 명시적 브라우저 fixture이며 운영 저장소·API 권한 검증을 대체하지 않습니다.</p>
    <nav aria-label="검증 계정 선택" className="flex flex-wrap gap-2">
      {(["a", "b"] as const).map((actor) => <button key={actor} type="button" className={button}
        aria-pressed={getAuthUserId() === actors[actor].id}
        onClick={() => { void switchActor(actor).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "계정 전환 오류")); }}>계정 {actor.toUpperCase()}로 전환</button>)}
    </nav>
    <p data-testid="fixture-actor" className="text-sm text-fg-2">현재 계정: {getAuthUserId()}</p>
    <Composer key={actorKey} actorKey={actorKey} setPosts={setPosts} />
    <section aria-labelledby="fixture-posts-title" className="space-y-3" data-testid="published-attachments">
      <h2 id="fixture-posts-title" className="font-semibold">게시된 첨부</h2>
      {posts.map((post) => <article key={post.id} className="min-w-0 rounded-xl border border-line bg-panel p-4">
        <h3 className="break-words font-semibold">{post.title}</h3><p className="mt-2 whitespace-pre-wrap break-words text-sm text-fg-2">{post.text}</p>
        <CommunityPostAttachments post={post} />
      </article>)}
    </section>
    {error && <p role="alert" className="text-bad">{error}</p>}
  </main>;
}

if (!import.meta.env.DEV || !["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)
  || location.pathname !== "/__community-attachments-browser") throw new Error("첨부 fixture는 로컬 DEV 검증에서만 실행할 수 있어요.");
const requestedTheme = new URLSearchParams(location.search).get("theme");
if (requestedTheme !== "light" && requestedTheme !== "dark" && requestedTheme !== "contrast") throw new Error("검증할 테마가 필요해요.");
useI18n.getState().setLang("ko"); useTheme.getState().setPreference(requestedTheme);
await switchActor("a");
window.communityAttachmentsBrowserFixture = { switchActor, receipts: () => receipts.map((value) => ({ ...value })) };
const root = document.getElementById("root");
if (!root) throw new Error("첨부 fixture의 루트가 없어요.");
createRoot(root).render(<Fixture />);
