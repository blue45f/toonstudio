import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { describe, expect, it, vi } from "vitest";
import { OrgWorldviewController } from "./org-worldview.controller";
import { OrgWorldviewRepository } from "./org-worldview.repository";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";
import type { WorldviewPermission } from "@toonstudio/contracts/org-worldview";

const NOW = "2026-12-01T00:00:00.000Z";
const ORG = "org-1";
const OWNER = "user-owner";
const ADMIN = "user-admin";
const MANAGER = "user-manager";
const MEMBER = "user-member";
const GUEST = "user-guest";
const OUTSIDER = "user-outsider";
const WORK = "work-1";

interface FakeState {
  orgRoles: Map<string, OrganizationRole>;
  works: Map<string, { userId: string; title: string }>;
  worldviews: Map<string, { id: string; organizationId: string; title: string; summary: string; revision: number }>;
  characters: Map<string, { id: string; worldviewId: string; name: string; roleTitle: string; faction: string; description: string }>;
  links: Map<string, WorldviewPermission>;
  changes: { id: string; worldviewId: string; actorUserId: string; action: string; summary: string; approvedBy: string | null; approvedAt: string | null }[];
  receipts: Map<string, { requestDigest: string; response: unknown; organizationId: string }>;
  placements: Map<string, { id: string; kind: string; title: string; scope: string; ownerUserId: string; workId: string | null; workspaceId: string | null; organizationId: string | null; revision: number }>;
  teamRoles: Map<string, string>;
  orgLinks: { organizationId: string; workspaceId: string }[];
}

function initialState(): FakeState {
  return {
    orgRoles: new Map([
      [`${ORG}:${OWNER}`, "owner"],
      [`${ORG}:${ADMIN}`, "admin"],
      [`${ORG}:${MANAGER}`, "manager"],
      [`${ORG}:${MEMBER}`, "member"],
      [`${ORG}:${GUEST}`, "guest"],
    ]),
    works: new Map([[WORK, { userId: MEMBER, title: "본편 1화" }]]),
    worldviews: new Map(),
    characters: new Map(),
    links: new Map(),
    changes: [],
    receipts: new Map(),
    placements: new Map(),
    teamRoles: new Map([["ws-1:" + MEMBER, "member"], ["ws-1:" + MANAGER, "admin"]]),
    orgLinks: [{ organizationId: ORG, workspaceId: "ws-1" }],
  };
}

