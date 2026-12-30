#![forbid(unsafe_code)]
//! 창작자 채용 모집 슬롯·공개 포지션(5)·가용성·매칭·제안(7) PostgreSQL 17 직접 읽기/쓰기 모듈 (12개 엔드포인트).
//! - `list_public_positions`만 순수 무잠금 `with_query_client`를 사용하며 `FOR SHARE`/`FOR UPDATE`가 0건이다.
//! - 전역 잠금 순서: `"user" FOR SHARE` -> `creator_collab_post FOR UPDATE` -> advisory lock -> `creator_hiring_capacity FOR UPDATE` (계정 ID 오름차순) -> `slot`/`offer`/`commitment`/`campaign` -> `creator_hiring_invitation FOR UPDATE` (id 오름차순).

use std::collections::HashSet;
use serde_json::{json, Map, Value};
use tokio_postgres::Row;
use crate::crypto::{base64url_decode, base64url_encode, parse_iso8601_ms, sha256_hex, write_uuid_v4_bytes};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const DAY_MS: u64 = 86_400_000;
const STORE_UNAVAILABLE_MSG: &str = "저장소 응답을 확인하지 못했어요. 완료로 처리하지 않았어요.";
const HIRING_ROLES: &[&str] = &["story", "storyboard", "lineart", "flats", "color", "background", "scene3d", "effects", "lettering", "review", "localization", "producer", "assistant"];
const HIRING_TOOLS: &[&str] = &["Clip Studio Paint", "Photoshop", "Procreate", "Blender", "SketchUp", "ToonStudio", "Illustrator", "Krita", "After Effects", "Excel", "Google Docs", "기타"];
const HIRING_FORMATS: &[&str] = &["PSD", "PSB", "CLIP", "PNG", "JPEG", "TIFF", "WEBP", "SVG", "PDF", "BLEND", "GLB", "FBX", "TXT", "DOCX", "기타"];
const HIRING_MODELS: &[&str] = &["employment", "freelance-task", "co-creation", "partial-collaboration"];
const HIRING_RATE_UNITS: &[&str] = &["hour", "cut", "episode", "task"];
const QUANTITY_UNITS: &[&str] = &["cut", "episode", "page", "task"];
const POLICY_VALUES: &[&str] = &["allowed", "approval-required", "prohibited"];
const QUERY_COMPENSATION: &[&str] = &["paid", "unpaid", "revenue-share"];
const IANA_AREAS: &[&str] = &["Africa", "America", "Antarctica", "Arctic", "Asia", "Atlantic", "Australia", "Europe", "Indian", "Pacific", "Etc"];

const SET_LOCK_TIMEOUT_SQL: &str = "SET LOCAL lock_timeout = '3s'";
const REQUIRE_READY_SQL: &str = "SELECT creator_hiring_require_ready()";
const CLOCK_NOW_SQL: &str = r#"SELECT to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const REQUIRE_ACTIVE_USER_SQL: &str = r#"SELECT id FROM "user" WHERE id = $1::text AND status = 'active' FOR SHARE"#;
const ADVISORY_LOCK_SQL: &str = "SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))";
const LOCK_POST_SQL: &str = r#"SELECT id, "userId", version, status, hidden, ("deadlineAt" IS NOT NULL AND "deadlineAt" <= clock_timestamp()) FROM creator_collab_post WHERE id = $1::text AND "deletedAt" IS NULL FOR UPDATE"#;
const CHECK_CURRENT_OPEN_SQL: &str = r#"SELECT status, hidden, ("deadlineAt" IS NOT NULL AND "deadlineAt" <= clock_timestamp()), to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_collab_post WHERE id = $1::text AND "deletedAt" IS NULL"#;
const SELECT_RECEIPT_SQL: &str = "SELECT request_digest, result FROM creator_hiring_receipt WHERE actor_id = $1::text AND action = $2::text AND mutation_id = $3::text";
const INSERT_RECEIPT_SQL: &str = "INSERT INTO creator_hiring_receipt (actor_id, action, mutation_id, request_digest, result) VALUES ($1::text, $2::text, $3::text, $4::text, $5::jsonb)";
const INSERT_CAPACITIES_SQL: &str = "INSERT INTO creator_hiring_capacity (user_id) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING";
const LOCK_CAPACITIES_SQL: &str = r#"SELECT user_id, capacity FROM creator_hiring_capacity WHERE user_id = ANY($1::text[]) ORDER BY user_id COLLATE "C" FOR UPDATE"#;

const EXPIRE_HOLDS_SQLS: [&str; 9] = [
    r#"UPDATE creator_hiring_commitment c SET state = 'cancelled' FROM creator_hiring_slot s, creator_collab_post p WHERE c.slot_id = s.id AND s.post_id = p.id AND p.id = $1::text AND c.state = 'reserved' AND (p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR p."deadlineAt" <= clock_timestamp())"#,
    "UPDATE creator_hiring_commitment c SET state = 'expired' FROM creator_hiring_slot s WHERE c.slot_id = s.id AND s.post_id = $1::text AND c.state = 'reserved' AND (c.hold_expires_at <= clock_timestamp() OR c.ends_at <= clock_timestamp())",
    "UPDATE creator_hiring_offer o SET state = 'expired' FROM creator_hiring_slot s WHERE o.slot_id = s.id AND s.post_id = $1::text AND ((o.state = 'pending' AND (o.expires_at <= clock_timestamp() OR s.due_at <= clock_timestamp())) OR (o.state = 'accepted' AND EXISTS (SELECT 1 FROM creator_hiring_commitment c WHERE c.offer_id = o.id AND c.state = 'expired')))",
    r#"UPDATE creator_hiring_offer o SET state = 'cancelled' FROM creator_hiring_slot s, creator_collab_post p WHERE o.slot_id = s.id AND s.post_id = p.id AND p.id = $1::text AND o.state IN ('pending', 'accepted') AND (p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR p."deadlineAt" <= clock_timestamp())"#,
    r#"UPDATE creator_hiring_slot s SET state = 'paused', revision = s.revision + 1, updated_at = now() FROM creator_collab_post p WHERE s.post_id = p.id AND p.id = $1::text AND s.state IN ('open', 'matching', 'reserved') AND (s.due_at <= clock_timestamp() OR p.status <> 'open' OR p.hidden OR p."deletedAt" IS NOT NULL OR p."deadlineAt" <= clock_timestamp())"#,
    "UPDATE creator_hiring_campaign c SET state = 'stopped' FROM creator_hiring_slot s WHERE c.slot_id = s.id AND s.post_id = $1::text AND s.state IN ('paused', 'cancelled', 'filled') AND c.state = 'active'",
    "UPDATE creator_hiring_invitation i SET state = CASE WHEN i.expires_at <= clock_timestamp() OR s.due_at <= clock_timestamp() THEN 'expired' ELSE 'cancelled' END FROM creator_hiring_slot s WHERE i.slot_id = s.id AND s.post_id = $1::text AND i.state IN ('unread', 'read', 'interested') AND (i.expires_at <= clock_timestamp() OR s.due_at <= clock_timestamp() OR s.state NOT IN ('open', 'matching'))",
    "UPDATE creator_hiring_slot s SET state = 'open', updated_at = now() WHERE s.post_id = $1::text AND s.state = 'reserved' AND NOT EXISTS (SELECT 1 FROM creator_hiring_commitment c WHERE c.slot_id = s.id AND c.state IN ('reserved', 'active'))",
    "UPDATE creator_hiring_outbox o SET state = 'failed' WHERE event_type = 'role-assignment-requested' AND state IN ('pending', 'processing') AND EXISTS (SELECT 1 FROM creator_hiring_commitment c JOIN creator_hiring_slot s ON s.id = c.slot_id WHERE c.id = o.aggregate_id AND s.post_id = $1::text AND c.state IN ('expired', 'cancelled'))",
];

// 순수 읽기 전용 무잠금 쿼리: creator_hiring_require_ready() 및 FOR SHARE/FOR UPDATE 금지.
const PUBLIC_POSITIONS_SQL: &str = r#"SELECT s.id, s.post_id, p.title, s.revision, s.terms FROM creator_hiring_slot s JOIN creator_collab_post p ON p.id = s.post_id JOIN "user" u ON u.id = p."userId" AND u.status = 'active' WHERE (s.state IN ('open', 'matching') OR (s.state = 'reserved' AND NOT EXISTS (SELECT 1 FROM creator_hiring_commitment c WHERE c.slot_id = s.id AND (c.state = 'active' OR (c.state = 'reserved' AND c.hold_expires_at > clock_timestamp()))))) AND s.due_at > clock_timestamp() AND p.status = 'open' AND NOT p.hidden AND p."deletedAt" IS NULL AND (p."deadlineAt" IS NULL OR p."deadlineAt" > clock_timestamp()) AND ($1::text IS NULL OR s.post_id = $1::text) AND ($2::text IS NULL OR s.terms->>'role' = $2::text) AND ($3::text IS NULL OR (s.terms->'tools') ? $3::text) AND ($4::text IS NULL OR (s.terms->'formats') ? $4::text) AND ($5::text IS NULL OR s.terms->>'model' = $5::text) AND ($6::text IS NULL OR s.terms->>'compensation' = $6::text) AND ($7::text IS NULL OR s.id COLLATE "C" > $7::text COLLATE "C") ORDER BY s.id COLLATE "C" LIMIT 31"#;

