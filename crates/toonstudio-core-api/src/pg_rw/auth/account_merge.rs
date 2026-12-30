#![forbid(unsafe_code)]
//! PostgreSQL 17 직접 계정 통합 저장소 (런타임 DDL 금지).
//! NestJS `account-merge.ts`, `account-merge-policy.ts`, `0069_account_consolidation.sql` 계약 패리티.

use std::collections::BTreeSet;

use serde_json::{json, Value};

use crate::crypto::{base64url_encode, random_bytes, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};

use super::{is_unique_violation, map_pg_unavailable};

const MERGE_TOKEN_BYTE_LEN: usize = 32;
const MERGE_TOKEN_CHAR_LEN: usize = 43;
const MERGE_TOKEN_TTL_SECS: f64 = 10.0 * 60.0;
const MERGEABLE_ROLE: &str = "user";
const AI_ADVISORY_LOCK_SEED: i64 = 761_903_441;
const MAX_PG_IDENT_LEN: usize = 63;
const MAX_MERGED_EMAIL_LEN: usize = 240;

const TOKEN_INVALID_MSG: &str = "통합 코드가 만료되었거나 이미 사용되었어요. 보조 계정에서 새 코드를 만들어 주세요.";
const SAME_ACCOUNT_MSG: &str = "같은 계정끼리는 통합할 수 없어요.";
const SOURCE_UNAVAILABLE_MSG: &str = "통합할 보조 계정이 더 이상 활성 상태가 아니에요.";
const TARGET_UNAVAILABLE_MSG: &str = "현재 주 계정을 통합 대상으로 사용할 수 없어요.";
const PRIVILEGED_ACCOUNT_MSG: &str = "관리 권한이 있는 계정은 자동 통합할 수 없어요.";
const SOURCE_CREDENTIAL_ACCOUNT_MSG: &str = "비밀번호 로그인 계정은 주 계정으로 사용해 주세요. 다른 소셜 계정에서 통합 코드를 만든 뒤 이 계정으로 가져오세요.";
const SOURCE_NO_LOGIN_ISSUE_MSG: &str = "이 계정에는 다른 계정으로 이전할 소셜 로그인 수단이 없어요.";
const SOURCE_NO_LOGIN_MERGE_MSG: &str = "보조 계정에 이전할 소셜 로그인 수단이 없어요.";
const MANUAL_REQUIRED_MSG: &str = "이 계정에는 자동 이전할 수 없는 보호 데이터가 있어요. 데이터는 변경되지 않았어요. 운영팀에 요청해 안전하게 통합해 주세요.";
const AI_REQUEST_IN_FLIGHT_MSG: &str = "AI 생성 요청이 처리 중인 계정이 있어요. 요청이 끝난 뒤 계정 통합을 다시 시도해 주세요.";
const DATA_CONFLICT_MSG: &str = "두 계정에 같은 종류의 중복 데이터가 있어 자동 통합할 수 없어요. 어떤 데이터도 변경되지 않았어요.";
const ENTROPY_UNAVAILABLE_MSG: &str = "보안 난수를 초기화하지 못했어요.";

const MERGE_PREVIEW_WARNINGS: [&str; 5] = [
    "프로젝트·소재·구매·활동 소유권과 로그인 수단은 유지할 계정으로 이전돼요.",
    "좋아요·북마크·팔로우처럼 같은 항목이 겹쳐도 의미가 같은 데이터는 중복을 제거한 뒤 합쳐요.",
    "AI 일일 사용량과 최근 요청 제한은 두 계정의 사용량을 합쳐 무료 한도가 초기화되지 않아요.",
    "리뷰·평점·멤버 역할처럼 자동 선택하면 의미가 달라지는 충돌은 전체 통합을 중단해요.",
    "운영·신고·감사 기록의 작성자 식별자는 보조 계정에 그대로 남아 이력을 보존해요.",
];

const AUTH_RELATIONS: [&str; 3] = ["account", "account_merge", "session"];
const AUDIT_RELATION_TOKENS: [&str; 7] = ["audit", "event", "log", "moderation", "report", "receipt", "evidence"];
const AUDIT_REFERENCE_COLUMNS: [&str; 13] = [
    "actorId", "approvedBy", "bannedBy", "deletedBy", "moderatedBy", "reporterId",
    "resolvedBy", "reviewedBy", "senderId", "submittedBy", "targetUserId", "updatedBy", "verifiedBy",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct DedupePolicy {
    table_name: &'static str,
    user_column: &'static str,
    key_columns: &'static [&'static str],
    peer_user_column: Option<&'static str>,
}

const ACCOUNT_MERGE_DEDUPE_POLICIES: [DedupePolicy; 12] = [
    DedupePolicy { table_name: "subscription", user_column: "userId", key_columns: &["titleId"], peer_user_column: None },
    DedupePolicy { table_name: "review_like", user_column: "userId", key_columns: &["reviewId"], peer_user_column: None },
    DedupePolicy { table_name: "creator_collab_bookmark", user_column: "userId", key_columns: &["postId"], peer_user_column: None },
    DedupePolicy { table_name: "creator_promotion_comment_like", user_column: "userId", key_columns: &["commentId"], peer_user_column: None },
    DedupePolicy { table_name: "creator_promotion_bookmark", user_column: "userId", key_columns: &["postId"], peer_user_column: None },
    DedupePolicy { table_name: "creator_work_like", user_column: "userId", key_columns: &["workId"], peer_user_column: None },
    DedupePolicy { table_name: "creator_work_bookmark", user_column: "userId", key_columns: &["workId"], peer_user_column: None },
    DedupePolicy { table_name: "creator_work_comment_like", user_column: "userId", key_columns: &["commentId"], peer_user_column: None },
    DedupePolicy { table_name: "creator_follow", user_column: "followerId", key_columns: &["creatorId"], peer_user_column: Some("creatorId") },
    DedupePolicy { table_name: "creator_follow", user_column: "creatorId", key_columns: &["followerId"], peer_user_column: Some("followerId") },
    DedupePolicy { table_name: "member_message_block", user_column: "blockerId", key_columns: &["blockedUserId"], peer_user_column: Some("blockedUserId") },
    DedupePolicy { table_name: "member_message_block", user_column: "blockedUserId", key_columns: &["blockerId"], peer_user_column: Some("blockerId") },
];

const LOAD_USER_SQL: &str = r#"SELECT id::text, name::text, email::text, image::text, avatar::text, bio::text,
  "creatorRoleProfile", "passwordHash"::text, role::text, status::text
FROM public."user" WHERE id = $1::text"#;
const LOAD_USER_FOR_UPDATE_SQL: &str = r#"SELECT id::text, name::text, email::text, image::text, avatar::text, bio::text,
  "creatorRoleProfile", "passwordHash"::text, role::text, status::text
FROM public."user" WHERE id = $1::text FOR UPDATE"#;
const LOCK_USERS_ORDERED_SQL: &str =
    r#"SELECT id::text FROM public."user" WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE"#;
