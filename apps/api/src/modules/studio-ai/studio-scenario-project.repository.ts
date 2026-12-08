import { createHash } from "node:crypto";

import {
  scenarioNodeProjectResponseSchema, scenarioNodeDispatchResponseSchema, scenarioNodeProjectListResponseSchema,
  type ScenarioNodeDispatchResponse, type ScenarioNodeGraphDocument,
  type ScenarioNodeProjectListResponse, type ScenarioNodeProjectResponse,
} from "@toonstudio/contracts/scenario-node-pipeline";

export const STUDIO_SCENARIO_PROJECTS = Symbol("STUDIO_SCENARIO_PROJECTS");
interface SqlResult<Row> { rows: Row[]; rowCount: number | null }
interface SqlClient { query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<SqlResult<Row>>; release(): void }
export interface ScenarioSqlPool { query<Row extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<SqlResult<Row>>; connect(): Promise<SqlClient> }
interface ProjectRow extends Record<string, unknown> { graph: unknown; revision: string; updated_at: Date; graph_hash: string }
interface DispatchRow extends Record<string, unknown> { id: string; state: "submitting" | "accepted" | "unknown"; prompt_id: string | null; origin: string | null; request_hash: string }
export interface ScenarioDispatchInput { userId: string; projectId: string; revision: number; keyHash: string; requestHash: string }
export interface ScenarioProjectRepository {
  ready(): Promise<void>;
  get(userId: string, projectId: string): Promise<ScenarioNodeProjectResponse | null>;
  list(userId: string): Promise<ScenarioNodeProjectListResponse>;
  save(userId: string, graph: ScenarioNodeGraphDocument, expectedRevision: number): Promise<ScenarioNodeProjectResponse>;
  claimDispatch(input: ScenarioDispatchInput): Promise<ScenarioNodeDispatchResponse>;
  completeDispatch(userId: string, id: string, result: { promptId: string; origin: string } | null): Promise<ScenarioNodeDispatchResponse>;
  getDispatch(userId: string, id: string): Promise<ScenarioNodeDispatchResponse | null>;
}
export class ScenarioProjectConflict extends Error {
  constructor(readonly code: "revision-conflict" | "project-limit" | "key-reused" | "dispatch-busy" | "dispatch-limit" | "project-missing") { super(code); }
}
export function scenarioHash(value: string): string { return createHash("sha256").update(value, "utf8").digest("hex"); }
function project(row: ProjectRow): ScenarioNodeProjectResponse {
  return scenarioNodeProjectResponseSchema.parse({ graph: row.graph, revision: Number(row.revision), updatedAtIso: row.updated_at.toISOString() });
}
function dispatch(row: DispatchRow, replayed: boolean): ScenarioNodeDispatchResponse {
  return scenarioNodeDispatchResponseSchema.parse({ requestId: row.id, state: row.state, promptId: row.prompt_id, origin: row.origin, replayed, receiptStored: true });
}

