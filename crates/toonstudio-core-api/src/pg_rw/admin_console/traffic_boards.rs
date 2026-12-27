#![forbid(unsafe_code)]
//! 관리자 트래픽 집계(3)·개인 작업 보드(2)·AI 운영 보드(2) PG17 R/W 저장소 (7개 라우트).
//!
//! - 트래픽(`0036`, `0066`, `traffic_web_vital`): PostgreSQL 전용 SQL(`generate_series`,
//!   `make_interval`, `date_trunc`, `FILTER`, `jsonb_build_object`, `jsonb_agg`). SQLite 문법 금지.
//!   모든 시각 컬럼은 `timestamptz` / `timestamptz(3)`이며 비잠금 `with_query_client`로 조회한다.
//! - 개인 작업 보드(`0125` `admin_cloud_workboard*`): `ENABLE ROW LEVEL SECURITY` + 정책 0개.
//!   운영 DB 역할은 테이블 소유자 또는 `BYPASSRLS`여야 하며 런타임에서 RLS/정책 DDL을 실행하지 않는다.
//!   `FOR SHARE`/`FOR UPDATE` 잠금을 쓰므로 읽기/저장 모두 `with_rw_tx`로 연다.
//! - AI 운영 보드(`0126` `admin_ai_operations_*`): `timestamptz`, `int4` 리비전, 감사 무결성 검증.
//!   `FOR SHARE`/`FOR UPDATE` 잠금을 쓰므로 읽기/저장 모두 `with_rw_tx`로 연다.

use std::collections::BTreeMap;

use serde_json::{json, Map, Value};
use tokio_postgres::types::FromSql;
use tokio_postgres::{Error as PgError, Row};

