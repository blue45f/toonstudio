#![forbid(unsafe_code)]
//! 창작자 경력 상대방 확인(`creator_career_confirmation_request`,
//! `creator_career_confirmation_event`, `creator_career_confirmation_receipt`)
//! PostgreSQL 17 직접 읽기/쓰기 쿼리 (`0080_creator_career_confirmation.sql` 기준, 자동 DDL 없음).
//!
//! 잠금 순서(부모 -> 자식 엄수):
//! `active(actor)` -> `career-confirmation-receipt:{actor}:{mutationId}` ->
//! (요청 생성 시 `career-confirmation-budget:{sorted id}`) -> `active(sorted [actor, target])` ->
//! `hashtextextended('career-confirmation-pair:' || least || ':' || greatest, 0)` ->
//! `creator_hiring_career FOR UPDATE` -> `creator_hiring_team FOR SHARE` ->
//! `creator_hiring_team_member FOR SHARE ORDER BY user_id` -> `creator_career_confirmation_request FOR UPDATE`.

use std::collections::{BTreeMap, HashSet};

use serde_json::{json, Map, Value};
use tokio_postgres::Row;

use crate::crypto::{random_uuid_v4, sha256_hex};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const CONSENT_LITERAL: &str = "exact-version-2026-09-20";
pub const CONFIRMATION_TIER: &str = "counterparty-confirmed";
pub const CAREER_CONFIRMATION_UNAVAILABLE_CODE: &str = "career-confirmation-unavailable";
pub const CAREER_CONFIRMATION_UNAVAILABLE_MSG: &str =
    "상대방 확인 저장소를 사용할 수 없어요. 기존 경력·이력서 기능은 계속 이용할 수 있어요.";

pub const DAILY_REQUESTER_LIMIT: i32 = 20;
pub const DAILY_RECIPIENT_LIMIT: i32 = 50;
pub const TOTAL_REQUESTER_LIMIT: i32 = 2_000;
pub const MAX_COLLAB_PAGE_SIZE: usize = 50;
pub const MAX_REQUEST_PAGE_SIZE: usize = 30;
pub const MAX_PUBLIC_BATCH: usize = 50;
pub const MAX_REVISION: i32 = 2_147_483_646;
const MAX_REVISION_U64: u64 = 2_147_483_646;

pub const ERR_CODE_SOURCE_INVALID: &str = "career_confirmation_source_invalid";
pub const ERR_CODE_VERSION_CHANGED: &str = "career_confirmation_version_changed";
pub const ERR_CODE_MUTATION_REUSED: &str = "confirmation_mutation_reused";
pub const ERR_CODE_PREVIEW_STALE: &str = "confirmation_preview_stale";
pub const ERR_CODE_ACTIVE_EXISTS: &str = "confirmation_active_exists";
pub const ERR_CODE_SOURCE_CHANGED: &str = "confirmation_source_changed";
pub const ERR_CODE_REVISION_CHANGED: &str = "confirmation_revision_changed";
pub const ERR_CODE_ALREADY_CLOSED: &str = "confirmation_already_closed";
pub const ERR_CODE_NOT_PENDING: &str = "confirmation_not_pending";
pub const ERR_CODE_RESOURCE_IN_USE: &str = "RESOURCE_IN_USE";
pub const ERR_CODE_DUPLICATE_CONFLICT: &str = "DUPLICATE_CONFLICT";
pub const ERR_CODE_CONSTRAINT_VIOLATION: &str = "CONSTRAINT_VIOLATION";
pub const ERR_CODE_CONCURRENT_MODIFICATION: &str = "CONCURRENT_MODIFICATION";

const BAD_INPUT_MSG: &str = "입력 항목의 형식과 길이를 확인해 주세요.";
const UNAUTHORIZED_USER_MSG: &str = "사용 가능한 계정으로 로그인해 주세요.";
const SELF_CONFIRM_MSG: &str = "자신에게 확인을 요청할 수 없어요.";
const SAME_TEAM_REQUIRED_MSG: &str = "현재 같은 팀에 참여 중인 구성원만 선택할 수 있어요.";
const BLOCKED_MSG: &str = "차단된 관계에는 확인을 요청하거나 수락할 수 없어요.";
const SOURCE_INVALID_MSG: &str = "공유 권리가 있는 내 현재 경력을 선택해 주세요.";
const VERSION_CHANGED_MSG: &str = "경력이 변경되었어요. 현재 버전을 다시 확인해 주세요.";
const MUTATION_REUSED_MSG: &str = "같은 요청 번호에 다른 내용이 사용되었어요.";
const PREVIEW_STALE_MSG: &str = "공유 내용이나 팀 관계가 바뀌었어요. 미리보기를 다시 확인해 주세요.";
const ACTIVE_EXISTS_MSG: &str = "이 버전에는 유효한 요청이나 확인이 이미 있어요.";
const REQUEST_NOT_FOUND_MSG: &str = "내 확인 요청을 찾을 수 없어요.";
const TARGET_ONLY_RESPOND_MSG: &str = "요청받은 상대방만 확인하거나 거절할 수 있어요.";
const SOURCE_CHANGED_MSG: &str = "요청 이후 내용이나 팀 관계가 변경되었어요.";
const REVISION_CHANGED_MSG: &str = "요청 상태가 바뀌었어요. 새로 불러와 주세요.";
const ALREADY_CLOSED_MSG: &str = "이미 종료된 요청이에요.";
const NOT_PENDING_MSG: &str = "대기 중인 요청에만 응답할 수 있어요.";
const RATE_LIMITED_MSG: &str = "확인 요청 보관·일일 한도에 도달했어요. 요청자는 하루 20건, 수신자는 하루 50건까지 받을 수 있어요.";

macro_rules! live_predicate {
    () => {
        r#"r.snapshot IS NOT NULL AND r.redacted_at IS NULL AND EXISTS (SELECT 1 FROM creator_hiring_career c JOIN creator_hiring_career_version v ON v.career_id = c.id AND v.revision = c.revision WHERE c.id = r.career_id AND c.user_id = r.requester_id AND v.id = r.version_id AND c.revision = r.version_revision AND c.rights IN ('owned', 'authorized')) AND EXISTS (SELECT 1 FROM "user" u WHERE u.id = r.requester_id AND u.status = 'active') AND EXISTS (SELECT 1 FROM "user" u WHERE u.id = r.target_id AND u.status = 'active') AND EXISTS (SELECT 1 FROM creator_hiring_team_member m WHERE m.team_id = r.team_id AND m.user_id = r.requester_id AND m.status = 'active' AND m.invite_revision = r.requester_membership_revision) AND EXISTS (SELECT 1 FROM creator_hiring_team_member m WHERE m.team_id = r.team_id AND m.user_id = r.target_id AND m.status = 'active' AND m.invite_revision = r.target_membership_revision) AND NOT EXISTS (SELECT 1 FROM member_message_block b WHERE (b."blockerId" = r.requester_id AND b."blockedUserId" = r.target_id) OR (b."blockerId" = r.target_id AND b."blockedUserId" = r.requester_id))"#
    };
}

