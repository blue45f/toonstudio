import { LoaderCircle, MailPlus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { isListedMarketSeller, marketSellerMessageEligibility, marketSellerMessageHref, type MarketSellerResource } from "../models/market-seller-message";
import { getAuthUserId, useSession } from "@/domains/auth/public/session/auth-session-store";
import { requestAuthModalOpen } from "@/domains/auth/public/session/auth-modal-intent";
import { getCreatorMarketplaceResourceIdentity } from "@/platform/creator-marketplace-client";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

function SellerMessageAction({ record, viewerId }: {
  readonly record: MarketSellerResource;
  readonly viewerId: string | null;
}) {
  const bt = useBilingual("MarketSellerMessageButton");
  const navigate = useNavigate();
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => () => { request.current?.abort(); }, []);

  async function openDraft() {
    if (!viewerId) {
      requestAuthModalOpen({ reason: "protected-action", source: "market-seller-message", mode: "login" });
      return;
    }
    if (getAuthUserId() !== viewerId || busy) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const active = () => request.current === controller && !controller.signal.aborted && getAuthUserId() === viewerId;
    setBusy(true);
    setFailed(false);
    try {
      const identity = await getCreatorMarketplaceResourceIdentity(record.id, controller.signal);
      if (!active()) return;
      if (!isListedMarketSeller(record, identity)) { setFailed(true); return; }
      const { getCreatorProfile } = await import("@/platform/creator-client");
      if (!active()) return;
      const profile = await getCreatorProfile(identity.publisherId, controller.signal);
      if (!active()) return;
      const href = marketSellerMessageHref(record, identity, profile, viewerId);
      if (href) navigate(href);
      else setFailed(true);
    } catch {
      if (active()) setFailed(true);
    } finally {
      if (active()) setBusy(false);
    }
  }

  return (
    <div className="space-y-2 [word-break:keep-all]">
      <button type="button" disabled={busy} onClick={() => { void openDraft(); }} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-11 w-full gap-1.5 whitespace-normal [word-break:keep-all]" })}>
        {busy ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <MailPlus className="size-4" aria-hidden="true" />}
        {busy ? bt("판매자 계정 확인 중…", "Checking the seller account…") : failed ? bt("문의할 판매자 다시 확인", "Check the seller again") : bt("판매자 비공개 문의 초안", "Draft a private seller inquiry")}
      </button>
      {failed ? <p role="alert" className="text-xs leading-5 text-fg-2">{bt("현재 문의할 판매자 계정을 확인하지 못했어요. 다시 확인하거나 비공개 고객지원을 이용해 주세요.", "The seller account could not be confirmed. Check again or use private customer support.")}</p> : null}
      <p className="text-xs leading-5 text-fg-3">{bt("내용을 작성하고 요청 보내기를 눌러야 전달돼요. 판매자의 수신 설정과 차단 상태에 따라 전송이 제한될 수 있어요.", "Your inquiry is sent only after you review it and choose Send request. Recipient preferences and blocks may prevent delivery.")}</p>
    </div>
  );
}

export function MarketSellerMessageButton({ record }: { readonly record: MarketSellerResource }) {
  const session = useSession();
  const bt = useBilingual("MarketSellerMessageButton");
  const viewerId = session.status === "authenticated" ? session.data.user.id?.trim() || null : null;
  const eligibility = marketSellerMessageEligibility(record, viewerId);
  if (eligibility !== "available") return <p className="text-xs leading-5 text-fg-3 [word-break:keep-all]">{eligibility === "official"
    ? bt("공식 기본 소재 문의는 비공개 고객지원을 이용해 주세요.", "For official starter materials, use private customer support.")
    : eligibility === "self" ? bt("내 소재에는 판매자 문의를 보낼 수 없어요.", "You cannot send a seller inquiry to yourself.")
      : bt("이 배급자의 문의 계정을 확인할 수 없어요.", "This publisher has no confirmed inquiry account.")}</p>;
  if (!session.ready) return <p role="status" className="text-xs leading-5 text-fg-3">{bt("로그인 상태 확인 중…", "Checking sign-in status…")}</p>;
  const identity = JSON.stringify([record.id, record.packageId, record.kind, record.publisher.id, record.name, viewerId]);
  return <SellerMessageAction key={identity} record={record} viewerId={viewerId} />;
}
