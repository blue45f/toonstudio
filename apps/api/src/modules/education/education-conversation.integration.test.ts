import "reflect-metadata";

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { parseClassroomConversationCreateInput, type ClassroomConversationCreateInput } from "@toonstudio/contracts/classroom-conversation";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { validatePostgresIntegrationUrl } from "../../../../../scripts/run-postgres-integration-tests.mjs";
import { buildStoryAuthoringCapabilitySql, buildStoryAuthoringRuntimeAclSql } from "../../../../../scripts/story-authoring-database-contract.mjs";
import * as schema from "../../platform/database/schema";
import { EducationConversationService, hashEducationConversation } from "./education-conversation.service";
import { dbEducationConversationStore as conversations } from "./education-conversation.store";
import { EducationInstitutionService } from "./education-institution.service";
import { dbEducationStore as education } from "./education.store";

// 연결만 격리된 실제 Drizzle Pool로 바꾼다. 쿼리·트랜잭션·락·저장소 메서드는 모킹하지 않는다.
const context = vi.hoisted((): { database: NodePgDatabase<typeof schema> | null; pool: Pool | null } => ({ database: null, pool: null }));
vi.mock("../../platform/database", async () => ({
  ...await import("../../platform/database/schema"),
  get db() {
    if (!context.database) throw new Error("교실 PostgreSQL 테스트 연결이 준비되지 않았어요.");
    return context.database;
  },
  get dbPool() { return context.pool; },
}));

const target = process.env.TEST_DATABASE_URL?.trim();
if (process.env.CI && !target) throw new Error("교실 대화 통합 검증에는 명시적인 TEST_DATABASE_URL이 필요합니다.");
const namespace = `edu_conversation_${randomUUID().replaceAll("-", "")}`;
const runtimeRole = `edu_share_runtime_${randomUUID().replaceAll("-", "")}`;
const inSchema = (source: string) => source.replaceAll("public.", `"${namespace}".`)
  .replaceAll("search_path = public, pg_catalog", `search_path = "${namespace}", pg_catalog`);
const migration = (name: string) => inSchema(readFileSync(new URL(`../../platform/database/migrations/${name}`, import.meta.url), "utf8"));

const CLASS = "class-a", OTHER_CLASS = "class-b";
const STUDENT = "student-a", OTHER_STUDENT = "student-b", TEACHER = "teacher-a", OTHER_TEACHER = "teacher-b", OWNER = "owner-a";
const JOINED = "2026-12-01 00:00:00.123456+00";
const PROTECTED_RELATIONS = ["education_conversation_share", "community_post_attachment"] as const;
const EDUCATION_LOCK_RELATIONS = ["education_class", "education_class_member", "education_institution"] as const;

