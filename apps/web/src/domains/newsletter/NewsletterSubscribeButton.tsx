/**
 * 작가 뉴스레터 구독 토글 — 작가 페이지, 작품 상세, 창작자 공개 프로필에서 사용한다.
 *
 * `authorId`(자체 창작자 계정 id)가 있으면 서버 구독이 정본이고 로컬
 * 항목은 미러다. 서버 호출이 실패하면 로컬 상태를 바꾸지 않는다.
 * `authorId`가 없으면 외부 카탈로그 작가(필명뿐)라 이 기기에만 기록한다 —
 * 필명 매칭으로 계정과 잇지 않는다.
 *
 * 작품 단위 "연재 알림"(`SubscribeButton`)과 별개로, 작가 단위 이메일
 * 뉴스레터 구독을 담당한다. 게스트가 누르면 상태를 바꾸지 않고 로그인
 * 모달을 연다(게스트-퍼스트 정책의 보호 동작 규칙). 구독해도 실발송
 * 릴레이가 닫힌 동안에는 메일이 나가지 않으며, 문구가 이를 숨기지 않는다.
 */

import { Mail, MailCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { findNewsletterSubscription } from "./newsletter-model";
import { useNewsletterHydrated, useNewsletterStore } from "./newsletter-store";
import {
  fetchMyNewsletterSubscriptions,
  subscribeToAuthorNewsletter,
  unsubscribeFromAuthorNewsletter,
} from "./newsletter-subscription-client";

export function NewsletterSubscribeButton({
  authorName,
  authorId,
  className,
}: {
  authorName: string;
  /** 자체 창작자 계정 id. 없으면 로컬 전용 필명 구독이다. */
  authorId?: string | null;
  className?: string;
}) {
  const t = useBilingual("newsletter");
  const actorId = useAuthActorId();
  const hydrated = useNewsletterHydrated();
  const subscriptions = useNewsletterStore((state) => state.subscriptions);
  const toggleSubscribe = useNewsletterStore((state) => state.toggleSubscribe);
  const subscribe = useNewsletterStore((state) => state.subscribe);
  const unsubscribe = useNewsletterStore((state) => state.unsubscribe);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const syncSequence = useRef(0);

  const subscribed = actorId
    ? Boolean(findNewsletterSubscription(subscriptions, actorId, authorName, authorId))
    : false;

  // 서버 구독이 정본이다. 진입 시 내 서버 목록으로 미러를 맞춘다.
  // 조회 실패 시에는 미러를 건드리지 않는다(실패를 해지로 오인하지 않게).
  useEffect(() => {
    if (!authorId || !actorId || !hydrated) return;
    const sequence = ++syncSequence.current;
    let cancelled = false;
    void (async () => {
      try {
        const mine = await fetchMyNewsletterSubscriptions();
        if (cancelled || syncSequence.current !== sequence) return;
        const server = mine.find((sub) => sub.authorId === authorId);
        if (server) {
          subscribe(server.authorDisplayName ?? authorName, actorId, {
            authorId,
            cadence: server.cadence,
          });
        } else {
          unsubscribe(authorName, actorId, authorId);
        }
      } catch {
        // 미러 유지. 토글 시 서버 호출 결과로 다시 확정한다.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authorId, actorId, hydrated, authorName, subscribe, unsubscribe]);

  const handleClick = async () => {
    if (!hydrated || busy) return;
    if (!authorId) {
      const result = toggleSubscribe(authorName, actorId);
      if (result.needsLogin) {
        requestAuthModalOpen({ reason: "protected-action", source: "newsletter-subscribe" });
      }
      return;
    }
    if (!actorId) {
      requestAuthModalOpen({ reason: "protected-action", source: "newsletter-subscribe" });
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      if (subscribed) {
        await unsubscribeFromAuthorNewsletter(authorId);
        unsubscribe(authorName, actorId, authorId);
      } else {
        const server = await subscribeToAuthorNewsletter(authorId);
        subscribe(server.authorDisplayName ?? authorName, actorId, {
          authorId,
          cadence: server.cadence,
        });
      }
    } catch {
      // 서버 실패 시 로컬 미러를 전환하지 않는다.
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  // 복원이 끝나기 전에는 구독 여부·구독자 수를 단정하지 않는다.
  if (!hydrated) {
    return (
      <button
        type="button"
        disabled
        aria-busy="true"
        className={cn(
          "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-card py-2.5 text-sm font-medium text-fg-2",
          className,
        )}
      >
        <Mail size={16} />
        {t("구독 정보를 확인하는 중…", "Checking subscription…")}
      </button>
    );
  }

  return (
    <span className="block">
      <button
        type="button"
        aria-pressed={subscribed}
        aria-busy={busy || undefined}
        disabled={busy}
        onClick={() => void handleClick()}
        className={cn(
          "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium transition-colors duration-150 disabled:opacity-60",
          subscribed
            ? "border-accent/50 bg-accent-soft text-accent"
            : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
          className,
        )}
      >
        {subscribed ? <MailCheck size={16} /> : <Mail size={16} />}
        {authorId
          ? subscribed
            ? t("뉴스레터 구독 중", "Subscribed to newsletter")
            : t("뉴스레터 구독하기", "Subscribe to newsletter")
          : subscribed
            ? t("이 기기에 구독 표시됨", "Marked on this device")
            : t("작가 소식 표시해 두기", "Save author updates")}
        <span className="text-xs font-normal opacity-80">
          {authorId
            ? t("계정에 저장 · 발송 준비 중", "Saved to your account · sending in preparation")
            : t("이 기기에만 저장", "Saved on this device only")}
        </span>
      </button>
      {failed ? (
        <span role="alert" className="mt-1 block text-xs text-fg-2 [word-break:keep-all]">
          {t(
            "서버 구독을 바꾸지 못했어요. 구독 상태는 그대로예요. 잠시 뒤 다시 시도해 주세요.",
            "Could not update the server subscription. Nothing changed; please try again shortly.",
          )}
        </span>
      ) : null}
    </span>
  );
}
