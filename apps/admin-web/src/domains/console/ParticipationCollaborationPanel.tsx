import {
  COMMUNITY_PARTICIPATION_INTENT_OPTIONS,
  COMMUNITY_PARTICIPATION_TEAM_SIZE_OPTIONS,
  CommunityParticipationPayloadSchema,
  type CommunityParticipationPayload,
} from "@toonstudio/contracts/community-participation";
import { ChevronDown, RefreshCw } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { z } from "zod";

import { getCurrentUiLocale, useBilingual } from "../../shared/lib/i18n-bilingual-copy";

export const TEAM_FEEDBACK_PAGE_SIZE = 100;
type CreatorAnswers = Extract<CommunityParticipationPayload, { role: "creator" }>["answers"];
type CopyPair = readonly [string, string];
export type TeamFeedbackAnswers = Pick<CreatorAnswers, "teamSize" | "collaborationTools" | "collaborationPain" | "handoffWait" | "collaborationIntent">;
export interface TeamFeedbackRecord { readonly receiptId: string; readonly createdAt: string; readonly answers: TeamFeedbackAnswers }
export interface TeamFeedbackPage { readonly records: readonly TeamFeedbackRecord[]; readonly receivedRecordCount: number; readonly nextCursor: string | null }
export interface ParticipationReviewPageRequest { readonly actorId: string; readonly limit: number; readonly before: string | null; readonly signal: AbortSignal }
export type ParticipationReviewPageResult = { readonly kind: "loaded"; readonly data: unknown } | { readonly kind: "forbidden" };
export interface ParticipationCollaborationReviewProps {
  readonly currentUserId: string | undefined;
  readonly verifiedAdministratorId: string | null;
  readonly loadPage: (request: ParticipationReviewPageRequest) => Promise<ParticipationReviewPageResult>;
}

const TEAM_SIZE_LABELS: Readonly<Record<NonNullable<CreatorAnswers["teamSize"]>, CopyPair>> = {
  solo: ["혼자 제작", "Creating alone"], "2-3": ["2–3명", "2–3 people"], "4-6": ["4–6명", "4–6 people"],
  "7-10": ["7–10명", "7–10 people"], "11-plus": ["11명 이상", "11 or more people"], forming: ["팀 준비 중", "Still forming a team"],
};
const TEAM_TOOL_LABELS: Readonly<Record<NonNullable<CreatorAnswers["collaborationTools"]>[number], CopyPair>> = {
  chat: ["메신저·채팅", "Messaging or chat"], email: ["이메일", "Email"],
  "shared-drive": ["공유 폴더·드라이브", "Shared folders or drives"], spreadsheet: ["표·문서", "Spreadsheets or documents"],
  "project-tool": ["제작·프로젝트 관리 도구", "Production or project tools"], "in-person": ["구두·대면", "Verbal or in person"],
  none: ["아직 주고받지 않음", "Not exchanging work yet"],
};
const TEAM_PAIN_LABELS: Readonly<Record<NonNullable<CreatorAnswers["collaborationPain"]>, CopyPair>> = {
  "version-confusion": ["최신본·승인본 찾기", "Finding the latest or approved version"],
  "unclear-feedback": ["수정 위치·내용 파악", "Understanding where and what to change"],
  "approval-delay": ["검수·승인 기다리기", "Waiting for review or approval"],
  "handoff-context": ["다음 담당자에게 다시 설명", "Explaining the work again at handoff"],
  "role-ownership": ["담당·결정권 확인", "Knowing who owns the task or decision"],
  none: ["현재 큰 어려움 없음", "No major difficulty right now"], unsure: ["아직 모름", "Not sure yet"],
};
const TEAM_WAIT_LABELS: Readonly<Record<NonNullable<CreatorAnswers["handoffWait"]>, CopyPair>> = {
  "under-hour": ["1시간 미만", "Less than an hour"], "same-day": ["1시간 이상, 24시간 미만", "1 hour to less than 24 hours"],
  "one-two-days": ["24시간 이상, 3일 미만", "24 hours to less than 3 days"], "three-plus-days": ["3일 이상", "3 days or longer"],
  unknown: ["기록이 없어 모름", "No record to estimate from"], "not-applicable": ["아직 인계 경험 없음", "No handoffs yet"],
};
const TEAM_INTENT_LABELS: Readonly<Record<NonNullable<CreatorAnswers["collaborationIntent"]>, CopyPair>> = {
  yes: ["실제 회차에 사용해 보고 싶음", "Would like to use it for a real episode"],
  maybe: ["팀과 상의한 뒤 결정", "Would decide after discussing it with the team"],
  no: ["지금은 계획 없음", "Not planning to right now"],
};

const ReviewReplySchema = z.object({
  receiptId: z.string().uuid(),
  payload: CommunityParticipationPayloadSchema,
  createdAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }),
}).strict().refine((row) => Date.parse(row.expiresAt) > Date.parse(row.createdAt));

