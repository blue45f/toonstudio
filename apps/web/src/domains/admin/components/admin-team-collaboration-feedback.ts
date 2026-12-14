import {
  COMMUNITY_PARTICIPATION_INTENT_OPTIONS,
  COMMUNITY_PARTICIPATION_TEAM_SIZE_OPTIONS,
  CommunityParticipationPayloadSchema,
  type CommunityParticipationPayload,
} from "@toonstudio/contracts/community-participation";
import { z } from "zod";

export const ADMIN_TEAM_FEEDBACK_PAGE_SIZE = 100;
export const ADMIN_TEAM_SIZE_CHOICES = COMMUNITY_PARTICIPATION_TEAM_SIZE_OPTIONS;
export const ADMIN_TEAM_INTENT_CHOICES = COMMUNITY_PARTICIPATION_INTENT_OPTIONS;

type CreatorAnswers = Extract<CommunityParticipationPayload, { role: "creator" }>["answers"];
export type AdminTeamFeedbackAnswers = Pick<CreatorAnswers,
  "teamSize" | "collaborationTools" | "collaborationPain" | "handoffWait" | "collaborationIntent">;
type CopyPair = readonly [string, string];

export const ADMIN_TEAM_SIZE_LABELS: Readonly<Record<NonNullable<CreatorAnswers["teamSize"]>, CopyPair>> = {
  solo: ["혼자 제작", "Creating alone"],
  "2-3": ["2–3명", "2–3 people"],
  "4-6": ["4–6명", "4–6 people"],
  "7-10": ["7–10명", "7–10 people"],
  "11-plus": ["11명 이상", "11 or more people"],
  forming: ["팀 준비 중", "Still forming a team"],
};
export const ADMIN_TEAM_TOOL_LABELS: Readonly<Record<NonNullable<CreatorAnswers["collaborationTools"]>[number], CopyPair>> = {
  chat: ["메신저·채팅", "Messaging or chat"], email: ["이메일", "Email"],
  "shared-drive": ["공유 폴더·드라이브", "Shared folders or drives"],
  spreadsheet: ["표·문서", "Spreadsheets or documents"],
  "project-tool": ["제작·프로젝트 관리 도구", "Production or project tools"],
  "in-person": ["구두·대면", "Verbal or in person"],
  none: ["아직 주고받지 않음", "Not exchanging work yet"],
};
export const ADMIN_TEAM_PAIN_LABELS: Readonly<Record<NonNullable<CreatorAnswers["collaborationPain"]>, CopyPair>> = {
  "version-confusion": ["최신본·승인본 찾기", "Finding the latest or approved version"],
  "unclear-feedback": ["수정 위치·내용 파악", "Understanding where and what to change"],
  "approval-delay": ["검수·승인 기다리기", "Waiting for review or approval"],
  "handoff-context": ["다음 담당자에게 다시 설명", "Explaining the work again at handoff"],
  "role-ownership": ["담당·결정권 확인", "Knowing who owns the task or decision"],
  none: ["현재 큰 어려움 없음", "No major difficulty right now"],
  unsure: ["아직 모름", "Not sure yet"],
};
export const ADMIN_TEAM_WAIT_LABELS: Readonly<Record<NonNullable<CreatorAnswers["handoffWait"]>, CopyPair>> = {
  "under-hour": ["1시간 미만", "Less than an hour"],
  "same-day": ["1시간 이상, 24시간 미만", "1 hour to less than 24 hours"],
  "one-two-days": ["24시간 이상, 3일 미만", "24 hours to less than 3 days"],
  "three-plus-days": ["3일 이상", "3 days or longer"],
  unknown: ["기록이 없어 모름", "No record to estimate from"],
  "not-applicable": ["아직 인계 경험 없음", "No handoffs yet"],
};
export const ADMIN_TEAM_INTENT_LABELS: Readonly<Record<NonNullable<CreatorAnswers["collaborationIntent"]>, CopyPair>> = {
  yes: ["실제 회차에 사용해 보고 싶음", "Would like to use it for a real episode"],
  maybe: ["팀과 상의한 뒤 결정", "Would decide after discussing it with the team"],
  no: ["지금은 계획 없음", "Not planning to right now"],
};

