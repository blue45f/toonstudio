import { dbPool } from "../../platform/database";

import { STUDIO_AI_CLOUDFLARE_REFERENCE_IMAGE_MODEL_IDS } from "./studio-ai-capabilities";
import {
  STUDIO_AI_REFERENCE_IMAGE_BUDGET_UNITS,
  studioAiImageBudgetDecision,
} from "./studio-ai-image-budget";

import type {
  StudioAiImageBudgetReserveInput,
  StudioAiImageBudgetReserveResult,
  StudioAiImageBudgetStore,
  StudioAiImageBudgetUsage,
  StudioAiImageUsageRecord,
} from "./studio-ai-image-budget";

interface ImageBudgetRow extends Record<string, unknown> {
  ledgerReady: boolean | null;
  userImages: number | string | null;
  globalUnits: number | string | null;
}

interface QueryRunner {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Row[] }>;
}

export interface StudioAiImageBudgetClient extends QueryRunner {
  release(): void;
}

export interface StudioAiImageBudgetPool extends QueryRunner {
  connect?(): Promise<StudioAiImageBudgetClient>;
}

/** 원장 task 제약 안의 이미지 작업 값. 마이그레이션 0135가 제약에 이 값을 더한다. */
export const STUDIO_AI_IMAGE_LEDGER_TASK = "image";

/** 전역 일일 이미지 예산 검사·예약을 트랜잭션 단위로 직렬화하는 advisory lock 키. */
export const STUDIO_AI_IMAGE_BUDGET_LOCK_KEY = 761903443;

/**
 * 원장이 이미지 작업을 허용하는지(task 제약, 0135)와 오늘(UTC, DB 시계) 이미지 장수를 한 번에 읽는다.
 * 그림을 만들기 전에 확정 거절된 호출(할당 소진 provider_rate_limited·설명 거절 content_filtered)은 세지 않고,
 * 처리 여부를 모르는 호출(시간 초과·연결 끊김·취소·5xx)은 만들어졌을 수 있어 센다. `reserve()`는
 * advisory lock 안에서 이 조회와 보수적 예약 행 삽입을 원자적으로 실행해 다중 사용자 동시 초과를 막는다.
 * 서비스 전체 예산은 참조 이미지 모델($4) 행을 $5 단위로 센다(사용자 장수는 한 장씩).
 */
const IMAGE_BUDGET_SQL = `
WITH day_start AS (
  SELECT ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date)::timestamp AT TIME ZONE 'UTC' AS "startedAt"
), readiness AS (
  SELECT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint AS constraint_record
    WHERE constraint_record.conrelid = to_regclass('public.studio_ai_usage_ledger')
      AND constraint_record.conname = 'studio_ai_usage_task_check'
      AND constraint_record.contype = 'c'
      AND constraint_record.convalidated
      AND position($2 IN pg_catalog.pg_get_constraintdef(constraint_record.oid, true)) > 0
  ) AS "ledgerReady"
), usage AS (
  SELECT
    COUNT(*) FILTER (
      WHERE ledger."userId" = $1 AND ledger.status NOT IN ('provider_rate_limited', 'content_filtered')
    )::integer AS "userImages",
    COALESCE(SUM(CASE WHEN ledger.model = ANY($4::text[]) THEN $5::integer ELSE 1 END) FILTER (
      WHERE ledger.status NOT IN ('provider_rate_limited', 'content_filtered')
    ), 0)::integer AS "globalUnits"
  FROM studio_ai_usage_ledger AS ledger, day_start
  WHERE ledger.task = $3
    AND ledger."startedAt" >= day_start."startedAt"
)
SELECT readiness."ledgerReady", usage."userImages", usage."globalUnits"
FROM readiness, usage
`;

const INSERT_IMAGE_LEDGER_SQL = `
INSERT INTO studio_ai_usage_ledger (
  "userId", task, provider, model, "attemptCount", status,
  "promptTokens", "completionTokens", "totalTokens",
  "startedAt", "finishedAt", "createdAt"
)
VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL, NULL, $7, $8, CURRENT_TIMESTAMP)
RETURNING id::text AS id
`;