const LOAD_PROVIDERS_SQL: &str =
    r#"SELECT DISTINCT provider::text FROM public.account WHERE "userId" = $1::text ORDER BY provider::text"#;
const LOAD_MERGE_GRANT_SQL: &str = r#"SELECT id::text, "sourceUserId"::text, to_char("expiresAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.account_merge WHERE "tokenHash" = $1::text AND status = 'issued' AND "expiresAt" > (now() AT TIME ZONE 'UTC')"#;
const LOAD_MERGE_GRANT_FOR_UPDATE_SQL: &str = r#"SELECT id::text, "sourceUserId"::text, to_char("expiresAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.account_merge WHERE "tokenHash" = $1::text AND status = 'issued' AND "expiresAt" > (now() AT TIME ZONE 'UTC') FOR UPDATE"#;
const CANCEL_PRIOR_MERGE_CODES_SQL: &str =
    r#"UPDATE public.account_merge SET status = 'cancelled' WHERE "sourceUserId" = $1::text AND status = 'issued'"#;
const INSERT_MERGE_CODE_SQL: &str = r#"INSERT INTO public.account_merge
  (id, "sourceUserId", "targetUserId", "tokenHash", status, "expiresAt", "createdAt", summary)
VALUES ($1::text, $2::text, NULL, $3::text, 'issued',
  (now() AT TIME ZONE 'UTC') + make_interval(secs => $4::double precision), (now() AT TIME ZONE 'UTC'), $5::jsonb)
