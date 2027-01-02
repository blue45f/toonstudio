/**
 * 뉴스레터 구독 해지 토큰 랜딩(`/newsletter/unsubscribe?token=…`).
 *
 * 메일 클라이언트·보안 스캐너의 GET 프리페치로 해지되지 않도록, 페이지는
 * 토큰을 읽기만 하고 확인 버튼을 눌렀을 때만 서버에 해지를 확정한다.
 * 로그인 없이 토큰만으로 동작한다.
 */

import { MailX } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { Container } from "@/shared/components/section";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { NOINDEX_PRIVATE_ROBOTS } from "@/shared/lib/seo-route-policy";
import Link from "@/shared/navigation/router-link";
import { useDocumentTitle, useMetaRobots } from "@/shared/seo/use-document-title";

import { unsubscribeNewsletterByToken } from "./newsletter-subscription-client";

type Phase = "confirm" | "busy" | "done" | "already" | "failed";

export function NewsletterUnsubscribePage() {
  const t = useBilingual("newsletter");
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const [phase, setPhase] = useState<Phase>("confirm");
  useDocumentTitle(t("뉴스레터 구독 해지", "Unsubscribe from newsletter"));
  useMetaRobots(NOINDEX_PRIVATE_ROBOTS);

  const handleConfirm = async () => {
    if (!token || phase === "busy") return;
    setPhase("busy");
    try {
      const changed = await unsubscribeNewsletterByToken(token);
      setPhase(changed ? "done" : "already");
    } catch {
      setPhase("failed");
    }
  };

  return (
    <Container size="wide" className="py-10">
      <section className="mx-auto max-w-md rounded-2xl border border-line bg-card p-6">
        <h1 className="flex items-center gap-2 text-lg font-bold text-fg">
          <MailX size={20} aria-hidden />
          {t("뉴스레터 구독 해지", "Unsubscribe from newsletter")}
        </h1>
        {!token ? (
          <p role="alert" className="mt-3 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {t(
              "해지 링크에 토큰이 없어요. 메일의 해지 링크를 다시 확인하거나 구독 관리에서 해지해 주세요.",
              "This link has no token. Check the unsubscribe link in the email, or unsubscribe from subscription settings.",
            )}
          </p>
        ) : phase === "done" ? (
          <p role="status" className="mt-3 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {t("구독을 해지했어요.", "You have been unsubscribed.")}
          </p>
        ) : phase === "already" ? (
          <p role="status" className="mt-3 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {t(
              "이미 해지된 구독이거나 링크가 만료됐어요. 더 받을 메일은 없어요.",
              "This subscription is already cancelled or the link has expired.",
            )}
          </p>
        ) : (
          <>
            <p className="mt-3 text-sm leading-6 text-fg-2 [word-break:keep-all]">
              {t(
                "아래 버튼을 누르면 이 뉴스레터 구독이 해지돼요. 이 페이지를 여는 것만으로는 해지되지 않아요.",
                "Press the button below to unsubscribe. Merely opening this page does not unsubscribe you.",
              )}
            </p>
            {phase === "failed" ? (
              <p role="alert" className="mt-3 text-sm font-medium text-fg [word-break:keep-all]">
                {t(
                  "해지를 처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
                  "Could not process the unsubscribe. Please try again shortly.",
                )}
              </p>
            ) : null}
            <button
              type="button"
              disabled={phase === "busy"}
              aria-busy={phase === "busy" || undefined}
              onClick={() => void handleConfirm()}
              className="mt-4 flex min-h-11 w-full items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {phase === "busy"
                ? t("해지하는 중…", "Unsubscribing…")
                : t("구독 해지 확정", "Confirm unsubscribe")}
            </button>
          </>
        )}
        <Link
          href="/newsletter"
          className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-accent hover:underline"
        >
          {t("내 구독 관리로 가기", "Go to my subscriptions")}
        </Link>
      </section>
    </Container>
  );
}