const SET_LOCK_TIMEOUT_SQL: &str = "SET LOCAL lock_timeout = '3s'";
const REQUIRE_HIRING_READY_SQL: &str = "SELECT creator_hiring_require_ready()";
const REQUIRE_CONFIRMATION_READY_SQL: &str = "SELECT creator_career_confirmation_require_ready()";
const LOCK_ACTIVE_USER_SQL: &str = r#"SELECT id FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const LOCK_RECEIPT_ADVISORY_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('career-confirmation-receipt:' || $1::text || ':' || $2::text, 0))"#;
const LOCK_BUDGET_ADVISORY_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('career-confirmation-budget:' || $1::text, 0))"#;
const LOCK_PAIR_ADVISORY_SQL: &str = r#"SELECT pg_advisory_xact_lock(hashtextextended('career-confirmation-pair:' || least($1::text, $2::text) || ':' || greatest($1::text, $2::text), 0))"#;
const CHECK_BLOCK_PAIR_SQL: &str = r#"SELECT 1 FROM member_message_block WHERE ("blockerId" = $1::text AND "blockedUserId" = $2::text) OR ("blockerId" = $2::text AND "blockedUserId" = $1::text) LIMIT 1"#;
const CHECK_TEAM_ROUTING_SQL: &str = r#"SELECT 1 FROM creator_hiring_team_member own JOIN creator_hiring_team_member target ON target.team_id = own.team_id AND target.user_id = $3::text AND target.status = 'active' JOIN "user" u ON u.id = target.user_id AND u.status = 'active' WHERE own.team_id = $1::text AND own.user_id = $2::text AND own.status = 'active' LIMIT 1"#;
const LOCK_CAREER_FOR_UPDATE_SQL: &str = r#"SELECT revision FROM creator_hiring_career WHERE id = $1::text AND user_id = $2::text AND rights IN ('owned', 'authorized') FOR UPDATE"#;
const SELECT_CAREER_VERSION_SQL: &str = r#"SELECT content FROM creator_hiring_career_version WHERE id = $1::text AND career_id = $2::text AND revision = $3::int4 LIMIT 1"#;
const LOCK_TEAM_FOR_SHARE_SQL: &str = r#"SELECT id FROM creator_hiring_team WHERE id = $1::text FOR SHARE"#;
const LOCK_TEAM_MEMBERS_FOR_SHARE_SQL: &str = r#"SELECT m.user_id, m.invite_revision, u.name FROM creator_hiring_team_member m JOIN "user" u ON u.id = m.user_id WHERE m.team_id = $1::text AND m.user_id = ANY($2::text[]) AND m.status = 'active' ORDER BY m.user_id FOR SHARE OF m"#;
const LIST_COLLABORATORS_SQL: &str = r#"SELECT t.id AS team_id, t.name AS team_name, m.user_id, u.name FROM creator_hiring_team_member own JOIN creator_hiring_team t ON t.id = own.team_id JOIN creator_hiring_team_member m ON m.team_id = t.id AND m.user_id <> own.user_id AND m.status = 'active' JOIN "user" u ON u.id = m.user_id AND u.status = 'active' WHERE own.user_id = $1::text AND own.status = 'active' AND ($2::text IS NULL OR (t.id || ':' || m.user_id) > $2::text) AND NOT EXISTS (SELECT 1 FROM member_message_block b WHERE (b."blockerId" = $1::text AND b."blockedUserId" = m.user_id) OR (b."blockerId" = m.user_id AND b."blockedUserId" = $1::text)) ORDER BY (t.id || ':' || m.user_id) LIMIT 51"#;
const SELECT_RECEIPT_SQL: &str = r#"SELECT request_digest, result FROM creator_career_confirmation_receipt WHERE actor_id = $1::text AND mutation_id = $2::text::uuid"#;
const INSERT_RECEIPT_SQL: &str = r#"INSERT INTO creator_career_confirmation_receipt(actor_id, mutation_id, request_digest, result) VALUES ($1::text, $2::text::uuid, $3::text, $4::text::jsonb)"#;
const COUNT_DAILY_AND_TOTAL_SQL: &str = r#"SELECT count(*) FILTER (WHERE requester_id = $1::text AND created_at >= date_trunc('day', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')::int4 AS sent, count(*) FILTER (WHERE target_id = $2::text AND created_at >= date_trunc('day', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')::int4 AS received, count(*) FILTER (WHERE requester_id = $1::text)::int4 AS total FROM creator_career_confirmation_request WHERE requester_id = $1::text OR target_id = $2::text"#;
const EXPIRE_STALE_ACTIVE_SQL: &str = r#"WITH changed AS (UPDATE creator_career_confirmation_request SET state = 'expired', revision = revision + 1 WHERE version_id = $1::text AND target_id = $2::text AND state IN ('requested', 'confirmed') AND expires_at <= clock_timestamp() RETURNING id, revision) INSERT INTO creator_career_confirmation_event(request_id, action, revision) SELECT id, 'expired', revision FROM changed"#;
const CHECK_ACTIVE_EXISTS_SQL: &str = r#"SELECT 1 FROM creator_career_confirmation_request WHERE version_id = $1::text AND target_id = $2::text AND state IN ('requested', 'confirmed') LIMIT 1"#;
const INSERT_REQUEST_SQL: &str = r#"INSERT INTO creator_career_confirmation_request(id, requester_id, target_id, career_id, version_id, version_revision, team_id, requester_membership_revision, target_membership_revision, snapshot, source_digest, consent) VALUES ($1::text::uuid, $2::text, $3::text, $4::text, $5::text, $6::int4, $7::text, $8::int4, $9::int4, $10::text::jsonb, $11::text, $12::text)"#;
const INSERT_EVENT_WITH_ACTOR_SQL: &str = r#"INSERT INTO creator_career_confirmation_event(request_id, actor_id, action, revision) VALUES ($1::text::uuid, $2::text, $3::text, $4::int4)"#;
const SELECT_REQUEST_ROUTE_SQL: &str = r#"SELECT requester_id, target_id, career_id, version_id, team_id, requester_membership_revision, target_membership_revision, source_digest FROM creator_career_confirmation_request WHERE id = $1::text::uuid AND (requester_id = $2::text OR target_id = $2::text) LIMIT 1"#;
const LOCK_REQUEST_FOR_UPDATE_SQL: &str = r#"SELECT state, revision FROM creator_career_confirmation_request WHERE id = $1::text::uuid FOR UPDATE"#;
const APPLY_ACTION_UPDATE_SQL: &str = r#"WITH clk AS (SELECT clock_timestamp() AS now) UPDATE creator_career_confirmation_request r SET state = CASE WHEN r.expires_at <= clk.now THEN 'expired' ELSE $2::text END, revision = r.revision + 1, confirmed_at = CASE WHEN r.expires_at > clk.now AND $2::text = 'confirmed' THEN clk.now ELSE r.confirmed_at END FROM clk WHERE r.id = $1::text::uuid RETURNING r.state, r.revision"#;
const LIST_SENT_REQUESTS_SQL: &str = concat!(
    r#"SELECT r.id::text, r.requester_id, r.target_id, r.career_id, r.version_id, r.version_revision, r.snapshot, r.source_digest, r.state, r.revision, to_char((r.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((r.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN r.confirmed_at IS NULL THEN NULL ELSE to_char((r.confirmed_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, r.redaction_reason, ("#,
    live_predicate!(),
    r#") AS live, (r.expires_at <= clock_timestamp()) AS expired, u.name AS counterpart_name FROM creator_career_confirmation_request r LEFT JOIN "user" u ON u.id = CASE WHEN r.requester_id = $1::text THEN r.target_id ELSE r.requester_id END AND u.status = 'active' WHERE r.requester_id = $1::text AND ($2::text IS NULL OR r.id < $2::text::uuid) ORDER BY r.id DESC LIMIT 31"#,
);
const LIST_RECEIVED_REQUESTS_SQL: &str = concat!(
    r#"SELECT r.id::text, r.requester_id, r.target_id, r.career_id, r.version_id, r.version_revision, r.snapshot, r.source_digest, r.state, r.revision, to_char((r.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((r.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), CASE WHEN r.confirmed_at IS NULL THEN NULL ELSE to_char((r.confirmed_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, r.redaction_reason, ("#,
    live_predicate!(),
    r#") AS live, (r.expires_at <= clock_timestamp()) AS expired, u.name AS counterpart_name FROM creator_career_confirmation_request r LEFT JOIN "user" u ON u.id = CASE WHEN r.requester_id = $1::text THEN r.target_id ELSE r.requester_id END AND u.status = 'active' WHERE r.target_id = $1::text AND ($2::text IS NULL OR r.id < $2::text::uuid) ORDER BY r.id DESC LIMIT 31"#,
);
const LIST_PUBLIC_SUMMARIES_SQL: &str = concat!(
    r#"SELECT DISTINCT ON (r.career_id) r.career_id, r.snapshot, to_char((r.confirmed_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((r.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_career_confirmation_request r JOIN creator_hiring_career public_career ON public_career.id = r.career_id AND public_career.visibility = 'public' AND public_career.rights IN ('owned', 'authorized') WHERE r.career_id = ANY($1::text[]) AND r.state = 'confirmed' AND r.confirmed_at IS NOT NULL AND r.expires_at > clock_timestamp() AND ("#,
    live_predicate!(),
    r#") ORDER BY r.career_id, r.confirmed_at DESC, r.id LIMIT 50"#,
);

