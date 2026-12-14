import {
  COMMUNITY_PARTICIPATION_RETENTION_DAYS,
  CommunityParticipationPayloadSchema,
  type CommunityParticipationPayload,
  type TeamCollaborationHandoffWaitCounts,
  type TeamCollaborationIntentCounts,
  type TeamCollaborationPainCounts,
  type TeamCollaborationTeamSizeCounts,
  type TeamCollaborationToolCounts,
} from "@toonstudio/contracts/community-participation";
import { z } from "zod";

import { dbPool } from "../../platform/database";

export interface ParticipationRecord {
  readonly submissionId: string;
  readonly payload: CommunityParticipationPayload;
  readonly requestHash: string;
  readonly withdrawalHash: string;
}

export interface ParticipationAdminRecord {
  readonly receiptId: string;
  readonly payload: CommunityParticipationPayload;
  readonly createdAt: string;
  readonly expiresAt: string;
}

export interface TeamCollaborationRawSummary {
  readonly totalResponses: number;
  readonly teamSizeCounts: TeamCollaborationTeamSizeCounts;
  readonly collaborationToolCounts: TeamCollaborationToolCounts;
  readonly collaborationPainCounts: TeamCollaborationPainCounts;
  readonly handoffWaitCounts: TeamCollaborationHandoffWaitCounts;
  readonly collaborationIntentCounts: TeamCollaborationIntentCounts;
}

export interface CommunityParticipationStore {
  ready(): Promise<void>;
  accept(record: ParticipationRecord): Promise<boolean>;
  withdraw(submissionId: string, withdrawalHash: string): Promise<boolean>;
  expire(): Promise<void>;
  list(limit: number, before?: string): Promise<ParticipationAdminRecord[]>;
  summarizeCollaboration(): Promise<TeamCollaborationRawSummary>;
}

