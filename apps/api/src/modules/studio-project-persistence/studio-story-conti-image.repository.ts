import {
  STUDIO_STORY_CONTI_IMAGE_PROJECT_MAX_BYTES,
  STUDIO_STORY_CONTI_IMAGE_PROJECT_MAX_COUNT,
  StudioStoryContiDocumentSchema,
  type StudioStoryContiDocument,
} from "@toonstudio/contracts/studio-story-conti-persistence";
import type { Pool, PoolClient } from "pg";

import { dbPool } from "../../platform/database";
import type { StudioProjectDocumentSnapshot } from "./studio-project-persistence.dto";

export const STUDIO_STORY_CONTI_IMAGE_REPOSITORY = Symbol(
  "STUDIO_STORY_CONTI_IMAGE_REPOSITORY",
);

export interface StudioStoryContiImageRow {
  readonly ownerId: string;
  readonly projectId: string;
  readonly digest: string;
  readonly contentType: string;
  readonly byteLength: number;
  readonly providerId: string | null;
  readonly createdAt: string;
  readonly lastReferencedAt: string;
}

export interface StudioStoryContiImageSweepCandidate
  extends StudioStoryContiImageRow {
  /**
   * 같은 digest를 다른 이름공간이 아직 참조하거나 최근에 썼는지 여부.
   * 참이면 이 행만 지우고 오브젝트는 보존한다.
   */
  readonly sharedWithLive: boolean;
}

export type SaveStudioStoryContiResult =
  | {
      readonly status: "saved";
      readonly snapshot: StudioProjectDocumentSnapshot<"story-conti">;
    }
  | { readonly status: "conflict" }
  | { readonly status: "missing"; readonly missingDigests: readonly string[] };

export interface StudioStoryContiImageRepository {
  findImages(
    ownerId: string,
    projectId: string,
    digests: readonly string[],
  ): Promise<readonly StudioStoryContiImageRow[]>;
  getImage(
    ownerId: string,
    projectId: string,
    digest: string,
  ): Promise<StudioStoryContiImageRow | null>;
  usage(
    ownerId: string,
    projectId: string,
  ): Promise<{ readonly count: number; readonly totalBytes: number }>;
  recordImage(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly digest: string;
    readonly contentType: string;
    readonly byteLength: number;
    readonly providerId: string | null;
  }): Promise<
    | { readonly status: "recorded"; readonly row: StudioStoryContiImageRow; readonly created: boolean }
    | { readonly status: "quota-exceeded" }
  >;
  saveDocumentWithRefs(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly baseRevision: number;
    readonly document: StudioStoryContiDocument;
    readonly digests: readonly string[];
  }): Promise<SaveStudioStoryContiResult>;
  listSweepCandidates(
    cutoff: Date,
    limit: number,
  ): Promise<readonly StudioStoryContiImageSweepCandidate[]>;
  /**
   * 유예 기준과 현재 문서 참조를 삭제 시점에 다시 확인하며 지운다.
   * 후보 조회 뒤에 저장이 참조를 되살렸으면 그 행은 남는다.
   */
  deleteImageRows(
    rows: readonly Pick<
      StudioStoryContiImageRow,
      "ownerId" | "projectId" | "digest"
    >[],
    cutoff: Date,
  ): Promise<number>;
}

interface ImageRow {
  owner_id: string;
  project_id: string;
  digest: string;
  content_type: string;
  byte_length: string | number;
  provider_id: string | null;
  created_at: Date;
  last_referenced_at: Date;
  shared_with_live?: boolean;
}

const IMAGE_COLUMNS =
  "owner_id, project_id, digest, content_type, byte_length, provider_id, created_at, last_referenced_at";

function imageRow(row: ImageRow): StudioStoryContiImageRow {
  return {
    ownerId: row.owner_id,
    projectId: row.project_id,
    digest: row.digest,
    contentType: row.content_type,
    byteLength: Number(row.byte_length),
    providerId: row.provider_id,
    createdAt: row.created_at.toISOString(),
    lastReferencedAt: row.last_referenced_at.toISOString(),
  };
}

type Queryable = Pick<PoolClient, "query">;

/**
 * 콘티 이미지 참조 원장. 바이트는 오브젝트 스토리지에 있고 여기서는
 * 이름공간별 참조 행, 프로젝트 쿼터, 문서 저장과의 원자성만 맡는다.
 */