RETURNING to_char("expiresAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const DISCOVER_USER_REFERENCES_SQL: &str = r#"SELECT
  child_namespace.nspname::text AS "schemaName", child_table.relname::text AS "tableName", child_attribute.attname::text AS "columnName"
FROM pg_catalog.pg_constraint AS constraint_record
JOIN pg_catalog.pg_class AS parent_table ON parent_table.oid = constraint_record.confrelid
JOIN pg_catalog.pg_namespace AS parent_namespace ON parent_namespace.oid = parent_table.relnamespace
JOIN pg_catalog.pg_class AS child_table ON child_table.oid = constraint_record.conrelid
JOIN pg_catalog.pg_namespace AS child_namespace ON child_namespace.oid = child_table.relnamespace
JOIN LATERAL unnest(constraint_record.conkey) WITH ORDINALITY AS child_key(attnum, ordinal_position) ON true
JOIN LATERAL unnest(constraint_record.confkey) WITH ORDINALITY AS parent_key(attnum, ordinal_position)
  ON parent_key.ordinal_position = child_key.ordinal_position
JOIN pg_catalog.pg_attribute AS child_attribute ON child_attribute.attrelid = child_table.oid AND child_attribute.attnum = child_key.attnum
JOIN pg_catalog.pg_attribute AS parent_attribute ON parent_attribute.attrelid = parent_table.oid AND parent_attribute.attnum = parent_key.attnum
WHERE constraint_record.contype = 'f' AND parent_namespace.nspname = 'public' AND parent_table.relname = 'user' AND parent_attribute.attname = 'id'
ORDER BY child_namespace.nspname, child_table.relname, child_attribute.attname"#;
const CAN_UPDATE_REFERENCE_SQL: &str = r#"SELECT pg_catalog.has_column_privilege(current_user, child_table.oid, child_attribute.attnum, 'UPDATE') AS allowed
FROM pg_catalog.pg_class AS child_table
JOIN pg_catalog.pg_namespace AS child_namespace ON child_namespace.oid = child_table.relnamespace
JOIN pg_catalog.pg_attribute AS child_attribute ON child_attribute.attrelid = child_table.oid
WHERE child_namespace.nspname = $1::text AND child_table.relname = $2::text AND child_attribute.attname = $3::text
  AND child_attribute.attnum > 0 AND NOT child_attribute.attisdropped"#;
const ADVISORY_LOCK_USER_SQL: &str =
    r#"SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended($1::text, $2::bigint))"#;
const CHECK_ACTIVE_AI_LEASE_SQL: &str = r#"SELECT "userId"::text FROM public.studio_ai_request_gate
WHERE "userId" = ANY($1::text[]) AND "leaseTokenHash" IS NOT NULL AND "leaseExpiresAt" > clock_timestamp() ORDER BY "userId" FOR UPDATE"#;
const UPSERT_AI_GATE_SQL: &str = r#"INSERT INTO public.studio_ai_request_gate AS target_gate
  ("userId", "requestTimes", "leaseTokenHash", "leaseFence", "leaseExpiresAt", "createdAt", "updatedAt")
SELECT $1::text, "requestTimes", NULL, "leaseFence" + 1, NULL, "createdAt", clock_timestamp()
FROM public.studio_ai_request_gate WHERE "userId" = $2::text
ON CONFLICT ("userId") DO UPDATE SET
  "requestTimes" = ARRAY(SELECT merged."at" FROM (
    SELECT recent."at" FROM unnest(target_gate."requestTimes" || EXCLUDED."requestTimes") AS recent("at")
    ORDER BY recent."at" DESC LIMIT 10000
  ) AS merged ORDER BY merged."at"),
  "leaseTokenHash" = NULL,
  "leaseFence" = GREATEST(target_gate."leaseFence", EXCLUDED."leaseFence") + 1,
  "leaseExpiresAt" = NULL,
  "createdAt" = LEAST(target_gate."createdAt", EXCLUDED."createdAt"),
  "updatedAt" = clock_timestamp()"#;
const DELETE_SOURCE_AI_GATE_SQL: &str =
    r#"DELETE FROM public.studio_ai_request_gate WHERE "userId" = $1::text"#;
const UPSERT_AI_DAILY_QUOTA_SQL: &str = r#"INSERT INTO public.studio_ai_daily_quota AS target_quota
  ("userId", "usageDay", "requestCount", "tokenCount", "reservedTokens", "createdAt", "updatedAt")
SELECT $1::text, "usageDay", "requestCount", "tokenCount", "reservedTokens", "createdAt", "updatedAt"
FROM public.studio_ai_daily_quota WHERE "userId" = $2::text
ON CONFLICT ("userId", "usageDay") DO UPDATE SET
  "requestCount" = target_quota."requestCount" + EXCLUDED."requestCount",
  "tokenCount" = target_quota."tokenCount" + EXCLUDED."tokenCount",
  "reservedTokens" = target_quota."reservedTokens" + EXCLUDED."reservedTokens",
  "createdAt" = LEAST(target_quota."createdAt", EXCLUDED."createdAt"),
  "updatedAt" = GREATEST(target_quota."updatedAt", EXCLUDED."updatedAt")"#;
const DELETE_SOURCE_AI_DAILY_QUOTA_SQL: &str =
    r#"DELETE FROM public.studio_ai_daily_quota WHERE "userId" = $1::text"#;
const TRANSFER_ACCOUNTS_SQL: &str =
    r#"UPDATE public.account SET "userId" = $1::text WHERE "userId" = $2::text"#;
const DELETE_SESSIONS_SQL: &str = r#"DELETE FROM public.session WHERE "userId" = ANY($1::text[])"#;
const DELETE_VERIFICATION_TOKENS_SQL: &str =
    r#"DELETE FROM public."verificationToken" WHERE identifier = ANY($1::text[])"#;
const UPDATE_TARGET_PROFILE_FROM_SOURCE_SQL: &str = r#"UPDATE public."user"
SET name = $2::text, image = $3::text, avatar = $4::text, bio = $5::text,
  "creatorRoleProfile" = $6::jsonb, "sessionVersion" = COALESCE("sessionVersion", 1) + 1
WHERE id = $1::text RETURNING "sessionVersion"::int4"#;
const UPDATE_TARGET_BUMP_SESSION_SQL: &str = r#"UPDATE public."user"
SET "sessionVersion" = COALESCE("sessionVersion", 1) + 1 WHERE id = $1::text RETURNING "sessionVersion"::int4"#;
const MARK_SOURCE_MERGED_SQL: &str = r#"UPDATE public."user"
SET status = 'merged', "mergedIntoUserId" = $1::text, "sessionVersion" = COALESCE("sessionVersion", 1) + 1,
  email = $2::text, "emailVerified" = NULL, "passwordHash" = NULL, "suspendedAt" = NULL,
  "suspensionReason" = NULL, "deletedAt" = NULL, role = 'user'
WHERE id = $3::text RETURNING "sessionVersion"::int4"#;
const COMPLETE_MERGE_GRANT_SQL: &str = r#"UPDATE public.account_merge
SET status = 'completed', "targetUserId" = $1::text, "completedAt" = (now() AT TIME ZONE 'UTC'), summary = $2::jsonb
WHERE id = $3::text AND status = 'issued'"#;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MergeCodeOutcome { pub code: String, pub expires_at: String }
#[derive(Debug, Clone, PartialEq)]
pub struct MergePreviewOutcome {
    pub source_user_id: String,
    pub target_user_id: String,
    pub source_email: Option<String>,
    pub target_email: Option<String>,
    pub source_providers: Vec<String>,
    pub target_providers: Vec<String>,
    pub summary: Value,
}
#[derive(Debug, Clone, PartialEq)]
pub struct MergeConfirmOutcome { pub target_user_id: String, pub target_session_version: u64, pub summary: Value }

#[derive(Debug, Clone, PartialEq, Eq)]
struct UserReference { schema_name: String, table_name: String, column_name: String }
#[derive(Debug, Clone)]
struct MergeUserRow {
    id: String, name: Option<String>, email: Option<String>, image: Option<String>,
    avatar: Option<String>, bio: Option<String>, creator_role_profile: Value,
    password_hash: Option<String>, role: String, status: String,
}
#[derive(Debug, Clone)]
struct MergeGrantRow { id: String, source_user_id: String, expires_at: String }
struct PreparedMerge {
    grant: MergeGrantRow, source: MergeUserRow, target: MergeUserRow,
    source_providers: Vec<String>, target_providers: Vec<String>,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ParticipantKind { Source, Target }

fn conflict_err(code: &'static str, message: impl Into<String>) -> PgRwError {
    PgRwError::Conflict { code: Some(code.to_string()), message: message.into(), details: None }
}
fn normalize_session_version(raw: i32) -> u64 { u64::try_from(raw.max(1)).unwrap_or(1) }
fn map_merge_tx_err(context: &'static str, err: tokio_postgres::Error) -> PgRwError {
    if is_unique_violation(&err) { return conflict_err("ACCOUNT_MERGE_DATA_CONFLICT", DATA_CONFLICT_MSG); }
    map_pg_unavailable(context, err)
}
fn generate_merge_code() -> Result<String, PgRwError> {
    let bytes = random_bytes(MERGE_TOKEN_BYTE_LEN)
        .map_err(|_| PgRwError::Unavailable(ENTROPY_UNAVAILABLE_MSG.to_string()))?;
    Ok(base64url_encode(&bytes))
}
fn hash_merge_token(raw_code: &str) -> String { format!("sha256:{}", sha256_hex(raw_code.as_bytes())) }
fn is_account_merge_token(value: &str) -> bool {
    value.len() == MERGE_TOKEN_CHAR_LEN
        && value.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
fn normalize_profile_preference(value: &str) -> &'static str { if value == "source" { "source" } else { "target" } }
fn sorted_user_ids<'a>(a: &'a str, b: &'a str) -> [&'a str; 2] { if a <= b { [a, b] } else { [b, a] } }
fn format_merged_email(source_user_id: &str, now_ms: u64) -> String {
    format!("merged+{source_user_id}.{now_ms}@merged.local").chars().take(MAX_MERGED_EMAIL_LEN).collect()
}
fn mask_account_merge_email(email: Option<&str>) -> Option<String> {
    let email = email.filter(|s| !s.is_empty())?;
    let Some((local, domain)) = email.split_once('@') else { return Some("***".to_string()); };
    if local.is_empty() { return Some("***".to_string()); }
    let local_len = local.chars().count();
    let visible_len = local_len.min(2);
    let visible: String = local.chars().take(visible_len).collect();
    Some(format!("{visible}{}@{domain}", "*".repeat(local_len.saturating_sub(visible_len).clamp(3, 8))))
}
fn is_audit_relation_name(table_name: &str) -> bool {
    table_name.split('_').any(|segment| AUDIT_RELATION_TOKENS.contains(&segment))
}
fn should_transfer_user_reference(reference: &UserReference) -> bool {
    reference.schema_name == "public"
        && !AUTH_RELATIONS.contains(&reference.table_name.as_str())
        && !is_audit_relation_name(&reference.table_name)
        && !AUDIT_REFERENCE_COLUMNS.contains(&reference.column_name.as_str())
}
fn dedupe_policy_for_reference(reference: &UserReference) -> Option<&'static DedupePolicy> {
    if reference.schema_name != "public" { return None; }
    ACCOUNT_MERGE_DEDUPE_POLICIES.iter().find(|p| p.table_name == reference.table_name && p.user_column == reference.column_name)
}
fn is_safe_pg_identifier(value: &str) -> bool {
    let bytes = value.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= MAX_PG_IDENT_LEN
        && (bytes[0].is_ascii_alphabetic() || bytes[0] == b'_')
        && bytes[1..].iter().all(|&b| b.is_ascii_alphanumeric() || b == b'_')
}
fn quote_identifier(value: &str) -> Result<String, PgRwError> {
    if !is_safe_pg_identifier(value) { return Err(conflict_err("ACCOUNT_MERGE_MANUAL_REQUIRED", MANUAL_REQUIRED_MSG)); }
    Ok(format!("\"{value}\""))
}
fn build_qualified_table(r: &UserReference) -> Result<String, PgRwError> {
    Ok(format!("{}.{}", quote_identifier(&r.schema_name)?, quote_identifier(&r.table_name)?))
}
fn build_count_reference_sql(r: &UserReference) -> Result<String, PgRwError> {
    Ok(format!("SELECT count(*)::bigint FROM {} WHERE {} = $1::text", build_qualified_table(r)?, quote_identifier(&r.column_name)?))
}
fn build_transfer_reference_sql(r: &UserReference) -> Result<String, PgRwError> {
    let col = quote_identifier(&r.column_name)?;
    Ok(format!("UPDATE {} SET {col} = $1::text WHERE {col} = $2::text", build_qualified_table(r)?))
}
fn build_dedupe_sql(r: &UserReference, p: &DedupePolicy, is_delete: bool) -> Result<(Option<String>, String), PgRwError> {
    let (table, user_col) = (build_qualified_table(r)?, quote_identifier(p.user_column)?);
    let mut parts = Vec::with_capacity(p.key_columns.len());
    for col in p.key_columns {
        let q = quote_identifier(col)?;
        parts.push(format!("source_row.{q} IS NOT DISTINCT FROM target_row.{q}"));
    }
    let predicate = parts.join(" AND ");
    let self_sql = match p.peer_user_column {
        Some(peer) => {
            let qp = quote_identifier(peer)?;
            Some(if is_delete {
                format!("DELETE FROM {table} WHERE {user_col} = $1::text AND {qp} = $2::text")
            } else {
                format!("SELECT count(*)::bigint FROM {table} AS source_row WHERE source_row.{user_col} = $1::text AND source_row.{qp} = $2::text")
            })
        }
        None => None,
    };
    let main_sql = if is_delete {
        format!("DELETE FROM {table} AS source_row WHERE source_row.{user_col} = $1::text AND EXISTS (SELECT 1 FROM {table} AS target_row WHERE target_row.{user_col} = $2::text AND {predicate})")
    } else {
        let peer_filter = match p.peer_user_column {
            Some(peer) => format!("AND source_row.{} IS DISTINCT FROM $2::text ", quote_identifier(peer)?),
            None => String::new(),
        };
        format!("SELECT count(*)::bigint FROM {table} AS source_row WHERE source_row.{user_col} = $1::text {peer_filter}AND EXISTS (SELECT 1 FROM {table} AS target_row WHERE target_row.{user_col} = $2::text AND {predicate})")
    };
    Ok((self_sql, main_sql))
}
fn find_provider_overlap(source_providers: &[String], target_providers: &[String]) -> Vec<String> {
    let target: BTreeSet<&str> = target_providers.iter().map(String::as_str).collect();
    source_providers.iter().filter(|p| target.contains(p.as_str())).cloned().collect::<BTreeSet<_>>().into_iter().collect()
}
fn assert_merge_participant(row: Option<&MergeUserRow>, kind: ParticipantKind) -> Result<&MergeUserRow, PgRwError> {
    let unavailable = if kind == ParticipantKind::Source { SOURCE_UNAVAILABLE_MSG } else { TARGET_UNAVAILABLE_MSG };
    let Some(user) = row.filter(|u| u.status == "active") else {
        return Err(conflict_err("ACCOUNT_MERGE_ACCOUNT_UNAVAILABLE", unavailable));
    };
    if user.role != MERGEABLE_ROLE { return Err(conflict_err("ACCOUNT_MERGE_PRIVILEGED_ACCOUNT", PRIVILEGED_ACCOUNT_MSG)); }
    Ok(user)
}
fn assert_source_can_be_merged(source: &MergeUserRow) -> Result<(), PgRwError> {
    if source.password_hash.as_deref().is_some_and(|s| !s.is_empty()) {
        return Err(conflict_err("SOURCE_CREDENTIAL_ACCOUNT", SOURCE_CREDENTIAL_ACCOUNT_MSG));
    }
    Ok(())
}
fn assert_no_provider_overlap(source_providers: &[String], target_providers: &[String]) -> Result<(), PgRwError> {
    let overlap = find_provider_overlap(source_providers, target_providers);
    if !overlap.is_empty() {
        return Err(conflict_err(
            "ACCOUNT_MERGE_PROVIDER_CONFLICT",
            format!("두 계정에 같은 로그인 제공자({})가 연결되어 있어요. 유지할 로그인을 정한 뒤 한쪽 연결을 먼저 해제해 주세요.", overlap.join(", ")),
        ));
    }
    Ok(())
}
fn profile_preview_json(u: &MergeUserRow) -> Value { json!({ "name": u.name, "image": u.image, "avatar": u.avatar, "bio": u.bio }) }
fn verification_token_identifiers(source_id: &str, target_id: &str) -> Vec<String> {
    vec![format!("verify-email:{source_id}"), format!("reset-password:{source_id}"), format!("verify-email:{target_id}"), format!("reset-password:{target_id}")]
}
fn decode_count(row: Option<tokio_postgres::Row>) -> Result<u64, PgRwError> {
    let count: i64 = match row { Some(r) => r.try_get(0).map_err(|e| map_pg_unavailable("auth.account_merge.count_decode", e))?, None => 0 };
    Ok(u64::try_from(count.max(0)).unwrap_or(0))
}
fn decode_user_row(row: &tokio_postgres::Row) -> Result<MergeUserRow, PgRwError> {
    let ctx = "auth.account_merge.decode_user";
    let creator_role_profile = match row.try_get::<_, Option<Value>>(6).map_err(|e| map_pg_unavailable(ctx, e))? {
        Some(v) if !v.is_null() => v,
        _ => crate::http_types::json_empty_object(),
    };
    Ok(MergeUserRow {
        id: row.try_get(0).map_err(|e| map_pg_unavailable(ctx, e))?,
        name: row.try_get(1).map_err(|e| map_pg_unavailable(ctx, e))?,
        email: row.try_get(2).map_err(|e| map_pg_unavailable(ctx, e))?,
        image: row.try_get(3).map_err(|e| map_pg_unavailable(ctx, e))?,
        avatar: row.try_get(4).map_err(|e| map_pg_unavailable(ctx, e))?,
        bio: row.try_get(5).map_err(|e| map_pg_unavailable(ctx, e))?,
        creator_role_profile,
        password_hash: row.try_get(7).map_err(|e| map_pg_unavailable(ctx, e))?,
        role: row.try_get(8).map_err(|e| map_pg_unavailable(ctx, e))?,
        status: row.try_get(9).map_err(|e| map_pg_unavailable(ctx, e))?,
    })
}

async fn load_user(client: &PgRwClient<'_>, user_id: &str, lock: bool) -> Result<Option<MergeUserRow>, PgRwError> {
    let sql = if lock { LOAD_USER_FOR_UPDATE_SQL } else { LOAD_USER_SQL };
    match client.query_opt(sql, &[&user_id]).await.map_err(|e| map_pg_unavailable("auth.account_merge.load_user", e))? {
        Some(row) => decode_user_row(&row).map(Some),
        None => Ok(None),
    }
}
async fn load_providers(client: &PgRwClient<'_>, user_id: &str) -> Result<Vec<String>, PgRwError> {
    let rows = client.query(LOAD_PROVIDERS_SQL, &[&user_id]).await.map_err(|e| map_pg_unavailable("auth.account_merge.load_providers", e))?;
    let mut out = Vec::with_capacity(rows.len());
    for row in rows { out.push(row.try_get::<_, String>(0).map_err(|e| map_pg_unavailable("auth.account_merge.decode_provider", e))?); }
    Ok(out)
}
async fn load_merge_grant(client: &PgRwClient<'_>, raw_code: &str, lock: bool) -> Result<Option<MergeGrantRow>, PgRwError> {
    if !is_account_merge_token(raw_code) { return Ok(None); }
    let token_hash = hash_merge_token(raw_code);
    let sql = if lock { LOAD_MERGE_GRANT_FOR_UPDATE_SQL } else { LOAD_MERGE_GRANT_SQL };
    let Some(row) = client.query_opt(sql, &[&token_hash]).await.map_err(|e| map_pg_unavailable("auth.account_merge.load_grant", e))? else { return Ok(None); };
    let ctx = "auth.account_merge.decode_grant";
    Ok(Some(MergeGrantRow {
        id: row.try_get(0).map_err(|e| map_pg_unavailable(ctx, e))?,
        source_user_id: row.try_get(1).map_err(|e| map_pg_unavailable(ctx, e))?,
        expires_at: row.try_get(2).map_err(|e| map_pg_unavailable(ctx, e))?,
    }))
}
async fn prepare_merge(client: &PgRwClient<'_>, target_user_id: &str, raw_code: &str, lock: bool) -> Result<PreparedMerge, PgRwError> {
    let grant = load_merge_grant(client, raw_code, lock).await?.ok_or_else(|| PgRwError::BadRequest(TOKEN_INVALID_MSG.to_string()))?;
    if grant.source_user_id == target_user_id { return Err(PgRwError::BadRequest(SAME_ACCOUNT_MSG.to_string())); }
    if lock {
        let ordered: Vec<String> = sorted_user_ids(&grant.source_user_id, target_user_id).into_iter().map(str::to_string).collect();
        client.query(LOCK_USERS_ORDERED_SQL, &[&ordered]).await.map_err(|e| map_pg_unavailable("auth.account_merge.lock_users", e))?;
    }
    let source_opt = load_user(client, &grant.source_user_id, false).await?;
    let target_opt = load_user(client, target_user_id, false).await?;
    let source = assert_merge_participant(source_opt.as_ref(), ParticipantKind::Source)?.clone();
    let target = assert_merge_participant(target_opt.as_ref(), ParticipantKind::Target)?.clone();
    assert_source_can_be_merged(&source)?;
    let source_providers = load_providers(client, &source.id).await?;
    let target_providers = load_providers(client, &target.id).await?;
    if source_providers.is_empty() { return Err(conflict_err("ACCOUNT_MERGE_SOURCE_NO_LOGIN", SOURCE_NO_LOGIN_MERGE_MSG)); }
    assert_no_provider_overlap(&source_providers, &target_providers)?;
    Ok(PreparedMerge { grant, source, target, source_providers, target_providers })
}
async fn discover_user_references(client: &PgRwClient<'_>) -> Result<Vec<UserReference>, PgRwError> {
    let rows = client.query(DISCOVER_USER_REFERENCES_SQL, &[]).await.map_err(|e| map_pg_unavailable("auth.account_merge.discover_refs", e))?;
    let ctx = "auth.account_merge.decode_ref";
    let mut out = Vec::new();
    for row in rows {
        let r = UserReference {
            schema_name: row.try_get(0).map_err(|e| map_pg_unavailable(ctx, e))?,
            table_name: row.try_get(1).map_err(|e| map_pg_unavailable(ctx, e))?,
            column_name: row.try_get(2).map_err(|e| map_pg_unavailable(ctx, e))?,
        };
        if should_transfer_user_reference(&r) { out.push(r); }
    }
    Ok(out)
}
async fn count_reference_rows(client: &PgRwClient<'_>, source_id: &str, r: &UserReference) -> Result<u64, PgRwError> {
    let sql = build_count_reference_sql(r)?;
    decode_count(client.query_opt(&sql, &[&source_id]).await.map_err(|e| map_pg_unavailable("auth.account_merge.count_ref", e))?)
}
async fn can_update_reference(client: &PgRwClient<'_>, r: &UserReference) -> Result<bool, PgRwError> {
    let row = client.query_opt(CAN_UPDATE_REFERENCE_SQL, &[&r.schema_name, &r.table_name, &r.column_name]).await.map_err(|e| map_pg_unavailable("auth.account_merge.check_priv", e))?;
    Ok(match row { Some(x) => x.try_get::<_, bool>(0).map_err(|e| map_pg_unavailable("auth.account_merge.priv_decode", e))?, None => false })
}
async fn assert_transfer_permissions(client: &PgRwClient<'_>, source_id: &str, refs: &[UserReference]) -> Result<(), PgRwError> {
    for r in refs {
        if count_reference_rows(client, source_id, r).await? == 0 { continue; }
        if !can_update_reference(client, r).await? { return Err(conflict_err("ACCOUNT_MERGE_MANUAL_REQUIRED", MANUAL_REQUIRED_MSG)); }
    }
    Ok(())
}
async fn count_transferable_records(client: &PgRwClient<'_>, source_id: &str, refs: &[UserReference]) -> Result<u64, PgRwError> {
    let mut total = 0_u64;
    for r in refs { total = total.saturating_add(count_reference_rows(client, source_id, r).await?); }
    Ok(total)
}
async fn count_deduplicated_records(client: &PgRwClient<'_>, source_id: &str, target_id: &str, refs: &[UserReference]) -> Result<u64, PgRwError> {
    let mut total = 0_u64;
    for r in refs {
        let Some(policy) = dedupe_policy_for_reference(r) else { continue };
        let (self_sql, dup_sql) = build_dedupe_sql(r, policy, false)?;
        if let Some(sql) = self_sql {
            total = total.saturating_add(decode_count(client.query_opt(&sql, &[&source_id, &target_id]).await.map_err(|e| map_pg_unavailable("auth.account_merge.count_self_dup", e))?)?);
        }
        total = total.saturating_add(decode_count(client.query_opt(&dup_sql, &[&source_id, &target_id]).await.map_err(|e| map_pg_unavailable("auth.account_merge.count_dup", e))?)?);
    }
    Ok(total)
}
async fn assert_studio_ai_merge_ready(client: &PgRwClient<'_>, source_id: &str, target_id: &str) -> Result<(), PgRwError> {
    let ordered = sorted_user_ids(source_id, target_id);
    for user_id in ordered {
        client.query(ADVISORY_LOCK_USER_SQL, &[&user_id, &AI_ADVISORY_LOCK_SEED]).await.map_err(|e| map_merge_tx_err("auth.account_merge.advisory_lock", e))?;
    }
    let ordered_vec: Vec<String> = ordered.into_iter().map(str::to_string).collect();
    let active = client.query(CHECK_ACTIVE_AI_LEASE_SQL, &[&ordered_vec]).await.map_err(|e| map_merge_tx_err("auth.account_merge.check_ai_lease", e))?;
    if !active.is_empty() { return Err(conflict_err("ACCOUNT_MERGE_AI_REQUEST_IN_FLIGHT", AI_REQUEST_IN_FLIGHT_MSG)); }
    Ok(())
}
async fn consolidate_studio_ai_usage_state(client: &PgRwClient<'_>, source_id: &str, target_id: &str) -> Result<u64, PgRwError> {
    let mut consolidated = 0_u64;
    if client.execute(UPSERT_AI_GATE_SQL, &[&target_id, &source_id]).await.map_err(|e| map_merge_tx_err("auth.account_merge.upsert_ai_gate", e))? > 0 {
        client.execute(DELETE_SOURCE_AI_GATE_SQL, &[&source_id]).await.map_err(|e| map_merge_tx_err("auth.account_merge.delete_ai_gate", e))?;
        consolidated = consolidated.saturating_add(1);
    }
    let daily_rows = client.execute(UPSERT_AI_DAILY_QUOTA_SQL, &[&target_id, &source_id]).await.map_err(|e| map_merge_tx_err("auth.account_merge.upsert_ai_quota", e))?;
    if daily_rows > 0 {
        client.execute(DELETE_SOURCE_AI_DAILY_QUOTA_SQL, &[&source_id]).await.map_err(|e| map_merge_tx_err("auth.account_merge.delete_ai_quota", e))?;
        consolidated = consolidated.saturating_add(daily_rows);
    }
    Ok(consolidated)
}
async fn transfer_references(client: &PgRwClient<'_>, source_id: &str, target_id: &str, refs: &[UserReference]) -> Result<(u64, u64), PgRwError> {
    let (mut transferred, mut deduplicated) = (0_u64, 0_u64);
    for r in refs {
        if count_reference_rows(client, source_id, r).await? == 0 { continue; }
        if let Some(policy) = dedupe_policy_for_reference(r) {
            let (self_sql, dup_sql) = build_dedupe_sql(r, policy, true)?;
            if let Some(sql) = self_sql {
                deduplicated = deduplicated.saturating_add(client.execute(&sql, &[&source_id, &target_id]).await.map_err(|e| map_merge_tx_err("auth.account_merge.delete_self_dup", e))?);
            }
            deduplicated = deduplicated.saturating_add(client.execute(&dup_sql, &[&source_id, &target_id]).await.map_err(|e| map_merge_tx_err("auth.account_merge.delete_dup", e))?);
        }
        let update_sql = build_transfer_reference_sql(r)?;
        transferred = transferred.saturating_add(client.execute(&update_sql, &[&target_id, &source_id]).await.map_err(|e| map_merge_tx_err("auth.account_merge.transfer_ref", e))?);
    }
    Ok((transferred, deduplicated))
}

pub fn issue_merge_code(pool: &PgRwPool, source_user_id: &str) -> Result<MergeCodeOutcome, PgRwError> {
    let code = generate_merge_code()?;
    let (token_hash, merge_id, source_uid) = (hash_merge_token(&code), random_uuid_v4(), source_user_id.to_string());
    let expires_at = pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let source_opt = load_user(&client, &source_uid, true).await?;
            let source = assert_merge_participant(source_opt.as_ref(), ParticipantKind::Source)?.clone();
            assert_source_can_be_merged(&source)?;
            let providers = load_providers(&client, &source.id).await?;
            if providers.is_empty() { return Err(conflict_err("ACCOUNT_MERGE_SOURCE_NO_LOGIN", SOURCE_NO_LOGIN_ISSUE_MSG)); }
            client.execute(CANCEL_PRIOR_MERGE_CODES_SQL, &[&source.id]).await.map_err(|e| map_pg_unavailable("auth.account_merge.cancel_prior", e))?;
            let summary = json!({ "sourceProviders": providers });
            let row = client.query_opt(INSERT_MERGE_CODE_SQL, &[&merge_id, &source.id, &token_hash, &MERGE_TOKEN_TTL_SECS, &summary]).await
                .map_err(|e| map_pg_unavailable("auth.account_merge.insert_code", e))?
                .ok_or_else(|| PgRwError::Unavailable("account merge code insert failed".to_string()))?;
            row.try_get::<_, String>(0).map_err(|e| map_pg_unavailable("auth.account_merge.decode_expiry", e))
        })
    })?;
    Ok(MergeCodeOutcome { code, expires_at })
}