const ReviewPageSchema = z.object({
  items: z.array(ReviewReplySchema).max(TEAM_FEEDBACK_PAGE_SIZE),
}).strict().refine(({ items }) => new Set(items.map((row) => row.receiptId)).size === items.length);

function parseTeamFeedbackPage(input: unknown): TeamFeedbackPage {
  const page = ReviewPageSchema.parse(input);
  const records = page.items.flatMap((row): TeamFeedbackRecord[] => {
    if (row.payload.role !== "creator") return [];
    const a = row.payload.answers;
    if (!a.teamSize && !a.collaborationTools?.length && !a.collaborationPain && !a.handoffWait && !a.collaborationIntent) return [];
    return [{ receiptId: row.receiptId, createdAt: row.createdAt, answers: {
      teamSize: a.teamSize, collaborationTools: a.collaborationTools, collaborationPain: a.collaborationPain,
      handoffWait: a.handoffWait, collaborationIntent: a.collaborationIntent,
    } }];
  });
  const last = page.items.at(-1);
  return { records, receivedRecordCount: page.items.length, nextCursor: page.items.length === TEAM_FEEDBACK_PAGE_SIZE && last ? last.receiptId : null };
}

type TeamSizeFilter = "all" | "unanswered" | NonNullable<CreatorAnswers["teamSize"]>;
type TeamIntentFilter = "all" | "unanswered" | NonNullable<CreatorAnswers["collaborationIntent"]>;
type LoadState = { kind: "loading" } | { kind: "error" } | { kind: "forbidden" } | { kind: "loaded"; page: TeamFeedbackPage };
const REVIEW_BTN = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-medium border border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg disabled:opacity-50";

function FeedbackRecord({ record, position }: { readonly record: TeamFeedbackRecord; readonly position: number }) {
  const bt = useBilingual("ParticipationCollaborationReview");
  const titleId = useId();
  const a = record.answers;
  const unanswered = bt("미응답", "Not answered");
  const fields: readonly { label: string; value: string }[] = [
    { label: bt("제작 인원", "Reported creator count"), value: a.teamSize ? bt(...TEAM_SIZE_LABELS[a.teamSize]) : unanswered },
    { label: bt("의견·승인본 전달 방식", "Feedback and approval channels"), value: a.collaborationTools?.length ? a.collaborationTools.map((t) => bt(...TEAM_TOOL_LABELS[t])).join(" · ") : unanswered },
    { label: bt("자주 막히는 작업", "Common collaboration difficulty"), value: a.collaborationPain ? bt(...TEAM_PAIN_LABELS[a.collaborationPain]) : unanswered },
    { label: bt("평소 인계 대기 (추정)", "Usual handoff wait (estimate)"), value: a.handoffWait ? bt(...TEAM_WAIT_LABELS[a.handoffWait]) : unanswered },
    { label: bt("2주 내 사용 의사", "Intent to use within two weeks"), value: a.collaborationIntent ? bt(...TEAM_INTENT_LABELS[a.collaborationIntent]) : unanswered },
  ];
  return (
    <article aria-labelledby={titleId} className="min-w-0 space-y-3 rounded-xl border border-line bg-panel p-4 [overflow-wrap:anywhere]">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={titleId} className="font-semibold text-fg">{bt(`응답 ${position}`, `Reply ${position}`)}</h3>
        <time dateTime={record.createdAt} className="text-xs text-fg-2">{new Date(record.createdAt).toLocaleDateString(getCurrentUiLocale())}</time>
      </header>
      <dl className="grid min-w-0 gap-3 sm:grid-cols-2">
        {fields.map((f) => <div key={f.label}><dt className="text-xs font-semibold text-fg-2">{f.label}</dt><dd className="mt-1 text-sm text-fg">{f.value}</dd></div>)}
      </dl>
    </article>
  );
}