function fixture(state: FakeState = initialState()) {
  const calls: { sql: string; values?: readonly unknown[] }[] = [];
  const query = vi.fn(async (sql: string, values: readonly unknown[] = []) => {
    calls.push({ sql, values });
    const has = (fragment: string): boolean => sql.includes(fragment);
    const rowsOf = (rows: unknown[]): { rows: unknown[]; rowCount: number } => ({ rows, rowCount: rows.length });
    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK" || has("pg_advisory_xact_lock")) return rowsOf([]);
    if (has(`FROM "user" WHERE id=$1 AND status='active'`)) {
      return rowsOf([{ id: values[0], email: `${values[0]}@example.test`, emailVerified: new Date() }]);
    }
    if (has("FROM production_organization_member WHERE user_id=$1")) {
      const rows = [...state.orgRoles.entries()]
        .filter(([key]) => key.endsWith(`:${values[0] as string}`))
        .map(([key, role]) => ({ organization_id: key.split(":")[0], role }));
      return rowsOf(rows);
    }
    if (has("FROM production_organization_member WHERE organization_id=$1 AND user_id=$2")) {
      const role = state.orgRoles.get(`${values[0]}:${values[1]}`);
      return rowsOf(role ? [{ role }] : []);
    }
    if (has("FROM production_team_member WHERE workspace_id=$1 AND user_id=$2")) {
      const role = state.teamRoles.get(`${values[0]}:${values[1]}`);
      return rowsOf(role ? [{ role }] : []);
    }
    if (has("FROM production_organization_link WHERE organization_id = ANY($1)")) {
      return rowsOf(state.orgLinks.filter((link) => (values[0] as string[]).includes(link.organizationId)));
    }
    if (has("FROM production_organization_link WHERE workspace_id=$1")) {
      return rowsOf(state.orgLinks.filter((link) => link.workspaceId === values[0]));
    }
    if (has("FROM production_organization_link WHERE organization_id=$1")) {
      return rowsOf(state.orgLinks.filter((link) => link.organizationId === values[0]));
    }
    if (has(`SELECT "userId" "userId",title FROM creator_work WHERE id=$1`)) {
      const work = state.works.get(values[0] as string);
      return rowsOf(work ? [{ userId: work.userId, title: work.title }] : []);
    }
    if (has(`SELECT "userId" "userId" FROM creator_work WHERE id=$1`)) {
      const work = state.works.get(values[0] as string);
      return rowsOf(work ? [{ userId: work.userId }] : []);
    }
    if (has("FROM org_worldview_work_link l") && has("LEFT JOIN production_organization_member m")) {
      const workId = values[0] as string;
      const actorId = values[1] as string;
      const rows = [...state.links.entries()]
        .filter(([key]) => key.endsWith(`:${workId}`))
        .flatMap(([key, workPermission]) => {
          const worldviewId = key.split(":")[0];
          const w = state.worldviews.get(worldviewId);
          if (!w) return [];
          const orgRole = state.orgRoles.get(`${w.organizationId}:${actorId}`) ?? null;
          return [{ ...w, organization_id: w.organizationId, created_by: "user-owner", createdAt: NOW, updatedAt: NOW, workPermission, orgRole }];
        });
      return rowsOf(rows);
    }
    if (has("FROM org_worldview_work_link l JOIN creator_work w ON w.id=l.work_id") && has("l.worldview_id=$1")) {
      const permission = [...state.links.entries()]
        .find(([key]) => key.startsWith(`${values[0]}:`) && state.works.get(key.split(":")[1])?.userId === values[1])?.[1];
      return rowsOf(permission ? [{ permission }] : []);
    }
    if (has("FROM org_worldview_work_link l JOIN creator_work w ON w.id=l.work_id") && has("l.worldview_id = ANY($2)")) {
      const rows = [...state.links.entries()]
        .filter(([key]) => (values[1] as string[]).includes(key.split(":")[0])
          && state.works.get(key.split(":")[1])?.userId === values[0])
        .map(([key, permission]) => ({ worldview_id: key.split(":")[0], permission }));
      return rowsOf(rows);
    }
    if (has("FROM org_worldview w") && has("w.organization_id=$1") && !has("JOIN")) {
      const rows = [...state.worldviews.values()].filter((w) => w.organizationId === values[0])
        .map((w) => ({ ...w, organization_id: w.organizationId, created_by: "user-owner", createdAt: NOW, updatedAt: NOW }));
      return rowsOf(rows);
    }
    if (has("FROM org_worldview w") && has("JOIN org_worldview_work_link")) {
      const rows = [...state.worldviews.values()]
        .filter((w) => w.organizationId === values[0]
          && [...state.links.keys()].some((key) => key.startsWith(`${w.id}:`)
            && state.works.get(key.split(":")[1])?.userId === values[1]))
        .map((w) => ({ ...w, organization_id: w.organizationId, created_by: "user-owner", createdAt: NOW, updatedAt: NOW }));
      return rowsOf(rows);
    }
    if (has("FROM org_worldview w WHERE w.id=$1")) {
      const w = state.worldviews.get(values[0] as string);
      return rowsOf(w && w.organizationId === values[1]
        ? [{ ...w, organization_id: w.organizationId, created_by: "user-owner", createdAt: NOW, updatedAt: NOW }] : []);
    }
    if (has("FROM org_worldview_character c WHERE c.worldview_id=$1")) {
      return rowsOf([...state.characters.values()].filter((c) => c.worldviewId === values[0])
        .map((c) => ({ ...c, worldview_id: c.worldviewId, role_title: c.roleTitle, created_by: "user-owner", revision: 0, createdAt: NOW, updatedAt: NOW })));
    }
    if (has("FROM org_worldview_work_link l") && has("JOIN creator_work w")) {
      const rows = [...state.links.entries()].filter(([key]) => key.startsWith(`${values[0]}:`))
        .map(([key, permission]) => {
          const workId = key.split(":")[1];
          return { worldview_id: values[0], work_id: workId, workTitle: state.works.get(workId)?.title ?? "작품", permission, linked_by: "user-owner", linkedAt: NOW };
        });
      return rowsOf(rows);
    }
    if (has("FROM org_worldview_change c JOIN")) {
      const rows = state.changes.filter((c) => c.worldviewId === values[0]).reverse()
        .map((c) => ({ ...c, worldview_id: c.worldviewId, actor_user_id: c.actorUserId, actorName: "구성원", approved_by: c.approvedBy, approvedAt: c.approvedAt, createdAt: NOW }));
      return rowsOf(rows);
    }
    if (has("FROM production_organization_receipt WHERE actor_user_id=$1 AND mutation_id=$2")) {
      const receipt = state.receipts.get(`${values[0]}:${values[1]}`);
      return rowsOf(receipt ? [{ request_digest: receipt.requestDigest, response: receipt.response, organization_id: receipt.organizationId }] : []);
    }
    if (has("INSERT INTO production_organization_receipt")) {
      state.receipts.set(`${values[0]}:${values[1]}`, { requestDigest: values[3] as string, response: JSON.parse(values[4] as string), organizationId: values[2] as string });
      return rowsOf([]);
    }
    if (has("INSERT INTO production_organization_audit")) return rowsOf([]);
    if (has("INSERT INTO org_worldview_change")) {
      state.changes.push({ id: values[0] as string, worldviewId: values[1] as string, actorUserId: values[2] as string,
        action: values[3] as string, summary: values[4] as string, approvedBy: null, approvedAt: null });
      return rowsOf([]);
    }
    if (has("SELECT count(*)::int count FROM org_worldview WHERE organization_id=$1")) {
      return rowsOf([{ count: [...state.worldviews.values()].filter((w) => w.organizationId === values[0]).length }]);
    }
    if (has("SELECT count(*)::int count FROM org_worldview_character WHERE worldview_id=$1")) {
      return rowsOf([{ count: [...state.characters.values()].filter((c) => c.worldviewId === values[0]).length }]);
    }
    if (has("SELECT count(*)::int count FROM org_worldview_work_link WHERE worldview_id=$1")) {
      return rowsOf([{ count: [...state.links.keys()].filter((key) => key.startsWith(`${values[0]}:`)).length }]);
    }
    if (has("INSERT INTO org_worldview(")) {
      state.worldviews.set(values[0] as string, { id: values[0] as string, organizationId: values[1] as string, title: values[2] as string, summary: values[3] as string, revision: 0 });
      return rowsOf([]);
    }
    if (has("UPDATE org_worldview SET title=")) {
      const w = state.worldviews.get(values[0] as string);
      if (w) { w.title = values[1] as string; w.summary = values[2] as string; }
      return rowsOf([]);
    }
    if (has("UPDATE org_worldview SET revision=")) {
      const w = state.worldviews.get(values[0] as string);
      if (w) w.revision = values[1] as number;
      return rowsOf([]);
    }
    if (has("INSERT INTO org_worldview_character(")) {
      state.characters.set(values[0] as string, { id: values[0] as string, worldviewId: values[1] as string, name: values[2] as string, roleTitle: values[3] as string, faction: values[4] as string, description: values[5] as string });
      return rowsOf([]);
    }
    if (has("UPDATE org_worldview_character SET name=")) {
      const c = state.characters.get(values[0] as string);
      if (c) { c.name = values[1] as string; c.roleTitle = values[2] as string; c.faction = values[3] as string; c.description = values[4] as string; }
      return rowsOf(c ? [c] : []);
    }
    if (has("DELETE FROM org_worldview_character WHERE id=$1")) {
      const c = state.characters.get(values[0] as string);
      state.characters.delete(values[0] as string);
      return rowsOf(c ? [{ name: c.name }] : []);
    }
    if (has("SELECT 1 FROM org_worldview_work_link WHERE worldview_id=$1 AND work_id=$2")) {
      return rowsOf(state.links.has(`${values[0]}:${values[1]}`) ? [{}] : []);
    }
    if (has("INSERT INTO org_worldview_work_link(")) {
      state.links.set(`${values[0]}:${values[1]}`, values[2] as WorldviewPermission);
      return rowsOf([]);
    }
    if (has("UPDATE org_worldview_work_link SET permission=")) {
      state.links.set(`${values[0]}:${values[1]}`, values[2] as WorldviewPermission);
      return rowsOf([{}]);
    }
    if (has("DELETE FROM org_worldview_work_link WHERE worldview_id=$1 AND work_id=$2")) {
      const existed = state.links.delete(`${values[0]}:${values[1]}`);
      return rowsOf(existed ? [{ work_id: values[1] }] : []);
    }
    if (has("SELECT approved_at FROM org_worldview_change WHERE id=$1")) {
      const change = state.changes.find((c) => c.id === values[0]);
      return rowsOf(change ? [{ approved_at: change.approvedAt ? new Date(change.approvedAt) : null }] : []);
    }
    if (has("UPDATE org_worldview_change SET approved_by=")) {
      const change = state.changes.find((c) => c.id === values[0]);
      if (change) { change.approvedBy = values[1] as string; change.approvedAt = NOW; }
      return rowsOf([]);
    }
    if (has("DELETE FROM shared_library_placement WHERE id=$1")) {
      state.placements.delete(values[0] as string);
      return rowsOf([]);
    }
    if (has("SELECT count(*)::int count FROM shared_library_placement WHERE scope='team'")) {
      return rowsOf([{ count: [...state.placements.values()].filter((p) => p.scope === "team" && p.workspaceId === values[0]).length }]);
    }
    if (has("SELECT count(*)::int count FROM shared_library_placement WHERE scope='organization'")) {
      return rowsOf([{ count: [...state.placements.values()].filter((p) => p.scope === "organization" && p.organizationId === values[0]).length }]);
    }
    if (has("FROM shared_library_placement WHERE id=$1")) {
      const p = state.placements.get(values[0] as string);
      return rowsOf(p ? [{ ...p, owner_user_id: p.ownerUserId, work_id: p.workId, workspace_id: p.workspaceId, organization_id: p.organizationId, createdAt: NOW, updatedAt: NOW }] : []);
    }
    if (has("FROM shared_library_placement") && has("WHERE scope='organization' AND organization_id=$1")) {
      const limit = values[1] as number;
      const rows = [...state.placements.values()]
        .filter((p) => p.scope === "organization" && p.organizationId === values[0])
        .slice(0, limit)
        .map((p) => ({ ...p, owner_user_id: p.ownerUserId, work_id: p.workId, workspace_id: p.workspaceId, organization_id: p.organizationId, createdAt: NOW, updatedAt: NOW }));
      return rowsOf(rows);
    }
    if (has("FROM shared_library_placement WHERE")) {
      const rows = [...state.placements.values()].map((p) => ({ ...p, owner_user_id: p.ownerUserId, work_id: p.workId, workspace_id: p.workspaceId, organization_id: p.organizationId, createdAt: NOW, updatedAt: NOW }));
      return rowsOf(rows);
    }
    if (has("INSERT INTO shared_library_placement(")) {
      state.placements.set(values[0] as string, { id: values[0] as string, kind: values[1] as string, title: values[2] as string,
        scope: values[3] as string, ownerUserId: values[4] as string, workId: values[5] as string | null,
        workspaceId: values[6] as string | null, organizationId: values[7] as string | null, revision: 0 });
      return rowsOf([]);
    }
    if (has("UPDATE shared_library_placement SET scope=")) {
      const p = state.placements.get(values[0] as string);
      if (p) { p.scope = values[1] as string; p.workId = values[2] as string | null; p.workspaceId = values[3] as string | null; p.organizationId = values[4] as string | null; p.revision += 1; }
      return rowsOf([]);
    }
    throw new Error(`unexpected query: ${sql.slice(0, 120)}`);
  });
  const release = vi.fn();
  const pool = new Pool();
  vi.spyOn(pool, "connect").mockResolvedValue({ query, release } as unknown as PoolClient);
  const repository = new OrgWorldviewRepository(pool);
  return { repository, controller: new OrgWorldviewController(repository), pool, state, calls };
}

