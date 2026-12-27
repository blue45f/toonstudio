#![forbid(unsafe_code)]
//! 제작 협업 핵심 도메인(`0053`, `0084`, `0085`, `0109`, `0112`, `0140`) PG17 SQL 정본 상수.
//!
//! - 모든 시각 컬럼은 `timestamptz` 정본이다(`now()`, `AT TIME ZONE 'UTC'`).
//! - `*_CLIENT_SQL` / `LIST_*` 상수는 `with_query_client` 전용 비잠금 SQL이다.
//! - `*_FOR_SHARE_SQL` / `*_FOR_UPDATE_SQL` / `ADVISORY_XACT_LOCK_SQL`은 `with_rw_tx` 전용이다.
//! - `token_hash`는 어떤 `SELECT` / `RETURNING` 투영 목록에도 포함하지 않는다.
//! - 런타임 DDL 및 RLS 의존 구문은 0건이다.

macro_rules! ts_tz_utc {
    ($col:expr) => {
        concat!(
            "to_char((",
            $col,
            r#" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#
        )
    };
}

macro_rules! team_project_access_sql {
    ($actor:expr) => {
        concat!(
            r#"EXISTS (SELECT 1 FROM public."creator_work" cw WHERE cw."id" = p."workId" AND cw."deletedAt" IS NULL AND ("#,
            r#"cw."userId" = "#,
            $actor,
            r#"::text OR EXISTS (SELECT 1 FROM public."creator_work_collaborator" c "#,
            r#"WHERE c."workId" = cw."id" AND c."userId" = "#,
            $actor,
            r#"::text AND c."status" = 'active' AND c."role" IN ('admin', 'editor', 'commenter', 'viewer'))))"#
        )
    };
}

// ── 0. 공통 잠금·사용자·운영 정책 ─────────────────────────────────────────────

pub const ADVISORY_XACT_LOCK_SQL: &str = "SELECT pg_advisory_xact_lock($1::int4, $2::int4)";

pub const SET_TEAM_OWNER_CONSTRAINTS_IMMEDIATE_SQL: &str =
    "SET CONSTRAINTS production_team_owner_identity, production_team_member_owner_identity IMMEDIATE";

pub const SET_ORG_OWNER_CONSTRAINTS_IMMEDIATE_SQL: &str =
    "SET CONSTRAINTS production_organization_owner_identity, production_organization_member_owner_identity IMMEDIATE";

pub const SELECT_ACTIVE_USER_CLIENT_SQL: &str =
    r#"SELECT "id"::text, "email"::text, ("emailVerified" IS NOT NULL) FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1"#;

pub const SELECT_ACTIVE_USER_FOR_SHARE_SQL: &str =
    r#"SELECT "id"::text, "email"::text, ("emailVerified" IS NOT NULL) FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL LIMIT 1 FOR SHARE"#;

pub const SELECT_ACTIVE_USERS_FOR_SHARE_SQL: &str =
    r#"SELECT "id"::text, "email"::text, ("emailVerified" IS NOT NULL) FROM public."user" WHERE "id" = ANY($1::text[]) AND "status" = 'active' AND "deletedAt" IS NULL AND "mergedIntoUserId" IS NULL ORDER BY "id" ASC FOR SHARE"#;

pub const SELECT_USER_DISPLAY_NAME_CLIENT_SQL: &str =
    r#"SELECT COALESCE(NULLIF(BTRIM("name"::text), ''), '구성원') FROM public."user" WHERE "id" = $1::text LIMIT 1"#;

pub const SELECT_OPERATION_POLICY_CLIENT_SQL: &str = concat!(
    r#"SELECT revision::int4, payload, "#,
    ts_tz_utc!("updated_at"),
    r#" FROM public.production_operation_policy WHERE id = 1"#
);

pub const SELECT_OPERATION_POLICY_FOR_SHARE_SQL: &str = concat!(
    r#"SELECT revision::int4, payload, "#,
    ts_tz_utc!("updated_at"),
    r#" FROM public.production_operation_policy WHERE id = 1 FOR SHARE"#
);

// ── 1. 제작 프로젝트 핵심(`0053` + `0084`) ────────────────────────────────────

pub const SELECT_PROJECT_CLIENT_SQL: &str = r#"SELECT p."id"::text, p."workId"::text, p."modelVersion"::int4, p."revision"::int4, p."aggregate"
FROM public."production_project" p
WHERE p."id" = $1::text
LIMIT 1"#;

pub const SELECT_PROJECT_FOR_UPDATE_SQL: &str = r#"SELECT p."id"::text, p."workId"::text, p."modelVersion"::int4, p."revision"::int4, p."aggregate"
FROM public."production_project" p
WHERE p."id" = $1::text
LIMIT 1
FOR UPDATE"#;

pub const SELECT_PROJECT_BY_WORK_CLIENT_SQL: &str = r#"SELECT p."id"::text, p."workId"::text, p."modelVersion"::int4, p."revision"::int4, p."aggregate"
FROM public."production_project" p
WHERE p."workId" = $1::text
LIMIT 1"#;

pub const SELECT_PROJECT_ID_BY_WORK_FOR_UPDATE_SQL: &str = r#"SELECT "id"::text
FROM public."production_project"
WHERE "workId" = $1::text
LIMIT 1
FOR UPDATE"#;

pub const LIST_PROJECTS_CLIENT_SQL: &str = r#"SELECT p."id"::text, p."workId"::text, p."modelVersion"::int4, p."revision"::int4, p."aggregate",
       cw."userId"::text, c."role"::text, c."status"::text
FROM public."production_project" p
INNER JOIN public."creator_work" cw ON cw."id" = p."workId" AND cw."deletedAt" IS NULL
LEFT JOIN public."creator_work_collaborator" c ON c."workId" = cw."id" AND c."userId" = $1::text
WHERE cw."userId" = $1::text OR c."userId" = $1::text"#;

