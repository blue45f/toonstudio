#![forbid(unsafe_code)]
//! 창작자 마켓플레이스 AI 추천(`POST /api/creator/marketplace/resources/recommendations`) 핸들러.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::Mutex;

use serde_json::{json, Map, Value};

use super::catalog_cursor::CatalogListQuery;
use super::catalog_search::compute_relevance_score;
use super::resources_catalog::query_public_records;
use crate::routes::domain_store::run_ledger;
use crate::routes::me_validation::is_valid_uuid;
use super::types::{
    bad_request_code, CachedRecommendationRecord, ResourceReleaseRecord, AI_BRIEF_MAX_CHARS,
    AI_CACHE_CAPACITY, AI_MAX_CANDIDATES, AI_MAX_RECOMMENDATIONS, AI_PROMPT_MAX_BYTES,
    AI_REASON_MAX_CHARS, PROVENANCE_ORIGINS, RESOURCE_ENGINES, RESOURCE_KINDS, RESOURCE_LICENSES,
};
use super::{parse_strict_json_object, private_no_store_json, CreatorMarketplaceLedger};
use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub struct AiRecommendationCompletion {
    pub provider: String,
    pub model: String,
    pub content: String,
}

#[derive(Debug, Clone)]
pub struct ParsedAiRecommendationRequest {
    pub brief: String,
    pub filters: CatalogListQuery,
    pub data_class: String,
}

fn has_control(s: &str) -> bool {
    s.bytes().any(|b| b <= 0x1f || b == 0x7f)
}

fn parse_ai_filters(val: &Value) -> Result<CatalogListQuery, ApiError> {
    let Some(obj) = val.as_object() else {
        return Err(ApiError::bad_request("filters는 JSON 객체여야 해요."));
    };
    let allowed = [
        "search",
        "tag",
        "kind",
        "license",
        "publisher",
        "containsAi",
        "engine",
        "commercial",
        "origin",
    ];
    if obj.keys().any(|k| !allowed.contains(&k.as_str())) {
        return Err(ApiError::bad_request("허용되지 않은 추천 필터 키예요."));
    }
    let search = match obj.get("search") {
        None => None,
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.chars().count() > 80 || has_control(t) {
                return Err(ApiError::bad_request("검색어 형식이 올바르지 않아요."));
            }
            if t.is_empty() {
                None
            } else {
                Some(t.to_string())
            }
        }
        _ => return Err(ApiError::bad_request("search는 문자열이어야 해요.")),
    };
    let tag = match obj.get("tag") {
        None => None,
        Some(Value::String(s)) => {
            let t = s.trim();
            if t.chars().count() > 24 || has_control(t) {
                return Err(ApiError::bad_request("태그 형식이 올바르지 않아요."));
            }
            if t.is_empty() {
                None
            } else {
                Some(t.to_string())
            }
        }
        _ => return Err(ApiError::bad_request("tag는 문자열이어야 해요.")),
    };
    let kind = match obj.get("kind") {
        None => None,
        Some(Value::String(s)) if RESOURCE_KINDS.contains(&s.as_str()) => Some(s.clone()),
        _ => return Err(ApiError::bad_request("지원하지 않는 리소스 종류예요.")),
    };
    let license = match obj.get("license") {
        None => None,
        Some(Value::String(s)) if RESOURCE_LICENSES.contains(&s.as_str()) => Some(s.clone()),
        _ => return Err(ApiError::bad_request("지원하지 않는 라이선스예요.")),
    };
    let publisher = match obj.get("publisher") {
        None => None,
        Some(Value::String(s)) if is_valid_uuid(s.trim()) => Some(s.trim().to_ascii_lowercase()),
        _ => return Err(ApiError::bad_request("publisher는 UUID여야 해요.")),
    };
    let contains_ai = match obj.get("containsAi") {
        None => None,
        Some(Value::Bool(b)) => Some(*b),
        _ => return Err(ApiError::bad_request("containsAi는 불리언이어야 해요.")),
    };
    let engine = match obj.get("engine") {
        None => None,
        Some(Value::String(s)) if RESOURCE_ENGINES.contains(&s.as_str()) => Some(s.clone()),
        _ => return Err(ApiError::bad_request("지원하지 않는 엔진이에요.")),
    };
    let commercial = match obj.get("commercial") {
        None => None,
        Some(Value::Bool(b)) => Some(*b),
        _ => return Err(ApiError::bad_request("commercial은 불리언이어야 해요.")),
    };
    let origin = match obj.get("origin") {
        None => None,
        Some(Value::String(s)) if PROVENANCE_ORIGINS.contains(&s.as_str()) => Some(s.clone()),
        _ => return Err(ApiError::bad_request("지원하지 않는 출처예요.")),
    };
    let sort = if search.is_some() {
        Some("relevance".to_string())
    } else {
        Some("newest".to_string())
    };
    Ok(CatalogListQuery {
        limit: AI_MAX_CANDIDATES,
        cursor: None,
        search,
        tag,
        kind,
        license,
        publisher,
        contains_ai,
        engine,
        commercial,
        origin,
        sort,
    })
}