const LIST_SLOTS_SQL: &str = r#"SELECT id, post_id, revision, state, terms, to_char((created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_hiring_slot WHERE post_id = $1::text ORDER BY created_at, id LIMIT 30"#;
const LOCK_SLOT_SQL: &str = "SELECT id, revision, state, terms FROM creator_hiring_slot WHERE id = $1::text AND post_id = $2::text FOR UPDATE";
const COUNT_SLOTS_SQL: &str = "SELECT count(*)::int4 FROM creator_hiring_slot WHERE post_id = $1::text";
const INSERT_SLOT_SQL: &str = "INSERT INTO creator_hiring_slot (id, post_id, terms, starts_at, due_at) VALUES ($1::text, $2::text, $3::jsonb, $4::text::timestamptz, $5::text::timestamptz)";
const UPDATE_SLOT_SQL: &str = "UPDATE creator_hiring_slot SET terms = $2::jsonb, starts_at = $3::text::timestamptz, due_at = $4::text::timestamptz, revision = revision + 1, updated_at = now() WHERE id = $1::text";
const CANCEL_PENDING_OFFERS_FOR_SLOT_SQL: &str = "UPDATE creator_hiring_offer SET state = 'cancelled' WHERE slot_id = $1::text AND state = 'pending'";
const UPDATE_SLOT_STATE_SQL: &str = "UPDATE creator_hiring_slot SET state = $2::text, revision = revision + 1, updated_at = now() WHERE id = $1::text";
const CANCEL_SLOT_COMMITMENTS_SQL: &str = "UPDATE creator_hiring_commitment SET state = 'cancelled' WHERE slot_id = $1::text AND state = 'reserved'";
const CANCEL_SLOT_OFFERS_SQL: &str = "UPDATE creator_hiring_offer SET state = 'cancelled' WHERE slot_id = $1::text AND state IN ('pending', 'accepted')";
const STOP_SLOT_CAMPAIGN_SQL: &str = "UPDATE creator_hiring_campaign SET state = 'stopped' WHERE slot_id = $1::text";
const CANCEL_SLOT_INVITATIONS_SQL: &str = "UPDATE creator_hiring_invitation SET state = 'cancelled' WHERE slot_id = $1::text AND state IN ('unread', 'read', 'interested')";

const GET_AVAILABILITY_SQL: &str = r#"SELECT a.user_id, to_char((a.starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((a.ends_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((a.confirmed_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((a.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), a.roles, a.tools, a.formats, c.capacity, a.min_rate, a.rate_unit, a.discoverable, a.notification_opt_in, a.revision, (a.expires_at > clock_timestamp() AND a.starts_at <= clock_timestamp()) FROM creator_hiring_availability a JOIN creator_hiring_capacity c ON c.user_id = a.user_id WHERE a.user_id = $1::text"#;
const SELECT_AVAILABILITY_REV_SQL: &str = "SELECT revision FROM creator_hiring_availability WHERE user_id = $1::text";
const SELECT_OVERLAP_INTERVALS_SQL: &str = r#"SELECT to_char((starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((ends_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_hiring_commitment WHERE candidate_id = $1::text AND ends_at > clock_timestamp() AND (state = 'active' OR (state = 'reserved' AND hold_expires_at > clock_timestamp() AND EXISTS (SELECT 1 FROM creator_hiring_slot s JOIN creator_collab_post p ON p.id = s.post_id WHERE s.id = creator_hiring_commitment.slot_id AND p.status = 'open' AND NOT p.hidden AND p."deletedAt" IS NULL AND (p."deadlineAt" IS NULL OR p."deadlineAt" > clock_timestamp()))))"#;
const UPDATE_CAPACITY_SQL: &str = "UPDATE creator_hiring_capacity SET capacity = $2::int4 WHERE user_id = $1::text";
const UPSERT_AVAILABILITY_SQL: &str = r#"INSERT INTO creator_hiring_availability (user_id, starts_at, ends_at, confirmed_at, expires_at, roles, tools, formats, min_rate, rate_unit, discoverable, notification_opt_in, revision) VALUES ($1::text, $2::text::timestamptz, $3::text::timestamptz, $4::text::timestamptz, LEAST($4::text::timestamptz + interval '2 hours', $3::text::timestamptz), $5::jsonb, $6::jsonb, $7::jsonb, $8::bigint, $9::text, $10::boolean, $11::boolean, 1) ON CONFLICT (user_id) DO UPDATE SET starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, confirmed_at = EXCLUDED.confirmed_at, expires_at = EXCLUDED.expires_at, roles = EXCLUDED.roles, tools = EXCLUDED.tools, formats = EXCLUDED.formats, min_rate = EXCLUDED.min_rate, rate_unit = EXCLUDED.rate_unit, discoverable = EXCLUDED.discoverable, notification_opt_in = EXCLUDED.notification_opt_in, revision = creator_hiring_availability.revision + 1 RETURNING revision, to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const CANCEL_CANDIDATE_INVITATIONS_SQL: &str = "UPDATE creator_hiring_invitation SET state = 'cancelled' WHERE candidate_id = $1::text AND state IN ('unread', 'read', 'interested')";
const LOCK_POST_INVITATIONS_SQL: &str = r#"SELECT i.id FROM creator_hiring_invitation i JOIN creator_hiring_slot s ON s.id = i.slot_id WHERE s.post_id = $1::text AND i.state IN ('unread', 'read', 'interested') ORDER BY i.id COLLATE "C" FOR UPDATE OF i"#;
const LOCK_SLOT_INVITATIONS_SQL: &str = r#"SELECT id FROM creator_hiring_invitation WHERE slot_id = $1::text AND state IN ('unread', 'read', 'interested') ORDER BY id COLLATE "C" FOR UPDATE"#;
const LOCK_CANDIDATE_INVITATIONS_SQL: &str = r#"SELECT id FROM creator_hiring_invitation WHERE candidate_id = $1::text AND state IN ('unread', 'read', 'interested') ORDER BY id COLLATE "C" FOR UPDATE"#;
const ELIGIBLE_CANDIDATE_SQL: &str = r#"SELECT a.user_id, u.name, to_char((a.starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((a.ends_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((a.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), a.roles, a.tools, a.formats, a.min_rate, a.rate_unit, a.discoverable, a.notification_opt_in, c.capacity, to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_hiring_availability a JOIN "user" u ON u.id = a.user_id AND u.status = 'active' JOIN creator_hiring_capacity c ON c.user_id = a.user_id WHERE a.user_id = $1::text AND a.user_id <> $2::text AND EXISTS (SELECT 1 FROM "user" r WHERE r.id = $2::text AND r.status = 'active') AND NOT EXISTS (SELECT 1 FROM member_message_block b WHERE (b."blockerId" = $1::text AND b."blockedUserId" = $2::text) OR (b."blockerId" = $2::text AND b."blockedUserId" = $1::text)) FOR SHARE OF u"#;
// 반열린 구간 [starts_at, ends_at) 중첩과 여력 필터를 LIMIT 전에 적용한다.
const CANDIDATES_SQL: &str = r#"WITH matched AS MATERIALIZED (SELECT a.user_id, u.name, a.starts_at, a.ends_at, a.confirmed_at, a.expires_at, a.roles, a.tools, a.formats, a.min_rate, a.rate_unit, c.capacity, statement_timestamp() AS now_ts FROM creator_hiring_availability a JOIN "user" u ON u.id = a.user_id AND u.status = 'active' JOIN creator_hiring_capacity c ON c.user_id = a.user_id WHERE $6::text::timestamptz > statement_timestamp() AND a.discoverable AND a.expires_at > statement_timestamp() AND a.starts_at <= statement_timestamp() AND a.user_id <> $1::text AND EXISTS (SELECT 1 FROM "user" rec WHERE rec.id = $1::text AND rec.status = 'active') AND ($9::text IS NULL OR a.user_id COLLATE "C" > $9::text COLLATE "C") AND a.roles @> $2::jsonb AND a.tools @> $3::jsonb AND a.formats @> $4::jsonb AND a.starts_at <= $5::text::timestamptz AND a.ends_at >= $6::text::timestamptz AND a.min_rate <= $7::bigint AND a.rate_unit = $8::text AND NOT EXISTS (SELECT 1 FROM member_message_block b WHERE (b."blockerId" = a.user_id AND b."blockedUserId" = $1::text) OR (b."blockerId" = $1::text AND b."blockedUserId" = a.user_id))), occupied AS (SELECT cm.candidate_id, GREATEST(cm.starts_at, $5::text::timestamptz) AS starts_at, LEAST(cm.ends_at, $6::text::timestamptz) AS ends_at FROM creator_hiring_commitment cm JOIN matched m ON m.user_id = cm.candidate_id JOIN creator_hiring_slot s ON s.id = cm.slot_id JOIN creator_collab_post p ON p.id = s.post_id WHERE cm.starts_at < $6::text::timestamptz AND cm.ends_at > $5::text::timestamptz AND cm.ends_at > m.now_ts AND (cm.state = 'active' OR (cm.state = 'reserved' AND cm.hold_expires_at > m.now_ts AND p.status = 'open' AND NOT p.hidden AND p."deletedAt" IS NULL AND (p."deadlineAt" IS NULL OR p."deadlineAt" > m.now_ts)))), events AS (SELECT candidate_id, starts_at AS at, 1 AS delta FROM occupied UNION ALL SELECT candidate_id, ends_at AS at, -1 AS delta FROM occupied), loads AS (SELECT candidate_id, sum(sum(delta)) OVER (PARTITION BY candidate_id ORDER BY at) AS concurrent FROM events GROUP BY candidate_id, at), peaks AS (SELECT candidate_id, max(concurrent)::int4 AS peak FROM loads GROUP BY candidate_id) SELECT m.user_id, m.name, to_char((m.starts_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((m.ends_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((m.confirmed_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((m.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), m.roles, m.tools, m.formats, m.min_rate, m.rate_unit, (m.capacity - COALESCE(pk.peak, 0))::int4 FROM matched m LEFT JOIN peaks pk ON pk.candidate_id = m.user_id WHERE m.capacity > COALESCE(pk.peak, 0) ORDER BY m.user_id COLLATE "C" LIMIT 31"#;

