//! `public.creator_promotion_post*` 및 신고·북마크·운영 권한 SQL 정본 (런타임 DDL 금지).

pub(super) const CHECK_STAFF_SQL: &str = r#"
SELECT 1
FROM "user"
WHERE "id" = $1::text
  AND "status" = 'active'
  AND LOWER("role") IN ('admin', 'operator')
LIMIT 1
"#;

pub(super) const LIST_POSTS_SQL: &str = r#"
SELECT
  p."id", p."userId", u."name", p."payload", p."version", p."hidden", p."archived",
  CASE
    WHEN $1::text IS NOT NULL THEN EXISTS (
      SELECT 1 FROM "creator_promotion_bookmark" b
      WHERE b."postId" = p."id" AND b."userId" = $1::text
    )
    ELSE false
  END,
  to_char((p."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((p."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "creator_promotion_post" p
INNER JOIN "user" u ON u."id" = p."userId"
WHERE (
  ($2::boolean AND p."userId" = $1::text)
  OR (NOT $2::boolean AND p."hidden" = false AND p."archived" = false)
)
AND ($4::text IS NULL OR p."kind" = $4::text)
AND ($5::text IS NULL OR p."stage" = $5::text)
AND ($6::text IS NULL OR p."genre" = $6::text)
AND (
  $7::text IS NULL
  OR p."title" ILIKE $7::text ESCAPE '\'
  OR p."payload"->>'seriesTitle' ILIKE $7::text ESCAPE '\'
  OR p."payload"->>'tags' ILIKE $7::text ESCAPE '\'
)
AND (
  NOT $3::boolean
  OR EXISTS (
    SELECT 1 FROM "creator_promotion_bookmark" sb
    WHERE sb."postId" = p."id" AND sb."userId" = $1::text
  )
)
AND (
  $8::text IS NULL
  OR p."createdAt" < $8::text::timestamptz
  OR (p."createdAt" = $8::text::timestamptz AND p."id" < $9::text)
)
ORDER BY p."createdAt" DESC, p."id" DESC
LIMIT 21
"#;

pub(super) const SELECT_POST_BY_ID_SQL: &str = r#"
SELECT
  p."id", p."userId", u."name", p."payload", p."version", p."hidden", p."archived",
  CASE
    WHEN $1::text IS NOT NULL THEN EXISTS (
      SELECT 1 FROM "creator_promotion_bookmark" b
      WHERE b."postId" = p."id" AND b."userId" = $1::text
    )
    ELSE false
  END,
  to_char((p."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((p."updatedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM "creator_promotion_post" p
INNER JOIN "user" u ON u."id" = p."userId"
WHERE p."id" = $2::text
LIMIT 1
"#;

pub(super) const SELECT_POST_ACCESS_SQL: &str = r#"
SELECT "userId", "hidden", "archived"
FROM "creator_promotion_post"
WHERE "id" = $1::text
LIMIT 1
"#;

pub(super) const ADVISORY_LOCK_USER_SQL: &str =
    r#"SELECT pg_advisory_xact_lock(hashtext('promotion:' || $1::text))"#;

pub(super) const COUNT_USER_POSTS_SQL: &str = r#"
SELECT
  count(*)::int4,
  count(*) FILTER (WHERE "createdAt" >= $2::text::timestamptz)::int4
FROM "creator_promotion_post"
WHERE "userId" = $1::text
"#;

pub(super) const INSERT_POST_SQL: &str = r#"
INSERT INTO "creator_promotion_post" (
  "id", "userId", "title", "kind", "stage", "genre", "payload",
  "version", "hidden", "archived", "createdAt", "updatedAt"
)
VALUES (
  $1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb,
  1, false, false, $8::text::timestamptz, $8::text::timestamptz
)
"#;

pub(super) const UPDATE_POST_SQL: &str = r#"
UPDATE "creator_promotion_post"
SET "payload" = $4::jsonb, "title" = $5::text, "kind" = $6::text,
    "stage" = $7::text, "genre" = $8::text, "version" = $9::int4, "updatedAt" = NOW()
WHERE "id" = $1::text AND "userId" = $2::text AND "version" = $3::int4
RETURNING "id"
"#;

pub(super) const ARCHIVE_POST_SQL: &str = r#"
UPDATE "creator_promotion_post"
SET "archived" = $4::boolean, "version" = $5::int4, "updatedAt" = NOW()
WHERE "id" = $1::text AND "userId" = $2::text AND "version" = $3::int4
RETURNING "id"
"#;

pub(super) const MODERATE_VISIBILITY_SQL: &str = r#"
UPDATE "creator_promotion_post"
SET "hidden" = $2::boolean, "version" = "version" + 1, "updatedAt" = NOW()
WHERE "id" = $1::text
RETURNING "id"
"#;

pub(super) const INSERT_BOOKMARK_SQL: &str = r#"
INSERT INTO "creator_promotion_bookmark" ("postId", "userId")
VALUES ($1::text, $2::text)
ON CONFLICT DO NOTHING
"#;

pub(super) const DELETE_BOOKMARK_SQL: &str = r#"
DELETE FROM "creator_promotion_bookmark"
WHERE "postId" = $1::text AND "userId" = $2::text
"#;

pub(super) const INSERT_REPORT_SQL: &str = r#"
INSERT INTO "creator_promotion_report" ("postId", "userId", "reason")
VALUES ($1::text, $2::text, $3::text)
ON CONFLICT DO NOTHING
"#;

pub(super) const LIST_REPORTS_SQL: &str = r#"
SELECT
  r."postId", p."title", r."reason",
  to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  p."hidden"
FROM "creator_promotion_report" r
INNER JOIN "creator_promotion_post" p ON p."id" = r."postId"
ORDER BY r."createdAt" DESC
LIMIT 100
"#;

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 14] = [
        CHECK_STAFF_SQL,
        LIST_POSTS_SQL,
        SELECT_POST_BY_ID_SQL,
        SELECT_POST_ACCESS_SQL,
        ADVISORY_LOCK_USER_SQL,
        COUNT_USER_POSTS_SQL,
        INSERT_POST_SQL,
        UPDATE_POST_SQL,
        ARCHIVE_POST_SQL,
        MODERATE_VISIBILITY_SQL,
        INSERT_BOOKMARK_SQL,
        DELETE_BOOKMARK_SQL,
        INSERT_REPORT_SQL,
        LIST_REPORTS_SQL,
    ];

    #[test]
    fn enforces_zero_runtime_ddl_and_expected_sql_contracts() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            assert!(!upper.contains("CREATE TABLE") && !upper.contains("ALTER TABLE"));
            assert!(!upper.contains("DROP TABLE") && !upper.contains("TRUNCATE "));
        }
        assert!(CHECK_STAFF_SQL.contains(r#""status" = 'active'"#));
        assert!(CHECK_STAFF_SQL.contains(r#"LOWER("role") IN ('admin', 'operator')"#));
        assert!(LIST_POSTS_SQL.contains(r#"p."title" ILIKE $7::text ESCAPE '\'"#));
        assert!(LIST_POSTS_SQL.contains(r#"p."payload"->>'seriesTitle' ILIKE $7::text ESCAPE '\'"#));
        assert!(LIST_POSTS_SQL.contains(r#"p."payload"->>'tags' ILIKE $7::text ESCAPE '\'"#));
        assert!(LIST_POSTS_SQL.contains("LIMIT 21"));
        assert!(ADVISORY_LOCK_USER_SQL.contains("pg_advisory_xact_lock(hashtext('promotion:' || $1::text))"));
        assert!(UPDATE_POST_SQL.contains(r#"WHERE "id" = $1::text AND "userId" = $2::text AND "version" = $3::int4"#));
        assert!(ARCHIVE_POST_SQL.contains(r#"WHERE "id" = $1::text AND "userId" = $2::text AND "version" = $3::int4"#));
        assert!(MODERATE_VISIBILITY_SQL.contains(r#""version" = "version" + 1"#));
        assert!(INSERT_BOOKMARK_SQL.contains("ON CONFLICT DO NOTHING"));
        assert!(INSERT_REPORT_SQL.contains("ON CONFLICT DO NOTHING"));
        assert!(LIST_REPORTS_SQL.contains("LIMIT 100"));
        assert!(!LIST_REPORTS_SQL.contains("userId"));
    }
}
