import type { Pool } from "pg";

import {
  createCreatorWorkRevisionSnapshot,
  type CreatorWorkRevisionSnapshotSource,
} from "../../server/creator-work-revisions";

/** REST 변경 경로를 검증하는 원고 fixture에는 현재 revision 스냅샷이 필요하다. */
export async function seedCreatorWorkRevisionFixture(pool: Pool, workId: string): Promise<void> {
  const result = await pool.query<CreatorWorkRevisionSnapshotSource & { revision: number }>(
    'SELECT * FROM "creator_work" WHERE "id" = $1',
    [workId],
  );
  const work = result.rows[0];
  if (!work) throw new Error("revision fixture 대상 원고가 없습니다.");
  await pool.query(
    'INSERT INTO "creator_work_revision" ("workId", "revision", "snapshot") VALUES ($1, $2, $3::jsonb)',
    [workId, work.revision, JSON.stringify(createCreatorWorkRevisionSnapshot(work))],
  );
}