struct Selection { career_id: String, version_id: String, team_id: String, target_account_id: String }
struct ResolvedSource { selection: Selection, snapshot: Value, source_digest: String, version_revision: i32, requester_membership_revision: i32, target_membership_revision: i32, target_name: String }
struct RequestCommand { selection: Selection, source_digest: String, requester_membership_revision: i32, target_membership_revision: i32, mutation_id: String, command_digest: String }
struct ActionCommand { action: String, expected_revision: i32, mutation_id: String, command_digest: String }
struct RequestRoute { requester_id: String, target_id: String, career_id: String, version_id: String, team_id: String, requester_membership_revision: i32, target_membership_revision: i32, source_digest: String }

fn unavailable_confirmation() -> PgRwError {
    PgRwError::Unavailable(format!("{CAREER_CONFIRMATION_UNAVAILABLE_CODE}: {CAREER_CONFIRMATION_UNAVAILABLE_MSG}"))
}
fn conflict(code: &str, message: &str) -> PgRwError {
    PgRwError::Conflict { code: Some(code.to_string()), message: message.to_string(), details: None }
}
fn bad_input() -> PgRwError { PgRwError::BadRequest(BAD_INPUT_MSG.into()) }
fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(&format!("row decode error: {err}"), ""))
}
fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "23503" => conflict(ERR_CODE_RESOURCE_IN_USE, REVISION_CHANGED_MSG),
        "23505" => conflict(ERR_CODE_DUPLICATE_CONFLICT, REVISION_CHANGED_MSG),
        "23514" => conflict(ERR_CODE_CONSTRAINT_VIOLATION, REVISION_CHANGED_MSG),
        "40P01" | "40001" | "55P03" => conflict(ERR_CODE_CONCURRENT_MODIFICATION, REVISION_CHANGED_MSG),
        "22P02" | "22P05" | "22021" => bad_input(),
        _ => PgRwError::Unavailable(redacted_msg),
    }
}
fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    match err.as_db_error() {
        Some(db_err) => map_pg_sqlstate(db_err.code().code(), redacted),
        None => PgRwError::Unavailable(redacted),
    }
}
fn is_valid_uuid(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36 && b.iter().enumerate().all(|(i, &c)| if matches!(i, 8 | 13 | 18 | 23) { c == b'-' } else { c.is_ascii_hexdigit() })
}
fn validate_uuid(raw: &str) -> Result<String, PgRwError> {
    if is_valid_uuid(raw) { Ok(raw.to_string()) } else { Err(bad_input()) }
}
fn is_id_token_byte(b: u8) -> bool { b.is_ascii_alphanumeric() || b == b'_' || b == b'-' }
fn validate_strict_account_id(raw: &str) -> Result<String, PgRwError> {
    let len = raw.encode_utf16().count();
    if len > 0 && len <= 128 && raw.bytes().all(is_id_token_byte) { Ok(raw.to_string()) } else { Err(bad_input()) }
}
fn require_actor(raw: &str) -> Result<String, PgRwError> {
    if raw.is_empty() || raw.contains('\0') || raw.encode_utf16().count() > 128 {
        Err(PgRwError::Unauthorized(UNAUTHORIZED_USER_MSG.into()))
    } else { Ok(raw.to_string()) }
}
pub fn is_valid_collab_cursor(raw: &str) -> bool {
    if raw.len() > 400 { return false; }
    let Some((left, right)) = raw.split_once(':') else { return false; };
    !left.is_empty() && !right.is_empty() && !right.contains(':')
        && left.bytes().all(is_id_token_byte) && right.bytes().all(is_id_token_byte)
}
fn check_strict_keys(obj: &Map<String, Value>, allowed: &[&str]) -> Result<(), PgRwError> {
    if obj.len() != allowed.len() || !allowed.iter().all(|k| obj.contains_key(*k)) { Err(bad_input()) } else { Ok(()) }
}
fn check_pos_revision(v: Option<&Value>) -> Result<i32, PgRwError> {
    v.and_then(Value::as_u64).filter(|&n| (1..=MAX_REVISION_U64).contains(&n)).and_then(|n| i32::try_from(n).ok()).ok_or_else(bad_input)
}
fn is_lower_sha256(raw: &str) -> bool {
    raw.len() == 64 && raw.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

pub fn canonical_json(v: &Value) -> Value {
    match v {
        Value::Array(arr) => Value::Array(arr.iter().map(canonical_json).collect()),
        Value::Object(obj) => {
            let sorted: BTreeMap<String, Value> = obj.iter().map(|(k, val)| (k.clone(), canonical_json(val))).collect();
            let mut out = Map::with_capacity(sorted.len());
            for (k, val) in sorted { out.insert(k, val); }
            Value::Object(out)
        }
        other => other.clone(),
    }
}
/// 키 정렬 정본 JSON SHA-256 hex(`source_digest` 및 멱등 영수증 `request_digest`).
pub fn canonical_digest(v: &Value) -> String {
    sha256_hex(serde_json::to_string(&canonical_json(v)).unwrap_or_default().as_bytes())
}
/// 공개 경력 확인 요약용 JSON 배열 SHA-256 hex:
/// `[title, role, startMonth, endMonth, episodeFrom, episodeTo, scope, contribution, portfolioUrl]`.
pub fn public_confirmation_digest(snapshot: &Value) -> String {
    let tuple = Value::Array(vec![
        snapshot.get("title").cloned().unwrap_or(Value::Null),
        snapshot.get("role").cloned().unwrap_or(Value::Null),
        snapshot.get("startMonth").cloned().unwrap_or(Value::Null),
        snapshot.get("endMonth").cloned().unwrap_or(Value::Null),
        snapshot.get("episodeFrom").cloned().unwrap_or(Value::Null),
        snapshot.get("episodeTo").cloned().unwrap_or(Value::Null),
        snapshot.get("scope").cloned().unwrap_or(Value::Null),
        snapshot.get("contribution").cloned().unwrap_or(Value::Null),
        snapshot.get("portfolioUrl").cloned().unwrap_or(Value::Null),
    ]);
    sha256_hex(serde_json::to_string(&tuple).unwrap_or_default().as_bytes())
}

fn parse_selection(obj: &Map<String, Value>) -> Result<Selection, PgRwError> {
    Ok(Selection {
        career_id: validate_uuid(obj.get("careerId").and_then(Value::as_str).unwrap_or(""))?,
        version_id: validate_uuid(obj.get("versionId").and_then(Value::as_str).unwrap_or(""))?,
        team_id: validate_uuid(obj.get("teamId").and_then(Value::as_str).unwrap_or(""))?,
        target_account_id: validate_strict_account_id(obj.get("targetAccountId").and_then(Value::as_str).unwrap_or(""))?,
    })
}
fn parse_request_command(body: &Value) -> Result<RequestCommand, PgRwError> {
    let obj = body.as_object().ok_or_else(bad_input)?;
    check_strict_keys(obj, &[
        "careerId", "versionId", "teamId", "targetAccountId", "sourceDigest",
        "requesterMembershipRevision", "targetMembershipRevision", "consent", "mutationId",
    ])?;
    let selection = parse_selection(obj)?;
    let source_digest = obj.get("sourceDigest").and_then(Value::as_str).filter(|s| is_lower_sha256(s)).ok_or_else(bad_input)?.to_string();
    let requester_membership_revision = check_pos_revision(obj.get("requesterMembershipRevision"))?;
    let target_membership_revision = check_pos_revision(obj.get("targetMembershipRevision"))?;
    if obj.get("consent").and_then(Value::as_str) != Some(CONSENT_LITERAL) { return Err(bad_input()); }
    let mutation_id = validate_uuid(obj.get("mutationId").and_then(Value::as_str).unwrap_or(""))?;
    let command_digest = canonical_digest(&json!({ "command": "request", "input": body }));
    Ok(RequestCommand { selection, source_digest, requester_membership_revision, target_membership_revision, mutation_id, command_digest })
}
fn parse_action_command(req_id: &str, body: &Value) -> Result<ActionCommand, PgRwError> {
    let obj = body.as_object().ok_or_else(bad_input)?;
    check_strict_keys(obj, &["action", "expectedRevision", "mutationId"])?;
    let action = match obj.get("action").and_then(Value::as_str) {
        Some(a @ ("confirmed" | "declined" | "revoked")) => a.to_string(),
        _ => return Err(bad_input()),
    };
    let expected_revision = check_pos_revision(obj.get("expectedRevision"))?;
    let mutation_id = validate_uuid(obj.get("mutationId").and_then(Value::as_str).unwrap_or(""))?;
    let command_digest = canonical_digest(&json!({ "command": "action", "id": req_id, "input": body }));
    Ok(ActionCommand { action, expected_revision, mutation_id, command_digest })
}
fn sorted_pair<'a>(a: &'a str, b: &'a str) -> (&'a str, &'a str) { if a <= b { (a, b) } else { (b, a) } }

async fn prepare_confirmation_rw(client: &PgRwClient<'_>) -> Result<(), PgRwError> {
    client.execute(SET_LOCK_TIMEOUT_SQL, &[]).await.map_err(|_| unavailable_confirmation())?;
    prepare_confirmation_ready(client).await
}
async fn prepare_confirmation_ready(client: &PgRwClient<'_>) -> Result<(), PgRwError> {
    client.query_opt(REQUIRE_HIRING_READY_SQL, &[]).await.map_err(|_| unavailable_confirmation())?;
    client.query_opt(REQUIRE_CONFIRMATION_READY_SQL, &[]).await.map_err(|_| unavailable_confirmation())?;
    Ok(())
}
async fn lock_active_user(client: &PgRwClient<'_>, user_id: &str) -> Result<(), PgRwError> {
    if client.query_opt(LOCK_ACTIVE_USER_SQL, &[&user_id]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Unauthorized(UNAUTHORIZED_USER_MSG.into()));
    }
    Ok(())
}
async fn check_prior_receipt(client: &PgRwClient<'_>, actor: &str, mutation_id: &str, command_digest: &str) -> Result<Option<Value>, PgRwError> {
    client.query_opt(LOCK_RECEIPT_ADVISORY_SQL, &[&actor, &mutation_id]).await.map_err(map_pg_error)?;
    let Some(row) = client.query_opt(SELECT_RECEIPT_SQL, &[&actor, &mutation_id]).await.map_err(map_pg_error)? else {
        return Ok(None);
    };
    if row.try_get::<_, String>(0).map_err(decode_err)? != command_digest {
        return Err(conflict(ERR_CODE_MUTATION_REUSED, MUTATION_REUSED_MSG));
    }
    row.try_get(1).map(Some).map_err(decode_err)
}
async fn store_receipt(client: &PgRwClient<'_>, actor: &str, mutation_id: &str, command_digest: &str, result: &Value) -> Result<(), PgRwError> {
    let result_text = serde_json::to_string(result).map_err(|_| bad_input())?;
    client.execute(INSERT_RECEIPT_SQL, &[&actor, &mutation_id, &command_digest, &result_text]).await.map_err(map_pg_error)?;
    Ok(())
}
async fn lock_pair_accounts(client: &PgRwClient<'_>, actor: &str, target: &str) -> Result<(), PgRwError> {
    let (first, second) = sorted_pair(actor, target);
    lock_active_user(client, first).await?;
    if second != first { lock_active_user(client, second).await?; }
    client.query_opt(LOCK_PAIR_ADVISORY_SQL, &[&first, &second]).await.map_err(map_pg_error)?;
    if client.query_opt(CHECK_BLOCK_PAIR_SQL, &[&actor, &target]).await.map_err(map_pg_error)?.is_some() {
        return Err(PgRwError::Forbidden(BLOCKED_MSG.into()));
    }
    Ok(())
}
async fn resolve_source(client: &PgRwClient<'_>, actor: &str, selection: &Selection) -> Result<ResolvedSource, PgRwError> {
    if actor == selection.target_account_id { return Err(PgRwError::Forbidden(SELF_CONFIRM_MSG.into())); }
    if client.query_opt(CHECK_TEAM_ROUTING_SQL, &[&selection.team_id, &actor, &selection.target_account_id]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Forbidden(SAME_TEAM_REQUIRED_MSG.into()));
    }
    lock_pair_accounts(client, actor, &selection.target_account_id).await?;
    let Some(career_row) = client.query_opt(LOCK_CAREER_FOR_UPDATE_SQL, &[&selection.career_id, &actor]).await.map_err(map_pg_error)? else {
        return Err(conflict(ERR_CODE_SOURCE_INVALID, SOURCE_INVALID_MSG));
    };
    let version_revision: i32 = career_row.try_get(0).map_err(decode_err)?;
    let Some(version_row) = client.query_opt(SELECT_CAREER_VERSION_SQL, &[&selection.version_id, &selection.career_id, &version_revision]).await.map_err(map_pg_error)? else {
        return Err(conflict(ERR_CODE_VERSION_CHANGED, VERSION_CHANGED_MSG));
    };
    let snapshot: Value = version_row.try_get(0).map_err(decode_err)?;
    client.query_opt(LOCK_TEAM_FOR_SHARE_SQL, &[&selection.team_id]).await.map_err(map_pg_error)?;
    let pair_ids = vec![actor.to_string(), selection.target_account_id.clone()];
    let member_rows = client.query(LOCK_TEAM_MEMBERS_FOR_SHARE_SQL, &[&selection.team_id, &pair_ids]).await.map_err(map_pg_error)?;
    if member_rows.len() != 2 { return Err(PgRwError::Forbidden(SAME_TEAM_REQUIRED_MSG.into())); }
    let (mut req_rev, mut tgt_rev, mut target_name) = (None, None, None);
    for row in member_rows {
        let uid: String = row.try_get(0).map_err(decode_err)?;
        let rev: i32 = row.try_get(1).map_err(decode_err)?;
        let name: Option<String> = row.try_get(2).map_err(decode_err)?;
        if uid == actor { req_rev = Some(rev); }
        else if uid == selection.target_account_id { tgt_rev = Some(rev); target_name = name; }
    }
    let (Some(req_rev), Some(tgt_rev)) = (req_rev, tgt_rev) else {
        return Err(PgRwError::Forbidden(SAME_TEAM_REQUIRED_MSG.into()));
    };
    let source_digest = canonical_digest(&snapshot);
    Ok(ResolvedSource {
        selection: Selection {
            career_id: selection.career_id.clone(), version_id: selection.version_id.clone(),
            team_id: selection.team_id.clone(), target_account_id: selection.target_account_id.clone(),
        },
        snapshot, source_digest, version_revision,
        requester_membership_revision: req_rev, target_membership_revision: tgt_rev,
        target_name: target_name.filter(|s| !s.is_empty()).unwrap_or_else(|| "창작자".to_string()),
    })
}

