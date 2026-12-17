import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";
import { ArrowRight, ChevronDown, Clock3 } from "lucide-react";
import { useId } from "react";
import { Link } from "react-router-dom";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  deriveProductionCollaborationEvidence,
  type CollaborationApprovalState,
  type CollaborationEpisodeEvidence,
  type CollaborationHandoffState,
  type CollaborationNextAction,
} from "./production-collaboration-evidence";
import { productionSurfacePath } from "./production-project-surfaces";

type CopyPair = readonly [string, string];
type Translate = ReturnType<typeof useBilingual>;

const APPROVAL_COPY: Readonly<Record<CollaborationApprovalState, CopyPair>> = {
  "no-submission": ["제출 전", "Not submitted"],
  "no-policy": ["검수 기준 필요", "Review criteria needed"],
  "changes-requested": ["수정 요청", "Changes requested"],
  "input-changed": ["선행 원고 변경", "Source manuscript changed"],
  waiting: ["검수 대기", "Awaiting review"],
  confirm: ["승인 확정 대기", "Approval confirmation pending"],
  approved: ["현재 제출본 승인 확인", "Current submissions approved"],
};
const HANDOFF_COPY: Readonly<Record<CollaborationHandoffState, CopyPair>> = {
  missing: ["인계 기록 없음", "No handoff record"],
  preparing: ["인계 준비 중", "Preparing handoff"],
  ready: ["전달 준비됨", "Ready to send"],
  sent: ["전달됨 · 수락 대기", "Sent · awaiting acceptance"],
  accepted: ["인계 수락 확인", "Handoff acceptance confirmed"],
  unconfirmed: ["수락 기록 확인 필요", "Acceptance record needs verification"],
};
const ACTION_COPY: Readonly<Record<CollaborationNextAction, { readonly title: CopyPair; readonly label: CopyPair }>> = {
  "answer-question": { title: ["진행을 막는 인계 질문이 있어요", "A handoff question is blocking progress"], label: ["인계 질문 확인", "View handoff questions"] },
  revise: { title: ["현재 제출본에 수정 요청이 있어요", "The current submission needs changes"], label: ["수정 요청 확인", "View requested changes"] },
  "update-input": { title: ["선행 원고가 바뀌었어요", "An upstream manuscript changed"], label: ["현재 원고 확인", "View current manuscript"] },
  "set-review": { title: ["검수 기준을 정해야 해요", "Review criteria need to be set"], label: ["검수 기준 확인", "View review criteria"] },
  review: { title: ["현재 제출본의 검수를 기다려요", "The current submission is awaiting review"], label: ["검수 현황 보기", "View review status"] },
  "confirm-review": { title: ["검수 조건을 충족했어요", "Review requirements are met"], label: ["승인 확정 상태 확인", "Check approval confirmation"] },
  submit: { title: ["검수할 제출본이 필요해요", "A submission is needed for review"], label: ["회차 작업 열기", "Open episode work"] },
  "prepare-handoff": { title: ["다음 담당자에게 전달을 준비해요", "Prepare the handoff to the next creator"], label: ["인계 준비 확인", "View handoff preparation"] },
  "check-receipt": { title: ["전달 후 수락을 확인하세요", "Check acceptance after sending"], label: ["인계 수락 확인", "Check handoff acceptance"] },
  continue: { title: ["수락한 원고로 다음 작업을 이어가요", "Continue with the accepted manuscript"], label: ["다음 공정 열기", "Open the next process"] },
  "view-record": { title: ["게시된 회차의 기록을 확인해요", "View the published episode’s records"], label: ["회차 기록 보기", "View episode records"] },
};

function durationCopy(milliseconds: number, bt: Translate): string {
  const minutes = milliseconds / 60_000;
  if (minutes < 1) return bt("1분 미만", "Under 1 min");
  if (minutes < 60) return formatI18nTemplate(bt("{v0}분", "{v0} min"), { v0: String(Math.round(minutes)) });
  const hours = Math.round(minutes / 6) / 10;
  if (hours < 24) return formatI18nTemplate(bt("{v0}시간", "{v0} hr"), { v0: hours });
  const days = Math.round(hours / 2.4) / 10;
  return formatI18nTemplate(bt("{v0}일", "{v0} day(s)"), { v0: days });
}