/** 원고 CAS와 외부 제출 영수증만 저장한다. 제공자의 성공 여부가 모호하면 같은 키를 재제출하지 않는다. */
export class PostgresScenarioProjectRepository implements ScenarioProjectRepository {
  constructor(private readonly pool: ScenarioSqlPool) {}
  async ready(): Promise<void> {
    const result = await this.pool.query<{ project: string | null; dispatch: string | null }>("SELECT to_regclass('public.studio_scenario_project')::text AS project, to_regclass('public.studio_scenario_dispatch')::text AS dispatch");
    if (!result.rows[0]?.project || !result.rows[0]?.dispatch) throw new Error("scenario-schema-unavailable");
  }
  async get(userId: string, projectId: string): Promise<ScenarioNodeProjectResponse | null> {
    const result = await this.pool.query<ProjectRow>("SELECT graph, revision, updated_at, graph_hash FROM public.studio_scenario_project WHERE user_id = $1 AND project_id = $2", [userId, projectId]);
    return result.rows[0] ? project(result.rows[0]) : null;
  }
  async list(userId: string): Promise<ScenarioNodeProjectListResponse> {
    const result = await this.pool.query<{ project_id: string; title: string; revision: string; updated_at: Date }>("SELECT project_id, graph->>'title' AS title, revision, updated_at FROM public.studio_scenario_project WHERE user_id = $1 ORDER BY updated_at DESC, project_id LIMIT 100", [userId]);
    return scenarioNodeProjectListResponseSchema.parse({ projects: result.rows.map((row) => ({ projectId: row.project_id, title: row.title, revision: Number(row.revision), updatedAtIso: row.updated_at.toISOString() })) });
  }
  async save(userId: string, graph: ScenarioNodeGraphDocument, expectedRevision: number): Promise<ScenarioNodeProjectResponse> {
    const client = await this.pool.connect(); const serialized = JSON.stringify(graph); const hash = scenarioHash(serialized);
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`scenario-project:${userId}`]);
      const found = await client.query<ProjectRow>("SELECT graph, revision, updated_at, graph_hash FROM public.studio_scenario_project WHERE user_id = $1 AND project_id = $2 FOR UPDATE", [userId, graph.projectId]);
      const current = found.rows[0];
      if (current) {
        // 응답이 끊긴 동일 PUT의 재시도는 새 리비전을 만들지 않는다.
        if (Number(current.revision) === expectedRevision + 1 && current.graph_hash === hash) { await client.query("COMMIT"); return project(current); }
        if (Number(current.revision) !== expectedRevision) throw new ScenarioProjectConflict("revision-conflict");
      } else {
        if (expectedRevision !== 0) throw new ScenarioProjectConflict("project-missing");
        const count = await client.query<{ count: string }>("SELECT count(*) AS count FROM public.studio_scenario_project WHERE user_id = $1", [userId]);
        if (Number(count.rows[0]?.count) >= 100) throw new ScenarioProjectConflict("project-limit");
      }
      const result = current
        ? await client.query<ProjectRow>("UPDATE public.studio_scenario_project SET graph = $3::jsonb, graph_hash = $4, revision = revision + 1, updated_at = clock_timestamp() WHERE user_id = $1 AND project_id = $2 RETURNING graph, revision, updated_at, graph_hash", [userId, graph.projectId, serialized, hash])
        : await client.query<ProjectRow>("INSERT INTO public.studio_scenario_project (user_id, project_id, revision, graph, graph_hash) VALUES ($1, $2, 1, $3::jsonb, $4) RETURNING graph, revision, updated_at, graph_hash", [userId, graph.projectId, serialized, hash]);
      const saved = result.rows[0]; if (!saved) throw new Error("scenario-save-unavailable");
      const value = project(saved); await client.query("COMMIT"); return value;
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  }
  async claimDispatch(input: ScenarioDispatchInput): Promise<ScenarioNodeDispatchResponse> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`scenario-dispatch:${input.userId}`]);
      const previous = await client.query<DispatchRow>("SELECT id, request_hash, CASE WHEN state = 'submitting' AND created_at < clock_timestamp() - interval '60 seconds' THEN 'unknown' ELSE state END AS state, prompt_id, origin FROM public.studio_scenario_dispatch WHERE user_id = $1 AND key_hash = $2 FOR UPDATE", [input.userId, input.keyHash]);
      const old = previous.rows[0];
      if (old) {
        if (old.request_hash !== input.requestHash) throw new ScenarioProjectConflict("key-reused");
        await client.query("COMMIT"); return dispatch(old, true);
      }
      const source = await client.query<{ revision: string }>("SELECT revision FROM public.studio_scenario_project WHERE user_id = $1 AND project_id = $2 FOR SHARE", [input.userId, input.projectId]);
      if (!source.rows[0]) throw new ScenarioProjectConflict("project-missing");
      if (Number(source.rows[0].revision) !== input.revision) throw new ScenarioProjectConflict("revision-conflict");
      const budget = await client.query<{ active: string; recent: string }>("SELECT count(*) FILTER (WHERE state = 'submitting' AND created_at > clock_timestamp() - interval '60 seconds') AS active, count(*) AS recent FROM public.studio_scenario_dispatch WHERE user_id = $1 AND created_at > clock_timestamp() - interval '1 hour'", [input.userId]);
      if (Number(budget.rows[0]?.active) > 0) throw new ScenarioProjectConflict("dispatch-busy");
      if (Number(budget.rows[0]?.recent) >= 10) throw new ScenarioProjectConflict("dispatch-limit");
      const id = `sn_${scenarioHash(`${input.userId}:${input.keyHash}`)}`;
      const inserted = await client.query<DispatchRow>("INSERT INTO public.studio_scenario_dispatch (id, user_id, project_id, project_revision, key_hash, request_hash, state) VALUES ($1, $2, $3, $4, $5, $6, 'submitting') RETURNING id, request_hash, state, prompt_id, origin", [id, input.userId, input.projectId, input.revision, input.keyHash, input.requestHash]);
      const row = inserted.rows[0]; if (!row) throw new Error("scenario-dispatch-unavailable");
      await client.query("COMMIT"); return dispatch(row, false);
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  }
  async completeDispatch(userId: string, id: string, result: { promptId: string; origin: string } | null): Promise<ScenarioNodeDispatchResponse> {
    const saved = await this.pool.query<DispatchRow>("UPDATE public.studio_scenario_dispatch SET state = $3, prompt_id = $4, origin = $5, updated_at = clock_timestamp() WHERE user_id = $1 AND id = $2 AND state = 'submitting' RETURNING id, request_hash, state, prompt_id, origin", [userId, id, result ? "accepted" : "unknown", result?.promptId ?? null, result?.origin ?? null]);
    if (saved.rows[0]) return dispatch(saved.rows[0], false);
    const existing = await this.getDispatch(userId, id); if (!existing) throw new Error("scenario-receipt-unavailable"); return existing;
  }
  async getDispatch(userId: string, id: string): Promise<ScenarioNodeDispatchResponse | null> {
    const result = await this.pool.query<DispatchRow>("SELECT id, request_hash, CASE WHEN state = 'submitting' AND created_at < clock_timestamp() - interval '60 seconds' THEN 'unknown' ELSE state END AS state, prompt_id, origin FROM public.studio_scenario_dispatch WHERE user_id = $1 AND id = $2", [userId, id]);
    return result.rows[0] ? dispatch(result.rows[0], true) : null;
  }
}