fn project_request_row(row: &Row, actor: &str) -> Result<Value, PgRwError> {
    let requester_id: String = row.try_get(1).map_err(decode_err)?;
    let target_id: String = row.try_get(2).map_err(decode_err)?;
    let snapshot: Option<Value> = row.try_get(6).map_err(decode_err)?;
    let raw_state: String = row.try_get(8).map_err(decode_err)?;
    let redaction_reason: Option<String> = row.try_get(13).map_err(decode_err)?;
    let live: bool = row.try_get(14).map_err(decode_err)?;
    let expired: bool = row.try_get(15).map_err(decode_err)?;
    let counterpart_name: Option<String> = row.try_get(16).map_err(decode_err)?;
    let usable = live && redaction_reason.is_none();
    let eff_state = if matches!(raw_state.as_str(), "requested" | "confirmed") {
        if !usable { "revoked" } else if expired { "expired" } else { raw_state.as_str() }
    } else { raw_state.as_str() };
    let unavailable_reason = redaction_reason.as_deref()
        .or_else(|| if !usable { Some("unavailable") } else if eff_state == "expired" { Some("expired") } else { None });
    Ok(json!({
        "id": row.try_get::<_, String>(0).map_err(decode_err)?,
        "state": eff_state,
        "revision": row.try_get::<_, i32>(9).map_err(decode_err)?,
        "careerId": row.try_get::<_, String>(3).map_err(decode_err)?,
        "versionId": row.try_get::<_, String>(4).map_err(decode_err)?,
        "versionRevision": row.try_get::<_, i32>(5).map_err(decode_err)?,
        "direction": if requester_id == actor { "sent" } else { "received" },
        "counterpartName": counterpart_name.filter(|s| !s.is_empty()).unwrap_or_else(|| "이용할 수 없는 계정".to_string()),
        "snapshot": if usable { snapshot.unwrap_or(Value::Null) } else { Value::Null },
        "sourceDigest": row.try_get::<_, String>(7).map_err(decode_err)?,
        "createdAt": row.try_get::<_, String>(10).map_err(decode_err)?,
        "expiresAt": row.try_get::<_, String>(11).map_err(decode_err)?,
        "confirmedAt": row.try_get::<_, Option<String>>(12).map_err(decode_err)?,
        "unavailableReason": unavailable_reason,
        "canRespond": eff_state == "requested" && actor == target_id,
        "canRevoke": matches!(eff_state, "requested" | "confirmed"),
    }))
}

