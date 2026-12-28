import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { ConflictException, NotFoundException } from "@nestjs/common";
import type { BranchingNarrativeGraph } from "@toonstudio/contracts";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { PostgresBranchingGraphRepository } from "./branching-graph.repository";
import { BranchingGraphService } from "./branching-graph.service";

const url = process.env.TEST_DATABASE_URL;
const schema = `branching_${randomUUID().replaceAll("-", "")}`;
const rewriteSchema = (source: string): string => source.replaceAll("public.", `"${schema}".`);
const migrationSql = readFileSync(
  new URL("../../platform/database/migrations/0173_studio_branching_graph.sql", import.meta.url),
  "utf8",
);

function buildGraph(title: string): BranchingNarrativeGraph {
  return {
    title,
    startNodeId: "start",
    cuts: [{ id: "cut-1", caption: "비 내리는 옥상" }],
    nodes: [
      {
        id: "start",
        kind: "start",
        title: "문 앞",
        cutIds: ["cut-1"],
        choices: [{ id: "choice-1", label: "문을 연다", targetNodeId: "ending-1" }],
      },
      { id: "ending-1", kind: "ending", title: "결말", cutIds: [], choices: [] },
    ],
  };
}

/**
 * 0173_studio_branching_graph.sql 및 PostgresBranchingGraphRepository·BranchingGraphService
 * 실제 PostgreSQL 17 통합 검증. 격리된 임시 스키마만 사용한다.
 */