pub const SELECT_WORK_ACCESS_CLIENT_SQL: &str = r#"SELECT cw."userId"::text, c."role"::text, c."status"::text
FROM public."creator_work" cw
LEFT JOIN public."creator_work_collaborator" c ON c."workId" = cw."id" AND c."userId" = $2::text
WHERE cw."id" = $1::text AND cw."deletedAt" IS NULL
LIMIT 1"#;

pub const SELECT_WORK_COVER_CLIENT_SQL: &str =
    r#"SELECT "userId"::text, "cover"::text FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1"#;

pub const LOCK_WORK_FOR_UPDATE_SQL: &str =
    r#"SELECT "userId"::text FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1 FOR UPDATE"#;

pub const LOCK_WORK_FOR_SHARE_SQL: &str =
    r#"SELECT "id"::text FROM public."creator_work" WHERE "id" = $1::text AND "deletedAt" IS NULL LIMIT 1 FOR SHARE"#;

pub const LOCK_WORK_COLLABORATOR_FOR_SHARE_SQL: &str =
    r#"SELECT "workId"::text FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text LIMIT 1 FOR SHARE"#;

pub const SELECT_PROJECT_RECEIPT_SQL: &str = r#"SELECT "requestDigest"::text, "response"
FROM public."production_project_mutation_receipt"
WHERE "projectId" = $1::text AND "actorUserId" = $2::text AND "mutationId" = $3::text
LIMIT 1"#;

pub const INSERT_PROJECT_SQL: &str = r#"INSERT INTO public."production_project"
  ("id", "workId", "organizationId", "title", "collaborationModel", "modelVersion", "revision", "aggregate", "createdBy", "createdAt", "updatedAt")
VALUES
  ($1::text, $2::text, $3::text, $4::text, $5::text, $6::int4, $7::int4, $8::jsonb, $9::text, $10::text::timestamptz, $11::text::timestamptz)"#;

pub const UPDATE_PROJECT_OPTIMISTIC_SQL: &str = r#"UPDATE public."production_project"
SET "title" = $3::text,
    "organizationId" = $4::text,
    "collaborationModel" = $5::text,
    "modelVersion" = $6::int4,
    "revision" = $7::int4,
    "aggregate" = $8::jsonb,
    "updatedAt" = $9::text::timestamptz
WHERE "id" = $1::text AND "revision" = $2::int4
RETURNING "revision"::int4"#;

pub const INSERT_PROJECT_EVENT_SQL: &str = r#"INSERT INTO public."production_project_event"
  ("id", "projectId", "aggregateRevision", "actorUserId", "actorPartyId", "action", "targetType", "targetId", "beforeDigest", "afterDigest", "reason", "occurredAt")
VALUES
  ($1::text, $2::text, $3::int4, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text, $10::text, $11::text, $12::text::timestamptz)"#;

pub const INSERT_PROJECT_RECEIPT_SQL: &str = r#"INSERT INTO public."production_project_mutation_receipt"
  ("projectId", "actorUserId", "mutationId", "requestDigest", "resultRevision", "response")
VALUES
  ($1::text, $2::text, $3::text, $4::text, $5::int4, $6::jsonb)"#;

// ── 2. 팀 워크스페이스(`0085` + `0112`) ──────────────────────────────────────

pub const LIST_TEAM_WORKSPACES_CLIENT_SQL: &str = concat!(
    r#"SELECT w.id::text, w.name::text, w.owner_user_id::text, w.revision::int4, "#,
    ts_tz_utc!("w.created_at"),
    r#", m.role::text, "#,
    r#"(SELECT count(*)::int8 FROM public.production_team_project l INNER JOIN public."production_project" p ON p."id" = l.project_id WHERE l.workspace_id = w.id AND "#,
    team_project_access_sql!("$1"),
    r#"), "#,
    r#"(SELECT count(*)::int8 FROM public.production_team_member mc WHERE mc.workspace_id = w.id), "#,
    r#"(SELECT count(*)::int8 FROM public.production_team_invite ic WHERE ic.workspace_id = w.id AND ic.revoked_at IS NULL AND ic.accepted_at IS NULL AND ic.expires_at > now()) "#,
    r#"FROM public.production_team_workspace w "#,
    r#"INNER JOIN public.production_team_member m ON m.workspace_id = w.id AND m.user_id = $1::text "#,
    r#"ORDER BY w.created_at DESC, w.id ASC LIMIT 100"#
);

pub const SELECT_TEAM_WORKSPACE_CLIENT_SQL: &str = concat!(
    r#"SELECT w.id::text, w.name::text, w.owner_user_id::text, w.revision::int4, "#,
    ts_tz_utc!("w.created_at"),
    r#", m.role::text, "#,
    r#"(SELECT count(*)::int8 FROM public.production_team_project l INNER JOIN public."production_project" p ON p."id" = l.project_id WHERE l.workspace_id = w.id AND "#,
    team_project_access_sql!("$1"),
    r#"), "#,
    r#"(SELECT count(*)::int8 FROM public.production_team_member mc WHERE mc.workspace_id = w.id), "#,
    r#"(SELECT count(*)::int8 FROM public.production_team_invite ic WHERE ic.workspace_id = w.id AND ic.revoked_at IS NULL AND ic.accepted_at IS NULL AND ic.expires_at > now()) "#,
    r#"FROM public.production_team_workspace w "#,
    r#"INNER JOIN public.production_team_member m ON m.workspace_id = w.id AND m.user_id = $1::text "#,
    r#"WHERE w.id = $2::text LIMIT 1"#
);

pub const SELECT_TEAM_WORKSPACE_FOR_SHARE_SQL: &str = concat!(
    r#"SELECT w.id::text, w.name::text, w.owner_user_id::text, w.revision::int4, "#,
    ts_tz_utc!("w.created_at"),
    r#", m.role::text "#,
    r#"FROM public.production_team_workspace w "#,
    r#"INNER JOIN public.production_team_member m ON m.workspace_id = w.id AND m.user_id = $1::text "#,
    r#"WHERE w.id = $2::text LIMIT 1 FOR SHARE OF w, m"#
);