pub fn parse_recommendation_request(
    body: &Map<String, Value>,
) -> Result<ParsedAiRecommendationRequest, ApiError> {
    if body.len() != 4
        || body.keys().any(|k| {
            !matches!(
                k.as_str(),
                "brief" | "filters" | "dataClass" | "transmissionConfirmed"
            )
        })
    {
        return Err(ApiError::bad_request(
            "AI 추천 요청 형식이 올바르지 않아요.",
        ));
    }
    let brief = body
        .get("brief")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= AI_BRIEF_MAX_CHARS)
        .ok_or_else(|| ApiError::bad_request("제작 의도(brief)는 1~500자여야 해요."))?
        .to_string();
    let filters_val = body
        .get("filters")
        .ok_or_else(|| ApiError::bad_request("filters 객체가 필요해요."))?;
    let filters = parse_ai_filters(filters_val)?;
    let data_class = body
        .get("dataClass")
        .and_then(Value::as_str)
        .filter(|s| matches!(*s, "public" | "private"))
        .ok_or_else(|| ApiError::bad_request("dataClass는 public 또는 private여야 해요."))?
        .to_string();
    if body.get("transmissionConfirmed").and_then(Value::as_bool) != Some(true) {
        return Err(ApiError::bad_request(
            "transmissionConfirmed: true 동의가 필요해요.",
        ));
    }
    Ok(ParsedAiRecommendationRequest {
        brief,
        filters,
        data_class,
    })
}

pub fn is_safe_ai_reason(reason: &str) -> bool {
    let trimmed = reason.trim();
    if trimmed.is_empty() || trimmed.chars().count() > AI_REASON_MAX_CHARS {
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

pub fn parse_ai_model_output(
    content: &str,
    allowed_ids: &HashSet<String>,
) -> Result<Vec<(String, String)>, ApiError> {
    let bad = || {
        ApiError::new(
            502,
            json!({
                "statusCode": 502,
                "error": "Bad Gateway",
                "code": "MARKET_AI_INVALID_RESPONSE",
                "message": "AI 추천 응답 형식이 올바르지 않아요.",
            }),
        )
    };
    if content.len() > 8_000 {
        return Err(bad());
    }
    let val: Value = serde_json::from_str(content).map_err(|_| bad())?;
    let obj = val.as_object().ok_or_else(bad)?;
    if obj.len() != 1 {
        return Err(bad());
    }
    let arr = obj.get("items").and_then(Value::as_array).ok_or_else(bad)?;
    if arr.len() > AI_MAX_RECOMMENDATIONS {
        return Err(bad());
    }
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for item in arr {
        let iobj = item.as_object().ok_or_else(bad)?;
        if iobj.len() != 2 {
            return Err(bad());
        }
        let id = iobj
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| is_valid_uuid(s))
            .ok_or_else(bad)?;
        let reason = iobj
            .get("reason")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| is_safe_ai_reason(s))
            .ok_or_else(bad)?;
        if !allowed_ids.contains(id) || !seen.insert(id.to_string()) {
            return Err(bad());
        }
        out.push((id.to_string(), reason.to_string()));
    }
    Ok(out)
}