const FINALIZE_IMAGE_LEDGER_SQL = `
UPDATE studio_ai_usage_ledger
SET
  provider = $3,
  model = $4,
  "attemptCount" = $5,
  status = $6,
  "finishedAt" = GREATEST("startedAt", $7)
WHERE id = $1
  AND "userId" = $2
  AND task = $8
`;

const RELEASE_IMAGE_LEDGER_SQL = `
DELETE FROM studio_ai_usage_ledger
WHERE id = $1
  AND task = $2
`;

function count(value: unknown): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function parseUsageRow(row: ImageBudgetRow | undefined): StudioAiImageBudgetUsage {
  return {
    ledgerReady: row?.ledgerReady === true,
    userImages: count(row?.userImages),
    globalUnits: count(row?.globalUnits),
  };
}

function usageParams(userId: string): unknown[] {
  return [
    userId,
    `'${STUDIO_AI_IMAGE_LEDGER_TASK}'`,
    STUDIO_AI_IMAGE_LEDGER_TASK,
    [...STUDIO_AI_CLOUDFLARE_REFERENCE_IMAGE_MODEL_IDS],
    STUDIO_AI_REFERENCE_IMAGE_BUDGET_UNITS,
  ];
}

export class PostgresStudioAiImageBudgetStore implements StudioAiImageBudgetStore {
  constructor(
    private readonly pool: StudioAiImageBudgetPool = dbPool as unknown as StudioAiImageBudgetPool,
  ) {}

  async todayUsage(userId: string): Promise<StudioAiImageBudgetUsage> {
    const result = await this.pool.query<ImageBudgetRow>(IMAGE_BUDGET_SQL, usageParams(userId));
    return parseUsageRow(result.rows[0]);
  }

  async record(input: StudioAiImageUsageRecord): Promise<void> {
    await this.pool.query(INSERT_IMAGE_LEDGER_SQL, [
      input.userId,
      STUDIO_AI_IMAGE_LEDGER_TASK,
      input.provider,
      input.model,
      Math.min(9, Math.max(1, input.attemptCount)),
      input.status,
      input.startedAt,
      input.finishedAt,
    ]);
  }

  async reserve(input: StudioAiImageBudgetReserveInput): Promise<StudioAiImageBudgetReserveResult> {
    if (!this.pool.connect) {
      throw new Error("원자적 이미지 예산을 예약하려면 DB pool.connect()가 필요해요.");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_catalog.pg_advisory_xact_lock($1)", [STUDIO_AI_IMAGE_BUDGET_LOCK_KEY]);
      const usageResult = await client.query<ImageBudgetRow>(IMAGE_BUDGET_SQL, usageParams(input.userId));
      const usageBefore = parseUsageRow(usageResult.rows[0]);
      const decision = studioAiImageBudgetDecision(usageBefore, input.limits, input.requestUnits);
      if (decision !== "allowed") {
        await client.query("COMMIT");
        return { id: null, decision, usageBefore };
      }
      const inserted = await client.query<{ id: string }>(INSERT_IMAGE_LEDGER_SQL, [
        input.userId,
        STUDIO_AI_IMAGE_LEDGER_TASK,
        input.provider,
        input.model,
        1,
        "network_error",
        input.startedAt,
        input.startedAt,
      ]);
      const id = inserted.rows[0]?.id;
      if (!id) throw new Error("이미지 원장 예약 행 ID를 받지 못했어요.");
      await client.query("COMMIT");
      return { id, decision: "allowed", usageBefore };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async finalizeReservation(reservationId: string, input: StudioAiImageUsageRecord): Promise<void> {
    await this.pool.query(FINALIZE_IMAGE_LEDGER_SQL, [
      reservationId,
      input.userId,
      input.provider,
      input.model,
      Math.min(9, Math.max(1, input.attemptCount)),
      input.status,
      input.finishedAt,
      STUDIO_AI_IMAGE_LEDGER_TASK,
    ]);
  }

  async releaseReservation(reservationId: string): Promise<void> {
    await this.pool.query(RELEASE_IMAGE_LEDGER_SQL, [reservationId, STUDIO_AI_IMAGE_LEDGER_TASK]);
  }
}