pub const SELECT_TEAM_WORKSPACE_FOR_UPDATE_SQL: &str = concat!(
    r#"SELECT w.id::text, w.name::text, w.owner_user_id::text, w.revision::int4, "#,
    ts_tz_utc!("w.created_at"),
    r#", m.role::text "#,
    r#"FROM public.production_team_workspace w "#,
    r#"INNER JOIN public.production_team_member m ON m.workspace_id = w.id AND m.user_id = $1::text "#,
    r#"WHERE w.id = $2::text LIMIT 1 FOR UPDATE OF w FOR SHARE OF m"#
);

pub const SELECT_TEAM_WORKSPACE_REVISION_FOR_UPDATE_SQL: &str =
    r#"SELECT revision::int4 FROM public.production_team_workspace WHERE id = $1::text LIMIT 1 FOR UPDATE"#;

pub const LIST_TEAM_WORKSPACE_PROJECTS_CLIENT_SQL: &str = concat!(
    r#"SELECT p."id"::text, p."workId"::text, p."title"::text, cw."userId"::text "#,
    r#"FROM public.production_team_project l "#,
    r#"INNER JOIN public."production_project" p ON p."id" = l.project_id "#,
    r#"INNER JOIN public."creator_work" cw ON cw."id" = p."workId" AND cw."deletedAt" IS NULL "#,
    r#"WHERE l.workspace_id = $2::text AND "#,
    team_project_access_sql!("$1"),
    r#" ORDER BY p."title" ASC, p."id" ASC"#
);

pub const LIST_TEAM_MEMBERS_CLIENT_SQL: &str = concat!(
    r#"SELECT m.user_id::text, COALESCE(NULLIF(BTRIM(u."name"::text), ''), '구성원'), m.role::text, "#,
    ts_tz_utc!("m.joined_at"),
    r#" FROM public.production_team_member m "#,
    r#"INNER JOIN public."user" u ON u."id" = m.user_id "#,
    r#"WHERE m.workspace_id = $1::text ORDER BY m.joined_at ASC, m.user_id ASC"#
);

pub const LIST_TEAM_PENDING_INVITES_CLIENT_SQL: &str = concat!(
    r#"SELECT id::text, email::text, role::text, "#,
    ts_tz_utc!("expires_at"),
    r#" FROM public.production_team_invite "#,
    r#"WHERE workspace_id = $1::text AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > now() "#,
    r#"ORDER BY created_at ASC"#
);

pub const SELECT_TEAM_USAGE_COUNTS_CLIENT_SQL: &str = r#"SELECT
  (SELECT count(*)::int8 FROM public.production_team_workspace WHERE owner_user_id = $1::text),
  (SELECT count(*)::int8 FROM public.production_team_project WHERE workspace_id = $2::text),
  (SELECT count(*)::int8 FROM public.production_team_member WHERE workspace_id = $2::text),
  (SELECT count(*)::int8 FROM public.production_team_invite WHERE workspace_id = $2::text AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > now())"#;

pub const SELECT_TEAM_RECEIPT_SQL: &str = r#"SELECT request_digest::text, response, workspace_id::text
FROM public.production_team_receipt
WHERE actor_user_id = $1::text AND mutation_id = $2::text::uuid
LIMIT 1"#;

pub const INSERT_TEAM_RECEIPT_SQL: &str = r#"INSERT INTO public.production_team_receipt
  (actor_user_id, mutation_id, workspace_id, request_digest, response)
VALUES ($1::text, $2::text::uuid, $3::text, $4::text, $5::jsonb)"#;

pub const INSERT_TEAM_AUDIT_SQL: &str = r#"INSERT INTO public.production_team_audit
  (workspace_id, actor_user_id, action, target_id, revision)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4)"#;

pub const COUNT_TEAM_OWNED_SQL: &str =
    r#"SELECT count(*)::int8 FROM public.production_team_workspace WHERE owner_user_id = $1::text"#;

pub const COUNT_TEAM_PROJECTS_SQL: &str =
    r#"SELECT count(*)::int8 FROM public.production_team_project WHERE workspace_id = $1::text"#;

pub const COUNT_TEAM_CAPACITY_SQL: &str = r#"SELECT (
  (SELECT count(*) FROM public.production_team_member WHERE workspace_id = $1::text) +
  (SELECT count(*) FROM public.production_team_invite WHERE workspace_id = $1::text AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > now())
)::int8"#;

pub const INSERT_TEAM_WORKSPACE_SQL: &str =
    r#"INSERT INTO public.production_team_workspace (id, name, owner_user_id) VALUES ($1::text, $2::text, $3::text)"#;

pub const UPDATE_TEAM_WORKSPACE_NAME_SQL: &str =
    r#"UPDATE public.production_team_workspace SET name = $2::text WHERE id = $1::text"#;

pub const UPDATE_TEAM_WORKSPACE_OWNER_SQL: &str =
    r#"UPDATE public.production_team_workspace SET owner_user_id = $2::text WHERE id = $1::text"#;

pub const UPDATE_TEAM_WORKSPACE_REVISION_SQL: &str =
    r#"UPDATE public.production_team_workspace SET revision = $2::int4, updated_at = now() WHERE id = $1::text"#;

pub const INSERT_TEAM_MEMBER_SQL: &str =
    r#"INSERT INTO public.production_team_member (workspace_id, user_id, role) VALUES ($1::text, $2::text, $3::text)"#;

pub const SELECT_TEAM_MEMBER_EXISTS_SQL: &str =
    r#"SELECT 1 FROM public.production_team_member WHERE workspace_id = $1::text AND user_id = $2::text LIMIT 1"#;

pub const SELECT_TEAM_MEMBER_ROLE_SQL: &str =
    r#"SELECT role::text FROM public.production_team_member WHERE workspace_id = $1::text AND user_id = $2::text LIMIT 1"#;

