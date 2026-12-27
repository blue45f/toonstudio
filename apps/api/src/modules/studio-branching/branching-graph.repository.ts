import {
  BranchingGraphVisibilitySchema,
  BranchingNarrativeGraphSchema,
  type BranchingGraphVisibility,
  type BranchingNarrativeGraph,
} from "@toonstudio/contracts";
import type { Pool } from "pg";

import { dbPool } from "../../platform/database";
import type {
  BranchingGraphSnapshot,
  BranchingGraphSummary,
  PublicBranchingGraphSnapshot,
} from "./branching-graph.dto";

export const BRANCHING_GRAPH_REPOSITORY = Symbol("BRANCHING_GRAPH_REPOSITORY");

export class PublicGraphIdTakenError extends Error {
  constructor(readonly graphId: string) {
    super(`Public branching graph ID already taken: ${graphId}`);
    this.name = "PublicGraphIdTakenError";
  }
}

export interface SaveBranchingGraphInput {
  readonly userId: string;
  readonly graphId: string;
  readonly workId: string | null;
  readonly title: string;
  readonly expectedRevision: number;
  readonly graphVersion: string;
  readonly graph: BranchingNarrativeGraph;
  readonly graphBytes: number;
  readonly visibility: BranchingGraphVisibility;
}

export interface BranchingGraphRepository {
  listByUser(userId: string): Promise<readonly BranchingGraphSummary[]>;
  getByUserAndId(userId: string, graphId: string): Promise<BranchingGraphSnapshot | null>;
  getPublicById(graphId: string): Promise<PublicBranchingGraphSnapshot | null>;
  save(input: SaveBranchingGraphInput): Promise<BranchingGraphSnapshot | null>;
  deleteByUserAndId(userId: string, graphId: string): Promise<boolean>;
}

interface SummaryRow {
  graph_id: string;
  work_id: string | null;
  title: string;
  revision: string | number;
  graph_version: string;
  graph_bytes: number;
  visibility: string;
  updated_at: Date;
  created_at: Date;
}

interface SnapshotRow extends SummaryRow {
  graph: unknown;
}

const SUMMARY_COLUMNS =
  "graph_id, work_id, title, revision, graph_version, graph_bytes, visibility, updated_at, created_at";

function toSummary(row: SummaryRow): BranchingGraphSummary {
  return {
    graphId: row.graph_id,
    workId: row.work_id,
    title: row.title,
    revision: Number(row.revision),
    graphVersion: row.graph_version,
    graphBytes: Number(row.graph_bytes),
    visibility: BranchingGraphVisibilitySchema.parse(row.visibility),
    updatedAt: row.updated_at.toISOString(),
    createdAt: row.created_at.toISOString(),
  };
}

function toSnapshot(row: SnapshotRow): BranchingGraphSnapshot {
  return {
    ...toSummary(row),
    graph: BranchingNarrativeGraphSchema.parse(row.graph),
  };
}

function toPublicSnapshot(row: SnapshotRow): PublicBranchingGraphSnapshot {
  return {
    graphId: row.graph_id,
    title: row.title,
    revision: Number(row.revision),
    graphVersion: row.graph_version,
    visibility: "public",
    updatedAt: row.updated_at.toISOString(),
    graph: BranchingNarrativeGraphSchema.parse(row.graph),
  };
}

function isPublicIdUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; constraint?: unknown };
  return record.code === "23505"
    && (record.constraint === "studio_branching_graph_public_id_uidx"
      || String(record.constraint ?? "").includes("public_id"));
}

/**
 * 분기형 서사 그래프 PostgreSQL 저장소.
 * 비공개 조회·저장·삭제는 항상 user_id로 소유자를 제한하고,
 * 공개 조회는 visibility = 'public' 행만 user_id 없이 반환한다.
 */
export class PostgresBranchingGraphRepository implements BranchingGraphRepository {
  constructor(private readonly pool: Pick<Pool, "query"> = dbPool) {}

  async listByUser(userId: string): Promise<readonly BranchingGraphSummary[]> {
    const result = await this.pool.query<SummaryRow>(
      `SELECT ${SUMMARY_COLUMNS}
       FROM public.studio_branching_graph
       WHERE user_id = $1
       ORDER BY updated_at DESC, graph_id ASC
       LIMIT 100`,
      [userId],
    );
    return result.rows.map(toSummary);
  }

  async getByUserAndId(userId: string, graphId: string): Promise<BranchingGraphSnapshot | null> {
    const result = await this.pool.query<SnapshotRow>(
      `SELECT ${SUMMARY_COLUMNS}, graph
       FROM public.studio_branching_graph
       WHERE user_id = $1 AND graph_id = $2`,
      [userId, graphId],
    );
    const row = result.rows[0];
    return row ? toSnapshot(row) : null;
  }

  async getPublicById(graphId: string): Promise<PublicBranchingGraphSnapshot | null> {
    const result = await this.pool.query<SnapshotRow>(
      `SELECT ${SUMMARY_COLUMNS}, graph
       FROM public.studio_branching_graph
       WHERE graph_id = $1 AND visibility = 'public'
       LIMIT 1`,
      [graphId],
    );
    const row = result.rows[0];
    return row ? toPublicSnapshot(row) : null;
  }

  async save(input: SaveBranchingGraphInput): Promise<BranchingGraphSnapshot | null> {
    const payload = JSON.stringify(input.graph);
    try {
      const result = input.expectedRevision === 0
        ? await this.pool.query<SnapshotRow>(
            `INSERT INTO public.studio_branching_graph
               (user_id, graph_id, work_id, title, revision, graph_version, graph, graph_bytes, visibility)
             VALUES ($1, $2, $3, $4, 1, $5, $6::jsonb, $7, $8)
             ON CONFLICT (user_id, graph_id) DO NOTHING
             RETURNING ${SUMMARY_COLUMNS}, graph`,
            [
              input.userId,
              input.graphId,
              input.workId,
              input.title,
              input.graphVersion,
              payload,
              input.graphBytes,
              input.visibility,
            ],
          )
        : await this.pool.query<SnapshotRow>(
            `UPDATE public.studio_branching_graph
             SET work_id = $4,
                 title = $5,
                 revision = revision + 1,
                 graph_version = $6,
                 graph = $7::jsonb,
                 graph_bytes = $8,
                 visibility = $9,
                 updated_at = clock_timestamp()
             WHERE user_id = $1 AND graph_id = $2 AND revision = $3
             RETURNING ${SUMMARY_COLUMNS}, graph`,
            [
              input.userId,
              input.graphId,
              input.expectedRevision,
              input.workId,
              input.title,
              input.graphVersion,
              payload,
              input.graphBytes,
              input.visibility,
            ],
          );
      const row = result.rows[0];
      return row ? toSnapshot(row) : null;
    } catch (error) {
      if (isPublicIdUniqueViolation(error)) {
        throw new PublicGraphIdTakenError(input.graphId);
      }
      throw error;
    }
  }

  async deleteByUserAndId(userId: string, graphId: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM public.studio_branching_graph
       WHERE user_id = $1 AND graph_id = $2`,
      [userId, graphId],
    );
    return (result.rowCount ?? 0) > 0;
  }
}

export const branchingGraphRepositoryProvider = {
  provide: BRANCHING_GRAPH_REPOSITORY,
  useFactory: () => new PostgresBranchingGraphRepository(),
};
