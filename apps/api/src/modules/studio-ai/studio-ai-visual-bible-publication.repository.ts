import { isStudioAiComicDirectorPayloadWithinLimit } from "@toonstudio/contracts/studio-ai-comic-director-publication";

import type { CreateStudioAiVisualBibleRevisionInput } from "./studio-ai-comic-director.contract";
import type { StudioAiComicDirectorSqlPool } from "./studio-ai-comic-director.repository";

interface PublicationRows {
  readonly revision: Record<string, unknown>;
  readonly session: Record<string, unknown>;
}

export class StudioAiVisualBiblePayloadSizeError extends RangeError {
  constructor() {
    super("작품 기준과 기존 원고를 합친 세션은 UTF-8 JSON 2 MiB 이내여야 해요.");
  }
}

/** 같은 세션의 저장·승인과 행 잠금을 공유하여 게시의 일부만 남지 않게 한다. */
export async function publishStudioAiVisualBible(
  pool: StudioAiComicDirectorSqlPool,
  userId: string,
  sessionId: string,
  sourceDigest: string,
  input: CreateStudioAiVisualBibleRevisionInput,
  idFactory: () => string,
): Promise<PublicationRows | null> {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query("BEGIN");
    transactionOpen = true;
    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1::text, 845011213))",
      [sessionId],
    );
    const current = await client.query(`
SELECT "payload" FROM "studio_ai_comic_director_session"
WHERE "userId" = $1 AND "id" = $2 AND "revision" = $3
FOR UPDATE
`, [userId, sessionId, input.expectedSessionRevision]);
    const session = current.rows[0];
    if (!session) {
      await client.query("ROLLBACK");
      transactionOpen = false;
      return null;
    }
    const next = await client.query(`
SELECT COALESCE(MAX("revision"), 0) + 1 AS "revision", clock_timestamp() AS "createdAt"
FROM "studio_ai_visual_bible_revision" WHERE "sessionId" = $1
`, [sessionId]);
    const metadata = next.rows[0];
    if (!metadata) throw new Error("작품 기준의 게시 버전을 확인하지 못했어요.");
    const createdAt = metadata.createdAt instanceof Date
      ? metadata.createdAt.toISOString() : new Date(String(metadata.createdAt)).toISOString();
    const status = input.status ?? "draft";
    const bible = { ...input.payload, revision: Number(metadata.revision), status, updatedAt: createdAt };
    const priorPayload = session.payload && typeof session.payload === "object" && !Array.isArray(session.payload)
      ? session.payload as Record<string, unknown> : {};
    const payload = { ...priorPayload, visualBible: bible, approval: null };
    if (!isStudioAiComicDirectorPayloadWithinLimit(bible) || !isStudioAiComicDirectorPayloadWithinLimit(payload)) {
      throw new StudioAiVisualBiblePayloadSizeError();
    }
    const archived = await client.query(`
INSERT INTO "studio_ai_visual_bible_revision" (
  "id", "sessionId", "userId", "revision", "status", "sourceDigest", "payload", "createdAt"
) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::timestamptz)
RETURNING "id", "sessionId", "revision", "status", "sourceDigest", "payload", "createdAt"
`, [idFactory(), sessionId, userId, bible.revision, status, sourceDigest, JSON.stringify(bible), createdAt]);
    const updated = await client.query(`
UPDATE "studio_ai_comic_director_session"
SET "payload" = $4::jsonb, "revision" = "revision" + 1, "updatedAt" = clock_timestamp()
WHERE "userId" = $1 AND "id" = $2 AND "revision" = $3
RETURNING "id", "userId", "workId", "remixSourceWorkId", "title", "stage",
          "status", "revision", "baseDocumentRevision", "payload", "createdAt", "updatedAt"
`, [userId, sessionId, input.expectedSessionRevision, JSON.stringify(payload)]);
    const revision = archived.rows[0];
    const saved = updated.rows[0];
    if (!revision || !saved) throw new Error("작품 기준과 세션을 함께 저장하지 못했어요.");
    await client.query(`
UPDATE "studio_ai_comic_director_approval"
SET "status" = 'superseded', "supersededAt" = clock_timestamp()
WHERE "sessionId" = $1 AND "userId" = $2 AND "status" = 'active'
`, [sessionId, userId]);
    await client.query("COMMIT");
    transactionOpen = false;
    return { revision, session: saved };
  } catch (error) {
    if (transactionOpen) await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
