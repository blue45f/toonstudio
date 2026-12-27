//! `public.traffic_page_view` PostgreSQL 17 직접 읽기 전용 집계 쿼리 (NestJS `creator-analytics` 패리티).
//!
//! 최소 권한 ACL 계약 (`scripts/lib/production-db-migrations-core-acl.mjs`):
//! - 실행 역할에는 `public.traffic_page_view` 의 `SELECT, INSERT, DELETE` 가 부여되어 있으나,
//!   이 모듈은 `SELECT` 전용이며 쓰기·런타임 DDL(`CREATE TABLE` 등)을 절대 수행하지 않는다.
//! - 테이블 미생성(`42P01`) 시 0을 실측처럼 반환하지 않고 `Ok(false)` 또는 `PgRwError::NotFound` 로 fail-closed 한다.

#![forbid(unsafe_code)]

use std::collections::BTreeMap;

use tokio_postgres::Row;

use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const INVALID_PERIOD_MESSAGE: &str = "period 는 7d, 30d, 90d 중 하나여야 해요.";
pub const NOT_CONNECTED_MESSAGE: &str =
    "실제 집계가 아직 연결되지 않았어요. 작품을 발행하고 독자 반응이 쌓이면 지표가 표시돼요.";
const INVALID_QUERY_MESSAGE: &str = "조회 조건을 확인해 주세요.";

const CHECK_TABLE_READY_SQL: &str =
    "SELECT to_regclass('public.traffic_page_view') IS NOT NULL AS ready";