export interface ParticipationSqlClient {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

const adminRowSchema = z.object({
  id: z.string().uuid(), payload: CommunityParticipationPayloadSchema,
  created_at: z.date(), expires_at: z.date(),
}).strict();

const intCount = z.number().int().min(0);
const collaborationSummaryRowSchema = z.object({
  total_responses: intCount,
  team_solo: intCount,
  team_2_3: intCount,
  team_4_6: intCount,
  team_7_10: intCount,
  team_11_plus: intCount,
  team_forming: intCount,
  pain_version_confusion: intCount,
  pain_unclear_feedback: intCount,
  pain_approval_delay: intCount,
  pain_handoff_context: intCount,
  pain_role_ownership: intCount,
  pain_none: intCount,
  pain_unsure: intCount,
  wait_under_hour: intCount,
  wait_same_day: intCount,
  wait_one_two_days: intCount,
  wait_three_plus_days: intCount,
  wait_unknown: intCount,
  wait_not_applicable: intCount,
  intent_yes: intCount,
  intent_maybe: intCount,
  intent_no: intCount,
  tool_chat: intCount,
  tool_email: intCount,
  tool_shared_drive: intCount,
  tool_spreadsheet: intCount,
  tool_project_tool: intCount,
  tool_in_person: intCount,
  tool_none: intCount,
}).strict();

/** 매개변수화된 SQL만 사용한다. 원문 철회 키와 IP는 저장하지 않는다. */
export function createCommunityParticipationStore(pool: ParticipationSqlClient): CommunityParticipationStore {
  return {
    async ready() {
      await pool.query(
        `SELECT id, payload, request_hash, withdrawal_hash, created_at, expires_at, erased_at
         FROM public.community_participation WHERE false`,
      );
    },

    async accept(record) {
      // 충돌 행을 잠근 뒤 동일 요청만 반환하므로 동시 재시도도 하나의 접수가 된다.
      // 이미 철회/만료된 ID는 다시 활성화하지 않는다.
      const result = await pool.query(
        `INSERT INTO public.community_participation
          (id, payload, request_hash, withdrawal_hash, expires_at)
         VALUES ($1::uuid, $2::jsonb, $3, $4, now() + $5::integer * interval '1 day')
         ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id
         WHERE community_participation.request_hash = EXCLUDED.request_hash
           AND community_participation.withdrawal_hash = EXCLUDED.withdrawal_hash
           AND community_participation.erased_at IS NULL
           AND community_participation.expires_at > now()
         RETURNING id`,
        [record.submissionId, JSON.stringify(record.payload), record.requestHash,
          record.withdrawalHash, COMMUNITY_PARTICIPATION_RETENTION_DAYS],
      );
      return result.rows.length === 1;
    },

    async withdraw(submissionId, withdrawalHash) {
      const result = await pool.query(
        `UPDATE public.community_participation
         SET payload = NULL, erased_at = COALESCE(erased_at, now())
         WHERE id = $1::uuid AND withdrawal_hash = $2 RETURNING id`,
        [submissionId, withdrawalHash],
      );
      return result.rows.length === 1;
    },

    async expire() {
      await pool.query(
        `UPDATE public.community_participation SET payload = NULL, erased_at = now()
         WHERE expires_at <= now() AND erased_at IS NULL`,
      );
    },

    async list(limit, before) {
      const result = await pool.query(
        `SELECT id, payload, created_at, expires_at FROM public.community_participation
         WHERE erased_at IS NULL AND expires_at > now()
           AND ($2::uuid IS NULL OR (created_at, id) < (
             SELECT created_at, id FROM public.community_participation WHERE id = $2::uuid
           ))
         ORDER BY created_at DESC, id DESC LIMIT $1`,
        [limit, before ?? null],
      );
      return result.rows.map((value) => {
        const row = adminRowSchema.parse(value);
        return { receiptId: row.id, payload: row.payload,
          createdAt: row.created_at.toISOString(), expiresAt: row.expires_at.toISOString() };
      });
    },

    async summarizeCollaboration() {
      // 연락처·자유입력·ID는 전혀 읽지 않고 허용된 팀 협업 설문 5개 범주만 합산한다.
      const result = await pool.query(
        `WITH active_team AS (
           SELECT payload->'answers' AS answers
           FROM public.community_participation
           WHERE erased_at IS NULL
             AND expires_at > now()
             AND payload->>'role' = 'creator'
             AND (
               (payload->'answers'->>'teamSize') IS NOT NULL
               OR (jsonb_typeof(payload->'answers'->'collaborationTools') = 'array'
                   AND jsonb_array_length(payload->'answers'->'collaborationTools') > 0)
               OR (payload->'answers'->>'collaborationPain') IS NOT NULL
               OR (payload->'answers'->>'handoffWait') IS NOT NULL
               OR (payload->'answers'->>'collaborationIntent') IS NOT NULL
             )
         ),
         scalar_counts AS (
           SELECT
             count(*)::int AS total_responses,
             count(*) FILTER (WHERE answers->>'teamSize' = 'solo')::int AS team_solo,
             count(*) FILTER (WHERE answers->>'teamSize' = '2-3')::int AS team_2_3,
             count(*) FILTER (WHERE answers->>'teamSize' = '4-6')::int AS team_4_6,
             count(*) FILTER (WHERE answers->>'teamSize' = '7-10')::int AS team_7_10,
             count(*) FILTER (WHERE answers->>'teamSize' = '11-plus')::int AS team_11_plus,
             count(*) FILTER (WHERE answers->>'teamSize' = 'forming')::int AS team_forming,
             count(*) FILTER (WHERE answers->>'collaborationPain' = 'version-confusion')::int AS pain_version_confusion,
             count(*) FILTER (WHERE answers->>'collaborationPain' = 'unclear-feedback')::int AS pain_unclear_feedback,
             count(*) FILTER (WHERE answers->>'collaborationPain' = 'approval-delay')::int AS pain_approval_delay,
             count(*) FILTER (WHERE answers->>'collaborationPain' = 'handoff-context')::int AS pain_handoff_context,
             count(*) FILTER (WHERE answers->>'collaborationPain' = 'role-ownership')::int AS pain_role_ownership,
             count(*) FILTER (WHERE answers->>'collaborationPain' = 'none')::int AS pain_none,
             count(*) FILTER (WHERE answers->>'collaborationPain' = 'unsure')::int AS pain_unsure,
             count(*) FILTER (WHERE answers->>'handoffWait' = 'under-hour')::int AS wait_under_hour,
             count(*) FILTER (WHERE answers->>'handoffWait' = 'same-day')::int AS wait_same_day,
             count(*) FILTER (WHERE answers->>'handoffWait' = 'one-two-days')::int AS wait_one_two_days,
             count(*) FILTER (WHERE answers->>'handoffWait' = 'three-plus-days')::int AS wait_three_plus_days,
             count(*) FILTER (WHERE answers->>'handoffWait' = 'unknown')::int AS wait_unknown,
             count(*) FILTER (WHERE answers->>'handoffWait' = 'not-applicable')::int AS wait_not_applicable,
             count(*) FILTER (WHERE answers->>'collaborationIntent' = 'yes')::int AS intent_yes,
             count(*) FILTER (WHERE answers->>'collaborationIntent' = 'maybe')::int AS intent_maybe,
             count(*) FILTER (WHERE answers->>'collaborationIntent' = 'no')::int AS intent_no
           FROM active_team
         ),
         tool_counts AS (
           SELECT
             count(*) FILTER (WHERE tool = 'chat')::int AS tool_chat,
             count(*) FILTER (WHERE tool = 'email')::int AS tool_email,
             count(*) FILTER (WHERE tool = 'shared-drive')::int AS tool_shared_drive,
             count(*) FILTER (WHERE tool = 'spreadsheet')::int AS tool_spreadsheet,
             count(*) FILTER (WHERE tool = 'project-tool')::int AS tool_project_tool,
             count(*) FILTER (WHERE tool = 'in-person')::int AS tool_in_person,
             count(*) FILTER (WHERE tool = 'none')::int AS tool_none
           FROM active_team
           CROSS JOIN LATERAL jsonb_array_elements_text(
             CASE
               WHEN jsonb_typeof(answers->'collaborationTools') = 'array' THEN answers->'collaborationTools'
               ELSE '[]'::jsonb
             END
           ) AS tool
         )
         SELECT scalar_counts.*, tool_counts.*
         FROM scalar_counts
         CROSS JOIN tool_counts`,
      );
      const row = collaborationSummaryRowSchema.parse(result.rows[0]);
      return {
        totalResponses: row.total_responses,
        teamSizeCounts: {
          solo: row.team_solo,
          "2-3": row.team_2_3,
          "4-6": row.team_4_6,
          "7-10": row.team_7_10,
          "11-plus": row.team_11_plus,
          forming: row.team_forming,
        },
        collaborationToolCounts: {
          chat: row.tool_chat,
          email: row.tool_email,
          "shared-drive": row.tool_shared_drive,
          spreadsheet: row.tool_spreadsheet,
          "project-tool": row.tool_project_tool,
          "in-person": row.tool_in_person,
          none: row.tool_none,
        },
        collaborationPainCounts: {
          "version-confusion": row.pain_version_confusion,
          "unclear-feedback": row.pain_unclear_feedback,
          "approval-delay": row.pain_approval_delay,
          "handoff-context": row.pain_handoff_context,
          "role-ownership": row.pain_role_ownership,
          none: row.pain_none,
          unsure: row.pain_unsure,
        },
        handoffWaitCounts: {
          "under-hour": row.wait_under_hour,
          "same-day": row.wait_same_day,
          "one-two-days": row.wait_one_two_days,
          "three-plus-days": row.wait_three_plus_days,
          unknown: row.wait_unknown,
          "not-applicable": row.wait_not_applicable,
        },
        collaborationIntentCounts: {
          yes: row.intent_yes,
          maybe: row.intent_maybe,
          no: row.intent_no,
        },
      };
    },
  };
}

export const dbCommunityParticipationStore = createCommunityParticipationStore(dbPool);