const SELECT_OFFER_POST_SQL: &str = "SELECT s.post_id, o.slot_id, o.candidate_id FROM creator_hiring_offer o JOIN creator_hiring_slot s ON s.id = o.slot_id WHERE o.id = $1::text";
const COUNT_DAILY_OFFERS_SQL: &str = "SELECT count(*)::int4 FROM creator_hiring_offer WHERE recruiter_id = $1::text AND created_at > now() - interval '24 hours'";
const CHECK_DUP_OFFER_SQL: &str = "SELECT id FROM creator_hiring_offer WHERE slot_id = $1::text AND candidate_id = $2::text AND state IN ('pending', 'accepted', 'declined') LIMIT 1";
const INSERT_OFFER_SQL: &str = "INSERT INTO creator_hiring_offer (id, slot_id, candidate_id, recruiter_id, terms_revision, terms, expires_at) VALUES ($1::text, $2::text, $3::text, $4::text, $5::int4, $6::jsonb, $7::text::timestamptz)";
const LOCK_OFFER_SQL: &str = r#"SELECT state, terms_revision, terms, to_char((expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM creator_hiring_offer WHERE id = $1::text FOR UPDATE"#;
const INSERT_COMMITMENT_SQL: &str = r#"INSERT INTO creator_hiring_commitment (id, slot_id, offer_id, candidate_id, state, starts_at, ends_at, hold_expires_at) VALUES ($1::text, $2::text, $3::text, $4::text, 'reserved', $5::text::timestamptz, $6::text::timestamptz, LEAST($7::text::timestamptz + interval '30 minutes', $6::text::timestamptz)) RETURNING to_char((hold_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const UPDATE_OFFER_STATE_SQL: &str = "UPDATE creator_hiring_offer SET state = $2::text WHERE id = $1::text";
const RESERVE_SLOT_SQL: &str = "UPDATE creator_hiring_slot SET state = 'reserved', updated_at = now() WHERE id = $1::text";
const COMPLETE_SLOT_CAMPAIGN_SQL: &str = "UPDATE creator_hiring_campaign SET state = 'completed' WHERE slot_id = $1::text";
const INSERT_OUTBOX_SQL: &str = "INSERT INTO creator_hiring_outbox (id, event_type, aggregate_id, payload) VALUES ($1::text, 'role-assignment-requested', $2::text, $3::jsonb)";
const CANCEL_OFFER_COMMITMENT_SQL: &str = "UPDATE creator_hiring_commitment SET state = 'cancelled' WHERE offer_id = $1::text AND state = 'reserved'";
const REOPEN_SLOT_IF_UNHELD_SQL: &str = "UPDATE creator_hiring_slot s SET state = 'open', updated_at = now() WHERE s.id = $1::text AND s.state = 'reserved' AND NOT EXISTS (SELECT 1 FROM creator_hiring_commitment c WHERE c.slot_id = s.id AND c.state IN ('active', 'reserved'))";
const LIST_OFFERS_SQL: &str = r#"SELECT o.id, s.post_id, o.slot_id, o.candidate_id, o.recruiter_id, o.terms_revision, o.terms, o.state, to_char((o.expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), to_char((o.created_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), c.id, c.state, CASE WHEN c.hold_expires_at IS NULL THEN NULL ELSE to_char((c.hold_expires_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END, to_char((clock_timestamp() AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), (p.status <> 'open' OR p.hidden OR COALESCE(p."deadlineAt" <= clock_timestamp(), false)) FROM creator_hiring_offer o JOIN creator_hiring_slot s ON s.id = o.slot_id JOIN creator_collab_post p ON p.id = s.post_id LEFT JOIN creator_hiring_commitment c ON c.offer_id = o.id WHERE (o.candidate_id = $1::text OR o.recruiter_id = $1::text) AND p."deletedAt" IS NULL ORDER BY o.created_at DESC, o.id LIMIT 100"#;

#[derive(Debug, Clone)]
pub struct SlotInput { pub terms: Value, pub expected_revision: i32, pub expected_post_version: i32 }
#[derive(Debug, Clone, Default)]
pub struct PositionQuery { pub post_id: Option<String>, pub after: Option<String>, pub role: Option<String>, pub tool: Option<String>, pub format: Option<String>, pub model: Option<String>, pub compensation: Option<String> }
#[derive(Debug, Clone)]
pub struct AvailabilityInput { pub starts_at: String, pub ends_at: String, pub roles: Vec<String>, pub tools: Vec<String>, pub formats: Vec<String>, pub capacity: i32, pub min_rate: i64, pub rate_unit: String, pub discoverable: bool, pub notification_opt_in: bool, pub expected_revision: i32 }
#[derive(Debug, Clone)]
pub struct CandidateQuery { pub after: Option<String>, pub expected_revision: Option<i32> }
#[derive(Debug, Clone)]
pub struct OfferSendInput { pub candidate_id: String, pub expected_revision: i32, pub expires_at: String, pub mutation_id: String }
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CandidateCursorScope<'a> { pub post_id: &'a str, pub slot_id: &'a str, pub terms_revision: i32, pub post_version: i32 }
struct PostLock { owner_id: String, version: i32, status: String, hidden: bool, past_deadline: bool }
struct ValidTerms { value: Value, role: String, tools: Vec<String>, formats: Vec<String>, starts_at: String, due_at: String, starts_ms: u64, due_ms: u64, max_rate: i64, rate_unit: String }

fn new_uuid_v4() -> String { let mut out = [0_u8; 36]; write_uuid_v4_bytes(&mut out); String::from_utf8(out.to_vec()).unwrap_or_default() }
fn bad_input() -> PgRwError { PgRwError::BadRequest("입력 항목의 형식과 길이를 확인해 주세요.".into()) }
fn conflict_code(code: &str, message: &str) -> PgRwError { PgRwError::Conflict { code: Some(code.into()), message: message.into(), details: None } }
fn unavailable_redacted(err: &tokio_postgres::Error) -> PgRwError { let _r = redact_pg_error_text(&err.to_string(), ""); PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()) }
fn map_pg_sqlstate(code: &str) -> Option<PgRwError> {
    match code {
        "23505" => Some(conflict_code("hiring_conflict", "요청이 현재 상태와 충돌했어요. 다시 확인해 주세요.")),
        "23503" => Some(PgRwError::NotFound("연결된 대상을 찾을 수 없어요.".into())),
        "22P02" | "22P05" | "22021" | "22007" | "22008" | "23514" => Some(bad_input()),
        "40P01" | "40001" | "55P03" => Some(conflict_code("CONCURRENT_MODIFICATION", "요청 상태가 바뀌었어요. 잠시 후 다시 시도해 주세요.")),
        _ => None,
    }
}
fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    if let Some(mapped) = err.as_db_error().and_then(|db| map_pg_sqlstate(db.code().code())) { return mapped; }
    unavailable_redacted(&err)
}
fn decode_err(err: tokio_postgres::Error) -> PgRwError { unavailable_redacted(&err) }
fn check_uuid(raw: &str) -> Result<&str, PgRwError> {
    let b = raw.as_bytes();
    if b.len() == 36 && b.iter().enumerate().all(|(i, &c)| if matches!(i, 8 | 13 | 18 | 23) { c == b'-' } else { c.is_ascii_hexdigit() }) { Ok(raw) } else { Err(bad_input()) }
}
fn check_trimmed(raw: &str, min: usize, max: usize) -> Result<String, PgRwError> {
    let t = raw.trim();
    let len = t.encode_utf16().count();
    if len < min || len > max || !t.chars().all(|c| (c as u32) >= 32 || matches!(c, '\t' | '\n' | '\r')) { Err(bad_input()) } else { Ok(t.to_string()) }
}
fn check_strict_keys(obj: &Map<String, Value>, allowed: &[&str]) -> Result<(), PgRwError> {
    if obj.len() != allowed.len() || !allowed.iter().all(|k| obj.contains_key(*k)) { Err(bad_input()) } else { Ok(()) }
}
fn check_unique_slice(items: &[String], allowed: &[&str], min: usize, max: usize) -> Result<Vec<String>, PgRwError> {
    if items.len() < min || items.len() > max { return Err(bad_input()); }
    let mut seen = HashSet::new();
    for s in items { if !allowed.contains(&s.as_str()) || !seen.insert(s.as_str()) { return Err(bad_input()); } }
    Ok(items.to_vec())
}
fn check_unique_enum(v: Option<&Value>, allowed: &[&str], min: usize, max: usize) -> Result<Vec<String>, PgRwError> {
    let strs: Vec<String> = v.and_then(Value::as_array).ok_or_else(bad_input)?.iter().map(|i| i.as_str().map(str::to_string).ok_or_else(bad_input)).collect::<Result<_, _>>()?;
    check_unique_slice(&strs, allowed, min, max)
}
fn days_in_month(y: i64, m: u32) -> u32 {
    match m { 1 | 3 | 5 | 7 | 8 | 10 | 12 => 31, 4 | 6 | 9 | 11 => 30, 2 => if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 { 29 } else { 28 }, _ => 0 }
}
fn parse_instant_ms(raw: &str) -> Result<u64, PgRwError> {
    let b = raw.as_bytes();
    if b.len() < 20 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' { return Err(bad_input()); }
    let (y, m, d): (i64, u32, u32) = (raw.get(0..4).and_then(|s| s.parse().ok()).ok_or_else(bad_input)?, raw.get(5..7).and_then(|s| s.parse().ok()).ok_or_else(bad_input)?, raw.get(8..10).and_then(|s| s.parse().ok()).ok_or_else(bad_input)?);
    if !(1..=12).contains(&m) || d == 0 || d > days_in_month(y, m) { return Err(bad_input()); }
    parse_iso8601_ms(raw).and_then(|v| u64::try_from(v).ok()).ok_or_else(bad_input)
}
fn is_valid_iana_tz(raw: &str) -> bool {
    if raw.is_empty() || raw.len() > 80 || raw.trim() != raw { return false; }
    if matches!(raw, "UTC" | "GMT" | "EST" | "MST" | "HST" | "CET" | "EET" | "MET" | "WET") { return true; }
    let segs: Vec<&str> = raw.split('/').collect();
    if !(2..=3).contains(&segs.len()) || !IANA_AREAS.contains(&segs[0]) { return false; }
    if segs[0] == "Etc" {
        if segs.len() != 2 { return false; }
        let l = segs[1];
        return matches!(l, "UTC" | "GMT" | "UCT" | "Universal" | "Zulu" | "Greenwich" | "GMT+0" | "GMT-0" | "GMT0")
            || l.strip_prefix("GMT+").is_some_and(|r| r.parse::<u8>().is_ok_and(|n| (1..=12).contains(&n)))
            || l.strip_prefix("GMT-").is_some_and(|r| r.parse::<u8>().is_ok_and(|n| (1..=14).contains(&n)));
    }
    segs[1..].iter().all(|s| !s.is_empty() && s.len() <= 32 && s.as_bytes()[0].is_ascii_alphanumeric() && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'+')))
}