pub fn preview_account_merge(pool: &PgRwPool, target_user_id: &str, raw_code: &str) -> Result<MergePreviewOutcome, PgRwError> {
    let (target_uid, code_owned) = (target_user_id.to_string(), raw_code.to_string());
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let prepared = prepare_merge(&client, &target_uid, &code_owned, false).await?;
            let refs = discover_user_references(&client).await?;
            assert_transfer_permissions(&client, &prepared.source.id, &refs).await?;
            let affected_record_count = count_transferable_records(&client, &prepared.source.id, &refs).await?;
            let deduplicated_record_count = count_deduplicated_records(&client, &prepared.source.id, &prepared.target.id, &refs).await?;
            let source_email = mask_account_merge_email(prepared.source.email.as_deref());
            let target_email = mask_account_merge_email(prepared.target.email.as_deref());
            let summary = json!({
                "source": { "id": prepared.source.id, "name": prepared.source.name, "email": source_email, "providers": prepared.source_providers, "profile": profile_preview_json(&prepared.source) },
                "target": { "id": prepared.target.id, "name": prepared.target.name, "email": target_email, "providers": prepared.target_providers, "profile": profile_preview_json(&prepared.target) },
                "affectedRecordCount": affected_record_count, "deduplicatedRecordCount": deduplicated_record_count,
                "expiresAt": prepared.grant.expires_at, "warnings": MERGE_PREVIEW_WARNINGS,
            });
            Ok(MergePreviewOutcome {
                source_user_id: prepared.source.id, target_user_id: prepared.target.id,
                source_email, target_email, source_providers: prepared.source_providers,
                target_providers: prepared.target_providers, summary,
            })
        })
    })
}