pub const SELECT_TEAM_MEMBER_BY_EMAIL_SQL: &str = r#"SELECT 1
FROM public.production_team_member m
INNER JOIN public."user" u ON u."id" = m.user_id
WHERE m.workspace_id = $1::text AND lower(u."email") = $2::text
LIMIT 1"#;

pub const UPDATE_TEAM_MEMBER_ROLE_SQL: &str =
    r#"UPDATE public.production_team_member SET role = $3::text WHERE workspace_id = $1::text AND user_id = $2::text"#;

pub const DELETE_TEAM_MEMBER_SQL: &str =
    r#"DELETE FROM public.production_team_member WHERE workspace_id = $1::text AND user_id = $2::text"#;

pub const REVOKE_TEAM_CONFLICTING_INVITES_SQL: &str = r#"UPDATE public.production_team_invite
SET revoked_at = now()
WHERE workspace_id = $1::text AND revoked_at IS NULL AND accepted_at IS NULL
  AND (expires_at <= now() OR email = $2::text)"#;

pub const INSERT_TEAM_INVITE_SQL: &str = r#"INSERT INTO public.production_team_invite
  (id, workspace_id, email, role, token_hash, created_by, expires_at)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text::timestamptz)"#;

pub const REVOKE_TEAM_INVITE_SQL: &str = r#"UPDATE public.production_team_invite
SET revoked_at = now()
WHERE id = $1::text AND workspace_id = $2::text AND accepted_at IS NULL"#;

pub const PREVIEW_TEAM_INVITE_CLIENT_SQL: &str = concat!(
    r#"SELECT i.workspace_id::text, i.email::text, i.role::text, (i.accepted_at IS NOT NULL), "#,
    ts_tz_utc!("i.expires_at"),
    r#", w.name::text, COALESCE(NULLIF(BTRIM(u."name"::text), ''), '구성원'), "#,
    r#"EXISTS (SELECT 1 FROM public.production_team_member m WHERE m.workspace_id = i.workspace_id AND m.user_id = $2::text) "#,
    r#"FROM public.production_team_invite i "#,
    r#"INNER JOIN public.production_team_workspace w ON w.id = i.workspace_id "#,
    r#"LEFT JOIN public."user" u ON u."id" = i.created_by "#,
    r#"WHERE i.token_hash = $1::text AND i.revoked_at IS NULL AND i.expires_at > now() LIMIT 1"#
);

pub const SELECT_TEAM_INVITE_FOR_ACCEPT_SQL: &str = r#"SELECT id::text, workspace_id::text, email::text, role::text, (accepted_at IS NOT NULL)
FROM public.production_team_invite
WHERE token_hash = $1::text AND revoked_at IS NULL AND expires_at > now()
LIMIT 1
FOR UPDATE"#;

pub const MARK_TEAM_INVITE_ACCEPTED_SQL: &str =
    r#"UPDATE public.production_team_invite SET accepted_at = COALESCE(accepted_at, now()) WHERE id = $1::text"#;

pub const SELECT_OWNED_PROJECT_FOR_TEAM_LINK_SQL: &str = r#"SELECT p."id"::text
FROM public."production_project" p
INNER JOIN public."creator_work" w ON w."id" = p."workId"
WHERE p."id" = $1::text AND w."userId" = $2::text AND w."deletedAt" IS NULL
LIMIT 1
FOR SHARE OF w"#;

pub const SELECT_TEAM_PROJECT_LINK_SQL: &str =
    r#"SELECT workspace_id::text FROM public.production_team_project WHERE project_id = $1::text LIMIT 1"#;

pub const INSERT_TEAM_PROJECT_LINK_SQL: &str =
    r#"INSERT INTO public.production_team_project (project_id, workspace_id, linked_by) VALUES ($1::text, $2::text, $3::text)"#;

pub const DELETE_TEAM_PROJECT_LINK_SQL: &str =
    r#"DELETE FROM public.production_team_project WHERE project_id = $1::text AND workspace_id = $2::text"#;

pub const LOCK_TEAM_LINKED_WORK_FOR_TRANSFER_SQL: &str = r#"SELECT w."id"::text, w."userId"::text
FROM public."creator_work" w
INNER JOIN public."production_project" p ON p."workId" = w."id"
INNER JOIN public.production_team_project l ON l.project_id = p."id"
WHERE p."id" = $1::text AND l.workspace_id = $2::text AND w."deletedAt" IS NULL
LIMIT 1
FOR UPDATE OF w"#;

pub const UPDATE_WORK_OWNER_SQL: &str =
    r#"UPDATE public."creator_work" SET "userId" = $2::text WHERE "id" = $1::text AND "deletedAt" IS NULL"#;

pub const DELETE_WORK_COLLABORATOR_SQL: &str =
    r#"DELETE FROM public."creator_work_collaborator" WHERE "workId" = $1::text AND "userId" = $2::text"#;

pub const UPSERT_PREV_OWNER_COLLABORATOR_ADMIN_SQL: &str = r#"INSERT INTO public."creator_work_collaborator"
  ("workId", "userId", "role", "status", "invitationId", "invitedBy", "respondedAt")
VALUES ($1::text, $2::text, 'admin', 'active', $3::text, $4::text, now())
ON CONFLICT ("workId", "userId") DO UPDATE
SET "role" = 'admin', "status" = 'active', "invitedBy" = EXCLUDED."invitedBy", "respondedAt" = now(), "updatedAt" = now()"#;

pub const TEAM_AUDIT_SELECT_PREFIX: &str = concat!(
    r#"SELECT a.id::int8, a.actor_user_id::text, COALESCE(NULLIF(BTRIM(u."name"::text), ''), '구성원'), "#,
    r#"a.action::text, a.target_id::text, COALESCE(tu."name", ti.email, tp."title", tw.name), "#,
    r#"a.revision::int4, "#,
    ts_tz_utc!("a.occurred_at"),
    r#" FROM public.production_team_audit a "#,
    r#"INNER JOIN public."user" u ON u."id" = a.actor_user_id "#,
    r#"LEFT JOIN public."user" tu ON tu."id" = a.target_id "#,
    r#"LEFT JOIN public.production_team_invite ti ON ti.id = a.target_id "#,
    r#"LEFT JOIN public."production_project" tp ON tp."id" = a.target_id "#,
    r#"LEFT JOIN public.production_team_workspace tw ON tw.id = a.target_id "#,
    r#"WHERE a.workspace_id = $1::text"#
);

