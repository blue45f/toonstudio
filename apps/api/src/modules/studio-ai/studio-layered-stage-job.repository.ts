import { randomUUID } from "node:crypto";

import type {
  LayeredStageCommercialRights,
  LayeredStageGeneratedAsset,
  LayeredStageGenerationFailure,
  LayeredStageGenerationResponse,
} from "@toonstudio/contracts/layered-stage-pipeline";

export const STUDIO_LAYERED_STAGE_JOBS = Symbol("STUDIO_LAYERED_STAGE_JOBS");
const CLAIM_SECONDS = 90;

export interface LayeredStageJobStep {
  readonly id: string;
  readonly stage: LayeredStageGeneratedAsset["stage"];
  readonly view?: LayeredStageGeneratedAsset["view"];
  readonly modality?: LayeredStageGeneratedAsset["modality"];
  state: "pending" | "running" | "succeeded" | "failed" | "ambiguous";
  asset?: LayeredStageGeneratedAsset;
  failure?: LayeredStageGenerationFailure;
}

export interface LayeredStageJobPayload {
  readonly requestId: string;
  readonly operation: "region" | "character-sheet";
  readonly commercialRights: LayeredStageCommercialRights;
  readonly quality: LayeredStageGenerationResponse["quality"];
  readonly steps: LayeredStageJobStep[];
}

export interface LayeredStageJob {
  readonly id: string;
  readonly userId: string;
  readonly requestHash: string;
  readonly payload: LayeredStageJobPayload;
}

export type LayeredStageJobClaim =
  | { readonly kind: "acquired"; readonly job: LayeredStageJob; readonly token: string }
  | { readonly kind: "busy" | "replay"; readonly job: LayeredStageJob };

export interface LayeredStageJobRepository {
  ready(): Promise<void>;
  claim(input: {
    id: string; userId: string; keyHash: string; requestHash: string; payload: LayeredStageJobPayload;
  }): Promise<LayeredStageJobClaim>;
  renew(job: Pick<LayeredStageJob, "id" | "userId">, token: string): Promise<void>;
  checkpoint(job: LayeredStageJob, token: string): Promise<void>;
  release(job: LayeredStageJob, token: string): Promise<void>;
  get(userId: string, id: string): Promise<LayeredStageJob | null>;
}

interface SqlResult<Row> { readonly rows: Row[]; readonly rowCount: number | null }
interface SqlClient {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(text: string, values?: unknown[]): Promise<SqlResult<Row>>;
  release(): void;
}
export interface LayeredStageSqlPool {
  query<Row extends Record<string, unknown> = Record<string, unknown>>(text: string, values?: unknown[]): Promise<SqlResult<Row>>;
  connect(): Promise<SqlClient>;
}
interface JobRow extends Record<string, unknown> {
  id: string; user_id: string; request_hash: string; payload: LayeredStageJobPayload;
  active: boolean;
}

export class LayeredStageJobConflict extends Error {
  constructor(readonly code: "key-reused" | "user-busy" | "lease-lost") { super(code); }
}

function project(row: JobRow): LayeredStageJob {
  return { id: row.id, userId: row.user_id, requestHash: row.request_hash, payload: row.payload };
}

/** 만료된 실행을 다시 보내지 않는다. 제공자 수락 여부가 모호한 단계는 별도 명시 요청만 가능하다. */
export function recoverAbandonedLayeredStageSteps(payload: LayeredStageJobPayload): void {
  for (const step of payload.steps) {
    if (step.state !== "running") continue;
    step.state = "ambiguous";
    step.failure = {
      stage: step.stage, ...(step.view ? { view: step.view } : {}),
      ...(step.modality ? { modality: step.modality } : {}),
      code: "GENERATION_OUTCOME_UNKNOWN", retryable: false,
      message: "이전 요청의 제공자 처리 결과를 확인할 수 없어 자동으로 다시 생성하지 않았어요.",
    };
  }
}

export function hasRetryableLayeredStageSteps(payload: LayeredStageJobPayload): boolean {
  return payload.steps.some((step) => step.state === "pending" || (step.state === "failed" && step.failure?.retryable));
}

/** 소유자·입력 해시·fenced claim을 DB에서 검증한다. 원고/참조/프롬프트 원문은 보관하지 않는다. */
export class PostgresLayeredStageJobRepository implements LayeredStageJobRepository {
  constructor(private readonly pool: LayeredStageSqlPool) {}

  async ready(): Promise<void> {
    const result = await this.pool.query<{ relation: string | null }>(
      "SELECT to_regclass('public.studio_layered_stage_job')::text AS relation",
    );
    if (!result.rows[0]?.relation) throw new Error("layered-stage-schema-unavailable");
  }

