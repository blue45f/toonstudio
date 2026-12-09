import {
  COMMUNITY_PARTICIPATION_RETENTION_DAYS,
  CommunityParticipationPayloadSchema,
  type CommunityParticipationPayload,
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

export interface CommunityParticipationStore {
  ready(): Promise<void>;
  accept(record: ParticipationRecord): Promise<boolean>;
  withdraw(submissionId: string, withdrawalHash: string): Promise<boolean>;
  expire(): Promise<void>;
  list(limit: number, before?: string): Promise<ParticipationAdminRecord[]>;
}

export interface ParticipationSqlClient {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

const adminRowSchema = z.object({
  id: z.string().uuid(), payload: CommunityParticipationPayloadSchema,
  created_at: z.date(), expires_at: z.date(),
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
  };
}

export const dbCommunityParticipationStore = createCommunityParticipationStore(dbPool);