async function createWorldview(fx: ReturnType<typeof fixture>, actor = OWNER): Promise<{ worldviewId: string }> {
  const result = await fx.repository.create(actor, ORG, { title: "공유 세계관", summary: "본편 세계관", mutationId: randomUUID() });
  return { worldviewId: result.worldviewId };
}

describe("조직 세계관 목록·상세", () => {
  it("조직 구성원(게스트 제외)은 전부 보고, 게스트는 연결된 본인 작품의 세계관만 본다", async () => {
    const fx = fixture();
    const { worldviewId } = await createWorldview(fx);
    await fx.repository.command(OWNER, ORG, worldviewId, { type: "link-work", workId: WORK, permission: "read", expectedRevision: 0, mutationId: randomUUID() });
    const memberList = await fx.repository.list(MEMBER, ORG);
    expect(memberList.worldviews).toHaveLength(1);
    expect(memberList.worldviews[0]?.myPermission).toBe("read");
    // 게스트는 조직 갈래가 없지만, 본인 작품 연결이 없으므로 볼 수 없다.
    const guestList = await fx.repository.list(GUEST, ORG);
    expect(guestList.worldviews).toHaveLength(0);
    // 작품 소유자(MEMBER)는 조직 member이기도 해서 보이고, 조직원이 아닌
    // 작품 소유자도 연결된 세계관을 본다 — 작품 소유권을 OUTSIDER에게 넘긴다.
    fx.state.works.set(WORK, { userId: OUTSIDER, title: "본편 1화" });
    const outsiderList = await fx.repository.list(OUTSIDER, ORG);
    expect(outsiderList.worldviews).toHaveLength(1);
    expect(outsiderList.worldviews[0]?.myPermission).toBe("read");
    const strangerList = await fx.repository.list("user-stranger", ORG);
    expect(strangerList.worldviews).toHaveLength(0);
  });

  it("상세는 게스트에게 404, 읽기는 실효 권한을 돌려준다", async () => {
    const fx = fixture();
    const { worldviewId } = await createWorldview(fx);
    await expect(fx.repository.detail(GUEST, ORG, worldviewId)).rejects.toMatchObject({ status: 404 });
    const detail = await fx.repository.detail(MEMBER, ORG, worldviewId);
    expect(detail.myPermission).toBe("read");
    expect(detail.characters).toEqual([]);
    expect(detail.links).toEqual([]);
    expect(detail.changes).toHaveLength(1);
    expect(detail.changes[0]?.action).toBe("worldview-created");
  });
});

