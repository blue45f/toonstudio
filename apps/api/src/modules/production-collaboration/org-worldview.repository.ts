import { createHash, randomUUID } from "node:crypto";
import { ConflictException, ForbiddenException, HttpException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import {
  ORG_WORLDVIEW_FREE_POLICY, orgRoleWorldviewPermission, resolveOrgWorldviewPermission, worldviewPermissionAtLeast,
  type OrgWorldview, type OrgWorldviewChange, type OrgWorldviewChangeAction, type OrgWorldviewCharacter,
  type OrgWorldviewDetail, type OrgWorldviewMutationResult, type OrgWorldviewWorkLink, type WorldviewPermission,
} from "@toonstudio/contracts/org-worldview";
import type { OrganizationRole } from "@toonstudio/contracts/production-organization";
import {
  canManageSharedLibraryItem, canPublishToSharedLibraryScope,
  resolveVisibleSharedLibraryItems, SHARED_LIBRARY_FREE_POLICY, sharedLibraryPlacementErrors,
  type SharedLibraryItem, type SharedLibraryItemKind, type SharedLibraryPlacement,
  type SharedLibraryScope, type SharedLibraryViewerContext,
} from "@toonstudio/contracts/production-shared-library";
import type { OrgWorldviewCommand, SharedLibraryCommand, SharedLibraryPlacementCreate } from "./org-worldview.dto";
import { PRODUCTION_TEAM_POOL } from "./team-workspace.repository";

const ISO = `to_char(%s AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const iso = (column: string): string => ISO.replace("%s", column);
const hash = (value: string): string => createHash("sha256").update(value).digest("hex");
function digest(value: unknown): string {
  const canonical = (input: unknown): unknown => Array.isArray(input) ? input.map(canonical)
    : input !== null && typeof input === "object"
      ? Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, canonical(entry)])) : input;
  return hash(JSON.stringify(canonical(value)));
}
function quota(resource: string, current: number, limit: number): never {
  throw new HttpException({ code: "usage_limit_reached", resource, current, limit,
    message: "이용 한도에 도달했습니다. 사용 중인 항목을 정리한 뒤 다시 시도해주세요." }, 429);
}

interface WorldviewRow {
  id: string; organization_id: string; title: string; summary: string; revision: number;
  created_by: string; createdAt: string; updatedAt: string;
}
interface CharacterRow {
  id: string; worldview_id: string; name: string; role_title: string; faction: string;
  description: string; revision: number; created_by: string; createdAt: string; updatedAt: string;
}
interface LinkRow {
  worldview_id: string; work_id: string; workTitle: string; permission: WorldviewPermission;
  linked_by: string; linkedAt: string;
}
interface ChangeRow {
  id: string; worldview_id: string; actor_user_id: string; actorName: string;
  action: OrgWorldviewChangeAction; summary: string; approved_by: string | null; approvedAt: string | null; createdAt: string;
}
interface PlacementRow {
  id: string; kind: SharedLibraryItemKind; title: string; scope: SharedLibraryScope;
  owner_user_id: string; work_id: string | null; workspace_id: string | null; organization_id: string | null;
  revision: number; createdAt: string; updatedAt: string;
}
interface ActiveUser { id: string; email: string | null; emailVerified: Date | null }

const WORLDVIEW_COLUMNS = `w.id,w.organization_id,w.title,w.summary,w.revision,w.created_by,
  ${iso("w.created_at")} "createdAt",${iso("w.updated_at")} "updatedAt"`;
const CHARACTER_COLUMNS = `c.id,c.worldview_id,c.name,c.role_title,c.faction,c.description,c.revision,c.created_by,
  ${iso("c.created_at")} "createdAt",${iso("c.updated_at")} "updatedAt"`;

function toWorldview(row: WorldviewRow): OrgWorldview {
  return { id: row.id, organizationId: row.organization_id, title: row.title, summary: row.summary,
    revision: row.revision, createdBy: row.created_by, createdAt: row.createdAt, updatedAt: row.updatedAt };
}
function toCharacter(row: CharacterRow): OrgWorldviewCharacter {
  return { id: row.id, worldviewId: row.worldview_id, name: row.name, roleTitle: row.role_title,
    faction: row.faction, description: row.description, revision: row.revision, createdBy: row.created_by,
    createdAt: row.createdAt, updatedAt: row.updatedAt };
}
function toLink(row: LinkRow): OrgWorldviewWorkLink {
  return { worldviewId: row.worldview_id, workId: row.work_id, workTitle: row.workTitle,
    permission: row.permission, linkedBy: row.linked_by, linkedAt: row.linkedAt };
}
function toChange(row: ChangeRow): OrgWorldviewChange {
  return { id: row.id, worldviewId: row.worldview_id, actorUserId: row.actor_user_id,
    actorName: row.actorName, action: row.action, summary: row.summary,
    approvedBy: row.approved_by, approvedAt: row.approvedAt, createdAt: row.createdAt };
}
function toPlacement(row: PlacementRow): SharedLibraryItem {
  return { id: row.id, kind: row.kind, title: row.title,
    placement: { scope: row.scope, ownerUserId: row.owner_user_id, workId: row.work_id,
      workspaceId: row.workspace_id, organizationId: row.organization_id },
    revision: row.revision, updatedAt: row.updatedAt };
}

@Injectable()
export class OrgWorldviewRepository {
  constructor(@Inject(PRODUCTION_TEAM_POOL) private readonly pool: Pool) {}
  private async transaction<T>(action: (client: PoolClient) => Promise<T>, write = false): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      if (write) await client.query("SELECT pg_advisory_xact_lock(173205, 1103)");
      const result = await action(client);
      await client.query("COMMIT");
      return result;
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }
  private async activeUser(client: PoolClient, actor: string): Promise<ActiveUser> {
    const result = await client.query<ActiveUser>(`SELECT id,email,"emailVerified" FROM "user" WHERE id=$1 AND status='active' FOR SHARE`, [actor]);
    if (!result.rows[0]) throw new ForbiddenException("유효한 로그인이 필요합니다.");
    return result.rows[0];
  }
  /** 조직 멤버십. 구성원이 아니면 null(세계관 접근은 작품 연결 갈래로도 가능하다). */
  private async orgRole(client: PoolClient, actor: string, organizationId: string): Promise<OrganizationRole | null> {
    const result = await client.query<{ role: OrganizationRole }>(
      "SELECT role FROM production_organization_member WHERE organization_id=$1 AND user_id=$2", [organizationId, actor]);
    return result.rows[0]?.role ?? null;
  }
  private async requireOrgMember(client: PoolClient, actor: string, organizationId: string): Promise<OrganizationRole> {
    const role = await this.orgRole(client, actor, organizationId);
    if (!role) throw new NotFoundException("접근 가능한 조직이 없습니다.");
    return role;
  }
  /** 호출자가 소유한 작품에 붙은, 이 세계관의 연결 권한. 작품 소유자가 아니면 null. */
  private async ownedWorkPermission(client: PoolClient, actor: string, worldviewId: string): Promise<WorldviewPermission | null> {
    const result = await client.query<{ permission: WorldviewPermission }>(
      `SELECT l.permission FROM org_worldview_work_link l JOIN creator_work w ON w.id=l.work_id
       WHERE l.worldview_id=$1 AND w."userId"=$2`, [worldviewId, actor]);
    return result.rows[0]?.permission ?? null;
  }
  /** 호출자가 소유한 작품들에 붙은 세계관별 연결 권한. */
  private async ownedWorkPermissions(client: PoolClient, actor: string, worldviewIds: readonly string[]): Promise<Map<string, WorldviewPermission>> {
    const map = new Map<string, WorldviewPermission>();
    if (worldviewIds.length === 0) return map;
    const result = await client.query<{ worldview_id: string; permission: WorldviewPermission }>(
      `SELECT l.worldview_id,l.permission FROM org_worldview_work_link l JOIN creator_work w ON w.id=l.work_id
       WHERE w."userId"=$1 AND l.worldview_id = ANY($2)`, [actor, worldviewIds]);
    for (const row of result.rows) map.set(row.worldview_id, row.permission);
    return map;
  }
  private async worldviewRow(client: PoolClient, organizationId: string, worldviewId: string, lock = false): Promise<WorldviewRow> {
    const result = await client.query<WorldviewRow>(
      `SELECT ${WORLDVIEW_COLUMNS} FROM org_worldview w WHERE w.id=$1 AND w.organization_id=$2 ${lock ? "FOR UPDATE OF w" : "FOR SHARE OF w"}`,
      [worldviewId, organizationId]);
    if (!result.rows[0]) throw new NotFoundException("세계관을 찾을 수 없습니다.");
    return result.rows[0];
  }
  /** 실효 권한. 볼 수 없으면 404(존재를 흘리지 않는다). */
  private async effective(client: PoolClient, actor: string, organizationId: string, worldviewId: string)
    : Promise<{ role: OrganizationRole | null; permission: WorldviewPermission }> {
    const role = await this.orgRole(client, actor, organizationId);
    const workPermission = await this.ownedWorkPermission(client, actor, worldviewId);
    const permission = resolveOrgWorldviewPermission({ orgRole: role, workPermission });
    if (!permission) throw new NotFoundException("세계관을 찾을 수 없습니다.");
    return { role, permission };
  }
  private async recordChange(client: PoolClient, worldviewId: string, actor: string, action: OrgWorldviewChangeAction, summary: string): Promise<string> {
    const id = randomUUID();
    await client.query(`INSERT INTO org_worldview_change(id,worldview_id,actor_user_id,action,summary)
      VALUES($1,$2,$3,$4,$5)`, [id, worldviewId, actor, action, summary]);
    return id;
  }
  private async receipt(client: PoolClient, actor: string, mutationId: string, input: unknown): Promise<OrgWorldviewMutationResult | null> {
    const receipt = (await client.query<{ request_digest: string; response: OrgWorldviewMutationResult; organization_id: string }>(
      "SELECT request_digest,response,organization_id FROM production_organization_receipt WHERE actor_user_id=$1 AND mutation_id=$2", [actor, mutationId])).rows[0];
    if (!receipt) return null;
    await this.requireOrgMember(client, actor, receipt.organization_id);
    if (receipt.request_digest !== digest(input)) throw new ConflictException({ code: "idempotency_key_reuse", message: "같은 요청 ID의 내용이 다릅니다." });
    return receipt.response;
  }
  private async record(client: PoolClient, actor: string, mutationId: string, input: unknown,
    result: OrgWorldviewMutationResult, action: string, target: string): Promise<void> {
    await client.query(`INSERT INTO production_organization_receipt(actor_user_id,mutation_id,organization_id,request_digest,response)
      VALUES($1,$2,$3,$4,$5::jsonb)`, [actor, mutationId, result.organizationId, digest(input), JSON.stringify(result)]);
    await client.query(`INSERT INTO production_organization_audit(organization_id,actor_user_id,action,target_id,revision)
      VALUES($1,$2,$3,$4,$5)`, [result.organizationId, actor, action, target, result.revision]);
  }
  private async characters(client: PoolClient, worldviewId: string): Promise<OrgWorldviewCharacter[]> {
    const result = await client.query<CharacterRow>(
      `SELECT ${CHARACTER_COLUMNS} FROM org_worldview_character c WHERE c.worldview_id=$1 ORDER BY c.created_at,c.id`, [worldviewId]);
    return result.rows.map(toCharacter);
  }
  private async links(client: PoolClient, worldviewId: string): Promise<OrgWorldviewWorkLink[]> {
    const result = await client.query<LinkRow>(
      `SELECT l.worldview_id,l.work_id,coalesce(w.title,'작품') "workTitle",l.permission,l.linked_by,
       ${iso("l.linked_at")} "linkedAt" FROM org_worldview_work_link l
       JOIN creator_work w ON w.id=l.work_id WHERE l.worldview_id=$1 ORDER BY l.linked_at,l.work_id`, [worldviewId]);
    return result.rows.map(toLink);
  }
  private async changeList(client: PoolClient, worldviewId: string, since?: string): Promise<OrgWorldviewChange[]> {
    const params: unknown[] = [worldviewId];
    let where = "c.worldview_id=$1";
    if (since) { params.push(since); where += " AND c.created_at>$2"; }
    const result = await client.query<ChangeRow>(
      `SELECT c.id,c.worldview_id,c.actor_user_id,coalesce(u.name,'구성원') "actorName",c.action,c.summary,
       c.approved_by,${iso("c.approved_at")} "approvedAt",${iso("c.created_at")} "createdAt"
       FROM org_worldview_change c JOIN "user" u ON u.id=c.actor_user_id
       WHERE ${where} ORDER BY c.created_at DESC,c.id DESC LIMIT 100`, params);
    return result.rows.map(toChange);
  }
  private async detailOf(client: PoolClient, row: WorldviewRow, permission: WorldviewPermission): Promise<OrgWorldviewDetail> {
    return { worldview: toWorldview(row), myPermission: permission,
      characters: await this.characters(client, row.id), links: await this.links(client, row.id),
      changes: await this.changeList(client, row.id) };
  }

  async list(actor: string, organizationId: string)
    : Promise<{ worldviews: readonly (OrgWorldview & { myPermission: WorldviewPermission })[] }> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      const role = await this.orgRole(client, actor, organizationId);
      const all = role !== null && role !== "guest";
      const rows = (await client.query<WorldviewRow>(
        all
          ? `SELECT ${WORLDVIEW_COLUMNS} FROM org_worldview w WHERE w.organization_id=$1 ORDER BY w.created_at DESC,w.id`
          : `SELECT ${WORLDVIEW_COLUMNS} FROM org_worldview w
             JOIN org_worldview_work_link l ON l.worldview_id=w.id
             JOIN creator_work cw ON cw.id=l.work_id AND cw."userId"=$2
             WHERE w.organization_id=$1 ORDER BY w.created_at DESC,w.id`,
        all ? [organizationId] : [organizationId, actor])).rows;
      const owned = await this.ownedWorkPermissions(client, actor, rows.map((row) => row.id));
      return { worldviews: rows.map((row) => ({
        ...toWorldview(row),
        myPermission: resolveOrgWorldviewPermission({ orgRole: role, workPermission: owned.get(row.id) ?? null }) as WorldviewPermission,
      })) };
    });
  }

  /**
   * 작품에 연결된 조직 정본 세계관 상세 목록을 조회한다(기존 org_worldview_work_link_work 인덱스 사용).
   * 작품 소유자 또는 비게스트 조직 구성원만 조회할 수 있고, 권한이 없으면 404로 존재를 감춘다.
   */
  async listByWork(actor: string, workId: string): Promise<{ worldviews: readonly OrgWorldviewDetail[] }> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      const work = (await client.query<{ userId: string }>(
        `SELECT "userId" "userId" FROM creator_work WHERE id=$1`, [workId])).rows[0];
      if (!work) throw new NotFoundException("작품을 찾을 수 없습니다.");
      const isWorkOwner = work.userId === actor;
      const rows = (await client.query<WorldviewRow & { workPermission: WorldviewPermission; orgRole: OrganizationRole | null }>(
        `SELECT ${WORLDVIEW_COLUMNS},l.permission "workPermission",m.role "orgRole"
         FROM org_worldview_work_link l
         JOIN org_worldview w ON w.id=l.worldview_id
         LEFT JOIN production_organization_member m ON m.organization_id=w.organization_id AND m.user_id=$2
         WHERE l.work_id=$1 ORDER BY l.linked_at,w.id`, [workId, actor])).rows;
      const authorized = rows.flatMap((row) => {
        const permission = resolveOrgWorldviewPermission({
          orgRole: row.orgRole ?? null,
          workPermission: isWorkOwner ? row.workPermission : null,
        });
        return permission ? [{ row, permission }] : [];
      });
      if (!isWorkOwner && authorized.length === 0) throw new NotFoundException("작품을 찾을 수 없습니다.");
      const worldviews: OrgWorldviewDetail[] = [];
      for (const entry of authorized) {
        worldviews.push(await this.detailOf(client, entry.row, entry.permission));
      }
      return { worldviews };
    });
  }

  async create(actor: string, organizationId: string, input: { title: string; summary: string; mutationId: string })
    : Promise<OrgWorldviewMutationResult> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      const role = await this.requireOrgMember(client, actor, organizationId);
      if (!worldviewPermissionAtLeast(orgRoleWorldviewPermission(role), "edit")) throw new ForbiddenException("세계관을 만들 권한이 없습니다.");
      const replay = await this.receipt(client, actor, input.mutationId, { type: "create-worldview", ...input });
      if (replay) return replay;
      const count = (await client.query<{ count: number }>("SELECT count(*)::int count FROM org_worldview WHERE organization_id=$1", [organizationId])).rows[0].count;
      if (count >= ORG_WORLDVIEW_FREE_POLICY.worldviewsPerOrganization) quota("worldviews", count, ORG_WORLDVIEW_FREE_POLICY.worldviewsPerOrganization);
      const id = randomUUID();
      await client.query("INSERT INTO org_worldview(id,organization_id,title,summary,created_by) VALUES($1,$2,$3,$4,$5)",
        [id, organizationId, input.title, input.summary, actor]);
      const changeId = await this.recordChange(client, id, actor, "worldview-created", `세계관 “${input.title}”을(를) 만들었어요.`);
      const result = { organizationId, worldviewId: id, revision: 0, changeId };
      await this.record(client, actor, input.mutationId, { type: "create-worldview", ...input }, result, "org-worldview.created", id);
      return result;
    }, true);
  }

  async detail(actor: string, organizationId: string, worldviewId: string): Promise<OrgWorldviewDetail> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      const { permission } = await this.effective(client, actor, organizationId, worldviewId);
      const row = await this.worldviewRow(client, organizationId, worldviewId);
      return this.detailOf(client, row, permission);
    });
  }

  async changes(actor: string, organizationId: string, worldviewId: string, since?: string)
    : Promise<{ changes: readonly OrgWorldviewChange[] }> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      await this.effective(client, actor, organizationId, worldviewId);
      return { changes: await this.changeList(client, worldviewId, since) };
    });
  }

  async command(actor: string, organizationId: string, worldviewId: string, input: OrgWorldviewCommand)
    : Promise<OrgWorldviewMutationResult> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      const need: WorldviewPermission = input.type === "link-work" || input.type === "unlink-work"
        || input.type === "set-work-permission" || input.type === "approve-change" ? "approve" : "edit";
      const { role, permission } = await this.effective(client, actor, organizationId, worldviewId);
      if (!worldviewPermissionAtLeast(permission, need)) throw new ForbiddenException("세계관 권한이 부족합니다.");
      const row = await this.worldviewRow(client, organizationId, worldviewId, true);
      const request = { organizationId, worldviewId, ...input };
      const replay = await this.receipt(client, actor, input.mutationId, request);
      if (replay) return replay;
      if (row.revision !== input.expectedRevision) throw new ConflictException({ code: "org_worldview_revision_conflict", message: "다른 변경이 있습니다. 새로고침 후 다시 확인해주세요.", currentRevision: row.revision });
      let extra: Partial<OrgWorldviewMutationResult> = {};
      let target = worldviewId;
      let changeAction: OrgWorldviewChangeAction = "worldview-updated";
      let changeSummary = "";
      switch (input.type) {
        case "update-worldview":
          await client.query("UPDATE org_worldview SET title=$2,summary=$3 WHERE id=$1", [worldviewId, input.title, input.summary]);
          changeAction = "worldview-updated";
          changeSummary = `세계관 제목·설명을 “${input.title}”(으)로 바꿨어요.`;
          break;
        case "add-character": {
          const count = (await client.query<{ count: number }>("SELECT count(*)::int count FROM org_worldview_character WHERE worldview_id=$1", [worldviewId])).rows[0].count;
          if (count >= ORG_WORLDVIEW_FREE_POLICY.charactersPerWorldview) quota("characters", count, ORG_WORLDVIEW_FREE_POLICY.charactersPerWorldview);
          const characterId = randomUUID();
          await client.query(`INSERT INTO org_worldview_character(id,worldview_id,name,role_title,faction,description,created_by)
            VALUES($1,$2,$3,$4,$5,$6,$7)`, [characterId, worldviewId, input.name, input.roleTitle, input.faction, input.description, actor]);
          extra = { characterId };
          target = characterId;
          changeAction = "character-added";
          changeSummary = `캐릭터 “${input.name}”을(를) 추가했어요.`;
          break;
        }
        case "update-character": {
          const updated = await client.query(`UPDATE org_worldview_character SET name=$2,role_title=$3,faction=$4,description=$5,revision=revision+1,updated_at=now()
            WHERE id=$1 AND worldview_id=$6`, [input.characterId, input.name, input.roleTitle, input.faction, input.description, worldviewId]);
          if (!updated.rowCount) throw new NotFoundException("캐릭터를 찾을 수 없습니다.");
          target = input.characterId;
          changeAction = "character-updated";
          changeSummary = `캐릭터 “${input.name}”을(를) 고쳤어요.`;
          break;
        }
        case "remove-character": {
          const removed = await client.query("DELETE FROM org_worldview_character WHERE id=$1 AND worldview_id=$2 RETURNING name", [input.characterId, worldviewId]);
          if (!removed.rowCount) throw new NotFoundException("캐릭터를 찾을 수 없습니다.");
          target = input.characterId;
          changeAction = "character-removed";
          changeSummary = `캐릭터 “${removed.rows[0].name}”을(를) 지웠어요.`;
          break;
        }
        case "link-work": {
          // 작품 소유자 본인이거나 조직 대표·운영 관리자만 다른 사람의 작품을 연결할 수 있다.
          const work = (await client.query<{ userId: string; title: string }>(
            `SELECT "userId" "userId",title FROM creator_work WHERE id=$1`, [input.workId])).rows[0];
          if (!work) throw new NotFoundException("작품을 찾을 수 없습니다.");
          if (work.userId !== actor && role !== "owner" && role !== "admin") throw new ForbiddenException("본인 작품만 연결할 수 있습니다.");
          const existing = await client.query("SELECT 1 FROM org_worldview_work_link WHERE worldview_id=$1 AND work_id=$2", [worldviewId, input.workId]);
          if (!existing.rowCount) {
            const count = (await client.query<{ count: number }>("SELECT count(*)::int count FROM org_worldview_work_link WHERE worldview_id=$1", [worldviewId])).rows[0].count;
            if (count >= ORG_WORLDVIEW_FREE_POLICY.workLinksPerWorldview) quota("workLinks", count, ORG_WORLDVIEW_FREE_POLICY.workLinksPerWorldview);
            await client.query("INSERT INTO org_worldview_work_link(worldview_id,work_id,permission,linked_by) VALUES($1,$2,$3,$4)",
              [worldviewId, input.workId, input.permission, actor]);
          } else {
            await client.query("UPDATE org_worldview_work_link SET permission=$3 WHERE worldview_id=$1 AND work_id=$2",
              [worldviewId, input.workId, input.permission]);
          }
          target = input.workId;
          changeAction = "work-linked";
          changeSummary = `작품 “${work.title}”을(를) 연결했어요.`;
          break;
        }
        case "unlink-work": {
          const removed = await client.query("DELETE FROM org_worldview_work_link WHERE worldview_id=$1 AND work_id=$2 RETURNING work_id",
            [worldviewId, input.workId]);
          if (!removed.rowCount) throw new NotFoundException("연결된 작품을 찾을 수 없습니다.");
          target = input.workId;
          changeAction = "work-unlinked";
          changeSummary = "작품 연결을 해제했어요.";
          break;
        }
        case "set-work-permission": {
          const updated = await client.query("UPDATE org_worldview_work_link SET permission=$3 WHERE worldview_id=$1 AND work_id=$2",
            [worldviewId, input.workId, input.permission]);
          if (!updated.rowCount) throw new NotFoundException("연결된 작품을 찾을 수 없습니다.");
          target = input.workId;
          changeAction = "work-permission-changed";
          changeSummary = `작품 권한을 ${input.permission === "read" ? "읽기" : input.permission === "edit" ? "편집" : "승인"}(으)로 바꿨어요.`;
          break;
        }
        case "approve-change": {
          const change = (await client.query<{ approved_at: Date | null }>(
            "SELECT approved_at FROM org_worldview_change WHERE id=$1 AND worldview_id=$2", [input.changeId, worldviewId])).rows[0];
          if (!change) throw new NotFoundException("변경 내역을 찾을 수 없습니다.");
          if (change.approved_at) throw new ConflictException("이미 승인된 변경입니다.");
          await client.query("UPDATE org_worldview_change SET approved_by=$2,approved_at=now() WHERE id=$1", [input.changeId, actor]);
          target = input.changeId;
          changeAction = "change-approved";
          changeSummary = "변경 내용을 승인했어요.";
          break;
        }
      }
      const revision = row.revision + 1;
      await client.query("UPDATE org_worldview SET revision=$2,updated_at=now() WHERE id=$1", [worldviewId, revision]);
      const changeId = await this.recordChange(client, worldviewId, actor, changeAction, changeSummary);
      const result = { organizationId, worldviewId, revision, changeId, ...extra };
      await this.record(client, actor, input.mutationId, request, result, `org-worldview.${input.type}`, target);
      return result;
    }, true);
  }

  // ── 공용 라이브러리(소재 배치) ──────────────────────────────────────

  /** 서버가 멤버십에서 도출한 조회 맥락. 클라이언트가 넘긴 식별자는 검증 뒤에만 쓴다. */
  private async viewerContext(client: PoolClient, actor: string, workId?: string | null, workspaceId?: string | null)
    : Promise<SharedLibraryViewerContext> {
    const organizationRoles: Record<string, OrganizationRole> = {};
    const organizationLinkedWorkspaces: Record<string, readonly string[]> = {};
    const memberOrgs = (await client.query<{ organization_id: string; role: OrganizationRole }>(
      "SELECT organization_id,role FROM production_organization_member WHERE user_id=$1", [actor])).rows;
    for (const row of memberOrgs) organizationRoles[row.organization_id] = row.role;
    const orgIds = Object.keys(organizationRoles);
    if (orgIds.length > 0) {
      const linked = (await client.query<{ organization_id: string; workspace_id: string }>(
        "SELECT organization_id,workspace_id FROM production_organization_link WHERE organization_id = ANY($1)", [orgIds])).rows;
      for (const row of linked) {
        const list = [...(organizationLinkedWorkspaces[row.organization_id] ?? [])];
        if (!list.includes(row.workspace_id)) list.push(row.workspace_id);
        organizationLinkedWorkspaces[row.organization_id] = list;
      }
    }
    // 작품 맥락: 본인 작품만 인정한다(남의 작품 ID로는 그 작품 스코프가 열리지 않는다).
    let verifiedWorkId: string | null = null;
    if (workId) {
      const work = (await client.query<{ userId: string }>(`SELECT "userId" "userId" FROM creator_work WHERE id=$1`, [workId])).rows[0];
      if (work?.userId === actor) verifiedWorkId = workId;
    }
    // 팀 맥락: 구성원인 팀만 인정한다.
    let verifiedWorkspaceId: string | null = null;
    let teamRole: SharedLibraryViewerContext["teamRole"] = null;
    if (workspaceId) {
      const membership = (await client.query<{ role: SharedLibraryViewerContext["teamRole"] }>(
        "SELECT role FROM production_team_member WHERE workspace_id=$1 AND user_id=$2", [workspaceId, actor])).rows[0];
      if (membership) { verifiedWorkspaceId = workspaceId; teamRole = membership.role; }
    }
    // 전파: 지금 여는 팀이 연결된 조직(본인 조직이 아니어도)의 연결 팀 목록도 맥락에 넣는다.
    if (verifiedWorkspaceId) {
      const linkedOrgs = (await client.query<{ organization_id: string }>(
        "SELECT organization_id FROM production_organization_link WHERE workspace_id=$1", [verifiedWorkspaceId])).rows;
      for (const row of linkedOrgs) {
        if (organizationLinkedWorkspaces[row.organization_id]) continue;
        const linked = (await client.query<{ workspace_id: string }>(
          "SELECT workspace_id FROM production_organization_link WHERE organization_id=$1", [row.organization_id])).rows;
        organizationLinkedWorkspaces[row.organization_id] = linked.map((entry) => entry.workspace_id);
      }
    }
    return { userId: actor, workId: verifiedWorkId, workspaceId: verifiedWorkspaceId,
      teamRole, organizationRoles, organizationLinkedWorkspaces };
  }

  async listSharedLibrary(actor: string, query: { workId?: string; workspaceId?: string; organizationId?: string })
    : Promise<{ items: readonly SharedLibraryItem[]; context: SharedLibraryViewerContext }> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      const context = await this.viewerContext(client, actor, query.workId, query.workspaceId);
      if (query.organizationId) {
        const canViewOrg = Boolean(
          context.organizationRoles[query.organizationId]
          || context.organizationLinkedWorkspaces[query.organizationId],
        );
        if (!canViewOrg) return { items: [], context };
        const rows = (await client.query<PlacementRow>(
          `SELECT id,kind,title,scope,owner_user_id,work_id,workspace_id,organization_id,revision,
           ${iso("created_at")} "createdAt",${iso("updated_at")} "updatedAt"
           FROM shared_library_placement
           WHERE scope='organization' AND organization_id=$1
           ORDER BY updated_at DESC,id DESC LIMIT $2`,
          [query.organizationId, SHARED_LIBRARY_FREE_POLICY.organizationItemsPerOrganization],
        )).rows;
        return { items: resolveVisibleSharedLibraryItems(rows.map(toPlacement), context), context };
      }
      const orgIds = Object.keys(context.organizationRoles);
      const linkedOrgIds = Object.keys(context.organizationLinkedWorkspaces);
      const params: unknown[] = [actor];
      const ors: string[] = ["owner_user_id=$1", "scope='market'"];
      if (context.workspaceId) { ors.push(`workspace_id=$${params.length + 1}`); params.push(context.workspaceId); }
      if (orgIds.length > 0) { ors.push(`organization_id = ANY($${params.length + 1})`); params.push(orgIds); }
      if (linkedOrgIds.length > 0) { ors.push(`organization_id = ANY($${params.length + 1})`); params.push(linkedOrgIds); }
      const rows = (await client.query<PlacementRow>(
        `SELECT id,kind,title,scope,owner_user_id,work_id,workspace_id,organization_id,revision,
         ${iso("created_at")} "createdAt",${iso("updated_at")} "updatedAt"
         FROM shared_library_placement WHERE ${ors.join(" OR ")} ORDER BY updated_at DESC,id DESC LIMIT 500`, params)).rows;
      const items = resolveVisibleSharedLibraryItems(rows.map(toPlacement), context);
      return { items, context };
    });
  }

  async createSharedLibraryPlacement(actor: string, input: SharedLibraryPlacementCreate): Promise<SharedLibraryItem> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      const placement: SharedLibraryPlacement = { scope: input.placement.scope, ownerUserId: actor,
        workId: input.placement.workId, workspaceId: input.placement.workspaceId,
        organizationId: input.placement.organizationId };
      const errors = sharedLibraryPlacementErrors(placement);
      if (errors.length > 0) throw new ConflictException({ code: "invalid_placement", errors, message: "배치 정보가 올바르지 않습니다." });
      const context = await this.viewerContext(client, actor, placement.workId, placement.workspaceId);
      if (!canPublishToSharedLibraryScope(placement.scope, context,
        { workspaceId: placement.workspaceId, organizationId: placement.organizationId })) {
        throw new ForbiddenException("이 스코프에 올릴 권한이 없습니다.");
      }
      if (placement.scope === "team" && placement.workspaceId) {
        const count = (await client.query<{ count: number }>("SELECT count(*)::int count FROM shared_library_placement WHERE scope='team' AND workspace_id=$1", [placement.workspaceId])).rows[0].count;
        if (count >= SHARED_LIBRARY_FREE_POLICY.teamItemsPerWorkspace) quota("teamItems", count, SHARED_LIBRARY_FREE_POLICY.teamItemsPerWorkspace);
      }
      if (placement.scope === "organization" && placement.organizationId) {
        const count = (await client.query<{ count: number }>("SELECT count(*)::int count FROM shared_library_placement WHERE scope='organization' AND organization_id=$1", [placement.organizationId])).rows[0].count;
        if (count >= SHARED_LIBRARY_FREE_POLICY.organizationItemsPerOrganization) quota("organizationItems", count, SHARED_LIBRARY_FREE_POLICY.organizationItemsPerOrganization);
      }
      const id = randomUUID();
      await client.query(`INSERT INTO shared_library_placement(id,kind,title,scope,owner_user_id,work_id,workspace_id,organization_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [id, input.kind, input.title, placement.scope, actor,
        placement.workId, placement.workspaceId, placement.organizationId]);
      const row = (await client.query<PlacementRow>(
        `SELECT id,kind,title,scope,owner_user_id,work_id,workspace_id,organization_id,revision,
         ${iso("created_at")} "createdAt",${iso("updated_at")} "updatedAt" FROM shared_library_placement WHERE id=$1`, [id])).rows[0];
      return toPlacement(row);
    }, true);
  }

  async commandSharedLibrary(actor: string, input: SharedLibraryCommand): Promise<{ item?: SharedLibraryItem; removed?: boolean }> {
    return this.transaction(async (client) => {
      await this.activeUser(client, actor);
      const row = (await client.query<PlacementRow>(
        `SELECT id,kind,title,scope,owner_user_id,work_id,workspace_id,organization_id,revision,
         ${iso("created_at")} "createdAt",${iso("updated_at")} "updatedAt" FROM shared_library_placement WHERE id=$1 FOR UPDATE`, [input.itemId])).rows[0];
      if (!row) throw new NotFoundException("소재를 찾을 수 없습니다.");
      const item = toPlacement(row);
      const context = await this.viewerContext(client, actor, item.placement.workId, item.placement.workspaceId);
      if (!canManageSharedLibraryItem(item, context)) throw new ForbiddenException("이 소재를 관리할 권한이 없습니다.");
      if (input.type === "remove") {
        await client.query("DELETE FROM shared_library_placement WHERE id=$1", [input.itemId]);
        return { removed: true };
      }
      const next: SharedLibraryPlacement = { scope: input.placement.scope, ownerUserId: actor,
        workId: input.placement.workId, workspaceId: input.placement.workspaceId,
        organizationId: input.placement.organizationId };
      // 소유자는 그대로 두고 스코프만 바꾼다. 소유자를 바꾸는 배치는 위조다.
      const placement: SharedLibraryPlacement = { ...next, ownerUserId: item.placement.ownerUserId };
      const errors = sharedLibraryPlacementErrors(placement);
      if (errors.length > 0) throw new ConflictException({ code: "invalid_placement", errors, message: "배치 정보가 올바르지 않습니다." });
      // 게시 권한은 옮길 대상 스코프의 맥락으로 본다(현재 배치가 아니라).
      const targetContext = await this.viewerContext(client, actor, placement.workId, placement.workspaceId);
      if (!canPublishToSharedLibraryScope(placement.scope, targetContext,
        { workspaceId: placement.workspaceId, organizationId: placement.organizationId })) {
        throw new ForbiddenException("이 스코프로 옮길 권한이 없습니다.");
      }
      await client.query(`UPDATE shared_library_placement SET scope=$2,work_id=$3,workspace_id=$4,organization_id=$5,revision=revision+1,updated_at=now()
        WHERE id=$1`, [input.itemId, placement.scope, placement.workId, placement.workspaceId, placement.organizationId]);
      const updated = (await client.query<PlacementRow>(
        `SELECT id,kind,title,scope,owner_user_id,work_id,workspace_id,organization_id,revision,
         ${iso("created_at")} "createdAt",${iso("updated_at")} "updatedAt" FROM shared_library_placement WHERE id=$1`, [input.itemId])).rows[0];
      return { item: toPlacement(updated) };
    }, true);
  }
}