function EpisodeAction({ episode, bt }: { readonly episode: CollaborationEpisodeEvidence; readonly bt: Translate }) {
  const action = ACTION_COPY[episode.nextAction];
  const label = episode.episodeNumber === null ? episode.title ?? bt("회차 작업", "Episode work")
    : formatI18nTemplate(bt("{v0}화", "Episode {v0}"), { v0: episode.episodeNumber }) + (episode.title ? ` · ${episode.title}` : "");
  return <article className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-3 sm:p-4" aria-label={label}>
    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1 [overflow-wrap:anywhere] [word-break:keep-all]">
        <p className="text-sm font-semibold text-fg-2">{label}</p>
        <h3 className="text-base font-bold text-fg">{bt(...action.title)}</h3>
        {episode.blockingQuestionCount > 0 ? <p className="text-sm text-fg-2">
          {formatI18nTemplate(bt("답변·해결을 확인할 질문 {v0}개", "Questions needing an answer or resolution: {v0}"), { v0: episode.blockingQuestionCount })}
        </p> : null}
      </div>
      <Link to={episode.href} className={buttonClass({ variant: "outline", className: "min-h-11 shrink-0 whitespace-normal text-center" })}>
        {bt(...action.label)}<ArrowRight className="size-4 shrink-0" aria-hidden="true" />
      </Link>
    </div>
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-2" aria-label={bt("검수와 인계 상태", "Review and handoff status")}>
      <li>{bt(...APPROVAL_COPY[episode.approval])}</li>
      <li>{bt(...HANDOFF_COPY[episode.handoff])}</li>
    </ul>
  </article>;
}