describe("조직 세계관 생성·커맨드", () => {
  it("manager까지 만들 수 있고 member는 만들 수 없다", async () => {
    const fx = fixture();
    await expect(fx.repository.create(MEMBER, ORG, { title: "x", summary: "", mutationId: randomUUID() }))
      .rejects.toMatchObject({ status: 403 });
    const created = await fx.repository.create(MANAGER, ORG, { title: "x", summary: "", mutationId: randomUUID() });
    expect(created.revision).toBe(0);
  });

  it("편집은 manager부터, 연결·승인은 owner/admin만 할 수 있다", async () => {
    const fx = fixture();
    const { worldviewId } = await createWorldview(fx);
    // member(읽기)는 편집 불가
    await expect(fx.repository.command(MEMBER, ORG, worldviewId,
      { type: "update-worldview", title: "바꿈", summary: "", expectedRevision: 0, mutationId: randomUUID() }))
      .rejects.toMatchObject({ status: 403 });
    // manager(편집)는 제목 변경 가능, 작품 연결은 승인 권한이 없어 불가
    await fx.repository.command(MANAGER, ORG, worldviewId,
      { type: "update-worldview", title: "바꿈", summary: "", expectedRevision: 0, mutationId: randomUUID() });
    await expect(fx.repository.command(MANAGER, ORG, worldviewId,
      { type: "link-work", workId: WORK, permission: "read", expectedRevision: 1, mutationId: randomUUID() }))
      .rejects.toMatchObject({ status: 403 });
    // owner는 연결 가능
    const linked = await fx.repository.command(OWNER, ORG, worldviewId,
      { type: "link-work", workId: WORK, permission: "edit", expectedRevision: 1, mutationId: randomUUID() });
    expect(linked.revision).toBe(2);
    const detail = await fx.repository.detail(MEMBER, ORG, worldviewId);
    expect(detail.links).toHaveLength(1);
    expect(detail.links[0]?.permission).toBe("edit");
    expect(detail.myPermission).toBe("edit");
  });

  it("리비전이 다르면 409, 같은 mutationId 재전송은 같은 결과를 돌려준다", async () => {
    const fx = fixture();
    const { worldviewId } = await createWorldview(fx);
    const mutationId = randomUUID();
    const first = await fx.repository.command(OWNER, ORG, worldviewId,
      { type: "update-worldview", title: "바꿈", summary: "", expectedRevision: 0, mutationId });
    await expect(fx.repository.command(OWNER, ORG, worldviewId,
      { type: "update-worldview", title: "바꿈", summary: "", expectedRevision: 0, mutationId: randomUUID() }))
      .rejects.toMatchObject({ status: 409 });
    const replay = await fx.repository.command(OWNER, ORG, worldviewId,
      { type: "update-worldview", title: "바꿈", summary: "", expectedRevision: 0, mutationId });
    expect(replay).toEqual(first);
    expect(fx.state.worldviews.get(worldviewId)?.title).toBe("바꿈");
  });

  it("없는 작품 연결은 404, 남의 작품 연결은 본인이 아니면 403", async () => {
    const fx = fixture();
    const { worldviewId } = await createWorldview(fx);
    await expect(fx.repository.command(OWNER, ORG, worldviewId,
      { type: "link-work", workId: "work-missing", permission: "read", expectedRevision: 0, mutationId: randomUUID() }))
      .rejects.toMatchObject({ status: 404 });
    // manager는 승인 권한이 없어서 애초에 403
    await expect(fx.repository.command(MANAGER, ORG, worldviewId,
      { type: "link-work", workId: WORK, permission: "read", expectedRevision: 0, mutationId: randomUUID() }))
      .rejects.toMatchObject({ status: 403 });
  });

  it("캐릭터 추가·수정·삭제가 변경 내역에 남는다", async () => {
    const fx = fixture();
    const { worldviewId } = await createWorldview(fx);
    const added = await fx.repository.command(OWNER, ORG, worldviewId,
      { type: "add-character", name: "주인공", roleTitle: "검사", faction: "중앙청", description: "정의로운 검사", expectedRevision: 0, mutationId: randomUUID() });
    expect(added.characterId).toBeTruthy();
    await fx.repository.command(OWNER, ORG, worldviewId,
      { type: "update-character", characterId: added.characterId as string, name: "주인공", roleTitle: "수석 검사", faction: "중앙청", description: "정의로운 검사", expectedRevision: 1, mutationId: randomUUID() });
    await fx.repository.command(OWNER, ORG, worldviewId,
      { type: "remove-character", characterId: added.characterId as string, expectedRevision: 2, mutationId: randomUUID() });
    const detail = await fx.repository.detail(OWNER, ORG, worldviewId);
    expect(detail.characters).toHaveLength(0);
    expect(detail.changes.map((change) => change.action)).toEqual([
      "character-removed", "character-updated", "character-added", "worldview-created",
    ]);
  });

  it("변경 승인은 승인 권한만, 두 번 승인은 409", async () => {
    const fx = fixture();
    const { worldviewId } = await createWorldview(fx);
    const detail = await fx.repository.detail(OWNER, ORG, worldviewId);
    const changeId = detail.changes[0]?.id as string;
    await expect(fx.repository.command(MEMBER, ORG, worldviewId,
      { type: "approve-change", changeId, expectedRevision: 0, mutationId: randomUUID() }))
      .rejects.toMatchObject({ status: 403 });
    await fx.repository.command(OWNER, ORG, worldviewId,
      { type: "approve-change", changeId, expectedRevision: 0, mutationId: randomUUID() });
    await expect(fx.repository.command(OWNER, ORG, worldviewId,
      { type: "approve-change", changeId, expectedRevision: 1, mutationId: randomUUID() }))
      .rejects.toMatchObject({ status: 409 });
  });
});

