#![forbid(unsafe_code)]
//! 커뮤니티 도메인(`0058`, `0104`, `0105`, `0164`) PostgreSQL 17 SQL 정본 상수.
//!
//! - `fan_post*` 및 `community_cafe*` 시각 컬럼은 naive UTC `timestamp without time zone`이다.
//!   쓰기는 `timezone('UTC', now())` / `(NULLIF($n::text, '')::timestamptz AT TIME ZONE 'UTC')`,
//!   읽기는 `to_char(col, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`를 사용한다.
//! - `community_post_attachment`는 `timestamptz(3)`이므로 `ts_tz_utc!`와 `now()`를 별도 섹션에서 쓴다.
//! - `*_CLIENT_SQL` / `LIST_*` 상수는 `with_query_client` 전용 비잠금 SQL이다.
//! - `community_cafe_invite."codeHash"`는 `SELECT`/`RETURNING` 투영 목록에 절대 포함하지 않는다.

macro_rules! ts_naive_utc {
    ($col:expr) => {
        concat!(
            "to_char(",
            $col,
            r#", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#
        )
    };
}

macro_rules! ts_tz_utc {
    ($col:expr) => {
        concat!(
            "to_char((",
            $col,
            r#" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#
        )
    };
}

macro_rules! not_blocked_sql {
    ($viewer:expr, $author:expr) => {
        concat!(
            "(",
            $viewer,
            "::text = '' OR NOT EXISTS (SELECT 1 FROM public.\"member_message_block\" AS mb ",
            "WHERE (mb.\"blockerId\" = ",
            $viewer,
            "::text AND mb.\"blockedUserId\" = ",
            $author,
            ") OR (mb.\"blockerId\" = ",
            $author,
            " AND mb.\"blockedUserId\" = ",
            $viewer,
            "::text)))"
        )
    };
}

macro_rules! accessible_cafe_post_sql {
    ($viewer:expr, $post:expr) => {
        concat!(
            "(",
            $post,
            r#"."scope" <> 'cafe' OR EXISTS (SELECT 1 FROM public."community_cafe" AS ac "#,
            r#"WHERE ac."slug" = "#,
            $post,
            r#"."targetId" AND ac."hidden" = false AND (ac."visibility" = 'public' OR ("#,
            $viewer,
            r#"::text <> '' AND EXISTS (SELECT 1 FROM public."community_cafe_member" AS am "#,
            r#"WHERE am."cafeId" = ac."id" AND am."userId" = "#,
            $viewer,
            r#"::text) AND NOT EXISTS (SELECT 1 FROM public."community_cafe_ban" AS ab "#,
            r#"WHERE ab."cafeId" = ac."id" AND ab."userId" = "#,
            $viewer,
            r#"::text AND (ab."expiresAt" IS NULL OR ab."expiresAt" > timezone('UTC', now())))))))"#
        )
    };
}