const AdminReplySchema = z.object({
  receiptId: z.string().uuid(),
  payload: CommunityParticipationPayloadSchema,
  createdAt: z.string().datetime({ offset: true }),
  expiresAt: z.string().datetime({ offset: true }),
}).strict().refine((row) => Date.parse(row.expiresAt) > Date.parse(row.createdAt));
const AdminPageSchema = z.object({
  items: z.array(AdminReplySchema).max(ADMIN_TEAM_FEEDBACK_PAGE_SIZE),
}).strict().refine(({ items }) => new Set(items.map((row) => row.receiptId)).size === items.length);

export interface AdminTeamFeedbackRecord {
  readonly receiptId: string;
  readonly createdAt: string;
  readonly answers: AdminTeamFeedbackAnswers;
}
export interface AdminTeamFeedbackPage {
  readonly records: readonly AdminTeamFeedbackRecord[];
  readonly receivedRecordCount: number;
  readonly nextCursor: string | null;
}

/** 선택한 협업 문항이 있는 응답만 분류한다. 빈 배열·기존 공개 설문만으로 팀 응답을 추정하지 않는다. */
function hasCollaborationAnswer(answers: CreatorAnswers): boolean {
  return answers.teamSize !== undefined || Boolean(answers.collaborationTools?.length)
    || answers.collaborationPain !== undefined || answers.handoffWait !== undefined
    || answers.collaborationIntent !== undefined;
}

/** 조회 계약 전체를 검증한 뒤 화면에는 선택형 협업 답변만 남긴다. 연락처·자유 본문은 보관하지 않는다. */
export function parseAdminTeamFeedbackPage(input: unknown): AdminTeamFeedbackPage {
  const page = AdminPageSchema.parse(input);
  const records = page.items.flatMap((row): AdminTeamFeedbackRecord[] => {
    if (row.payload.role !== "creator" || !hasCollaborationAnswer(row.payload.answers)) return [];
    const answers = row.payload.answers;
    return [{ receiptId: row.receiptId, createdAt: row.createdAt, answers: {
      teamSize: answers.teamSize,
      collaborationTools: answers.collaborationTools,
      collaborationPain: answers.collaborationPain,
      handoffWait: answers.handoffWait,
      collaborationIntent: answers.collaborationIntent,
    } }];
  });
  const last = page.items[page.items.length - 1];
  return { records, receivedRecordCount: page.items.length,
    nextCursor: page.items.length === ADMIN_TEAM_FEEDBACK_PAGE_SIZE && last ? last.receiptId : null };
}

export type AdminTeamSizeFilter = "all" | "unanswered" | NonNullable<CreatorAnswers["teamSize"]>;
export type AdminTeamIntentFilter = "all" | "unanswered" | NonNullable<CreatorAnswers["collaborationIntent"]>;

export function isAdminTeamSizeFilter(value: string): value is AdminTeamSizeFilter {
  return value === "all" || value === "unanswered" || ADMIN_TEAM_SIZE_CHOICES.some((choice) => choice === value);
}
export function isAdminTeamIntentFilter(value: string): value is AdminTeamIntentFilter {
  return value === "all" || value === "unanswered" || ADMIN_TEAM_INTENT_CHOICES.some((choice) => choice === value);
}

export function filterAdminTeamFeedback(records: readonly AdminTeamFeedbackRecord[],
  filters: { readonly teamSize: AdminTeamSizeFilter; readonly intent: AdminTeamIntentFilter }): readonly AdminTeamFeedbackRecord[] {
  return records.filter(({ answers }) => (filters.teamSize === "all"
    || (filters.teamSize === "unanswered" ? answers.teamSize === undefined : answers.teamSize === filters.teamSize))
    && (filters.intent === "all"
      || (filters.intent === "unanswered" ? answers.collaborationIntent === undefined : answers.collaborationIntent === filters.intent)));
}
