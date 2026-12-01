import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type * as DatabaseRuntime from "../../platform/database";
import type { CommitStudioRevision, CreateStudioConflictCopy } from "./studio-project-graph.dto";
import {
  StudioProjectNotFoundError,
  StudioRevisionConflictError,
  type StudioProjectGraphRepository,
} from "./studio-project-graph.repository";

const databaseUrl = process.env.STUDIO_LIVE_POSTGRES_INTEGRATION_URL?.trim();
if (process.env.CI && !databaseUrl) throw new Error("CI must provide STUDIO_LIVE_POSTGRES_INTEGRATION_URL for studio conflict handling");
const withPostgres = databaseUrl ? describe : describe.skip;

withPostgres("PostgreSQL studio revision conflict handling", () => {
  let pool: Pool;
  let database: typeof DatabaseRuntime;
  let graph: StudioProjectGraphRepository;
  const users: string[] = [];
  const works: string[] = [];
  const applicationName = `studio-conflict-${randomUUID()}`;
  const previousDatabase = process.env.DATABASE_URL;

  beforeAll(async () => {
    const connection = new URL(databaseUrl!);
    connection.searchParams.set("application_name", applicationName);
    process.env.DATABASE_URL = connection.toString();
    pool = new Pool({ connectionString: databaseUrl, max: 3, application_name: `${applicationName}-probe` });
    database = await import("../../platform/database");
    const module = await import("./studio-project-graph.repository");
    graph = new module.StudioProjectGraphRepository();
    const triggers = await pool.query<{ count: string }>(`SELECT count(*)::text FROM pg_trigger
      WHERE tgname IN ('studio_revision_topology_revision','studio_review_snapshot_check','studio_review_reviewer_check') AND tgenabled <> 'D'`);
    expect(Number(triggers.rows[0]?.count)).toBe(3);
  });
  afterEach(async () => {
    const workIds = works.splice(0);
    const ids = users.splice(0);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (workIds.length) {
        const artifacts = 'SELECT artifact.id FROM studio_artifact artifact JOIN studio_project_graph project ON project.id=artifact."projectId" WHERE project."workId"=ANY($1::text[])';
        await client.query(`DELETE FROM studio_mutation_receipt WHERE "artifactId" IN (${artifacts})`, [workIds]);
        await client.query(`DELETE FROM studio_operation WHERE "artifactId" IN (${artifacts})`, [workIds]);
        await client.query(`DELETE FROM studio_revision_parent WHERE "revisionId" IN (SELECT id FROM studio_revision WHERE "artifactId" IN (${artifacts}))`, [workIds]);
        await client.query(`DELETE FROM studio_revision WHERE "artifactId" IN (${artifacts})`, [workIds]);
        await client.query('DELETE FROM creator_work WHERE id = ANY($1::text[])', [workIds]);
      }
      if (ids.length) await client.query('DELETE FROM "user" WHERE id = ANY($1::text[])', [ids]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  });
  afterAll(async () => {
    await Promise.all([pool?.end(), database?.dbPool.end()]);
    if (previousDatabase === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousDatabase;
  });

  async function fixture() {
    const owner = randomUUID(), editor = randomUUID();
    const workId = randomUUID(), projectId = randomUUID(), artifactId = randomUUID();
    const initialId = randomUUID();
    users.push(owner, editor);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [owner, "원고 소유자"]);
    await pool.query('INSERT INTO "user" (id,name) VALUES ($1,$2)', [editor, "동료 창작자"]);
    await pool.query('INSERT INTO creator_work (id,"userId",title,doc,revision) VALUES ($1,$2,$3,$4::jsonb,1)',
      [workId, owner, "Conflict source", JSON.stringify({ pagesList: [{ id: "page", elements: [] }] })]);
    works.push(workId);
    await pool.query(`INSERT INTO creator_work_collaborator ("workId","userId",role,status,"invitationId","respondedAt")
      VALUES ($1,$2,'editor','active',$3,now())`, [workId, editor, randomUUID()]);
    await graph.createProject(owner, { projectId, workId, workspaceId: randomUUID(),
      artifact: { id: artifactId, kind: "canvas-2d", title: "Conflict source", scope: { projectId } },
      initialRevision: { id: initialId, rootGraphHash: "a".repeat(64), deviceId: "test-device",
        createdAt: new Date().toISOString(), blobRefs: [] } }, randomUUID());
    return { owner, editor, workId, projectId, artifactId, initialId };
  }

  function commitInput(
    projectId: string,
    revisionId: string,
    parentId: string,
    commandId: string,
    message: string,
  ): CommitStudioRevision {
    const now = new Date().toISOString();
    return {
      revisionId,
      kind: "checkpoint",
      parentIds: [parentId],
      rootGraphHash: "b".repeat(64),
      blobRefs: [],
      deviceId: "test-device",
      createdAt: now,
      message,
      command: {
        id: commandId,
        type: "document.page.update",
        scope: { projectId },
        payloadHash: "c".repeat(64),
        issuedAt: now,
        patches: [],
        inversePatches: [],
        invalidations: [],
      },
    };
  }

  /** 소유자 리비전 1개 + 편집자 리비전 1개를 순서대로 커밋한다. */
  async function twoCommits() {
    const f = await fixture();
    const firstId = randomUUID(), secondId = randomUUID();
    await graph.commitRevision(
      f.owner, f.artifactId, f.initialId, randomUUID(),
      commitInput(f.projectId, firstId, f.initialId, "command-first", "소유자 첫 작업"),
    );
    await graph.commitRevision(
      f.editor, f.artifactId, firstId, randomUUID(),
      commitInput(f.projectId, secondId, firstId, "command-second", "동료 작업"),
    );
    return { ...f, firstId, secondId };
  }

  it("enriches a stale-head conflict with the current head revision detail", async () => {
    const f = await twoCommits();
    let caught: unknown;
    try {
      await graph.commitRevision(
        f.owner, f.artifactId, f.firstId, randomUUID(),
        commitInput(f.projectId, randomUUID(), f.firstId, "command-losing", "늦은 소유자 작업"),
      );
    } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(StudioRevisionConflictError);
    const conflict = caught as StudioRevisionConflictError;
    expect(conflict.currentRevisionId).toBe(f.secondId);
    expect(conflict.current).toMatchObject({
      revisionId: f.secondId,
      kind: "checkpoint",
      createdBy: f.editor,
      createdByName: "동료 창작자",
      message: "동료 작업",
    });
    expect(typeof conflict.current?.createdAt).toBe("string");
  });

  it("lists only the operations committed after the base revision", async () => {
    const f = await twoCommits();
    const detail = await graph.getRevisionConflict(f.owner, f.artifactId, f.firstId, f.secondId);
    expect(detail.artifactId).toBe(f.artifactId);
    expect(detail.headRevisionId).toBe(f.secondId);
    expect(detail.base).toMatchObject({
      revisionId: f.firstId,
      kind: "checkpoint",
      createdBy: f.owner,
      createdByName: "원고 소유자",
      message: "소유자 첫 작업",
      rootGraphHash: "b".repeat(64),
    });
    expect(detail.current).toMatchObject({
      revisionId: f.secondId,
      createdBy: f.editor,
      createdByName: "동료 창작자",
      message: "동료 작업",
    });
    expect(detail.changesSinceBase).toHaveLength(1);
    expect(detail.changesSinceBase[0]).toMatchObject({
      commandType: "document.page.update",
      actorUserId: f.editor,
      actorName: "동료 창작자",
      sequence: 2,
    });
  });

  it("returns an empty change list when the base revision has no operation range", async () => {
    const f = await twoCommits();
    const detail = await graph.getRevisionConflict(f.owner, f.artifactId, f.initialId, f.secondId);
    expect(detail.changesSinceBase).toEqual([]);
  });

  it("reports missing artifacts and foreign revisions as not found", async () => {
    const f = await twoCommits();
    await expect(graph.getRevisionConflict(f.owner, f.artifactId, randomUUID(), f.secondId))
      .rejects.toBeInstanceOf(StudioProjectNotFoundError);
    await expect(graph.getRevisionConflict(f.owner, f.artifactId, f.firstId, randomUUID()))
      .rejects.toBeInstanceOf(StudioProjectNotFoundError);
    await expect(graph.getRevisionConflict(f.owner, randomUUID(), f.firstId, f.secondId))
      .rejects.toBeInstanceOf(StudioProjectNotFoundError);
    const other = await fixture();
    await expect(graph.getRevisionConflict(f.owner, f.artifactId, other.initialId, f.secondId))
      .rejects.toBeInstanceOf(StudioProjectNotFoundError);
  });

  it("stores a conflict copy without moving the head and replays it idempotently", async () => {
    const f = await twoCommits();
    const copyId = randomUUID();
    const input: CreateStudioConflictCopy = {
      ...commitInput(f.projectId, copyId, f.firstId, "command-losing", "늦은 소유자 작업"),
      conflictedHeadRevisionId: f.secondId,
    };
    const key = "conflict-copy-key-1";
    const first = await graph.createConflictCopy(f.owner, f.artifactId, key, input);
    expect(first).toEqual({
      artifactId: f.artifactId,
      revisionId: copyId,
      headRevisionId: f.secondId,
      conflictCopyId: copyId,
      replayed: false,
    });
    const project = await graph.getProject(f.owner, f.projectId);
    expect(project.artifacts.map((artifact) => artifact.headRevisionId)).toEqual([f.secondId]);

    const revisions = await graph.listRevisions(f.owner, f.artifactId);
    const copy = revisions.find((revision) => revision.id === copyId);
    expect(copy).toMatchObject({
      kind: "checkpoint",
      parentIds: [f.firstId],
      createdBy: f.owner,
      message: "[충돌 사본] 늦은 소유자 작업",
    });
    expect(copy?.operationFirst).toBe(3);
    expect(copy?.operationLast).toBe(3);

    const stored = await pool.query<{ commandId: string; operation: Record<string, unknown> }>(
      `SELECT "commandId", operation FROM studio_operation
       WHERE "artifactId" = $1 AND "resultRevisionId" = $2`,
      [f.artifactId, copyId],
    );
    expect(stored.rows).toHaveLength(1);
    expect(stored.rows[0]?.commandId).toBe("command-losing:conflict-copy");
    expect(stored.rows[0]?.operation).toMatchObject({
      commandId: "command-losing",
      conflictCopy: true,
      conflictedHeadRevisionId: f.secondId,
    });

    const replayed = await graph.createConflictCopy(f.owner, f.artifactId, key, input);
    expect(replayed).toEqual({ ...first, replayed: true });
    expect((await graph.listRevisions(f.owner, f.artifactId))
      .filter((revision) => revision.id === copyId)).toHaveLength(1);

    // 접미사가 붙은 사본 연산과 원본 명령 id는 충돌하지 않으므로 같은 명령을 다시 커밋할 수 있다.
    const recommitted = await graph.commitRevision(
      f.owner, f.artifactId, f.secondId, randomUUID(),
      commitInput(f.projectId, randomUUID(), f.secondId, "command-losing", "다시 커밋한 작업"),
    );
    expect(recommitted.headRevisionId).not.toBe(f.secondId);
    expect(recommitted.sequence).toBe(4);
  });

  it("rejects a conflict copy whose conflicted head belongs to another artifact", async () => {
    const f = await twoCommits();
    const other = await fixture();
    const input: CreateStudioConflictCopy = {
      ...commitInput(f.projectId, randomUUID(), f.firstId, "command-losing", "늦은 소유자 작업"),
      conflictedHeadRevisionId: other.initialId,
    };
    await expect(graph.createConflictCopy(f.owner, f.artifactId, randomUUID(), input))
      .rejects.toBeInstanceOf(StudioProjectNotFoundError);
  });
});