fn validate_slot_terms(v: &Value) -> Result<ValidTerms, PgRwError> {
    let obj = v.as_object().ok_or_else(bad_input)?;
    check_strict_keys(obj, &["model", "role", "publicScope", "quantity", "quantityUnit", "startsAt", "dueAt", "timeZone", "compensation", "currency", "minRate", "maxRate", "rateUnit", "tools", "formats", "revisionRounds", "acceptanceCriteria", "ndaRequired", "creditPolicy", "portfolioPolicy", "aiPolicy"])?;
    let s_enum = |k: &str, allowed: &[&str]| obj.get(k).and_then(Value::as_str).filter(|s| allowed.contains(s)).ok_or_else(bad_input);
    let (model, role, quantity_unit) = (s_enum("model", HIRING_MODELS)?, s_enum("role", HIRING_ROLES)?, s_enum("quantityUnit", QUANTITY_UNITS)?);
    let public_scope = check_trimmed(obj.get("publicScope").and_then(Value::as_str).ok_or_else(bad_input)?, 1, 1200)?;
    let quantity = obj.get("quantity").and_then(Value::as_u64).filter(|&n| (1..=100_000).contains(&n)).ok_or_else(bad_input)?;
    let (starts_at, due_at) = (obj.get("startsAt").and_then(Value::as_str).ok_or_else(bad_input)?.to_string(), obj.get("dueAt").and_then(Value::as_str).ok_or_else(bad_input)?.to_string());
    let (starts_ms, due_ms) = (parse_instant_ms(&starts_at)?, parse_instant_ms(&due_at)?);
    let time_zone = check_trimmed(obj.get("timeZone").and_then(Value::as_str).ok_or_else(bad_input)?, 1, 80)?;
    let compensation = obj.get("compensation").and_then(Value::as_str).ok_or_else(bad_input)?;
    if compensation == "revenue-share" || !matches!(compensation, "paid" | "unpaid") || obj.get("currency").and_then(Value::as_str) != Some("KRW") { return Err(bad_input()); }
    let min_rate = obj.get("minRate").and_then(Value::as_u64).filter(|&n| n <= 1_000_000_000).ok_or_else(bad_input)?;
    let max_rate = obj.get("maxRate").and_then(Value::as_u64).filter(|&n| n <= 1_000_000_000).ok_or_else(bad_input)?;
    let rate_unit = s_enum("rateUnit", HIRING_RATE_UNITS)?;
    let (tools, formats) = (check_unique_enum(obj.get("tools"), HIRING_TOOLS, 0, 12)?, check_unique_enum(obj.get("formats"), HIRING_FORMATS, 0, 12)?);
    let revision_rounds = obj.get("revisionRounds").and_then(Value::as_u64).filter(|&n| n <= 30).ok_or_else(bad_input)?;
    let acceptance_criteria = check_trimmed(obj.get("acceptanceCriteria").and_then(Value::as_str).ok_or_else(bad_input)?, 1, 1500)?;
    let nda_required = obj.get("ndaRequired").and_then(Value::as_bool).ok_or_else(bad_input)?;
    let credit_policy = check_trimmed(obj.get("creditPolicy").and_then(Value::as_str).ok_or_else(bad_input)?, 1, 500)?;
    let (portfolio_policy, ai_policy) = (s_enum("portfolioPolicy", POLICY_VALUES)?, s_enum("aiPolicy", POLICY_VALUES)?);
    if due_ms <= starts_ms || due_ms - starts_ms > 366 * DAY_MS || max_rate < min_rate || !is_valid_iana_tz(&time_zone)
        || (compensation == "paid" && min_rate == 0) || (compensation != "paid" && (min_rate != 0 || max_rate != 0))
        || (matches!(model, "employment" | "freelance-task") && compensation != "paid")
    {
        return Err(bad_input());
    }
    let value = json!({
        "model": model, "role": role, "publicScope": public_scope, "quantity": quantity, "quantityUnit": quantity_unit,
        "startsAt": starts_at, "dueAt": due_at, "timeZone": time_zone, "compensation": compensation, "currency": "KRW",
        "minRate": min_rate, "maxRate": max_rate, "rateUnit": rate_unit, "tools": tools, "formats": formats,
        "revisionRounds": revision_rounds, "acceptanceCriteria": acceptance_criteria, "ndaRequired": nda_required,
        "creditPolicy": credit_policy, "portfolioPolicy": portfolio_policy, "aiPolicy": ai_policy,
    });
    Ok(ValidTerms { value, role: role.into(), tools, formats, starts_at, due_at, starts_ms, due_ms, max_rate: max_rate as i64, rate_unit: rate_unit.into() })
}

/// 반열린 구간 `[starts_at, ends_at)`: 인접 작업은 겹치지 않고 동시 최대 중첩 수만 반환한다.
pub fn peak_overlap(intervals: &[(u64, u64)], window: Option<(u64, u64)>) -> u32 {
    let mut events: Vec<(u64, i32)> = Vec::with_capacity(intervals.len() * 2);
    for &(s, e) in intervals {
        let (st, en) = (window.map_or(s, |(ws, _)| s.max(ws)), window.map_or(e, |(_, we)| e.min(we)));
        if st < en { events.push((st, 1)); events.push((en, -1)); }
    }
    events.sort_unstable_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    let (mut active, mut peak) = (0_i32, 0_i32);
    for (_, d) in events { active += d; if active > peak { peak = active; } }
    peak.max(0) as u32
}

pub fn read_candidate_cursor(raw: Option<&str>, scope: &CandidateCursorScope<'_>) -> Result<Option<String>, PgRwError> {
    let Some(raw) = raw else { return Ok(None) };
    let invalid = || PgRwError::BadRequest("후보 페이지 주소가 올바르지 않아요.".into());
    if raw.is_empty() || raw.len() > 2048 || !raw.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') { return Err(invalid()); }
    let val: Value = serde_json::from_slice(&base64url_decode(raw).ok_or_else(invalid)?).map_err(|_| invalid())?;
    let obj = val.as_object().ok_or_else(invalid)?;
    check_strict_keys(obj, &["v", "postId", "slotId", "termsRevision", "postVersion", "after"]).map_err(|_| invalid())?;
    if obj.get("v").and_then(Value::as_u64) != Some(1) { return Err(invalid()); }
    let str_in = |k: &str| obj.get(k).and_then(Value::as_str).filter(|s| (1..=128).contains(&s.encode_utf16().count())).ok_or_else(invalid);
    let rev_in = |k: &str| obj.get(k).and_then(Value::as_u64).filter(|&n| (1..=2_147_483_646).contains(&n)).map(|n| n as i32).ok_or_else(invalid);
    let (post_id, slot_id, after) = (str_in("postId")?, str_in("slotId")?, str_in("after")?);
    let (terms_revision, post_version) = (rev_in("termsRevision")?, rev_in("postVersion")?);
    if !after.chars().all(|c| (c as u32) >= 32 && (c as u32) != 127) { return Err(invalid()); }
    if post_id != scope.post_id || slot_id != scope.slot_id || terms_revision != scope.terms_revision || post_version != scope.post_version {
        return Err(conflict_code("candidate_cursor_scope_mismatch", "모집 조건이 변경되었거나 다른 모집의 페이지예요. 처음부터 다시 조회해 주세요."));
    }
    Ok(Some(after.to_string()))
}
pub fn write_candidate_cursor(after: &str, scope: &CandidateCursorScope<'_>) -> String {
    let payload = json!({ "v": 1, "postId": scope.post_id, "slotId": scope.slot_id, "termsRevision": scope.terms_revision, "postVersion": scope.post_version, "after": after });
    base64url_encode(&serde_json::to_vec(&payload).unwrap_or_default())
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

async fn begin_ready(client: &PgRwClient<'_>) -> Result<(), PgRwError> {
    client.execute(SET_LOCK_TIMEOUT_SQL, &[]).await.map_err(map_pg_error)?;
    client.query_opt(REQUIRE_READY_SQL, &[]).await.map_err(map_pg_error)?;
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
    let r = client.query_opt(LOCK_POST_SQL, &[&post_id]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound("공고를 찾을 수 없어요.".into()))?;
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
async fn ensure_current_open(client: &PgRwClient<'_>, post_id: &str, due_ms: Option<u64>) -> Result<(String, u64), PgRwError> {
    let r = client.query_opt(CHECK_CURRENT_OPEN_SQL, &[&post_id]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound("공고를 찾을 수 없어요.".into()))?;
    ensure_open(&r.try_get::<_, String>(0).map_err(decode_err)?, r.try_get::<_, bool>(1).map_err(decode_err)?, r.try_get::<_, bool>(2).map_err(decode_err)?)?;
    let now_iso: String = r.try_get(3).map_err(decode_err)?;
    let now_ms = parse_instant_ms(&now_iso)?;
    if due_ms.is_some_and(|d| d <= now_ms) { return Err(conflict_code("hiring_task_elapsed", "작업 납기일이 지났어요. 모집 조건을 다시 확인해 주세요.")); }
    Ok((now_iso, now_ms))
}
async fn expire_holds(client: &PgRwClient<'_>, post_id: &str) -> Result<(), PgRwError> {
    for (idx, sql) in EXPIRE_HOLDS_SQLS.into_iter().enumerate() {
        if idx == 4 { client.query(LOCK_POST_INVITATIONS_SQL, &[&post_id]).await.map_err(map_pg_error)?; }
        client.execute(sql, &[&post_id]).await.map_err(map_pg_error)?;
    }
    Ok(())
}
async fn lock_capacities(client: &PgRwClient<'_>, user_ids: &[&str]) -> Result<Vec<(String, i32)>, PgRwError> {
    let mut sorted: Vec<String> = user_ids.iter().map(|s| (*s).to_string()).collect();
    sorted.sort_unstable_by(|a, b| a.as_bytes().cmp(b.as_bytes()));
    sorted.dedup();
    if sorted.is_empty() { return Ok(Vec::new()); }
    client.execute(INSERT_CAPACITIES_SQL, &[&sorted]).await.map_err(map_pg_error)?;
    client.query(LOCK_CAPACITIES_SQL, &[&sorted]).await.map_err(map_pg_error)?.into_iter().map(|r| Ok((r.try_get(0).map_err(decode_err)?, r.try_get(1).map_err(decode_err)?))).collect()
}
async fn prior_receipt(client: &PgRwClient<'_>, actor: &str, action: &str, mid: &str, digest: &str) -> Result<Option<Value>, PgRwError> {
    let Some(r) = client.query_opt(SELECT_RECEIPT_SQL, &[&actor, &action, &mid]).await.map_err(map_pg_error)? else { return Ok(None) };
    if r.try_get::<_, String>(0).map_err(decode_err)? != digest { return Err(conflict_code("hiring_mutation_reused", "같은 요청 번호에 다른 내용이 사용되었어요.")); }
    Ok(Some(r.try_get(1).map_err(decode_err)?))
}
async fn candidate_overlap(client: &PgRwClient<'_>, candidate: &str, window: Option<(u64, u64)>) -> Result<u32, PgRwError> {
    let rows = client.query(SELECT_OVERLAP_INTERVALS_SQL, &[&candidate]).await.map_err(map_pg_error)?;
    let mut intervals = Vec::with_capacity(rows.len());
    for r in rows { intervals.push((parse_instant_ms(&r.try_get::<_, String>(0).map_err(decode_err)?)?, parse_instant_ms(&r.try_get::<_, String>(1).map_err(decode_err)?)?)); }
    Ok(peak_overlap(&intervals, window))
}
async fn check_eligible(client: &PgRwClient<'_>, recruiter: &str, candidate: &str, terms: &ValidTerms, notification: bool) -> Result<bool, PgRwError> {
    let Some(r) = client.query_opt(ELIGIBLE_CANDIDATE_SQL, &[&candidate, &recruiter]).await.map_err(map_pg_error)? else { return Ok(false) };
    let (a_start, a_end, a_exp) = (parse_instant_ms(&r.try_get::<_, String>(2).map_err(decode_err)?)?, parse_instant_ms(&r.try_get::<_, String>(3).map_err(decode_err)?)?, parse_instant_ms(&r.try_get::<_, String>(4).map_err(decode_err)?)?);
    let (roles, tools, formats): (Value, Value, Value) = (r.try_get(5).map_err(decode_err)?, r.try_get(6).map_err(decode_err)?, r.try_get(7).map_err(decode_err)?);
    let (min_rate, rate_unit): (i64, String) = (r.try_get(8).map_err(decode_err)?, r.try_get(9).map_err(decode_err)?);
    let (discoverable, opt_in, cap): (bool, bool, i32) = (r.try_get(10).map_err(decode_err)?, r.try_get(11).map_err(decode_err)?, r.try_get(12).map_err(decode_err)?);
    let now_ms = parse_instant_ms(&r.try_get::<_, String>(13).map_err(decode_err)?)?;
    let has = |arr: &Value, needle: &str| arr.as_array().is_some_and(|a| a.iter().any(|x| x.as_str() == Some(needle)));
    if !discoverable || (notification && !opt_in) || rate_unit != terms.rate_unit || min_rate > terms.max_rate || terms.due_ms <= now_ms || a_start > now_ms || a_exp <= now_ms || a_start > terms.starts_ms || a_end < terms.due_ms || !has(&roles, &terms.role) || !terms.tools.iter().all(|t| has(&tools, t)) || !terms.formats.iter().all(|f| has(&formats, f)) {
        return Ok(false);
    }
    Ok(cap > candidate_overlap(client, candidate, Some((terms.starts_ms, terms.due_ms))).await? as i32)
}
fn slot_json(r: &Row) -> Result<Value, PgRwError> {
    Ok(json!({ "id": r.try_get::<_, String>(0).map_err(decode_err)?, "postId": r.try_get::<_, String>(1).map_err(decode_err)?, "revision": r.try_get::<_, i32>(2).map_err(decode_err)?, "state": r.try_get::<_, String>(3).map_err(decode_err)?, "terms": r.try_get::<_, Value>(4).map_err(decode_err)?, "createdAt": r.try_get::<_, String>(5).map_err(decode_err)? }))
}

/// 1. `GET /api/collaborations/hiring/posts/:postId/slots`
pub fn list_slots(pool: &PgRwPool, actor: &str, post_id: &str) -> Result<Value, PgRwError> {
    let (post_id, actor) = (check_uuid(post_id)?.to_string(), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        expire_holds(&client, &post_id).await?;
        if post.hidden && post.owner_id != actor { ensure_open(&post.status, post.hidden, post.past_deadline)?; }
        let rows = client.query(LIST_SLOTS_SQL, &[&post_id]).await.map_err(map_pg_error)?;
        Ok(Value::Array(rows.iter().map(slot_json).collect::<Result<_, _>>()?))
    }))
}
/// 2. `POST /api/collaborations/hiring/posts/:postId/slots`
pub fn create_slot(pool: &PgRwPool, actor: &str, post_id: &str, input: SlotInput) -> Result<Value, PgRwError> { save_slot(pool, actor, post_id, None, input) }
/// 3. `PATCH /api/collaborations/hiring/posts/:postId/slots/:slotId`
pub fn update_slot(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str, input: SlotInput) -> Result<Value, PgRwError> { save_slot(pool, actor, post_id, Some(slot_id), input) }