describe("공용 라이브러리 소재 배치", () => {
  it("조직 공유 게시는 owner/admin/manager만, member는 403", async () => {
    const fx = fixture();
    await expect(fx.repository.createSharedLibraryPlacement(MEMBER, { kind: "asset", title: "공용 배경",
      placement: { scope: "organization", workId: null, workspaceId: null, organizationId: ORG } }))
      .rejects.toMatchObject({ status: 403 });
    const item = await fx.repository.createSharedLibraryPlacement(MANAGER, { kind: "asset", title: "공용 배경",
      placement: { scope: "organization", workId: null, workspaceId: null, organizationId: ORG } });
    expect(item.placement.scope).toBe("organization");
    expect(item.placement.organizationId).toBe(ORG);
  });

  it("배치 불변식 위반(팀 스코프인데 팀 없음)은 409", async () => {
    const fx = fixture();
    await expect(fx.repository.createSharedLibraryPlacement(MEMBER, { kind: "brush", title: "브러시",
      placement: { scope: "team", workId: null, workspaceId: null, organizationId: null } }))
      .rejects.toMatchObject({ status: 409 });
  });

  it("목록 가시성은 계약 판정을 따른다 — 조직 아이템은 구성원에게만 보인다", async () => {
    const fx = fixture();
    await fx.repository.createSharedLibraryPlacement(MANAGER, { kind: "asset", title: "조직 배경",
      placement: { scope: "organization", workId: null, workspaceId: null, organizationId: ORG } });
    await fx.repository.createSharedLibraryPlacement(MEMBER, { kind: "asset", title: "내 배경",
      placement: { scope: "personal", workId: null, workspaceId: null, organizationId: null } });
    const memberView = await fx.repository.listSharedLibrary(MEMBER, {});
    expect(memberView.items.map((item) => item.title)).toEqual(["조직 배경", "내 배경"]);
    const orgOnlyView = await fx.repository.listSharedLibrary(MEMBER, { organizationId: ORG });
    expect(orgOnlyView.items.map((item) => item.title)).toEqual(["조직 배경"]);
    expect(fx.calls.some((call) => call.sql.includes("WHERE scope='organization' AND organization_id=$1") && call.values[1] === 5000)).toBe(true);
    const outsiderOrgView = await fx.repository.listSharedLibrary(OUTSIDER, { organizationId: ORG });
    expect(outsiderOrgView.items).toEqual([]);
    const outsiderView = await fx.repository.listSharedLibrary(OUTSIDER, {});
    expect(outsiderView.items).toEqual([]);
    // 게스트는 조직 아이템을 볼 수 없다(계약: 게스트는 조직 공유 열람 제외).
    const guestView = await fx.repository.listSharedLibrary(GUEST, {});
    expect(guestView.items).toEqual([]);
  });

  it("스코프 변경은 소유자나 스코프 관리자만, 삭제는 소유자만 할 수 있다", async () => {
    const fx = fixture();
    const item = await fx.repository.createSharedLibraryPlacement(MEMBER, { kind: "template", title: "내 템플릿",
      placement: { scope: "personal", workId: null, workspaceId: null, organizationId: null } });
    await expect(fx.repository.commandSharedLibrary(OUTSIDER,
      { type: "set-scope", itemId: item.id, placement: { scope: "team", workId: null, workspaceId: "ws-1", organizationId: null } }))
      .rejects.toMatchObject({ status: 403 });
    const moved = await fx.repository.commandSharedLibrary(MEMBER,
      { type: "set-scope", itemId: item.id, placement: { scope: "team", workId: null, workspaceId: "ws-1", organizationId: null } });
    expect(moved.item?.placement.scope).toBe("team");
    const removed = await fx.repository.commandSharedLibrary(MEMBER, { type: "remove", itemId: item.id });
    expect(removed.removed).toBe(true);
    await expect(fx.repository.commandSharedLibrary(MEMBER, { type: "remove", itemId: item.id }))
      .rejects.toMatchObject({ status: 404 });
  });
});