pub fn get_capability(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_confirmation_rw(&client).await?;
        lock_active_user(&client, &actor).await?;
        Ok(json!({ "available": true, "tier": CONFIRMATION_TIER }))
    }))
}

pub fn list_collaborators(pool: &PgRwPool, actor_id: &str, after: Option<&str>) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let cursor = match after {
        None => None,
        Some(raw) if is_valid_collab_cursor(raw) => Some(raw.to_string()),
        Some(_) => return Err(bad_input()),
    };
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_confirmation_rw(&client).await?;
        lock_active_user(&client, &actor).await?;
        let rows = client.query(LIST_COLLABORATORS_SQL, &[&actor, &cursor]).await.map_err(map_pg_error)?;
        let has_more = rows.len() > MAX_COLLAB_PAGE_SIZE;
        let page_len = rows.len().min(MAX_COLLAB_PAGE_SIZE);
        let mut items = Vec::with_capacity(page_len);
        let mut last_cursor = None;
        for row in rows.into_iter().take(page_len) {
            let team_id: String = row.try_get(0).map_err(decode_err)?;
            let target_id: String = row.try_get(2).map_err(decode_err)?;
            let name: Option<String> = row.try_get(3).map_err(decode_err)?;
            last_cursor = Some(format!("{team_id}:{target_id}"));
            items.push(json!({
                "teamId": team_id,
                "teamName": row.try_get::<_, String>(1).map_err(decode_err)?,
                "targetAccountId": target_id,
                "displayName": name.filter(|s| !s.is_empty()).unwrap_or_else(|| "창작자".to_string()),
            }));
        }
        Ok(json!({ "items": items, "nextCursor": if has_more { last_cursor } else { None } }))
    }))
}