function FeedbackPage({ uid, loadPage }: { readonly uid: string; readonly loadPage: ParticipationCollaborationReviewProps["loadPage"] }) {
  const bt = useBilingual("ParticipationCollaborationReview");
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [cursors, setCursors] = useState<readonly (string | null)[]>([null]);
  const [attempt, setAttempt] = useState(0);
  const [teamSize, setTeamSize] = useState<TeamSizeFilter>("all");
  const [intent, setIntent] = useState<TeamIntentFilter>("all");
  const cursor = cursors.at(-1) ?? null;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setState({ kind: "loading" });
    void loadPage({ actorId: uid, limit: TEAM_FEEDBACK_PAGE_SIZE, before: cursor, signal: controller.signal })
      .then((res) => { if (active) setState(res.kind === "forbidden" ? { kind: "forbidden" } : { kind: "loaded", page: parseTeamFeedbackPage(res.data) }); })
      .catch(() => { if (active) setState({ kind: "error" }); });
    return () => { active = false; controller.abort(); };
  }, [uid, cursor, attempt, loadPage]);

  const page = state.kind === "loaded" ? state.page : null;
  const visible = page ? page.records.filter(({ answers: a }) =>
    (teamSize === "all" || (teamSize === "unanswered" ? a.teamSize === undefined : a.teamSize === teamSize))
    && (intent === "all" || (intent === "unanswered" ? a.collaborationIntent === undefined : a.collaborationIntent === intent)),
  ) : [];

  // 필터를 바꾸면 화면 낭독기도 결과 수를 듣는다. 수는 지금 페이지만 센 것이다.
  const summary = page
    ? bt(
      `${cursors.length}페이지 · 참여 응답 ${page.receivedRecordCount}건 중 협업 의견 ${page.records.length}건 · 조건에 맞는 것 ${visible.length}건`,
      `Page ${cursors.length} · ${page.records.length} of ${page.receivedRecordCount} replies on collaboration · ${visible.length} match`,
    )
    : state.kind === "loading" ? bt("의견을 불러오는 중", "Loading feedback") : null;

  return (
    <div className="space-y-4 pt-4" aria-busy={state.kind === "loading"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm tabular-nums text-fg-2">{summary}</p>
        <button type="button" disabled={state.kind === "loading"} onClick={() => { setCursors([null]); setAttempt((v) => v + 1); }} className={REVIEW_BTN}>
          <RefreshCw className="size-4 shrink-0" aria-hidden="true" />
          {bt("최신 응답 새로고침", "Refresh latest replies")}
        </button>
      </div>
      {state.kind === "forbidden" ? <p role="alert" className="rounded-xl border border-line bg-panel p-3 text-sm text-fg">{bt("관리자 권한을 확인하지 못했어요.", "Administrator access could not be verified.")}</p> : null}
      {state.kind === "error" ? <p role="alert" className="rounded-xl border border-line bg-panel p-3 text-sm text-fg">{bt("의견을 불러오지 못했어요.", "Feedback could not be loaded.")}</p> : null}
      {page ? (
        <>
          <div className="flex flex-wrap gap-3">
            <label className="grid flex-1 basis-52 gap-1 text-sm font-semibold text-fg-2">{bt("제작 인원 필터", "Creator count")}
              <select value={teamSize} onChange={(e) => setTeamSize(e.target.value as TeamSizeFilter)} className="min-h-11 rounded-xl border border-line bg-card px-3 text-sm text-fg">
                <option value="all">{bt("전체", "All")}</option><option value="unanswered">{bt("미응답", "Not answered")}</option>
                {COMMUNITY_PARTICIPATION_TEAM_SIZE_OPTIONS.map((v) => <option key={v} value={v}>{bt(...TEAM_SIZE_LABELS[v])}</option>)}
              </select>
            </label>
            <label className="grid flex-1 basis-52 gap-1 text-sm font-semibold text-fg-2">{bt("2주 내 사용 의사", "2-week intent")}
              <select value={intent} onChange={(e) => setIntent(e.target.value as TeamIntentFilter)} className="min-h-11 rounded-xl border border-line bg-card px-3 text-sm text-fg">
                <option value="all">{bt("전체", "All")}</option><option value="unanswered">{bt("미응답", "Not answered")}</option>
                {COMMUNITY_PARTICIPATION_INTENT_OPTIONS.map((v) => <option key={v} value={v}>{bt(...TEAM_INTENT_LABELS[v])}</option>)}
              </select>
            </label>
          </div>
          {visible.length === 0 ? <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2">{bt("조건에 맞는 협업 응답이 없어요.", "No collaboration replies match the filters.")}</p>
            : <div className="grid min-w-0 gap-3 xl:grid-cols-2">{visible.map((record, index) => <FeedbackRecord key={record.receiptId} record={record} position={index + 1} />)}</div>}
          <nav className="flex flex-wrap gap-2">
            <button type="button" disabled={cursors.length < 2} onClick={() => setCursors((v) => v.slice(0, -1))} className={REVIEW_BTN}>{bt("앞 페이지", "Previous page")}</button>
            <button type="button" disabled={!page.nextCursor} onClick={() => page.nextCursor && setCursors((v) => [...v, page.nextCursor])} className={REVIEW_BTN}>{bt("이전 응답 더 보기", "Older replies")}</button>
          </nav>
        </>
      ) : null}
    </div>
  );
}

export function ParticipationCollaborationReview({ currentUserId, verifiedAdministratorId, loadPage }: ParticipationCollaborationReviewProps) {
  const bt = useBilingual("ParticipationCollaborationReview");
  const titleId = useId();
  const [expanded, setExpanded] = useState(false);
  if (!currentUserId || currentUserId !== verifiedAdministratorId) return null;
  return (
    <section id="admin-team-collaboration-feedback" data-testid="admin-team-collaboration-feedback" aria-labelledby={titleId} className="min-w-0 rounded-2xl border border-line bg-card p-4 sm:p-5">
      <details className="group" onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg text-fg">
          <h2 id={titleId} className="text-lg font-bold">{bt("제작팀 협업 의견", "Production collaboration feedback")}</h2>
          <ChevronDown className="size-5 shrink-0 group-open:rotate-180" aria-hidden="true" />
        </summary>
        {expanded ? <FeedbackPage uid={currentUserId} loadPage={loadPage} /> : null}
      </details>
    </section>
  );
}