macro_rules! cafe_cols {
    () => {
        concat!(
            r#"c."id"::text, c."slug"::text, c."name"::text, c."description"::text, "#,
            r#"c."genre"::text, c."kind"::text, c."tags"::text, c."visibility"::text, "#,
            r#"c."joinPolicy"::text, c."postingPolicy"::text, c."rules"::text, "#,
            r#"c."status"::text, c."createdBy"::text, u."name"::text, "#,
            r#"(SELECT count(*)::int8 FROM public."community_cafe_member" AS mc WHERE mc."cafeId" = c."id"), "#,
            r#"(SELECT count(*)::int8 FROM public."fan_post" AS pc WHERE pc."scope" = 'cafe' AND pc."targetId" = c."slug" AND pc."hidden" = false), "#,
            ts_naive_utc!(r#"c."createdAt""#),
            ", ",
            ts_naive_utc!(r#"COALESCE(c."updatedAt", c."createdAt")"#)
        )
    };
}

macro_rules! post_cols {
    () => {
        concat!(
            r#"p."id"::text, p."scope"::text, p."targetId"::text, p."targetLabel"::text, "#,
            r#"p."kind"::text, p."title"::text, p."text"::text, p."tags"::text, "#,
            r#"p."images"::text, "#,
            ts_naive_utc!(r#"p."createdAt""#),
            r#", u."id"::text, u."name"::text, u."avatar"::text"#
        )
    };
}

// ── 0. 사용자·권한 조회 ────────────────────────────────────────────────────────
pub const SELECT_ACTIVE_STAFF_CLIENT_SQL: &str =
    r#"SELECT LOWER("role")::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL LIMIT 1"#;
pub const SELECT_ACTIVE_STAFF_FOR_SHARE_SQL: &str =
    r#"SELECT LOWER("role")::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL LIMIT 1 FOR SHARE"#;
pub const SELECT_ACTIVE_USER_FOR_UPDATE_SQL: &str =
    r#"SELECT "id"::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "mergedIntoUserId" IS NULL AND "deletedAt" IS NULL LIMIT 1 FOR UPDATE"#;
pub const SELECT_USER_PROFILE_CLIENT_SQL: &str =
    r#"SELECT "id"::text, "name"::text, "avatar"::text FROM public."user" WHERE "id" = $1::text LIMIT 1"#;

// ── 1. 게시판·카페 (`community_cafe`, 비잠금 읽기 / 트랜잭션 쓰기) ────────────
pub const LIST_BOARDS_POPULAR_SQL: &str = concat!(
    r#"SELECT p."scope"::text, p."targetId"::text, p."targetLabel"::text, "#,
    r#"count(DISTINCT p."id")::int8, count(r."id")::int8, "#,
    ts_naive_utc!(r#"max(p."createdAt")"#),
    r#" FROM public."fan_post" AS p "#,
    r#"LEFT JOIN public."fan_post_reply" AS r ON r."postId" = p."id" AND "#,
    not_blocked_sql!("$1", r#"r."userId""#),
    r#" WHERE p."hidden" = false AND ($2::text = 'all' OR p."scope" = $2::text) "#,
    r#"AND ($3::text = '' OR lower(p."targetLabel") LIKE $3::text ESCAPE '\') AND "#,
    not_blocked_sql!("$1", r#"p."userId""#),
    " AND ",
    accessible_cafe_post_sql!("$1", "p"),
    r#" GROUP BY p."scope", p."targetId", p."targetLabel" "#,
    r#"ORDER BY count(r."id") DESC, count(DISTINCT p."id") DESC, max(p."createdAt") DESC LIMIT $4::int8"#
);

pub const LIST_BOARDS_RECENT_SQL: &str = concat!(
    r#"SELECT p."scope"::text, p."targetId"::text, p."targetLabel"::text, "#,
    r#"count(DISTINCT p."id")::int8, count(r."id")::int8, "#,
    ts_naive_utc!(r#"max(p."createdAt")"#),
    r#" FROM public."fan_post" AS p "#,
    r#"LEFT JOIN public."fan_post_reply" AS r ON r."postId" = p."id" AND "#,
    not_blocked_sql!("$1", r#"r."userId""#),
    r#" WHERE p."hidden" = false AND ($2::text = 'all' OR p."scope" = $2::text) "#,
    r#"AND ($3::text = '' OR lower(p."targetLabel") LIKE $3::text ESCAPE '\') AND "#,
    not_blocked_sql!("$1", r#"p."userId""#),
    " AND ",
    accessible_cafe_post_sql!("$1", "p"),
    r#" GROUP BY p."scope", p."targetId", p."targetLabel" "#,
    r#"ORDER BY max(p."createdAt") DESC, count(DISTINCT p."id") DESC LIMIT $4::int8"#
);

pub const LIST_CAFES_POPULAR_SQL: &str = concat!(
    "SELECT ",
    cafe_cols!(),
    r#" FROM public."community_cafe" AS c INNER JOIN public."user" AS u ON u."id" = c."createdBy" "#,
    r#"WHERE c."hidden" = false AND c."status" = 'active' AND ("#,
    r#"($2::bool AND $1::text <> '' AND ("#,
    r#"EXISTS (SELECT 1 FROM public."community_cafe_member" AS vm WHERE vm."cafeId" = c."id" AND vm."userId" = $1::text) "#,
    r#"OR EXISTS (SELECT 1 FROM public."community_cafe_join_request" AS vr WHERE vr."cafeId" = c."id" AND vr."userId" = $1::text AND vr."status" = 'pending')"#,
    r#")) OR (NOT $2::bool AND (c."visibility" = 'public' OR ($1::text <> '' AND "#,
    r#"EXISTS (SELECT 1 FROM public."community_cafe_member" AS vm WHERE vm."cafeId" = c."id" AND vm."userId" = $1::text))))) "#,
    r#"AND ($3::text = '' OR c."genre" = $3::text) AND ($4::text = '' OR c."kind" = $4::text) "#,
    r#"AND ($5::text = '' OR lower(c."name") LIKE $5::text ESCAPE '\' OR lower(c."description") LIKE $5::text ESCAPE '\') "#,
    r#"ORDER BY (SELECT count(*)::int8 FROM public."community_cafe_member" AS mc WHERE mc."cafeId" = c."id") DESC, "#,
    r#"(SELECT count(*)::int8 FROM public."fan_post" AS pc WHERE pc."scope" = 'cafe' AND pc."targetId" = c."slug" AND pc."hidden" = false) DESC, "#,
    r#"c."createdAt" DESC, c."id" DESC LIMIT $6::int8"#
);

pub const LIST_CAFES_RECENT_SQL: &str = concat!(
    "SELECT ",
    cafe_cols!(),
    r#" FROM public."community_cafe" AS c INNER JOIN public."user" AS u ON u."id" = c."createdBy" "#,
    r#"WHERE c."hidden" = false AND c."status" = 'active' AND ("#,
    r#"($2::bool AND $1::text <> '' AND ("#,
    r#"EXISTS (SELECT 1 FROM public."community_cafe_member" AS vm WHERE vm."cafeId" = c."id" AND vm."userId" = $1::text) "#,
    r#"OR EXISTS (SELECT 1 FROM public."community_cafe_join_request" AS vr WHERE vr."cafeId" = c."id" AND vr."userId" = $1::text AND vr."status" = 'pending')"#,
    r#")) OR (NOT $2::bool AND (c."visibility" = 'public' OR ($1::text <> '' AND "#,
    r#"EXISTS (SELECT 1 FROM public."community_cafe_member" AS vm WHERE vm."cafeId" = c."id" AND vm."userId" = $1::text))))) "#,
    r#"AND ($3::text = '' OR c."genre" = $3::text) AND ($4::text = '' OR c."kind" = $4::text) "#,
    r#"AND ($5::text = '' OR lower(c."name") LIKE $5::text ESCAPE '\' OR lower(c."description") LIKE $5::text ESCAPE '\') "#,
    r#"ORDER BY c."createdAt" DESC, c."id" DESC LIMIT $6::int8"#
);

pub const SELECT_CAFE_BY_SLUG_CLIENT_SQL: &str = concat!(
    "SELECT ",
    cafe_cols!(),
    r#" FROM public."community_cafe" AS c INNER JOIN public."user" AS u ON u."id" = c."createdBy" "#,
    r#"WHERE c."slug" = $1::text AND c."hidden" = false LIMIT 1"#
);

pub const SELECT_CAFE_BY_SLUG_FOR_UPDATE_SQL: &str = concat!(
    "SELECT ",
    cafe_cols!(),
    r#" FROM public."community_cafe" AS c INNER JOIN public."user" AS u ON u."id" = c."createdBy" "#,
    r#"WHERE c."slug" = $1::text AND c."hidden" = false LIMIT 1 FOR UPDATE OF c"#
);

pub const SELECT_CAFE_BY_ID_FOR_READ_SQL: &str = concat!(
    "SELECT ",
    cafe_cols!(),
    r#" FROM public."community_cafe" AS c INNER JOIN public."user" AS u ON u."id" = c."createdBy" "#,
    r#"WHERE c."id" = $1::text AND c."hidden" = false LIMIT 1"#
);

pub const COUNT_OWNED_ACTIVE_CAFES_SQL: &str =
    r#"SELECT count(*)::int8 FROM public."community_cafe_member" AS m INNER JOIN public."community_cafe" AS c ON c."id" = m."cafeId" WHERE m."userId" = $1::text AND m."role" = 'owner' AND c."status" = 'active'"#;

pub const CHECK_CAFE_SLUG_EXISTS_SQL: &str =
    r#"SELECT 1 FROM public."community_cafe" WHERE "slug" = $1::text LIMIT 1"#;

pub const INSERT_CAFE_SQL: &str = r#"INSERT INTO public."community_cafe" ("id", "slug", "name", "description", "genre", "kind", "tags", "visibility", "joinPolicy", "postingPolicy", "rules", "status", "createdBy", "hidden", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text::jsonb, $8::text, $9::text, $10::text, $11::text::jsonb, 'active', $12::text, false, timezone('UTC', now()), timezone('UTC', now())) RETURNING "id"::text"#;

pub const UPDATE_CAFE_SQL: &str = r#"UPDATE public."community_cafe" SET "name" = $2::text, "description" = $3::text, "genre" = $4::text, "kind" = $5::text, "tags" = $6::text::jsonb, "visibility" = $7::text, "joinPolicy" = $8::text, "postingPolicy" = $9::text, "rules" = $10::text::jsonb, "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "hidden" = false RETURNING "id"::text"#;

pub const ARCHIVE_CAFE_SQL: &str = r#"UPDATE public."community_cafe" SET "status" = 'archived', "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "hidden" = false RETURNING "id"::text"#;

// ── 2. 카페 멤버십·소유권·가입요청·초대·차단·모더레이션 로그 ────────────────────
pub const LIST_VIEWER_CAFE_MEMBERSHIPS_SQL: &str =
    r#"SELECT "cafeId"::text, "role"::text FROM public."community_cafe_member" WHERE "cafeId" = ANY($1::text[]) AND "userId" = $2::text"#;
pub const LIST_VIEWER_CAFE_REQUESTS_SQL: &str =
    r#"SELECT "cafeId"::text, "id"::text FROM public."community_cafe_join_request" WHERE "cafeId" = ANY($1::text[]) AND "userId" = $2::text AND "status" = 'pending'"#;
pub const LIST_VIEWER_CAFE_BANS_SQL: &str =
    r#"SELECT "cafeId"::text FROM public."community_cafe_ban" WHERE "cafeId" = ANY($1::text[]) AND "userId" = $2::text AND ("expiresAt" IS NULL OR "expiresAt" > timezone('UTC', now()))"#;

pub const SELECT_CAFE_MEMBER_CLIENT_SQL: &str =
    r#"SELECT "role"::text FROM public."community_cafe_member" WHERE "cafeId" = $1::text AND "userId" = $2::text LIMIT 1"#;
pub const SELECT_CAFE_MEMBER_FOR_SHARE_SQL: &str =
    r#"SELECT "role"::text FROM public."community_cafe_member" WHERE "cafeId" = $1::text AND "userId" = $2::text LIMIT 1 FOR SHARE"#;
pub const SELECT_PENDING_REQUEST_CLIENT_SQL: &str =
    r#"SELECT "id"::text FROM public."community_cafe_join_request" WHERE "cafeId" = $1::text AND "userId" = $2::text AND "status" = 'pending' LIMIT 1"#;
pub const SELECT_ACTIVE_BAN_CLIENT_SQL: &str =
    r#"SELECT 1 FROM public."community_cafe_ban" WHERE "cafeId" = $1::text AND "userId" = $2::text AND ("expiresAt" IS NULL OR "expiresAt" > timezone('UTC', now())) LIMIT 1"#;

pub const LIST_CAFE_MEMBERS_SQL: &str = concat!(
    r#"SELECT m."userId"::text, u."name"::text, u."avatar"::text, m."role"::text, "#,
    ts_naive_utc!(r#"m."joinedAt""#),
    r#" FROM public."community_cafe_member" AS m INNER JOIN public."user" AS u ON u."id" = m."userId" "#,
    r#"WHERE m."cafeId" = $1::text "#,
    r#"ORDER BY CASE m."role" WHEN 'owner' THEN 1 WHEN 'admin' THEN 2 WHEN 'moderator' THEN 3 ELSE 4 END, m."joinedAt" ASC LIMIT 1000"#
);

pub const SELECT_CAFE_MEMBER_VIEW_SQL: &str = concat!(
    r#"SELECT m."userId"::text, u."name"::text, u."avatar"::text, m."role"::text, "#,
    ts_naive_utc!(r#"m."joinedAt""#),
    r#" FROM public."community_cafe_member" AS m INNER JOIN public."user" AS u ON u."id" = m."userId" "#,
    r#"WHERE m."cafeId" = $1::text AND m."userId" = $2::text LIMIT 1"#
);

pub const INSERT_CAFE_MEMBER_SQL: &str =
    r#"INSERT INTO public."community_cafe_member" ("cafeId", "userId", "role", "joinedAt") VALUES ($1::text, $2::text, $3::text, timezone('UTC', now())) ON CONFLICT ("cafeId", "userId") DO NOTHING RETURNING "userId"::text"#;
pub const DELETE_CAFE_MEMBER_SQL: &str =
    r#"DELETE FROM public."community_cafe_member" WHERE "cafeId" = $1::text AND "userId" = $2::text RETURNING "userId"::text"#;
pub const UPDATE_CAFE_MEMBER_ROLE_SQL: &str =
    r#"UPDATE public."community_cafe_member" SET "role" = $3::text WHERE "cafeId" = $1::text AND "userId" = $2::text RETURNING "userId"::text"#;

// `uq_community_cafe_single_owner` 보호: 반드시 1) 기존 owner -> admin, 2) 대상 -> owner 순서로 실행한다.
pub const DEMOTE_CAFE_OWNER_TO_ADMIN_SQL: &str =
    r#"UPDATE public."community_cafe_member" SET "role" = 'admin' WHERE "cafeId" = $1::text AND "userId" = $2::text AND "role" = 'owner'"#;
pub const PROMOTE_CAFE_MEMBER_TO_OWNER_SQL: &str =
    r#"UPDATE public."community_cafe_member" SET "role" = 'owner' WHERE "cafeId" = $1::text AND "userId" = $2::text"#;
pub const UPDATE_CAFE_OWNER_CREATED_BY_SQL: &str =
    r#"UPDATE public."community_cafe" SET "createdBy" = $2::text, "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text"#;

pub const UPSERT_JOIN_REQUEST_PENDING_SQL: &str = r#"INSERT INTO public."community_cafe_join_request" ("id", "cafeId", "userId", "message", "status", "reviewedBy", "reviewedAt", "createdAt", "updatedAt") VALUES ($1::text, $2::text, $3::text, $4::text, 'pending', NULL, NULL, timezone('UTC', now()), timezone('UTC', now())) ON CONFLICT ("cafeId", "userId") DO UPDATE SET "message" = EXCLUDED."message", "status" = 'pending', "reviewedBy" = NULL, "reviewedAt" = NULL, "updatedAt" = timezone('UTC', now()) RETURNING "id"::text"#;
pub const CANCEL_USER_PENDING_JOIN_REQUESTS_SQL: &str =
    r#"UPDATE public."community_cafe_join_request" SET "status" = 'cancelled', "updatedAt" = timezone('UTC', now()) WHERE "cafeId" = $1::text AND "userId" = $2::text AND "status" = 'pending'"#;
pub const CANCEL_JOIN_REQUEST_BY_ID_SQL: &str =
    r#"UPDATE public."community_cafe_join_request" SET "status" = 'cancelled', "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "userId" = $2::text AND "status" = 'pending'"#;
pub const REJECT_PENDING_JOIN_REQUESTS_BY_USER_SQL: &str =
    r#"UPDATE public."community_cafe_join_request" SET "status" = 'rejected', "reviewedBy" = $3::text, "reviewedAt" = timezone('UTC', now()), "updatedAt" = timezone('UTC', now()) WHERE "cafeId" = $1::text AND "userId" = $2::text AND "status" = 'pending'"#;

pub const LIST_CAFE_JOIN_REQUESTS_SQL: &str = concat!(
    r#"SELECT jr."id"::text, jr."userId"::text, u."name"::text, u."avatar"::text, jr."message"::text, jr."status"::text, jr."reviewedBy"::text, "#,
    ts_naive_utc!(r#"jr."reviewedAt""#),
    ", ",
    ts_naive_utc!(r#"jr."createdAt""#),
    ", ",
    ts_naive_utc!(r#"jr."updatedAt""#),
    r#" FROM public."community_cafe_join_request" AS jr INNER JOIN public."user" AS u ON u."id" = jr."userId" "#,
    r#"WHERE jr."cafeId" = $1::text AND jr."status" = 'pending' ORDER BY jr."createdAt" ASC LIMIT 200"#
);

pub const SELECT_JOIN_REQUEST_FOR_UPDATE_SQL: &str =
    r#"SELECT "id"::text, "userId"::text, "status"::text FROM public."community_cafe_join_request" WHERE "id" = $1::text AND "cafeId" = $2::text LIMIT 1 FOR UPDATE"#;

pub const REVIEW_JOIN_REQUEST_SQL: &str =
    r#"UPDATE public."community_cafe_join_request" SET "status" = $3::text, "reviewedBy" = $4::text, "reviewedAt" = timezone('UTC', now()), "updatedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "cafeId" = $2::text AND "status" = 'pending' RETURNING "id"::text"#;

pub const SELECT_JOIN_REQUEST_VIEW_BY_ID_SQL: &str = concat!(
    r#"SELECT jr."id"::text, jr."userId"::text, u."name"::text, u."avatar"::text, jr."message"::text, jr."status"::text, jr."reviewedBy"::text, "#,
    ts_naive_utc!(r#"jr."reviewedAt""#),
    ", ",
    ts_naive_utc!(r#"jr."createdAt""#),
    ", ",
    ts_naive_utc!(r#"jr."updatedAt""#),
    r#" FROM public."community_cafe_join_request" AS jr INNER JOIN public."user" AS u ON u."id" = jr."userId" "#,
    r#"WHERE jr."id" = $1::text LIMIT 1"#
);

pub const LIST_CAFE_INVITES_SQL: &str = concat!(
    r#"SELECT inv."id"::text, inv."createdBy"::text, u."name"::text, inv."maxUses"::int4, inv."useCount"::int4, "#,
    ts_naive_utc!(r#"inv."expiresAt""#),
    ", ",
    ts_naive_utc!(r#"inv."revokedAt""#),
    ", ",
    ts_naive_utc!(r#"inv."createdAt""#),
    r#" FROM public."community_cafe_invite" AS inv LEFT JOIN public."user" AS u ON u."id" = inv."createdBy" "#,
    r#"WHERE inv."cafeId" = $1::text ORDER BY inv."createdAt" DESC LIMIT 200"#
);

pub const SELECT_VALID_INVITE_FOR_UPDATE_SQL: &str =
    r#"SELECT "id"::text, "maxUses"::int4, "useCount"::int4 FROM public."community_cafe_invite" WHERE "cafeId" = $1::text AND "codeHash" = $2::text AND "revokedAt" IS NULL AND "expiresAt" > timezone('UTC', now()) AND "useCount" < "maxUses" LIMIT 1 FOR UPDATE"#;

pub const CONSUME_INVITE_USE_SQL: &str =
    r#"UPDATE public."community_cafe_invite" SET "useCount" = "useCount" + 1 WHERE "id" = $1::text AND "useCount" < "maxUses" RETURNING "id"::text"#;

pub const INSERT_CAFE_INVITE_SQL: &str = concat!(
    r#"INSERT INTO public."community_cafe_invite" ("id", "cafeId", "codeHash", "createdBy", "maxUses", "useCount", "expiresAt", "createdAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4, 0, timezone('UTC', now()) + ($6::float8 * interval '1 day'), timezone('UTC', now())) "#,
    r#"RETURNING "id"::text, "createdBy"::text, "maxUses"::int4, "useCount"::int4, "#,
    ts_naive_utc!(r#""expiresAt""#),
    ", ",
    ts_naive_utc!(r#""revokedAt""#),
    ", ",
    ts_naive_utc!(r#""createdAt""#)
);

pub const REVOKE_CAFE_INVITE_SQL: &str =
    r#"UPDATE public."community_cafe_invite" SET "revokedAt" = timezone('UTC', now()) WHERE "id" = $1::text AND "cafeId" = $2::text AND "revokedAt" IS NULL RETURNING "id"::text"#;

pub const LIST_CAFE_BANS_SQL: &str = concat!(
    r#"SELECT b."userId"::text, u."name"::text, u."avatar"::text, b."reason"::text, b."bannedBy"::text, actor."name"::text, "#,
    ts_naive_utc!(r#"b."expiresAt""#),
    ", ",
    ts_naive_utc!(r#"b."createdAt""#),
    r#" FROM public."community_cafe_ban" AS b "#,
    r#"INNER JOIN public."user" AS u ON u."id" = b."userId" "#,
    r#"LEFT JOIN public."user" AS actor ON actor."id" = b."bannedBy" "#,
    r#"WHERE b."cafeId" = $1::text AND (b."expiresAt" IS NULL OR b."expiresAt" > timezone('UTC', now())) "#,
    r#"ORDER BY b."createdAt" DESC LIMIT 500"#
);

pub const SELECT_CAFE_BAN_VIEW_SQL: &str = concat!(
    r#"SELECT b."userId"::text, u."name"::text, u."avatar"::text, b."reason"::text, b."bannedBy"::text, actor."name"::text, "#,
    ts_naive_utc!(r#"b."expiresAt""#),
    ", ",
    ts_naive_utc!(r#"b."createdAt""#),
    r#" FROM public."community_cafe_ban" AS b "#,
    r#"INNER JOIN public."user" AS u ON u."id" = b."userId" "#,
    r#"LEFT JOIN public."user" AS actor ON actor."id" = b."bannedBy" "#,
    r#"WHERE b."cafeId" = $1::text AND b."userId" = $2::text LIMIT 1"#
);

pub const UPSERT_CAFE_BAN_SQL: &str =
    r#"INSERT INTO public."community_cafe_ban" ("cafeId", "userId", "reason", "bannedBy", "expiresAt", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, (NULLIF($5::text, '')::timestamptz AT TIME ZONE 'UTC'), timezone('UTC', now())) ON CONFLICT ("cafeId", "userId") DO UPDATE SET "reason" = EXCLUDED."reason", "bannedBy" = EXCLUDED."bannedBy", "expiresAt" = EXCLUDED."expiresAt", "createdAt" = EXCLUDED."createdAt""#;

pub const DELETE_CAFE_BAN_SQL: &str =
    r#"DELETE FROM public."community_cafe_ban" WHERE "cafeId" = $1::text AND "userId" = $2::text RETURNING "userId"::text"#;

pub const LIST_CAFE_MODERATION_LOGS_SQL: &str = concat!(
    r#"SELECT l."id"::text, l."actorId"::text, actor."name"::text, l."action"::text, l."targetUserId"::text, l."targetPostId"::text, l."metadata"::text, "#,
    ts_naive_utc!(r#"l."createdAt""#),
    r#" FROM public."community_cafe_moderation_log" AS l LEFT JOIN public."user" AS actor ON actor."id" = l."actorId" "#,
    r#"WHERE l."cafeId" = $1::text ORDER BY l."createdAt" DESC LIMIT $2::int8"#
);

pub const INSERT_MODERATION_LOG_SQL: &str =
    r#"INSERT INTO public."community_cafe_moderation_log" ("id", "cafeId", "actorId", "action", "targetUserId", "targetPostId", "metadata", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text::jsonb, timezone('UTC', now()))"#;

// ── 3. 게시글·좋아요·신고·댓글 (`fan_post*`, 양방향 차단 필터 포함) ───────────
pub const LIST_POSTS_RECENT_SQL: &str = concat!(
    "SELECT ",
    post_cols!(),
    r#" FROM public."fan_post" AS p INNER JOIN public."user" AS u ON u."id" = p."userId" "#,
    r#"WHERE p."hidden" = false AND "#,
    not_blocked_sql!("$1", r#"p."userId""#),
    " AND ",
    accessible_cafe_post_sql!("$1", "p"),
    r#" AND ($2::text = 'all' OR (p."scope" = $2::text AND p."targetId" = $3::text)) "#,
    r#"AND ($4::text = '' OR p."userId" = $4::text) AND ($5::text = '' OR p."kind" = $5::text) "#,
    r#"AND ($6::text = '' OR lower(p."tags"::text) LIKE $6::text ESCAPE '\' OR lower(p."tags"::text) LIKE $7::text ESCAPE '\') "#,
    r#"AND ($8::text = '' OR lower(p."title") LIKE $8::text ESCAPE '\' OR lower(p."text") LIKE $8::text ESCAPE '\' OR lower(p."targetLabel") LIKE $8::text ESCAPE '\') "#,
    r#"AND ($9::text = '' OR p."createdAt" < (NULLIF($9::text, '')::timestamptz AT TIME ZONE 'UTC') OR (p."createdAt" = (NULLIF($9::text, '')::timestamptz AT TIME ZONE 'UTC') AND p."id" < $10::text)) "#,
    r#"ORDER BY p."createdAt" DESC, p."id" DESC LIMIT $11::int8"#
);

pub const LIST_POSTS_POPULAR_SQL: &str = concat!(
    "SELECT ",
    post_cols!(),
    r#", count(r."id")::int8 "#,
    r#"FROM public."fan_post" AS p INNER JOIN public."user" AS u ON u."id" = p."userId" "#,
    r#"LEFT JOIN public."fan_post_reply" AS r ON r."postId" = p."id" AND "#,
    not_blocked_sql!("$1", r#"r."userId""#),
    r#" WHERE p."hidden" = false AND "#,
    not_blocked_sql!("$1", r#"p."userId""#),
    " AND ",
    accessible_cafe_post_sql!("$1", "p"),
    r#" AND ($2::text = 'all' OR (p."scope" = $2::text AND p."targetId" = $3::text)) "#,
    r#"AND ($4::text = '' OR p."userId" = $4::text) AND ($5::text = '' OR p."kind" = $5::text) "#,
    r#"AND ($6::text = '' OR lower(p."tags"::text) LIKE $6::text ESCAPE '\' OR lower(p."tags"::text) LIKE $7::text ESCAPE '\') "#,
    r#"AND ($8::text = '' OR lower(p."title") LIKE $8::text ESCAPE '\' OR lower(p."text") LIKE $8::text ESCAPE '\' OR lower(p."targetLabel") LIKE $8::text ESCAPE '\') "#,
    r#"AND ($9::text = '' OR $11::bool OR p."createdAt" < (NULLIF($9::text, '')::timestamptz AT TIME ZONE 'UTC') OR (p."createdAt" = (NULLIF($9::text, '')::timestamptz AT TIME ZONE 'UTC') AND p."id" < $10::text)) "#,
    r#"GROUP BY p."id", p."scope", p."targetId", p."targetLabel", p."kind", p."title", p."text", p."tags", p."images", p."createdAt", u."id", u."name", u."avatar" "#,
    r#"HAVING (NOT $11::bool OR $9::text = '' OR count(r."id") < $12::int8 OR (count(r."id") = $12::int8 AND (p."createdAt" < (NULLIF($9::text, '')::timestamptz AT TIME ZONE 'UTC') OR (p."createdAt" = (NULLIF($9::text, '')::timestamptz AT TIME ZONE 'UTC') AND p."id" < $10::text)))) "#,
    r#"ORDER BY count(r."id") DESC, p."createdAt" DESC, p."id" DESC LIMIT $13::int8"#
);

pub const COUNT_POST_REPLIES_SQL: &str = concat!(
    r#"SELECT r."postId"::text, count(*)::int8 FROM public."fan_post_reply" AS r "#,
    r#"WHERE r."postId" = ANY($1::text[]) AND "#,
    not_blocked_sql!("$2", r#"r."userId""#),
    r#" GROUP BY r."postId""#
);

pub const SELECT_POST_BY_ID_CLIENT_SQL: &str = concat!(
    "SELECT ",
    post_cols!(),
    r#" FROM public."fan_post" AS p INNER JOIN public."user" AS u ON u."id" = p."userId" "#,
    r#"WHERE p."id" = $1::text AND p."hidden" = false AND "#,
    not_blocked_sql!("$2", r#"p."userId""#),
    r#" LIMIT 1"#
);

pub const SELECT_POST_ACCESS_CLIENT_SQL: &str = concat!(
    r#"SELECT p."scope"::text, p."targetId"::text, p."userId"::text FROM public."fan_post" AS p "#,
    r#"WHERE p."id" = $1::text AND p."hidden" = false AND "#,
    not_blocked_sql!("$2", r#"p."userId""#),
    r#" LIMIT 1"#
);

pub const SELECT_POST_ACCESS_FOR_UPDATE_SQL: &str = concat!(
    r#"SELECT p."scope"::text, p."targetId"::text, p."userId"::text FROM public."fan_post" AS p "#,
    r#"WHERE p."id" = $1::text AND p."hidden" = false AND "#,
    not_blocked_sql!("$2", r#"p."userId""#),
    r#" LIMIT 1 FOR UPDATE OF p"#
);

pub const SELECT_POST_FOR_DELETE_SQL: &str =
    r#"SELECT "scope"::text, "targetId"::text, "userId"::text FROM public."fan_post" WHERE "id" = $1::text LIMIT 1 FOR UPDATE"#;

pub const INSERT_POST_SQL: &str = concat!(
    r#"INSERT INTO public."fan_post" ("id", "scope", "targetId", "targetLabel", "userId", "kind", "title", "text", "tags", "images", "hidden", "createdAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::text, $8::text, $9::text::jsonb, $10::text::jsonb, false, timezone('UTC', now())) "#,
    r#"RETURNING "#,
    ts_naive_utc!(r#""createdAt""#)
);

pub const DELETE_POST_SQL: &str =
    r#"DELETE FROM public."fan_post" WHERE "id" = $1::text RETURNING "id"::text"#;

pub const COUNT_POST_LIKES_CLIENT_SQL: &str = concat!(
    r#"SELECT count(*)::int8 FROM public."fan_post_like" AS l "#,
    r#"WHERE l."postId" = $1::text AND "#,
    not_blocked_sql!("$2", r#"l."userId""#)
);

pub const CHECK_VIEWER_POST_LIKE_SQL: &str =
    r#"SELECT 1 FROM public."fan_post_like" WHERE "postId" = $1::text AND "userId" = $2::text LIMIT 1"#;
pub const DELETE_POST_LIKE_SQL: &str =
    r#"DELETE FROM public."fan_post_like" WHERE "postId" = $1::text AND "userId" = $2::text RETURNING "postId"::text"#;
pub const INSERT_POST_LIKE_SQL: &str =
    r#"INSERT INTO public."fan_post_like" ("postId", "userId", "createdAt") VALUES ($1::text, $2::text, timezone('UTC', now())) ON CONFLICT ("postId", "userId") DO NOTHING"#;
pub const INSERT_POST_REPORT_SQL: &str =
    r#"INSERT INTO public."fan_post_report" ("postId", "userId", "reason", "status", "resolutionNote", "createdAt") VALUES ($1::text, $2::text, $3::text, 'pending', '', timezone('UTC', now())) ON CONFLICT ("postId", "userId") DO NOTHING"#;

pub const LIST_POST_REPLIES_CLIENT_SQL: &str = concat!(
    r#"SELECT r."id"::text, r."postId"::text, r."parentId"::text, r."userId"::text, u."name"::text, u."avatar"::text, r."text"::text, (r."deletedAt" IS NOT NULL), "#,
    ts_naive_utc!(r#"r."createdAt""#),
    r#" FROM public."fan_post_reply" AS r INNER JOIN public."user" AS u ON u."id" = r."userId" "#,
    r#"WHERE r."postId" = $1::text AND "#,
    not_blocked_sql!("$2", r#"r."userId""#),
    r#" ORDER BY r."createdAt" ASC, r."id" ASC"#
);

pub const SELECT_POST_REPLY_PARENT_SQL: &str = concat!(
    r#"SELECT r."parentId"::text, EXISTS (SELECT 1 FROM public."member_message_block" AS mb "#,
    r#"WHERE (mb."blockerId" = $3::text AND mb."blockedUserId" = r."userId") OR (mb."blockerId" = r."userId" AND mb."blockedUserId" = $3::text)) "#,
    r#"FROM public."fan_post_reply" AS r WHERE r."id" = $1::text AND r."postId" = $2::text LIMIT 1"#
);

pub const INSERT_POST_REPLY_SQL: &str = concat!(
    r#"INSERT INTO public."fan_post_reply" ("id", "postId", "parentId", "userId", "text", "createdAt") "#,
    r#"VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, timezone('UTC', now())) "#,
    r#"RETURNING "#,
    ts_naive_utc!(r#""createdAt""#)
);

pub const SELECT_POST_REPLY_FOR_UPDATE_SQL: &str =
    r#"SELECT r."userId"::text, p."scope"::text, p."targetId"::text FROM public."fan_post_reply" AS r INNER JOIN public."fan_post" AS p ON p."id" = r."postId" WHERE r."id" = $1::text AND r."postId" = $2::text LIMIT 1 FOR UPDATE OF r"#;
pub const CHECK_POST_REPLY_HAS_CHILD_SQL: &str =
    r#"SELECT 1 FROM public."fan_post_reply" WHERE "parentId" = $1::text LIMIT 1"#;
pub const SOFT_DELETE_POST_REPLY_SQL: &str =
    r#"UPDATE public."fan_post_reply" SET "deletedAt" = timezone('UTC', now()), "text" = '' WHERE "id" = $1::text RETURNING "id"::text"#;
pub const HARD_DELETE_POST_REPLY_SQL: &str =
    r#"DELETE FROM public."fan_post_reply" WHERE "id" = $1::text RETURNING "id"::text"#;

// ── 4. `0164` 첨부파일 연동 (`timestamptz(3)` 전용 섹션) ──────────────────────
pub const LIST_READY_ATTACHMENTS_FOR_POSTS_SQL: &str = concat!(
    r#"SELECT a."postId"::text, a."id"::text, a."fileName"::text, a."contentType"::text, a."byteLength"::int4, "#,
    ts_tz_utc!(r#"a."expiresAt""#),
    r#" FROM public."community_post_attachment" AS a INNER JOIN public."fan_post" AS p ON p."id" = a."postId" "#,
    r#"WHERE p."id" = ANY($1::text[]) AND p."hidden" = false AND p."scope" = 'cafe' "#,
    r#"AND a."targetSlug" = p."targetId" AND a."ownerId" = p."userId" AND a."state" = 'ready' "#,
    r#"ORDER BY a."position" ASC, a."id" ASC LIMIT 300"#
);

pub const SELECT_ATTACHMENTS_FOR_BIND_SQL: &str =
    r#"SELECT "id"::text, "ownerId"::text, "cafeId"::text, "cafeKey"::text, "targetSlug"::text, "postId"::text, "postKey"::text, "state"::text, ("expiresAt" > now()), COALESCE("providerId" = 'cloudflare-r2' AND "bucket" IS NOT NULL AND "digest" ~ '^[a-f0-9]{64}$' AND "objectPath" = 'community-attachments/' || "id" || '/' || "digest", false) FROM public."community_post_attachment" WHERE "id" = ANY($1::text[]) ORDER BY "id" ASC FOR UPDATE"#;

pub const BIND_ATTACHMENT_TO_POST_SQL: &str =
    r#"UPDATE public."community_post_attachment" SET "postId" = $2::text, "postKey" = $2::text, "position" = $3::int4, "updatedAt" = now() WHERE "id" = $1::text"#;

pub const DETACH_POST_ATTACHMENTS_SQL: &str =
    r#"UPDATE public."community_post_attachment" SET "postId" = NULL, "state" = 'deleting', "leaseToken" = NULL, "cleanupAt" = GREATEST(COALESCE("leaseExpiresAt", now()), now()) + interval '60 seconds', "updatedAt" = now() WHERE "postId" = $1::text"#;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::community::{
        assert_lock_free_read_sql, assert_naive_utc_sql, assert_no_code_hash_projection,
        assert_no_runtime_ddl, assert_sequential_placeholders,
    };

    #[test]
    fn all_naive_utc_sql_constants_are_safe_and_sequential() {
        let naive_specs: [(&str, usize); 45] = [
            (SELECT_ACTIVE_STAFF_CLIENT_SQL, 1),
            (SELECT_ACTIVE_STAFF_FOR_SHARE_SQL, 1),
            (SELECT_ACTIVE_USER_FOR_UPDATE_SQL, 1),
            (SELECT_USER_PROFILE_CLIENT_SQL, 1),
            (LIST_BOARDS_POPULAR_SQL, 4),
            (LIST_BOARDS_RECENT_SQL, 4),
            (LIST_CAFES_POPULAR_SQL, 6),
            (LIST_CAFES_RECENT_SQL, 6),
            (SELECT_CAFE_BY_SLUG_CLIENT_SQL, 1),
            (SELECT_CAFE_BY_SLUG_FOR_UPDATE_SQL, 1),
            (SELECT_CAFE_BY_ID_FOR_READ_SQL, 1),
            (COUNT_OWNED_ACTIVE_CAFES_SQL, 1),
            (CHECK_CAFE_SLUG_EXISTS_SQL, 1),
            (INSERT_CAFE_SQL, 12),
            (UPDATE_CAFE_SQL, 10),
            (ARCHIVE_CAFE_SQL, 1),
            (LIST_VIEWER_CAFE_MEMBERSHIPS_SQL, 2),
            (LIST_VIEWER_CAFE_REQUESTS_SQL, 2),
            (LIST_VIEWER_CAFE_BANS_SQL, 2),
            (SELECT_CAFE_MEMBER_CLIENT_SQL, 2),
            (SELECT_CAFE_MEMBER_FOR_SHARE_SQL, 2),
            (SELECT_PENDING_REQUEST_CLIENT_SQL, 2),
            (SELECT_ACTIVE_BAN_CLIENT_SQL, 2),
            (LIST_CAFE_MEMBERS_SQL, 1),
            (SELECT_CAFE_MEMBER_VIEW_SQL, 2),
            (INSERT_CAFE_MEMBER_SQL, 3),
            (DELETE_CAFE_MEMBER_SQL, 2),
            (UPDATE_CAFE_MEMBER_ROLE_SQL, 3),
            (DEMOTE_CAFE_OWNER_TO_ADMIN_SQL, 2),
            (PROMOTE_CAFE_MEMBER_TO_OWNER_SQL, 2),
            (UPDATE_CAFE_OWNER_CREATED_BY_SQL, 2),
            (UPSERT_JOIN_REQUEST_PENDING_SQL, 4),
            (CANCEL_USER_PENDING_JOIN_REQUESTS_SQL, 2),
            (CANCEL_JOIN_REQUEST_BY_ID_SQL, 2),
            (REJECT_PENDING_JOIN_REQUESTS_BY_USER_SQL, 3),
            (LIST_CAFE_JOIN_REQUESTS_SQL, 1),
            (SELECT_JOIN_REQUEST_FOR_UPDATE_SQL, 2),
            (REVIEW_JOIN_REQUEST_SQL, 4),
            (SELECT_JOIN_REQUEST_VIEW_BY_ID_SQL, 1),
            (LIST_CAFE_INVITES_SQL, 1),
            (SELECT_VALID_INVITE_FOR_UPDATE_SQL, 2),
            (CONSUME_INVITE_USE_SQL, 1),
            (INSERT_CAFE_INVITE_SQL, 6),
            (REVOKE_CAFE_INVITE_SQL, 2),
            (LIST_CAFE_BANS_SQL, 1),
        ];
        for (sql_text, count) in naive_specs {
            assert_no_runtime_ddl(sql_text);
            assert_naive_utc_sql(sql_text);
            assert_no_code_hash_projection(sql_text);
            assert_sequential_placeholders(sql_text, count);
        }

        let extra_naive: [(&str, usize); 21] = [
            (SELECT_CAFE_BAN_VIEW_SQL, 2),
            (UPSERT_CAFE_BAN_SQL, 5),
            (DELETE_CAFE_BAN_SQL, 2),
            (LIST_CAFE_MODERATION_LOGS_SQL, 2),
            (INSERT_MODERATION_LOG_SQL, 7),
            (LIST_POSTS_RECENT_SQL, 11),
            (LIST_POSTS_POPULAR_SQL, 13),
            (COUNT_POST_REPLIES_SQL, 2),
            (SELECT_POST_BY_ID_CLIENT_SQL, 2),
            (SELECT_POST_ACCESS_CLIENT_SQL, 2),
            (SELECT_POST_ACCESS_FOR_UPDATE_SQL, 2),
            (SELECT_POST_FOR_DELETE_SQL, 1),
            (INSERT_POST_SQL, 10),
            (DELETE_POST_SQL, 1),
            (COUNT_POST_LIKES_CLIENT_SQL, 2),
            (CHECK_VIEWER_POST_LIKE_SQL, 2),
            (DELETE_POST_LIKE_SQL, 2),
            (INSERT_POST_LIKE_SQL, 2),
            (INSERT_POST_REPORT_SQL, 3),
            (LIST_POST_REPLIES_CLIENT_SQL, 2),
            (SELECT_POST_REPLY_PARENT_SQL, 3),
        ];
        for (sql_text, count) in extra_naive {
            assert_no_runtime_ddl(sql_text);
            assert_naive_utc_sql(sql_text);
            assert_no_code_hash_projection(sql_text);
            assert_sequential_placeholders(sql_text, count);
        }

        for (sql_text, count) in [
            (INSERT_POST_REPLY_SQL, 5),
            (SELECT_POST_REPLY_FOR_UPDATE_SQL, 2),
            (CHECK_POST_REPLY_HAS_CHILD_SQL, 1),
            (SOFT_DELETE_POST_REPLY_SQL, 1),
            (HARD_DELETE_POST_REPLY_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql_text);
            assert_naive_utc_sql(sql_text);
            assert_sequential_placeholders(sql_text, count);
        }

        for (sql_text, count) in [
            (LIST_READY_ATTACHMENTS_FOR_POSTS_SQL, 1),
            (SELECT_ATTACHMENTS_FOR_BIND_SQL, 1),
            (BIND_ATTACHMENT_TO_POST_SQL, 3),
            (DETACH_POST_ATTACHMENTS_SQL, 1),
        ] {
            assert_no_runtime_ddl(sql_text);
            assert_sequential_placeholders(sql_text, count);
        }
    }

    #[test]
    fn read_only_sql_is_lock_free_and_block_filtered() {
        for sql_text in [
            SELECT_ACTIVE_STAFF_CLIENT_SQL,
            SELECT_USER_PROFILE_CLIENT_SQL,
            LIST_BOARDS_POPULAR_SQL,
            LIST_BOARDS_RECENT_SQL,
            LIST_CAFES_POPULAR_SQL,
            LIST_CAFES_RECENT_SQL,
            SELECT_CAFE_BY_SLUG_CLIENT_SQL,
            SELECT_CAFE_BY_ID_FOR_READ_SQL,
            LIST_VIEWER_CAFE_MEMBERSHIPS_SQL,
            LIST_VIEWER_CAFE_REQUESTS_SQL,
            LIST_VIEWER_CAFE_BANS_SQL,
            SELECT_CAFE_MEMBER_CLIENT_SQL,
            SELECT_PENDING_REQUEST_CLIENT_SQL,
            SELECT_ACTIVE_BAN_CLIENT_SQL,
            LIST_CAFE_MEMBERS_SQL,
            SELECT_CAFE_MEMBER_VIEW_SQL,
            LIST_CAFE_JOIN_REQUESTS_SQL,
            SELECT_JOIN_REQUEST_VIEW_BY_ID_SQL,
            LIST_CAFE_INVITES_SQL,
            LIST_CAFE_BANS_SQL,
            SELECT_CAFE_BAN_VIEW_SQL,
            LIST_CAFE_MODERATION_LOGS_SQL,
            LIST_POSTS_RECENT_SQL,
            LIST_POSTS_POPULAR_SQL,
            COUNT_POST_REPLIES_SQL,
            SELECT_POST_BY_ID_CLIENT_SQL,
            SELECT_POST_ACCESS_CLIENT_SQL,
            COUNT_POST_LIKES_CLIENT_SQL,
            CHECK_VIEWER_POST_LIKE_SQL,
            LIST_POST_REPLIES_CLIENT_SQL,
            LIST_READY_ATTACHMENTS_FOR_POSTS_SQL,
        ] {
            assert_lock_free_read_sql(sql_text);
        }

        for sql_text in [
            LIST_BOARDS_POPULAR_SQL,
            LIST_BOARDS_RECENT_SQL,
            LIST_POSTS_RECENT_SQL,
            LIST_POSTS_POPULAR_SQL,
            COUNT_POST_REPLIES_SQL,
            SELECT_POST_BY_ID_CLIENT_SQL,
            SELECT_POST_ACCESS_CLIENT_SQL,
            SELECT_POST_ACCESS_FOR_UPDATE_SQL,
            COUNT_POST_LIKES_CLIENT_SQL,
            LIST_POST_REPLIES_CLIENT_SQL,
            SELECT_POST_REPLY_PARENT_SQL,
        ] {
            assert!(
                sql_text.contains("member_message_block"),
                "missing bidirectional block filter: {sql_text}"
            );
        }
    }

    #[test]
    fn ownership_swap_sql_demotes_before_promoting() {
        assert!(DEMOTE_CAFE_OWNER_TO_ADMIN_SQL.contains("SET \"role\" = 'admin'"));
        assert!(DEMOTE_CAFE_OWNER_TO_ADMIN_SQL.contains("AND \"role\" = 'owner'"));
        assert!(PROMOTE_CAFE_MEMBER_TO_OWNER_SQL.contains("SET \"role\" = 'owner'"));
        assert!(UPDATE_CAFE_OWNER_CREATED_BY_SQL.contains("timezone('UTC', now())"));
    }
}