  async claim(input: {
    id: string; userId: string; keyHash: string; requestHash: string; payload: LayeredStageJobPayload;
  }): Promise<LayeredStageJobClaim> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`layered-stage:${input.userId}`]);
      await client.query(
        `INSERT INTO public.studio_layered_stage_job (id, user_id, key_hash, request_hash, payload)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         ON CONFLICT (user_id, key_hash) DO NOTHING`,
        [input.id, input.userId, input.keyHash, input.requestHash, JSON.stringify(input.payload)],
      );
      const result = await client.query<JobRow>(
        `SELECT id, user_id, request_hash, payload, claim_until > clock_timestamp() AS active
         FROM public.studio_layered_stage_job WHERE user_id = $1 AND key_hash = $2 FOR UPDATE`,
        [input.userId, input.keyHash],
      );
      const row = result.rows[0];
      if (!row) throw new Error("layered-stage-job-unavailable");
      if (row.request_hash !== input.requestHash) throw new LayeredStageJobConflict("key-reused");
      const job = project(row);
      if (row.active) {
        await client.query("COMMIT");
        return { kind: "busy", job };
      }
      recoverAbandonedLayeredStageSteps(job.payload);
      if (!hasRetryableLayeredStageSteps(job.payload)) {
        await client.query(
          `UPDATE public.studio_layered_stage_job SET payload = $3::jsonb, claim_token = NULL, claim_until = NULL
           WHERE user_id = $1 AND id = $2`, [input.userId, job.id, JSON.stringify(job.payload)],
        );
        await client.query("COMMIT");
        return { kind: "replay", job };
      }
      const active = await client.query<{ id: string }>(
        `SELECT id FROM public.studio_layered_stage_job
         WHERE user_id = $1 AND id <> $2 AND claim_until > clock_timestamp() LIMIT 1`,
        [input.userId, job.id],
      );
      if (active.rows.length > 0) throw new LayeredStageJobConflict("user-busy");
      const token = randomUUID();
      await client.query(
        `UPDATE public.studio_layered_stage_job
         SET claim_token = $3, claim_until = clock_timestamp() + make_interval(secs => $4),
             payload = $5::jsonb, updated_at = clock_timestamp()
         WHERE user_id = $1 AND id = $2`,
        [input.userId, job.id, token, CLAIM_SECONDS, JSON.stringify(job.payload)],
      );
      await client.query("COMMIT");
      return { kind: "acquired", job, token };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  async renew(job: Pick<LayeredStageJob, "id" | "userId">, token: string): Promise<void> {
    const result = await this.pool.query(
      `UPDATE public.studio_layered_stage_job
       SET claim_until = clock_timestamp() + make_interval(secs => $4), updated_at = clock_timestamp()
       WHERE user_id = $1 AND id = $2 AND claim_token = $3 AND claim_until > clock_timestamp()`,
      [job.userId, job.id, token, CLAIM_SECONDS],
    );
    if (result.rowCount !== 1) throw new LayeredStageJobConflict("lease-lost");
  }

  async checkpoint(job: LayeredStageJob, token: string): Promise<void> {
    const result = await this.pool.query(
      `UPDATE public.studio_layered_stage_job
       SET payload = $4::jsonb, claim_until = clock_timestamp() + make_interval(secs => $5), updated_at = clock_timestamp()
       WHERE user_id = $1 AND id = $2 AND claim_token = $3 AND claim_until > clock_timestamp()`,
      [job.userId, job.id, token, JSON.stringify(job.payload), CLAIM_SECONDS],
    );
    if (result.rowCount !== 1) throw new LayeredStageJobConflict("lease-lost");
  }

  async release(job: LayeredStageJob, token: string): Promise<void> {
    const result = await this.pool.query(
      `UPDATE public.studio_layered_stage_job
       SET payload = $4::jsonb, claim_token = NULL, claim_until = NULL, updated_at = clock_timestamp()
       WHERE user_id = $1 AND id = $2 AND claim_token = $3`,
      [job.userId, job.id, token, JSON.stringify(job.payload)],
    );
    if (result.rowCount !== 1) throw new LayeredStageJobConflict("lease-lost");
  }

  async get(userId: string, id: string): Promise<LayeredStageJob | null> {
    const result = await this.pool.query<JobRow>(
      `SELECT id, user_id, request_hash, payload, claim_until > clock_timestamp() AS active
       FROM public.studio_layered_stage_job WHERE user_id = $1 AND id = $2`, [userId, id],
    );
    const row = result.rows[0];
    if (!row) return null;
    if (!row.active) recoverAbandonedLayeredStageSteps(row.payload);
    return project(row);
  }
}