pub fn preview_confirmation(pool: &PgRwPool, actor_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let obj = body.as_object().ok_or_else(bad_input)?;
    check_strict_keys(obj, &["careerId", "versionId", "teamId", "targetAccountId"])?;
    let selection = parse_selection(obj)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_confirmation_rw(&client).await?;
        lock_active_user(&client, &actor).await?;
        let src = resolve_source(&client, &actor, &selection).await?;
        Ok(json!({
            "careerId": src.selection.career_id, "versionId": src.selection.version_id,
            "teamId": src.selection.team_id, "targetAccountId": src.selection.target_account_id,
            "snapshot": src.snapshot, "sourceDigest": src.source_digest,
            "versionRevision": src.version_revision,
            "requesterMembershipRevision": src.requester_membership_revision,
            "targetMembershipRevision": src.target_membership_revision,
            "targetName": src.target_name,
        }))
    }))
}

pub fn create_request(pool: &PgRwPool, actor_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let cmd = parse_request_command(body)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_confirmation_rw(&client).await?;
        lock_active_user(&client, &actor).await?;
        if let Some(prev) = check_prior_receipt(&client, &actor, &cmd.mutation_id, &cmd.command_digest).await? {
            return Ok(prev);
        }
        let (b1, b2) = sorted_pair(&actor, &cmd.selection.target_account_id);
        client.query_opt(LOCK_BUDGET_ADVISORY_SQL, &[&b1]).await.map_err(map_pg_error)?;
        if b2 != b1 { client.query_opt(LOCK_BUDGET_ADVISORY_SQL, &[&b2]).await.map_err(map_pg_error)?; }
        let preview = resolve_source(&client, &actor, &cmd.selection).await?;
        if preview.source_digest != cmd.source_digest
            || preview.requester_membership_revision != cmd.requester_membership_revision
            || preview.target_membership_revision != cmd.target_membership_revision
        {
            return Err(conflict(ERR_CODE_PREVIEW_STALE, PREVIEW_STALE_MSG));
        }
        let counts = client.query_opt(COUNT_DAILY_AND_TOTAL_SQL, &[&actor, &cmd.selection.target_account_id]).await.map_err(map_pg_error)?
            .ok_or_else(unavailable_confirmation)?;
        if counts.try_get::<_, i32>(0).map_err(decode_err)? >= DAILY_REQUESTER_LIMIT
            || counts.try_get::<_, i32>(1).map_err(decode_err)? >= DAILY_RECIPIENT_LIMIT
            || counts.try_get::<_, i32>(2).map_err(decode_err)? >= TOTAL_REQUESTER_LIMIT
        {
            return Err(PgRwError::RateLimited(RATE_LIMITED_MSG.into()));
        }
        client.execute(EXPIRE_STALE_ACTIVE_SQL, &[&cmd.selection.version_id, &cmd.selection.target_account_id]).await.map_err(map_pg_error)?;
        if client.query_opt(CHECK_ACTIVE_EXISTS_SQL, &[&cmd.selection.version_id, &cmd.selection.target_account_id]).await.map_err(map_pg_error)?.is_some() {
            return Err(conflict(ERR_CODE_ACTIVE_EXISTS, ACTIVE_EXISTS_MSG));
        }
        let id = random_uuid_v4();
        let snapshot_text = serde_json::to_string(&preview.snapshot).map_err(|_| bad_input())?;
        client.execute(INSERT_REQUEST_SQL, &[
            &id, &actor, &cmd.selection.target_account_id, &cmd.selection.career_id, &cmd.selection.version_id,
            &preview.version_revision, &cmd.selection.team_id, &preview.requester_membership_revision,
            &preview.target_membership_revision, &snapshot_text, &preview.source_digest, &CONSENT_LITERAL,
        ]).await.map_err(|err| match err.as_db_error().map(|e| e.code().code()) {
            Some("23505") => conflict(ERR_CODE_ACTIVE_EXISTS, ACTIVE_EXISTS_MSG),
            _ => map_pg_error(err),
        })?;
        client.execute(INSERT_EVENT_WITH_ACTOR_SQL, &[&id, &actor, &"requested", &1_i32]).await.map_err(map_pg_error)?;
        let result = json!({ "id": id, "state": "requested", "revision": 1 });
        store_receipt(&client, &actor, &cmd.mutation_id, &cmd.command_digest, &result).await?;
        Ok(result)
    }))
}

