#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 AI 추천 후보 조회(`POST /resources/recommendations`) PG17 저장소.
//!
//! - 엄격한 **무잠금 읽기 전용(`with_query_client`)** 경로만 사용한다(`with_rw_tx`·`FOR UPDATE`·`FOR SHARE` 금지).
//! - 외부 AI 추론 호출은 **반드시 DB 트랜잭션 밖**에서 실행한다.
//!   1단계 후보 조회 → (DB 연결 즉시 반환) → 외부 AI 추론 및 엄격 JSON 검증 → 3단계 `manifestHash` 재검증.
//! - `creator_marketplace_resource."createdAt"`은 **`timestamptz(3)`**이다.
//! - AI 프롬프트에는 공개 메타데이터(`id`, `name`, `kind`, `tags` 최대 4개)만 담고,
//!   원고·회원·보관함·리뷰·`publisherId`·`manifestHash`·서명 URL·스토리지 경로는 절대 포함하지 않는다.

use std::collections::{HashMap, HashSet};

use serde_json::{json, Value};
use tokio_postgres::types::FromSql;
use tokio_postgres::{Error as PgError, Row};

use crate::pg_rw::{PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;

pub const MARKET_AI_BRIEF_MAX_CHARS: usize = 500;
pub const MARKET_AI_MAX_CANDIDATES: usize = 20;
pub const MARKET_AI_MAX_RECOMMENDATIONS: usize = 5;
pub const MARKET_AI_REASON_MAX_CHARS: usize = 240;
pub const MARKET_AI_PROMPT_MAX_BYTES: usize = 12_000;
pub const MARKET_AI_MODEL_OUTPUT_MAX_BYTES: usize = 8_000;
pub const MARKET_AI_SEARCH_MAX_CHARS: usize = 80;
pub const MARKET_AI_TAG_MAX_CHARS: usize = 24;

pub const RESOURCE_KINDS: [&str; 7] = [
    "asset",
    "brush",
    "filter",
    "palette",
    "template",
    "3d-preset",
    "3d-asset",
];
pub const RESOURCE_LICENSES: [&str; 5] = [
    "toonstudio-standard",
    "toonspectrum-standard",
    "cc0-1.0",
    "cc-by-4.0",
    "cc-by-nc-4.0",
];
pub const RESOURCE_ENGINES: [&str; 4] = ["canvas2d", "webgl2", "webgpu", "three"];
pub const PROVENANCE_ORIGINS: [&str; 2] = ["original", "permissive"];

pub const ERR_AI_NO_CANDIDATES: &str = "MARKET_AI_NO_CANDIDATES";
pub const ERR_AI_INPUT_TOO_LARGE: &str = "MARKET_AI_INPUT_TOO_LARGE";
pub const ERR_AI_INVALID_RESPONSE: &str = "MARKET_AI_INVALID_RESPONSE";
pub const ERR_AI_CATALOG_CHANGED: &str = "MARKET_AI_CATALOG_CHANGED";
pub const ERR_AI_CATALOG_UNAVAILABLE: &str = "MARKET_AI_CATALOG_UNAVAILABLE";

/// 공개 current-head 후보 조회(무잠금 RO, 순차 파라미터 `$1..$12`, `timestamptz(3)`).
/// `search`가 있으면 관련도 순, 없으면 최신순(`createdAt DESC, id DESC`)으로 상위 최대 20건만 반환한다.
pub const SELECT_RECOMMENDATION_CANDIDATES_SQL: &str = r#"SELECT
  r."id"::text,
  r."name"::text,
  r."kind"::text,
  COALESCE(r."tags", '[]'::jsonb),
  r."manifestHash"::text,
  to_char((r."createdAt" AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
FROM public.creator_marketplace_resource AS r
INNER JOIN public.creator_marketplace_package_moderation AS m
  ON m."publisherId" = r."publisherId" AND m."packageId" = r."packageId"
INNER JOIN public."user" AS u ON u."id" = r."publisherId"
WHERE m."state" = 'active'
  AND u."status" = 'active'
  AND u."deletedAt" IS NULL
  AND u."mergedIntoUserId" IS NULL
  AND r."delistedAt" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.creator_marketplace_resource AS newer
    WHERE newer."publisherId" = r."publisherId"
      AND newer."packageId" = r."packageId"
      AND newer."releaseOrdinal" > r."releaseOrdinal"
  )
  AND ($1::text IS NULL OR r."publisherId" = $1::text)
  AND ($2::text IS NULL OR r."kind" = $2::text)
  AND (
    $3::text IS NULL
    OR ($3::text IN ('toonstudio-standard', 'toonspectrum-standard')
        AND r."license" IN ('toonstudio-standard', 'toonspectrum-standard'))
    OR r."license" = $3::text
  )
  AND ($4::bool IS NULL OR (r."manifest" @> jsonb_build_object('containsAi', $4::bool)))
  AND ($5::text IS NULL OR ((r."manifest"->'compatibility'->'engines') @> jsonb_build_array($5::text)))
  AND (
    $6::bool IS NULL
    OR ($6::bool = true AND r."license" <> 'cc-by-nc-4.0')
    OR ($6::bool = false AND r."license" = 'cc-by-nc-4.0')
  )
  AND ($7::text IS NULL OR r."provenanceOrigin" = $7::text)
  AND ($8::text IS NULL OR r."tags" @> jsonb_build_array($8::text))
  AND ($11::text IS NULL OR r."searchText" LIKE $11::text ESCAPE '\')
ORDER BY
  CASE WHEN $9::text IS NOT NULL THEN (
    CASE WHEN lower(r."name") = $9::text THEN 1200 ELSE 0 END
    + CASE WHEN lower(r."packageId") = $9::text THEN 1000 ELSE 0 END
    + CASE WHEN EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(COALESCE(r."tags", '[]'::jsonb)) AS t(val)
        WHERE lower(t.val) = $9::text
      ) THEN 800 ELSE 0 END
    + CASE WHEN lower(r."name") LIKE $10::text ESCAPE '\' THEN 600 ELSE 0 END
    + CASE WHEN lower(r."packageId") LIKE $10::text ESCAPE '\' THEN 500 ELSE 0 END
    + CASE WHEN lower(r."name") LIKE $11::text ESCAPE '\' THEN 400 ELSE 0 END
    + CASE WHEN lower(r."packageId") LIKE $11::text ESCAPE '\' THEN 300 ELSE 0 END
    + CASE WHEN lower(r."description") LIKE $11::text ESCAPE '\' THEN 160 ELSE 0 END
    + CASE WHEN lower(COALESCE(r."tags", '[]'::jsonb)::text) LIKE $11::text ESCAPE '\' THEN 80 ELSE 0 END
  ) ELSE 0 END DESC,
  r."createdAt" DESC,
  r."id" DESC
LIMIT $12::int8"#;

#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct RecommendationFilters {
    pub search: Option<String>,
    pub tag: Option<String>,
    pub kind: Option<String>,
    pub license: Option<String>,
    pub publisher: Option<String>,
    pub contains_ai: Option<bool>,
    pub engine: Option<String>,
    pub commercial: Option<bool>,
    pub origin: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecommendationCandidate {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub tags: Vec<String>,
    /// 내부 재검증(TOCTOU 방지) 전용: AI 프롬프트·응답에는 포함하지 않는다.
    pub manifest_hash: String,
    pub created_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AiCompletionOutput {
    pub provider: String,
    pub model: String,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AiSuggestion {
    pub id: String,
    pub reason: String,
}

fn map_pg_unavailable(context: &str, err: PgError) -> PgRwError {
    let reason = if let Some(db) = err.as_db_error() {
        format!("database error {}", db.code().code())
    } else {
        "database unavailable".to_string()
    };
    PgRwError::Unavailable(redact_pg_error_text(
        &format!("{ERR_AI_CATALOG_UNAVAILABLE}: {context}: {reason}"),
        "",
    ))
}

fn col<T: for<'a> FromSql<'a>>(row: &Row, idx: usize, ctx: &str) -> Result<T, PgRwError> {
    row.try_get(idx).map_err(|e| map_pg_unavailable(ctx, e))
}

fn has_control(raw: &str) -> bool {
    raw.bytes().any(|b| b <= 0x1f || b == 0x7f)
}

fn is_valid_uuid(raw: &str) -> bool {
    let b = raw.as_bytes();
    if b.len() != 36 {
        return false;
    }
    for (idx, &ch) in b.iter().enumerate() {
        match idx {
            8 | 13 | 18 | 23 if ch != b'-' => return false,
            8 | 13 | 18 | 23 => {}
            14 if !matches!(ch, b'1'..=b'8') => return false,
            19 if !matches!(ch, b'8' | b'9' | b'a' | b'b' | b'A' | b'B') => return false,
            _ if !ch.is_ascii_hexdigit() => return false,
            _ => {}
        }
    }
    true
}

pub fn escape_like_pattern(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for ch in raw.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

pub fn validate_recommendation_filters(
    filters: &RecommendationFilters,
) -> Result<RecommendationFilters, PgRwError> {
    let search = match filters.search.as_deref() {
        None => None,
        Some(raw) => {
            let t = raw.trim();
            if t.chars().count() > MARKET_AI_SEARCH_MAX_CHARS || has_control(t) {
                return Err(PgRwError::BadRequest("검색어 형식이 올바르지 않아요.".into()));
            }
            (!t.is_empty()).then(|| t.to_string())
        }
    };
    let tag = match filters.tag.as_deref() {
        None => None,
        Some(raw) => {
            let t = raw.trim();
            if t.chars().count() > MARKET_AI_TAG_MAX_CHARS || has_control(t) {
                return Err(PgRwError::BadRequest("태그 형식이 올바르지 않아요.".into()));
            }
            (!t.is_empty()).then(|| t.to_string())
        }
    };
    let kind = match filters.kind.as_deref() {
        None => None,
        Some(s) if RESOURCE_KINDS.contains(&s) => Some(s.to_string()),
        _ => return Err(PgRwError::BadRequest("지원하지 않는 리소스 종류예요.".into())),
    };
    let license = match filters.license.as_deref() {
        None => None,
        Some(s) if RESOURCE_LICENSES.contains(&s) => Some(s.to_string()),
        _ => return Err(PgRwError::BadRequest("지원하지 않는 라이선스예요.".into())),
    };
    let publisher = match filters.publisher.as_deref() {
        None => None,
        Some(s) if is_valid_uuid(s.trim()) => Some(s.trim().to_ascii_lowercase()),
        _ => return Err(PgRwError::BadRequest("publisher는 UUID여야 해요.".into())),
    };
    let engine = match filters.engine.as_deref() {
        None => None,
        Some(s) if RESOURCE_ENGINES.contains(&s) => Some(s.to_string()),
        _ => return Err(PgRwError::BadRequest("지원하지 않는 엔진이에요.".into())),
    };
    let origin = match filters.origin.as_deref() {
        None => None,
        Some(s) if PROVENANCE_ORIGINS.contains(&s) => Some(s.to_string()),
        _ => return Err(PgRwError::BadRequest("지원하지 않는 출처예요.".into())),
    };
    Ok(RecommendationFilters {
        search,
        tag,
        kind,
        license,
        publisher,
        contains_ai: filters.contains_ai,
        engine,
        commercial: filters.commercial,
        origin,
    })
}

pub fn is_safe_ai_reason(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MARKET_AI_REASON_MAX_CHARS {
        return false;
    }
    if trimmed
        .chars()
        .any(|c| (c as u32) < 32 || (c as u32) == 127 || matches!(c, '<' | '>' | '[' | ']' | '`'))
    {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    !(lower.contains("http:")
        || lower.contains("https:")
        || lower.contains("javascript:")
        || lower.contains("data:")
        || lower.contains("www."))
}

pub fn build_recommendation_prompt(
    brief: &str,
    candidates: &[RecommendationCandidate],
) -> Result<String, PgRwError> {
    let trimmed = brief.trim();
    if trimmed.is_empty() || trimmed.chars().count() > MARKET_AI_BRIEF_MAX_CHARS {
        return Err(PgRwError::BadRequest("제작 의도(brief)는 1~500자여야 해요.".into()));
    }
    let items: Vec<Value> = candidates
        .iter()
        .take(MARKET_AI_MAX_CANDIDATES)
        .map(|c| {
            let tags: Vec<String> = c
                .tags
                .iter()
                .take(4)
                .map(|t| t.chars().take(40).collect())
                .collect();
            json!({
                "id": c.id,
                "name": c.name,
                "kind": c.kind,
                "tags": tags,
            })
        })
        .collect();
    let prompt = json!({ "brief": trimmed, "candidates": items }).to_string();
    if prompt.len() > MARKET_AI_PROMPT_MAX_BYTES {
        return Err(PgRwError::BadRequest(ERR_AI_INPUT_TOO_LARGE.to_string()));
    }
    Ok(prompt)
}

pub fn parse_ai_model_output(
    content: &str,
    allowed_ids: &HashSet<String>,
) -> Result<Vec<AiSuggestion>, PgRwError> {
    let invalid = || PgRwError::Unavailable(ERR_AI_INVALID_RESPONSE.to_string());
    if content.len() > MARKET_AI_MODEL_OUTPUT_MAX_BYTES {
        return Err(invalid());
    }
    let Value::Object(root) = serde_json::from_str::<Value>(content).map_err(|_| invalid())? else {
        return Err(invalid());
    };
    if root.len() != 1 {
        return Err(invalid());
    }
    let Some(Value::Array(arr)) = root.get("items") else {
        return Err(invalid());
    };
    if arr.len() > MARKET_AI_MAX_RECOMMENDATIONS {
        return Err(invalid());
    }
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for entry in arr {
        let Some(obj) = entry.as_object() else {
            return Err(invalid());
        };
        if obj.len() != 2 {
            return Err(invalid());
        }
        let id = obj
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| is_valid_uuid(s))
            .ok_or_else(invalid)?;
        let reason = obj
            .get("reason")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| is_safe_ai_reason(s))
            .ok_or_else(invalid)?;
        if !allowed_ids.contains(id) || !seen.insert(id.to_string()) {
            return Err(invalid());
        }
        out.push(AiSuggestion {
            id: id.to_string(),
            reason: reason.to_string(),
        });
    }
    Ok(out)
}

fn validate_provider_metadata(provider: &str, model: &str) -> Result<(), PgRwError> {
    let valid_provider = !provider.is_empty()
        && provider.len() <= 80
        && provider.as_bytes()[0].is_ascii_lowercase()
        && provider
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'_' | b'-'));
    if !valid_provider || model.is_empty() || model.len() > 160 {
        return Err(PgRwError::Unavailable(ERR_AI_INVALID_RESPONSE.to_string()));
    }
    Ok(())
}

fn decode_tags(raw: Value) -> Vec<String> {
    match raw {
        Value::Array(items) => items
            .into_iter()
            .filter_map(|v| v.as_str().map(str::to_string))
            .collect(),
        _ => Vec::new(),
    }
}

/// 엄격한 무잠금 RO 후보 조회(`with_query_client`). DB 트랜잭션을 즉시 닫고 반환한다.
pub fn load_recommendation_candidates(
    pool: &PgRwPool,
    filters: &RecommendationFilters,
    limit: usize,
) -> Result<Vec<RecommendationCandidate>, PgRwError> {
    let clean = validate_recommendation_filters(filters)?;
    let clamped = limit.clamp(1, MARKET_AI_MAX_CANDIDATES) as i64;
    let search_lower = clean.search.as_deref().map(str::to_lowercase);
    let search_prefix = search_lower
        .as_deref()
        .map(|s| format!("{}%", escape_like_pattern(s)));
    let search_contains = search_lower
        .as_deref()
        .map(|s| format!("%{}%", escape_like_pattern(s)));

    pool.with_query_client(move |client| {
        Box::pin(async move {
            let rows = client
                .query(
                    SELECT_RECOMMENDATION_CANDIDATES_SQL,
                    &[
                        &clean.publisher,
                        &clean.kind,
                        &clean.license,
                        &clean.contains_ai,
                        &clean.engine,
                        &clean.commercial,
                        &clean.origin,
                        &clean.tag,
                        &search_lower,
                        &search_prefix,
                        &search_contains,
                        &clamped,
                    ],
                )
                .await
                .map_err(|e| map_pg_unavailable("recommendations.candidates", e))?;
            let mut out = Vec::with_capacity(rows.len());
            for row in rows {
                let tags_val: Value = col(&row, 3, "recommendations.tags")?;
                out.push(RecommendationCandidate {
                    id: col(&row, 0, "recommendations.id")?,
                    name: col(&row, 1, "recommendations.name")?,
                    kind: col(&row, 2, "recommendations.kind")?,
                    tags: decode_tags(tags_val),
                    manifest_hash: col(&row, 4, "recommendations.manifest_hash")?,
                    created_at: col(&row, 5, "recommendations.created_at")?,
                });
            }
            Ok(out)
        })
    })
}

/// 1단계 RO 후보 조회 → (DB 연결 해제) → 외부 AI 추론 → 3단계 RO `manifestHash` 재검증.
pub fn execute_recommendations_outside_tx<F>(
    pool: &PgRwPool,
    brief: &str,
    filters: &RecommendationFilters,
    ai_call: F,
) -> Result<Value, PgRwError>
where
    F: FnOnce(&str, &[RecommendationCandidate]) -> Result<AiCompletionOutput, PgRwError>,
{
    let candidates = load_recommendation_candidates(pool, filters, MARKET_AI_MAX_CANDIDATES)?;
    if candidates.is_empty() {
        return Err(PgRwError::Conflict {
            code: Some(ERR_AI_NO_CANDIDATES.to_string()),
            message: "조건에 맞는 공개 추천 후보가 없어요.".to_string(),
            details: None,
        });
    }
    let prompt = build_recommendation_prompt(brief, &candidates)?;
    // DB 연결·트랜잭션이 완전히 종료된 뒤 외부 AI를 호출한다.
    let completion = ai_call(&prompt, &candidates)?;
    validate_provider_metadata(&completion.provider, &completion.model)?;
    let allowed_ids: HashSet<String> = candidates.iter().map(|c| c.id.clone()).collect();
    let suggestions = parse_ai_model_output(&completion.content, &allowed_ids)?;

    let current_candidates = load_recommendation_candidates(pool, filters, MARKET_AI_MAX_CANDIDATES)?;
    let originals: HashMap<&str, &RecommendationCandidate> =
        candidates.iter().map(|c| (c.id.as_str(), c)).collect();
    let current: HashMap<&str, &RecommendationCandidate> =
        current_candidates.iter().map(|c| (c.id.as_str(), c)).collect();
    let mut items = Vec::with_capacity(suggestions.len());
    for suggestion in &suggestions {
        match (originals.get(suggestion.id.as_str()), current.get(suggestion.id.as_str())) {
            (Some(orig), Some(cur)) if orig.manifest_hash == cur.manifest_hash => {
                items.push(json!({
                    "id": cur.id,
                    "name": cur.name,
                    "kind": cur.kind,
                    "reason": suggestion.reason,
                }));
            }
            _ => {
                return Err(PgRwError::Conflict {
                    code: Some(ERR_AI_CATALOG_CHANGED.to_string()),
                    message: "추천을 생성하는 동안 공개 카탈로그 상태가 바뀌었어요. 다시 시도해 주세요.".to_string(),
                    details: None,
                });
            }
        }
    }
    Ok(json!({
        "source": "ai",
        "candidateCount": candidates.len(),
        "provider": completion.provider,
        "model": completion.model,
        "items": items,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_no_ddl_and_sequential_params(sql: &str, expected: usize) {
        let upper = sql.to_ascii_uppercase();
        for kw in ["CREATE ", "ALTER ", "DROP ", "TRUNCATE ", "GRANT ", "REVOKE "] {
            assert!(!upper.contains(kw), "runtime DDL forbidden ({kw}): {sql}");
        }
        let mut seen = HashSet::new();
        let bytes = sql.as_bytes();
        let mut i = 0_usize;
        while i < bytes.len() {
            if bytes[i] == b'$' {
                let mut end = i + 1;
                while end < bytes.len() && bytes[end].is_ascii_digit() { end += 1; }
                if end > i + 1 {
                    seen.insert(sql[i + 1..end].parse::<usize>().expect("placeholder int"));
                    i = end;
                    continue;
                }
            }
            i += 1;
        }
        assert_eq!(seen.len(), expected, "placeholder mismatch: {sql}");
        for idx in 1..=expected { assert!(seen.contains(&idx), "missing ${idx}: {sql}"); }
    }

    #[test]
    fn recommendations_sql_is_ro_lock_free_timestamptz_and_omits_private_fields() {
        assert_no_ddl_and_sequential_params(SELECT_RECOMMENDATION_CANDIDATES_SQL, 12);
        assert!(!SELECT_RECOMMENDATION_CANDIDATES_SQL.contains("FOR UPDATE"));
        assert!(!SELECT_RECOMMENDATION_CANDIDATES_SQL.contains("FOR SHARE"));
        assert!(SELECT_RECOMMENDATION_CANDIDATES_SQL.contains(r#"(r."createdAt" AT TIME ZONE 'UTC')"#));
        assert!(SELECT_RECOMMENDATION_CANDIDATES_SQL.contains(r#"m."state" = 'active'"#));
        assert!(SELECT_RECOMMENDATION_CANDIDATES_SQL.contains(r#"r."delistedAt" IS NULL"#));
        assert!(SELECT_RECOMMENDATION_CANDIDATES_SQL.contains("ESCAPE '\\'"));
        assert_eq!(escape_like_pattern(r"a%b_c\d"), r"a\%b\_c\\d");

        let cand = RecommendationCandidate {
            id: "11111111-1111-4111-8111-111111111111".into(),
            name: "거친 4B 연필".into(),
            kind: "brush".into(),
            tags: vec!["연필".into(), "러프".into()],
            manifest_hash: "deadbeef".repeat(8),
            created_at: "2026-12-27T00:00:00.000Z".into(),
        };
        let prompt = build_recommendation_prompt("웹툰 러프 브러시", &[cand]).unwrap();
        assert!(!prompt.contains("deadbeef"));
        assert!(!prompt.contains("manifestHash"));
        assert!(!prompt.contains("publisherId"));
        let mut allowed = HashSet::new();
        allowed.insert("11111111-1111-4111-8111-111111111111".to_string());
        let ok = parse_ai_model_output(
            r#"{"items":[{"id":"11111111-1111-4111-8111-111111111111","reason":"러프 선화에 잘 어울려요."}]}"#,
            &allowed,
        )
        .unwrap();
        assert_eq!(ok.len(), 1);
        assert!(parse_ai_model_output(
            r#"{"items":[{"id":"11111111-1111-4111-8111-111111111111","reason":"https://evil.example"}]}"#,
            &allowed,
        )
        .is_err());
        assert!(parse_ai_model_output(
            r#"{"items":[{"id":"99999999-9999-4999-8999-999999999999","reason":"미허용 후보"}]}"#,
            &allowed,
        )
        .is_err());
        assert!(validate_recommendation_filters(&RecommendationFilters {
            publisher: Some("not-a-uuid".into()),
            ..Default::default()
        })
        .is_err());
        assert!(validate_provider_metadata("gemini", "gemini-2.5-flash").is_ok());
        assert!(validate_provider_metadata("BadProvider", "m").is_err());
    }
}