describe.skipIf(!url)("분기 서사 그래프 0173 실제 Postgres 통합 계약", () => {
  let pool: Pool;
  let scopedPool: Pick<Pool, "query">;
  let repository: PostgresBranchingGraphRepository;
  let service: BranchingGraphService;
  let schemaCreated = false;

  beforeAll(async () => {
    validatePostgresIntegrationUrl(url);
    pool = new Pool({ connectionString: url, max: 6 });
    await pool.query(`CREATE SCHEMA "${schema}"`);
    schemaCreated = true;
    await pool.query(`CREATE TABLE "${schema}"."user" (id text PRIMARY KEY)`);
    await pool.query(`INSERT INTO "${schema}"."user" (id) VALUES ('owner-a'), ('owner-b')`);
    await pool.query(rewriteSchema(migrationSql));
    scopedPool = {
      query: ((text: string, values?: unknown[]) =>
        pool.query(rewriteSchema(text), values)) as Pool["query"],
    };
    repository = new PostgresBranchingGraphRepository(scopedPool);
    service = new BranchingGraphService(repository);
  });

  beforeEach(async () => {
    await pool.query(`TRUNCATE "${schema}".studio_branching_graph`);
  });

  afterAll(async () => {
    if (schemaCreated) {
      await pool.query(`DROP SCHEMA "${schema}" CASCADE`);
    }
    await pool?.end();
  });

  it("0173 마이그레이션 재실행이 안전하고 PUBLIC 권한을 허용하지 않는다", async () => {
    const created = await service.saveGraph("owner-a", "idempotent-graph", {
      title: "재실행 점검",
      expectedRevision: 0,
      visibility: "private",
      graph: buildGraph("재실행 점검"),
    });
    expect(created.revision).toBe(1);

    await pool.query(rewriteSchema(migrationSql));
    const reloaded = await service.getGraph("owner-a", "idempotent-graph");
    expect(reloaded.revision).toBe(1);
    expect(reloaded.title).toBe("재실행 점검");

    const acl = await pool.query<{ grants: number }>(
      `SELECT count(*)::int AS grants
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace,
       LATERAL aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
       WHERE n.nspname = $1 AND c.relname = 'studio_branching_graph' AND a.grantee = 0`,
      [schema],
    );
    expect(acl.rows[0]?.grants).toBe(0);
  });

  it("신규 생성(expectedRevision 0 -> 1)과 갱신(1 -> 2), 낙관적 잠금 충돌(409 + latest)을 강제한다", async () => {
    const firstSave = await service.saveGraph("owner-a", "rooftop-ep1", {
      title: "옥상 갈림길 초안",
      workId: "work-01",
      expectedRevision: 0,
      visibility: "private",
      graph: buildGraph("옥상 갈림길 초안"),
    });
    expect(firstSave.revision).toBe(1);
    expect(firstSave.workId).toBe("work-01");

    const secondSave = await service.saveGraph("owner-a", "rooftop-ep1", {
      title: "옥상 갈림길 수정본",
      workId: "work-01",
      expectedRevision: 1,
      visibility: "private",
      graph: buildGraph("옥상 갈림길 수정본"),
    });
    expect(secondSave.revision).toBe(2);

    // 이전 revision(1)으로 덮어쓰면 409 충돌과 최신 latest 스냅샷을 반환한다.
    let caught: unknown = null;
    try {
      await service.saveGraph("owner-a", "rooftop-ep1", {
        title: "낡은 기기 저장",
        workId: "work-01",
        expectedRevision: 1,
        visibility: "private",
        graph: buildGraph("낡은 기기 저장"),
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConflictException);
    const conflictResponse = (caught as ConflictException).getResponse() as {
      code?: string;
      latest?: { revision: number; title: string };
    };
    expect(conflictResponse.code).toBe("branching_graph_revision_conflict");
    expect(conflictResponse.latest?.revision).toBe(2);
    expect(conflictResponse.latest?.title).toBe("옥상 갈림길 수정본");

    const persisted = await service.getGraph("owner-a", "rooftop-ep1");
    expect(persisted.revision).toBe(2);
    expect(persisted.title).toBe("옥상 갈림길 수정본");
  });

  it("부분 유일 인덱스(studio_branching_graph_public_id_uidx)가 타 사용자 공개 ID 충돌은 409로 막고 비공개 중복 ID는 허용한다", async () => {
    // 서로 다른 사용자가 같은 graph_id를 비공개로 저장하는 것은 허용한다.
    const privateA = await service.saveGraph("owner-a", "shared-slug", {
      title: "작가 A 비공개",
      expectedRevision: 0,
      visibility: "private",
      graph: buildGraph("작가 A 비공개"),
    });
    const privateB = await service.saveGraph("owner-b", "shared-slug", {
      title: "작가 B 비공개",
      expectedRevision: 0,
      visibility: "private",
      graph: buildGraph("작가 B 비공개"),
    });
    expect(privateA.revision).toBe(1);
    expect(privateB.revision).toBe(1);

    // 작가 A가 공개로 전환한다.
    const publicA = await service.saveGraph("owner-a", "shared-slug", {
      title: "작가 A 공개본",
      expectedRevision: 1,
      visibility: "public",
      graph: buildGraph("작가 A 공개본"),
    });
    expect(publicA.visibility).toBe("public");
    expect(publicA.revision).toBe(2);

    // 작가 B가 같은 graph_id를 공개로 전환하면 부분 유일 인덱스 위반 -> 409(public_graph_id_taken).
    let caught: unknown = null;
    try {
      await service.saveGraph("owner-b", "shared-slug", {
        title: "작가 B 공개 시도",
        expectedRevision: 1,
        visibility: "public",
        graph: buildGraph("작가 B 공개 시도"),
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ConflictException);
    expect((caught as ConflictException).getResponse()).toMatchObject({
      code: "public_graph_id_taken",
    });

    // 비공개 갱신은 계속 허용된다.
    const updatedPrivateB = await service.saveGraph("owner-b", "shared-slug", {
      title: "작가 B 비공개 유지",
      expectedRevision: 1,
      visibility: "private",
      graph: buildGraph("작가 B 비공개 유지"),
    });
    expect(updatedPrivateB.revision).toBe(2);
    expect(updatedPrivateB.visibility).toBe("private");
  });

  it("소유자 격리와 공개 조회(public 전용 · user_id 미노출)를 보장한다", async () => {
    await service.saveGraph("owner-a", "secret-draft", {
      title: "비공개 초안",
      expectedRevision: 0,
      visibility: "private",
      graph: buildGraph("비공개 초안"),
    });
    await service.saveGraph("owner-a", "unlisted-draft", {
      title: "미등록 초안",
      expectedRevision: 0,
      visibility: "unlisted",
      graph: buildGraph("미등록 초안"),
    });
    await service.saveGraph("owner-a", "public-story", {
      title: "공개 분기작",
      expectedRevision: 0,
      visibility: "public",
      graph: buildGraph("공개 분기작"),
    });

    // 타 사용자는 소유자의 비공개·미등록 그래프 조회·목록·삭제 모두 불가.
    await expect(service.getGraph("owner-b", "secret-draft")).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.deleteGraph("owner-b", "secret-draft")).rejects.toBeInstanceOf(NotFoundException);
    expect(await service.listGraphs("owner-b")).toEqual([]);
    expect((await service.listGraphs("owner-a")).map((item) => item.graphId)).toHaveLength(3);

    // 공개 엔드포인트는 private/unlisted에 404, public만 반환하며 user_id/userId를 노출하지 않는다.
    await expect(service.getPublicGraph("secret-draft")).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.getPublicGraph("unlisted-draft")).rejects.toBeInstanceOf(NotFoundException);
    const pub = await service.getPublicGraph("public-story");
    expect(pub.graphId).toBe("public-story");
    expect(pub.visibility).toBe("public");
    expect(pub.title).toBe("공개 분기작");
    expect("user_id" in pub).toBe(false);
    expect("userId" in pub).toBe(false);
    expect(Object.keys(pub).sort()).toEqual([
      "graph",
      "graphId",
      "graphVersion",
      "revision",
      "title",
      "updatedAt",
      "visibility",
    ]);

    // 소유자 삭제는 정상 동작한다.
    expect(await service.deleteGraph("owner-a", "secret-draft")).toEqual({
      deleted: true,
      graphId: "secret-draft",
    });
    await expect(service.getGraph("owner-a", "secret-draft")).rejects.toBeInstanceOf(NotFoundException);
  });
});
