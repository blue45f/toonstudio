import { ArrowUpRight, Bookmark, CalendarDays, MapPin } from "lucide-react";

import {
  COLLABORATION_MODES, COLLABORATION_PAY, COLLABORATION_ROLES, COLLABORATION_STATUS,
  COLLABORATION_TYPES, collaborationBudget, safeCollaborationUrl,
} from "../../../../../packages/core/src/collaboration";
import { collaborationRoleBilingualLabel } from "../creator/public/production-labels";

import type { CollaborationPost } from "../../../../../packages/core/src/collaboration";
import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import "./collaboration-workroom.css";

export const collabInput = "mt-2 min-h-11 w-full rounded-xl border border-line-strong bg-canvas px-3 py-2.5 text-sm text-fg outline-none focus:border-accent focus:ring-2 focus:ring-accent/25 disabled:opacity-50";
const collabButtonBase = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";
export const collabButton = `${collabButtonBase} border-line-strong bg-panel text-fg hover:border-accent/60 hover:bg-raised`;
export const collabPrimary = `${collabButtonBase} border-accent bg-accent text-on-accent hover:bg-accent-2`;
export function CollabField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block min-w-0 text-sm font-semibold text-fg">{label}{children}{hint && <span className="mt-2 block text-xs font-normal leading-relaxed text-fg-3">{hint}</span>}</label>;
}
export function CollabNotice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div role={error ? "alert" : "status"} className={`rounded-2xl border p-4 text-sm leading-relaxed ${error ? "border-bad/40 bg-bad/10 text-bad" : "border-accent/30 bg-accent/10 text-fg"}`}>{children}</div>;
}
export function CollabLogin() {
  return (
    <CollabNotice>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>공고 열람은 누구나 가능해요. 등록·지원·저장은 로그인 후 이용할 수 있어요.</span>
        <Link
          href="/me"
          className="inline-flex min-h-11 shrink-0 items-center rounded-lg bg-accent px-3.5 text-sm font-semibold text-on-accent transition-colors hover:bg-accent-2"
        >
          로그인 / 회원가입
        </Link>
      </div>
    </CollabNotice>
  );
}
export function PortfolioLink({ url, children = "포트폴리오 보기" }: { url: string; children?: ReactNode }) {
  const safe = safeCollaborationUrl(url);
  return safe ? <a href={safe} target="_blank" rel="noopener noreferrer nofollow ugc" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent underline-offset-4 hover:underline">{children}<ArrowUpRight size={15} aria-hidden="true" /></a> : null;
}
interface ListingProps {
  readonly post: CollaborationPost;
  readonly onSave: () => void;
  readonly busy: boolean;
}

function SavePostButton({ post, busy, onSave }: ListingProps) {
  const bt = useBilingual("CollaborationCard");
  return (
    <button
      type="button"
      onClick={onSave}
      disabled={busy}
      aria-label={post.saved
        ? bt(`${post.title} 저장 취소`, `Unsave ${post.title}`)
        : bt(`${post.title} 저장`, `Save ${post.title}`)}
      aria-pressed={post.saved}
      className="job-bookmark"
    >
      <Bookmark size={18} fill={post.saved ? "currentColor" : "none"} aria-hidden="true" />
    </button>
  );
}