fn sanitize_reason_fragment(raw: &str, max_chars: usize) -> String {
    const FORBIDDEN_SCHEMES: [&[u8]; 5] = [b"https:", b"http:", b"javascript:", b"data:", b"www."];
    let mut cleaned: String = raw
        .chars()
        .map(|c| {
            if (c as u32) < 32
                || (c as u32) == 127
                || matches!(c, '<' | '>' | '[' | ']' | '`')
            {
                ' '
            } else {
                c
            }
        })
        .collect();
    loop {
        let bytes = cleaned.as_bytes();
        let mut found: Option<(usize, usize)> = None;
        for pat in FORBIDDEN_SCHEMES {
            if bytes.len() >= pat.len() {
                if let Some(pos) = bytes
                    .windows(pat.len())
                    .position(|w| w.eq_ignore_ascii_case(pat))
                {
                    found = Some((pos, pos + pat.len()));
                    break;
                }
            }
        }
        let Some((start, end)) = found else {
            break;
        };
        cleaned.replace_range(start..end, " ");
    }
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed
        .chars()
        .take(max_chars)
        .collect::<String>()
        .trim()
        .to_string()
}

fn deterministic_rank_candidates(
    brief: &str,
    candidates: &[ResourceReleaseRecord],
) -> AiRecommendationCompletion {
    let mut scored: Vec<(&ResourceReleaseRecord, i64)> = candidates
        .iter()
        .map(|rec| (rec, compute_relevance_score(rec, brief)))
        .collect();
    scored.sort_by(|(a, sa), (b, sb)| {
        sb.cmp(sa)
            .then_with(|| b.created_at_ms.cmp(&a.created_at_ms))
            .then_with(|| b.id.cmp(&a.id))
    });
    let picked: Vec<Value> = scored
        .into_iter()
        .take(AI_MAX_RECOMMENDATIONS)
        .map(|(rec, score)| {
            let tag_hint = rec
                .tags
                .iter()
                .take(3)
                .map(|t| sanitize_reason_fragment(t, 24))
                .filter(|t| !t.is_empty())
                .collect::<Vec<_>>()
                .join(", ");
            let clean_name = sanitize_reason_fragment(&rec.name, 40);
            let display_name = if clean_name.is_empty() {
                "공개 소재"
            } else {
                clean_name.as_str()
            };
            let raw_reason = if !tag_hint.is_empty() && score > 0 {
                format!(
                    "{display_name}({kind}) 소재의 {tag_hint} 태그가 요청한 제작 의도와 잘 맞아요.",
                    kind = rec.kind
                )
            } else {
                format!(
                    "{display_name}({kind}) 공개 소재를 현재 작업 조건의 후보로 추천해요.",
                    kind = rec.kind
                )
            };
            let candidate_reason: String = raw_reason.chars().take(AI_REASON_MAX_CHARS).collect();
            let safe_reason = if is_safe_ai_reason(&candidate_reason) {
                candidate_reason
            } else {
                "현재 작업 조건과 잘 맞는 공개 마켓 소재로 추천해요.".to_string()
            };
            json!({
                "id": rec.id,
                "reason": safe_reason,
            })
        })
        .collect();
    AiRecommendationCompletion {
        provider: "toonstudio_catalog_ranker".into(),
        model: "catalog-relevance-deterministic".into(),
        content: json!({ "items": picked }).to_string(),
    }
}

fn require_ai_login_user(state: &CoreState, ctx: &RequestContext) -> Result<String, ApiError> {
    let unauth = || {
        ApiError::unauthorized(
            Some("MARKET_AI_LOGIN_REQUIRED"),
            "마켓 AI 추천을 사용하려면 로그인해 주세요.",
        )
    };
    let actor = state
        .domain_actor(ctx)
        .map_err(|_| unauth())?
        .ok_or_else(unauth)?;
    Ok(actor.id)
}