fn save_slot(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: Option<&str>, input: SlotInput) -> Result<Value, PgRwError> {
    let post_id = check_uuid(post_id)?.to_string();
    let existing = slot_id.map(check_uuid).transpose()?.map(str::to_string);
    let terms = validate_slot_terms(&input.terms)?;
    if !(0..=2_147_483_646).contains(&input.expected_revision) || !(1..=2_147_483_646).contains(&input.expected_post_version) { return Err(bad_input()); }
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        ensure_open(&post.status, post.hidden, post.past_deadline)?;
        if post.version != input.expected_post_version { return Err(conflict_code("hiring_post_version_conflict", "공고가 변경되었어요. 다시 불러와 주세요.")); }
        let now_ms = parse_instant_ms(&client.query_opt(CLOCK_NOW_SQL, &[]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?.try_get::<_, String>(0).map_err(decode_err)?)?;
        if terms.due_ms <= now_ms || terms.starts_ms > now_ms.saturating_add(366 * DAY_MS) { return Err(conflict_code("hiring_slot_schedule", "작업 시작·마감 일정을 확인해 주세요.")); }
        let next_rev = input.expected_revision.checked_add(1).ok_or_else(bad_input)?;
        let id = match existing {
            Some(sid) => {
                let ok = match client.query_opt(LOCK_SLOT_SQL, &[&sid, &post_id]).await.map_err(map_pg_error)? {
                    Some(r) => r.try_get::<_, i32>(1).map_err(decode_err)? == input.expected_revision && matches!(r.try_get::<_, String>(2).map_err(decode_err)?.as_str(), "open" | "paused" | "matching"),
                    None => false,
                };
                if !ok { return Err(conflict_code("hiring_slot_conflict", "모집 자리의 버전이나 상태가 변경되었어요.")); }
                client.query(LOCK_SLOT_INVITATIONS_SQL, &[&sid]).await.map_err(map_pg_error)?;
                client.execute(UPDATE_SLOT_SQL, &[&sid, &terms.value, &terms.starts_at, &terms.due_at]).await.map_err(map_pg_error)?;
                client.execute(CANCEL_PENDING_OFFERS_FOR_SLOT_SQL, &[&sid]).await.map_err(map_pg_error)?;
                sid
            }
            None => {
                if input.expected_revision != 0 { return Err(conflict_code("hiring_slot_initial_revision", "새 모집 자리의 버전을 확인해 주세요.")); }
                let cnt: i32 = client.query_opt(COUNT_SLOTS_SQL, &[&post_id]).await.map_err(map_pg_error)?.map(|r| r.try_get(0).map_err(decode_err)).transpose()?.unwrap_or(0);
                if cnt >= 30 { return Err(PgRwError::RateLimited("공고당 최대 30개 모집 자리를 만들 수 있어요.".into())); }
                let sid = new_uuid_v4();
                client.execute(INSERT_SLOT_SQL, &[&sid, &post_id, &terms.value, &terms.starts_at, &terms.due_at]).await.map_err(map_pg_error)?;
                sid
            }
        };
        Ok(json!({ "id": id, "revision": next_rev }))
    }))
}

/// 4. `PATCH /api/collaborations/hiring/posts/:postId/slots/:slotId/state`
pub fn set_slot_state(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str, state: &str, expected_revision: i32) -> Result<Value, PgRwError> {
    let (post_id, slot_id) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string());
    if !matches!(state, "open" | "paused" | "cancelled") || !(1..=2_147_483_646).contains(&expected_revision) { return Err(bad_input()); }
    let (actor, next_state) = (actor.to_string(), state.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        if next_state == "open" { ensure_open(&post.status, post.hidden, post.past_deadline)?; }
        let row = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?.ok_or_else(|| conflict_code("hiring_slot_conflict", "모집 자리의 버전이나 상태가 변경되었어요."))?;
        let (cur_rev, cur_state): (i32, String) = (row.try_get(1).map_err(decode_err)?, row.try_get(2).map_err(decode_err)?);
        if cur_rev != expected_revision || cur_state == "filled" { return Err(conflict_code("hiring_slot_conflict", "모집 자리의 버전이나 상태가 변경되었어요.")); }
        if next_state == "open" && cur_state == "reserved" { return Err(conflict_code("hiring_slot_reserved", "예약된 제안을 먼저 취소해 주세요.")); }
        client.query(LOCK_SLOT_INVITATIONS_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        client.execute(UPDATE_SLOT_STATE_SQL, &[&slot_id, &next_state]).await.map_err(map_pg_error)?;
        if next_state != "open" {
            for sql in [CANCEL_SLOT_COMMITMENTS_SQL, CANCEL_SLOT_OFFERS_SQL, STOP_SLOT_CAMPAIGN_SQL, CANCEL_SLOT_INVITATIONS_SQL] {
                client.execute(sql, &[&slot_id]).await.map_err(map_pg_error)?;
            }
        }
        expire_holds(&client, &post_id).await?;
        Ok(crate::http_types::json_ok())
    }))
}

