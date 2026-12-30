#![forbid(unsafe_code)]
//! 창작자 채용 캠페인·초대(5)·자동화(3) PostgreSQL 17 직접 읽기/쓰기 모듈 (8개 엔드포인트).
//! - 전역 잠금 순서: `"user" FOR SHARE` -> `creator_collab_post FOR UPDATE` -> advisory lock -> `slot`/`campaign`/`job` `FOR UPDATE` -> `creator_hiring_capacity FOR UPDATE` (계정 ID 오름차순) -> `creator_hiring_invitation FOR UPDATE` (id 오름차순).
//! - `claim_token`은 SQL 프로젝션과 모든 응답 DTO에서 절대 노출하지 않는다.
//! - `CREATOR_HIRING_AUTOMATION != "in-app-v1"`일 때 `start_automation`은 503 fail-closed로 거절하며, `get_automation`과 `stop_automation`은 계속 동작한다.

use serde_json::{json, Map, Value};

use crate::crypto::{parse_iso8601_ms, sha256_hex, write_uuid_v4_bytes};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const CAMPAIGN_ROUNDS: [usize; 2] = [5, 10];
const SECOND_ROUND_DELAY_MS: i64 = 5 * 60_000;
const CANDIDATE_DAILY_LIMIT: i32 = 5;
const RECRUITER_DAILY_LIMIT: i32 = 100;
const POST_TOTAL_LIMIT: i32 = 15;
const STORE_UNAVAILABLE_MSG: &str = "저장소 응답을 확인하지 못했어요. 완료로 처리하지 않았어요.";

const SET_LOCK_TIMEOUT_SQL: &str = "SET LOCAL lock_timeout = '3s'";
const REQUIRE_READY_SQL: &str = "SELECT creator_hiring_require_ready()";
const REQUIRE_AUTO_READY_SQL: &str = "SELECT creator_hiring_automation_require_ready()";
const CHECK_AUTO_INSTALLED_SQL: &str =
    "SELECT to_regprocedure('creator_hiring_automation_require_ready()') IS NOT NULL";
const REQUIRE_ACTIVE_USER_SQL: &str =
    r#"SELECT id FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const ADVISORY_LOCK_SQL: &str = "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))";
const LOCK_POST_SQL: &str = r#"SELECT id, "userId", version, status, hidden,
  ("deadlineAt" IS NOT NULL AND "deadlineAt" <= clock_timestamp()) AS past_deadline
  FROM creator_collab_post WHERE id = $1::text AND "deletedAt" IS NULL FOR UPDATE"#;
const CHECK_CURRENT_OPEN_SQL: &str = r#"SELECT status, hidden,
  ("deadlineAt" IS NOT NULL AND "deadlineAt" <= clock_timestamp()) AS past_deadline,
  to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_collab_post WHERE id = $1::text AND "deletedAt" IS NULL"#;
const SELECT_RECEIPT_SQL: &str = "SELECT request_digest, result FROM creator_hiring_receipt
  WHERE actor_id = $1::text AND action = $2::text AND mutation_id = $3::text";
const INSERT_RECEIPT_SQL: &str = "INSERT INTO creator_hiring_receipt
  (actor_id, action, mutation_id, request_digest, result)
  VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb)";

const INSERT_CAPACITIES_SQL: &str =
    "INSERT INTO creator_hiring_capacity (user_id) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING";
const LOCK_CAPACITIES_SQL: &str = r#"SELECT user_id, capacity FROM creator_hiring_capacity
  WHERE user_id = ANY($1::text[]) ORDER BY user_id COLLATE "C" FOR UPDATE"#;

const EXPIRE_HOLDS_SQLS: [&str; 9] = [
    r#"UPDATE creator_hiring_commitment c SET state = 'cancelled' FROM creator_hiring_slot s, creator_collab_post p
      WHERE c.slot_id = s.id AND s.post_id = p.id AND p.id = $1::text AND c.state = 'reserved'
      AND (p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR p."deadlineAt" <= clock_timestamp())"#,
    "UPDATE creator_hiring_commitment c SET state = 'expired' FROM creator_hiring_slot s
      WHERE c.slot_id = s.id AND s.post_id = $1::text AND c.state = 'reserved'
      AND (c.hold_expires_at <= clock_timestamp() OR c.ends_at <= clock_timestamp())",
    "UPDATE creator_hiring_offer o SET state = 'expired' FROM creator_hiring_slot s
      WHERE o.slot_id = s.id AND s.post_id = $1::text AND (
        (o.state = 'pending' AND (o.expires_at <= clock_timestamp() OR s.due_at <= clock_timestamp()))
        OR (o.state = 'accepted' AND EXISTS (SELECT 1 FROM creator_hiring_commitment c WHERE c.offer_id = o.id AND c.state = 'expired')))",
    r#"UPDATE creator_hiring_offer o SET state = 'cancelled' FROM creator_hiring_slot s, creator_collab_post p
      WHERE o.slot_id = s.id AND s.post_id = p.id AND p.id = $1::text AND o.state IN ('pending', 'accepted')
      AND (p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR p."deadlineAt" <= clock_timestamp())"#,
    r#"UPDATE creator_hiring_slot s SET state = 'paused', revision = s.revision + 1, updated_at = now()
      FROM creator_collab_post p WHERE s.post_id = p.id AND p.id = $1::text AND s.state IN ('open', 'matching', 'reserved')
      AND (s.due_at <= clock_timestamp() OR p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR p."deadlineAt" <= clock_timestamp())"#,
    "UPDATE creator_hiring_campaign c SET state = 'stopped' FROM creator_hiring_slot s
      WHERE c.slot_id = s.id AND s.post_id = $1::text AND s.state IN ('paused', 'cancelled', 'filled') AND c.state = 'active'",
    "UPDATE creator_hiring_invitation i SET state = CASE WHEN i.expires_at <= clock_timestamp() OR s.due_at <= clock_timestamp() THEN 'expired' ELSE 'cancelled' END
      FROM creator_hiring_slot s WHERE i.slot_id = s.id AND s.post_id = $1::text AND i.state IN ('unread', 'read', 'interested')
      AND (i.expires_at <= clock_timestamp() OR s.due_at <= clock_timestamp() OR s.state NOT IN ('open', 'matching'))",
    "UPDATE creator_hiring_slot s SET state = 'open', updated_at = now()
      WHERE s.post_id = $1::text AND s.state = 'reserved'
      AND NOT EXISTS (SELECT 1 FROM creator_hiring_commitment c WHERE c.slot_id = s.id AND c.state IN ('reserved', 'active'))",
    "UPDATE creator_hiring_outbox o SET state = 'failed' WHERE event_type = 'role-assignment-requested' AND state IN ('pending', 'processing')
      AND EXISTS (SELECT 1 FROM creator_hiring_commitment c JOIN creator_hiring_slot s ON s.id = c.slot_id WHERE c.id = o.aggregate_id AND s.post_id = $1::text AND c.state IN ('expired', 'cancelled'))",
];

