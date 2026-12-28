#![forbid(unsafe_code)]
//! Studio AI 어드민 원가 원장 읽기 전용 집계 저장소 (`studio_ai_usage_ledger`: `0001`/`0115`/`0135`).
//!
//! - NestJS `InMemoryStudioAiCostLedger`는 프로세스 메모리 전용이며 별도 원가·단가 테이블은 없다.
//! - PG17 모드에서는 실제 영속 원장(`public.studio_ai_usage_ledger`, `status = 'success'`)을
//!   비잠금(`with_query_client`)으로 집계하며 `"userId"`는 절대 조회·노출하지 않는다.
//! - 단가표가 연결되지 않았으므로 모든 금액은 `0.0 USD` 추정치(`is_estimate = true`)로 표시하고
//!   실제 청구 금액이 아님을 응답 메타(`costTableConnected: false`, `estimateBasis`, `disclaimer`)로 명시한다.

use serde::{Deserialize, Serialize};
use tokio_postgres::Row;

use crate::pg_rw::{PgRwError, PgRwPool};

use super::{decode_err, is_utc_day_key, map_ai_pg_error, INVALID_INPUT_MSG};

pub const COST_LEDGER_ROW_LIMIT: i64 = 1_000;
const MAX_PROVIDER_FILTER_LEN: usize = 80;
const MAX_MODEL_FILTER_LEN: usize = 200;

pub const FREE_POOL_ESTIMATE_BASIS: &str = "무료·스폰서 풀 기본 추정치(실제 청구 아님)";
pub const UNLINKED_PRICE_ESTIMATE_BASIS: &str = "서버 단가표 미연결 기본 추정치(실제 청구 아님)";

const COUNT_COST_LEDGER_SQL: &str = r#"SELECT
  COUNT(*) FILTER (WHERE l.status = 'success')::bigint AS stored_records,
  COUNT(*) FILTER (
    WHERE l.status = 'success'
      AND ($1::text IS NULL OR l.provider = $1::text)
      AND ($2::text IS NULL OR l.model = $2::text)
      AND (
        $3::text IS NULL
        OR (
          l."finishedAt" >= ($3::text::date::timestamp AT TIME ZONE 'UTC')
          AND l."finishedAt" < (($3::text::date + 1)::timestamp AT TIME ZONE 'UTC')
        )
      )
  )::bigint AS matching_calls
FROM public.studio_ai_usage_ledger AS l"#;

