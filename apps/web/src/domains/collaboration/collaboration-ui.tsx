import { ArrowUpRight, Bookmark } from "lucide-react";

import {
  COLLABORATION_MODES, COLLABORATION_PAY, COLLABORATION_ROLES, COLLABORATION_STATUS,
  COLLABORATION_TYPES, collaborationBudget, safeCollaborationUrl, collaborationDeadline
} from "@toonstudio/contracts/collaboration";
import { collaborationRoleBilingualLabel } from "../creator/public/production-labels";

import type { CollaborationPost } from "@toonstudio/contracts/collaboration";
import { useState } from "react";
import type { ReactNode } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import "./collaboration-workroom.css";

import { ScenePanel } from "@/shared/components/scene/ScenePanel";

import { jobArt } from "@/shared/lib/job-art";


export const COLLAB_MEDIA_HAIRLINE_FRAME =
  "outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10 [[data-theme=light]_&]:outline-black/10 [[data-theme=dark]_&]:outline-white/10 [[data-design-theme=contrast]_&]:outline-line-strong forced-colors:outline-[CanvasText]";

export const collabInput = "mt-2 min-h-11 w-full rounded-xl border border-line-strong bg-canvas px-3 py-2.5 text-sm text-fg outline-none transition-[border-color,box-shadow] duration-150 focus:border-accent focus:ring-2 focus:ring-accent/25 disabled:opacity-50 motion-reduce:transition-none [word-break:keep-all]";
const collabButtonBase = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition-[background-color,border-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none [word-break:keep-all]";
export const collabButton = `${collabButtonBase} border-line-strong bg-panel text-fg hover:border-accent/60 hover:bg-raised`;
export const collabPrimary = `${collabButtonBase} border-accent bg-accent text-on-accent hover:bg-accent-2`;
export function CollabField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block min-w-0 text-sm font-semibold text-fg [word-break:keep-all]">{label}{children}{hint && <span className="mt-2 block text-xs font-normal leading-relaxed text-fg-3 [word-break:keep-all]">{hint}</span>}</label>;
}
export function CollabNotice({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <div role={error ? "alert" : "status"} className={`rounded-2xl border p-4 text-sm leading-relaxed [word-break:keep-all] ${error ? "border-bad/40 bg-bad/10 text-bad" : "border-accent/30 bg-accent/10 text-fg"}`}>{children}</div>;
}
/** 손님 안내는 짧게 하나. 보기는 누구나, 지원·저장만 로그인. */
export function CollabLogin() {
  const bt = useBilingual("domains.collaboration.CollabLogin");
  return (
    <CollabNotice>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="[word-break:keep-all]">{bt("지원·저장은 로그인 후", "Log in to apply or save")}</span>
        <Link href="/me" className={collabButton}>{bt("로그인", "Log in")}</Link>
      </div>
    </CollabNotice>
  );
}
export function PortfolioLink({ url, children = "포트폴리오 보기" }: { url: string; children?: ReactNode }) {
  const safe = safeCollaborationUrl(url);
  return safe ? <a href={safe} target="_blank" rel="noopener noreferrer nofollow ugc" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-accent underline-offset-4 transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]">{children}<ArrowUpRight size={15} aria-hidden="true" /></a> : null;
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
      className="job-bookmark min-h-11 min-w-11 rounded-lg transition-[color,background-color] duration-150 motion-reduce:transition-none"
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

const DAY = 86_400_000;
/** 마감까지 남은 날을 30일 고리로 보인다. 마감이 없거나 지났으면 고리를 비운다. */
export function DeadlineRing({ deadline, rolling }: { deadline: string; rolling: string }) {
  const [now] = useState(() => Date.now());
  const at = deadline ? collaborationDeadline(deadline) : null;
  const days = at === null ? null : Math.max(0, Math.ceil((at - now) / DAY));
  const share = days === null ? 0 : Math.min(days, 30) / 30;
  const r = 18, c = 2 * Math.PI * r;
  return (
    <span className="pin-note__ring tabular-nums" aria-label={deadline || rolling} role="img">
      <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
        <circle cx="22" cy="22" r={r} className="pin-note__ring-track" />
        <circle cx="22" cy="22" r={r} className="pin-note__ring-fill" strokeDasharray={`${share * c} ${c}`} transform="rotate(-90 22 22)" />
      </svg>
      <span aria-hidden="true" className="tabular-nums">{days === null ? "∞" : `D-${days}`}</span>
    </span>
  );
}

/** 게시판에 핀으로 꽂힌 공고 쪽지: 역할 그림, 보수, 마감 고리. 설명은 공고 안에 있다. */
export function CollaborationCard(props: ListingProps) {
  const { post } = props;
  const label = useListingLabels(post);
  const art = jobArt(COLLABORATION_ROLES[post.role]);
  return (
    <article className="job-listing pin-note [word-break:keep-all]">
      <span className="pin-note__pin" aria-hidden="true" />
      <span className={`pin-note__art ${COLLAB_MEDIA_HAIRLINE_FRAME}`}>{art
        ? <img src={art} alt="" width={480} height={480} loading="lazy" decoding="async" className="aspect-[3/2] h-auto w-full object-cover" />
        : <ScenePanel scene="crew" ratio="photo" decorative />}</span>
      <header>
        <span className="job-status" data-open={label.accepting}>{label.status}</span>
        <span className="job-categories"><span>{label.type}</span><span>{label.role}</span></span>
        <SavePostButton {...props} />
      </header>
      <h2><Link href={`/collaborate/${post.id}`} className="min-h-11 transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all]">{post.title}<ArrowUpRight size={16} aria-hidden="true" /></Link></h2>
      <div className="pin-note__facts">
        <p className="job-budget tabular-nums [word-break:keep-all]">{label.budget}</p>
        <DeadlineRing deadline={post.details.deadline} rolling={label.deadline} />
      </div>
      {label.pay || (post.details.tools ?? []).length > 0 ? (
        <p className="job-requirements [word-break:keep-all]">
          {label.pay ? <span>{label.pay}</span> : null}
          {(post.details.tools ?? []).map((tool) => <span key={tool}>{tool}</span>)}
        </p>
      ) : null}
      <footer className="[word-break:keep-all]"><span>{[label.mode, post.details.location].filter(Boolean).join(" · ")}</span><span className="tabular-nums">{label.deadline}</span><span>{post.author.name}</span></footer>
    </article>
  );
}

export function CollaborationRow(props: ListingProps) {
  const { post } = props;
  const label = useListingLabels(post);
  return (
    <tr>
      <th scope="row" className="[word-break:keep-all]">
        <Link href={`/collaborate/${post.id}`} className="min-h-11 transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all]">{post.title}</Link>
        <span>{post.author.name}</span>
      </th>
      <td className="tabular-nums [word-break:keep-all]"><span className="job-status" data-open={label.accepting}>{label.status}</span>{label.deadline}</td>
      <td className="[word-break:keep-all]"><strong>{label.role}</strong>{label.type}</td>
      <td className="tabular-nums [word-break:keep-all]"><strong>{label.budget}</strong>{label.pay}</td>
      <td className="[word-break:keep-all]"><strong>{[label.mode, post.details.location].filter(Boolean).join(" · ")}</strong>{post.details.tools.join(" · ")}</td>
      <td><SavePostButton {...props} /></td>
    </tr>
  );
}

export function CollaborationSafety() {
  const bt = useBilingual("domains.collaboration.CollaborationSafety");
  return <section className="rounded-2xl border border-line bg-panel p-5 [word-break:keep-all]"><h2 className="font-bold text-fg">{bt("안전한 협업 약속", "Working together safely")}</h2><p className="mt-3 text-sm leading-7 text-fg-2">{bt("보수와 지급일, 회차·컷 수, 수정 횟수, 납품 형식, 저작권과 크레딧을 작업 전에 서면으로 합의하세요. 과도한 무상 테스트나 선입금을 요구하는 공고는 주의해 주세요.", "Agree in writing on pay and pay date, episodes and cuts, revisions, file format, copyright and credits before you start. Be careful with posts that ask for long unpaid tests or upfront payment.")}</p><p className="mt-3 text-xs leading-6 text-fg-3">{bt("게시판 이용은 무료예요. ToonStudio는 결제·에스크로·계약 체결을 중개하거나 거래 이행을 보증하지 않아요. 개인정보와 미공개 원고는 공개 본문에 넣지 마세요.", "The board is free. ToonStudio does not broker payments, escrow or contracts, and does not guarantee any deal. Keep personal details and unpublished pages out of public posts.")}</p></section>;
}