const SELECT_CAMPAIGN_SQL: &str = r#"SELECT c.round, c.state,
  to_char((c.next_dispatch_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  (SELECT count(*)::int4 FROM creator_hiring_invitation i WHERE i.slot_id = c.slot_id)
  FROM creator_hiring_campaign c
  JOIN creator_hiring_slot s ON s.id = c.slot_id
  WHERE s.id = $1::text AND s.post_id = $2::text"#;
const LOCK_SLOT_SQL: &str = r#"SELECT revision, state, terms,
  to_char((starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_hiring_slot WHERE id = $1::text AND post_id = $2::text FOR UPDATE"#;
const ENSURE_CAMPAIGN_SQL: &str =
    "INSERT INTO creator_hiring_campaign (slot_id) VALUES ($1::text) ON CONFLICT DO NOTHING";
const LOCK_CAMPAIGN_SQL: &str = r#"SELECT round, state,
  to_char((next_dispatch_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_hiring_campaign WHERE slot_id = $1::text FOR UPDATE"#;

const CAMPAIGN_CANDIDATES_SQL: &str = r#"WITH matched AS MATERIALIZED (
  SELECT a.user_id, a.expires_at, c.capacity, statement_timestamp() AS now_ts
  FROM creator_hiring_availability a
  JOIN "user" u ON u.id = a.user_id AND u.status = 'active'
  JOIN creator_hiring_capacity c ON c.user_id = a.user_id
  WHERE $6::text::timestamptz > statement_timestamp()
    AND a.discoverable AND a.notification_opt_in
    AND a.expires_at > statement_timestamp() AND a.starts_at <= statement_timestamp()
    AND a.user_id <> $1::text
    AND EXISTS (SELECT 1 FROM "user" rec WHERE rec.id = $1::text AND rec.status = 'active')
    AND a.roles @> $2::jsonb AND a.tools @> $3::jsonb AND a.formats @> $4::jsonb
    AND a.starts_at <= $5::text::timestamptz AND a.ends_at >= $6::text::timestamptz
    AND a.min_rate <= $7::bigint AND a.rate_unit = $8::text
    AND NOT EXISTS (SELECT 1 FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id
      WHERE s.post_id = $9::text AND i.candidate_id = a.user_id)
    AND (SELECT count(*)::int4 FROM creator_hiring_invitation i
      WHERE i.candidate_id = a.user_id AND i.created_at > statement_timestamp() - interval '24 hours') < 5
    AND NOT EXISTS (SELECT 1 FROM creator_collab_application app
      WHERE app."postId" = $9::text AND app."userId" = a.user_id AND app.status = 'withdrawn')
    AND NOT EXISTS (SELECT 1 FROM member_message_block b
      WHERE (b."blockerId" = a.user_id AND b."blockedUserId" = $1::text)
         OR (b."blockerId" = $1::text AND b."blockedUserId" = a.user_id))
), occupied AS (
  SELECT cm.candidate_id,
    GREATEST(cm.starts_at, $5::text::timestamptz) AS starts_at,
    LEAST(cm.ends_at, $6::text::timestamptz) AS ends_at
  FROM creator_hiring_commitment cm JOIN matched m ON m.user_id = cm.candidate_id
  JOIN creator_hiring_slot s ON s.id = cm.slot_id JOIN creator_collab_post p ON p.id = s.post_id
  WHERE cm.starts_at < $6::text::timestamptz AND cm.ends_at > $5::text::timestamptz AND cm.ends_at > m.now_ts
    AND (cm.state = 'active' OR (cm.state = 'reserved' AND cm.hold_expires_at > m.now_ts
      AND p.status = 'open' AND NOT p.hidden AND p."deletedAt" IS NULL
      AND (p."deadlineAt" IS NULL OR p."deadlineAt" > m.now_ts)))
), events AS (
  SELECT candidate_id, starts_at AS at, 1 AS delta FROM occupied
  UNION ALL SELECT candidate_id, ends_at AS at, -1 AS delta FROM occupied
), loads AS (
  SELECT candidate_id, sum(sum(delta)) OVER (PARTITION BY candidate_id ORDER BY at) AS concurrent
  FROM events GROUP BY candidate_id, at
), peaks AS (
  SELECT candidate_id, max(concurrent)::int4 AS peak FROM loads GROUP BY candidate_id
)
SELECT m.user_id, to_char((m.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM matched m LEFT JOIN peaks pk ON pk.candidate_id = m.user_id
WHERE m.capacity > COALESCE(pk.peak, 0)
ORDER BY m.user_id COLLATE "C" LIMIT 30"#;

const ELIGIBLE_CHECK_SQL: &str = r#"SELECT a.roles, a.tools, a.formats, a.min_rate, a.rate_unit,
  a.discoverable, a.notification_opt_in, c.capacity,
  to_char((a.starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((a.ends_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((a.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_hiring_availability a
  JOIN "user" u ON u.id = a.user_id AND u.status = 'active'
  JOIN creator_hiring_capacity c ON c.user_id = a.user_id
  WHERE a.user_id = $1::text AND a.user_id <> $2::text
    AND EXISTS (SELECT 1 FROM "user" r WHERE r.id = $2::text AND r.status = 'active')
    AND NOT EXISTS (SELECT 1 FROM member_message_block b
      WHERE (b."blockerId" = $1::text AND b."blockedUserId" = $2::text)
         OR (b."blockerId" = $2::text AND b."blockedUserId" = $1::text))
  FOR SHARE OF u"#;
const SELECT_OVERLAP_INTERVALS_SQL: &str = r#"SELECT
  to_char((starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((ends_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_hiring_commitment
  WHERE candidate_id = $1::text AND ends_at > clock_timestamp()
    AND (state = 'active' OR (state = 'reserved' AND hold_expires_at > clock_timestamp() AND EXISTS (
      SELECT 1 FROM creator_hiring_slot s JOIN creator_collab_post p ON p.id = s.post_id
      WHERE s.id = creator_hiring_commitment.slot_id AND p.status = 'open' AND NOT p.hidden
        AND p."deletedAt" IS NULL AND (p."deadlineAt" IS NULL OR p."deadlineAt" > clock_timestamp()))))"#;
const INVITE_COUNTS_SQL: &str = "SELECT
  (SELECT count(*)::int4 FROM creator_hiring_invitation WHERE candidate_id = $1::text AND created_at > now() - interval '24 hours'),
  (SELECT count(*)::int4 FROM creator_hiring_invitation WHERE recruiter_id = $2::text AND created_at > now() - interval '24 hours'),
  (SELECT count(*)::int4 FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE s.post_id = $3::text),
  (SELECT count(*)::int4 FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE s.post_id = $3::text AND i.candidate_id = $1::text)";
const INSERT_INVITATION_SQL: &str = "INSERT INTO creator_hiring_invitation
  (id, slot_id, candidate_id, recruiter_id, expires_at)
  VALUES ($1::text, $2::text, $3::text, $4::text,
    LEAST($5::text::timestamptz, $6::text::timestamptz, clock_timestamp() + interval '2 hours'))";
const UPDATE_CAMPAIGN_AFTER_ROUND_SQL: &str = "UPDATE creator_hiring_campaign
  SET round = $2::int4, state = $3::text, next_dispatch_at = clock_timestamp() + $4::bigint * interval '1 millisecond'
  WHERE slot_id = $1::text";
const STOP_CAMPAIGN_SQL: &str = "UPDATE creator_hiring_campaign SET state = 'stopped' WHERE slot_id = $1::text";
const CANCEL_SLOT_INVITATIONS_SQL: &str =
    "UPDATE creator_hiring_invitation SET state = 'cancelled' WHERE slot_id = $1::text AND state IN ('unread', 'read', 'interested')";

const LIST_INVITATIONS_SQL: &str = r#"SELECT i.id, i.slot_id, s.post_id, p.title, s.terms->>'role', i.state,
  to_char((i.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((i.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  to_char((s.due_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  (p.status <> 'open' OR p.hidden OR COALESCE(p."deadlineAt" <= clock_timestamp(), false) OR s.state NOT IN ('open', 'matching'))
  FROM creator_hiring_invitation i
  JOIN creator_hiring_slot s ON s.id = i.slot_id
  JOIN creator_collab_post p ON p.id = s.post_id
  JOIN "user" u ON u.id = i.recruiter_id AND u.status = 'active'
  WHERE i.candidate_id = $1::text AND p."deletedAt" IS NULL
    AND NOT EXISTS (SELECT 1 FROM member_message_block b
      WHERE (b."blockerId" = $1::text AND b."blockedUserId" = i.recruiter_id)
         OR (b."blockerId" = i.recruiter_id AND b."blockedUserId" = $1::text))
  ORDER BY i.created_at DESC, i.id LIMIT 100"#;
const SELECT_INVITATION_REF_SQL: &str =
    "SELECT s.post_id, i.candidate_id, i.slot_id FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE i.id = $1::text";
const LOCK_INVITATION_SQL: &str = r#"SELECT state, to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_hiring_invitation WHERE id = $1::text AND candidate_id = $2::text FOR UPDATE"#;
const LOCK_POST_INVITATIONS_SQL: &str = r#"SELECT i.id FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE s.post_id = $1::text AND i.state IN ('unread', 'read', 'interested') ORDER BY i.id COLLATE "C" FOR UPDATE OF i"#;
const LOCK_SLOT_INVITATIONS_SQL: &str = r#"SELECT i.id FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE i.slot_id = $1::text AND s.post_id = $2::text AND i.state IN ('unread', 'read', 'interested') ORDER BY i.id COLLATE "C" FOR UPDATE OF i"#;
const LOCK_CANDIDATE_INVITATIONS_SQL: &str = r#"SELECT id FROM creator_hiring_invitation WHERE candidate_id = $2::text AND (id = $1::text OR state IN ('unread', 'read', 'interested')) ORDER BY id COLLATE "C" FOR UPDATE"#;
const OPT_OUT_AVAILABILITY_SQL: &str =
    "UPDATE creator_hiring_availability SET notification_opt_in = false, revision = revision + 1 WHERE user_id = $1::text";
const CANCEL_ALL_USER_INVITATIONS_SQL: &str =
    "UPDATE creator_hiring_invitation SET state = 'cancelled' WHERE candidate_id = $1::text AND state IN ('unread', 'read', 'interested')";
const UPDATE_INVITATION_STATE_SQL: &str = "UPDATE creator_hiring_invitation SET state = $2::text WHERE id = $1::text";

// claim_token은 절대 SELECT 프로젝션에 포함하지 않는다.
const SELECT_JOB_PUBLIC_SQL: &str = r#"SELECT id, generation, terms_revision, requested_mode, status, attempts,
  to_char((next_execution_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  CASE WHEN lease_until IS NULL THEN NULL ELSE to_char((lease_until AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END,
  terminal_reason,
  to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  FROM creator_hiring_campaign_job WHERE slot_id = $1::text AND post_id = $2::text"#;
const RECONCILE_JOBS_SQL: &str = r#"UPDATE creator_hiring_campaign_job j
  SET status = CASE WHEN s.due_at <= clock_timestamp() OR p."deadlineAt" <= clock_timestamp() THEN 'expired' ELSE 'stopped' END,
      terminal_reason = 'authority-changed', claim_token = NULL, lease_until = NULL, updated_at = clock_timestamp()
  FROM creator_hiring_slot s, creator_collab_post p, "user" u, creator_hiring_campaign a
  WHERE j.post_id = $1::text AND s.id = j.slot_id AND p.id = j.post_id AND u.id = j.recruiter_id AND a.slot_id = j.slot_id
    AND j.status IN ('queued', 'processing')
    AND (s.revision <> j.terms_revision OR p.version <> j.post_version OR s.state NOT IN ('open', 'matching')
      OR p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR u.status <> 'active'
      OR a.state = 'stopped' OR s.due_at <= clock_timestamp() OR p."deadlineAt" <= clock_timestamp())"#;
const LOCK_JOB_STATUS_SQL: &str =
    "SELECT id, status FROM creator_hiring_campaign_job WHERE slot_id = $1::text FOR UPDATE";
const ACTIVATE_CAMPAIGN_SQL: &str = "UPDATE creator_hiring_campaign SET state = 'active' WHERE slot_id = $1::text";
const UPSERT_JOB_SQL: &str = "INSERT INTO creator_hiring_campaign_job
  (id, slot_id, post_id, recruiter_id, terms_revision, post_version, next_round, next_execution_at)
  VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4, $6::int4, $7::int4, $8::text::timestamptz)
  ON CONFLICT (slot_id) DO UPDATE SET
    generation = creator_hiring_campaign_job.generation + 1,
    terms_revision = EXCLUDED.terms_revision, post_version = EXCLUDED.post_version,
    next_round = EXCLUDED.next_round, next_execution_at = EXCLUDED.next_execution_at,
    status = 'queued', attempts = 0, lease_until = NULL, claim_token = NULL,
    terminal_reason = NULL, updated_at = clock_timestamp()";
const STOP_JOB_SQL: &str = "UPDATE creator_hiring_campaign_job
  SET status = 'stopped', terminal_reason = 'recruiter-stopped', claim_token = NULL, lease_until = NULL, updated_at = clock_timestamp()
  WHERE slot_id = $1::text AND post_id = $2::text AND status IN ('queued', 'processing', 'failed')";
const STOP_CAMPAIGN_IF_POST_SQL: &str = "UPDATE creator_hiring_campaign SET state = 'stopped'
  WHERE slot_id = $1::text AND EXISTS (SELECT 1 FROM creator_hiring_slot s WHERE s.id = $1::text AND s.post_id = $2::text)";
const CANCEL_INVITATIONS_IF_POST_SQL: &str = "UPDATE creator_hiring_invitation SET state = 'cancelled'
  WHERE slot_id = $1::text AND state IN ('unread', 'read', 'interested')
    AND EXISTS (SELECT 1 FROM creator_hiring_slot s WHERE s.id = $1::text AND s.post_id = $2::text)";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct HiringAutomationConfig { pub enabled: bool, pub supported: bool }

impl HiringAutomationConfig {
    pub fn from_env() -> Self {
        Self::for_mode(std::env::var("CREATOR_HIRING_AUTOMATION").ok().as_deref())
    }
    pub fn for_mode(mode: Option<&str>) -> Self {
        match mode {
            Some("in-app-v1") => Self { enabled: true, supported: true },
            None | Some("") | Some("off") => Self { enabled: false, supported: true },
            Some(_) => Self { enabled: false, supported: false },
        }
    }
}

#[derive(Debug, Clone)]
pub struct StartAutomationInput {
    pub mutation_id: String,
    pub expected_revision: i32,
    pub expected_post_version: i32,
    pub mode: String,
}

struct PostLock { owner_id: String, version: i32, status: String, hidden: bool, past_deadline: bool }
struct SlotTermsRef { role: String, tools: Vec<String>, formats: Vec<String>, starts_at: String, due_at: String, starts_ms: u64, due_ms: u64, max_rate: i64, rate_unit: String }

fn new_uuid_v4() -> String {
    let mut out = [0_u8; 36];
    write_uuid_v4_bytes(&mut out);
    String::from_utf8(out.to_vec()).unwrap_or_default()
}
fn bad_input() -> PgRwError { PgRwError::BadRequest("입력 항목의 형식과 길이를 확인해 주세요.".into()) }
fn conflict_code(code: &str, message: &str) -> PgRwError {
    PgRwError::Conflict { code: Some(code.into()), message: message.into(), details: None }
}
fn automation_disabled_err() -> PgRwError {
    PgRwError::Unavailable("자동 초대가 운영 설정에서 활성화되지 않았어요. 수동 초대를 이용해 주세요.".into())
}
fn unavailable_redacted(err: &tokio_postgres::Error) -> PgRwError {
    let _redacted = redact_pg_error_text(&err.to_string(), "");
    PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into())
}
fn map_pg_sqlstate(code: &str) -> Option<PgRwError> {
    match code {
        "23505" => Some(conflict_code("hiring_conflict", "요청이 현재 상태와 충돌했어요. 다시 확인해 주세요.")),
        "23503" => Some(PgRwError::NotFound("연결된 대상을 찾을 수 없어요.".into())),
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "23514" => Some(bad_input()),
        "40P01" | "40001" | "55P03" => Some(conflict_code("CONCURRENT_MODIFICATION", "요청 상태가 바뀌었어요. 잠시 후 다시 시도해 주세요.")),
        _ => None,
    }
}
fn map_pg_error(err: tokio_postgres::Error) -> PgRwError { err.as_db_error().and_then(|db| map_pg_sqlstate(db.code().code())).unwrap_or_else(|| unavailable_redacted(&err)) }
fn decode_err(err: tokio_postgres::Error) -> PgRwError { unavailable_redacted(&err) }
fn check_uuid(raw: &str) -> Result<&str, PgRwError> {
    let b = raw.as_bytes();
    if b.len() == 36 && b.iter().enumerate().all(|(i, &c)| if matches!(i, 8 | 13 | 18 | 23) { c == b'-' } else { c.is_ascii_hexdigit() }) { Ok(raw) } else { Err(bad_input()) }
}
fn parse_ms(raw: &str) -> Result<u64, PgRwError> {
    parse_iso8601_ms(raw).and_then(|v| u64::try_from(v).ok()).ok_or_else(bad_input)
}
fn canonical_digest(v: &Value) -> String {
    fn sort(v: &Value) -> Value {
        match v {
            Value::Array(a) => Value::Array(a.iter().map(sort).collect()),
            Value::Object(o) => {
                let mut pairs: Vec<_> = o.iter().collect();
                pairs.sort_by(|a, b| a.0.cmp(b.0));
                let mut m = Map::with_capacity(pairs.len());
                for (k, val) in pairs { m.insert(k.clone(), sort(val)); }
                Value::Object(m)
            }
            other => other.clone(),
        }
    }
    sha256_hex(serde_json::to_string(&sort(v)).unwrap_or_default().as_bytes())
}

fn extract_slot_terms(v: &Value) -> Result<SlotTermsRef, PgRwError> {
    if v.get("compensation").and_then(Value::as_str) == Some("revenue-share") {
        return Err(conflict_code("hiring_invalid_terms", "지원하지 않거나 유효하지 않은 보수 조건이에요."));
    }
    let s_arr = |k: &str| v.get(k).and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect::<Vec<_>>()).ok_or_else(bad_input);
    let role = v.get("role").and_then(Value::as_str).ok_or_else(bad_input)?.to_string();
    let starts_at = v.get("startsAt").and_then(Value::as_str).ok_or_else(bad_input)?.to_string();
    let due_at = v.get("dueAt").and_then(Value::as_str).ok_or_else(bad_input)?.to_string();
    let max_rate = v.get("maxRate").and_then(Value::as_u64).ok_or_else(bad_input)? as i64;
    let rate_unit = v.get("rateUnit").and_then(Value::as_str).ok_or_else(bad_input)?.to_string();
    Ok(SlotTermsRef {
        role, tools: s_arr("tools")?, formats: s_arr("formats")?,
        starts_ms: parse_ms(&starts_at)?, due_ms: parse_ms(&due_at)?, starts_at, due_at, max_rate, rate_unit,
    })
}

fn peak_overlap(intervals: &[(u64, u64)], window: (u64, u64)) -> i32 {
    let mut events: Vec<(u64, i32)> = Vec::with_capacity(intervals.len() * 2);
    for &(s, e) in intervals {
        let (st, en) = (s.max(window.0), e.min(window.1));
        if st < en { events.push((st, 1)); events.push((en, -1)); }
    }
    events.sort_unstable_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    let (mut active, mut peak) = (0_i32, 0_i32);
    for (_, d) in events { active += d; if active > peak { peak = active; } }
    peak
}

async fn begin_ready(client: &PgRwClient<'_>, require_auto: bool) -> Result<(), PgRwError> {
    client.execute(SET_LOCK_TIMEOUT_SQL, &[]).await.map_err(map_pg_error)?;
    client.query_opt(if require_auto { REQUIRE_AUTO_READY_SQL } else { REQUIRE_READY_SQL }, &[]).await.map_err(map_pg_error)?;
    Ok(())
}
async fn require_active(client: &PgRwClient<'_>, user_id: &str) -> Result<(), PgRwError> {
    if user_id.is_empty() || client.query_opt(REQUIRE_ACTIVE_USER_SQL, &[&user_id]).await.map_err(map_pg_error)?.is_none() {
        return Err(PgRwError::Unauthorized("사용 가능한 계정으로 로그인해 주세요.".into()));
    }
    Ok(())
}
async fn advisory_lock(client: &PgRwClient<'_>, key: &str) -> Result<(), PgRwError> {
    client.query_opt(ADVISORY_LOCK_SQL, &[&key]).await.map_err(map_pg_error)?;
    Ok(())
}
async fn lock_post(client: &PgRwClient<'_>, post_id: &str) -> Result<PostLock, PgRwError> {
    let r = client.query_opt(LOCK_POST_SQL, &[&post_id]).await.map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("공고를 찾을 수 없어요.".into()))?;
    Ok(PostLock { owner_id: r.try_get(1).map_err(decode_err)?, version: r.try_get(2).map_err(decode_err)?, status: r.try_get(3).map_err(decode_err)?, hidden: r.try_get(4).map_err(decode_err)?, past_deadline: r.try_get(5).map_err(decode_err)? })
}
fn require_owner(post: &PostLock, actor: &str) -> Result<(), PgRwError> {
    if post.owner_id != actor { Err(PgRwError::Forbidden("공고 작성자만 관리할 수 있어요.".into())) } else { Ok(()) }
}
fn ensure_open(status: &str, hidden: bool, past_deadline: bool) -> Result<(), PgRwError> {
    if hidden { return Err(PgRwError::NotFound("공고를 찾을 수 없어요.".into())); }
    if status != "open" || past_deadline { return Err(conflict_code("hiring_post_closed", "모집이 마감되었어요.")); }
    Ok(())
}
async fn ensure_current_open(client: &PgRwClient<'_>, post_id: &str, due_ms: u64) -> Result<(), PgRwError> {
    let r = client.query_opt(CHECK_CURRENT_OPEN_SQL, &[&post_id]).await.map_err(map_pg_error)?
        .ok_or_else(|| PgRwError::NotFound("공고를 찾을 수 없어요.".into()))?;
    ensure_open(&r.try_get::<_, String>(0).map_err(decode_err)?, r.try_get::<_, bool>(1).map_err(decode_err)?, r.try_get::<_, bool>(2).map_err(decode_err)?)?;
    let now_ms = parse_ms(&r.try_get::<_, String>(3).map_err(decode_err)?)?;
    if due_ms <= now_ms { return Err(conflict_code("hiring_task_elapsed", "작업 납기일이 지났어요. 모집 조건을 다시 확인해 주세요.")); }
    Ok(())
}
async fn expire_holds_range(client: &PgRwClient<'_>, post_id: &str, idxs: &[usize]) -> Result<(), PgRwError> {
    for &i in idxs {
        if i == 4 { client.query(LOCK_POST_INVITATIONS_SQL, &[&post_id]).await.map_err(map_pg_error)?; }
        client.execute(EXPIRE_HOLDS_SQLS[i], &[&post_id]).await.map_err(map_pg_error)?;
    }
    Ok(())
}
async fn expire_holds(client: &PgRwClient<'_>, post_id: &str) -> Result<(), PgRwError> { expire_holds_range(client, post_id, &[0, 1, 2, 3, 4, 5, 6, 7, 8]).await }
async fn lock_capacities(client: &PgRwClient<'_>, ids: &[String]) -> Result<(), PgRwError> {
    let mut sorted = ids.to_vec();
    sorted.sort_unstable_by(|a, b| a.as_bytes().cmp(b.as_bytes()));
    sorted.dedup();
    if sorted.is_empty() { return Ok(()); }
    client.execute(INSERT_CAPACITIES_SQL, &[&sorted]).await.map_err(map_pg_error)?;
    client.query(LOCK_CAPACITIES_SQL, &[&sorted]).await.map_err(map_pg_error)?;
    Ok(())
}
async fn prior_receipt(client: &PgRwClient<'_>, actor: &str, action: &str, mid: &str, digest: &str) -> Result<Option<Value>, PgRwError> {
    let Some(r) = client.query_opt(SELECT_RECEIPT_SQL, &[&actor, &action, &mid]).await.map_err(map_pg_error)? else { return Ok(None) };
    if r.try_get::<_, String>(0).map_err(decode_err)? != digest {
        return Err(conflict_code("hiring_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요."));
    }
    Ok(Some(r.try_get(1).map_err(decode_err)?))
}
async fn is_eligible(client: &PgRwClient<'_>, recruiter: &str, candidate: &str, terms: &SlotTermsRef) -> Result<bool, PgRwError> {
    let Some(r) = client.query_opt(ELIGIBLE_CHECK_SQL, &[&candidate, &recruiter]).await.map_err(map_pg_error)? else { return Ok(false) };
    let (roles, tools, formats): (Value, Value, Value) = (r.try_get(0).map_err(decode_err)?, r.try_get(1).map_err(decode_err)?, r.try_get(2).map_err(decode_err)?);
    let (min_rate, rate_unit): (i64, String) = (r.try_get(3).map_err(decode_err)?, r.try_get(4).map_err(decode_err)?);
    let (discoverable, opt_in, cap): (bool, bool, i32) = (r.try_get(5).map_err(decode_err)?, r.try_get(6).map_err(decode_err)?, r.try_get(7).map_err(decode_err)?);
    let (a_start, a_end, a_exp, now_ms) = (parse_ms(&r.try_get::<_, String>(8).map_err(decode_err)?)?, parse_ms(&r.try_get::<_, String>(9).map_err(decode_err)?)?, parse_ms(&r.try_get::<_, String>(10).map_err(decode_err)?)?, parse_ms(&r.try_get::<_, String>(11).map_err(decode_err)?)?);
    let has = |arr: &Value, needle: &str| arr.as_array().is_some_and(|a| a.iter().any(|x| x.as_str() == Some(needle)));
    if !discoverable || !opt_in || rate_unit != terms.rate_unit || min_rate > terms.max_rate
        || terms.due_ms <= now_ms || a_start > now_ms || a_exp <= now_ms || a_start > terms.starts_ms || a_end < terms.due_ms
        || !has(&roles, &terms.role) || !terms.tools.iter().all(|t| has(&tools, t)) || !terms.formats.iter().all(|f| has(&formats, f))
    {
        return Ok(false);
    }
    let rows = client.query(SELECT_OVERLAP_INTERVALS_SQL, &[&candidate]).await.map_err(map_pg_error)?;
    let mut intervals = Vec::with_capacity(rows.len());
    for row in rows {
        intervals.push((parse_ms(&row.try_get::<_, String>(0).map_err(decode_err)?)?, parse_ms(&row.try_get::<_, String>(1).map_err(decode_err)?)?));
    }
    Ok(cap > peak_overlap(&intervals, (terms.starts_ms, terms.due_ms)))
}

/// 1. `GET /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign`
pub fn get_campaign(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str) -> Result<Value, PgRwError> {
    let (post_id, slot_id, actor) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        expire_holds(&client, &post_id).await?;
        let Some(r) = client.query_opt(SELECT_CAMPAIGN_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)? else { return Ok(Value::Null) };
        let state: String = r.try_get(1).map_err(decode_err)?;
        let next_at: Option<String> = if state == "active" { Some(r.try_get(2).map_err(decode_err)?) } else { None };
        Ok(json!({
            "slotId": slot_id, "round": r.try_get::<_, i32>(0).map_err(decode_err)?,
            "state": state, "nextDispatchAt": next_at,
            "invitedCount": r.try_get::<_, i32>(3).map_err(decode_err)?, "automaticDispatchEnabled": false,
        }))
    }))
}

/// 2. `POST /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign/dispatch`
pub fn dispatch_campaign(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str, mutation_id: &str) -> Result<Value, PgRwError> {
    let post_id = check_uuid(post_id)?.to_string();
    let slot_id = check_uuid(slot_id)?.to_string();
    let mutation_id = check_uuid(mutation_id)?.to_string();
    let action = format!("campaign:{slot_id}");
    let digest = canonical_digest(&json!({ "slotId": slot_id }));
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        // 전역 잠금 순서: user FOR SHARE -> post FOR UPDATE -> advisory -> slot/campaign FOR UPDATE -> capacity (ID 오름차순) -> invitation (id 오름차순).
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        advisory_lock(&client, &format!("hiring-receipt:{actor}:{action}:{mutation_id}")).await?;
        if let Some(prev) = prior_receipt(&client, &actor, &action, &mutation_id, &digest).await? { return Ok(prev); }
        ensure_open(&post.status, post.hidden, post.past_deadline)?;
        expire_holds_range(&client, &post_id, &[0, 1, 2, 3, 7, 8]).await?;
        advisory_lock(&client, &format!("hiring-campaign:{actor}")).await?;
        let sr = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?
            .ok_or_else(|| conflict_code("hiring_campaign_slot_closed", "초대 가능한 모집 자리가 아니에요."))?;
        let slot_state: String = sr.try_get(1).map_err(decode_err)?;
        if !matches!(slot_state.as_str(), "open" | "matching") {
            return Err(conflict_code("hiring_campaign_slot_closed", "초대 가능한 모집 자리가 아니에요."));
        }
        let terms = extract_slot_terms(&sr.try_get::<_, Value>(2).map_err(decode_err)?)?;
        ensure_current_open(&client, &post_id, terms.due_ms).await?;
        client.execute(ENSURE_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        let cr = client.query_opt(LOCK_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?;
        let round: i32 = cr.try_get(0).map_err(decode_err)?;
        let camp_state: String = cr.try_get(1).map_err(decode_err)?;
        let next_ms = parse_ms(&cr.try_get::<_, String>(2).map_err(decode_err)?)?;
        let now_ms = parse_ms(&cr.try_get::<_, String>(3).map_err(decode_err)?)?;
        if camp_state != "active" || !(0..2).contains(&round) || next_ms > now_ms {
            return Err(conflict_code("hiring_campaign_not_ready", "다음 초대 시간이 아니거나 캠페인이 종료되었어요."));
        }
        let (roles_j, tools_j, formats_j) = (json!([terms.role]), Value::from(terms.tools.clone()), Value::from(terms.formats.clone()));
        let rows = client.query(CAMPAIGN_CANDIDATES_SQL, &[&actor, &roles_j, &tools_j, &formats_j, &terms.starts_at, &terms.due_at, &terms.max_rate, &terms.rate_unit, &post_id]).await.map_err(map_pg_error)?;
        let mut cands: Vec<(String, String)> = Vec::with_capacity(rows.len());
        for row in rows {
            cands.push((row.try_get(0).map_err(decode_err)?, row.try_get(1).map_err(decode_err)?));
        }
        cands.sort_unstable_by(|a, b| a.0.as_bytes().cmp(b.0.as_bytes()));
        let cand_ids: Vec<String> = cands.iter().map(|(id, _)| id.clone()).collect();
        lock_capacities(&client, &cand_ids).await?;
        expire_holds_range(&client, &post_id, &[4, 5, 6]).await?;

        let round_cap = CAMPAIGN_ROUNDS[round as usize];
        let mut sent = 0_usize;
        for (cand_id, cand_exp_iso) in cands {
            if sent >= round_cap { break; }
            if !is_eligible(&client, &actor, &cand_id, &terms).await? { continue; }
            let cnt = client.query_opt(INVITE_COUNTS_SQL, &[&cand_id, &actor, &post_id]).await.map_err(map_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?;
            let (cand_d, rec_d, post_t, dup): (i32, i32, i32, i32) = (cnt.try_get(0).map_err(decode_err)?, cnt.try_get(1).map_err(decode_err)?, cnt.try_get(2).map_err(decode_err)?, cnt.try_get(3).map_err(decode_err)?);
            if rec_d >= RECRUITER_DAILY_LIMIT || post_t >= POST_TOTAL_LIMIT { break; }
            if cand_d >= CANDIDATE_DAILY_LIMIT || dup > 0 { continue; }
            ensure_current_open(&client, &post_id, terms.due_ms).await?;
            client.execute(INSERT_INVITATION_SQL, &[&new_uuid_v4(), &slot_id, &cand_id, &actor, &cand_exp_iso, &terms.due_at]).await.map_err(map_pg_error)?;
            sent += 1;
        }
        ensure_current_open(&client, &post_id, terms.due_ms).await?;
        let next_round = round + 1;
        let next_state = if next_round >= 2 { "completed" } else { "active" };
        client.execute(UPDATE_CAMPAIGN_AFTER_ROUND_SQL, &[&slot_id, &next_round, &next_state, &SECOND_ROUND_DELAY_MS]).await.map_err(map_pg_error)?;
        let result = json!({ "sent": sent, "round": next_round, "state": next_state, "automaticDispatchEnabled": false });
        client.execute(INSERT_RECEIPT_SQL, &[&actor, &action, &mutation_id, &digest, &result]).await.map_err(map_pg_error)?;
        Ok(result)
    }))
}

/// 3. `POST /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign/stop`
pub fn stop_campaign(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str) -> Result<Value, PgRwError> {
    let (post_id, slot_id, actor) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        if client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?.is_none() {
            return Err(PgRwError::NotFound("모집 자리를 찾을 수 없어요.".into()));
        }
        client.execute(STOP_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        client.query(LOCK_SLOT_INVITATIONS_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        client.execute(CANCEL_SLOT_INVITATIONS_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        Ok(crate::http_types::json_ok())
    }))
}

/// 4. `GET /api/collaborations/hiring/invitations`
pub fn list_invitations(pool: &PgRwPool, actor: &str) -> Result<Value, PgRwError> {
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        require_active(&client, &actor).await?;
        let rows = client.query(LIST_INVITATIONS_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for r in rows {
            let raw_state: String = r.try_get(5).map_err(decode_err)?;
            let exp_iso: String = r.try_get(6).map_err(decode_err)?;
            let now_ms = parse_ms(&r.try_get::<_, String>(8).map_err(decode_err)?)?;
            let due_ms = parse_ms(&r.try_get::<_, String>(9).map_err(decode_err)?)?;
            let unavailable: bool = r.try_get(10).map_err(decode_err)?;
            let exp_ms = parse_ms(&exp_iso)?;
            let eff_state = if matches!(raw_state.as_str(), "unread" | "read" | "interested") {
                if unavailable { "cancelled" } else if exp_ms <= now_ms || due_ms <= now_ms { "expired" } else { raw_state.as_str() }
            } else {
                raw_state.as_str()
            };
            items.push(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?, "slotId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "postId": r.try_get::<_, String>(2).map_err(decode_err)?, "title": r.try_get::<_, String>(3).map_err(decode_err)?,
                "role": r.try_get::<_, String>(4).map_err(decode_err)?, "state": eff_state,
                "expiresAt": exp_iso, "createdAt": r.try_get::<_, String>(7).map_err(decode_err)?,
            }));
        }
        Ok(Value::Array(items))
    }))
}

/// 5. `PATCH /api/collaborations/hiring/invitations/:id`
pub fn respond_invitation(pool: &PgRwPool, actor: &str, invitation_id: &str, action: &str) -> Result<Value, PgRwError> {
    let inv_id = check_uuid(invitation_id)?.to_string();
    if !matches!(action, "read" | "interested" | "declined" | "stop") { return Err(bad_input()); }
    let (actor, action) = (actor.to_string(), action.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        require_active(&client, &actor).await?;
        let Some(ref_r) = client.query_opt(SELECT_INVITATION_REF_SQL, &[&inv_id]).await.map_err(map_pg_error)? else {
            return Err(PgRwError::NotFound("내 초대를 찾을 수 없어요.".into()));
        };
        let (post_id, cand_id, slot_id): (String, String, String) = (ref_r.try_get(0).map_err(decode_err)?, ref_r.try_get(1).map_err(decode_err)?, ref_r.try_get(2).map_err(decode_err)?);
        if cand_id != actor { return Err(PgRwError::NotFound("내 초대를 찾을 수 없어요.".into())); }
        let post = lock_post(&client, &post_id).await?;
        lock_capacities(&client, std::slice::from_ref(&actor)).await?;
        let slot_opt = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        if action == "stop" {
            let locked = client.query(LOCK_CANDIDATE_INVITATIONS_SQL, &[&inv_id, &actor]).await.map_err(map_pg_error)?;
            let mut found = false;
            for r in locked { found |= r.try_get::<_, String>(0).map_err(decode_err)? == inv_id; }
            if !found { return Err(conflict_code("hiring_invitation_closed", "만료되었거나 종료된 초대예요.")); }
            client.execute(OPT_OUT_AVAILABILITY_SQL, &[&actor]).await.map_err(map_pg_error)?;
            client.execute(CANCEL_ALL_USER_INVITATIONS_SQL, &[&actor]).await.map_err(map_pg_error)?;
        } else {
            let inv_r = client.query_opt(LOCK_INVITATION_SQL, &[&inv_id, &actor]).await.map_err(map_pg_error)?
                .ok_or_else(|| conflict_code("hiring_invitation_closed", "만료되었거나 종료된 초대예요."))?;
            let cur_state: String = inv_r.try_get(0).map_err(decode_err)?;
            let exp_ms = parse_ms(&inv_r.try_get::<_, String>(1).map_err(decode_err)?)?;
            let now_ms = parse_ms(&inv_r.try_get::<_, String>(2).map_err(decode_err)?)?;
            if exp_ms <= now_ms || !matches!(cur_state.as_str(), "unread" | "read" | "interested") {
                return Err(conflict_code("hiring_invitation_closed", "만료되었거나 종료된 초대예요."));
            }
            if action != "declined" {
                ensure_open(&post.status, post.hidden, post.past_deadline)?;
                let eligible = match slot_opt {
                    Some(sr) => {
                        let st: String = sr.try_get(1).map_err(decode_err)?;
                        matches!(st.as_str(), "open" | "matching")
                            && is_eligible(&client, &post.owner_id, &actor, &extract_slot_terms(&sr.try_get::<_, Value>(2).map_err(decode_err)?)?).await?
                    }
                    None => false,
                };
                if !eligible { return Err(PgRwError::Forbidden("초대 동의 또는 현재 조건을 확인해 주세요.".into())); }
            }
            let next_state = if action == "read" && cur_state == "interested" { "interested" } else { action.as_str() };
            client.execute(UPDATE_INVITATION_STATE_SQL, &[&inv_id, &next_state]).await.map_err(map_pg_error)?;
        }
        Ok(json!({ "ok": true, "termsAccepted": false, "documentAccessGranted": false }))
    }))
}

/// 6. `GET /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign/automation`
///
/// 자동화가 꺼져 있어도 기존 작업 상태 조회·중지를 허용한다 (`claim_token` 미노출).
pub fn get_automation(
    pool: &PgRwPool,
    actor: &str,
    post_id: &str,
    slot_id: &str,
    config: HiringAutomationConfig,
) -> Result<Value, PgRwError> {
    let (post_id, slot_id, actor) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, false).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        let installed: bool = client.query_opt(CHECK_AUTO_INSTALLED_SQL, &[]).await.map_err(map_pg_error)?
            .map(|r| r.try_get(0).map_err(decode_err)).transpose()?.unwrap_or(false);
        if !installed {
            return Ok(json!({ "enabled": false, "supported": config.supported, "job": Value::Null }));
        }
        client.query_opt(REQUIRE_AUTO_READY_SQL, &[]).await.map_err(map_pg_error)?;
        client.execute(RECONCILE_JOBS_SQL, &[&post_id]).await.map_err(map_pg_error)?;
        let job_json = match client.query_opt(SELECT_JOB_PUBLIC_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)? {
            Some(r) => json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?,
                "generation": r.try_get::<_, i32>(1).map_err(decode_err)?,
                "termsRevision": r.try_get::<_, i32>(2).map_err(decode_err)?,
                "mode": r.try_get::<_, String>(3).map_err(decode_err)?,
                "status": r.try_get::<_, String>(4).map_err(decode_err)?,
                "attempts": r.try_get::<_, i32>(5).map_err(decode_err)?,
                "nextExecutionAt": r.try_get::<_, String>(6).map_err(decode_err)?,
                "leaseUntil": r.try_get::<_, Option<String>>(7).map_err(decode_err)?,
                "terminalReason": r.try_get::<_, Option<String>>(8).map_err(decode_err)?,
                "updatedAt": r.try_get::<_, String>(9).map_err(decode_err)?,
            }),
            None => Value::Null,
        };
        Ok(json!({ "enabled": config.enabled && config.supported, "supported": config.supported, "job": job_json }))
    }))
}

/// 7. `POST /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign/automation/start`
///
/// `CREATOR_HIRING_AUTOMATION != "in-app-v1"`이면 DB 진입 전 503 fail-closed로 거절한다.
pub fn start_automation(
    pool: &PgRwPool,
    actor: &str,
    post_id: &str,
    slot_id: &str,
    input: StartAutomationInput,
    config: HiringAutomationConfig,
) -> Result<Value, PgRwError> {
    if !config.enabled || !config.supported { return Err(automation_disabled_err()); }
    let post_id = check_uuid(post_id)?.to_string();
    let slot_id = check_uuid(slot_id)?.to_string();
    let mutation_id = check_uuid(&input.mutation_id)?.to_string();
    if input.mode != "automatic" || !(0..=2_147_483_646).contains(&input.expected_revision) || !(0..=2_147_483_646).contains(&input.expected_post_version) {
        return Err(bad_input());
    }
    let action = format!("auto-start:{slot_id}");
    let digest = canonical_digest(&json!({
        "mutationId": mutation_id, "expectedRevision": input.expected_revision,
        "expectedPostVersion": input.expected_post_version, "mode": "automatic",
    }));
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, true).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        ensure_open(&post.status, post.hidden, post.past_deadline)?;
        advisory_lock(&client, &format!("hiring-receipt:{actor}:{action}:{mutation_id}")).await?;
        if let Some(prev) = prior_receipt(&client, &actor, &action, &mutation_id, &digest).await? { return Ok(prev); }
        let sr = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?
            .ok_or_else(|| conflict_code("hiring_auto_terms_changed", "모집 조건이 변경되었어요. 새 조건을 확인하고 다시 동의해 주세요."))?;
        let (slot_rev, slot_state): (i32, String) = (sr.try_get(0).map_err(decode_err)?, sr.try_get(1).map_err(decode_err)?);
        let due_ms = parse_ms(&sr.try_get::<_, String>(4).map_err(decode_err)?)?;
        if slot_rev != input.expected_revision || post.version != input.expected_post_version || !matches!(slot_state.as_str(), "open" | "matching") {
            return Err(conflict_code("hiring_auto_terms_changed", "모집 조건이 변경되었어요. 새 조건을 확인하고 다시 동의해 주세요."));
        }
        ensure_current_open(&client, &post_id, due_ms).await?;
        client.execute(ENSURE_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        let cr = client.query_opt(LOCK_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?
            .ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?;
        let (camp_round, next_exec_iso): (i32, String) = (cr.try_get(0).map_err(decode_err)?, cr.try_get(2).map_err(decode_err)?);
        if camp_round >= 2 { return Err(conflict_code("hiring_auto_completed", "두 차례 초대를 모두 실행했어요.")); }
        let existing = client.query_opt(LOCK_JOB_STATUS_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        let job_id = match existing {
            Some(jr) => {
                let st: String = jr.try_get(1).map_err(decode_err)?;
                if matches!(st.as_str(), "queued" | "processing") {
                    return Err(conflict_code("hiring_auto_running", "자동 초대가 이미 진행 중이에요."));
                }
                jr.try_get(0).map_err(decode_err)?
            }
            None => new_uuid_v4(),
        };
        client.execute(ACTIVATE_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        client.execute(UPSERT_JOB_SQL, &[&job_id, &slot_id, &post_id, &actor, &slot_rev, &post.version, &camp_round, &next_exec_iso]).await.map_err(map_pg_error)?;
        let result = json!({ "id": job_id });
        client.execute(INSERT_RECEIPT_SQL, &[&actor, &action, &mutation_id, &digest, &result]).await.map_err(map_pg_error)?;
        Ok(result)
    }))
}

/// 8. `POST /api/collaborations/hiring/posts/:postId/slots/:slotId/campaign/automation/stop`
///
/// 자동화가 꺼져 있어도 진행 중인 작업 중지를 항상 허용한다.
pub fn stop_automation(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str) -> Result<Value, PgRwError> {
    let (post_id, slot_id, actor) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client, true).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        client.execute(STOP_JOB_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        client.execute(STOP_CAMPAIGN_IF_POST_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        client.query(LOCK_SLOT_INVITATIONS_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        client.execute(CANCEL_INVITATIONS_IF_POST_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        Ok(crate::http_types::json_ok())
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn never_exposes_claim_token_and_has_zero_runtime_ddl() {
        assert!(!SELECT_JOB_PUBLIC_SQL.contains("claim_token"));
        assert!(LOCK_CAPACITIES_SQL.contains(r#"ORDER BY user_id COLLATE "C" FOR UPDATE"#));
        assert!(CAMPAIGN_CANDIDATES_SQL.contains("WHERE m.capacity > COALESCE(pk.peak, 0)"));
        assert!(CAMPAIGN_CANDIDATES_SQL.find("WHERE m.capacity > COALESCE(pk.peak, 0)").unwrap() < CAMPAIGN_CANDIDATES_SQL.find("LIMIT 30").unwrap());
        assert!(STOP_JOB_SQL.contains("claim_token = NULL"));
        assert!(RECONCILE_JOBS_SQL.contains("claim_token = NULL"));
        for sql in [
            SELECT_CAMPAIGN_SQL, LOCK_SLOT_SQL, ENSURE_CAMPAIGN_SQL, LOCK_CAMPAIGN_SQL,
            CAMPAIGN_CANDIDATES_SQL, ELIGIBLE_CHECK_SQL, INSERT_INVITATION_SQL,
            SELECT_JOB_PUBLIC_SQL, RECONCILE_JOBS_SQL, UPSERT_JOB_SQL, STOP_JOB_SQL,
            LOCK_INVITATION_SQL, LOCK_POST_INVITATIONS_SQL, LOCK_SLOT_INVITATIONS_SQL, LOCK_CANDIDATE_INVITATIONS_SQL,
        ].into_iter().chain(EXPIRE_HOLDS_SQLS) {
            let s = sql.to_ascii_uppercase();
            for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE "] { assert!(!s.contains(kw), "DDL {kw} in {sql}"); }
        }
    }

    #[test]
    fn automation_mode_fails_closed_unless_in_app_v1() {
        assert_eq!(HiringAutomationConfig::for_mode(Some("in-app-v1")), HiringAutomationConfig { enabled: true, supported: true });
        assert_eq!(HiringAutomationConfig::for_mode(None), HiringAutomationConfig { enabled: false, supported: true });
        assert_eq!(HiringAutomationConfig::for_mode(Some("")), HiringAutomationConfig { enabled: false, supported: true });
        assert_eq!(HiringAutomationConfig::for_mode(Some("off")), HiringAutomationConfig { enabled: false, supported: true });
        assert_eq!(HiringAutomationConfig::for_mode(Some("external-smtp")), HiringAutomationConfig { enabled: false, supported: false });
    }

    #[test]
    fn deadlock_lock_order_and_retryable_sqlstates() {
        for c in ["40P01", "40001", "55P03"] { assert!(matches!(map_pg_sqlstate(c), Some(PgRwError::Conflict { code: Some(k), .. }) if k == "CONCURRENT_MODIFICATION")); }
        assert!(map_pg_sqlstate("42P01").is_none() && LOCK_INVITATION_SQL.contains("AND candidate_id = $2::text"));
        for sql in [LOCK_POST_INVITATIONS_SQL, LOCK_SLOT_INVITATIONS_SQL, LOCK_CANDIDATE_INVITATIONS_SQL] { assert!(sql.contains("ORDER BY") && sql.contains(r#"COLLATE "C" FOR UPDATE"#)); }
        let src = include_str!("campaigns.rs"); let slice = |s: &str, e: &str| src.split(s).nth(1).unwrap().split(e).next().unwrap();
        for f in [slice("pub fn get_campaign(", "pub fn dispatch_campaign("), slice("pub fn dispatch_campaign(", "pub fn stop_campaign("), slice("pub fn stop_campaign(", "pub fn list_invitations(")] { assert!(f.find("require_active(").unwrap() < f.find("lock_post(").unwrap()); }
        let (d, r) = (slice("pub fn dispatch_campaign(", "pub fn stop_campaign("), slice("pub fn respond_invitation(", "pub fn get_automation("));
        assert!(d.find("&[0, 1, 2, 3, 7, 8]").unwrap() < d.find("lock_capacities(").unwrap() && d.find("lock_capacities(").unwrap() < d.find("&[4, 5, 6]").unwrap());
        let cap = r.find("lock_capacities(").unwrap();
        assert!(cap < r.find("LOCK_SLOT_SQL").unwrap() && cap < r.find("LOCK_CANDIDATE_INVITATIONS_SQL").unwrap() && cap < r.find("LOCK_INVITATION_SQL").unwrap());
    }
}