describe("조직 세계관 컨트롤러 경계", () => {
  it("로그인이 없으면 저장소에 닿지 않고 403", async () => {
    const fx = fixture();
    expect(() => fx.controller.list({ organizationId: ORG }, undefined)).toThrow();
    expect(() => fx.controller.detail({ organizationId: ORG, worldviewId: "w" }, undefined)).toThrow();
    expect(fx.calls).toHaveLength(0);
  });

  it("잘못된 커맨드 본문은 400", () => {
    const fx = fixture();
    expect(() => fx.controller.command(
      { organizationId: ORG, worldviewId: "w" },
      { type: "link-work", workId: WORK, permission: "super", expectedRevision: 0, mutationId: randomUUID() }, OWNER))
      .toThrow();
  });

  it("작품별 세계관 조회는 소유자·비게스트 조직 구성원만 허용하고 비멤버·게스트·비로그인은 차단한다", async () => {
    const fx = fixture();
    const { worldviewId } = await createWorldview(fx);
    await fx.repository.command(OWNER, ORG, worldviewId, {
      type: "add-character", name: "서연", roleTitle: "기록관", faction: "백탑", description: "원본", expectedRevision: 0, mutationId: randomUUID(),
    });
    await fx.repository.command(OWNER, ORG, worldviewId, {
      type: "link-work", workId: WORK, permission: "read", expectedRevision: 1, mutationId: randomUUID(),
    });

    const ownerView = await fx.controller.listByWork({ workId: WORK }, MEMBER);
    expect(ownerView.worldviews).toHaveLength(1);
    expect(ownerView.worldviews[0]?.characters[0]?.name).toBe("서연");

    const managerView = await fx.repository.listByWork(MANAGER, WORK);
    expect(managerView.worldviews).toHaveLength(1);
    expect(managerView.worldviews[0]?.myPermission).toBe("edit");

    await expect(fx.repository.listByWork(OUTSIDER, WORK)).rejects.toMatchObject({ status: 404 });
    await expect(fx.repository.listByWork(GUEST, WORK)).rejects.toMatchObject({ status: 404 });
    expect(() => fx.controller.listByWork({ workId: WORK }, undefined)).toThrow();
  });
});