export function ProductionCollaborationEvidence({ aggregate, isDemo, hasUnconfirmedCommand = false }: {
  readonly aggregate: ProductionProjectAggregate;
  readonly isDemo: boolean;
  readonly hasUnconfirmedCommand?: boolean;
}) {
  const bt = useBilingual("ProductionCollaborationEvidence");
  const titleId = useId();
  const evidence = deriveProductionCollaborationEvidence(aggregate, { isDemo });
  const metrics = evidence.metrics, timing = metrics?.decisionTiming;
  const [nextEpisode, ...remainingEpisodes] = evidence.episodes;
  const exampleValue = bt("예시", "Example");
  return <section id="production-collaboration-evidence" aria-labelledby={titleId} data-production-collaboration-evidence="" data-testid="production-collaboration-evidence"
    data-evidence-source={evidence.isExample ? "sample" : hasUnconfirmedCommand ? "last-confirmed" : "project"}
    className="min-w-0 space-y-4 rounded-2xl border border-line bg-card p-4 sm:p-5 [word-break:keep-all]">
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 id={titleId} className="text-lg font-bold text-fg">{bt("팀 협업 진행", "Team collaboration progress")}</h2>
        <p className="mt-1 text-sm text-fg-2">{bt("같은 제출본의 검수와 다음 공정 인계를 이어가세요.", "Keep review and the next handoff connected to the same submission.")}</p>
      </div>
      <span className="rounded-lg border border-line bg-panel px-2 py-1 text-xs font-semibold text-fg-2">
        {evidence.isExample ? bt("예시 · 실제 사용 집계 제외", "Example · excluded from real usage")
          : hasUnconfirmedCommand ? bt("마지막 확인 기록 · 저장 결과 확인 필요", "Last confirmed records · save result unconfirmed")
            : bt("프로젝트 저장 기록", "Saved project records")}
      </span>
    </header>
    {hasUnconfirmedCommand && !evidence.isExample ? <p role="status" className="rounded-xl border border-line bg-panel p-3 text-sm text-fg">
      {bt("이전 저장 결과를 아직 확인하지 못했어요. 마지막 확인 기록을 표시하며, 최신 상태 확인 후 다음 작업을 진행해 주세요.",
        "The previous save has not been confirmed. These are the last confirmed records. Refresh the project before continuing.")}
    </p> : null}
    <dl className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-3 [overflow-wrap:anywhere]">
      <div className="min-w-0 rounded-xl bg-panel p-3">
        <dt className="text-sm text-fg-2">{bt("연결된 팀원", "Connected members")}</dt>
        <dd className="mt-1 text-xl font-bold text-fg">{metrics ? formatI18nTemplate(bt("{v0}명", "{v0} member(s)"), { v0: metrics.activeAccountCount }) : exampleValue}
          <span className="mt-1 block text-xs font-normal leading-5 text-fg-2">{bt("중복 계정·초대 중 제외", "Excludes duplicates and pending invites")}</span>
        </dd>
      </div>
      <div className="min-w-0 rounded-xl bg-panel p-3">
        <dt className="text-sm text-fg-2">{bt("승인 확인", "Confirmed approvals")}</dt>
        <dd className="mt-1 text-xl font-bold text-fg">{metrics ? formatI18nTemplate(bt("{v0}회차", "{v0} episode(s)"), { v0: metrics.approvedEpisodeCount }) : exampleValue}
          <span className="mt-1 block text-xs font-normal leading-5 text-fg-2">{metrics
            ? formatI18nTemplate(bt("현재 제출본 {v0}건 기준", "Based on {v0} current submissions"), { v0: metrics.currentSubmissionCount })
            : bt("현재 제출본의 승인 기준", "Approval of current submissions")}</span>
        </dd>
      </div>
      <div className="col-span-2 min-w-0 rounded-xl bg-panel p-3 sm:col-span-1">
        <dt className="text-sm text-fg-2">{bt("전달 → 수락", "Sent → accepted")}</dt>
        <dd className="mt-1 text-xl font-bold text-fg">{metrics ? <>
          <span aria-hidden="true">{metrics.sentHandoffCount} → {metrics.acceptedHandoffCount}</span>
          <span className="sr-only">{formatI18nTemplate(bt("전달 {v0}건, 수락 {v1}건", "{v0} sent, {v1} accepted"), { v0: metrics.sentHandoffCount, v1: metrics.acceptedHandoffCount })}</span>
        </> : exampleValue}
          <span className="mt-1 block text-xs font-normal leading-5 text-fg-2">{bt("현재 회차 인계 기록", "Current episode handoffs")}</span>
        </dd>
      </div>
    </dl>
    <div className="flex min-w-0 gap-2 text-sm text-fg-2">
      <Clock3 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p>{bt("제출 → 최근 검수 결정", "Submission → latest review decision")} · <strong className="font-semibold text-fg">
          {timing?.medianMs != null ? formatI18nTemplate(bt("중앙값 {v0}", "Median {v0}"), { v0: String(durationCopy(timing.medianMs, bt)) })
            : evidence.isExample ? bt("예시 집계 제외", "Example excluded") : bt("확인 필요", "Needs verification")}
        </strong></p>
        <p className="text-xs leading-5">{timing ? formatI18nTemplate(bt("측정 {v0}건 · 결정 대기 {v1}건 · 시각 확인 필요 {v2}건", "{v0} measured · {v1} awaiting decisions · {v2} timestamp(s) to verify"), { v0: timing.sampleSize, v1: timing.pendingCount, v2: timing.unavailableCount }) : bt("실제 프로젝트의 제출·검수 기록으로 측정해요.", "Measured from submissions and decisions in a real project.")}</p>
      </div>
    </div>
    {nextEpisode ? <EpisodeAction episode={nextEpisode} bt={bt} /> : <div className="space-y-2 rounded-xl border border-dashed border-line p-4">
      <h3 className="font-semibold text-fg">{bt("첫 회차의 협업을 시작하세요", "Start collaborating on the first episode")}</h3>
      <p className="text-sm text-fg-2">{bt("회차를 정하고 작업본을 제출하면 검수와 인계 기록이 여기 이어져요.", "Choose an episode and submit work to connect its review and handoff records here.")}</p>
      <Link to={productionSurfacePath(aggregate.projectId, "episodes")} className={buttonClass({ variant: "outline", className: "min-h-11 whitespace-normal" })}>
        {bt("회차 준비하기", "Set up an episode")}<ArrowRight className="size-4 shrink-0" aria-hidden="true" />
      </Link>
    </div>}
    <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
      <details className="group min-w-0 flex-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-1 text-sm font-semibold text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent [&::-webkit-details-marker]:hidden">
          {remainingEpisodes.length ? formatI18nTemplate(bt("다른 회차 {v0}개 · 집계 기준", "{v0} more episodes · measurement details"), { v0: remainingEpisodes.length }) : bt("집계 기준 보기", "View measurement details")}
          <ChevronDown className="size-4 shrink-0 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="space-y-3 pt-2">
          {remainingEpisodes.map((episode) => <EpisodeAction key={episode.episodeId} episode={episode} bt={bt} />)}
          <p className="text-xs leading-5 text-fg-2">{bt(
            "회차의 모든 산출물에 현재 제출본과 맞는 승인 기록이 있어야 승인 확인에 포함해요. 시간은 현재 제출본에 서버가 기록한 최근 검수 결정까지의 경과 시간이며, 수정 요청도 포함해 제출본마다 한 번씩 측정해요. 담당자 역할이 종료되어도 기록된 응답 시간은 유지해요. 개선 전 같은 조건의 기록이 없어 시간 절감률은 아직 확인할 수 없어요.",
            "Confirmation requires a current submission and matching approval records for every episode deliverable. Timing uses the latest server-recorded decision for each current submission, including change requests, with one sample per measurable submission. Ending a reviewer’s role does not erase the recorded response time. Time savings remain unverified until a comparable baseline is recorded.",
          )}</p>
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-1">
        {evidence.isExample ? (
          <Link
            to="/compare/studio#ai-collab-compare"
            className={buttonClass({ variant: "ghost", className: "min-h-11 shrink-0 justify-start whitespace-normal" })}
          >
            {bt("AI 도구와 협업·승인 비교", "Compare with AI tools")}
          </Link>
        ) : null}
        <Link to={productionSurfacePath(aggregate.projectId, "settings")}
          className={buttonClass({ variant: "ghost", className: "min-h-11 shrink-0 justify-start whitespace-normal" })}>
          {bt("팀원·역할 확인", "View members and roles")}
        </Link>
      </div>
    </div>
  </section>;
}
