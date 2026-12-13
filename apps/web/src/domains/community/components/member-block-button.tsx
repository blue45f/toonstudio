import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { getAuthSessionRevision, getAuthUserId } from "@/domains/auth/public/session/auth-session-state";
import { setCommunityMemberBlocked } from "../member-block-visibility";
import { useCommunityVisibilityKey } from "../use-community-visibility";
import { communityStatusText } from "../community-status-i18n";

/** 차단은 서버 저장 후 적용한다. 확인·저장 실패 중에는 글과 입력을 유지한다. */
export function MemberBlockButton({ userId, name }: { readonly userId?: string; readonly name: string }) {
  const visibilityKey = useCommunityVisibilityKey();
  const actorId = getAuthUserId();
  if (!actorId || !userId || actorId === userId) return null;
  return <MemberBlockButtonContent key={`${actorId}:${visibilityKey}:${userId}`} userId={userId} name={name} />;
}

function MemberBlockButtonContent({ userId, name }: { readonly userId: string; readonly name: string }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const confirmationId = useId();
  const active = useRef(false);
  const pending = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  function cancel() {
    if (pending.current) return;
    setConfirming(false);
    setError(false);
    toggle.current?.focus({ preventScroll: true });
  }

  function closeOnEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (!confirming || event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing
        || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || pending.current) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  }

  async function block() {
    if (pending.current) return;
    const revision = getAuthSessionRevision();
    pending.current = true;
    setBusy(true);
    setError(false);
    try {
      await setCommunityMemberBlocked(userId, true);
      if (active.current && revision === getAuthSessionRevision()) setConfirming(false);
    } catch {
      if (active.current && revision === getAuthSessionRevision()) setError(true);
    } finally {
      pending.current = false;
      if (active.current && revision === getAuthSessionRevision()) setBusy(false);
    }
  }

  return (
    <div className="w-full min-w-0 text-sm text-fg [overflow-wrap:anywhere] [word-break:keep-all]">
      <button ref={toggle} type="button" aria-expanded={confirming} aria-controls={confirming ? confirmationId : undefined}
        disabled={busy} onClick={() => { setConfirming((value) => !value); setError(false); }} onKeyDown={closeOnEscape}
        className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 py-2 text-xs font-medium text-fg-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
        {communityStatusText("community.status.block.open", "작성자 차단")}
      </button>
      {confirming && (
        <section id={confirmationId} aria-busy={busy} aria-label={communityStatusText("community.status.block.confirmLabel", "작성자 차단 확인")} className="mt-2 rounded-xl border border-line bg-panel p-3">
          <p className="font-medium text-fg">{communityStatusText("community.status.block.question", { name }, "{name} 님을 차단할까요?")}</p>
          <p className="mt-1 text-xs leading-relaxed text-fg-2">{communityStatusText("community.status.block.explanation", "내 커뮤니티에서 이 회원의 글과 댓글을 숨기고 메시지 수신을 막아요. 메시지 설정에서 해제할 수 있어요.")}</p>
          {error && <p role="alert" className="mt-2 text-sm text-fg">{communityStatusText("community.status.block.failed", "차단을 저장하지 못했어요. 내용을 유지했으니 다시 시도해 주세요.")}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void block()} onKeyDown={closeOnEscape} className="min-h-11 min-w-11 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-on-accent">
              {busy ? communityStatusText("community.status.block.saving", "차단 중…") : communityStatusText("community.status.block.confirm", "차단하기")}
            </button>
            <button type="button" disabled={busy} onClick={cancel} onKeyDown={closeOnEscape} className="min-h-11 min-w-11 rounded-lg border border-line px-3 py-2 text-xs text-fg-2">
              {communityStatusText("community.status.block.cancel", "취소")}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