// ── 3. 조직(`0109` + `0140` 세계관 회수 로그) ─────────────────────────────────

pub const LIST_ORGS_CLIENT_SQL: &str = concat!(
    r#"SELECT o.id::text, o.name::text, o.kind::text, o.description::text, o.owner_user_id::text, o.revision::int4, "#,
    ts_tz_utc!("o.created_at"),
    r#", "#,
    ts_tz_utc!("o.updated_at"),
    r#", m.role::text, "#,
    r#"(SELECT count(*)::int8 FROM public.production_organization_member mc WHERE mc.organization_id = o.id), "#,
    r#"(SELECT count(*)::int8 FROM public.production_organization_invite ic WHERE ic.organization_id = o.id AND ic.revoked_at IS NULL AND ic.accepted_at IS NULL AND ic.expires_at > now()), "#,
    r#"(SELECT count(*)::int8 FROM public.production_organization_link lc WHERE lc.organization_id = o.id) "#,
    r#"FROM public.production_organization o "#,
    r#"INNER JOIN public.production_organization_member m ON m.organization_id = o.id AND m.user_id = $1::text "#,
    r#"ORDER BY o.created_at DESC, o.id ASC LIMIT 100"#
);

pub const SELECT_ORG_CLIENT_SQL: &str = concat!(
    r#"SELECT o.id::text, o.name::text, o.kind::text, o.description::text, o.owner_user_id::text, o.revision::int4, "#,
    ts_tz_utc!("o.created_at"),
    r#", "#,
    ts_tz_utc!("o.updated_at"),
    r#", m.role::text, "#,
    r#"(SELECT count(*)::int8 FROM public.production_organization_member mc WHERE mc.organization_id = o.id), "#,
    r#"(SELECT count(*)::int8 FROM public.production_organization_invite ic WHERE ic.organization_id = o.id AND ic.revoked_at IS NULL AND ic.accepted_at IS NULL AND ic.expires_at > now()), "#,
    r#"(SELECT count(*)::int8 FROM public.production_organization_link lc WHERE lc.organization_id = o.id) "#,
    r#"FROM public.production_organization o "#,
    r#"INNER JOIN public.production_organization_member m ON m.organization_id = o.id AND m.user_id = $1::text "#,
    r#"WHERE o.id = $2::text LIMIT 1"#
);

pub const SELECT_ORG_FOR_SHARE_SQL: &str = concat!(
    r#"SELECT o.id::text, o.name::text, o.kind::text, o.description::text, o.owner_user_id::text, o.revision::int4, "#,
    ts_tz_utc!("o.created_at"),
    r#", "#,
    ts_tz_utc!("o.updated_at"),
    r#", m.role::text "#,
    r#"FROM public.production_organization o "#,
    r#"INNER JOIN public.production_organization_member m ON m.organization_id = o.id AND m.user_id = $1::text "#,
    r#"WHERE o.id = $2::text LIMIT 1 FOR SHARE OF o, m"#
);

pub const SELECT_ORG_FOR_UPDATE_SQL: &str = concat!(
    r#"SELECT o.id::text, o.name::text, o.kind::text, o.description::text, o.owner_user_id::text, o.revision::int4, "#,
    ts_tz_utc!("o.created_at"),
    r#", "#,
    ts_tz_utc!("o.updated_at"),
    r#", m.role::text "#,
    r#"FROM public.production_organization o "#,
    r#"INNER JOIN public.production_organization_member m ON m.organization_id = o.id AND m.user_id = $1::text "#,
    r#"WHERE o.id = $2::text LIMIT 1 FOR UPDATE OF o FOR SHARE OF m"#
);

pub const SELECT_ORG_REVISION_FOR_UPDATE_SQL: &str =
    r#"SELECT revision::int4 FROM public.production_organization WHERE id = $1::text LIMIT 1 FOR UPDATE"#;

pub const LIST_ORG_MEMBERS_CLIENT_SQL: &str = concat!(
    r#"SELECT m.user_id::text, COALESCE(NULLIF(BTRIM(u."name"::text), ''), '구성원'), m.role::text, "#,
    ts_tz_utc!("m.joined_at"),
    r#" FROM public.production_organization_member m "#,
    r#"INNER JOIN public."user" u ON u."id" = m.user_id "#,
    r#"WHERE m.organization_id = $1::text ORDER BY m.joined_at ASC, m.user_id ASC"#
);

pub const LIST_ORG_PENDING_INVITES_CLIENT_SQL: &str = concat!(
    r#"SELECT id::text, email::text, role::text, "#,
    ts_tz_utc!("expires_at"),
    r#" FROM public.production_organization_invite "#,
    r#"WHERE organization_id = $1::text AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > now() "#,
    r#"ORDER BY created_at ASC"#
);

pub const LIST_ORG_NOTICES_CLIENT_SQL: &str = concat!(
    r#"SELECT n.id::text, n.body::text, COALESCE(NULLIF(BTRIM(u."name"::text), ''), '구성원'), "#,
    ts_tz_utc!("n.created_at"),
    r#" FROM public.production_organization_notice n "#,
    r#"INNER JOIN public."user" u ON u."id" = n.author_user_id "#,
    r#"WHERE n.organization_id = $1::text ORDER BY n.created_at DESC, n.id DESC LIMIT $2::int8"#
);

pub const LIST_ORG_LINKS_CLIENT_SQL: &str = r#"SELECT workspace_id::text
FROM public.production_organization_link
WHERE organization_id = $1::text
ORDER BY linked_at ASC, workspace_id ASC"#;

