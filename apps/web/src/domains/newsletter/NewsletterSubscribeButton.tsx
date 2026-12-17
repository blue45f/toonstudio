/**
 * 작가 뉴스레터 구독 토글 — 작가 페이지와 작품 상세에서 사용한다.
 *
 * 작품 단위 "연재 알림"(`SubscribeButton`)과 별개로, 작가 단위 이메일
 * 뉴스레터 구독을 담당한다. 게스트가 누르면 상태를 바꾸지 않고 로그인
 * 모달을 연다(게스트-퍼스트 정책의 보호 동작 규칙).
 */

import { Mail, MailCheck } from "lucide-react";

import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { useAuthActorId } from "@/domains/auth/public/session/use-auth-actor-id";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { findNewsletterSubscription } from "./newsletter-model";
import { useNewsletterHydrated, useNewsletterStore } from "./newsletter-store";

export function NewsletterSubscribeButton({
  authorName,
  className,
}: {
  authorName: string;
  className?: string;
}) {
  const t = useBilingual("newsletter");
  const actorId = useAuthActorId();
  const hydrated = useNewsletterHydrated();
  const subscriptions = useNewsletterStore((state) => state.subscriptions);
  const toggleSubscribe = useNewsletterStore((state) => state.toggleSubscribe);

  const subscribed = actorId
    ? Boolean(findNewsletterSubscription(subscriptions, actorId, authorName))
    : false;

  const handleClick = () => {
    if (!hydrated) return;
    const result = toggleSubscribe(authorName, actorId);
    if (result.needsLogin) {
      requestAuthModalOpen({ reason: "protected-action", source: "newsletter-subscribe" });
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
    <button
      type="button"
      aria-pressed={subscribed}
      onClick={handleClick}
      className={cn(
        "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border py-2.5 text-sm font-medium transition-colors duration-150",
        subscribed
          ? "border-accent/50 bg-accent-soft text-accent"
          : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg",
        className,
      )}
    >
      {subscribed ? <MailCheck size={16} /> : <Mail size={16} />}
      {subscribed
        ? t("이 기기에 구독 표시됨", "Marked on this device")
        : t("작가 소식 표시해 두기", "Save author updates")}
      <span className="text-xs font-normal opacity-80">
        {t("이 기기에만 저장", "Saved on this device only")}
      </span>
    </button>
  );
}