pub fn list_requests(pool: &PgRwPool, actor_id: &str, direction: &str, after: Option<&str>) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let sql = match direction { "sent" => LIST_SENT_REQUESTS_SQL, "received" => LIST_RECEIVED_REQUESTS_SQL, _ => return Err(bad_input()) };
    let cursor = after.map(validate_uuid).transpose()?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_confirmation_rw(&client).await?;
        lock_active_user(&client, &actor).await?;
        let rows = client.query(sql, &[&actor, &cursor]).await.map_err(map_pg_error)?;
        let has_more = rows.len() > MAX_REQUEST_PAGE_SIZE;
        let page_len = rows.len().min(MAX_REQUEST_PAGE_SIZE);
        let mut items = Vec::with_capacity(page_len);
        let mut last_id = None;
        for row in rows.iter().take(page_len) {
            last_id = Some(row.try_get::<_, String>(0).map_err(decode_err)?);
            items.push(project_request_row(row, &actor)?);
        }
        Ok(json!({ "items": items, "nextCursor": if has_more { last_id } else { None } }))
    }))
}

pub fn apply_action(pool: &PgRwPool, actor_id: &str, request_id: &str, body: &Value) -> Result<Value, PgRwError> {
    let actor = require_actor(actor_id)?;
    let req_id = validate_uuid(request_id)?;
    let cmd = parse_action_command(&req_id, body)?;
    pool.with_rw_tx(move |tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        prepare_confirmation_rw(&client).await?;
        lock_active_user(&client, &actor).await?;
        if let Some(prev) = check_prior_receipt(&client, &actor, &cmd.mutation_id, &cmd.command_digest).await? {
            return Ok(prev);
        }
        let Some(route_row) = client.query_opt(SELECT_REQUEST_ROUTE_SQL, &[&req_id, &actor]).await.map_err(map_pg_error)? else {
            return Err(PgRwError::NotFound(REQUEST_NOT_FOUND_MSG.into()));
        };
        let route = RequestRoute {
            requester_id: route_row.try_get(0).map_err(decode_err)?,
            target_id: route_row.try_get(1).map_err(decode_err)?,
            career_id: route_row.try_get(2).map_err(decode_err)?,
            version_id: route_row.try_get(3).map_err(decode_err)?,
            team_id: route_row.try_get(4).map_err(decode_err)?,
            requester_membership_revision: route_row.try_get(5).map_err(decode_err)?,
            target_membership_revision: route_row.try_get(6).map_err(decode_err)?,
            source_digest: route_row.try_get(7).map_err(decode_err)?,
        };
        if cmd.action != "revoked" && actor != route.target_id {
            return Err(PgRwError::Forbidden(TARGET_ONLY_RESPOND_MSG.into()));
        }
        if cmd.action == "confirmed" {
            let selection = Selection { career_id: route.career_id, version_id: route.version_id, team_id: route.team_id, target_account_id: route.target_id };
            let src = resolve_source(&client, &route.requester_id, &selection).await?;
            if src.source_digest != route.source_digest
                || src.requester_membership_revision != route.requester_membership_revision
                || src.target_membership_revision != route.target_membership_revision
            {
                return Err(conflict(ERR_CODE_SOURCE_CHANGED, SOURCE_CHANGED_MSG));
            }
        }
        let Some(locked) = client.query_opt(LOCK_REQUEST_FOR_UPDATE_SQL, &[&req_id]).await.map_err(map_pg_error)? else {
            return Err(PgRwError::NotFound(REQUEST_NOT_FOUND_MSG.into()));
        };
        let cur_state: String = locked.try_get(0).map_err(decode_err)?;
        let cur_rev: i32 = locked.try_get(1).map_err(decode_err)?;
        if cur_rev != cmd.expected_revision && !(cmd.action == "revoked" && cmd.expected_revision < cur_rev && cur_state == "confirmed") {
            return Err(conflict(ERR_CODE_REVISION_CHANGED, REVISION_CHANGED_MSG));
        }
        if !matches!(cur_state.as_str(), "requested" | "confirmed") {
            return Err(conflict(ERR_CODE_ALREADY_CLOSED, ALREADY_CLOSED_MSG));
        }
        if cmd.action != "revoked" && cur_state != "requested" {
            return Err(conflict(ERR_CODE_NOT_PENDING, NOT_PENDING_MSG));
        }
        let updated = client.query_opt(APPLY_ACTION_UPDATE_SQL, &[&req_id, &cmd.action]).await.map_err(map_pg_error)?.ok_or_else(unavailable_confirmation)?;
        let next_state: String = updated.try_get(0).map_err(decode_err)?;
        let next_rev: i32 = updated.try_get(1).map_err(decode_err)?;
        client.execute(INSERT_EVENT_WITH_ACTOR_SQL, &[&req_id, &actor, &next_state, &next_rev]).await.map_err(map_pg_error)?;
        let result = json!({ "id": req_id, "state": next_state, "revision": next_rev });
        store_receipt(&client, &actor, &cmd.mutation_id, &cmd.command_digest, &result).await?;
        Ok(result)
    }))
}