const SELECT_WINDOW_PATH_VIEWS_SQL: &str = r#"SELECT path, count(*)::int4 AS views
FROM public.traffic_page_view
WHERE occurred_at >= $1::text::timestamptz
  AND occurred_at < $2::text::timestamptz
  AND is_bot = false
  AND (path = $3 OR path LIKE $4 ESCAPE '\')
GROUP BY path"#;

const SELECT_SOURCE_VISITS_SQL: &str = r#"SELECT source, medium, count(*)::int4 AS visits
FROM public.traffic_page_view
WHERE occurred_at >= $1::text::timestamptz
  AND occurred_at < $2::text::timestamptz
  AND is_bot = false
  AND (path = $3 OR path LIKE $4 ESCAPE '\')
GROUP BY source, medium
ORDER BY visits DESC
LIMIT 12"#;

/// `TRAFFIC_ANALYTICS_STORE` 설정에 따른 집계 저장소 모드.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TrafficAnalyticsStoreMode {
    Postgres,
    D1,
    Unsupported,
}

/// NestJS `createTrafficCreatorAnalyticsSource` 와 동일하게 저장소 모드를 판정한다.
pub fn resolve_store_mode(raw: Option<&str>) -> TrafficAnalyticsStoreMode {
    match raw.map(str::trim).unwrap_or("") {
        "" | "postgres" => TrafficAnalyticsStoreMode::Postgres,
        "d1" => TrafficAnalyticsStoreMode::D1,
        _ => TrafficAnalyticsStoreMode::Unsupported,
    }
}

/// SQL `LIKE` 패턴 특수문자(`\`, `%`, `_`)를 `\` 로 이스케이프한다.
pub fn escape_like(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

fn like_prefix_pattern(detail_path: &str) -> String {
    format!("{}/%", escape_like(detail_path))
}

/// ASCII 숫자(`/^\d+$/`)만 허용해 1 이상의 회차 번호로 변환한다(`"+1"`, `"-1"`, 공백 거부).
pub fn is_valid_positive_episode_num(suffix: &str) -> Option<u32> {
    if suffix.is_empty() || !suffix.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let episode = suffix.parse::<u32>().ok()?;
    (episode >= 1).then_some(episode)
}

/// `period` 쿼리를 `trim().to_ascii_lowercase()` 로 정규화해 `(표준 키, 일수)` 를 돌려준다.
pub fn parse_period_days(raw: Option<&str>) -> Result<(&'static str, i64), PgRwError> {
    let normalized = raw.map(str::trim).unwrap_or("").to_ascii_lowercase();
    match normalized.as_str() {
        "7d" => Ok(("7d", 7)),
        "30d" => Ok(("30d", 30)),
        "90d" => Ok(("90d", 90)),
        _ => Err(PgRwError::BadRequest(INVALID_PERIOD_MESSAGE.into())),
    }
}

/// 경로별 조회수를 상세 페이지와 유효 회차(`/read/<양의 정수>`) 조회수로 분리한다.
/// `/title/:slug/episodes` 같은 리다이렉트·비표준 하위 경로는 제외한다.
pub fn split_path_views(detail_path: &str, rows: &[(String, i64)]) -> (i64, BTreeMap<u32, i64>) {
    let mut detail_views = 0_i64;
    let mut episode_views: BTreeMap<u32, i64> = BTreeMap::new();
    let read_prefix = format!("{detail_path}/read/");
    for (path, views) in rows {
        if path == detail_path {
            detail_views = detail_views.saturating_add(*views);
            continue;
        }
        if let Some(suffix) = path.strip_prefix(&read_prefix) {
            if let Some(episode) = is_valid_positive_episode_num(suffix) {
                let entry = episode_views.entry(episode).or_insert(0);
                *entry = entry.saturating_add(*views);
            }
        }
    }
    (detail_views, episode_views)
}

fn validate_query_text(value: &str) -> Result<(), PgRwError> {
    if value.contains('\0') {
        return Err(PgRwError::BadRequest(INVALID_QUERY_MESSAGE.into()));
    }
    Ok(())
}

fn is_undefined_table(err: &tokio_postgres::Error) -> bool {
    err.as_db_error()
        .is_some_and(|db_err| db_err.code().code() == "42P01")
}

fn map_pg_sqlstate(code: &str, redacted_msg: String) -> PgRwError {
    match code {
        "42P01" => PgRwError::NotFound(NOT_CONNECTED_MESSAGE.into()),
        "22007" | "22008" | "22P02" | "22021" => {
            PgRwError::BadRequest(INVALID_QUERY_MESSAGE.into())
        }
        _ => PgRwError::Unavailable(redacted_msg),
    }
}

fn map_pg_error(err: tokio_postgres::Error) -> PgRwError {
    let redacted = redact_pg_error_text(&err.to_string(), "");
    if let Some(db_err) = err.as_db_error() {
        return map_pg_sqlstate(db_err.code().code(), redacted);
    }
    PgRwError::Unavailable(redacted)
}

fn decode_err(err: tokio_postgres::Error) -> PgRwError {
    PgRwError::Unavailable(redact_pg_error_text(
        &format!("row decode error: {err}"),
        "",
    ))
}

fn parse_path_view_rows(rows: &[Row]) -> Result<Vec<(String, i64)>, PgRwError> {
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let path: String = row.try_get(0).map_err(decode_err)?;
        let views: i32 = row.try_get(1).map_err(decode_err)?;
        out.push((path, i64::from(views)));
    }
    Ok(out)
}

fn parse_source_visit_rows(rows: &[Row]) -> Result<Vec<(String, String, i64)>, PgRwError> {
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let source: String = row.try_get(0).map_err(decode_err)?;
        let medium: String = row.try_get(1).map_err(decode_err)?;
        let visits: i32 = row.try_get(2).map_err(decode_err)?;
        out.push((source, medium, i64::from(visits)));
    }
    Ok(out)
}

/// `public.traffic_page_view` 테이블 준비 여부를 확인한다(`42P01` 은 `Ok(false)`).
pub fn check_table_ready(pool: &PgRwPool) -> Result<bool, PgRwError> {
    pool.with_query_client(|client| {
        Box::pin(async move {
            let row = match client.query_opt(CHECK_TABLE_READY_SQL, &[]).await {
                Ok(row) => row,
                Err(err) if is_undefined_table(&err) => return Ok(false),
                Err(err) => return Err(map_pg_error(err)),
            };
            let Some(row) = row else {
                return Ok(false);
            };
            row.try_get::<_, bool>(0).map_err(decode_err)
        })
    })
}

/// 지정 구간(`[start_iso, end_iso)`)의 상세 조회수와 회차별 조회수를 집계한다.
pub fn fetch_window_views(
    pool: &PgRwPool,
    start_iso: &str,
    end_iso: &str,
    detail_path: &str,
) -> Result<(i64, BTreeMap<u32, i64>), PgRwError> {
    validate_query_text(start_iso)?;
    validate_query_text(end_iso)?;
    validate_query_text(detail_path)?;
    let start = start_iso.to_string();
    let end = end_iso.to_string();
    let detail = detail_path.to_string();
    let pattern = like_prefix_pattern(detail_path);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(
                    SELECT_WINDOW_PATH_VIEWS_SQL,
                    &[&start, &end, &detail, &pattern],
                )
                .await
                .map_err(map_pg_error)?;
            let parsed = parse_path_view_rows(&rows)?;
            Ok(split_path_views(&detail, &parsed))
        })
    })
}