pub const SELECT_ORG_RECEIPT_SQL: &str = r#"SELECT request_digest::text, response, organization_id::text
FROM public.production_organization_receipt
WHERE actor_user_id = $1::text AND mutation_id = $2::text::uuid
LIMIT 1"#;

pub const INSERT_ORG_RECEIPT_SQL: &str = r#"INSERT INTO public.production_organization_receipt
  (actor_user_id, mutation_id, organization_id, request_digest, response)
VALUES ($1::text, $2::text::uuid, $3::text, $4::text, $5::jsonb)"#;

pub const INSERT_ORG_AUDIT_SQL: &str = r#"INSERT INTO public.production_organization_audit
  (organization_id, actor_user_id, action, target_id, revision)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4)"#;

pub const COUNT_ORG_OWNED_SQL: &str =
    r#"SELECT count(*)::int8 FROM public.production_organization WHERE owner_user_id = $1::text"#;

pub const COUNT_ORG_LINKS_SQL: &str =
    r#"SELECT count(*)::int8 FROM public.production_organization_link WHERE organization_id = $1::text"#;

pub const COUNT_ORG_NOTICES_SQL: &str =
    r#"SELECT count(*)::int8 FROM public.production_organization_notice WHERE organization_id = $1::text"#;

pub const COUNT_ORG_CAPACITY_SQL: &str = r#"SELECT (
  (SELECT count(*) FROM public.production_organization_member WHERE organization_id = $1::text) +
  (SELECT count(*) FROM public.production_organization_invite WHERE organization_id = $1::text AND revoked_at IS NULL AND accepted_at IS NULL AND expires_at > now())
)::int8"#;

pub const INSERT_ORG_SQL: &str = r#"INSERT INTO public.production_organization
  (id, name, kind, description, owner_user_id)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text)"#;

pub const UPDATE_ORG_PROFILE_SQL: &str =
    r#"UPDATE public.production_organization SET name = $2::text, kind = $3::text, description = $4::text WHERE id = $1::text"#;

pub const UPDATE_ORG_OWNER_SQL: &str =
    r#"UPDATE public.production_organization SET owner_user_id = $2::text WHERE id = $1::text"#;

pub const UPDATE_ORG_REVISION_SQL: &str =
    r#"UPDATE public.production_organization SET revision = $2::int4, updated_at = now() WHERE id = $1::text"#;

pub const INSERT_ORG_MEMBER_SQL: &str =
    r#"INSERT INTO public.production_organization_member (organization_id, user_id, role) VALUES ($1::text, $2::text, $3::text)"#;

pub const SELECT_ORG_MEMBER_EXISTS_SQL: &str =
    r#"SELECT 1 FROM public.production_organization_member WHERE organization_id = $1::text AND user_id = $2::text LIMIT 1"#;

pub const SELECT_ORG_MEMBER_ROLE_SQL: &str =
    r#"SELECT role::text FROM public.production_organization_member WHERE organization_id = $1::text AND user_id = $2::text LIMIT 1"#;

pub const SELECT_ORG_MEMBER_BY_EMAIL_SQL: &str = r#"SELECT 1
FROM public.production_organization_member m
INNER JOIN public."user" u ON u."id" = m.user_id
WHERE m.organization_id = $1::text AND lower(u."email") = $2::text
LIMIT 1"#;

pub const UPDATE_ORG_MEMBER_ROLE_SQL: &str =
    r#"UPDATE public.production_organization_member SET role = $3::text WHERE organization_id = $1::text AND user_id = $2::text"#;

pub const DELETE_ORG_MEMBER_SQL: &str =
    r#"DELETE FROM public.production_organization_member WHERE organization_id = $1::text AND user_id = $2::text"#;

pub const SELECT_ORG_LINK_EXISTS_SQL: &str =
    r#"SELECT 1 FROM public.production_organization_link WHERE organization_id = $1::text AND workspace_id = $2::text LIMIT 1"#;

pub const INSERT_ORG_LINK_SQL: &str =
    r#"INSERT INTO public.production_organization_link (organization_id, workspace_id, linked_by) VALUES ($1::text, $2::text, $3::text)"#;

pub const DELETE_ORG_LINK_SQL: &str =
    r#"DELETE FROM public.production_organization_link WHERE organization_id = $1::text AND workspace_id = $2::text"#;

pub const INSERT_ORG_NOTICE_SQL: &str =
    r#"INSERT INTO public.production_organization_notice (id, organization_id, author_user_id, body) VALUES ($1::text, $2::text, $3::text, $4::text)"#;

pub const DELETE_ORG_NOTICE_SQL: &str =
    r#"DELETE FROM public.production_organization_notice WHERE id = $1::text AND organization_id = $2::text"#;

pub const REVOKE_ORG_CONFLICTING_INVITES_SQL: &str = r#"UPDATE public.production_organization_invite
SET revoked_at = now()
WHERE organization_id = $1::text AND revoked_at IS NULL AND accepted_at IS NULL
  AND (expires_at <= now() OR email = $2::text)"#;

pub const INSERT_ORG_INVITE_SQL: &str = r#"INSERT INTO public.production_organization_invite
  (id, organization_id, email, role, token_hash, created_by, expires_at)
VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text::timestamptz)"#;

pub const REVOKE_ORG_INVITE_SQL: &str = r#"UPDATE public.production_organization_invite
SET revoked_at = now()
WHERE id = $1::text AND organization_id = $2::text AND accepted_at IS NULL"#;

pub const PREVIEW_ORG_INVITE_CLIENT_SQL: &str = concat!(
    r#"SELECT i.organization_id::text, i.email::text, i.role::text, (i.accepted_at IS NOT NULL), "#,
    ts_tz_utc!("i.expires_at"),
    r#", o.name::text, o.kind::text, COALESCE(NULLIF(BTRIM(u."name"::text), ''), '구성원'), "#,
    r#"EXISTS (SELECT 1 FROM public.production_organization_member m WHERE m.organization_id = i.organization_id AND m.user_id = $2::text) "#,
    r#"FROM public.production_organization_invite i "#,
    r#"INNER JOIN public.production_organization o ON o.id = i.organization_id "#,
    r#"LEFT JOIN public."user" u ON u."id" = i.created_by "#,
    r#"WHERE i.token_hash = $1::text AND i.revoked_at IS NULL AND i.expires_at > now() LIMIT 1"#
);