use crate::crypto::{constant_time_eq, format_iso8601_utc, sha256_hex, unix_timestamp_ms};
use crate::pg_rw::{PgRwClient, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

const SUPPORTED_RANGES: [i32; 4] = [1, 7, 30, 90];
const DEFAULT_RETENTION_DAYS: i32 = 90;
const DAY_MS: u64 = 24 * 60 * 60 * 1_000;
const MIN_WEB_VITALS_SAMPLES: usize = 30;
const REGRESSION_RELATIVE_THRESHOLD: f64 = 0.2;

pub const CLOUD_WORKBOARD_BOARD_ID: &str = "cloud-workboard-v1";
const MAX_SAFE_INT: i64 = 9_007_199_254_740_991;
const MAX_WORKBOARD_TASKS: usize = 400;
const MAX_AI_OPS_BYTES: usize = 2 * 1024 * 1024;
const MAX_AI_OPS_PG_BYTES: i32 = 4 * 1024 * 1024;
const MAX_ACTOR_UTF16_LEN: usize = 256;

const LOGIN_REQUIRED_MSG: &str = "로그인이 필요해요.";
const STAFF_ONLY_MSG: &str = "관리자 전용 페이지예요.";
const WORKBOARD_ADMIN_MSG: &str = "활성 관리자 계정만 개인 작업 보드를 사용할 수 있어요.";
const WORKBOARD_INVALID_MSG: &str = "작업 보드의 형식과 근거 정보를 확인해주세요.";
const WORKBOARD_UNAVAILABLE_MSG: &str = "작업 보드 저장소를 확인할 수 없어요. 데이터베이스 준비 상태를 확인해주세요.";
const AI_OPS_LOGIN_MSG: &str = "관리자 로그인이 필요해요.";
const AI_OPS_READ_FORBIDDEN_MSG: &str = "관리자 권한을 확인할 수 없어요.";
const AI_OPS_WRITE_FORBIDDEN_MSG: &str = "운영 보드 수정은 관리자만 할 수 있어요.";
const AI_OPS_UNAVAILABLE_MSG: &str = "운영 보드 저장소를 확인할 수 없어요. 기존 기록을 초기화하지 않았어요. 관리자에게 문의하세요.";

// ── 인증·공통 SQL ─────────────────────────────────────────────────────────────
const REQUIRE_STAFF_CLIENT_SQL: &str = r#"SELECT LOWER("role")::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "mergedIntoUserId" IS NULL LIMIT 1"#;
const REQUIRE_STAFF_FOR_SHARE_SQL: &str = r#"SELECT LOWER("role")::text FROM public."user" WHERE "id" = $1::text AND "status" = 'active' AND "mergedIntoUserId" IS NULL LIMIT 1 FOR SHARE"#;
const CHECK_JSONB_BYTES_SQL: &str = "SELECT octet_length($1::text::jsonb::text)::int4";

// ── 1. 트래픽 집계 (PostgreSQL 17 `timestamptz` 비잠금 SQL) ───────────────────
const TRAFFIC_OVERVIEW_PG_SQL: &str = r#"WITH events AS MATERIALIZED (
  SELECT occurred_at, visitor_hash, session_hash, path, title, source, medium, campaign, country_code, device_type, browser, load_time_ms
  FROM public.traffic_page_view WHERE occurred_at >= $1::text::timestamptz AND occurred_at <= $3::text::timestamptz AND NOT is_bot
), share_events AS MATERIALIZED (
  SELECT occurred_at, visitor_hash, session_hash, path, channel, outcome, country_code, device_type, browser
  FROM public.traffic_share_event WHERE occurred_at >= $1::text::timestamptz AND occurred_at <= $3::text::timestamptz
), sessions AS MATERIALIZED (
  SELECT visitor_hash, session_hash, page_views, engaged_seconds
  FROM public.traffic_session WHERE first_seen_at >= $1::text::timestamptz AND first_seen_at <= $3::text::timestamptz AND NOT is_bot
), active_sessions AS (
  SELECT visitor_hash, session_hash FROM public.traffic_session WHERE last_seen_at >= $3::text::timestamptz - interval '5 minutes' AND NOT is_bot
), series_buckets AS (
  SELECT generate_series(to_timestamp(floor(extract(epoch FROM $1::text::timestamptz) / $2::int4) * $2::int4), to_timestamp(floor(extract(epoch FROM $3::text::timestamptz) / $2::int4) * $2::int4), make_interval(secs => $2::int4)) AS bucket
), series_aggregates AS (
  SELECT to_timestamp(floor(extract(epoch FROM occurred_at) / $2::int4) * $2::int4) AS bucket, count(*)::int4 AS page_views, count(DISTINCT visitor_hash)::int4 AS visitors, count(DISTINCT session_hash)::int4 AS sessions FROM events GROUP BY bucket
), series_rows AS (
  SELECT b.bucket, COALESCE(a.page_views, 0)::int4 AS page_views, COALESCE(a.visitors, 0)::int4 AS visitors, COALESCE(a.sessions, 0)::int4 AS sessions FROM series_buckets AS b LEFT JOIN series_aggregates AS a USING (bucket) ORDER BY b.bucket
), realtime_buckets AS (
  SELECT generate_series(date_trunc('minute', $3::text::timestamptz) - interval '29 minutes', date_trunc('minute', $3::text::timestamptz), interval '1 minute') AS bucket
), realtime_aggregates AS (
  SELECT date_trunc('minute', occurred_at) AS bucket, count(*)::int4 AS page_views, count(DISTINCT visitor_hash)::int4 AS visitors FROM events WHERE occurred_at >= $3::text::timestamptz - interval '30 minutes' GROUP BY bucket
), realtime_rows AS (
  SELECT b.bucket, COALESCE(a.page_views, 0)::int4 AS page_views, COALESCE(a.visitors, 0)::int4 AS visitors FROM realtime_buckets AS b LEFT JOIN realtime_aggregates AS a USING (bucket) ORDER BY b.bucket
), top_page_rows AS (
  SELECT path, max(title) AS title, count(*)::int4 AS page_views, count(DISTINCT visitor_hash)::int4 AS visitors, count(DISTINCT session_hash)::int4 AS sessions, round(avg(load_time_ms))::int4 AS average_load_time_ms FROM events GROUP BY path ORDER BY page_views DESC, visitors DESC, path LIMIT 12
), source_rows AS (
  SELECT source, medium, count(*)::int4 AS page_views, count(DISTINCT visitor_hash)::int4 AS visitors FROM events GROUP BY source, medium ORDER BY page_views DESC, visitors DESC, source LIMIT 10
), device_rows AS (
  SELECT device_type AS label, count(*)::int4 AS page_views, count(DISTINCT visitor_hash)::int4 AS visitors FROM events GROUP BY device_type ORDER BY page_views DESC, label
), browser_rows AS (
  SELECT browser AS label, count(*)::int4 AS page_views, count(DISTINCT visitor_hash)::int4 AS visitors FROM events GROUP BY browser ORDER BY page_views DESC, label LIMIT 8
), country_rows AS (
  SELECT COALESCE(country_code, 'Unknown') AS label, count(*)::int4 AS page_views, count(DISTINCT visitor_hash)::int4 AS visitors FROM events GROUP BY COALESCE(country_code, 'Unknown') ORDER BY page_views DESC, label LIMIT 10
), recent_rows AS (
  SELECT occurred_at, path, source, medium, country_code, device_type, browser FROM events ORDER BY occurred_at DESC LIMIT 24
), visitor_frequency AS (
  SELECT visitor_hash, count(DISTINCT session_hash)::int4 AS session_count FROM events GROUP BY visitor_hash
), share_channel_rows AS (
  SELECT channel, count(*)::int4 AS attempts, count(*) FILTER (WHERE outcome = 'opened')::int4 AS opened, count(*) FILTER (WHERE outcome = 'completed')::int4 AS completed, count(*) FILTER (WHERE outcome = 'failed')::int4 AS failed, count(*) FILTER (WHERE outcome = 'cancelled')::int4 AS cancelled FROM share_events GROUP BY channel ORDER BY attempts DESC, channel
), share_content_rows AS (
  SELECT path, count(*)::int4 AS attempts, count(*) FILTER (WHERE outcome = 'opened')::int4 AS opened, count(*) FILTER (WHERE outcome = 'completed')::int4 AS completed, count(*) FILTER (WHERE outcome IN ('opened', 'completed'))::int4 AS handoffs FROM share_events GROUP BY path ORDER BY attempts DESC, handoffs DESC, path LIMIT 12
), share_totals AS (
  SELECT count(*)::int4 AS attempts, count(*) FILTER (WHERE outcome = 'opened')::int4 AS opened, count(*) FILTER (WHERE outcome = 'completed')::int4 AS completed, count(*) FILTER (WHERE outcome = 'failed')::int4 AS failed, count(*) FILTER (WHERE outcome = 'cancelled')::int4 AS cancelled, count(DISTINCT visitor_hash)::int4 AS unique_sharers FROM share_events
), share_attribution AS (
  SELECT count(*)::int4 AS page_views, count(DISTINCT visitor_hash)::int4 AS visitors, count(DISTINCT session_hash)::int4 AS sessions FROM events WHERE campaign = 'content_share'
), totals AS (
  SELECT count(*)::int4 AS page_views, count(DISTINCT visitor_hash)::int4 AS visitors, count(DISTINCT session_hash)::int4 AS sessions, min(occurred_at) AS coverage_start_at, max(occurred_at) AS latest_at, round(avg(load_time_ms))::int4 AS average_load_time_ms FROM events
), engagement AS (
  SELECT count(*) FILTER (WHERE page_views > 1 OR engaged_seconds >= 10)::int4 AS engaged_sessions, count(*) FILTER (WHERE page_views <= 1 AND engaged_seconds < 10)::int4 AS bounced_sessions, round(avg(engaged_seconds))::int4 AS average_engaged_seconds, round(avg(page_views)::numeric, 2) AS page_views_per_session FROM sessions WHERE page_views > 0
)
SELECT jsonb_build_object(
  'generatedAt', to_char(($3::text::timestamptz AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'rangeDays', $4::int4, 'bucketSeconds', $2::int4,
  'status', CASE WHEN (SELECT page_views FROM totals) > 0 OR COALESCE((SELECT attempts FROM share_totals), 0) > 0 THEN 'live' ELSE 'empty' END,
  'storageMode', 'first-party-postgres-v2', 'retentionDays', $5::int4,
  'privacy', jsonb_build_object('storesRawIp', false, 'storesQueryString', false, 'honorsBrowserPrivacySignals', true, 'adminPathsExcluded', true),
  'realtime', jsonb_build_object('windowMinutes', 5, 'activeVisitors', COALESCE((SELECT count(DISTINCT visitor_hash) FROM active_sessions), 0), 'activeSessions', COALESCE((SELECT count(*) FROM active_sessions), 0), 'pageViews5m', COALESCE((SELECT count(*) FROM events WHERE occurred_at >= $3::text::timestamptz - interval '5 minutes'), 0), 'pageViews30m', COALESCE((SELECT count(*) FROM events WHERE occurred_at >= $3::text::timestamptz - interval '30 minutes'), 0), 'latestAt', (SELECT CASE WHEN latest_at IS NULL THEN NULL ELSE to_char((latest_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END FROM totals)),
  'totals', jsonb_build_object('pageViews', COALESCE((SELECT page_views FROM totals), 0), 'uniqueVisitors', COALESCE((SELECT visitors FROM totals), 0), 'sessions', COALESCE((SELECT sessions FROM totals), 0), 'returningVisitors', COALESCE((SELECT count(*) FROM visitor_frequency WHERE session_count > 1), 0), 'coverageStartAt', (SELECT CASE WHEN coverage_start_at IS NULL THEN NULL ELSE to_char((coverage_start_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END FROM totals), 'latestAt', (SELECT CASE WHEN latest_at IS NULL THEN NULL ELSE to_char((latest_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END FROM totals), 'averageLoadTimeMs', (SELECT average_load_time_ms FROM totals)),
  'engagement', jsonb_build_object('engagedSessions', COALESCE((SELECT engaged_sessions FROM engagement), 0), 'bounceRate', CASE WHEN (COALESCE((SELECT engaged_sessions FROM engagement), 0) + COALESCE((SELECT bounced_sessions FROM engagement), 0)) = 0 THEN 0 ELSE round(COALESCE((SELECT bounced_sessions FROM engagement), 0)::numeric / (COALESCE((SELECT engaged_sessions FROM engagement), 0) + COALESCE((SELECT bounced_sessions FROM engagement), 0)) * 100, 1) END, 'averageEngagedSeconds', COALESCE((SELECT average_engaged_seconds FROM engagement), 0), 'pageViewsPerSession', COALESCE((SELECT page_views_per_session FROM engagement), 0)),
  'sharing', jsonb_build_object('attempts', COALESCE((SELECT attempts FROM share_totals), 0), 'opened', COALESCE((SELECT opened FROM share_totals), 0), 'completed', COALESCE((SELECT completed FROM share_totals), 0), 'failed', COALESCE((SELECT failed FROM share_totals), 0), 'cancelled', COALESCE((SELECT cancelled FROM share_totals), 0), 'uniqueSharers', COALESCE((SELECT unique_sharers FROM share_totals), 0), 'attributedPageViews', COALESCE((SELECT page_views FROM share_attribution), 0), 'attributedVisitors', COALESCE((SELECT visitors FROM share_attribution), 0), 'attributedSessions', COALESCE((SELECT sessions FROM share_attribution), 0),
    'channels', COALESCE((SELECT jsonb_agg(jsonb_build_object('channel', channel, 'attempts', attempts, 'opened', opened, 'completed', completed, 'failed', failed, 'cancelled', cancelled) ORDER BY attempts DESC, channel) FROM share_channel_rows), '[]'::jsonb),
    'topContent', COALESCE((SELECT jsonb_agg(jsonb_build_object('path', path, 'attempts', attempts, 'opened', opened, 'completed', completed) ORDER BY attempts DESC, handoffs DESC, path) FROM share_content_rows), '[]'::jsonb)),
  'series', COALESCE((SELECT jsonb_agg(jsonb_build_object('bucket', to_char((bucket AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'pageViews', page_views, 'visitors', visitors, 'sessions', sessions) ORDER BY bucket) FROM series_rows), '[]'::jsonb),
  'realtimeSeries', COALESCE((SELECT jsonb_agg(jsonb_build_object('bucket', to_char((bucket AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'pageViews', page_views, 'visitors', visitors) ORDER BY bucket) FROM realtime_rows), '[]'::jsonb),
  'topPages', COALESCE((SELECT jsonb_agg(jsonb_build_object('path', path, 'title', title, 'pageViews', page_views, 'visitors', visitors, 'sessions', sessions, 'averageLoadTimeMs', average_load_time_ms) ORDER BY page_views DESC, visitors DESC, path) FROM top_page_rows), '[]'::jsonb),
  'sources', COALESCE((SELECT jsonb_agg(jsonb_build_object('source', source, 'medium', medium, 'pageViews', page_views, 'visitors', visitors) ORDER BY page_views DESC, visitors DESC, source) FROM source_rows), '[]'::jsonb),
  'devices', COALESCE((SELECT jsonb_agg(jsonb_build_object('label', label, 'pageViews', page_views, 'visitors', visitors) ORDER BY page_views DESC, label) FROM device_rows), '[]'::jsonb),
  'browsers', COALESCE((SELECT jsonb_agg(jsonb_build_object('label', label, 'pageViews', page_views, 'visitors', visitors) ORDER BY page_views DESC, label) FROM browser_rows), '[]'::jsonb),
  'countries', COALESCE((SELECT jsonb_agg(jsonb_build_object('label', label, 'pageViews', page_views, 'visitors', visitors) ORDER BY page_views DESC, label) FROM country_rows), '[]'::jsonb),
  'recent', COALESCE((SELECT jsonb_agg(jsonb_build_object('occurredAt', to_char((occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'path', path, 'source', source, 'medium', medium, 'countryCode', country_code, 'deviceType', device_type, 'browser', browser) ORDER BY occurred_at DESC) FROM recent_rows), '[]'::jsonb)
)::text AS analytics"#;

const TRAFFIC_PULSE_PG_SQL: &str = r#"WITH active_sessions AS (
  SELECT visitor_hash, session_hash FROM public.traffic_session WHERE last_seen_at >= $1::text::timestamptz AND NOT is_bot
), recent_page_views AS MATERIALIZED (
  SELECT occurred_at, visitor_hash FROM public.traffic_page_view WHERE occurred_at >= $2::text::timestamptz AND occurred_at <= $3::text::timestamptz AND NOT is_bot
), realtime_buckets AS (
  SELECT generate_series(date_trunc('minute', $3::text::timestamptz) - interval '29 minutes', date_trunc('minute', $3::text::timestamptz), interval '1 minute') AS bucket
), realtime_aggregates AS (
  SELECT date_trunc('minute', occurred_at) AS bucket, count(*)::int4 AS page_views, count(DISTINCT visitor_hash)::int4 AS visitors FROM recent_page_views GROUP BY bucket
), realtime_rows AS (
  SELECT b.bucket, COALESCE(a.page_views, 0)::int4 AS page_views, COALESCE(a.visitors, 0)::int4 AS visitors FROM realtime_buckets AS b LEFT JOIN realtime_aggregates AS a USING (bucket) ORDER BY b.bucket
)
SELECT jsonb_build_object(
  'generatedAt', to_char(($3::text::timestamptz AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'windowMinutes', 5,
  'activeVisitors', COALESCE((SELECT count(DISTINCT visitor_hash) FROM active_sessions), 0),
  'activeSessions', COALESCE((SELECT count(*) FROM active_sessions), 0),
  'pageViews5m', COALESCE((SELECT count(*) FROM recent_page_views WHERE occurred_at >= $1::text::timestamptz), 0),
  'pageViews30m', COALESCE((SELECT count(*) FROM recent_page_views), 0),
  'latestAt', (SELECT CASE WHEN max(occurred_at) IS NULL THEN NULL ELSE to_char((max(occurred_at) AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END FROM recent_page_views),
  'series', COALESCE((SELECT jsonb_agg(jsonb_build_object('bucket', to_char((bucket AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'pageViews', page_views, 'visitors', visitors) ORDER BY bucket) FROM realtime_rows), '[]'::jsonb)
)::text AS pulse"#;

const LIST_WEB_VITALS_SAMPLES_PG_SQL: &str = r#"SELECT path::text, lcp_ms::int4, cls::float8, inp_ms::int4 FROM public.traffic_web_vital WHERE occurred_at >= $1::text::timestamptz AND occurred_at < $2::text::timestamptz AND ($3::text IS NULL OR device_type = $3::text) AND path IN ('/', '/discover') ORDER BY occurred_at ASC LIMIT 200000"#;

// ── 2. 개인 작업 보드 (`0125` RLS ON / 0 policies / `timestamptz`) ────────────
const SELECT_WORKBOARD_FOR_SHARE_SQL: &str = r#"SELECT payload::text, revision::int8, CASE WHEN stored_at IS NULL THEN NULL ELSE to_char((stored_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END FROM public.admin_cloud_workboard WHERE owner_user_id = $1::text AND board_id = $2::text FOR SHARE"#;
const SELECT_WORKBOARD_FOR_UPDATE_SQL: &str = r#"SELECT payload::text, revision::int8, CASE WHEN stored_at IS NULL THEN NULL ELSE to_char((stored_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END FROM public.admin_cloud_workboard WHERE owner_user_id = $1::text AND board_id = $2::text FOR UPDATE"#;
const ENSURE_WORKBOARD_ROW_SQL: &str = r#"INSERT INTO public.admin_cloud_workboard (owner_user_id, board_id, payload) VALUES ($1::text, $2::text, $3::text::jsonb) ON CONFLICT (owner_user_id, board_id) DO NOTHING"#;
const SELECT_WORKBOARD_AUDIT_SQL: &str = r#"SELECT mutation_id::text, to_char((occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), task_count::int4 FROM public.admin_cloud_workboard_audit WHERE owner_user_id = $1::text AND board_id = $2::text AND revision <= $3::int8 ORDER BY revision DESC LIMIT 200"#;
const SELECT_WORKBOARD_RECEIPT_SQL: &str = r#"SELECT request_digest::text FROM public.admin_cloud_workboard_receipt WHERE owner_user_id = $1::text AND board_id = $2::text AND mutation_id = $3::text::uuid"#;
const UPDATE_WORKBOARD_SQL: &str = r#"UPDATE public.admin_cloud_workboard SET payload = $3::text::jsonb, revision = revision + 1, stored_at = clock_timestamp() WHERE owner_user_id = $1::text AND board_id = $2::text RETURNING payload::text, revision::int8, to_char((stored_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_WORKBOARD_AUDIT_SQL: &str = r#"INSERT INTO public.admin_cloud_workboard_audit (owner_user_id, board_id, revision, actor_user_id, mutation_id, before_digest, after_digest, task_count, occurred_at) VALUES ($1::text, $2::text, $3::int8, $1::text, $4::text::uuid, $5::text, $6::text, $7::int4, $8::text::timestamptz)"#;
const INSERT_WORKBOARD_RECEIPT_SQL: &str = r#"INSERT INTO public.admin_cloud_workboard_receipt (owner_user_id, board_id, mutation_id, request_digest, accepted_revision) VALUES ($1::text, $2::text, $3::text::uuid, $4::text, $5::int8)"#;

// ── 3. AI 운영 보드 (`0126` `timestamptz` / `int4` 리비전) ────────────────────
const SELECT_AI_OPS_FOR_SHARE_SQL: &str = r#"SELECT revision::int4, payload::text, CASE WHEN updated_at IS NULL THEN NULL ELSE to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END FROM public.admin_ai_operations_board WHERE id = 1 FOR SHARE"#;
const SELECT_AI_OPS_FOR_UPDATE_SQL: &str = r#"SELECT revision::int4, payload::text, CASE WHEN updated_at IS NULL THEN NULL ELSE to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') END FROM public.admin_ai_operations_board WHERE id = 1 FOR UPDATE"#;
const SELECT_AI_OPS_AUDIT_SQL: &str = r#"SELECT revision::int4, actor_user_id::text, before_digest::text, after_digest::text, to_char((occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') FROM public.admin_ai_operations_audit ORDER BY revision DESC LIMIT 50"#;
const SELECT_AI_OPS_RECEIPT_BY_REV_SQL: &str = r#"SELECT actor_user_id::text FROM public.admin_ai_operations_receipt WHERE accepted_revision = $1::int4"#;
const SELECT_AI_OPS_RECEIPT_BY_MUT_SQL: &str = r#"SELECT request_digest::text, accepted_revision::int4 FROM public.admin_ai_operations_receipt WHERE actor_user_id = $1::text AND mutation_id = $2::text::uuid"#;
const UPDATE_AI_OPS_SQL: &str = r#"UPDATE public.admin_ai_operations_board SET revision = $1::int4, payload = $2::text::jsonb, updated_at = now() WHERE id = 1 AND revision = $3::int4 RETURNING revision::int4, payload::text, to_char((updated_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')"#;
const INSERT_AI_OPS_AUDIT_SQL: &str = r#"INSERT INTO public.admin_ai_operations_audit (revision, actor_user_id, before_digest, after_digest) VALUES ($1::int4, $2::text, $3::text, $4::text)"#;
const INSERT_AI_OPS_RECEIPT_SQL: &str = r#"INSERT INTO public.admin_ai_operations_receipt (actor_user_id, mutation_id, request_digest, accepted_revision) VALUES ($1::text, $2::text::uuid, $3::text, $4::int4)"#;

pub type ValidateWorkboardUpdateFn = fn(&Value, &Value, i64) -> Result<(), String>;
pub type ValidateAiOpsPriorFn = fn(&Value, Option<&Value>) -> Result<(), String>;

#[derive(Debug, Clone)]
pub struct CloudWorkboardSaveInput {
    pub expected_revision: i64,
    pub mutation_id: String,
    pub import_history: Option<bool>,
    pub board: Value,
}

#[derive(Debug, Clone)]
pub struct AiOperationsSaveInput {
    pub expected_revision: i32,
    pub mutation_id: String,
    pub snapshot: Value,
}

fn format_unavailable(context: &str, is_db_error: bool) -> PgRwError {
    let reason = if is_db_error { "database error" } else { "database unavailable" };
    PgRwError::Unavailable(redact_pg_error_text(&format!("{context}: {reason}"), ""))
}

fn map_pg_err(context: &str, err: PgError) -> PgRwError {
    format_unavailable(context, err.as_db_error().is_some())
}

fn col<T: for<'a> FromSql<'a>>(row: &Row, idx: usize, ctx: &str) -> Result<T, PgRwError> {
    row.try_get(idx).map_err(|e| map_pg_err(ctx, e))
}

fn canonical_json(v: &Value) -> Value {
    match v {
        Value::Array(arr) => Value::Array(arr.iter().map(canonical_json).collect()),
        Value::Object(obj) => {
            let sorted: BTreeMap<String, Value> = obj.iter().map(|(k, val)| (k.clone(), canonical_json(val))).collect();
            let mut out = Map::with_capacity(sorted.len());
            for (k, val) in sorted {
                out.insert(k, val);
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

fn canonical_digest(v: &Value) -> String {
    let serialized = serde_json::to_string(&canonical_json(v)).unwrap_or_default();
    sha256_hex(serialized.as_bytes())
}

fn is_valid_uuid(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    bytes.len() == 36
        && bytes.iter().enumerate().all(|(idx, &b)| {
            if matches!(idx, 8 | 13 | 18 | 23) { b == b'-' } else { b.is_ascii_hexdigit() }
        })
}

fn validate_actor_id(raw: &str, anon_msg: &str) -> Result<String, PgRwError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.encode_utf16().count() > MAX_ACTOR_UTF16_LEN || trimmed.contains('\0') {
        return Err(PgRwError::Forbidden(anon_msg.into()));
    }
    Ok(trimmed.to_string())
}

async fn require_role(client: &PgRwClient<'_>, actor_id: &str, lock_for_share: bool, denied_msg: &str) -> Result<String, PgRwError> {
    let sql = if lock_for_share { REQUIRE_STAFF_FOR_SHARE_SQL } else { REQUIRE_STAFF_CLIENT_SQL };
    let Some(row) = client.query_opt(sql, &[&actor_id]).await.map_err(|e| map_pg_err("admin.boards.auth", e))? else {
        return Err(PgRwError::Forbidden(denied_msg.into()));
    };
    let role: String = col(&row, 0, "admin.boards.auth.role")?;
    if !matches!(role.as_str(), "admin" | "operator") {
        return Err(PgRwError::Forbidden(denied_msg.into()));
    }
    Ok(role)
}

fn normalize_range_days(raw: Option<&str>) -> i32 {
    let Some(parsed) = raw.and_then(|s| s.trim().parse::<f64>().ok()).filter(|v| v.is_finite()) else {
        return 7;
    };
    SUPPORTED_RANGES
        .into_iter()
        .min_by(|&a, &b| ((a as f64) - parsed).abs().total_cmp(&((b as f64) - parsed).abs()))
        .unwrap_or(7)
}

fn bucket_seconds(days: i32) -> i32 {
    if days <= 1 { 3_600 } else if days <= 7 { 21_600 } else { 86_400 }
}

fn parse_device_type(raw: Option<&str>) -> Result<Option<String>, PgRwError> {
    match raw.map(str::trim) {
        None | Some("" | "all") => Ok(None),
        Some("mobile") => Ok(Some("mobile".to_string())),
        Some("desktop") => Ok(Some("desktop".to_string())),
        Some("tablet") => Ok(Some("tablet".to_string())),
        Some(_) => Err(PgRwError::BadRequest("지원하지 않는 기기 조건이에요.".into())),
    }
}

#[derive(Clone, Copy)]
enum VitalMetric { Lcp, Cls, Inp }

impl VitalMetric {
    const ALL: [Self; 3] = [Self::Lcp, Self::Cls, Self::Inp];
    fn name(self) -> &'static str { match self { Self::Lcp => "LCP", Self::Cls => "CLS", Self::Inp => "INP" } }
    fn rate(self, value: f64) -> (&'static str, u8) {
        let (good, poor) = match self { Self::Lcp => (2_500.0, 4_000.0), Self::Cls => (0.1, 0.25), Self::Inp => (200.0, 500.0) };
        if value <= good { ("good", 0) } else if value <= poor { ("needs-improvement", 1) } else { ("poor", 2) }
    }
    fn drift_floor(self) -> f64 { match self { Self::Lcp => 100.0, Self::Cls => 0.02, Self::Inp => 20.0 } }
    fn round(self, value: f64) -> f64 {
        match self { Self::Cls => (value * 10_000.0).round() / 10_000.0, Self::Lcp | Self::Inp => value.round() }
    }
    fn fmt(self, value: f64) -> String {
        match self { Self::Cls => format!("{value:.2}"), Self::Lcp | Self::Inp => format!("{}ms", value.round() as i64) }
    }
}

struct VitalSample { path: String, lcp_ms: Option<i32>, cls: Option<f64>, inp_ms: Option<i32> }
struct MetricSummary { metric: VitalMetric, samples: usize, p75: Option<f64>, rating: Option<(&'static str, u8)>, status: &'static str }

fn nearest_rank_p75(mut values: Vec<f64>) -> Option<f64> {
    if values.is_empty() { return None; }
    values.sort_by(f64::total_cmp);
    let rank = ((0.75 * values.len() as f64).ceil() as usize).max(1);
    values.get(rank.saturating_sub(1).min(values.len() - 1)).copied()
}

fn summarize_vitals(samples: &[VitalSample]) -> BTreeMap<String, (Vec<MetricSummary>, &'static str)> {
    let mut by_path: BTreeMap<&str, [Vec<f64>; 3]> = BTreeMap::new();
    for s in samples {
        let entry = by_path.entry(s.path.as_str()).or_default();
        if let Some(v) = s.lcp_ms { entry[0].push(v as f64); }
        if let Some(v) = s.cls.filter(|v| v.is_finite() && *v >= 0.0) { entry[1].push(v); }
        if let Some(v) = s.inp_ms { entry[2].push(v as f64); }
    }
    let mut out = BTreeMap::new();
    for (path, buckets) in by_path {
        let mut metrics = Vec::with_capacity(3);
        for (metric, vals) in VitalMetric::ALL.into_iter().zip(buckets) {
            let count = vals.len();
            if count < MIN_WEB_VITALS_SAMPLES {
                metrics.push(MetricSummary { metric, samples: count, p75: None, rating: None, status: "insufficient-data" });
            } else {
                let p75 = metric.round(nearest_rank_p75(vals).unwrap_or(0.0));
                let rating = metric.rate(p75);
                metrics.push(MetricSummary { metric, samples: count, p75: Some(p75), rating: Some(rating), status: if rating.0 == "good" { "pass" } else { "fail" } });
            }
        }
        let status = if metrics.iter().any(|m| m.status == "fail") { "fail" } else if metrics.iter().any(|m| m.status == "insufficient-data") { "insufficient-data" } else { "pass" };
        out.insert(path.to_string(), (metrics, status));
    }
    out
}

fn build_web_vitals_report(current_samples: &[VitalSample], previous_samples: &[VitalSample], days: i32, device_type: Option<&str>, generated_at: &str) -> Value {
    let current = summarize_vitals(current_samples);
    let previous = summarize_vitals(previous_samples);
    let mut alerts = Vec::new();
    for (path, (cur_metrics, _)) in &current {
        let Some((prev_metrics, _)) = previous.get(path) else { continue; };
        for (cm, pm) in cur_metrics.iter().zip(prev_metrics.iter()) {
            let (Some(cp), Some(cr), Some(pp), Some(pr)) = (cm.p75, cm.rating, pm.p75, pm.rating) else { continue; };
            if cr.1 > pr.1 {
                alerts.push(json!({
                    "kind": "rating-regression", "severity": if cr.0 == "poor" { "critical" } else { "warning" },
                    "path": path, "metric": cm.metric.name(), "currentP75": cp, "previousP75": pp,
                    "currentRating": cr.0, "previousRating": pr.0,
                    "message": format!("{path} {} p75가 {}에서 {}로 나빠졌어요.", cm.metric.name(), cm.metric.fmt(pp), cm.metric.fmt(cp)),
                }));
                continue;
            }
            let growth = cp - pp;
            let rel = if pp > 0.0 { growth / pp } else { 0.0 };
            if growth >= cm.metric.drift_floor() && rel >= REGRESSION_RELATIVE_THRESHOLD {
                alerts.push(json!({
                    "kind": "p75-drift", "severity": "warning", "path": path, "metric": cm.metric.name(),
                    "currentP75": cp, "previousP75": pp, "currentRating": cr.0, "previousRating": pr.0,
                    "message": format!("{path} {} p75가 {}에서 {}로 {}% 느려졌어요.", cm.metric.name(), cm.metric.fmt(pp), cm.metric.fmt(cp), (rel * 100.0).round() as i64),
                }));
            }
        }
    }
    let status = if !alerts.is_empty() { "regressed" } else if current.is_empty() || current.values().all(|(_, st)| *st == "insufficient-data") { "insufficient-data" } else { "ok" };
    let paths: Vec<Value> = current.into_iter().map(|(path, (metrics, st))| json!({
        "path": path, "status": st,
        "metrics": metrics.into_iter().map(|m| json!({ "metric": m.metric.name(), "samples": m.samples, "p75": m.p75, "rating": m.rating.map(|r| r.0), "status": m.status })).collect::<Vec<_>>(),
    })).collect();
    json!({ "generatedAt": generated_at, "windowDays": days, "deviceType": device_type.unwrap_or("all"), "status": status, "paths": paths, "alerts": alerts })
}

async fn load_vital_window(client: &PgRwClient<'_>, start_iso: &str, end_iso: &str, device_type: &Option<String>) -> Result<Vec<VitalSample>, PgRwError> {
    let rows = client.query(LIST_WEB_VITALS_SAMPLES_PG_SQL, &[&start_iso, &end_iso, device_type]).await.map_err(|e| map_pg_err("admin.traffic.web_vitals", e))?;
    let mut out = Vec::with_capacity(rows.len());
    for row in &rows {
        out.push(VitalSample { path: col(row, 0, "adm.wv.p")?, lcp_ms: col(row, 1, "adm.wv.l")?, cls: col(row, 2, "adm.wv.c")?, inp_ms: col(row, 3, "adm.wv.i")? });
    }
    Ok(out)
}

/// 1. `GET /api/admin/traffic` (비잠금 PostgreSQL 집계 쿼리)
pub fn get_traffic_overview(pool: &PgRwPool, actor_id: &str, days_raw: Option<&str>, retention_days: Option<i32>) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?;
    let days = normalize_range_days(days_raw);
    let bucket_secs = bucket_seconds(days);
    let retention = retention_days.unwrap_or(DEFAULT_RETENTION_DAYS).clamp(7, 365);
    let now_ms = unix_timestamp_ms();
    let start_iso = format_iso8601_utc(now_ms.saturating_sub(u64::try_from(days).unwrap_or(7) * DAY_MS));
    let now_iso = format_iso8601_utc(now_ms);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _role = require_role(&client, &actor_uid, false, STAFF_ONLY_MSG).await?;
            let row = client.query_opt(TRAFFIC_OVERVIEW_PG_SQL, &[&start_iso, &bucket_secs, &now_iso, &days, &retention]).await.map_err(|e| map_pg_err("admin.traffic.overview", e))?;
            match row {
                Some(r) => serde_json::from_str(&col::<String>(&r, 0, "adm.tr.ov")?).map_err(|_| PgRwError::Unavailable("traffic overview decode failed".into())),
                None => Ok(json!({ "generatedAt": now_iso, "rangeDays": days, "status": "empty" })),
            }
        })
    })
}

/// 2. `GET /api/admin/traffic/web-vitals` (비잠금 PostgreSQL 샘플 조회 + Rust p75·회귀 판정)
pub fn get_traffic_web_vitals(pool: &PgRwPool, actor_id: &str, days_raw: Option<&str>, device_type_raw: Option<&str>) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?;
    let days = normalize_range_days(days_raw);
    let device_type = parse_device_type(device_type_raw)?;
    let now_ms = unix_timestamp_ms();
    let window_ms = u64::try_from(days).unwrap_or(7) * DAY_MS;
    let cur_start = format_iso8601_utc(now_ms.saturating_sub(window_ms));
    let prev_start = format_iso8601_utc(now_ms.saturating_sub(window_ms.saturating_mul(2)));
    let now_iso = format_iso8601_utc(now_ms);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _role = require_role(&client, &actor_uid, false, STAFF_ONLY_MSG).await?;
            let current = load_vital_window(&client, &cur_start, &now_iso, &device_type).await?;
            let previous = load_vital_window(&client, &prev_start, &cur_start, &device_type).await?;
            Ok(build_web_vitals_report(&current, &previous, days, device_type.as_deref(), &now_iso))
        })
    })
}

/// 3. `GET /api/admin/traffic/pulse` (비잠금 PostgreSQL 실시간 펄스)
pub fn get_traffic_pulse(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?;
    let now_ms = unix_timestamp_ms();
    let (five_min_iso, thirty_min_iso, now_iso) = (format_iso8601_utc(now_ms.saturating_sub(5 * 60 * 1_000)), format_iso8601_utc(now_ms.saturating_sub(30 * 60 * 1_000)), format_iso8601_utc(now_ms));
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let _role = require_role(&client, &actor_uid, false, STAFF_ONLY_MSG).await?;
            let row = client.query_opt(TRAFFIC_PULSE_PG_SQL, &[&five_min_iso, &thirty_min_iso, &now_iso]).await.map_err(|e| map_pg_err("admin.traffic.pulse", e))?;
            match row {
                Some(r) => serde_json::from_str(&col::<String>(&r, 0, "adm.tr.pl")?).map_err(|_| PgRwError::Unavailable("traffic pulse decode failed".into())),
                None => Ok(json!({ "generatedAt": now_iso, "windowMinutes": 5, "activeVisitors": 0, "activeSessions": 0, "pageViews5m": 0, "pageViews30m": 0, "latestAt": Value::Null, "series": [] })),
            }
        })
    })
}

fn empty_workboard() -> Value { json!({ "schemaVersion": 1, "snapshotAt": "", "tasks": [], "audit": [] }) }

fn validate_workboard_shape(board: &Value) -> Result<i32, PgRwError> {
    let obj = board.as_object().ok_or_else(|| PgRwError::BadRequest(WORKBOARD_INVALID_MSG.into()))?;
    if obj.get("schemaVersion").and_then(Value::as_u64) != Some(1) || obj.get("snapshotAt").and_then(Value::as_str).is_none() {
        return Err(PgRwError::BadRequest(WORKBOARD_INVALID_MSG.into()));
    }
    let Some(tasks) = obj.get("tasks").and_then(Value::as_array) else { return Err(PgRwError::BadRequest(WORKBOARD_INVALID_MSG.into())); };
    if tasks.len() > MAX_WORKBOARD_TASKS { return Err(PgRwError::BadRequest(WORKBOARD_INVALID_MSG.into())); }
    i32::try_from(tasks.len()).map_err(|_| PgRwError::BadRequest(WORKBOARD_INVALID_MSG.into()))
}

async fn load_workboard_snapshot(client: &PgRwClient<'_>, owner_id: &str, row: &Row) -> Result<Value, PgRwError> {
    let (payload_str, revision, stored_at): (String, i64, Option<String>) = (col(row, 0, "adm.wb.pl")?, col(row, 1, "adm.wb.rv")?, col(row, 2, "adm.wb.st")?);
    if !(0..=MAX_SAFE_INT).contains(&revision) || (revision == 0) != stored_at.is_none() {
        return Err(PgRwError::Unavailable(WORKBOARD_UNAVAILABLE_MSG.into()));
    }
    let mut board: Value = serde_json::from_str(&payload_str).map_err(|_| PgRwError::Unavailable(WORKBOARD_UNAVAILABLE_MSG.into()))?;
    let audit_rows = client.query(SELECT_WORKBOARD_AUDIT_SQL, &[&owner_id, &CLOUD_WORKBOARD_BOARD_ID, &revision]).await.map_err(|_| PgRwError::Unavailable(WORKBOARD_UNAVAILABLE_MSG.into()))?;
    let mut audit = Vec::with_capacity(audit_rows.len());
    for entry in &audit_rows {
        let (mut_id, at, task_count): (String, String, i32) = (col(entry, 0, "adm.wba.mi")?, col(entry, 1, "adm.wba.at")?, col(entry, 2, "adm.wba.tc")?);
        audit.push(json!({ "id": mut_id, "at": at, "taskId": CLOUD_WORKBOARD_BOARD_ID, "title": "개인 작업 보드 저장", "detail": format!("작업 {task_count}개를 저장했습니다. 외부 작업은 실행하지 않았습니다.") }));
    }
    if let Some(obj) = board.as_object_mut() { obj.insert("audit".into(), Value::Array(audit)); }
    Ok(json!({ "board": board, "revision": revision, "storedAt": stored_at }))
}

/// 4. `GET /api/admin/cloud-workboard` (`with_rw_tx`: `FOR SHARE` 필수, 최초 조회 시 행 미생성)
pub fn get_cloud_workboard(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?;
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            if require_role(&client, &actor_uid, true, WORKBOARD_ADMIN_MSG).await? != "admin" {
                return Err(PgRwError::Forbidden(WORKBOARD_ADMIN_MSG.into()));
            }
            match client.query_opt(SELECT_WORKBOARD_FOR_SHARE_SQL, &[&actor_uid, &CLOUD_WORKBOARD_BOARD_ID]).await.map_err(|_| PgRwError::Unavailable(WORKBOARD_UNAVAILABLE_MSG.into()))? {
                Some(r) => load_workboard_snapshot(&client, &actor_uid, &r).await,
                None => Ok(json!({ "board": empty_workboard(), "revision": 0, "storedAt": Value::Null })),
            }
        })
    })
}

/// 5. `POST /api/admin/cloud-workboard` (`with_rw_tx`: `FOR UPDATE` + 멱등 영수증 + 감사)
pub fn save_cloud_workboard(pool: &PgRwPool, actor_id: &str, input: CloudWorkboardSaveInput, validate_update: Option<ValidateWorkboardUpdateFn>) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id, LOGIN_REQUIRED_MSG)?;
    if !(0..=MAX_SAFE_INT).contains(&input.expected_revision) || !is_valid_uuid(&input.mutation_id) {
        return Err(PgRwError::BadRequest(WORKBOARD_INVALID_MSG.into()));
    }
    let mut clean_board = input.board;
    if let Some(obj) = clean_board.as_object_mut() { obj.insert("audit".into(), Value::Array(Vec::new())); }
    let task_count = validate_workboard_shape(&clean_board)?;
    let mut digest_map = Map::new();
    digest_map.insert("board".into(), clean_board.clone());
    digest_map.insert("expectedRevision".into(), json!(input.expected_revision));
    digest_map.insert("mutationId".into(), json!(input.mutation_id));
    if let Some(imp) = input.import_history { digest_map.insert("importHistory".into(), json!(imp)); }
    let request_digest = canonical_digest(&Value::Object(digest_map));
    let empty_json = serde_json::to_string(&empty_workboard()).map_err(|_| PgRwError::Unavailable(WORKBOARD_UNAVAILABLE_MSG.into()))?;
    let now_ms = i64::try_from(unix_timestamp_ms()).unwrap_or(0);
    let wb_err = || PgRwError::Unavailable(WORKBOARD_UNAVAILABLE_MSG.into());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            if require_role(&client, &actor_uid, true, WORKBOARD_ADMIN_MSG).await? != "admin" {
                return Err(PgRwError::Forbidden(WORKBOARD_ADMIN_MSG.into()));
            }
            client.execute(ENSURE_WORKBOARD_ROW_SQL, &[&actor_uid, &CLOUD_WORKBOARD_BOARD_ID, &empty_json]).await.map_err(|_| wb_err())?;
            let row = client.query_opt(SELECT_WORKBOARD_FOR_UPDATE_SQL, &[&actor_uid, &CLOUD_WORKBOARD_BOARD_ID]).await.map_err(|_| wb_err())?.ok_or_else(wb_err)?;
            if let Some(prev) = client.query_opt(SELECT_WORKBOARD_RECEIPT_SQL, &[&actor_uid, &CLOUD_WORKBOARD_BOARD_ID, &input.mutation_id]).await.map_err(|_| wb_err())? {
                let prev_digest: String = col(&prev, 0, "adm.wbr.dg")?;
                if !constant_time_eq(prev_digest.as_bytes(), request_digest.as_bytes()) {
                    return Err(PgRwError::Conflict { code: Some("cloud_workboard_conflict".into()), message: "같은 저장 요청 ID의 내용이 달라요.".into(), details: None });
                }
                return load_workboard_snapshot(&client, &actor_uid, &row).await;
            }
            let revision: i64 = col(&row, 1, "adm.wb.rv")?;
            if revision != input.expected_revision || revision == MAX_SAFE_INT {
                return Err(PgRwError::Conflict { code: Some("cloud_workboard_conflict".into()), message: "다른 기기에서 보드를 변경했어요. 최신 내용을 불러온 뒤 다시 저장해주세요.".into(), details: Some(json!({ "currentRevision": revision })) });
            }
            let prev_board: Value = serde_json::from_str(&col::<String>(&row, 0, "adm.wb.p0")?).map_err(|_| wb_err())?;
            if input.import_history != Some(true) {
                if let Some(validate_fn) = validate_update { validate_fn(&clean_board, &prev_board, now_ms).map_err(PgRwError::BadRequest)?; }
            }
            let payload_json = serde_json::to_string(&clean_board).map_err(|_| wb_err())?;
            let updated = client.query_opt(UPDATE_WORKBOARD_SQL, &[&actor_uid, &CLOUD_WORKBOARD_BOARD_ID, &payload_json]).await.map_err(|_| wb_err())?.ok_or_else(wb_err)?;
            let (accepted_rev, stored_at): (i64, String) = (col(&updated, 1, "adm.wbu.rv")?, col(&updated, 2, "adm.wbu.st")?);
            let (before_digest, after_digest) = (canonical_digest(&prev_board), canonical_digest(&clean_board));
            client.execute(INSERT_WORKBOARD_AUDIT_SQL, &[&actor_uid, &CLOUD_WORKBOARD_BOARD_ID, &accepted_rev, &input.mutation_id, &before_digest, &after_digest, &task_count, &stored_at]).await.map_err(|_| wb_err())?;
            client.execute(INSERT_WORKBOARD_RECEIPT_SQL, &[&actor_uid, &CLOUD_WORKBOARD_BOARD_ID, &input.mutation_id, &request_digest, &accepted_rev]).await.map_err(|_| wb_err())?;
            load_workboard_snapshot(&client, &actor_uid, &updated).await
        })
    })
}