export class PostgresStudioStoryContiImageRepository
  implements StudioStoryContiImageRepository
{
  constructor(
    private readonly pool: Pick<Pool, "query" | "connect"> = dbPool,
  ) {}

  private async transaction<T>(
    run: (client: Queryable) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await run(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async findImages(
    ownerId: string,
    projectId: string,
    digests: readonly string[],
  ): Promise<readonly StudioStoryContiImageRow[]> {
    if (digests.length === 0) return [];
    const result = await this.pool.query<ImageRow>(
      `SELECT ${IMAGE_COLUMNS} FROM public.studio_story_conti_image
       WHERE owner_id = $1 AND project_id = $2 AND digest = ANY($3::text[])`,
      [ownerId, projectId, [...digests]],
    );
    return result.rows.map(imageRow);
  }

  async getImage(ownerId: string, projectId: string, digest: string) {
    const rows = await this.findImages(ownerId, projectId, [digest]);
    return rows[0] ?? null;
  }

  async usage(ownerId: string, projectId: string) {
    const result = await this.pool.query<{
      count: string;
      total_bytes: string | null;
    }>(
      `SELECT count(*)::text AS count,
              COALESCE(sum(byte_length), 0)::text AS total_bytes
       FROM public.studio_story_conti_image
       WHERE owner_id = $1 AND project_id = $2`,
      [ownerId, projectId],
    );
    const row = result.rows[0];
    return {
      count: Number(row?.count ?? 0),
      totalBytes: Number(row?.total_bytes ?? 0),
    };
  }

  async recordImage(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly digest: string;
    readonly contentType: string;
    readonly byteLength: number;
    readonly providerId: string | null;
  }) {
    return this.transaction(async (client) => {
      // 쿼터 판정과 삽입 사이의 경합을 이름공간 단위로 직렬화한다.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`${input.ownerId}:${input.projectId}`],
      );
      const existing = await client.query<ImageRow>(
        `UPDATE public.studio_story_conti_image
         SET last_referenced_at = clock_timestamp(),
             provider_id = COALESCE(provider_id, $4)
         WHERE owner_id = $1 AND project_id = $2 AND digest = $3
         RETURNING ${IMAGE_COLUMNS}`,
        [input.ownerId, input.projectId, input.digest, input.providerId],
      );
      if (existing.rows[0]) {
        return {
          status: "recorded" as const,
          row: imageRow(existing.rows[0]),
          created: false,
        };
      }
      const usage = await client.query<{
        count: string;
        total_bytes: string | null;
      }>(
        `SELECT count(*)::text AS count,
                COALESCE(sum(byte_length), 0)::text AS total_bytes
         FROM public.studio_story_conti_image
         WHERE owner_id = $1 AND project_id = $2`,
        [input.ownerId, input.projectId],
      );
      const count = Number(usage.rows[0]?.count ?? 0);
      const totalBytes = Number(usage.rows[0]?.total_bytes ?? 0);
      if (
        count + 1 > STUDIO_STORY_CONTI_IMAGE_PROJECT_MAX_COUNT
        || totalBytes + input.byteLength
          > STUDIO_STORY_CONTI_IMAGE_PROJECT_MAX_BYTES
      ) {
        return { status: "quota-exceeded" as const };
      }
      const inserted = await client.query<ImageRow>(
        `INSERT INTO public.studio_story_conti_image
           (owner_id, project_id, digest, content_type, byte_length, provider_id)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING ${IMAGE_COLUMNS}`,
        [
          input.ownerId,
          input.projectId,
          input.digest,
          input.contentType,
          input.byteLength,
          input.providerId,
        ],
      );
      return {
        status: "recorded" as const,
        row: imageRow(inserted.rows[0] as ImageRow),
        created: true,
      };
    });
  }

  async saveDocumentWithRefs(input: {
    readonly ownerId: string;
    readonly projectId: string;
    readonly baseRevision: number;
    readonly document: StudioStoryContiDocument;
    readonly digests: readonly string[];
  }): Promise<SaveStudioStoryContiResult> {
    return this.transaction(async (client) => {
      // 참조 행 존재 검증, 문서 저장, 참조 시각 갱신을 한 트랜잭션으로
      // 묶는다. 행이 없으면 문서를 저장하지 않고 빠진 digest를 알린다.
      const found = input.digests.length === 0
        ? []
        : (await client.query<{ digest: string }>(
            `SELECT digest FROM public.studio_story_conti_image
             WHERE owner_id = $1 AND project_id = $2
               AND digest = ANY($3::text[])
             FOR UPDATE`,
            [input.ownerId, input.projectId, [...input.digests]],
          )).rows.map((row) => row.digest);
      const foundSet = new Set(found);
      const missingDigests = input.digests.filter(
        (digest) => !foundSet.has(digest),
      );
      if (missingDigests.length > 0) {
        return { status: "missing" as const, missingDigests };
      }
      const payload = JSON.stringify(input.document);
      const result = input.baseRevision === 0
        ? await client.query<{
            owner_id: string;
            project_id: string;
            revision: number;
            document: unknown;
            updated_at: Date;
          }>(
            `INSERT INTO public.studio_story_conti_document
               (owner_id, project_id, revision, document)
             VALUES ($1, $2, 1, $3::jsonb)
             ON CONFLICT (owner_id, project_id) DO NOTHING
             RETURNING owner_id, project_id, revision, document, updated_at`,
            [input.ownerId, input.projectId, payload],
          )
        : await client.query<{
            owner_id: string;
            project_id: string;
            revision: number;
            document: unknown;
            updated_at: Date;
          }>(
            `UPDATE public.studio_story_conti_document
             SET revision = revision + 1, document = $4::jsonb,
                 updated_at = clock_timestamp()
             WHERE owner_id = $1 AND project_id = $2 AND revision = $3
             RETURNING owner_id, project_id, revision, document, updated_at`,
            [input.ownerId, input.projectId, input.baseRevision, payload],
          );
      const row = result.rows[0];
      if (!row) return { status: "conflict" as const };
      if (input.digests.length > 0) {
        await client.query(
          `UPDATE public.studio_story_conti_image
           SET last_referenced_at = clock_timestamp()
           WHERE owner_id = $1 AND project_id = $2
             AND digest = ANY($3::text[])`,
          [input.ownerId, input.projectId, [...input.digests]],
        );
      }
      return {
        status: "saved" as const,
        snapshot: {
          ownerId: row.owner_id,
          projectId: row.project_id,
          revision: row.revision,
          document: StudioStoryContiDocumentSchema.parse(row.document),
          updatedAt: row.updated_at.toISOString(),
        },
      };
    });
  }

  async listSweepCandidates(
    cutoff: Date,
    limit: number,
  ): Promise<readonly StudioStoryContiImageSweepCandidate[]> {
    // 유예가 지난 행 중 현재 문서가 참조하지 않는 것만 후보로 삼는다.
    // 오래 저장하지 않은 문서의 참조 이미지를 지우지 않기 위해서다.
    // digest 문자열은 문서 본문에 그대로 나타나므로 포함 여부로 판정하며,
    // 우연한 일치는 보존 쪽으로만 기울어 안전하다.
    const result = await this.pool.query<ImageRow>(
      `SELECT ${IMAGE_COLUMNS.split(", ").map((column) => `img.${column}`).join(", ")},
              EXISTS (
                SELECT 1 FROM public.studio_story_conti_image other
                WHERE other.digest = img.digest
                  AND NOT (other.owner_id = img.owner_id
                           AND other.project_id = img.project_id)
                  AND (other.last_referenced_at >= $1 OR EXISTS (
                    SELECT 1 FROM public.studio_story_conti_document doc
                    WHERE doc.owner_id = other.owner_id
                      AND doc.project_id = other.project_id
                      AND doc.document::text LIKE '%' || other.digest || '%'
                  ))
              ) AS shared_with_live
       FROM public.studio_story_conti_image img
       WHERE img.last_referenced_at < $1
         AND NOT EXISTS (
           SELECT 1 FROM public.studio_story_conti_document doc
           WHERE doc.owner_id = img.owner_id
             AND doc.project_id = img.project_id
             AND doc.document::text LIKE '%' || img.digest || '%'
         )
       ORDER BY img.last_referenced_at
       LIMIT $2`,
      [cutoff, limit],
    );
    return result.rows.map((row) => ({
      ...imageRow(row),
      sharedWithLive: row.shared_with_live === true,
    }));
  }

  async deleteImageRows(
    rows: readonly Pick<
      StudioStoryContiImageRow,
      "ownerId" | "projectId" | "digest"
    >[],
    cutoff: Date,
  ): Promise<number> {
    let deleted = 0;
    for (const row of rows) {
      const result = await this.pool.query(
        `DELETE FROM public.studio_story_conti_image img
         WHERE img.owner_id = $1 AND img.project_id = $2
           AND img.digest = $3 AND img.last_referenced_at < $4
           AND NOT EXISTS (
             SELECT 1 FROM public.studio_story_conti_document doc
             WHERE doc.owner_id = img.owner_id
               AND doc.project_id = img.project_id
               AND doc.document::text LIKE '%' || img.digest || '%'
           )
         RETURNING img.digest`,
        [row.ownerId, row.projectId, row.digest, cutoff],
      );
      deleted += result.rows.length;
    }
    return deleted;
  }
}

export const studioStoryContiImageRepositoryProvider = {
  provide: STUDIO_STORY_CONTI_IMAGE_REPOSITORY,
  useFactory: () => new PostgresStudioStoryContiImageRepository(),
};
