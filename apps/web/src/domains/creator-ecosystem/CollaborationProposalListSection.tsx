import { CheckCircle2, Download, Inbox, Send } from "lucide-react";

import { buildCollaborationProposalsCsv, downloadCollaborationCsv } from "./collaboration-hub-csv";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { COLLABORATION_TYPE_LABELS } from "@/shared/lib/types";

import type { BusinessVerificationStatus, CollaborationProposalStatus, CollaborationType } from "@/shared/lib/types";

const COLLABORATION_TYPE_EN: Record<CollaborationType, string> = {
  goods: "Goods · merch",
  video: "Video · short-form",
  brand: "Brand collab",
  advertising: "Ads · branded webtoon",
  publishing: "Publishing · print",
  animation: "Animation",
  game: "Game · interactive",
  popup_event: "Pop-up · exhibition · event",
  overseas_license: "Overseas license",
  adaptation: "Film · drama adaptation",
  other: "Other · IP collab",
};

const PROPOSAL_STATUS_KO: Record<CollaborationProposalStatus, string> = {
  new: "신규",
  reviewing: "검토 중",
  accepted: "수락",
  declined: "거절",
  withdrawn: "철회",
};

const PROPOSAL_STATUS_EN: Record<CollaborationProposalStatus, string> = {
  new: "New",
  reviewing: "Reviewing",
  accepted: "Accepted",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

const VERIFICATION_KO: Record<BusinessVerificationStatus, string> = {
  draft: "작성 중",
  pending: "인증 검토 중",
  verified: "인증 완료",
  rejected: "보완 필요",
};

const VERIFICATION_EN: Record<BusinessVerificationStatus, string> = {
  draft: "Draft",
  pending: "Under review",
  verified: "Verified",
  rejected: "Needs revision",
};

export interface CollaborationProposalItem {
  id: string;
  senderId: string;
  targetCreatorId: string;
  type: CollaborationType;
  organization: string;
  contactEmail: string;
  senderVerificationStatus: BusinessVerificationStatus;
  title: string;
  summary: string;
  budgetMinWon: number;
  budgetMaxWon: number;
  currency: string;
  territories: string[];
  exclusive: boolean;
  durationMonths: number;
  projectUrl: string;
  rightsRequested: string[];
  status: CollaborationProposalStatus;
  createdAt: string;
  sender?: { id: string; name: string | null; avatar: string | null } | null;
  targetCreator?: { id: string; name: string | null; avatar: string | null } | null;
}

const BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-line px-4 text-sm font-bold transition-colors hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50";

function money(value: number, negotiated: string): string {
  if (!value) return negotiated;
  return new Intl.NumberFormat("ko-KR").format(value) + "원";
}

/** 받은·보낸 IP 협업 제안 목록 및 CSV 내보내기 섹션. */
export function CollaborationProposalListSection({
  hidden,
  title,
  emptyArt,
  items,
  busy,
  mode,
  onStatus,
  navigateScreen,
}: {
  hidden: boolean;
  title: string;
  emptyArt: "inbox" | "sent";
  items: CollaborationProposalItem[];
  busy: string;
  mode: "inbox" | "sent";
  onStatus: (id: string, status: CollaborationProposalStatus) => Promise<void>;
  navigateScreen: (screen: "creators" | "settings") => void;
}) {
  const bt = useBilingual("domains.creator-ecosystem.CollaborationHubPage");
  const typeLabel = (type: CollaborationType) => bt(COLLABORATION_TYPE_LABELS[type], COLLABORATION_TYPE_EN[type]);
  const statusLabel = (status: CollaborationProposalStatus) => bt(PROPOSAL_STATUS_KO[status], PROPOSAL_STATUS_EN[status]);
  const verificationLabel = (status: BusinessVerificationStatus) => bt(VERIFICATION_KO[status], VERIFICATION_EN[status]);

  return (
    <article hidden={hidden} className="rounded-2xl border border-line bg-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{title}</h2>
        <button
          type="button"
          className={BUTTON}
          disabled={!items.length}
          onClick={() =>
            downloadCollaborationCsv(
              mode === "inbox" ? "toonstudio-collaboration-inbox.csv" : "toonstudio-collaboration-sent.csv",
              buildCollaborationProposalsCsv(items, mode),
            )
          }
        >
          <Download size={15} className="mr-1.5" aria-hidden="true" />
          {mode === "inbox" ? bt("받은 제안 CSV", "Export inbox CSV") : bt("보낸 제안 CSV", "Export sent CSV")}
        </button>
      </div>
      <div className="mt-4 space-y-3">
        {items.map((item) => (
          <div key={item.id} className="rounded-xl border border-line p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-accent">{typeLabel(item.type)}</p>
                <h3 className="mt-1 font-bold">{item.title}</h3>
              </div>
              <span className="rounded-full bg-raised px-2.5 py-1 text-xs font-bold">{statusLabel(item.status)}</span>
            </div>
            <p className="mt-2 line-clamp-3 text-sm leading-6 text-fg-2">{item.summary}</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-fg-3">
              <div><dt className="font-bold">{bt("조직", "Organization")}</dt><dd>{item.organization}</dd></div>
              <div><dt className="font-bold">{bt("인증", "Verification")}</dt><dd>{verificationLabel(item.senderVerificationStatus)}</dd></div>
              <div><dt className="font-bold">{bt("예산", "Budget")}</dt><dd>{money(item.budgetMinWon, bt("협의", "Negotiable"))} ~ {money(item.budgetMaxWon, bt("협의", "Negotiable"))}</dd></div>
              <div><dt className="font-bold">{bt("권리기간", "Rights period")}</dt><dd>{item.durationMonths ? bt(`${item.durationMonths}개월`, `${item.durationMonths} months`) : bt("협의", "Negotiable")}</dd></div>
            </dl>
            {mode === "inbox" && ["new", "reviewing"].includes(item.status) ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {item.status === "new" ? (
                  <button type="button" className={BUTTON} disabled={busy === item.id} onClick={() => void onStatus(item.id, "reviewing")}>
                    {bt("검토 시작", "Start review")}
                  </button>
                ) : null}
                <button type="button" className={`${BUTTON} border-good/50`} disabled={busy === item.id} onClick={() => void onStatus(item.id, "accepted")}>
                  <CheckCircle2 size={15} className="mr-1" aria-hidden="true" />{bt("수락", "Accept")}
                </button>
                <button type="button" className={BUTTON} disabled={busy === item.id} onClick={() => void onStatus(item.id, "declined")}>
                  {bt("거절", "Decline")}
                </button>
              </div>
            ) : null}
            {mode === "sent" && ["new", "reviewing"].includes(item.status) ? (
              <button type="button" className={`${BUTTON} mt-4`} disabled={busy === item.id} onClick={() => void onStatus(item.id, "withdrawn")}>
                {bt("제안 철회", "Withdraw proposal")}
              </button>
            ) : null}
          </div>
        ))}
        {!items.length ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line bg-canvas/60 px-6 py-10 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-accent to-accent-2 text-on-accent shadow-lg">
              {emptyArt === "inbox" ? <Inbox size={26} aria-hidden="true" /> : <Send size={26} aria-hidden="true" />}
            </span>
            <div>
              <h3 className="font-bold">
                {emptyArt === "inbox"
                  ? bt("받은 제안이 아직 없어요", "No proposals received yet")
                  : bt("보낸 제안이 아직 없어요", "No proposals sent yet")}
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-sm leading-6 text-fg-2">
                {emptyArt === "inbox"
                  ? bt("제안 수신 설정을 저장하고 프로필을 공개하면 제안이 도착하기 시작해요.", "Save your proposal settings and publish your profile to start receiving proposals.")
                  : bt("협업 가능한 작가 목록에서 마음에 드는 작가에게 첫 제안을 보내 보세요.", "Send your first proposal to a creator from the open directory.")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigateScreen(emptyArt === "inbox" ? "settings" : "creators")}
              className={BUTTON}
            >
              {emptyArt === "inbox" ? bt("수신 설정 열기", "Open receiving settings") : bt("작가 목록 보기", "Browse creators")}
            </button>
          </div>
        ) : null}
      </div>
    </article>
  );
}