/// 5. `GET /api/collaborations/hiring/positions` (순수 읽기 전용 무잠금 `with_query_client`).
pub fn list_public_positions(pool: &PgRwPool, q: PositionQuery) -> Result<Value, PgRwError> {
    let opt_uuid = |o: Option<String>| o.as_deref().map(|s| check_uuid(s).map(str::to_string)).transpose();
    let opt_enum = |o: Option<String>, a: &[&str]| match o { Some(s) if a.contains(&s.as_str()) => Ok(Some(s)), None => Ok(None), _ => Err(bad_input()) };
    let (post_id, after) = (opt_uuid(q.post_id)?, opt_uuid(q.after)?);
    let (role, tool, format, model, comp) = (opt_enum(q.role, HIRING_ROLES)?, opt_enum(q.tool, HIRING_TOOLS)?, opt_enum(q.format, HIRING_FORMATS)?, opt_enum(q.model, HIRING_MODELS)?, opt_enum(q.compensation, QUERY_COMPENSATION)?);
    pool.with_query_client(|client| Box::pin(async move {
        let rows = client.query(PUBLIC_POSITIONS_SQL, &[&post_id, &role, &tool, &format, &model, &comp, &after]).await.map_err(map_pg_error)?;
        let has_more = rows.len() > 30;
        let (mut items, mut last_id) = (Vec::with_capacity(rows.len().min(30)), None);
        for r in &rows[..rows.len().min(30)] {
            let id: String = r.try_get(0).map_err(decode_err)?;
            last_id = Some(id.clone());
            items.push(json!({ "id": id, "postId": r.try_get::<_, String>(1).map_err(decode_err)?, "postTitle": r.try_get::<_, String>(2).map_err(decode_err)?, "revision": r.try_get::<_, i32>(3).map_err(decode_err)?, "terms": r.try_get::<_, Value>(4).map_err(decode_err)? }));
        }
        Ok(json!({ "items": items, "next": if has_more { last_id } else { None } }))
    }))
}

/// 6. `GET /api/collaborations/hiring/availability/me`
pub fn get_my_availability(pool: &PgRwPool, actor: &str) -> Result<Value, PgRwError> {
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        let Some(r) = client.query_opt(GET_AVAILABILITY_SQL, &[&actor]).await.map_err(map_pg_error)? else { return Ok(Value::Null) };
        let rev: i32 = r.try_get(13).map_err(decode_err)?;
        Ok(json!({
            "userId": r.try_get::<_, String>(0).map_err(decode_err)?, "startsAt": r.try_get::<_, String>(1).map_err(decode_err)?,
            "endsAt": r.try_get::<_, String>(2).map_err(decode_err)?, "confirmedAt": r.try_get::<_, String>(3).map_err(decode_err)?,
            "expiresAt": r.try_get::<_, String>(4).map_err(decode_err)?, "roles": r.try_get::<_, Value>(5).map_err(decode_err)?,
            "tools": r.try_get::<_, Value>(6).map_err(decode_err)?, "formats": r.try_get::<_, Value>(7).map_err(decode_err)?,
            "capacity": r.try_get::<_, i32>(8).map_err(decode_err)?, "minRate": r.try_get::<_, i64>(9).map_err(decode_err)?,
            "rateUnit": r.try_get::<_, String>(10).map_err(decode_err)?, "discoverable": r.try_get::<_, bool>(11).map_err(decode_err)?,
            "notificationOptIn": r.try_get::<_, bool>(12).map_err(decode_err)?, "revision": rev, "expectedRevision": rev,
            "valid": r.try_get::<_, bool>(14).map_err(decode_err)?,
        }))
    }))
}

/// 7. `PUT /api/collaborations/hiring/availability/me`
pub fn save_my_availability(pool: &PgRwPool, actor: &str, input: AvailabilityInput) -> Result<Value, PgRwError> {
    let (starts_ms, ends_ms) = (parse_instant_ms(&input.starts_at)?, parse_instant_ms(&input.ends_at)?);
    if starts_ms >= ends_ms || !(1..=24).contains(&input.capacity) || !(0..=1_000_000_000).contains(&input.min_rate) || !HIRING_RATE_UNITS.contains(&input.rate_unit.as_str()) || !(0..=2_147_483_646).contains(&input.expected_revision) { return Err(bad_input()); }
    let (roles, tools, formats) = (Value::from(check_unique_slice(&input.roles, HIRING_ROLES, 1, 6)?), Value::from(check_unique_slice(&input.tools, HIRING_TOOLS, 0, 12)?), Value::from(check_unique_slice(&input.formats, HIRING_FORMATS, 0, 12)?));
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        lock_capacities(&client, &[actor.as_str()]).await?;
        let now_iso: String = client.query_opt(CLOCK_NOW_SQL, &[]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?.try_get(0).map_err(decode_err)?;
        let now_ms = parse_instant_ms(&now_iso)?;
        if starts_ms > now_ms || starts_ms.saturating_add(DAY_MS) < now_ms || ends_ms <= now_ms || ends_ms > now_ms.saturating_add(31 * DAY_MS) {
            return Err(conflict_code("hiring_availability_window", "현재 가능한 시작 시각과 31일 이내 작업 가능 기간을 확인해 주세요."));
        }
        let cur_rev = client.query_opt(SELECT_AVAILABILITY_REV_SQL, &[&actor]).await.map_err(map_pg_error)?.map(|r| r.try_get::<_, i32>(0).map_err(decode_err)).transpose()?.unwrap_or(0);
        if cur_rev != input.expected_revision { return Err(conflict_code("hiring_availability_conflict", "작업 가능 정보가 변경되었어요. 다시 불러와 주세요.")); }
        if (input.capacity as u32) < candidate_overlap(&client, &actor, None).await? { return Err(conflict_code("hiring_capacity_in_use", "이미 예약된 동시 작업 수보다 낮출 수 없어요. 예약을 먼저 취소해 주세요.")); }
        client.execute(UPDATE_CAPACITY_SQL, &[&actor, &input.capacity]).await.map_err(map_pg_error)?;
        let up = client.query_opt(UPSERT_AVAILABILITY_SQL, &[&actor, &input.starts_at, &input.ends_at, &now_iso, &roles, &tools, &formats, &input.min_rate, &input.rate_unit, &input.discoverable, &input.notification_opt_in]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?;
        if !input.notification_opt_in || !input.discoverable {
            client.query(LOCK_CANDIDATE_INVITATIONS_SQL, &[&actor]).await.map_err(map_pg_error)?;
            client.execute(CANCEL_CANDIDATE_INVITATIONS_SQL, &[&actor]).await.map_err(map_pg_error)?;
        }
        Ok(json!({ "revision": up.try_get::<_, i32>(0).map_err(decode_err)?, "confirmedAt": now_iso, "expiresAt": up.try_get::<_, String>(1).map_err(decode_err)? }))
    }))
}

/// 8. `GET /api/collaborations/hiring/posts/:postId/slots/:slotId/candidates`
pub fn discover_slot_candidates(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str, q: CandidateQuery) -> Result<Value, PgRwError> {
    let (post_id, slot_id) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string());
    if q.expected_revision.is_some_and(|r| !(1..=2_147_483_646).contains(&r)) { return Err(bad_input()); }
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        ensure_open(&post.status, post.hidden, post.past_deadline)?;
        expire_holds(&client, &post_id).await?;
        let sr = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound("탐색 가능한 모집 자리가 없어요.".into()))?;
        let (slot_rev, slot_state, slot_terms_v): (i32, String, Value) = (sr.try_get(1).map_err(decode_err)?, sr.try_get(2).map_err(decode_err)?, sr.try_get(3).map_err(decode_err)?);
        if !matches!(slot_state.as_str(), "open" | "matching") { return Err(PgRwError::NotFound("탐색 가능한 모집 자리가 없어요.".into())); }
        if q.expected_revision.is_some_and(|r| r != slot_rev) { return Err(conflict_code("hiring_slot_revision_mismatch", "모집 조건이 변경되었어요. 조건을 새로 불러온 뒤 다시 조회해 주세요.")); }
        let scope = CandidateCursorScope { post_id: &post_id, slot_id: &slot_id, terms_revision: slot_rev, post_version: post.version };
        let after = read_candidate_cursor(q.after.as_deref(), &scope)?;
        let terms = validate_slot_terms(&slot_terms_v)?;
        let (roles_j, tools_j, formats_j) = (json!([terms.role]), Value::from(terms.tools.clone()), Value::from(terms.formats.clone()));
        let rows = client.query(CANDIDATES_SQL, &[&actor, &roles_j, &tools_j, &formats_j, &terms.starts_at, &terms.due_at, &terms.max_rate, &terms.rate_unit, &after]).await.map_err(map_pg_error)?;
        let (observed_at, _) = ensure_current_open(&client, &post_id, Some(terms.due_ms)).await?;
        let has_more = rows.len() > 30;
        let (mut items, mut last_uid) = (Vec::with_capacity(rows.len().min(30)), None);
        for r in &rows[..rows.len().min(30)] {
            let (uid, name, rem): (String, Option<String>, i32) = (r.try_get(0).map_err(decode_err)?, r.try_get(1).map_err(decode_err)?, r.try_get(11).map_err(decode_err)?);
            last_uid = Some(uid.clone());
            items.push(json!({
                "userId": uid, "displayName": name.filter(|s| !s.is_empty()).unwrap_or_else(|| "창작자".into()),
                "startsAt": r.try_get::<_, String>(2).map_err(decode_err)?, "endsAt": r.try_get::<_, String>(3).map_err(decode_err)?,
                "confirmedAt": r.try_get::<_, String>(4).map_err(decode_err)?, "expiresAt": r.try_get::<_, String>(5).map_err(decode_err)?,
                "roles": r.try_get::<_, Value>(6).map_err(decode_err)?, "tools": r.try_get::<_, Value>(7).map_err(decode_err)?,
                "formats": r.try_get::<_, Value>(8).map_err(decode_err)?, "minRate": r.try_get::<_, i64>(9).map_err(decode_err)?,
                "rateUnit": r.try_get::<_, String>(10).map_err(decode_err)?, "capacity": rem,
                "reasons": ["선택한 역할 일치", "필요한 도구·납품 형식 일치", "작업 기간 포함", "희망 단가 조건 충족", format!("해당 기간 동시 작업 여력 {rem}건")],
            }));
        }
        Ok(json!({ "items": items, "ordering": "account-id", "limit": 30, "termsRevision": slot_rev, "observedAt": observed_at, "next": if has_more { last_uid.map(|u| write_candidate_cursor(&u, &scope)) } else { None } }))
    }))
}