function input(requestId = randomUUID(), title = "장면 구성 질문"): ClassroomConversationCreateInput {
  const result = parseClassroomConversationCreateInput({ requestId, title, consent: true, consentVersion: 1,
    messages: [{ id: "question-1", role: "user", speaker: "학생", content: "이 장면의 구도를 설명해 주세요.\n선택한 문장만 제출합니다." },
      { id: "answer-1", role: "assistant", speaker: "캐릭터", content: "시선이 향하는 쪽에 여백을 두면 좋아요." }] });
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

/** 임의의 전용 schema/역할만 만들고 정리한다. 앱의 DATABASE_URL을 대체 접속으로 사용하지 않는다. */
describe.skipIf(!target)("교실 대화 실제 PostgreSQL·Drizzle·런타임 권한", () => {
  let root: Pool;
  let owner: Pool;
  let runtime: Pool;
  let service: EducationConversationService;
  let institutions: EducationInstitutionService;
  let schemaCreated = false;
  let roleCreated = false;

  beforeAll(async () => {
    if (!target) throw new Error("명시적인 TEST_DATABASE_URL이 필요합니다.");
    const database = validatePostgresIntegrationUrl(target);
    if (!database.loopback || !/(?:^|[_-])(?:test|testing|ci|integration)(?:$|[_-])/iu.test(database.databaseName)
      || /(?:^|[_-])(?:prod|production)(?:$|[_-])/iu.test(database.databaseName)) {
      throw new Error("교실 대화 통합 검증은 폐기 가능한 로컬 테스트 DB에서만 실행합니다.");
    }
    root = new Pool({ connectionString: target, max: 1, connectionTimeoutMillis: 5_000,
      options: "-c statement_timeout=10000 -c lock_timeout=5000" });
    await root.query(`CREATE SCHEMA "${namespace}"`); schemaCreated = true;
    owner = new Pool({ connectionString: target, max: 4, connectionTimeoutMillis: 5_000,
      options: `-c search_path=${namespace},pg_catalog -c statement_timeout=10000 -c lock_timeout=5000` });
    // 0164는 같은 운영 ACL 계약의 관계다. 부모 FK만 제공하고 두 새 테이블은 실제 migration으로 만든다.
    await owner.query(`CREATE TABLE "user" (id text PRIMARY KEY, name text, role text NOT NULL DEFAULT 'user', status text NOT NULL DEFAULT 'active');
      CREATE TABLE community_cafe (id text PRIMARY KEY);
      CREATE TABLE fan_post (id text PRIMARY KEY)`);
    await owner.query(migration("0143_education_institution_class.sql"));
    await owner.query(migration("0163_classroom_conversations.sql"));
    await owner.query(migration("0164_community_post_attachments.sql"));
    await root.query(`CREATE ROLE "${runtimeRole}" NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`); roleCreated = true;
    await root.query(`GRANT USAGE ON SCHEMA "${namespace}" TO "${runtimeRole}";
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
        "${namespace}".education_institution, "${namespace}".education_class, "${namespace}".education_class_member,
        "${namespace}".education_class_invite, "${namespace}".education_assignment, "${namespace}".education_submission TO "${runtimeRole}"`);
    await root.query(`GRANT SELECT ON TABLE "${namespace}".education_license_ledger TO "${runtimeRole}"`);
    // 기존 교육 DML 권한 위에 새 사본의 RLS·열별 UPDATE 제한을 실제 운영 SQL 그대로 적용한다.
    await root.query(inSchema(buildStoryAuthoringRuntimeAclSql(runtimeRole)));
    await root.query(inSchema(buildStoryAuthoringCapabilitySql(runtimeRole)));
    runtime = new Pool({ connectionString: target, max: 6, connectionTimeoutMillis: 5_000, application_name: namespace,
      options: `-c search_path=${namespace},pg_catalog -c role=${runtimeRole} -c statement_timeout=10000 -c lock_timeout=5000` });
    context.pool = runtime; context.database = drizzle(runtime, { schema });
    service = new EducationConversationService(education, conversations);
    institutions = new EducationInstitutionService(education, { isAdmin: async () => false });
  }, 30_000);

  beforeEach(async () => {
    await owner.query('TRUNCATE "user" CASCADE');
    await owner.query(`INSERT INTO "user" (id,name) VALUES
      ('owner-a','기관 A 관리자'),('owner-b','기관 B 관리자'),('teacher-a','반 A 교사'),('teacher-b','반 B 교사'),
      ('student-a','학생 A'),('student-b','학생 B'),('outside','미참여 사용자');
      INSERT INTO education_institution (id,name,kind,"ownerId") VALUES ('institution-a','기관 A','academy','owner-a'),('institution-b','기관 B','academy','owner-b');
      INSERT INTO education_class (id,"institutionId",name,"templateId","createdBy") VALUES
        ('class-a','institution-a','반 A','webtoon-foundation','owner-a'),('class-b','institution-b','반 B','webtoon-foundation','owner-b')`);
    for (const [userId, classId, role] of [
      [STUDENT, CLASS, "student"], [OTHER_STUDENT, CLASS, "student"], [TEACHER, CLASS, "instructor"], [OTHER_TEACHER, OTHER_CLASS, "instructor"],
    ]) await owner.query('INSERT INTO education_class_member (id,"classId","userId",role,"joinedAt") VALUES ($1,$2,$3,$4,$5::timestamptz)',
      [`member-${userId}`, classId, userId, role, JOINED]);
  });

  afterAll(async () => {
    await runtime?.end(); context.database = null; context.pool = null;
    await owner?.end();
    if (root) {
      try {
        // 운영 ACL의 BEGIN 안에서 실패해도 같은 관리 연결의 중단된 transaction을 먼저 정리한다.
        await root.query("ROLLBACK");
        if (schemaCreated) await root.query(`DROP SCHEMA "${namespace}" CASCADE`);
        if (roleCreated) await root.query(`DROP ROLE "${runtimeRole}"`);
      } finally { await root.end(); }
    }
  });

  async function create(actorId = STUDENT, classId = CLASS, submission = input()) {
    const row = await conversations.create(actorId, classId, submission, hashEducationConversation(submission));
    if (!row) throw new Error("학생 대화 사본을 생성하지 못했어요.");
    return row;
  }

  async function waitForRowLocks(count: number): Promise<void> {
    await vi.waitFor(async () => {
      const result = await root.query<{ count: number }>("SELECT count(*)::int AS count FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock'", [namespace]);
      expect(result.rows[0]?.count).toBeGreaterThanOrEqual(count);
    }, { timeout: 3_000, interval: 20 });
  }

  it("실제 비소유 runtime에서 실행하고 immutable 열·DELETE·TRUNCATE를 허용하지 않는다", async () => {
    const identity = await runtime.query<{ actor: string; superuser: boolean; bypass: boolean }>(
      'SELECT current_user AS actor,rolsuper AS superuser,rolbypassrls AS bypass FROM pg_roles WHERE rolname=current_user');
    expect(identity.rows[0]).toEqual({ actor: runtimeRole, superuser: false, bypass: false });
    const row = await create();
    for (const column of ["studentId", "classId", "studentMembershipId", "membershipJoinedAt", "requestId", "consentedAt", "consentVersion"]) {
      await expect(runtime.query(`UPDATE education_conversation_share SET "${column}"="${column}" WHERE id=$1`, [row.id])).rejects.toMatchObject({ code: "42501" });
    }
    await expect(runtime.query("DELETE FROM education_conversation_share WHERE id=$1", [row.id])).rejects.toMatchObject({ code: "42501" });
    await expect(runtime.query("TRUNCATE education_conversation_share")).rejects.toMatchObject({ code: "42501" });
    expect((await conversations.review(TEACHER, CLASS, row.id, { revision: 1, status: "approved", reason: "확인했어요." }))?.revision).toBe(2);
    expect((await conversations.revoke(STUDENT, CLASS, row.id))?.status).toBe("revoked");
  });

  it.each(PROTECTED_RELATIONS)("%s의 PG17 MAINTAIN 권한 변경을 거부하고 PG16 capability도 실행한다", async (name) => {
    const version = await root.query<{ version: number }>("SELECT pg_catalog.current_setting('server_version_num')::integer AS version");
    expect(version.rows).toHaveLength(1);
    const capability = inSchema(buildStoryAuthoringCapabilitySql(runtimeRole));
    if ((version.rows[0]?.version ?? 0) >= 170000) {
      const relation = `"${namespace}".${name}`;
      for (const permission of [
        { grantee: `"${runtimeRole}"`, subject: `'${runtimeRole}'`, grantOption: false },
        { grantee: "PUBLIC", subject: "0::oid", grantOption: false },
        { grantee: `"${runtimeRole}"`, subject: `'${runtimeRole}'`, grantOption: true },
      ]) {
        try {
          await root.query(`GRANT MAINTAIN ON TABLE ${relation} TO ${permission.grantee}${permission.grantOption ? " WITH GRANT OPTION" : ""}`);
          const privilege = await root.query<{ maintain: boolean; grantOption: boolean }>(`SELECT
            pg_catalog.has_table_privilege(${permission.subject}, '${relation}', 'MAINTAIN') AS maintain,
            pg_catalog.has_table_privilege(${permission.subject}, '${relation}', 'MAINTAIN WITH GRANT OPTION') AS "grantOption"`);
          expect(privilege.rows[0]).toEqual({ maintain: true, grantOption: permission.grantOption });
          await expect(root.query(capability)).rejects.toMatchObject({
            code: "P0001", message: "교실 대화·보드 파일의 런타임 권한 또는 RLS 정책이 불완전합니다",
          });
        } finally {
          await root.query(`REVOKE MAINTAIN ON TABLE ${relation} FROM "${runtimeRole}", PUBLIC`);
          await root.query(capability);
        }
      }
    } else {
      // 지원하지 않는 권한을 조회하는 순간 PG16에서는 오류가 난다. 같은 운영 SQL을 실제 실행한다.
      await expect(root.query(capability)).resolves.toMatchObject({ command: "DO" });
    }
  });

  it.each(PROTECTED_RELATIONS)("%s의 단독 restrictive 정책은 준비 완료로 인정하지 않는다", async (name) => {
    const relation = `"${namespace}".${name}`;
    const capability = inSchema(buildStoryAuthoringCapabilitySql(runtimeRole));
    try {
      await root.query(`DROP POLICY story_authoring_api ON ${relation};
        CREATE POLICY story_authoring_api ON ${relation} AS RESTRICTIVE FOR ALL TO "${runtimeRole}" USING (true) WITH CHECK (true)`);
      await expect(root.query(capability)).rejects.toMatchObject({
        code: "P0001", message: "교실 대화·보드 파일의 런타임 권한 또는 RLS 정책이 불완전합니다",
      });
    } finally {
      await root.query(`DROP POLICY IF EXISTS story_authoring_api ON ${relation};
        CREATE POLICY story_authoring_api ON ${relation} AS PERMISSIVE FOR ALL TO "${runtimeRole}" USING (true) WITH CHECK (true)`);
      await root.query(capability);
    }
  });

  it("회원·반·기관의 전체 UPDATE 없이 updatedAt 한 열만으로 잠그고 사본을 만든다", async () => {
    const relations = EDUCATION_LOCK_RELATIONS.map((name) => `"${namespace}".${name}`).join(", ");
    const capability = inSchema(buildStoryAuthoringCapabilitySql(runtimeRole));
    try {
      await root.query(`REVOKE UPDATE ON TABLE ${relations} FROM "${runtimeRole}"`);
      // 테이블 UPDATE를 회수하면 열별 UPDATE도 사라진다. 운영 ACL로 updatedAt만 다시 부여한다.
      await root.query(inSchema(buildStoryAuthoringRuntimeAclSql(runtimeRole)));
      const privileges = await root.query<{ name: string; tableUpdate: boolean; updateColumns: string[] }>(`SELECT
        relation.relname AS name,
        pg_catalog.has_table_privilege($1, relation.oid, 'UPDATE') AS "tableUpdate",
        ARRAY(SELECT attribute.attname::text FROM pg_catalog.pg_attribute attribute
          WHERE attribute.attrelid=relation.oid AND attribute.attnum>0 AND NOT attribute.attisdropped
            AND pg_catalog.has_column_privilege($1, relation.oid, attribute.attname, 'UPDATE')
          ORDER BY attribute.attnum) AS "updateColumns"
        FROM pg_catalog.pg_class relation JOIN pg_catalog.pg_namespace space ON space.oid=relation.relnamespace
        WHERE space.nspname=$2 AND relation.relname=ANY($3::text[]) ORDER BY relation.relname`,
      [runtimeRole, namespace, EDUCATION_LOCK_RELATIONS]);
      expect(privileges.rows).toEqual(EDUCATION_LOCK_RELATIONS.map((name) => ({ name, tableUpdate: false, updateColumns: ["updatedAt"] })));
      await root.query(capability);
      const row = await create();
      expect((await conversations.get(TEACHER, CLASS, row.id))?.messages).toEqual(row.messages);
    } finally {
      await root.query("ROLLBACK");
      await root.query(`GRANT UPDATE ON TABLE ${relations} TO "${runtimeRole}"`);
      await root.query(capability);
    }
  });

  it("migration 재실행은 사본·제약·RLS를 보존하고 PUBLIC 권한을 만들지 않는다", async () => {
    const row = await create();
    await owner.query(migration("0163_classroom_conversations.sql"));
    await owner.query(migration("0164_community_post_attachments.sql"));
    await root.query(inSchema(buildStoryAuthoringCapabilitySql(runtimeRole)));
    expect((await conversations.get(STUDENT, CLASS, row.id))?.messages).toEqual(row.messages);
    await expect(runtime.query("UPDATE education_conversation_share SET status='revoked' WHERE id=$1", [row.id])).rejects.toMatchObject({ code: "23514" });
    expect((await conversations.get(STUDENT, CLASS, row.id))?.status).toBe("pending");
    const privileges = await owner.query<{ publicGrants: number; rls: boolean }>(`SELECT c.relrowsecurity AS rls,
      (SELECT count(*)::int FROM aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) acl WHERE acl.grantee=0) AS "publicGrants"
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname='education_conversation_share'`, [namespace]);
    expect(privileges.rows[0]).toEqual({ publicGrants: 0, rls: true });
  });

  it("저장소 SQL에서도 다른 학생·다른 반 교사·미참여자의 조회·검토·철회를 차단한다", async () => {
    const first = await create(); const second = await create(OTHER_STUDENT);
    expect((await conversations.list(STUDENT, CLASS, null)).map((row) => row.id)).toEqual([first.id]);
    expect(new Set((await conversations.list(TEACHER, CLASS, null)).map((row) => row.id))).toEqual(new Set([first.id, second.id]));
    expect((await conversations.get(OWNER, CLASS, first.id))?.id).toBe(first.id);
    for (const actor of [OTHER_STUDENT, OTHER_TEACHER, "outside"]) {
      expect(await conversations.get(actor, CLASS, first.id)).toBeNull();
      expect(await conversations.review(actor, CLASS, first.id, { revision: 1, status: "approved", reason: "" })).toBeNull();
      expect(await conversations.revoke(actor, CLASS, first.id)).toBeNull();
    }
    expect(await conversations.list(OTHER_TEACHER, CLASS, null)).toEqual([]);
    expect(await conversations.get(OTHER_TEACHER, OTHER_CLASS, first.id)).toBeNull();
    expect(await conversations.revoke(TEACHER, CLASS, first.id)).toBeNull();
    const submission = input();
    for (const actor of [TEACHER, OTHER_TEACHER, "outside"]) {
      expect(await conversations.create(actor, CLASS, submission, hashEducationConversation(submission))).toBeNull();
    }
  });

  it("PostgreSQL joinedAt의 마이크로초를 그대로 보존해 제출 직후 사본이 숨겨지지 않는다", async () => {
    const row = await create();
    const stored = await owner.query<{ same: boolean; joined: string }>(`SELECT s."membershipJoinedAt"=m."joinedAt" AS same,
      to_char(s."membershipJoinedAt" AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS joined
      FROM education_conversation_share s JOIN education_class_member m ON m.id=s."studentMembershipId" WHERE s.id=$1`, [row.id]);
    expect(stored.rows[0]).toEqual({ same: true, joined: "2026-12-01T00:00:00.123456Z" });
    expect((await conversations.get(TEACHER, CLASS, row.id))?.id).toBe(row.id);
  });

  it("동시 같은 제출은 한 사본만 만들고 같은 키의 변경된 내용은 서비스에서 충돌한다", async () => {
    const submission = input();
    const saved = await Promise.all([create(STUDENT, CLASS, submission), create(STUDENT, CLASS, submission)]);
    expect(saved[0]?.id).toBe(saved[1]?.id);
    expect((await conversations.list(STUDENT, CLASS, null))).toHaveLength(1);
    await expect(service.create(STUDENT, CLASS, { ...submission, title: "다른 내용의 제목" })).rejects.toMatchObject({ status: 409 });
    expect((await conversations.get(STUDENT, CLASS, saved[0]?.id ?? ""))?.title).toBe(submission.title);
  });

  it("같은 revision의 동시 검토는 하나만 적용하며 오래된 검토가 새 결과를 덮지 않는다", async () => {
    const row = await create();
    const reviewed = await Promise.all([
      conversations.review(TEACHER, CLASS, row.id, { revision: 1, status: "approved", reason: "첫 검토" }),
      conversations.review(OWNER, CLASS, row.id, { revision: 1, status: "rejected", reason: "보완 필요" }),
    ]);
    expect(reviewed.filter((value) => value !== null)).toHaveLength(1);
    const latest = await conversations.get(STUDENT, CLASS, row.id);
    expect(latest?.revision).toBe(2);
    expect(await conversations.review(OWNER, CLASS, row.id, { revision: 1, status: "approved", reason: "오래된 창" })).toBeNull();
    expect(await conversations.get(STUDENT, CLASS, row.id)).toEqual(latest);
  });

  it.each([true, false])("실제 행 락에서 검토·철회를 함께 대기시켜도 철회가 우선한다 (검토 먼저=%s)", async (reviewFirst) => {
    const row = await create(); const blocker = await owner.connect();
    const review = () => conversations.review(TEACHER, CLASS, row.id, { revision: 1, status: "approved", reason: "원문을 인용한 검토" });
    const revoke = () => conversations.revoke(STUDENT, CLASS, row.id);
    const waiting: Array<Promise<PromiseSettledResult<unknown>[]>> = [];
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT id FROM education_conversation_share WHERE id=$1 FOR UPDATE", [row.id]);
      waiting.push(Promise.allSettled([reviewFirst ? review() : revoke()]));
      await waitForRowLocks(1);
      waiting.push(Promise.allSettled([reviewFirst ? revoke() : review()]));
      await waitForRowLocks(2);
      await blocker.query("COMMIT");
    } finally {
      try { await blocker.query("ROLLBACK"); }
      finally { blocker.release(); await Promise.all(waiting); }
    }
    const results = (await Promise.all(waiting)).flat();
    expect(results).toHaveLength(2);
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    // 추가 철회로 경합 실패를 덮지 않고 두 요청 직후의 저장 상태를 확인한다.
    const rows = await conversations.list(STUDENT, CLASS, null);
    expect(rows).toHaveLength(1);
    const withdrawn = rows[0];
    expect(withdrawn).toMatchObject({ id: row.id, status: "revoked", messages: [], requestDigest: null, reviewReason: "", reviewedBy: null, reviewedAt: null });
    expect(await conversations.get(TEACHER, CLASS, row.id)).toBeNull();
    expect(await conversations.get(STUDENT, CLASS, row.id)).toBeNull();
    expect(await conversations.review(OWNER, CLASS, row.id, { revision: withdrawn?.revision ?? 0, status: "approved", reason: "복원 시도" })).toBeNull();
    expect((await conversations.revoke(STUDENT, CLASS, row.id))?.revision).toBe(withdrawn?.revision);
  }, 15_000);

  it("기관 집계와 동시 제외는 한 참여에 한 번만 적용하고 새 세대는 보호한다", async () => {
    await owner.query(`INSERT INTO education_license_ledger (id, "institutionId", seats, "amountKrw", "recordedBy", status)
      VALUES ('one', 'institution-a', 8, 0, 'owner-a', 'recorded'), ('two', 'institution-a', 30, 0, 'owner-a', 'voided')`);
    const group = await institutions.createClass(OWNER, "institution-a", { name: "심화반" });
    const second = await institutions.createInvite(OWNER, group.class.id, { role: "student" });
    await institutions.joinClassWithInvite(STUDENT, second);
    expect(await institutions.enrollment(OWNER, "institution-a")).toMatchObject({ students: 2, memberships: 3, recordedSeats: 8 });
    const body = { studentId: STUDENT, joinedAt: new Date(JOINED).toISOString() };
    const remove = (actor: string) => institutions.removeStudent(actor, CLASS, `member-${STUDENT}`, body);
    const results = await Promise.allSettled([remove(TEACHER), remove(OWNER)]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await institutions.enrollment(OWNER, "institution-a")).toMatchObject({ students: 2, memberships: 2, recordedSeats: 8 });
    const invitation = await institutions.createInvite(OWNER, CLASS, { role: "student" });
    await institutions.joinClassWithInvite(STUDENT, invitation);
    await expect(remove(TEACHER)).rejects.toMatchObject({ status: 409 });
    expect((await education.findClassMember(CLASS, STUDENT))?.status).toBe("active");
  });

  it("실제 초대 재가입 뒤에는 이전 공유 동의를 되살리지 않고 새 제출만 공개한다", async () => {
    const submission = input(); const row = await create(STUDENT, CLASS, submission);
    const invitation = await institutions.createInvite(OWNER, CLASS, { role: "student" });
    await education.updateClassMember(`member-${STUDENT}`, { status: "removed" });
    expect(await conversations.list(TEACHER, CLASS, null)).toEqual([]);
    await institutions.joinClassWithInvite(STUDENT, { code: invitation.code });
    expect(await conversations.get(TEACHER, CLASS, row.id)).toBeNull();
    expect(await conversations.get(STUDENT, CLASS, row.id)).toBeNull();
    await expect(service.create(STUDENT, CLASS, submission)).rejects.toMatchObject({ status: 409 });
    const next = await create();
    expect((await conversations.list(TEACHER, CLASS, null)).map((value) => value.id)).toEqual([next.id]);
    expect((await conversations.revoke(STUDENT, CLASS, row.id))?.status).toBe("revoked");
  });

  it("학생에서 교사로 바뀌었다가 학생으로 돌아와도 이전 제출 동의가 되살아나지 않는다", async () => {
    const row = await create();
    await education.updateClassMember(`member-${STUDENT}`, { role: "instructor" });
    expect(await conversations.get(TEACHER, CLASS, row.id)).toBeNull();
    await education.updateClassMember(`member-${STUDENT}`, { role: "student" });
    expect(await conversations.get(TEACHER, CLASS, row.id)).toBeNull();
    expect(await conversations.get(STUDENT, CLASS, row.id)).toBeNull();
    const next = await create();
    expect((await conversations.list(TEACHER, CLASS, null)).map((value) => value.id)).toEqual([next.id]);
  });

  it("마지막 일회용 초대를 동시에 사용해도 한 명만 가입하고 코드와 회원 기록이 함께 남는다", async () => {
    const { items } = await institutions.createStudentInvites(TEACHER, CLASS, { count: 2 });
    const [one, two] = items;
    if (!one || !two) throw new Error("일회용 초대 발급에 실패했습니다.");
    await expect(institutions.joinClassWithInvite("missing-user", one)).rejects.toThrow();
    const outcomes = await Promise.allSettled(["outside", OTHER_TEACHER].map((actor) =>
      institutions.joinClassWithInvite(actor, { code: one.code })));
    expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.find((r) => r.status === "rejected")).toMatchObject({ reason: { status: 409 } });
    const participants = (await education.listClassMembers(CLASS)).filter((r) => r.userId === "outside" || r.userId === OTHER_TEACHER);
    expect(participants).toHaveLength(1);
    expect(participants[0]?.role).toBe("student");
    await institutions.revokeInvite(OWNER, CLASS, two.invite.id);
    await expect(institutions.joinClassWithInvite("outside", two)).rejects.toMatchObject({ status: 409 });
    const list = await education.listInvitesByClass(CLASS);
    expect(list.find((r) => r.id === one.invite.id)?.usedCount).toBe(1);
    expect(list.find((r) => r.id === two.invite.id)?.usedCount).toBe(0);
  });

  it("발급·취소 대기 중 강사가 학생으로 바뀌면 기존 초대를 변경하지 않는다", async () => {
    const [issued] = (await institutions.createStudentInvites(OWNER, CLASS, { count: 1 })).items;
    if (!issued) throw new Error("교실 초대가 없습니다.");
    const blocker = await owner.connect();
    let attempts: Promise<PromiseSettledResult<unknown>[]> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("UPDATE education_class_member SET role='student' WHERE id=$1", [`member-${TEACHER}`]);
      attempts = Promise.allSettled([
        institutions.createStudentInvites(TEACHER, CLASS, { count: 2 }),
        institutions.revokeInvite(TEACHER, CLASS, issued.invite.id),
      ]);
      await waitForRowLocks(2);
      await blocker.query("COMMIT");
    } finally {
      try { await blocker.query("ROLLBACK"); } finally { blocker.release(); await attempts; }
    }
    expect((await attempts)?.map((item) => item.status)).toEqual(["rejected", "rejected"]);
    const rows = await education.listInvitesByClass(CLASS);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.revokedAt).toBeNull();
  }, 15_000);

  it("한 사람이 서로 다른 두 초대를 동시에 쓰면 좌석 하나만 사용한다", async () => {
    const { items } = await institutions.createStudentInvites(OWNER, CLASS, { count: 2 });
    await owner.query(`INSERT INTO education_assignment (id,"classId",title,week,"createdBy")
      VALUES ('concurrent','class-a','첫 과제',1,'owner-a')`);
    const joined = await Promise.all(items.map(({ code }) => institutions.joinClassWithInvite("outside", { code })));
    expect(await education.listSubmissionsByAssignment("concurrent")).toHaveLength(1);
    expect(new Set(joined.map((r) => r.member.id)).size).toBe(1);
    expect((await education.listInvitesByClass(CLASS)).map((r) => r.usedCount).sort()).toEqual([0, 1]);
  });

  it("대기 중이던 이전 재가입 UPDATE가 DB의 더 새로운 참여 세대를 과거로 되돌리지 않는다", async () => {
    const invitation = await institutions.createInvite(OWNER, CLASS, { role: "student" });
    await education.updateClassMember(`member-${STUDENT}`, { status: "removed" });
    const blocker = await owner.connect();
    let waiting: Promise<PromiseSettledResult<unknown>[]> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query('SELECT id FROM education_class_member WHERE id=$1 FOR UPDATE', [`member-${STUDENT}`]);
      waiting = Promise.allSettled([institutions.joinClassWithInvite(STUDENT, { code: invitation.code })]);
      await waitForRowLocks(1);
      await blocker.query(`UPDATE education_class_member SET status='active',"joinedAt"='2099-01-01 00:00:00.654321+00'::timestamptz WHERE id=$1`, [`member-${STUDENT}`]);
      await blocker.query("COMMIT");
    } finally {
      try { await blocker.query("ROLLBACK"); }
      finally { blocker.release(); await waiting; }
    }
    const outcome = (await waiting)?.[0];
    if (outcome?.status === "rejected") expect(outcome.reason).toMatchObject({ status: 409 });
    else expect(outcome?.status).toBe("fulfilled");
    const retained = await owner.query<{ current: boolean }>(`SELECT "joinedAt">='2099-01-01 00:00:00.654321+00'::timestamptz AS current FROM education_class_member WHERE id=$1`, [`member-${STUDENT}`]);
    expect(retained.rows[0]?.current).toBe(true);
  }, 15_000);

  it("교사 역할 철회·기관 중단은 다음 SQL부터 막지만 학생 본인의 사본 삭제는 남긴다", async () => {
    const row = await create();
    await education.updateClassMember(`member-${TEACHER}`, { role: "student" });
    expect(await conversations.get(TEACHER, CLASS, row.id)).toBeNull();
    expect(await conversations.review(TEACHER, CLASS, row.id, { revision: 1, status: "approved", reason: "" })).toBeNull();
    await education.updateInstitution("institution-a", { status: "suspended" });
    expect(await conversations.get(OWNER, CLASS, row.id)).toBeNull();
    expect(await conversations.list(STUDENT, CLASS, null)).toEqual([]);
    expect((await conversations.revoke(STUDENT, CLASS, row.id))?.status).toBe("revoked");
  });
});
