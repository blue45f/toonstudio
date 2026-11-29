import { dbPool } from "../../platform/database";

import { STUDIO_AI_CLOUDFLARE_REFERENCE_IMAGE_MODEL_IDS } from "./studio-ai-capabilities";
import { STUDIO_AI_REFERENCE_IMAGE_BUDGET_UNITS } from "./studio-ai-image-budget";

import type {
  StudioAiImageBudgetStore,
  StudioAiImageBudgetUsage,
  StudioAiImageUsageRecord,
} from "./studio-ai-image-budget";

interface ImageBudgetRow extends Record<string, unknown> {
  ledgerReady: boolean | null;
  userImages: number | string | null;
  globalUnits: number | string | null;
}

export interface StudioAiImageBudgetPool {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: Row[] }>;
}

/** 원장 task 제약 안의 이미지 작업 값. 마이그레이션 0135가 제약에 이 값을 더한다. */
export const STUDIO_AI_IMAGE_LEDGER_TASK = "image";

/**
 * 원장이 이미지 작업을 허용하는지(task 제약, 0135)와 오늘(UTC, DB 시계) 이미지 장수를 한 번에 읽는다.
 * 그림을 만들기 전에 확정 거절된 호출(할당 소진 provider_rate_limited·설명 거절 content_filtered)은 세지 않고,
 * 처리 여부를 모르는 호출(시간 초과·연결 끊김·취소·5xx)은 만들어졌을 수 있어 센다. 같은 사용자의 동시 요청은
 * admission lease가 하나로 묶으므로, 서비스 전체 상한은 동시에 진행 중인 요청 수만큼만 넘칠 수 있다.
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
`;

function count(value: unknown): number {
  const parsed = typeof value === "string" ? Number(value) : value;
  return typeof parsed === "number" && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

export class PostgresStudioAiImageBudgetStore implements StudioAiImageBudgetStore {
  constructor(
    private readonly pool: StudioAiImageBudgetPool = dbPool as unknown as StudioAiImageBudgetPool,
  ) {}

  async todayUsage(userId: string): Promise<StudioAiImageBudgetUsage> {
    const result = await this.pool.query<ImageBudgetRow>(IMAGE_BUDGET_SQL, [
      userId,
      `'${STUDIO_AI_IMAGE_LEDGER_TASK}'`,
      STUDIO_AI_IMAGE_LEDGER_TASK,
      [...STUDIO_AI_CLOUDFLARE_REFERENCE_IMAGE_MODEL_IDS],
      STUDIO_AI_REFERENCE_IMAGE_BUDGET_UNITS,
    ]);
    const row = result.rows[0];
    return {
      ledgerReady: row?.ledgerReady === true,
      userImages: count(row?.userImages),
      globalUnits: count(row?.globalUnits),
    };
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
}