function useListingLabels(post: CollaborationPost) {
  const bt = useBilingual("CollaborationCard");
  const status = post.status === "open" && post.expired ? "closed" : post.status;
  const role = collaborationRoleBilingualLabel(post.role);
  const pay = bt(COLLABORATION_PAY[post.payType], {
    paid: "Paid", negotiable: "Negotiable", revenue_share: "Revenue share", volunteer: "Unpaid collaboration",
  }[post.payType]);
  const budget = collaborationBudget(post);
  const same = budget === COLLABORATION_PAY[post.payType];
  return {
    status: post.hidden ? bt("운영자 비공개", "Hidden by moderator")
      : bt(COLLABORATION_STATUS[status], { open: "Open", in_progress: "In progress", closed: "Closed" }[status]),
    accepting: !post.hidden && status === "open",
    role: role ? bt(COLLABORATION_ROLES[post.role], role.en) : COLLABORATION_ROLES[post.role],
    mode: bt(COLLABORATION_MODES[post.workMode], { remote: "Remote", onsite: "On-site", hybrid: "Hybrid" }[post.workMode]),
    type: bt(COLLABORATION_TYPES[post.type], { team: "Team", commission: "Commission", available: "Available" }[post.type]),
    pay: same ? "" : pay,
    budget: same ? pay : budget,
    deadline: post.details.deadline || bt("상시 접수", "Rolling"),
  };
}

export function CollaborationCard(props: ListingProps) {
  const { post } = props;
  const label = useListingLabels(post);
  const tools = Array.from(new Set(post.details.tools.filter(Boolean)));
  return (
    <article className="job-listing">
      <header>
        <span className="job-status" data-open={label.accepting}>{label.status}</span>
        <span className="job-categories"><span>{label.type}</span><span>{label.role}</span></span>
        <SavePostButton {...props} />
      </header>
      <h2><Link href={`/collaborate/${post.id}`}>{post.title}<ArrowUpRight size={16} aria-hidden="true" /></Link></h2>
      <p className="job-budget">{label.budget}</p>
      <p className="line-clamp-3">{post.details.description}</p>
      {label.pay || tools.length > 0 ? (
        <p className="job-requirements">
          {label.pay ? <span>{label.pay}</span> : null}
          {tools.map((tool) => <span key={tool}>{tool}</span>)}
        </p>
      ) : null}
      <footer>
        <span><MapPin size={14} aria-hidden="true" />{[label.mode, post.details.location].filter(Boolean).join(" · ")}</span>
        <span><CalendarDays size={14} aria-hidden="true" />{label.deadline}</span>
        <span>{post.author.name}</span>
      </footer>
    </article>
  );
}

export function CollaborationRow(props: ListingProps) {
  const { post } = props;
  const label = useListingLabels(post);
  return (
    <tr>
      <th scope="row">
        <Link href={`/collaborate/${post.id}`}>{post.title}</Link>
        <span>{post.author.name}</span>
      </th>
      <td><span className="job-status" data-open={label.accepting}>{label.status}</span>{label.deadline}</td>
      <td><strong>{label.role}</strong>{label.type}</td>
      <td><strong>{label.budget}</strong>{label.pay}</td>
      <td><strong>{[label.mode, post.details.location].filter(Boolean).join(" · ")}</strong>{post.details.tools.join(" · ")}</td>
      <td><SavePostButton {...props} /></td>
    </tr>
  );
}

export function CollaborationSafety() {
  const bt = useBilingual("domains.collaboration.CollaborationSafety");
  return <section className="rounded-2xl border border-line bg-panel p-5"><h2 className="font-bold text-fg">{bt("안전한 협업 약속", "Working together safely")}</h2><p className="mt-3 text-sm leading-7 text-fg-2">{bt("보수와 지급일, 회차·컷 수, 수정 횟수, 납품 형식, 저작권과 크레딧을 작업 전에 서면으로 합의하세요. 과도한 무상 테스트나 선입금을 요구하는 공고는 주의해 주세요.", "Agree in writing on pay and pay date, episodes and cuts, revisions, file format, copyright and credits before you start. Be careful with posts that ask for long unpaid tests or upfront payment.")}</p><p className="mt-3 text-xs leading-6 text-fg-3">{bt("게시판 이용은 무료예요. ToonStudio는 결제·에스크로·계약 체결을 중개하거나 거래 이행을 보증하지 않아요. 개인정보와 미공개 원고는 공개 본문에 넣지 마세요.", "The board is free. ToonStudio does not broker payments, escrow or contracts, and does not guarantee any deal. Keep personal details and unpublished pages out of public posts.")}</p></section>;
}