pub fn execute_recommendation_with<F>(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    complete: F,
) -> Result<HttpResponse, ApiError>
where
    F: FnOnce(&str, &[ResourceReleaseRecord]) -> Result<AiRecommendationCompletion, ApiError>,
{
    let user_id = require_ai_login_user(state, ctx)?;
    let operation_id = req
        .single_header("idempotency-key")
        .map(str::trim)
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(|| {
            bad_request_code(
                "MARKET_AI_IDEMPOTENCY_REQUIRED",
                "유효한 Idempotency-Key UUID 헤더가 필요해요.",
            )
        })?
        .to_ascii_lowercase();

    let body = parse_strict_json_object(req)?;
    let parsed = parse_recommendation_request(&body)?;
    let cache_key = format!("{user_id}:{operation_id}");
    let request_hash = sha256_hex(
        json!({
            "brief": parsed.brief,
            "filters": body.get("filters"),
            "dataClass": parsed.data_class,
        })
        .to_string()
        .as_bytes(),
    );

    // 1단계: 멱등 캐시 확인 및 초기 공개 후보 상위 20건 조회
    let mut initial_candidates: Vec<ResourceReleaseRecord> = Vec::new();
    let mut cached_response: Option<Value> = None;
    let _ = run_ledger(state, ledger, true, |d| {
        let (cands, _) = query_public_records(state, d, &parsed.filters, None, None)?;
        if let Some(cached) = d.recommendation_cache.get(&cache_key) {
            if cached.request_hash != request_hash {
                return Err(ApiError::conflict(
                    "MARKET_AI_IDEMPOTENCY_CONFLICT",
                    "같은 Idempotency-Key로 다른 추천 요청을 보낼 수 없어요.",
                    None,
                ));
            }
            let current_map: HashMap<&str, &str> = cands
                .iter()
                .map(|c| (c.id.as_str(), c.manifest_hash.as_str()))
                .collect();
            for (cid, expected_hash) in &cached.candidate_hashes {
                if current_map.get(cid.as_str()) != Some(&expected_hash.as_str()) {
                    return Err(ApiError::conflict(
                        "MARKET_AI_CATALOG_CHANGED",
                        "추천을 생성하는 동안 공개 카탈로그 상태가 바뀌었어요. 다시 시도해 주세요.",
                        None,
                    ));
                }
            }
            cached_response = Some(cached.response.clone());
            return Ok(Value::Null);
        }
        initial_candidates = cands.into_iter().take(AI_MAX_CANDIDATES).collect();
        Ok(Value::Null)
    })?;

    if let Some(resp) = cached_response {
        return Ok(private_no_store_json(200, &resp));
    }
    if initial_candidates.is_empty() {
        return Err(ApiError::new(
            422,
            json!({
                "statusCode": 422,
                "error": "Unprocessable Entity",
                "code": "MARKET_AI_NO_CANDIDATES",
                "message": "조건에 맞는 공개 추천 후보가 없어요.",
            }),
        ));
    }

    let prompt_json = json!({
        "brief": parsed.brief,
        "candidates": initial_candidates.iter().map(|c| json!({
            "id": c.id,
            "name": c.name,
            "kind": c.kind,
            "tags": c.tags.iter().take(4).map(|t| t.chars().take(40).collect::<String>()).collect::<Vec<_>>(),
        })).collect::<Vec<_>>(),
    })
    .to_string();
    if prompt_json.len() > AI_PROMPT_MAX_BYTES {
        return Err(bad_request_code(
            "MARKET_AI_INPUT_TOO_LARGE",
            "AI 추천 입력 크기가 상한을 초과했어요.",
        ));
    }

    // 2단계: 랭킹/추론 실행 및 엄격 JSON 검증
    let completion = complete(&parsed.brief, &initial_candidates)?;
    let valid_provider = !completion.provider.is_empty()
        && completion.provider.len() <= 80
        && completion.provider.as_bytes()[0].is_ascii_lowercase()
        && completion
            .provider
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'_' | b'-'));
    if !valid_provider || completion.model.is_empty() || completion.model.len() > 160 {
        return Err(ApiError::new(
            502,
            json!({
                "statusCode": 502,
                "error": "Bad Gateway",
                "code": "MARKET_AI_INVALID_RESPONSE",
                "message": "AI 제공자 메타데이터가 올바르지 않아요.",
            }),
        ));
    }
    let allowed_ids: HashSet<String> = initial_candidates.iter().map(|c| c.id.clone()).collect();
    let suggestions = parse_ai_model_output(&completion.content, &allowed_ids)?;
    let originals: HashMap<String, String> = initial_candidates
        .iter()
        .map(|c| (c.id.clone(), c.manifest_hash.clone()))
        .collect();
    let candidate_count = initial_candidates.len();
    let now_ms = unix_timestamp_ms();

    // 3단계: 공개 카탈로그 재조회 및 manifestHash 일치 검증 + 멱등 캐시 저장
    let val = run_ledger(state, ledger, false, |d| {
        let (current_cands, _) = query_public_records(state, d, &parsed.filters, None, None)?;
        let current_map: HashMap<&str, &ResourceReleaseRecord> =
            current_cands.iter().map(|c| (c.id.as_str(), c)).collect();
        if let Some(existing) = d.recommendation_cache.get(&cache_key) {
            if existing.request_hash != request_hash {
                return Err(ApiError::conflict(
                    "MARKET_AI_IDEMPOTENCY_CONFLICT",
                    "같은 Idempotency-Key로 다른 추천 요청을 보낼 수 없어요.",
                    None,
                ));
            }
            for (cid, expected_hash) in &existing.candidate_hashes {
                if current_map
                    .get(cid.as_str())
                    .map(|c| c.manifest_hash.as_str())
                    != Some(expected_hash.as_str())
                {
                    return Err(ApiError::conflict(
                        "MARKET_AI_CATALOG_CHANGED",
                        "추천을 생성하는 동안 공개 카탈로그 상태가 바뀌었어요. 다시 시도해 주세요.",
                        None,
                    ));
                }
            }
            return Ok(existing.response.clone());
        }
        let mut items = Vec::with_capacity(suggestions.len());
        let mut used_hashes = BTreeMap::new();
        for (sid, reason) in &suggestions {
            let orig_hash = originals.get(sid);
            let cur_rec = current_map.get(sid.as_str());
            match (orig_hash, cur_rec) {
                (Some(oh), Some(cr)) if oh == &cr.manifest_hash => {
                    used_hashes.insert(sid.clone(), oh.clone());
                    items.push(json!({
                        "id": cr.id,
                        "name": cr.name,
                        "kind": cr.kind,
                        "reason": reason,
                    }));
                }
                _ => {
                    return Err(ApiError::conflict(
                        "MARKET_AI_CATALOG_CHANGED",
                        "추천을 생성하는 동안 공개 카탈로그 상태가 바뀌었어요. 다시 시도해 주세요.",
                        None,
                    ));
                }
            }
        }
        let response = json!({
            "source": "ai",
            "candidateCount": candidate_count,
            "provider": completion.provider,
            "model": completion.model,
            "items": items,
        });
        if d.recommendation_cache.len() >= AI_CACHE_CAPACITY {
            if let Some(oldest_key) = d
                .recommendation_cache
                .values()
                .min_by_key(|r| r.created_at_ms)
                .map(|r| r.key.clone())
            {
                d.recommendation_cache.remove(&oldest_key);
            }
        }
        d.recommendation_cache.insert(
            cache_key.clone(),
            CachedRecommendationRecord {
                key: cache_key,
                request_hash,
                candidate_hashes: used_hashes,
                response: response.clone(),
                created_at_ms: now_ms,
            },
        );
        Ok(response)
    })?;
    Ok(private_no_store_json(200, &val))
}

pub fn handle_recommendations(
    state: &CoreState,
    ledger: &Mutex<CreatorMarketplaceLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    execute_recommendation_with(state, ledger, req, ctx, |brief, cands| {
        Ok(deterministic_rank_candidates(brief, cands))
    })
}