/// 9. `POST /api/collaborations/hiring/posts/:postId/slots/:slotId/offers`
pub fn send_offer(pool: &PgRwPool, actor: &str, post_id: &str, slot_id: &str, input: OfferSendInput) -> Result<Value, PgRwError> {
    let (post_id, slot_id, mutation_id) = (check_uuid(post_id)?.to_string(), check_uuid(slot_id)?.to_string(), check_uuid(&input.mutation_id)?.to_string());
    let (candidate_id, expires_ms) = (check_trimmed(&input.candidate_id, 1, 128)?, parse_instant_ms(&input.expires_at)?);
    if !(1..=2_147_483_646).contains(&input.expected_revision) { return Err(bad_input()); }
    let action = format!("offer:{slot_id}");
    let digest = canonical_digest(&json!({ "candidateId": candidate_id, "expectedRevision": input.expected_revision, "expiresAt": input.expires_at, "mutationId": mutation_id }));
    let (actor, expires_at) = (actor.to_string(), input.expires_at);
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        if let Some(prev) = prior_receipt(&client, &actor, &action, &mutation_id, &digest).await? { return Ok(prev); }
        // 전역 잠금 순서: user FOR SHARE -> post FOR UPDATE -> advisory -> capacity FOR UPDATE -> expire_holds -> slot.
        let post = lock_post(&client, &post_id).await?;
        require_owner(&post, &actor)?;
        advisory_lock(&client, &format!("hiring-receipt:{actor}:{action}:{mutation_id}")).await?;
        if let Some(prev) = prior_receipt(&client, &actor, &action, &mutation_id, &digest).await? { return Ok(prev); }
        ensure_open(&post.status, post.hidden, post.past_deadline)?;
        require_active(&client, &candidate_id).await?;
        advisory_lock(&client, &format!("hiring-offer-send:{actor}")).await?;
        lock_capacities(&client, &[candidate_id.as_str()]).await?;
        expire_holds(&client, &post_id).await?;
        let sr = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?.ok_or_else(|| conflict_code("hiring_slot_changed", "모집 조건 또는 상태가 변경되었어요."))?;
        let (slot_rev, slot_state, slot_terms_v): (i32, String, Value) = (sr.try_get(1).map_err(decode_err)?, sr.try_get(2).map_err(decode_err)?, sr.try_get(3).map_err(decode_err)?);
        if slot_rev != input.expected_revision || !matches!(slot_state.as_str(), "open" | "matching") { return Err(conflict_code("hiring_slot_changed", "모집 조건 또는 상태가 변경되었어요.")); }
        let terms = validate_slot_terms(&slot_terms_v).map_err(|_| conflict_code("hiring_invalid_terms", "지원하지 않거나 유효하지 않은 보수 조건이에요. 모집 조건을 수정해 주세요."))?;
        let now_ms = parse_instant_ms(&client.query_opt(CLOCK_NOW_SQL, &[]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?.try_get::<_, String>(0).map_err(decode_err)?)?;
        if expires_ms <= now_ms || expires_ms > now_ms.saturating_add(2 * 3_600_000) { return Err(conflict_code("hiring_offer_expiry", "제안 만료 시각은 현재부터 2시간 이내여야 해요.")); }
        if !check_eligible(&client, &actor, &candidate_id, &terms, true).await? { return Err(conflict_code("hiring_candidate_ineligible", "후보의 동의·차단·가능 시간·조건 또는 작업 여력이 변경되었어요.")); }
        if client.query_opt(COUNT_DAILY_OFFERS_SQL, &[&actor]).await.map_err(map_pg_error)?.map(|r| r.try_get::<_, i32>(0).map_err(decode_err)).transpose()?.unwrap_or(0) >= 50 { return Err(PgRwError::RateLimited("24시간 제안 한도에 도달했어요.".into())); }
        if client.query_opt(CHECK_DUP_OFFER_SQL, &[&slot_id, &candidate_id]).await.map_err(map_pg_error)?.is_some() { return Err(conflict_code("hiring_offer_duplicate", "이미 제안했거나 거절한 후보에게 같은 자리의 제안을 반복할 수 없어요.")); }
        ensure_current_open(&client, &post_id, Some(terms.due_ms)).await?;
        let offer_id = new_uuid_v4();
        client.execute(INSERT_OFFER_SQL, &[&offer_id, &slot_id, &candidate_id, &actor, &slot_rev, &terms.value, &expires_at]).await.map_err(map_pg_error)?;
        let result = json!({ "id": offer_id });
        client.execute(INSERT_RECEIPT_SQL, &[&actor, &action, &mutation_id, &digest, &result]).await.map_err(map_pg_error)?;
        Ok(result)
    }))
}

/// 10. `GET /api/collaborations/hiring/offers`
pub fn list_offers(pool: &PgRwPool, actor: &str) -> Result<Value, PgRwError> {
    let actor = actor.to_string();
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        let rows = client.query(LIST_OFFERS_SQL, &[&actor]).await.map_err(map_pg_error)?;
        let mut items = Vec::with_capacity(rows.len());
        for r in rows {
            let (terms, raw_state): (Value, String) = (r.try_get(6).map_err(decode_err)?, r.try_get(7).map_err(decode_err)?);
            let exp_ms = parse_instant_ms(&r.try_get::<_, String>(8).map_err(decode_err)?)?;
            let (comm_id, comm_state): (Option<String>, Option<String>) = (r.try_get(10).map_err(decode_err)?, r.try_get(11).map_err(decode_err)?);
            let hold_ms = r.try_get::<_, Option<String>>(12).map_err(decode_err)?.as_deref().map(parse_instant_ms).transpose()?;
            let now_ms = parse_instant_ms(&r.try_get::<_, String>(13).map_err(decode_err)?)?;
            let unavailable: bool = r.try_get(14).map_err(decode_err)?;
            let due_expired = terms.get("dueAt").and_then(Value::as_str).and_then(parse_iso8601_ms).is_some_and(|d| d <= now_ms as i64);
            let expired = (matches!(raw_state.as_str(), "pending" | "accepted") && due_expired) || (raw_state == "pending" && exp_ms <= now_ms) || (raw_state == "accepted" && comm_state.as_deref() == Some("reserved") && hold_ms.is_some_and(|h| h <= now_ms));
            let state = if unavailable && matches!(raw_state.as_str(), "pending" | "accepted") { "cancelled" } else if expired { "expired" } else { raw_state.as_str() };
            let onboarding = if state == "accepted" { "pending" } else if comm_id.is_some() { "cancelled" } else { "not-started" };
            items.push(json!({
                "id": r.try_get::<_, String>(0).map_err(decode_err)?, "postId": r.try_get::<_, String>(1).map_err(decode_err)?,
                "slotId": r.try_get::<_, String>(2).map_err(decode_err)?, "candidateId": r.try_get::<_, String>(3).map_err(decode_err)?,
                "recruiterId": r.try_get::<_, String>(4).map_err(decode_err)?, "termsRevision": r.try_get::<_, i32>(5).map_err(decode_err)?,
                "terms": terms, "state": state, "expiresAt": r.try_get::<_, String>(8).map_err(decode_err)?,
                "createdAt": r.try_get::<_, String>(9).map_err(decode_err)?, "commitmentId": comm_id, "onboardingStatus": onboarding,
            }));
        }
        Ok(Value::Array(items))
    }))
}