pub const SELECT_ORG_INVITE_FOR_ACCEPT_SQL: &str = r#"SELECT id::text, organization_id::text, email::text, role::text, (accepted_at IS NOT NULL)
FROM public.production_organization_invite
WHERE token_hash = $1::text AND revoked_at IS NULL AND expires_at > now()
LIMIT 1
FOR UPDATE"#;

pub const MARK_ORG_INVITE_ACCEPTED_SQL: &str =
    r#"UPDATE public.production_organization_invite SET accepted_at = COALESCE(accepted_at, now()) WHERE id = $1::text"#;

pub const SELECT_ORG_WORLDVIEW_IDS_SQL: &str =
    r#"SELECT id::text FROM public.org_worldview WHERE organization_id = $1::text"#;

pub const INSERT_ORG_WORLDVIEW_MEMBER_REVOKED_SQL: &str = r#"INSERT INTO public.org_worldview_change
  (id, worldview_id, actor_user_id, action, summary)
VALUES ($1::text, $2::text, $3::text, 'member-access-revoked', $4::text)"#;

#[cfg(test)]
mod tests {
    use super::super::{
        assert_lock_free_read_sql, assert_no_naive_timestamp_cast, assert_no_runtime_ddl,
        assert_no_token_hash_projection, assert_sequential_placeholders,
    };
    use super::*;

    const READ_CLIENT_SQL: &[&str] = &[
        SELECT_ACTIVE_USER_CLIENT_SQL,
        SELECT_USER_DISPLAY_NAME_CLIENT_SQL,
        SELECT_OPERATION_POLICY_CLIENT_SQL,
        SELECT_PROJECT_CLIENT_SQL,
        SELECT_PROJECT_BY_WORK_CLIENT_SQL,
        LIST_PROJECTS_CLIENT_SQL,
        SELECT_WORK_ACCESS_CLIENT_SQL,
        SELECT_WORK_COVER_CLIENT_SQL,
        LIST_TEAM_WORKSPACES_CLIENT_SQL,
        SELECT_TEAM_WORKSPACE_CLIENT_SQL,
        LIST_TEAM_WORKSPACE_PROJECTS_CLIENT_SQL,
        LIST_TEAM_MEMBERS_CLIENT_SQL,
        LIST_TEAM_PENDING_INVITES_CLIENT_SQL,
        SELECT_TEAM_USAGE_COUNTS_CLIENT_SQL,
        PREVIEW_TEAM_INVITE_CLIENT_SQL,
        TEAM_AUDIT_SELECT_PREFIX,
        LIST_ORGS_CLIENT_SQL,
        SELECT_ORG_CLIENT_SQL,
        LIST_ORG_MEMBERS_CLIENT_SQL,
        LIST_ORG_PENDING_INVITES_CLIENT_SQL,
        LIST_ORG_NOTICES_CLIENT_SQL,
        LIST_ORG_LINKS_CLIENT_SQL,
        PREVIEW_ORG_INVITE_CLIENT_SQL,
    ];

