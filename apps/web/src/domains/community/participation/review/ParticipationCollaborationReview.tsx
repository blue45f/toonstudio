import { ChevronDown, RefreshCw } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { getCurrentUiLocale, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  TEAM_FEEDBACK_PAGE_SIZE, TEAM_INTENT_CHOICES, TEAM_INTENT_LABELS,
  TEAM_PAIN_LABELS, TEAM_SIZE_CHOICES, TEAM_SIZE_LABELS,
  TEAM_TOOL_LABELS, TEAM_WAIT_LABELS,
  filterTeamFeedback, isTeamIntentFilter, isTeamSizeFilter, parseTeamFeedbackPage,
  type TeamFeedbackPage, type TeamFeedbackRecord, type TeamIntentFilter, type TeamSizeFilter,
} from "./participation-collaboration-review";

export interface ParticipationReviewPageRequest {
  readonly actorId: string;
  readonly limit: number;
  readonly before: string | null;
  readonly signal: AbortSignal;
}
export type ParticipationReviewPageResult = { readonly kind: "loaded"; readonly data: unknown }
  | { readonly kind: "forbidden" };
export interface ParticipationCollaborationReviewProps {
  readonly currentUserId: string | undefined;
  readonly verifiedAdministratorId: string | null;
  readonly loadPage: (request: ParticipationReviewPageRequest) => Promise<ParticipationReviewPageResult>;
}
type LoadPage = ParticipationCollaborationReviewProps["loadPage"];
const REVIEW_BUTTON_CLASS = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors disabled:opacity-50 border border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg";

type Translate = ReturnType<typeof useBilingual>;
type LoadState = { readonly kind: "loading" } | { readonly kind: "error" } | { readonly kind: "forbidden" }
  | { readonly kind: "loaded"; readonly page: TeamFeedbackPage };