/// 11. `POST /api/collaborations/hiring/offers/:id/accept`
pub fn accept_offer(pool: &PgRwPool, actor: &str, offer_id: &str, mutation_id: &str) -> Result<Value, PgRwError> {
    let (offer_id, mutation_id) = (check_uuid(offer_id)?.to_string(), check_uuid(mutation_id)?.to_string());
    let (action, digest, actor) = (format!("accept:{offer_id}"), canonical_digest(&json!({ "offerId": offer_id })), actor.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        if let Some(prev) = prior_receipt(&client, &actor, &action, &mutation_id, &digest).await? { return Ok(prev); }
        let ref_r = client.query_opt(SELECT_OFFER_POST_SQL, &[&offer_id]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound("제안을 찾을 수 없어요.".into()))?;
        let (post_id, slot_id, cand_id): (String, String, String) = (ref_r.try_get(0).map_err(decode_err)?, ref_r.try_get(1).map_err(decode_err)?, ref_r.try_get(2).map_err(decode_err)?);
        let post = lock_post(&client, &post_id).await?;
        require_active(&client, &post.owner_id).await?;
        if cand_id != actor { return Err(PgRwError::Forbidden("제안받은 계정만 수락할 수 있어요.".into())); }
        advisory_lock(&client, &format!("hiring-receipt:{actor}:{action}:{mutation_id}")).await?;
        if let Some(prev) = prior_receipt(&client, &actor, &action, &mutation_id, &digest).await? { return Ok(prev); }
        ensure_open(&post.status, post.hidden, post.past_deadline)?;
        let cap = lock_capacities(&client, &[actor.as_str()]).await?.first().map_or(1, |(_, c)| *c);
        expire_holds(&client, &post_id).await?;
        let sr = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?.ok_or_else(|| conflict_code("hiring_offer_unavailable", "제안이 만료되었거나 모집 조건·상태가 변경되었어요."))?;
        let or = client.query_opt(LOCK_OFFER_SQL, &[&offer_id]).await.map_err(map_pg_error)?.ok_or_else(|| conflict_code("hiring_offer_unavailable", "제안이 만료되었거나 모집 조건·상태가 변경되었어요."))?;
        let (slot_rev, slot_state): (i32, String) = (sr.try_get(1).map_err(decode_err)?, sr.try_get(2).map_err(decode_err)?);
        let (o_state, o_rev, o_terms_v): (String, i32, Value) = (or.try_get(0).map_err(decode_err)?, or.try_get(1).map_err(decode_err)?, or.try_get(2).map_err(decode_err)?);
        let (o_exp_ms, now_ms) = (parse_instant_ms(&or.try_get::<_, String>(3).map_err(decode_err)?)?, parse_instant_ms(&or.try_get::<_, String>(4).map_err(decode_err)?)?);
        if !matches!(slot_state.as_str(), "open" | "matching") || o_state != "pending" || o_exp_ms <= now_ms || o_rev != slot_rev { return Err(conflict_code("hiring_offer_unavailable", "제안이 만료되었거나 모집 조건·상태가 변경되었어요.")); }
        let terms = validate_slot_terms(&o_terms_v).map_err(|_| conflict_code("hiring_invalid_terms", "지원하지 않거나 유효하지 않은 보수 조건은 확정할 수 없어요."))?;
        if !check_eligible(&client, &post.owner_id, &actor, &terms, true).await? || candidate_overlap(&client, &actor, Some((terms.starts_ms, terms.due_ms))).await? >= cap as u32 {
            return Err(conflict_code("hiring_candidate_unavailable", "동의·차단·작업 가능 시간 또는 동시 작업 여력이 변경되었어요."));
        }
        let (accepted_iso, accepted_ms) = ensure_current_open(&client, &post_id, Some(terms.due_ms)).await?;
        if o_exp_ms <= accepted_ms { return Err(conflict_code("hiring_offer_expired", "제안이 만료되었어요.")); }
        let commitment_id = new_uuid_v4();
        let hold_iso: String = client.query_opt(INSERT_COMMITMENT_SQL, &[&commitment_id, &slot_id, &offer_id, &actor, &terms.starts_at, &terms.due_at, &accepted_iso]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::Unavailable(STORE_UNAVAILABLE_MSG.into()))?.try_get(0).map_err(decode_err)?;
        client.execute(UPDATE_OFFER_STATE_SQL, &[&offer_id, &"accepted"]).await.map_err(map_pg_error)?;
        client.query(LOCK_SLOT_INVITATIONS_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        client.execute(RESERVE_SLOT_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        client.execute(INSERT_OUTBOX_SQL, &[&new_uuid_v4(), &commitment_id, &json!({ "commitmentId": commitment_id, "postId": post_id, "slotId": slot_id })]).await.map_err(map_pg_error)?;
        client.execute(COMPLETE_SLOT_CAMPAIGN_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        client.execute(CANCEL_SLOT_INVITATIONS_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        let result = json!({ "offerId": offer_id, "commitmentId": commitment_id, "holdExpiresAt": hold_iso, "onboardingStatus": "pending", "documentAccessGranted": false });
        client.execute(INSERT_RECEIPT_SQL, &[&actor, &action, &mutation_id, &digest, &result]).await.map_err(map_pg_error)?;
        Ok(result)
    }))
}

/// 12. `PATCH /api/collaborations/hiring/offers/:id`
pub fn change_offer(pool: &PgRwPool, actor: &str, offer_id: &str, offer_action: &str, mutation_id: &str) -> Result<Value, PgRwError> {
    let (offer_id, mutation_id) = (check_uuid(offer_id)?.to_string(), check_uuid(mutation_id)?.to_string());
    if !matches!(offer_action, "decline" | "cancel") { return Err(bad_input()); }
    let (action_key, digest, actor, offer_action) = (format!("offer-action:{offer_id}"), canonical_digest(&json!({ "action": offer_action })), actor.to_string(), offer_action.to_string());
    pool.with_rw_tx(|tx| Box::pin(async move {
        let client = PgRwClient::Tx(tx);
        begin_ready(&client).await?;
        require_active(&client, &actor).await?;
        let ref_r = client.query_opt(SELECT_OFFER_POST_SQL, &[&offer_id]).await.map_err(map_pg_error)?.ok_or_else(|| PgRwError::NotFound("제안을 찾을 수 없어요.".into()))?;
        let (post_id, slot_id, cand_id): (String, String, String) = (ref_r.try_get(0).map_err(decode_err)?, ref_r.try_get(1).map_err(decode_err)?, ref_r.try_get(2).map_err(decode_err)?);
        let post = lock_post(&client, &post_id).await?;
        if actor != cand_id && actor != post.owner_id { return Err(PgRwError::NotFound("제안을 찾을 수 없어요.".into())); }
        if offer_action == "decline" && actor != cand_id { return Err(PgRwError::Forbidden("후보만 거절할 수 있어요.".into())); }
        advisory_lock(&client, &format!("hiring-receipt:{actor}:{action_key}:{mutation_id}")).await?;
        if let Some(prev) = prior_receipt(&client, &actor, &action_key, &mutation_id, &digest).await? { return Ok(prev); }
        lock_capacities(&client, &[cand_id.as_str()]).await?;
        expire_holds(&client, &post_id).await?;
        let _sr = client.query_opt(LOCK_SLOT_SQL, &[&slot_id, &post_id]).await.map_err(map_pg_error)?;
        let cur_state: String = client.query_opt(LOCK_OFFER_SQL, &[&offer_id]).await.map_err(map_pg_error)?.ok_or_else(|| conflict_code("hiring_offer_closed", "이미 종료된 제안이에요."))?.try_get(0).map_err(decode_err)?;
        if !matches!(cur_state.as_str(), "pending" | "accepted") { return Err(conflict_code("hiring_offer_closed", "이미 종료된 제안이에요.")); }
        let next_state = if offer_action == "decline" { "declined" } else { "cancelled" };
        client.execute(UPDATE_OFFER_STATE_SQL, &[&offer_id, &next_state]).await.map_err(map_pg_error)?;
        client.execute(CANCEL_OFFER_COMMITMENT_SQL, &[&offer_id]).await.map_err(map_pg_error)?;
        client.execute(REOPEN_SLOT_IF_UNHELD_SQL, &[&slot_id]).await.map_err(map_pg_error)?;
        expire_holds(&client, &post_id).await?;
        let result = crate::http_types::json_ok();
        client.execute(INSERT_RECEIPT_SQL, &[&actor, &action_key, &mutation_id, &digest, &result]).await.map_err(map_pg_error)?;
        Ok(result)
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_positions_lock_free_and_zero_ddl() {
        let up = PUBLIC_POSITIONS_SQL.to_ascii_uppercase();
        assert!(!up.contains("FOR UPDATE") && !up.contains("FOR SHARE") && !up.contains("REQUIRE_READY"));
        assert!(CANDIDATES_SQL.find("WHERE m.capacity > COALESCE(pk.peak, 0)").unwrap() < CANDIDATES_SQL.find("LIMIT 31").unwrap());
        assert!(CANDIDATES_SQL.contains(r#"COLLATE "C""#) && LOCK_CAPACITIES_SQL.contains(r#"ORDER BY user_id COLLATE "C" FOR UPDATE"#));
        for sql in [PUBLIC_POSITIONS_SQL, CANDIDATES_SQL, LOCK_SLOT_SQL, LOCK_OFFER_SQL, INSERT_OFFER_SQL, INSERT_COMMITMENT_SQL, INSERT_OUTBOX_SQL, UPSERT_AVAILABILITY_SQL, LOCK_POST_INVITATIONS_SQL, LOCK_SLOT_INVITATIONS_SQL, LOCK_CANDIDATE_INVITATIONS_SQL].into_iter().chain(EXPIRE_HOLDS_SQLS) {
            let s = sql.to_ascii_uppercase();
            for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE "] { assert!(!s.contains(kw), "DDL {kw} in {sql}"); }
        }
    }

    #[test]
    fn rejects_revenue_share_cursor_roundtrip_and_overlap_math() {
        let mut terms = json!({
            "model": "co-creation", "role": "lineart", "publicScope": "1화 선화", "quantity": 10, "quantityUnit": "cut",
            "startsAt": "2026-12-27T00:00:00Z", "dueAt": "2026-12-30T00:00:00Z", "timeZone": "Asia/Seoul",
            "compensation": "revenue-share", "currency": "KRW", "minRate": 0, "maxRate": 0, "rateUnit": "cut",
            "tools": ["Clip Studio Paint"], "formats": ["CLIP"], "revisionRounds": 2, "acceptanceCriteria": "깔끔한 선",
            "ndaRequired": false, "creditPolicy": "필명 표기", "portfolioPolicy": "allowed", "aiPolicy": "prohibited",
        });
        assert!(validate_slot_terms(&terms).is_err());
        terms["compensation"] = json!("paid"); terms["minRate"] = json!(50000); terms["maxRate"] = json!(80000);
        assert!(validate_slot_terms(&terms).is_ok());
        let scope = CandidateCursorScope { post_id: "p1", slot_id: "s1", terms_revision: 2, post_version: 3 };
        let token = write_candidate_cursor("user-002", &scope);
        assert_eq!(read_candidate_cursor(Some(&token), &scope).unwrap().as_deref(), Some("user-002"));
        assert!(matches!(read_candidate_cursor(Some(&token), &CandidateCursorScope { terms_revision: 3, ..scope }), Err(PgRwError::Conflict { .. })));
        assert!(read_candidate_cursor(Some("AA=="), &scope).is_err() && read_candidate_cursor(Some("AB"), &scope).is_err());
        assert_eq!(peak_overlap(&[(10, 20), (20, 30)], None), 1);
        assert_eq!(peak_overlap(&[(10, 25), (20, 30), (22, 24)], None), 3);
        assert_eq!(peak_overlap(&[(10, 25), (20, 30)], Some((25, 40))), 1);
        assert_eq!(peak_overlap(&[(10, 20)], Some((20, 30))), 0);
    }

    #[test]
    fn deadlock_lock_order_and_retryable_sqlstates() {
        for code in ["40P01", "40001", "55P03"] {
            assert!(matches!(map_pg_sqlstate(code), Some(PgRwError::Conflict { code: Some(c), .. }) if c == "CONCURRENT_MODIFICATION"), "expected 409 for {code}");
        }
        assert!(map_pg_sqlstate("42P01").is_none());
        for sql in [LOCK_POST_INVITATIONS_SQL, LOCK_SLOT_INVITATIONS_SQL, LOCK_CANDIDATE_INVITATIONS_SQL] {
            assert!(sql.contains("ORDER BY") && sql.contains(r#"COLLATE "C" FOR UPDATE"#), "unordered lock SQL: {sql}");
        }
        let src = include_str!("slots_offers.rs");
        let slice = |start: &str, end: &str| src.split(start).nth(1).unwrap().split(end).next().unwrap();
        for f in [slice("fn save_slot(", "pub fn set_slot_state("), slice("pub fn set_slot_state(", "pub fn list_public_positions("), slice("pub fn change_offer(", "#[cfg(test)]")] {
            assert!(f.find("require_active(").unwrap() < f.find("lock_post(").unwrap());
        }
        let avail = slice("pub fn save_my_availability(", "pub fn discover_slot_candidates(");
        assert!(avail.find("lock_capacities(").unwrap() < avail.find("LOCK_CANDIDATE_INVITATIONS_SQL").unwrap() && avail.find("LOCK_CANDIDATE_INVITATIONS_SQL").unwrap() < avail.find("CANCEL_CANDIDATE_INVITATIONS_SQL").unwrap());
        for f in [slice("pub fn send_offer(", "pub fn list_offers("), slice("pub fn accept_offer(", "pub fn change_offer("), slice("pub fn change_offer(", "#[cfg(test)]")] {
            assert!(f.find("lock_capacities(").unwrap() < f.find("expire_holds(").unwrap());
        }
    }
}