fn validate_ai_snapshot_shape(snapshot: &Value) -> Result<(), PgRwError> {
    let obj = snapshot.as_object().ok_or_else(|| PgRwError::BadRequest("보드 기록 형식이 올바르지 않아요.".into()))?;
    if !obj.get("meta").is_some_and(Value::is_object) || !obj.get("items").is_some_and(Value::is_array) || !obj.get("sources").is_some_and(Value::is_array) {
        return Err(PgRwError::BadRequest("보드 기록 형식이 올바르지 않아요.".into()));
    }
    Ok(())
}

async fn load_ai_ops_view(client: &PgRwClient<'_>, row: &Row, can_edit: bool) -> Result<Value, PgRwError> {
    let ai_err = || PgRwError::Unavailable(AI_OPS_UNAVAILABLE_MSG.into());
    let (revision, payload_opt, updated_at): (i32, Option<String>, Option<String>) = (col(row, 0, "adm.ai.rv")?, col(row, 1, "adm.ai.pl")?, col(row, 2, "adm.ai.ua")?);
    let snapshot: Option<Value> = match payload_opt {
        None => { if revision != 0 || updated_at.is_some() { return Err(ai_err()); } None }
        Some(raw) => { if revision <= 0 || updated_at.is_none() { return Err(ai_err()); } Some(serde_json::from_str(&raw).map_err(|_| ai_err())?) }
    };
    let audit_rows = client.query(SELECT_AI_OPS_AUDIT_SQL, &[]).await.map_err(|_| ai_err())?;
    let receipt_row = client.query_opt(SELECT_AI_OPS_RECEIPT_BY_REV_SQL, &[&revision]).await.map_err(|_| ai_err())?;
    let mut audits = Vec::with_capacity(audit_rows.len());
    let mut head_meta: Option<(i32, String, String)> = None;
    for (idx, arow) in audit_rows.iter().enumerate() {
        let (rev, actor, before, after, at): (i32, String, String, String, String) = (col(arow, 0, "adm.aia.rv")?, col(arow, 1, "adm.aia.ac")?, col(arow, 2, "adm.aia.bf")?, col(arow, 3, "adm.aia.af")?, col(arow, 4, "adm.aia.at")?);
        if idx == 0 { head_meta = Some((rev, actor.clone(), after.clone())); }
        audits.push(json!({ "revision": rev, "actorUserId": actor, "beforeDigest": before, "afterDigest": after, "at": at }));
    }
    if revision == 0 {
        if !audits.is_empty() { return Err(ai_err()); }
    } else {
        let Some((head_rev, head_actor, head_after)) = head_meta else { return Err(ai_err()); };
        let receipt_actor: Option<String> = match receipt_row { Some(r) => Some(col(&r, 0, "adm.air.ac")?), None => None };
        let expected_after = canonical_digest(snapshot.as_ref().unwrap_or(&Value::Null));
        if head_rev != revision || !constant_time_eq(head_after.as_bytes(), expected_after.as_bytes()) || receipt_actor.as_deref() != Some(head_actor.as_str()) {
            return Err(ai_err());
        }
    }
    Ok(json!({ "snapshot": snapshot, "revision": revision, "updatedAt": updated_at, "canEdit": can_edit, "audit": audits }))
}

