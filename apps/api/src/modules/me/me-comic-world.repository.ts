import {
  emptyStudioComicWorldDocument,
  StudioComicWorldSnapshotSchema,
  type StudioComicWorldDocument,
  type StudioComicWorldSnapshot,
} from "@toonstudio/contracts/studio-comic-world";
import type { Pool } from "pg";

import { dbPool } from "../../platform/database";
import { normalizeComicWorldDocument } from "./me-comic-world-normalize";

export const ME_COMIC_WORLD_REPOSITORY = Symbol("ME_COMIC_WORLD_REPOSITORY");

export interface MeComicWorldRepository {
  get(ownerId: string): Promise<StudioComicWorldSnapshot>;
  save(ownerId: string, baseRevision: number, document: StudioComicWorldDocument): Promise<StudioComicWorldSnapshot | null>;
}

interface WorldRow {
  ownerId: string;
  revision: number;
  document: unknown;
  updatedAt: Date;
}

function snapshot(row: WorldRow): StudioComicWorldSnapshot {
  return StudioComicWorldSnapshotSchema.parse({ ...row, updatedAt: row.updatedAt.toISOString() });
}

/** 계정별 CAS와 장소의 정본 메타데이터를 같은 트랜잭션으로 갱신한다. */
export class PostgresMeComicWorldRepository implements MeComicWorldRepository {
  constructor(private readonly pool: Pick<Pool, "query" | "connect"> = dbPool) {}

  async get(ownerId: string): Promise<StudioComicWorldSnapshot> {
    const result = await this.pool.query<WorldRow>(
      'SELECT "ownerId", revision, document, "updatedAt" FROM public.comic_world_library WHERE "ownerId" = $1', [ownerId],
    );
    return result.rows[0] ? snapshot(result.rows[0]) : {
      ownerId, revision: 0, document: emptyStudioComicWorldDocument(), updatedAt: null,
    };
  }

  async save(ownerId: string, baseRevision: number, document: StudioComicWorldDocument): Promise<StudioComicWorldSnapshot | null> {
    const client = await this.pool.connect();
    let transactionOpen = false;
    try {
      await client.query("BEGIN");
      transactionOpen = true;
      const result = await client.query<WorldRow>(
        'SELECT "ownerId", revision, document, "updatedAt" FROM public.comic_world_library WHERE "ownerId" = $1 FOR UPDATE', [ownerId],
      );
      const row = result.rows[0];
      if ((row?.revision ?? 0) !== baseRevision) {
        await client.query("ROLLBACK"); transactionOpen = false;
        return null;
      }
      const previous = row ? snapshot(row).document : emptyStudioComicWorldDocument();
      const normalized = normalizeComicWorldDocument(document, previous, new Date().toISOString());
      const saved = row
        ? await client.query<WorldRow>(
          `UPDATE public.comic_world_library SET revision = revision + 1, document = $3::jsonb, "updatedAt" = clock_timestamp()
           WHERE "ownerId" = $1 AND revision = $2 RETURNING "ownerId", revision, document, "updatedAt"`,
          [ownerId, baseRevision, JSON.stringify(normalized)],
        )
        : await client.query<WorldRow>(
          `INSERT INTO public.comic_world_library ("ownerId", revision, document) VALUES ($1, 1, $2::jsonb)
           ON CONFLICT ("ownerId") DO NOTHING RETURNING "ownerId", revision, document, "updatedAt"`,
          [ownerId, JSON.stringify(normalized)],
        );
      const updated = saved.rows[0];
      if (!updated) {
        await client.query("ROLLBACK"); transactionOpen = false;
        return null;
      }
      const value = snapshot(updated);
      await client.query("COMMIT"); transactionOpen = false;
      return value;
    } catch (error) {
      if (transactionOpen) await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
}

export const meComicWorldRepositoryProvider = {
  provide: ME_COMIC_WORLD_REPOSITORY,
  useFactory: () => new PostgresMeComicWorldRepository(),
};