pub fn confirm_account_merge(pool: &PgRwPool, target_user_id: &str, raw_code: &str, profile_preference: &str) -> Result<MergeConfirmOutcome, PgRwError> {
    let (target_uid, code_owned, pref) = (target_user_id.to_string(), raw_code.to_string(), normalize_profile_preference(profile_preference));
    let merged_at_ms = unix_timestamp_ms();
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let prepared = prepare_merge(&client, &target_uid, &code_owned, true).await?;
            let refs = discover_user_references(&client).await?;
            assert_transfer_permissions(&client, &prepared.source.id, &refs).await?;
            assert_studio_ai_merge_ready(&client, &prepared.source.id, &prepared.target.id).await?;
            let consolidated_quota_record_count = consolidate_studio_ai_usage_state(&client, &prepared.source.id, &prepared.target.id).await?;
            let (mut transferred_record_count, deduplicated_record_count) = transfer_references(&client, &prepared.source.id, &prepared.target.id, &refs).await?;
            let moved_accounts = client.execute(TRANSFER_ACCOUNTS_SQL, &[&prepared.target.id, &prepared.source.id]).await
                .map_err(|e| map_merge_tx_err("auth.account_merge.transfer_accounts", e))?;
            transferred_record_count = transferred_record_count.saturating_add(moved_accounts);

            let user_ids = vec![prepared.source.id.clone(), prepared.target.id.clone()];
            client.execute(DELETE_SESSIONS_SQL, &[&user_ids]).await.map_err(|e| map_pg_unavailable("auth.account_merge.delete_sessions", e))?;
            let token_ids = verification_token_identifiers(&prepared.source.id, &prepared.target.id);
            client.execute(DELETE_VERIFICATION_TOKENS_SQL, &[&token_ids]).await.map_err(|e| map_pg_unavailable("auth.account_merge.delete_tokens", e))?;

            let target_row = if pref == "source" {
                client.query_opt(UPDATE_TARGET_PROFILE_FROM_SOURCE_SQL, &[&prepared.target.id, &prepared.source.name, &prepared.source.image, &prepared.source.avatar, &prepared.source.bio, &prepared.source.creator_role_profile]).await
            } else {
                client.query_opt(UPDATE_TARGET_BUMP_SESSION_SQL, &[&prepared.target.id]).await
            }.map_err(|e| map_pg_unavailable("auth.account_merge.update_target", e))?
                .ok_or_else(|| PgRwError::Unavailable("account merge session version update failed".to_string()))?;
            let merged_email = format_merged_email(&prepared.source.id, merged_at_ms);
            let source_row = client.query_opt(MARK_SOURCE_MERGED_SQL, &[&prepared.target.id, &merged_email, &prepared.source.id]).await
                .map_err(|e| map_pg_unavailable("auth.account_merge.mark_source_merged", e))?
                .ok_or_else(|| PgRwError::Unavailable("account merge session version update failed".to_string()))?;
            let target_session_version = normalize_session_version(target_row.try_get::<_, i32>(0).map_err(|e| map_pg_unavailable("auth.account_merge.decode_sv", e))?);
            let source_session_version = normalize_session_version(source_row.try_get::<_, i32>(0).map_err(|e| map_pg_unavailable("auth.account_merge.decode_sv", e))?);

            let mut providers = prepared.target_providers;
            providers.extend(prepared.source_providers);
            providers.sort();
            let grant_summary = json!({
                "transferredRecordCount": transferred_record_count, "deduplicatedRecordCount": deduplicated_record_count,
                "consolidatedQuotaRecordCount": consolidated_quota_record_count, "profilePreference": pref, "providers": providers,
            });
            let completed = client.execute(COMPLETE_MERGE_GRANT_SQL, &[&prepared.target.id, &grant_summary, &prepared.grant.id]).await
                .map_err(|e| map_pg_unavailable("auth.account_merge.complete_grant", e))?;
            if completed != 1 { return Err(PgRwError::BadRequest(TOKEN_INVALID_MSG.to_string())); }

            let summary = json!({
                "sourceUserId": prepared.source.id, "targetUserId": prepared.target.id,
                "sourceSessionVersion": source_session_version, "targetSessionVersion": target_session_version,
                "transferredRecordCount": transferred_record_count, "deduplicatedRecordCount": deduplicated_record_count,
                "consolidatedQuotaRecordCount": consolidated_quota_record_count, "profilePreference": pref, "providers": providers,
            });
            Ok(MergeConfirmOutcome { target_user_id: prepared.target.id, target_session_version, summary })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_STATIC_SQL: &[&str] = &[
        LOAD_USER_SQL, LOAD_USER_FOR_UPDATE_SQL, LOCK_USERS_ORDERED_SQL, LOAD_PROVIDERS_SQL,
        LOAD_MERGE_GRANT_SQL, LOAD_MERGE_GRANT_FOR_UPDATE_SQL, CANCEL_PRIOR_MERGE_CODES_SQL,
        INSERT_MERGE_CODE_SQL, DISCOVER_USER_REFERENCES_SQL, CAN_UPDATE_REFERENCE_SQL,
        ADVISORY_LOCK_USER_SQL, CHECK_ACTIVE_AI_LEASE_SQL, UPSERT_AI_GATE_SQL,
        DELETE_SOURCE_AI_GATE_SQL, UPSERT_AI_DAILY_QUOTA_SQL, DELETE_SOURCE_AI_DAILY_QUOTA_SQL,
        TRANSFER_ACCOUNTS_SQL, DELETE_SESSIONS_SQL, DELETE_VERIFICATION_TOKENS_SQL,
        UPDATE_TARGET_PROFILE_FROM_SOURCE_SQL, UPDATE_TARGET_BUMP_SESSION_SQL,
        MARK_SOURCE_MERGED_SQL, COMPLETE_MERGE_GRANT_SQL,
    ];

    fn assert_no_runtime_ddl(sql: &str) {
        let upper = sql.to_ascii_uppercase();
        for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
            assert!(!upper.contains(kw), "unexpected DDL {kw} in: {sql}");
        }
    }

    #[test]
    fn sql_constants_and_dynamic_builders_forbid_runtime_ddl() {
        for sql in ALL_STATIC_SQL { assert_no_runtime_ddl(sql); }
        assert_eq!((MERGE_TOKEN_TTL_SECS, AI_ADVISORY_LOCK_SEED), (600.0, 761_903_441));
        assert!(INSERT_MERGE_CODE_SQL.contains("make_interval(secs => $4::double precision)"));
        assert!(INSERT_MERGE_CODE_SQL.contains("(now() AT TIME ZONE 'UTC')"));
        assert!(LOAD_MERGE_GRANT_FOR_UPDATE_SQL.contains("FOR UPDATE") && LOAD_USER_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(CHECK_ACTIVE_AI_LEASE_SQL.contains("clock_timestamp()") && CHECK_ACTIVE_AI_LEASE_SQL.contains("FOR UPDATE"));
        assert!(UPSERT_AI_GATE_SQL.contains("LIMIT 10000"));
        assert!(MARK_SOURCE_MERGED_SQL.contains("status = 'merged'") && MARK_SOURCE_MERGED_SQL.contains("role = 'user'"));
        assert!(COMPLETE_MERGE_GRANT_SQL.contains("status = 'completed'") && COMPLETE_MERGE_GRANT_SQL.contains("status = 'issued'"));

        let follow = UserReference { schema_name: "public".into(), table_name: "creator_follow".into(), column_name: "followerId".into() };
        let p = dedupe_policy_for_reference(&follow).unwrap();
        let (sd, dd) = build_dedupe_sql(&follow, p, true).unwrap();
        let (sc, dc) = build_dedupe_sql(&follow, p, false).unwrap();
        for sql in [sd.unwrap(), dd, sc.unwrap(), dc, build_transfer_reference_sql(&follow).unwrap(), build_count_reference_sql(&follow).unwrap()] {
            assert_no_runtime_ddl(&sql);
        }
        let bad = UserReference { schema_name: "public".into(), table_name: "x\"; DROP TABLE y; --".into(), column_name: "userId".into() };
        assert!(build_transfer_reference_sql(&bad).is_err());
    }

    #[test]
    fn tokens_locks_email_format_and_helpers_match_nestjs() {
        let generated = generate_merge_code().unwrap();
        assert_eq!(generated.len(), 43);
        assert!(is_account_merge_token(&generated));
        let (s42, s44, eq, plus, sp) = ("A".repeat(42), "A".repeat(44), format!("{}=", "A".repeat(42)), format!("{}+", "A".repeat(42)), format!("{} ", "A".repeat(42)));
        for invalid in ["too-short", s42.as_str(), s44.as_str(), eq.as_str(), plus.as_str(), sp.as_str()] {
            assert!(!is_account_merge_token(invalid), "{invalid}");
        }
        assert_eq!(hash_merge_token(&"A".repeat(43)), "sha256:0f007385b6f9d4b7eeb2748605afe1a984a0a3bfa3f014d09e2a784ce9e5cd1a");
        assert_eq!((sorted_user_ids("u_z", "u_a"), sorted_user_ids("u_a", "u_z"), sorted_user_ids("u_1", "u_1")), (["u_a", "u_z"], ["u_a", "u_z"], ["u_1", "u_1"]));
        assert_eq!(format_merged_email("src-42", 1_735_295_000_123), "merged+src-42.1735295000123@merged.local");
        assert_eq!(format_merged_email(&"x".repeat(300), 1).len(), 240);
        assert_eq!(mask_account_merge_email(Some("creator@toonstudio.cloud")).as_deref(), Some("cr*****@toonstudio.cloud"));
        assert_eq!(mask_account_merge_email(Some("a@b.kr")).as_deref(), Some("a***@b.kr"));
        assert_eq!(mask_account_merge_email(Some("@b.kr")).as_deref(), Some("***"));
        assert_eq!(mask_account_merge_email(None), None);
        assert_eq!((normalize_profile_preference("source"), normalize_profile_preference("target"), normalize_profile_preference("x")), ("source", "target", "target"));
        assert_eq!(find_provider_overlap(&["kakao".into(), "google".into()], &["google".into(), "naver".into()]), vec!["google"]);
        assert_eq!(verification_token_identifiers("s1", "t1"), vec!["verify-email:s1", "reset-password:s1", "verify-email:t1", "reset-password:t1"]);
    }

    #[test]
    fn policy_skip_dedupe_and_identifier_guards_match_nestjs() {
        assert_eq!((AUTH_RELATIONS, AUDIT_REFERENCE_COLUMNS.len(), ACCOUNT_MERGE_DEDUPE_POLICIES.len()), (["account", "account_merge", "session"], 13, 12));
        for t in ["account", "account_merge", "session", "audit", "user_audit_log", "foo_event", "moderation_case", "abuse_report", "payment_receipt", "c2pa_evidence"] {
            assert!(!should_transfer_user_reference(&UserReference { schema_name: "public".into(), table_name: t.into(), column_name: "userId".into() }), "{t}");
        }
        for c in AUDIT_REFERENCE_COLUMNS {
            assert!(!should_transfer_user_reference(&UserReference { schema_name: "public".into(), table_name: "project".into(), column_name: c.into() }), "{c}");
        }
        assert!(!should_transfer_user_reference(&UserReference { schema_name: "auth".into(), table_name: "project".into(), column_name: "userId".into() }));
        for t in ["project", "catalog", "blog_post", "login_attempt", "reported_item"] {
            assert!(should_transfer_user_reference(&UserReference { schema_name: "public".into(), table_name: t.into(), column_name: "userId".into() }), "{t}");
        }
        let expected = [
            ("subscription", "userId", "titleId", None), ("review_like", "userId", "reviewId", None),
            ("creator_collab_bookmark", "userId", "postId", None), ("creator_promotion_comment_like", "userId", "commentId", None),
            ("creator_promotion_bookmark", "userId", "postId", None), ("creator_work_like", "userId", "workId", None),
            ("creator_work_bookmark", "userId", "workId", None), ("creator_work_comment_like", "userId", "commentId", None),
            ("creator_follow", "followerId", "creatorId", Some("creatorId")), ("creator_follow", "creatorId", "followerId", Some("followerId")),
            ("member_message_block", "blockerId", "blockedUserId", Some("blockedUserId")), ("member_message_block", "blockedUserId", "blockerId", Some("blockerId")),
        ];
        for (t, u, k, peer) in expected {
            let p = dedupe_policy_for_reference(&UserReference { schema_name: "public".into(), table_name: t.into(), column_name: u.into() }).unwrap();
            assert_eq!((p.key_columns, p.peer_user_column), (&[k][..], peer));
        }
        assert!(dedupe_policy_for_reference(&UserReference { schema_name: "other".into(), table_name: "subscription".into(), column_name: "userId".into() }).is_none());
        assert!(is_safe_pg_identifier("creator_follow") && is_safe_pg_identifier("userId") && is_safe_pg_identifier("_tmp1"));
        for bad in ["", "1abc", "a-b", "a$b", "a\"b", "a;b", "a b"] { assert!(!is_safe_pg_identifier(bad), "{bad}"); }
        assert!(!is_safe_pg_identifier(&"a".repeat(64)));

        let base_source = |password_hash: Option<&str>| MergeUserRow {
            id: "s1".into(), name: None, email: None, image: None, avatar: None, bio: None,
            creator_role_profile: json!({}), password_hash: password_hash.map(str::to_string),
            role: "user".into(), status: "active".into(),
        };
        assert!(assert_source_can_be_merged(&base_source(None)).is_ok());
        assert!(assert_source_can_be_merged(&base_source(Some(""))).is_ok());
        assert!(matches!(
            assert_source_can_be_merged(&base_source(Some("v2:hash"))),
            Err(PgRwError::Conflict { code: Some(ref c), .. }) if c == "SOURCE_CREDENTIAL_ACCOUNT"
        ));
    }
}
