import { readFileSync } from "node:fs";

import { emptyStoryStructureMapDocument } from "@toonstudio/contracts/studio-planning-persistence";
import { describe, expect, it, vi } from "vitest";

import { PostgresStudioProjectPersistenceRepository } from "./studio-project-persistence.repository";

function row(revision: number) {
  return {
    owner_id: "owner-a",
    project_id: "project-1",
    revision,
    document: emptyStoryStructureMapDocument(),
    updated_at: new Date("2026-12-16T00:00:00.000Z"),
  };
}

describe("프로젝트 문서 저장소", () => {
  it("행이 없으면 리비전 0의 빈 문서를 돌려준다", async () => {
    const query = vi.fn(async (..._args: unknown[]) => ({ rows: [] }));
    const repository = new PostgresStudioProjectPersistenceRepository({
      query,
    } as never);
    await expect(
      repository.get("story-structure-map", "owner-a", "project-1"),
    ).resolves.toEqual({
      ownerId: "owner-a",
      projectId: "project-1",
      revision: 0,
      document: emptyStoryStructureMapDocument(),
      updatedAt: null,
    });
    expect(query.mock.calls[0]?.[0]).toContain("studio_story_structure_map");
    expect(query.mock.calls[0]?.[1]).toEqual(["owner-a", "project-1"]);
  });

  it("파이프라인 빈 문서는 프로젝트 식별자를 작품 식별자로 채운다", async () => {
    const query = vi.fn(async (..._args: unknown[]) => ({ rows: [] }));
    const repository = new PostgresStudioProjectPersistenceRepository({
      query,
    } as never);
    const snapshot = await repository.get(
      "story-stage-pipeline",
      "owner-a",
      "project-1",
    );
    expect(snapshot.document.workId).toBe("project-1");
    expect(snapshot.document.stages.keywords.status).toBe("empty");
  });

  it("첫 저장은 INSERT, 이후 저장은 리비전 조건 UPDATE를 쓴다", async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [row(1)] })
      .mockResolvedValueOnce({ rows: [row(2)] })
      .mockResolvedValueOnce({ rows: [] });
    const repository = new PostgresStudioProjectPersistenceRepository({
      query,
    } as never);
    const document = emptyStoryStructureMapDocument();

    await expect(
      repository.save("story-structure-map", "owner-a", "project-1", 0, document),
    ).resolves.toMatchObject({ revision: 1 });
    expect(query.mock.calls[0]?.[0]).toContain("ON CONFLICT (owner_id, project_id) DO NOTHING");

    await expect(
      repository.save("story-structure-map", "owner-a", "project-1", 1, document),
    ).resolves.toMatchObject({ revision: 2 });
    expect(query.mock.calls[1]?.[0]).toContain("revision = $3");
    expect(query.mock.calls[1]?.[1]).toEqual([
      "owner-a",
      "project-1",
      1,
      JSON.stringify(document),
    ]);

    // 기준 리비전이 어긋나면 행이 돌아오지 않고 null로 충돌을 알린다.
    await expect(
      repository.save("story-structure-map", "owner-a", "project-1", 1, document),
    ).resolves.toBeNull();
  });

  it("문서 종류마다 자기 테이블만 쓴다", async () => {
    const query = vi.fn(async (..._args: unknown[]) => ({ rows: [] }));
    const repository = new PostgresStudioProjectPersistenceRepository({
      query,
    } as never);
    await repository.get("candidate-decisions", "owner-a", "project-1");
    await repository.get("identity-anchor-bible", "owner-a", "project-1");
    await repository.get("scene-cards", "owner-a", "project-1");
    const sql = query.mock.calls.map((call) => String(call[0]));
    expect(sql[0]).toContain("studio_candidate_decision_document");
    expect(sql[1]).toContain("studio_identity_anchor_bible");
    expect(sql[2]).toContain("studio_scene_card_document");
  });

  it("멤버 초대는 대기 상태로 넣고 거절·철회 후 재초대만 대기로 되돌린다", async () => {
    const memberRow = {
      owner_id: "owner-a",
      project_id: "project-1",
      user_id: "editor-1",
      role: "editor",
      status: "pending",
      invited_by: "owner-a",
      expires_at: null,
      created_at: new Date("2026-12-17T00:00:00.000Z"),
      updated_at: new Date("2026-12-17T00:00:00.000Z"),
    };
    const query = vi.fn(async (..._args: unknown[]) => ({ rows: [memberRow] }));
    const repository = new PostgresStudioProjectPersistenceRepository({
      query,
    } as never);
    await expect(
      repository.saveMember("owner-a", "project-1", "editor-1", "owner-a", {
        role: "editor",
      }),
    ).resolves.toMatchObject({ userId: "editor-1", status: "pending" });
    expect(String(query.mock.calls[0]?.[0])).toContain(
      "studio_project_member",
    );
    expect(String(query.mock.calls[0]?.[0])).toContain("'declined', 'revoked'");
  });
});

describe("프로젝트 문서 마이그레이션 계약", () => {
  const migration = readFileSync(
    new URL(
      "../../platform/database/migrations/0165_studio_project_persistence.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const regionMigration = readFileSync(
    new URL(
      "../../platform/database/migrations/0166_studio_team_comment_region_anchor.sql",
      import.meta.url,
    ),
    "utf8",
  );

  it("다섯 문서 테이블을 추가형으로 만들고 공개 권한을 거둔다", () => {
    for (const table of [
      "studio_story_structure_map",
      "studio_scene_card_document",
      "studio_story_stage_pipeline",
      "studio_candidate_decision_document",
      "studio_identity_anchor_bible",
    ]) {
      expect(migration).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(migration).toContain(`REVOKE ALL ON public.${table} FROM PUBLIC`);
    }
    expect(migration).not.toMatch(/\bDROP TABLE\b|\bDELETE FROM\b|\bTRUNCATE\b/);
  });

  it("멤버 마이그레이션은 역할·상태 제약을 둔 추가형 테이블이다", () => {
    const memberMigration = readFileSync(
      new URL(
        "../../platform/database/migrations/0167_studio_project_member.sql",
        import.meta.url,
      ),
      "utf8",
    );
    expect(memberMigration).toContain(
      "CREATE TABLE IF NOT EXISTS public.studio_project_member",
    );
    expect(memberMigration).toContain("'editor', 'reviewer', 'guest'");
    expect(memberMigration).toContain(
      "'pending', 'active', 'declined', 'revoked'",
    );
    expect(memberMigration).toContain(
      "REVOKE ALL ON public.studio_project_member FROM PUBLIC",
    );
    expect(memberMigration).not.toMatch(/\bDROP TABLE\b|\bDELETE FROM\b/);
  });

  it("영역 앵커는 기존 앵커 종류를 모두 유지한 채 region만 더한다", () => {
    for (const kind of ["page", "frame", "element", "point", "region"]) {
      expect(regionMigration).toContain(`WHEN '${kind}' THEN`);
    }
    expect(regionMigration).toContain("BETWEEN 0.01 AND 1");
    expect(regionMigration).not.toMatch(/\bDROP TABLE\b|\bDELETE FROM\b/);
  });
});