/// 공개 경력 확인 요약 배치 조회: 무잠금(`with_query_client`) 읽기 전용 + readiness fail-closed.
pub fn list_public_summaries(pool: &PgRwPool, career_ids: &[String]) -> Result<Value, PgRwError> {
    if career_ids.is_empty() || career_ids.len() > MAX_PUBLIC_BATCH { return Err(bad_input()); }
    let mut seen = HashSet::with_capacity(career_ids.len());
    let mut ids = Vec::with_capacity(career_ids.len());
    for raw in career_ids {
        let cid = validate_uuid(raw)?;
        if !seen.insert(cid.clone()) { return Err(bad_input()); }
        ids.push(cid);
    }
    pool.with_query_client(move |client| Box::pin(async move {
        prepare_confirmation_ready(&client).await?;
        let rows = client.query(LIST_PUBLIC_SUMMARIES_SQL, &[&ids]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for row in rows {
            let snapshot: Value = row.try_get(1).map_err(decode_err)?;
            items.push(json!({
                "careerId": row.try_get::<_, String>(0).map_err(decode_err)?,
                "publicDigest": public_confirmation_digest(&snapshot),
                "tier": CONFIRMATION_TIER,
                "confirmedAt": row.try_get::<_, String>(2).map_err(decode_err)?,
                "expiresAt": row.try_get::<_, String>(3).map_err(decode_err)?,
                "scope": snapshot.get("scope").cloned().unwrap_or(Value::Null),
                "contribution": snapshot.get("contribution").cloned().unwrap_or(Value::Null),
                "startMonth": snapshot.get("startMonth").cloned().unwrap_or(Value::Null),
                "endMonth": snapshot.get("endMonth").cloned().unwrap_or(Value::Null),
            }));
        }
        Ok(Value::Array(items))
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: &[&str] = &[
        SET_LOCK_TIMEOUT_SQL, REQUIRE_HIRING_READY_SQL, REQUIRE_CONFIRMATION_READY_SQL, LOCK_ACTIVE_USER_SQL,
        LOCK_RECEIPT_ADVISORY_SQL, LOCK_BUDGET_ADVISORY_SQL, LOCK_PAIR_ADVISORY_SQL, CHECK_BLOCK_PAIR_SQL,
        CHECK_TEAM_ROUTING_SQL, LOCK_CAREER_FOR_UPDATE_SQL, SELECT_CAREER_VERSION_SQL, LOCK_TEAM_FOR_SHARE_SQL,
        LOCK_TEAM_MEMBERS_FOR_SHARE_SQL, LIST_COLLABORATORS_SQL, SELECT_RECEIPT_SQL, INSERT_RECEIPT_SQL,
        COUNT_DAILY_AND_TOTAL_SQL, EXPIRE_STALE_ACTIVE_SQL, CHECK_ACTIVE_EXISTS_SQL, INSERT_REQUEST_SQL,
        INSERT_EVENT_WITH_ACTOR_SQL, SELECT_REQUEST_ROUTE_SQL, LOCK_REQUEST_FOR_UPDATE_SQL, APPLY_ACTION_UPDATE_SQL,
        LIST_SENT_REQUESTS_SQL, LIST_RECEIVED_REQUESTS_SQL, LIST_PUBLIC_SUMMARIES_SQL,
    ];

    #[test]
    fn contains_zero_ddl_and_public_summaries_is_lock_free() {
        for sql in ALL_SQL {
            let upper = sql.to_ascii_uppercase();
            for forbidden in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE "] {
                assert!(!upper.contains(forbidden), "unexpected DDL in {sql}");
            }
            assert!(!sql.contains(';'), "unexpected multi-statement SQL: {sql}");
        }
        assert!(!LIST_PUBLIC_SUMMARIES_SQL.contains("FOR SHARE") && !LIST_PUBLIC_SUMMARIES_SQL.contains("FOR UPDATE"));
        assert!(!REQUIRE_CONFIRMATION_READY_SQL.contains("FOR SHARE") && !REQUIRE_CONFIRMATION_READY_SQL.contains("FOR UPDATE"));
        assert!(LIST_PUBLIC_SUMMARIES_SQL.contains("public_career.visibility = 'public'") && LIST_PUBLIC_SUMMARIES_SQL.contains("public_career.rights IN ('owned', 'authorized')") && LIST_PUBLIC_SUMMARIES_SQL.contains("r.confirmed_at IS NOT NULL"));
        assert!(unavailable_confirmation().to_string().contains(CAREER_CONFIRMATION_UNAVAILABLE_CODE));
    }

    #[test]
    fn enforces_lock_order_sql_contracts_and_daily_utc_caps() {
        assert!(LOCK_ACTIVE_USER_SQL.contains("FOR SHARE") && LOCK_RECEIPT_ADVISORY_SQL.contains("career-confirmation-receipt:"));
        assert!(LOCK_BUDGET_ADVISORY_SQL.contains("career-confirmation-budget:"));
        assert!(LOCK_PAIR_ADVISORY_SQL.contains("hashtextextended('career-confirmation-pair:' || least($1::text, $2::text) || ':' || greatest($1::text, $2::text), 0)"));
        assert!(LOCK_CAREER_FOR_UPDATE_SQL.contains("FOR UPDATE") && LOCK_TEAM_FOR_SHARE_SQL.contains("FOR SHARE"));
        assert!(LOCK_TEAM_MEMBERS_FOR_SHARE_SQL.contains("ORDER BY m.user_id FOR SHARE OF m") && LOCK_REQUEST_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(COUNT_DAILY_AND_TOTAL_SQL.contains("date_trunc('day', clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'"));
        assert_eq!((DAILY_REQUESTER_LIMIT, DAILY_RECIPIENT_LIMIT, TOTAL_REQUESTER_LIMIT), (20, 50, 2_000));
        assert_eq!(sorted_pair("user_b", "user_a"), ("user_a", "user_b"));
    }

    #[test]
    fn computes_canonical_and_public_array_digests_and_validates_cursors() {
        let a = json!({ "b": 1, "a": { "d": true, "c": null } });
        let b = json!({ "a": { "c": null, "d": true }, "b": 1 });
        assert_eq!(canonical_digest(&a), canonical_digest(&b));
        assert_eq!(canonical_digest(&a).len(), 64);
        let snap = json!({ "title": "완료한 선화", "role": "lineart", "startMonth": "2026-01", "endMonth": "2026-06", "episodeFrom": 1, "episodeTo": 5, "scope": "5회 선화", "contribution": "직접 제작", "portfolioUrl": "https://example.com/p", "coverImageUrl": null, "rights": "owned", "visibility": "public" });
        let expected_arr = r#"["완료한 선화","lineart","2026-01","2026-06",1,5,"5회 선화","직접 제작","https://example.com/p"]"#;
        assert_eq!(public_confirmation_digest(&snap), sha256_hex(expected_arr.as_bytes()));
        assert!(is_valid_collab_cursor("team_1:user-2") && !is_valid_collab_cursor("team_1:user:extra") && !is_valid_collab_cursor("550e8400-e29b-41d4-a716-446655440000"));
        assert!(LIST_COLLABORATORS_SQL.contains("(t.id || ':' || m.user_id) > $2::text"));
        assert!(LIST_SENT_REQUESTS_SQL.contains("r.id < $2::text::uuid") && LIST_RECEIVED_REQUESTS_SQL.contains("r.id < $2::text::uuid") && LIST_SENT_REQUESTS_SQL.contains("ORDER BY r.id DESC LIMIT 31"));
    }
}
