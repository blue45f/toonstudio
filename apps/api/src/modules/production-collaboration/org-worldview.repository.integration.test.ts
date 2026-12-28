import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OrganizationRepository } from "./organization.repository";
import { OrgWorldviewRepository } from "./org-worldview.repository";

const url = process.env.TEST_DATABASE_URL;
const schema = `creco_wv_${randomUUID().replaceAll("-", "")}`;
const migration = (name: string): string => readFileSync(new URL(`../../platform/database/migrations/${name}`, import.meta.url), "utf8")
  .replaceAll("public.", `"${schema}".`)
  .replaceAll("search_path = public,", `search_path = "${schema}",`);

/**
 * 조직 세계관 서버 계약을 실제 Postgres에서 확인한다.
 * VM에는 DB가 없어 CI에서만 실행된다 (describe.skipIf(!url)).
 * 다루는 범위: 세계관 생성·캐릭터·작품 연결·변경 내역, 퇴사자 권한 회수,
 * 공용 라이브러리 조직 공유 게시·가시성.
 */
describe.skipIf(!url)("org worldview server contract actual Postgres", () => {
  let admin: Pool;
  let pool: Pool;
  let repository: OrgWorldviewRepository;
  let organizations: OrganizationRepository;

  beforeAll(async () => {
    validatePostgresIntegrationUrl(url);
    admin = new Pool({ connectionString: url, max: 1 });
    await admin.query(`CREATE SCHEMA ${schema}`);
    pool = new Pool({ connectionString: url, max: 8, options: `-c search_path=${schema}` });
    await pool.query(`CREATE TABLE "user"(id text PRIMARY KEY,name text,email text UNIQUE,"emailVerified" timestamptz,status text NOT NULL DEFAULT 'active');
      CREATE TABLE creator_work(id text PRIMARY KEY,"userId" text NOT NULL,title text NOT NULL);
      CREATE TABLE production_project(id text PRIMARY KEY);`);
    await pool.query(migration("0085_production_team_workspace.sql"));
    await pool.query(migration("0109_production_organization.sql"));
    await pool.query(migration("0136_team_subscription_billing.sql"));
    await pool.query(migration("0137_team_subscription_tier.sql"));
    await pool.query(migration("0140_org_worldview.sql"));
    repository = new OrgWorldviewRepository(pool);
    organizations = new OrganizationRepository(pool);
  });
  afterAll(async () => {
    await pool?.end();
    if (admin) { await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); }
  });
  async function user(name: string): Promise<string> {
    const id = randomUUID();
    await pool.query(`INSERT INTO "user"(id,name,email,"emailVerified") VALUES($1,$2,$3,$4)`, [id, name, `${id}@example.test`, new Date()]);
    return id;
  }
  /** 조직 행과 대표 구성원 행은 한 트랜잭션에 넣는다. 대표 소유 불변식 트리거가 커밋 때 둘을 함께 확인한다. */
  async function insertOrganization(organizationId: string, name: string, owner: string, member: string): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`INSERT INTO production_organization(id,name,kind,description,owner_user_id) VALUES($1,$2,'studio','', $3)`, [organizationId, name, owner]);
      await client.query(`INSERT INTO production_organization_member(organization_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'member')`, [organizationId, owner, member]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  /** 시험마다 새 조직과 작품을 만든다. 같은 id를 다시 넣으면 기본 키가 겹친다. */
  async function seedOrg(owner: string, member: string): Promise<{ orgId: string; workId: string }> {
    const orgId = randomUUID();
    const workId = randomUUID();
    await insertOrganization(orgId, "본편 스튜디오", owner, member);
    await pool.query(`INSERT INTO creator_work(id,"userId",title) VALUES($1,$2,'본편 1화')`, [workId, member]);
    return { orgId, workId };
  }

  it("세계관 생성·캐릭터·작품 연결·변경 내역이 이어진다", async () => {
    const owner = await user("대표");
    const member = await user("구성원");
    const { orgId, workId } = await seedOrg(owner, member);
    const created = await repository.create(owner, orgId, { title: "공유 세계관", summary: "본편 세계관", mutationId: randomUUID() });
    expect(created.revision).toBe(0);
    const added = await repository.command(owner, orgId, created.worldviewId,
      { type: "add-character", name: "주인공", roleTitle: "검사", faction: "중앙청", description: "정의로운 검사", expectedRevision: 0, mutationId: randomUUID() });
    expect(added.characterId).toBeTruthy();
    const linked = await repository.command(owner, orgId, created.worldviewId,
      { type: "link-work", workId, permission: "edit", expectedRevision: 1, mutationId: randomUUID() });
    expect(linked.revision).toBe(2);
    const detail = await repository.detail(member, orgId, created.worldviewId);
    expect(detail.myPermission).toBe("edit");
    expect(detail.characters).toHaveLength(1);
    expect(detail.links).toHaveLength(1);
    expect(detail.links[0]?.workTitle).toBe("본편 1화");
    expect(detail.changes.map((change) => change.action)).toEqual(["work-linked", "character-added", "worldview-created"]);
    const since = await repository.changes(member, orgId, created.worldviewId);
    expect(since.changes).toHaveLength(3);
  });

  it("구성원을 내보내면 세계관 변경 내역에 회수 기록이 남는다", async () => {
    const owner = await user("대표2");
    const member = await user("퇴사자");
    const org2 = randomUUID();
    await insertOrganization(org2, "퇴사 테스트", owner, member);
    const created = await repository.create(owner, org2, { title: "퇴사 세계관", summary: "", mutationId: randomUUID() });
    const orgDetail = await organizations.detail(owner, org2);
    await organizations.command(owner, org2, { type: "remove-member", userId: member, expectedRevision: orgDetail.organization.revision, mutationId: randomUUID() });
    const changes = await repository.changes(owner, org2, created.worldviewId);
    expect(changes.changes[0]?.action).toBe("member-access-revoked");
    expect(changes.changes[0]?.summary).toContain("퇴사자");
    await expect(repository.detail(member, org2, created.worldviewId)).rejects.toMatchObject({ status: 404 });
  });

  it("조직 공유 소재는 구성원에게 보이고 조직 밖에는 안 보인다", async () => {
    const owner = await user("대표3");
    const member = await user("구성원3");
    const outsider = await user("외부인");
    const { orgId } = await seedOrg(owner, member);
    const item = await repository.createSharedLibraryPlacement(owner, { kind: "asset", title: "조직 공용 배경",
      placement: { scope: "organization", workId: null, workspaceId: null, organizationId: orgId } });
    expect(item.placement.scope).toBe("organization");
    const memberView = await repository.listSharedLibrary(member, {});
    expect(memberView.items.some((entry) => entry.id === item.id)).toBe(true);
    const outsiderView = await repository.listSharedLibrary(outsider, {});
    expect(outsiderView.items.some((entry) => entry.id === item.id)).toBe(false);
  });
});