const AGGREGATE_COST_LEDGER_SQL: &str = r#"WITH filtered AS (
  SELECT
    to_char((l."finishedAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD')::text AS day_key,
    l.provider::text AS provider,
    l.model::text AS model,
    l."totalTokens"::bigint AS total_tokens
  FROM public.studio_ai_usage_ledger AS l
  WHERE l.status = 'success'
    AND ($1::text IS NULL OR l.provider = $1::text)
    AND ($2::text IS NULL OR l.model = $2::text)
    AND (
      $3::text IS NULL
      OR (
        l."finishedAt" >= ($3::text::date::timestamp AT TIME ZONE 'UTC')
        AND l."finishedAt" < (($3::text::date + 1)::timestamp AT TIME ZONE 'UTC')
      )
    )
)
SELECT
  day_key,
  provider,
  model,
  COUNT(*)::bigint AS calls,
  LEAST(9223372036854775807::numeric, COALESCE(SUM(total_tokens), 0::numeric))::bigint AS total_tokens,
  COUNT(total_tokens)::bigint AS calls_with_tokens
FROM filtered
GROUP BY day_key, provider, model
ORDER BY day_key ASC, provider ASC, model ASC
LIMIT 1000"#;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CostLedgerQuery {
    pub provider: Option<String>,
    pub model: Option<String>,
    pub day_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CostLedgerSummaryRow {
    pub provider: String,
    pub model: String,
    pub day_key: String,
    pub calls: i64,
    pub total_tokens: i64,
    pub calls_with_tokens: i64,
    pub estimated_cost_amount: f64,
    pub estimated_cost_currency: String,
    pub estimate_basis: String,
    pub is_estimate: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CostLedgerSummary {
    pub rows: Vec<CostLedgerSummaryRow>,
    pub calls: i64,
    pub stored_records: i64,
    pub truncated: bool,
}

fn validate_opt_filter(
    raw: Option<String>,
    max_chars: usize,
    label: &str,
) -> Result<Option<String>, PgRwError> {
    let Some(val) = raw else {
        return Ok(None);
    };
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > max_chars || trimmed.chars().any(char::is_control) {
        return Err(PgRwError::BadRequest(format!("{label} 필터 값이 올바르지 않아요.")));
    }
    Ok(Some(trimmed.to_string()))
}

fn validate_opt_day_key(raw: Option<String>) -> Result<Option<String>, PgRwError> {
    let Some(val) = raw else {
        return Ok(None);
    };
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if !is_utc_day_key(trimmed) {
        return Err(PgRwError::BadRequest(INVALID_INPUT_MSG.to_string()));
    }
    Ok(Some(trimmed.to_string()))
}

fn estimate_basis_for_provider(provider: &str) -> &'static str {
    if provider == "anthropic" {
        UNLINKED_PRICE_ESTIMATE_BASIS
    } else {
        FREE_POOL_ESTIMATE_BASIS
    }
}

fn decode_summary_row(row: &Row) -> Result<CostLedgerSummaryRow, PgRwError> {
    let day_key: String = row.try_get(0).map_err(decode_err)?;
    let provider: String = row.try_get(1).map_err(decode_err)?;
    let model: String = row.try_get(2).map_err(decode_err)?;
    let calls: i64 = row.try_get(3).map_err(decode_err)?;
    let total_tokens: i64 = row.try_get(4).map_err(decode_err)?;
    let calls_with_tokens: i64 = row.try_get(5).map_err(decode_err)?;
    let estimate_basis = estimate_basis_for_provider(&provider).to_string();
    Ok(CostLedgerSummaryRow {
        provider,
        model,
        day_key,
        calls: calls.max(0),
        total_tokens: total_tokens.max(0),
        calls_with_tokens: calls_with_tokens.max(0),
        estimated_cost_amount: 0.0,
        estimated_cost_currency: "USD".to_string(),
        estimate_basis,
        is_estimate: true,
    })
}

/// 비잠금 읽기 전용으로 `studio_ai_usage_ledger` 성공 호출을 일자·제공자·모델별로 집계한다.
pub fn read_admin_cost_ledger(
    pool: &PgRwPool,
    query: CostLedgerQuery,
) -> Result<CostLedgerSummary, PgRwError> {
    let provider = validate_opt_filter(query.provider, MAX_PROVIDER_FILTER_LEN, "provider")?;
    let model = validate_opt_filter(query.model, MAX_MODEL_FILTER_LEN, "model")?;
    let day_key = validate_opt_day_key(query.day_key)?;

    pool.with_query_client(move |client| {
        Box::pin(async move {
            let counts = client
                .query_opt(COUNT_COST_LEDGER_SQL, &[&provider, &model, &day_key])
                .await
                .map_err(map_ai_pg_error)?
                .ok_or_else(|| PgRwError::Unavailable("cost ledger count query returned no row".to_string()))?;
            let stored_records = counts.try_get::<_, i64>(0).map_err(decode_err)?.max(0);
            let calls = counts.try_get::<_, i64>(1).map_err(decode_err)?.max(0);
            let db_rows = client
                .query(AGGREGATE_COST_LEDGER_SQL, &[&provider, &model, &day_key])
                .await
                .map_err(map_ai_pg_error)?;
            let rows: Vec<CostLedgerSummaryRow> = db_rows
                .iter()
                .map(decode_summary_row)
                .collect::<Result<Vec<_>, _>>()?;
            let truncated = (rows.len() as i64) >= COST_LEDGER_ROW_LIMIT;
            Ok(CostLedgerSummary {
                rows,
                calls,
                stored_records,
                truncated,
            })
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pg_rw::studio_ai::{
        assert_lock_free_read_sql, assert_no_column_in_projections, assert_no_runtime_ddl,
        assert_no_secret_fields_in_json, assert_sequential_placeholders,
    };

    #[test]
    fn cost_ledger_sql_is_lock_free_and_omits_user_id() {
        for (sql, params) in [(COUNT_COST_LEDGER_SQL, 3), (AGGREGATE_COST_LEDGER_SQL, 3)] {
            assert_no_runtime_ddl(sql);
            assert_lock_free_read_sql(sql);
            assert_sequential_placeholders(sql, params);
            assert_no_column_in_projections(sql, &["userId", "userid"]);
            assert!(!sql.contains("\"userId\""), "must never filter or return userId: {sql}");
            assert!(sql.contains("status = 'success'"));
        }
        assert!(AGGREGATE_COST_LEDGER_SQL.contains("LIMIT 1000"));
        assert!(AGGREGATE_COST_LEDGER_SQL.contains("ORDER BY day_key ASC, provider ASC, model ASC"));

        assert!(validate_opt_day_key(Some("2026-02-29".into())).is_err());
        assert!(validate_opt_day_key(Some("2026-12-27".into())).is_ok());
        assert!(validate_opt_filter(Some("ok\0bad".into()), 80, "provider").is_err());
        assert_eq!(estimate_basis_for_provider("anthropic"), UNLINKED_PRICE_ESTIMATE_BASIS);
        assert_eq!(estimate_basis_for_provider("gemini"), FREE_POOL_ESTIMATE_BASIS);

        let sample = CostLedgerSummary {
            rows: vec![CostLedgerSummaryRow {
                provider: "gemini".into(),
                model: "gemini-3.8-flash".into(),
                day_key: "2026-12-27".into(),
                calls: 2,
                total_tokens: 120,
                calls_with_tokens: 2,
                estimated_cost_amount: 0.0,
                estimated_cost_currency: "USD".into(),
                estimate_basis: FREE_POOL_ESTIMATE_BASIS.into(),
                is_estimate: true,
            }],
            calls: 2,
            stored_records: 2,
            truncated: false,
        };
        assert_no_secret_fields_in_json(
            &serde_json::to_value(sample).unwrap(),
            &["userId", "user_id"],
        );
    }
}