function FeedbackRecord({ record, position, bt }: {
  readonly record: TeamFeedbackRecord; readonly position: number; readonly bt: Translate;
}) {
  const titleId = useId();
  const { answers } = record;
  const unanswered = bt("미응답", "Not answered");
  const fields: readonly { readonly label: string; readonly value: string }[] = [
    { label: bt("제작 인원", "Reported creator count"), value: answers.teamSize ? bt(...TEAM_SIZE_LABELS[answers.teamSize]) : unanswered },
    { label: bt("의견·승인본 전달 방식", "Feedback and approval channels"), value: answers.collaborationTools?.length
      ? answers.collaborationTools.map((tool) => bt(...TEAM_TOOL_LABELS[tool])).join(" · ") : unanswered },
    { label: bt("자주 막히는 작업", "Common collaboration difficulty"), value: answers.collaborationPain ? bt(...TEAM_PAIN_LABELS[answers.collaborationPain]) : unanswered },
    { label: bt("평소 인계 대기 (추정)", "Usual handoff wait (estimate)"), value: answers.handoffWait ? bt(...TEAM_WAIT_LABELS[answers.handoffWait]) : unanswered },
    { label: bt("2주 내 사용 의사", "Intent to use within two weeks"), value: answers.collaborationIntent ? bt(...TEAM_INTENT_LABELS[answers.collaborationIntent]) : unanswered },
  ];
  return <article aria-labelledby={titleId} className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-4 [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h3 id={titleId} className="font-semibold text-fg">{bt(`응답 ${position}`, `Reply ${position}`)}</h3>
      <time dateTime={record.createdAt} className="text-xs text-fg-2">{bt("접수 ", "Received ")}{new Date(record.createdAt).toLocaleDateString(getCurrentUiLocale())}</time>
    </header>
    <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
      {fields.map((field) => <div key={field.label} className="min-w-0">
        <dt className="text-xs font-semibold text-fg-2">{field.label}</dt>
        <dd className="mt-1 text-sm leading-6 text-fg">{field.value}</dd>
      </div>)}
    </dl>
  </article>;
}

function FeedbackPage({ uid, loadPage }: { readonly uid: string; readonly loadPage: LoadPage }) {
  const bt = useBilingual("ParticipationCollaborationReview");
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [cursors, setCursors] = useState<readonly (string | null)[]>([null]);
  const [attempt, setAttempt] = useState(0);
  const [teamSize, setTeamSize] = useState<TeamSizeFilter>("all");
  const [intent, setIntent] = useState<TeamIntentFilter>("all");
  const cursor = cursors[cursors.length - 1] ?? null;

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    setState({ kind: "loading" });
    void loadPage({ actorId: uid, limit: TEAM_FEEDBACK_PAGE_SIZE, before: cursor, signal: controller.signal })
      .then((result) => {
        if (!current) return;
        if (result.kind === "forbidden") { setState({ kind: "forbidden" }); return; }
        const page = parseTeamFeedbackPage(result.data);
        setState({ kind: "loaded", page });
      }).catch(() => {
        if (current) setState({ kind: "error" });
      });
    return () => { current = false; controller.abort(); };
  }, [uid, cursor, attempt, loadPage]);

  const page = state.kind === "loaded" ? state.page : null;
  const visible = page ? filterTeamFeedback(page.records, { teamSize, intent }) : [];
  const loading = state.kind === "loading";
  function reload() {
    setState({ kind: "loading" });
    setCursors([null]);
    setAttempt((value) => value + 1);
  }
  function previousPage() {
    if (loading || cursors.length < 2) return;
    setState({ kind: "loading" });
    setCursors((values) => values.slice(0, -1));
  }
  function olderPage() {
    if (!page?.nextCursor) return;
    setState({ kind: "loading" });
    setCursors((values) => [...values, page.nextCursor]);
  }

  return <div className="space-y-4 pt-4" aria-busy={loading}>
    <p className="text-sm leading-6 text-fg-2">{bt(
      "응답자가 직접 선택한 의견이에요. 같은 사람이나 팀의 중복 응답이 있을 수 있으며, 실제 계정 수·검수 시간 측정과 별도로 봐 주세요.",
      "These are self-reported answers. Multiple replies may come from the same person or team. Review them separately from measured account counts and review times.",
    )}</p>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="min-w-0 text-xs leading-5 text-fg-2">{bt(
        `최신 참여 응답부터 ${cursors.length}번째 페이지 · 페이지당 최대 ${TEAM_FEEDBACK_PAGE_SIZE}건 · 필터는 현재 페이지에만 적용해요.`,
        `Page ${cursors.length}, newest participation replies first · up to ${TEAM_FEEDBACK_PAGE_SIZE} replies per page · filters apply only to this page.`,
      )}</p>
      <button type="button" disabled={loading} onClick={reload} className={`${REVIEW_BUTTON_CLASS} whitespace-normal`}>
        <RefreshCw className="size-4 shrink-0" aria-hidden="true" />
        {state.kind === "error" ? bt("다시 불러오기", "Try loading again") : state.kind === "forbidden"
          ? bt("권한 다시 확인", "Check access again") : bt("최신 응답 새로고침", "Refresh latest replies")}
      </button>
    </div>
    {loading ? <p role="status" className="text-sm text-fg-2">{bt("제작팀 협업 의견을 불러오는 중이에요.", "Loading production collaboration feedback.")}</p> : null}
    {state.kind === "forbidden" ? <p role="alert" className="rounded-xl border border-line bg-panel p-3 text-sm text-fg">
      {bt("관리자 권한을 확인하지 못했어요. 관리자 계정으로 다시 로그인한 뒤 확인해 주세요.", "Administrator access could not be verified. Sign in with an administrator account and try again.")}
    </p> : null}
    {state.kind === "error" ? <p role="alert" className="rounded-xl border border-line bg-panel p-3 text-sm text-fg">
      {bt("의견을 불러오지 못했어요. 응답 형식이나 연결 상태를 확인한 뒤 다시 시도해 주세요.", "Feedback could not be loaded. Check the response format or connection and try again.")}
    </p> : null}
    {page ? <>
      <fieldset className="flex min-w-0 flex-wrap gap-3">
        <legend className="sr-only">{bt("현재 페이지의 협업 응답 필터", "Filter collaboration replies on this page")}</legend>
        <label className="grid min-w-0 flex-1 basis-52 gap-1 text-sm font-semibold text-fg-2">{bt("제작 인원 필터", "Filter by reported creator count")}
          <select value={teamSize} onChange={(event) => { if (isTeamSizeFilter(event.target.value)) setTeamSize(event.target.value); }}
            className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent">
            <option value="all">{bt("전체", "All")}</option>
            <option value="unanswered">{bt("미응답", "Not answered")}</option>
            {TEAM_SIZE_CHOICES.map((value) => <option key={value} value={value}>{bt(...TEAM_SIZE_LABELS[value])}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 flex-1 basis-64 gap-1 text-sm font-semibold text-fg-2">{bt("2주 내 사용 의사 필터", "Filter by intent within two weeks")}
          <select value={intent} onChange={(event) => { if (isTeamIntentFilter(event.target.value)) setIntent(event.target.value); }}
            className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-3 text-sm text-fg focus-visible:outline-2 focus-visible:outline-accent">
            <option value="all">{bt("전체", "All")}</option>
            <option value="unanswered">{bt("미응답", "Not answered")}</option>
            {TEAM_INTENT_CHOICES.map((value) => <option key={value} value={value}>{bt(...TEAM_INTENT_LABELS[value])}</option>)}
          </select>
        </label>
      </fieldset>
      <p role="status" className="text-sm font-semibold text-fg">{bt(
        `현재 페이지 응답 ${page.receivedRecordCount}건 중 협업 문항 응답 ${page.records.length}건 · 조건에 맞는 응답 ${visible.length}건`,
        `${page.receivedRecordCount} replies on this page · ${page.records.length} include collaboration answers · ${visible.length} match the filters`,
      )}</p>
      <p className="text-xs leading-5 text-fg-2">{bt("응답 건수이며, 서로 다른 팀의 수나 전체 응답 수를 뜻하지 않아요.", "These are reply counts, not counts of distinct teams or all replies.")}</p>
      {page.records.length === 0 ? <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2">
        {bt("현재 불러온 범위에는 협업 문항에 답한 작가 응답이 없어요. 빈 답변과 기존 공개 설문만 있는 응답은 포함하지 않아요.",
          "This page has no creator replies with collaboration answers. Empty answers and replies containing only the original public survey are excluded.")}
      </p> : visible.length === 0 ? <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2">
        {bt("이 페이지에는 선택한 조건에 맞는 응답이 없어요. 필터를 바꾸거나 다른 페이지를 확인해 주세요.", "No replies on this page match the selected filters. Adjust the filters or check another page.")}
      </p> : <div className="grid min-w-0 gap-3 xl:grid-cols-2">
        {visible.map((record, index) => <FeedbackRecord key={record.receiptId} record={record} position={index + 1} bt={bt} />)}
      </div>}
    </> : null}
    <nav aria-label={bt("협업 의견 페이지", "Collaboration feedback pages")} className="flex flex-wrap gap-2">
      <button type="button" disabled={loading || cursors.length < 2} onClick={previousPage} className={REVIEW_BUTTON_CLASS}>{bt("앞 페이지", "Previous page")}</button>
      <button type="button" disabled={loading || !page?.nextCursor} onClick={olderPage} className={REVIEW_BUTTON_CLASS}>{bt("이전 응답 더 보기", "View older replies")}</button>
    </nav>
  </div>;
}

function FeedbackDisclosure({ uid, loadPage }: { readonly uid: string; readonly loadPage: LoadPage }) {
  const bt = useBilingual("ParticipationCollaborationReview");
  const titleId = useId();
  const [expanded, setExpanded] = useState(false);
  return <section id="admin-team-collaboration-feedback" data-testid="admin-team-collaboration-feedback" aria-labelledby={titleId}
    className="min-w-0 rounded-2xl border border-line bg-card p-4 sm:p-5 [overflow-wrap:anywhere] [word-break:keep-all]">
    <details className="group" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg text-fg focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
        <h2 id={titleId} className="text-lg font-bold">{bt("제작팀 협업 의견", "Production collaboration feedback")}</h2>
        <ChevronDown className="size-5 shrink-0 group-open:rotate-180" aria-hidden="true" />
      </summary>
      {expanded ? <FeedbackPage uid={uid} loadPage={loadPage} /> : null}
    </details>
  </section>;
}

/** 호출자가 확인한 관리자와 현재 계정이 일치할 때만 읽는다. 계정 전환 시 이전 상태를 폐기한다. */
export function ParticipationCollaborationReview({ currentUserId, verifiedAdministratorId, loadPage }: ParticipationCollaborationReviewProps) {
  if (!currentUserId || currentUserId !== verifiedAdministratorId) return null;
  return <FeedbackDisclosure key={currentUserId} uid={currentUserId} loadPage={loadPage} />;
}