/// 6. `GET /api/admin/ai-operations` (`with_rw_tx`: `FOR SHARE` 필수)
pub fn get_ai_operations(pool: &PgRwPool, actor_id: &str) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id, AI_OPS_LOGIN_MSG)?;
    let ai_err = || PgRwError::Unavailable(AI_OPS_UNAVAILABLE_MSG.into());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            let role = require_role(&client, &actor_uid, true, AI_OPS_READ_FORBIDDEN_MSG).await?;
            let row = client.query_opt(SELECT_AI_OPS_FOR_SHARE_SQL, &[]).await.map_err(|_| ai_err())?.ok_or_else(ai_err)?;
            load_ai_ops_view(&client, &row, role == "admin").await
        })
    })
}

/// 7. `POST /api/admin/ai-operations` (`with_rw_tx`: `admin` 전용 `FOR UPDATE` + 무결성 + 멱등)
pub fn save_ai_operations(pool: &PgRwPool, actor_id: &str, input: AiOperationsSaveInput, validate_prior: Option<ValidateAiOpsPriorFn>) -> Result<Value, PgRwError> {
    let actor_uid = validate_actor_id(actor_id, AI_OPS_LOGIN_MSG)?;
    if input.expected_revision < 0 || !is_valid_uuid(&input.mutation_id) {
        return Err(PgRwError::BadRequest("저장 요청 형식이 올바르지 않아요.".into()));
    }
    validate_ai_snapshot_shape(&input.snapshot)?;
    let payload_json = serde_json::to_string(&input.snapshot).map_err(|_| PgRwError::BadRequest("보드 기록을 JSON으로 직렬화할 수 없어요.".into()))?;
    if payload_json.len() > MAX_AI_OPS_BYTES {
        return Err(PgRwError::BadRequest("보드 기록은 UTF-8 기준 2 MiB 이내여야 해요. 긴 로그는 근거 링크로 기록하세요.".into()));
    }
    let request_digest = canonical_digest(&json!({ "expectedRevision": input.expected_revision, "mutationId": input.mutation_id, "snapshot": input.snapshot }));
    let ai_err = || PgRwError::Unavailable(AI_OPS_UNAVAILABLE_MSG.into());
    pool.with_rw_tx(move |tx| {
        Box::pin(async move {
            let client = PgRwClient::Tx(tx);
            if require_role(&client, &actor_uid, true, AI_OPS_WRITE_FORBIDDEN_MSG).await? != "admin" {
                return Err(PgRwError::Forbidden(AI_OPS_WRITE_FORBIDDEN_MSG.into()));
            }
            let row = client.query_opt(SELECT_AI_OPS_FOR_UPDATE_SQL, &[]).await.map_err(|_| ai_err())?.ok_or_else(ai_err)?;
            let current_view = load_ai_ops_view(&client, &row, true).await?;
            let current_rev: i32 = col(&row, 0, "adm.ai.r0")?;
            if let Some(prev) = client.query_opt(SELECT_AI_OPS_RECEIPT_BY_MUT_SQL, &[&actor_uid, &input.mutation_id]).await.map_err(|_| ai_err())? {
                let (prev_digest, accepted): (String, i32) = (col(&prev, 0, "adm.air.dg")?, col(&prev, 1, "adm.air.ar")?);
                if accepted < 1 || accepted > current_rev { return Err(ai_err()); }
                if !constant_time_eq(prev_digest.as_bytes(), request_digest.as_bytes()) {
                    return Err(PgRwError::Conflict { code: Some("ai_operations_conflict".into()), message: "같은 저장 요청 ID의 내용이 달라요.".into(), details: None });
                }
                return Ok(current_view);
            }
            if current_rev != input.expected_revision || current_rev == i32::MAX {
                return Err(PgRwError::Conflict { code: Some("ai_operations_revision_conflict".into()), message: "다른 관리자가 기록을 변경했어요. 입력을 백업한 뒤 최신 저장본을 다시 읽으세요.".into(), details: Some(json!({ "currentRevision": current_rev })) });
            }
            let prev_snapshot = current_view.get("snapshot").filter(|v| !v.is_null());
            if let Some(validate_fn) = validate_prior { validate_fn(&input.snapshot, prev_snapshot).map_err(PgRwError::BadRequest)?; }
            let pg_bytes: i32 = client.query_opt(CHECK_JSONB_BYTES_SQL, &[&payload_json]).await.map_err(|_| ai_err())?.ok_or_else(ai_err)?.try_get(0).map_err(|_| ai_err())?;
            if pg_bytes > MAX_AI_OPS_PG_BYTES { return Err(PgRwError::BadRequest("보드 기록이 저장소 크기 한도를 초과했어요.".into())); }
            let next_rev = current_rev.checked_add(1).ok_or_else(ai_err)?;
            let (before_digest, after_digest) = (canonical_digest(prev_snapshot.unwrap_or(&Value::Null)), canonical_digest(&input.snapshot));
            let saved = client.query_opt(UPDATE_AI_OPS_SQL, &[&next_rev, &payload_json, &current_rev]).await.map_err(|_| ai_err())?.ok_or_else(|| PgRwError::Conflict { code: Some("ai_operations_revision_conflict".into()), message: "저장본이 변경됐어요. 최신 기록을 다시 읽으세요.".into(), details: None })?;
            client.execute(INSERT_AI_OPS_AUDIT_SQL, &[&next_rev, &actor_uid, &before_digest, &after_digest]).await.map_err(|_| ai_err())?;
            client.execute(INSERT_AI_OPS_RECEIPT_SQL, &[&actor_uid, &input.mutation_id, &request_digest, &next_rev]).await.map_err(|_| ai_err())?;
            load_ai_ops_view(&client, &saved, true).await
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const TRAFFIC_SQL: &[&str] = &[TRAFFIC_OVERVIEW_PG_SQL, TRAFFIC_PULSE_PG_SQL, LIST_WEB_VITALS_SAMPLES_PG_SQL];
    const BOARD_SQL: &[&str] = &[
        SELECT_WORKBOARD_FOR_SHARE_SQL, SELECT_WORKBOARD_FOR_UPDATE_SQL, ENSURE_WORKBOARD_ROW_SQL,
        SELECT_WORKBOARD_AUDIT_SQL, SELECT_WORKBOARD_RECEIPT_SQL, UPDATE_WORKBOARD_SQL,
        INSERT_WORKBOARD_AUDIT_SQL, INSERT_WORKBOARD_RECEIPT_SQL, SELECT_AI_OPS_FOR_SHARE_SQL,
        SELECT_AI_OPS_FOR_UPDATE_SQL, SELECT_AI_OPS_AUDIT_SQL, SELECT_AI_OPS_RECEIPT_BY_REV_SQL,
        SELECT_AI_OPS_RECEIPT_BY_MUT_SQL, UPDATE_AI_OPS_SQL, INSERT_AI_OPS_AUDIT_SQL, INSERT_AI_OPS_RECEIPT_SQL,
    ];

    #[test]
    fn sql_is_ddl_free_postgres_native_and_respects_locking_contracts() {
        for sql in TRAFFIC_SQL.iter().chain(BOARD_SQL).copied().chain([REQUIRE_STAFF_CLIENT_SQL, REQUIRE_STAFF_FOR_SHARE_SQL, CHECK_JSONB_BYTES_SQL]) {
            let upper = sql.to_ascii_uppercase();
            for ddl in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
                assert!(!upper.contains(ddl), "DDL {ddl} in {sql}");
            }
        }
        for ro_sql in TRAFFIC_SQL.iter().copied().chain([REQUIRE_STAFF_CLIENT_SQL]) {
            let upper = ro_sql.to_ascii_uppercase();
            for lock in ["FOR SHARE", "FOR UPDATE", "INSERT ", "UPDATE ", "DELETE "] {
                assert!(!upper.contains(lock), "lock/write {lock} in RO SQL");
            }
        }
        for pg_sql in TRAFFIC_SQL {
            for sqlite in ["strftime", "julianday", "json_group_array", "json_object("] {
                assert!(!pg_sql.to_ascii_lowercase().contains(sqlite), "SQLite {sqlite} leaked");
            }
            assert!(pg_sql.contains("::text::timestamptz"));
        }
        assert!(TRAFFIC_OVERVIEW_PG_SQL.contains("generate_series(") && TRAFFIC_OVERVIEW_PG_SQL.contains("jsonb_build_object("));
        assert!(TRAFFIC_OVERVIEW_PG_SQL.contains("FILTER (WHERE outcome = 'completed')") && TRAFFIC_OVERVIEW_PG_SQL.contains("first-party-postgres-v2"));
        assert!(TRAFFIC_PULSE_PG_SQL.contains("date_trunc('minute'") && LIST_WEB_VITALS_SAMPLES_PG_SQL.contains("cls::float8"));
        assert!(LIST_WEB_VITALS_SAMPLES_PG_SQL.contains("path IN ('/', '/discover')"));
        assert!(SELECT_WORKBOARD_FOR_SHARE_SQL.contains("FOR SHARE") && SELECT_WORKBOARD_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(SELECT_AI_OPS_FOR_SHARE_SQL.contains("FOR SHARE") && SELECT_AI_OPS_FOR_UPDATE_SQL.contains("FOR UPDATE"));
        assert!(SELECT_WORKBOARD_AUDIT_SQL.contains("AT TIME ZONE 'UTC'") && SELECT_AI_OPS_AUDIT_SQL.contains("AT TIME ZONE 'UTC'"));
    }

    #[test]
    fn web_vitals_p75_regression_and_helpers_behave_accurately() {
        assert_eq!((normalize_range_days(Some("2")), normalize_range_days(Some("6")), normalize_range_days(Some("28")), normalize_range_days(Some("365"))), (1, 7, 30, 90));
        assert_eq!((bucket_seconds(1), bucket_seconds(7), bucket_seconds(30)), (3_600, 21_600, 86_400));
        assert!(parse_device_type(Some("watch")).is_err());
        assert_eq!(parse_device_type(Some("all")).unwrap(), None);
        assert_eq!(parse_device_type(Some("mobile")).unwrap().as_deref(), Some("mobile"));
        assert!(is_valid_uuid("550e8400-e29b-41d4-a716-446655440000") && !is_valid_uuid("not-a-uuid"));
        let prev: Vec<VitalSample> = (0..30).map(|_| VitalSample { path: "/".into(), lcp_ms: Some(2000), cls: Some(0.05), inp_ms: Some(150) }).collect();
        let curr: Vec<VitalSample> = (0..30).map(|_| VitalSample { path: "/".into(), lcp_ms: Some(4200), cls: Some(0.05), inp_ms: Some(150) }).collect();
        let report = build_web_vitals_report(&curr, &prev, 7, None, "2026-12-27T00:00:00.000Z");
        assert_eq!((report["status"].as_str(), report["alerts"][0]["kind"].as_str(), report["alerts"][0]["severity"].as_str()), (Some("regressed"), Some("rating-regression"), Some("critical")));
        assert_eq!(canonical_digest(&json!({"b": 1, "a": 2})), canonical_digest(&json!({"a": 2, "b": 1})));
        assert_eq!(format_unavailable("admin.traffic", true).to_string(), "postgres rw unavailable: admin.traffic: database error");
        assert!(!format_unavailable(concat!("postgres", "://", "u:s3cr3t@h/db"), false).to_string().contains("s3cr3t"));
    }
}