    const ALL_SQL: &[(&str, usize)] = &[
        (ADVISORY_XACT_LOCK_SQL, 2),
        (SET_TEAM_OWNER_CONSTRAINTS_IMMEDIATE_SQL, 0),
        (SET_ORG_OWNER_CONSTRAINTS_IMMEDIATE_SQL, 0),
        (SELECT_ACTIVE_USER_CLIENT_SQL, 1),
        (SELECT_ACTIVE_USER_FOR_SHARE_SQL, 1),
        (SELECT_ACTIVE_USERS_FOR_SHARE_SQL, 1),
        (SELECT_USER_DISPLAY_NAME_CLIENT_SQL, 1),
        (SELECT_OPERATION_POLICY_CLIENT_SQL, 0),
        (SELECT_OPERATION_POLICY_FOR_SHARE_SQL, 0),
        (SELECT_PROJECT_CLIENT_SQL, 1),
        (SELECT_PROJECT_FOR_UPDATE_SQL, 1),
        (SELECT_PROJECT_BY_WORK_CLIENT_SQL, 1),
        (SELECT_PROJECT_ID_BY_WORK_FOR_UPDATE_SQL, 1),
        (LIST_PROJECTS_CLIENT_SQL, 1),
        (SELECT_WORK_ACCESS_CLIENT_SQL, 2),
        (SELECT_WORK_COVER_CLIENT_SQL, 1),
        (LOCK_WORK_FOR_UPDATE_SQL, 1),
        (LOCK_WORK_FOR_SHARE_SQL, 1),
        (LOCK_WORK_COLLABORATOR_FOR_SHARE_SQL, 2),
        (SELECT_PROJECT_RECEIPT_SQL, 3),
        (INSERT_PROJECT_SQL, 11),
        (UPDATE_PROJECT_OPTIMISTIC_SQL, 9),
        (INSERT_PROJECT_EVENT_SQL, 12),
        (INSERT_PROJECT_RECEIPT_SQL, 6),
        (LIST_TEAM_WORKSPACES_CLIENT_SQL, 1),
        (SELECT_TEAM_WORKSPACE_CLIENT_SQL, 2),
        (SELECT_TEAM_WORKSPACE_FOR_SHARE_SQL, 2),
        (SELECT_TEAM_WORKSPACE_FOR_UPDATE_SQL, 2),
        (SELECT_TEAM_WORKSPACE_REVISION_FOR_UPDATE_SQL, 1),
        (LIST_TEAM_WORKSPACE_PROJECTS_CLIENT_SQL, 2),
        (LIST_TEAM_MEMBERS_CLIENT_SQL, 1),
        (LIST_TEAM_PENDING_INVITES_CLIENT_SQL, 1),
        (SELECT_TEAM_USAGE_COUNTS_CLIENT_SQL, 2),
        (SELECT_TEAM_RECEIPT_SQL, 2),
        (INSERT_TEAM_RECEIPT_SQL, 5),
        (INSERT_TEAM_AUDIT_SQL, 5),
        (COUNT_TEAM_OWNED_SQL, 1),
        (COUNT_TEAM_PROJECTS_SQL, 1),
        (COUNT_TEAM_CAPACITY_SQL, 1),
        (INSERT_TEAM_WORKSPACE_SQL, 3),
        (UPDATE_TEAM_WORKSPACE_NAME_SQL, 2),
        (UPDATE_TEAM_WORKSPACE_OWNER_SQL, 2),
        (UPDATE_TEAM_WORKSPACE_REVISION_SQL, 2),
        (INSERT_TEAM_MEMBER_SQL, 3),
        (SELECT_TEAM_MEMBER_EXISTS_SQL, 2),
        (SELECT_TEAM_MEMBER_ROLE_SQL, 2),
        (SELECT_TEAM_MEMBER_BY_EMAIL_SQL, 2),
        (UPDATE_TEAM_MEMBER_ROLE_SQL, 3),
        (DELETE_TEAM_MEMBER_SQL, 2),
        (REVOKE_TEAM_CONFLICTING_INVITES_SQL, 2),
        (INSERT_TEAM_INVITE_SQL, 7),
        (REVOKE_TEAM_INVITE_SQL, 2),
        (PREVIEW_TEAM_INVITE_CLIENT_SQL, 2),
        (SELECT_TEAM_INVITE_FOR_ACCEPT_SQL, 1),
        (MARK_TEAM_INVITE_ACCEPTED_SQL, 1),
        (SELECT_OWNED_PROJECT_FOR_TEAM_LINK_SQL, 2),
        (SELECT_TEAM_PROJECT_LINK_SQL, 1),
        (INSERT_TEAM_PROJECT_LINK_SQL, 3),
        (DELETE_TEAM_PROJECT_LINK_SQL, 2),
        (LOCK_TEAM_LINKED_WORK_FOR_TRANSFER_SQL, 2),
        (UPDATE_WORK_OWNER_SQL, 2),
        (DELETE_WORK_COLLABORATOR_SQL, 2),
        (UPSERT_PREV_OWNER_COLLABORATOR_ADMIN_SQL, 4),
        (TEAM_AUDIT_SELECT_PREFIX, 1),
        (LIST_ORGS_CLIENT_SQL, 1),
        (SELECT_ORG_CLIENT_SQL, 2),
        (SELECT_ORG_FOR_SHARE_SQL, 2),
        (SELECT_ORG_FOR_UPDATE_SQL, 2),
        (SELECT_ORG_REVISION_FOR_UPDATE_SQL, 1),
        (LIST_ORG_MEMBERS_CLIENT_SQL, 1),
        (LIST_ORG_PENDING_INVITES_CLIENT_SQL, 1),
        (LIST_ORG_NOTICES_CLIENT_SQL, 2),
        (LIST_ORG_LINKS_CLIENT_SQL, 1),
        (SELECT_ORG_RECEIPT_SQL, 2),
        (INSERT_ORG_RECEIPT_SQL, 5),
        (INSERT_ORG_AUDIT_SQL, 5),
        (COUNT_ORG_OWNED_SQL, 1),
        (COUNT_ORG_LINKS_SQL, 1),
        (COUNT_ORG_NOTICES_SQL, 1),
        (COUNT_ORG_CAPACITY_SQL, 1),
        (INSERT_ORG_SQL, 5),
        (UPDATE_ORG_PROFILE_SQL, 4),
        (UPDATE_ORG_OWNER_SQL, 2),
        (UPDATE_ORG_REVISION_SQL, 2),
        (INSERT_ORG_MEMBER_SQL, 3),
        (SELECT_ORG_MEMBER_EXISTS_SQL, 2),
        (SELECT_ORG_MEMBER_ROLE_SQL, 2),
        (SELECT_ORG_MEMBER_BY_EMAIL_SQL, 2),
        (UPDATE_ORG_MEMBER_ROLE_SQL, 3),
        (DELETE_ORG_MEMBER_SQL, 2),
        (SELECT_ORG_LINK_EXISTS_SQL, 2),
        (INSERT_ORG_LINK_SQL, 3),
        (DELETE_ORG_LINK_SQL, 2),
        (INSERT_ORG_NOTICE_SQL, 4),
        (DELETE_ORG_NOTICE_SQL, 2),
        (REVOKE_ORG_CONFLICTING_INVITES_SQL, 2),
        (INSERT_ORG_INVITE_SQL, 7),
        (REVOKE_ORG_INVITE_SQL, 2),
        (PREVIEW_ORG_INVITE_CLIENT_SQL, 2),
        (SELECT_ORG_INVITE_FOR_ACCEPT_SQL, 1),
        (MARK_ORG_INVITE_ACCEPTED_SQL, 1),
        (SELECT_ORG_WORLDVIEW_IDS_SQL, 1),
        (INSERT_ORG_WORLDVIEW_MEMBER_REVOKED_SQL, 4),
    ];

    #[test]
    fn all_sql_constants_satisfy_ddl_timestamptz_secret_and_placeholder_guards() {
        for &(stmt, count) in ALL_SQL {
            assert_no_runtime_ddl(stmt);
            assert_no_naive_timestamp_cast(stmt);
            assert_no_token_hash_projection(stmt);
            assert_sequential_placeholders(stmt, count);
        }
        for stmt in READ_CLIENT_SQL {
            assert_lock_free_read_sql(stmt);
        }
        assert!(ADVISORY_XACT_LOCK_SQL.contains("pg_advisory_xact_lock($1::int4, $2::int4)"));
    }
}