/// 지정 구간의 유입 경로 상위 12건을 집계한다(`detail_path` 및 `detail_path/%` 전체 포함).
pub fn fetch_source_visits(
    pool: &PgRwPool,
    start_iso: &str,
    end_iso: &str,
    detail_path: &str,
) -> Result<Vec<(String, String, i64)>, PgRwError> {
    validate_query_text(start_iso)?;
    validate_query_text(end_iso)?;
    validate_query_text(detail_path)?;
    let start = start_iso.to_string();
    let end = end_iso.to_string();
    let detail = detail_path.to_string();
    let pattern = like_prefix_pattern(detail_path);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(SELECT_SOURCE_VISITS_SQL, &[&start, &end, &detail, &pattern])
                .await
                .map_err(map_pg_error)?;
            parse_source_visit_rows(&rows)
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL_SQL: [&str; 3] = [
        CHECK_TABLE_READY_SQL,
        SELECT_WINDOW_PATH_VIEWS_SQL,
        SELECT_SOURCE_VISITS_SQL,
    ];

    #[test]
    fn resolves_store_mode_matching_nestjs_contract() {
        assert_eq!(resolve_store_mode(None), TrafficAnalyticsStoreMode::Postgres);
        assert_eq!(
            resolve_store_mode(Some("")),
            TrafficAnalyticsStoreMode::Postgres
        );
        assert_eq!(
            resolve_store_mode(Some("   ")),
            TrafficAnalyticsStoreMode::Postgres
        );
        assert_eq!(
            resolve_store_mode(Some("postgres")),
            TrafficAnalyticsStoreMode::Postgres
        );
        assert_eq!(
            resolve_store_mode(Some(" postgres ")),
            TrafficAnalyticsStoreMode::Postgres
        );
        assert_eq!(resolve_store_mode(Some("d1")), TrafficAnalyticsStoreMode::D1);
        assert_eq!(
            resolve_store_mode(Some(" d1\t")),
            TrafficAnalyticsStoreMode::D1
        );
        assert_eq!(
            resolve_store_mode(Some("POSTGRES")),
            TrafficAnalyticsStoreMode::Unsupported
        );
        assert_eq!(
            resolve_store_mode(Some("D1")),
            TrafficAnalyticsStoreMode::Unsupported
        );
        assert_eq!(
            resolve_store_mode(Some("sqlite")),
            TrafficAnalyticsStoreMode::Unsupported
        );
    }

    #[test]
    fn escapes_like_metacharacters_and_builds_prefix_pattern() {
        assert_eq!(escape_like("/title/plain-slug"), "/title/plain-slug");
        assert_eq!(escape_like(r"a\b%c_d"), r"a\\b\%c\_d");
        assert_eq!(
            like_prefix_pattern(r"/title/a_b%c\d"),
            r"/title/a\_b\%c\\d/%"
        );
    }

    #[test]
    fn validates_strict_positive_ascii_episode_numbers() {
        assert_eq!(is_valid_positive_episode_num("1"), Some(1));
        assert_eq!(is_valid_positive_episode_num("01"), Some(1));
        assert_eq!(is_valid_positive_episode_num("42"), Some(42));
        assert_eq!(
            is_valid_positive_episode_num("4294967295"),
            Some(u32::MAX)
        );
        for invalid in [
            "",
            "0",
            "00",
            "+1",
            "-1",
            " 1",
            "1 ",
            "1\n",
            "1a",
            "1.0",
            "1/2",
            "١",
            "4294967296",
        ] {
            assert_eq!(
                is_valid_positive_episode_num(invalid),
                None,
                "expected None for {invalid:?}"
            );
        }
    }

    #[test]
    fn parses_period_days_with_trim_and_lowercase() {
        assert_eq!(parse_period_days(Some("7d")).unwrap(), ("7d", 7));
        assert_eq!(parse_period_days(Some(" 30D ")).unwrap(), ("30d", 30));
        assert_eq!(parse_period_days(Some("90D\t")).unwrap(), ("90d", 90));
        for invalid in [None, Some(""), Some("   "), Some("14d"), Some("30"), Some("7days")] {
            assert_eq!(
                parse_period_days(invalid).unwrap_err(),
                PgRwError::BadRequest(INVALID_PERIOD_MESSAGE.into())
            );
        }
    }

    #[test]
    fn splits_path_views_and_discards_non_episode_subpaths() {
        let rows = vec![
            ("/title/my_series".to_string(), 10),
            ("/title/my_series".to_string(), 2),
            ("/title/my_series/episodes".to_string(), 99),
            ("/title/my_series/read/".to_string(), 7),
            ("/title/my_series/read/0".to_string(), 6),
            ("/title/my_series/read/+1".to_string(), 5),
            ("/title/my_series/read/-1".to_string(), 4),
            ("/title/my_series/read/1 ".to_string(), 3),
            ("/title/my_series/read/1/comments".to_string(), 8),
            ("/title/my_series-2/read/1".to_string(), 11),
            ("/title/my_series/read/1".to_string(), 20),
            ("/title/my_series/read/01".to_string(), 5),
            ("/title/my_series/read/12".to_string(), 15),
        ];
        let (detail, episodes) = split_path_views("/title/my_series", &rows);
        assert_eq!(detail, 12);
        let expected: BTreeMap<u32, i64> = [(1, 25), (12, 15)].into_iter().collect();
        assert_eq!(episodes, expected);
    }

    #[test]
    fn enforces_select_only_zero_ddl_and_explicit_like_escape() {
        let forbidden = [
            "INSERT", "UPDATE", "DELETE", "TRUNCATE", "CREATE", "ALTER", "DROP", "GRANT",
            "REVOKE", "COPY", "VACUUM", "ANALYZE", "LOCK", "SET",
        ];
        for sql in ALL_SQL {
            let upper = sql.trim().to_ascii_uppercase();
            assert!(upper.starts_with("SELECT "), "must start with SELECT: {sql}");
            assert!(!sql.contains(';'), "must be single statement: {sql}");
            for keyword in forbidden {
                assert!(
                    !upper.contains(keyword),
                    "forbidden keyword {keyword} in SQL: {sql}"
                );
            }
            assert!(sql.contains("public.traffic_page_view"));
        }

        assert_eq!(
            CHECK_TABLE_READY_SQL,
            "SELECT to_regclass('public.traffic_page_view') IS NOT NULL AS ready"
        );
        for sql in [SELECT_WINDOW_PATH_VIEWS_SQL, SELECT_SOURCE_VISITS_SQL] {
            assert!(sql.contains("occurred_at >= $1::text::timestamptz"));
            assert!(sql.contains("occurred_at < $2::text::timestamptz"));
            assert!(sql.contains("is_bot = false"));
            assert!(sql.contains(r"AND (path = $3 OR path LIKE $4 ESCAPE '\')"));
            assert!(sql.contains("count(*)::int4"));
        }
        assert!(SELECT_WINDOW_PATH_VIEWS_SQL.contains("GROUP BY path"));
        assert!(SELECT_SOURCE_VISITS_SQL.contains("GROUP BY source, medium"));
        assert!(SELECT_SOURCE_VISITS_SQL.contains("ORDER BY visits DESC"));
        assert!(SELECT_SOURCE_VISITS_SQL.contains("LIMIT 12"));
    }

    #[test]
    fn maps_sqlstate_42p01_and_invalid_params_and_rejects_nul() {
        assert_eq!(
            map_pg_sqlstate("42P01", "relation missing".into()),
            PgRwError::NotFound(NOT_CONNECTED_MESSAGE.into())
        );
        for code in ["22007", "22008", "22P02", "22021"] {
            assert_eq!(
                map_pg_sqlstate(code, "bad syntax".into()),
                PgRwError::BadRequest(INVALID_QUERY_MESSAGE.into())
            );
        }
        assert_eq!(
            map_pg_sqlstate("57014", "statement timeout".into()),
            PgRwError::Unavailable("statement timeout".into())
        );
        assert_eq!(
            validate_query_text("/title/bad\0slug").unwrap_err(),
            PgRwError::BadRequest(INVALID_QUERY_MESSAGE.into())
        );
        assert!(validate_query_text("/title/good-slug").is_ok());
    }
}
