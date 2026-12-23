#![forbid(unsafe_code)]
//! AI 운영 보드(`ai-operations`) 엄격 스키마·근거·직전 스냅샷 전이 검증기.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value};
use url::Url;

use super::workboard_validation::{check_str_enum, is_sha40, safe_https_url, MAX_SAFE_INT};
use crate::crypto::parse_iso8601_ms;
use crate::routes::me_validation::is_valid_uuid;
use crate::security_middleware::ApiError;

pub(super) const MAX_AI_OPERATIONS_BYTES: usize = 2 * 1024 * 1024;

const AI_STATUSES: &[&str] = &[
    "미확인", "분석 중", "검토 필요", "승인 대기", "검증 완료", "main 반영 완료",
];
const AI_ITEM_TYPES: &[&str] = &[
    "model", "retired-model", "alert", "hypothesis", "task", "config", "change",
];
const AI_PROVIDERS: &[&str] = &["Cloudflare", "Onpod", "공통"];
const AI_PRIORITIES: &[&str] = &["P0", "P1", "P2"];
const AI_ASSURANCES: &[&str] = &["확인됨", "부분 확인", "가설", "미확인"];
const AI_SOURCE_KINDS: &[&str] = &[
    "공식 문서", "메일", "코드", "PR", "커밋", "CI", "배포", "저장소 문서",
];

pub(super) struct ParsedAiOperationsSave {
    pub expected_revision: u64,
    pub mutation_id: String,
    pub snapshot: Value,
}

fn is_valid_calendar_date(raw: &str) -> bool {
    raw.len() == 10 && parse_iso8601_ms(&format!("{raw}T00:00:00.000Z")).is_some()
}

fn is_valid_ai_id(raw: &str) -> bool {
    (1..=100).contains(&raw.len())
        && !matches!(raw, "__proto__" | "prototype" | "constructor")
        && raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn is_toonstudio_commit_url(raw: &str, commit: &str) -> bool {
    Url::parse(raw).is_ok_and(|u| {
        u.scheme() == "https"
            && u.host_str() == Some("github.com")
            && u.path()
                .eq_ignore_ascii_case(&format!("/blue45f/toonstudio/commit/{commit}"))
    })
}

fn check_ai_instant(raw: &str, allow_empty: bool, now_ms: i64, label: &str) -> Result<(), ApiError> {
    if raw.is_empty() {
        return if allow_empty {
            Ok(())
        } else {
            Err(ApiError::bad_request(&format!("{label} 형식이 올바르지 않아요.")))
        };
    }
    if raw.len() > 40 {
        return Err(ApiError::bad_request(&format!("{label} 형식이 올바르지 않아요.")));
    }
    let ms = parse_iso8601_ms(raw)
        .ok_or_else(|| ApiError::bad_request(&format!("{label} 형식이 올바르지 않아요.")))?;
    if ms > now_ms {
        return Err(ApiError::bad_request(&format!(
            "{label}에 미래의 확인 시각을 기록할 수 없어요."
        )));
    }
    Ok(())
}

pub(super) fn validate_ai_operations_save(
    raw_body: &[u8],
    now_ms: i64,
) -> Result<ParsedAiOperationsSave, ApiError> {
    if raw_body.len() > MAX_AI_OPERATIONS_BYTES {
        return Err(ApiError::bad_request(
            "보드 기록은 UTF-8 기준 2 MiB 이내여야 해요. 긴 로그는 근거 링크로 기록하세요.",
        ));
    }
    let val: Value = serde_json::from_slice(raw_body)
        .map_err(|_| ApiError::bad_request("보드 기록을 JSON으로 읽을 수 없어요."))?;
    let obj = val
        .as_object()
        .ok_or_else(|| ApiError::bad_request("저장 요청 형식이 올바르지 않아요."))?;
    if obj.len() != 3
        || !obj.contains_key("expectedRevision")
        || !obj.contains_key("mutationId")
        || !obj.contains_key("snapshot")
    {
        return Err(ApiError::bad_request("저장 요청 형식이 올바르지 않아요."));
    }
    let expected_revision = obj["expectedRevision"]
        .as_u64()
        .filter(|&r| r <= MAX_SAFE_INT)
        .ok_or_else(|| {
            ApiError::bad_request("저장 요청 형식이 올바르지 않아요 (expectedRevision).")
        })?;
    let mutation_id = obj["mutationId"]
        .as_str()
        .filter(|s| is_valid_uuid(s))
        .ok_or_else(|| ApiError::bad_request("저장 요청 형식이 올바르지 않아요 (mutationId)."))?
        .to_string();
    let snap = obj["snapshot"]
        .as_object()
        .ok_or_else(|| ApiError::bad_request("저장 요청 형식이 올바르지 않아요 (snapshot)."))?;
    validate_ai_snapshot(snap, now_ms)?;
    Ok(ParsedAiOperationsSave {
        expected_revision,
        mutation_id,
        snapshot: Value::Object(snap.clone()),
    })
}

fn validate_ai_snapshot(snap: &Map<String, Value>, now_ms: i64) -> Result<(), ApiError> {
    if snap
        .keys()
        .any(|k| !matches!(k.as_str(), "meta" | "items" | "sources" | "importedActivity"))
    {
        return Err(ApiError::bad_request("보드 기록 형식이 올바르지 않아요."));
    }
    let meta = snap
        .get("meta")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (meta)."))?;
    let title = meta.get("title").and_then(Value::as_str).unwrap_or("");
    if title.trim().is_empty() || title.chars().count() > 240 {
        return Err(ApiError::bad_request(
            "보드 기록 형식이 올바르지 않아요 (meta.title).",
        ));
    }
    let snap_at = meta
        .get("snapshotAt")
        .and_then(Value::as_str)
        .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (meta.snapshotAt)."))?;
    check_ai_instant(snap_at, true, now_ms, "기준 스냅샷")?;
    let main_sha = meta.get("mainSha").and_then(Value::as_str).unwrap_or("");
    if !main_sha.is_empty() && !is_sha40(main_sha) {
        return Err(ApiError::bad_request(
            "보드 기록 형식이 올바르지 않아요 (meta.mainSha).",
        ));
    }
    let commit_url = meta
        .get("mainCommitUrl")
        .and_then(Value::as_str)
        .unwrap_or("");
    if !commit_url.is_empty()
        && (!safe_https_url(commit_url, 4_000)
            || main_sha.is_empty()
            || !is_toonstudio_commit_url(commit_url, main_sha))
    {
        return Err(ApiError::bad_request(
            "기준 main SHA와 ToonStudio 커밋 링크가 일치해야 해요.",
        ));
    }
    let deadline = meta.get("deadline").and_then(Value::as_str).unwrap_or("");
    if !deadline.is_empty() && !is_valid_calendar_date(deadline) {
        return Err(ApiError::bad_request(
            "보드 기록 형식이 올바르지 않아요 (meta.deadline).",
        ));
    }
    let notice_url = meta.get("noticeUrl").and_then(Value::as_str).unwrap_or("");
    if !notice_url.is_empty() && !safe_https_url(notice_url, 4_000) {
        return Err(ApiError::bad_request(
            "보드 기록 형식이 올바르지 않아요 (meta.noticeUrl).",
        ));
    }
    let caveats = meta
        .get("caveats")
        .and_then(Value::as_array)
        .filter(|c| c.len() <= 80)
        .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (meta.caveats)."))?;
    if caveats
        .iter()
        .any(|c| !c.as_str().is_some_and(|s| s.chars().count() <= 8_000))
    {
        return Err(ApiError::bad_request(
            "보드 기록 형식이 올바르지 않아요 (meta.caveats).",
        ));
    }

    let sources_arr = snap
        .get("sources")
        .and_then(Value::as_array)
        .filter(|s| s.len() <= 500)
        .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (sources)."))?;
    let mut source_urls: HashMap<&str, &str> = HashMap::new();
    for src in sources_arr {
        let s = src
            .as_object()
            .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (sources)."))?;
        let sid = s
            .get("id")
            .and_then(Value::as_str)
            .filter(|v| is_valid_ai_id(v))
            .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (sources.id)."))?;
        let stitle = s.get("title").and_then(Value::as_str).unwrap_or("");
        let surl = s.get("url").and_then(Value::as_str).unwrap_or("");
        if stitle.trim().is_empty()
            || stitle.chars().count() > 240
            || !safe_https_url(surl, 4_000)
            || !check_str_enum(s, "kind", AI_SOURCE_KINDS)
        {
            return Err(ApiError::bad_request(
                "보드 기록 형식이 올바르지 않아요 (sources).",
            ));
        }
        check_ai_instant(
            s.get("observedAt").and_then(Value::as_str).unwrap_or(""),
            true,
            now_ms,
            "근거",
        )?;
        if source_urls.insert(sid, surl).is_some() {
            return Err(ApiError::bad_request("근거에 중복 식별자가 있어요."));
        }
    }

    if let Some(imported) = snap.get("importedActivity") {
        let arr = imported
            .as_array()
            .filter(|a| a.len() <= 100)
            .ok_or_else(|| {
                ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (importedActivity).")
            })?;
        let mut act_ids = HashSet::new();
        for entry in arr {
            let e = entry.as_object().ok_or_else(|| {
                ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (importedActivity).")
            })?;
            let eid = e
                .get("id")
                .and_then(Value::as_str)
                .filter(|v| is_valid_ai_id(v))
                .ok_or_else(|| {
                    ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (importedActivity.id).")
                })?;
            if !act_ids.insert(eid) {
                return Err(ApiError::bad_request("가져온 이력에 중복 식별자가 있어요."));
            }
            check_ai_instant(
                e.get("at").and_then(Value::as_str).unwrap_or(""),
                false,
                now_ms,
                "가져온 이력",
            )?;
        }
    }

    let items_arr = snap
        .get("items")
        .and_then(Value::as_array)
        .filter(|i| i.len() <= 500)
        .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (items)."))?;
    let mut item_ids = HashSet::new();
    for item in items_arr {
        validate_ai_item(item, &source_urls, &mut item_ids, now_ms)?;
    }
    Ok(())
}

fn validate_ai_item<'a>(
    item: &'a Value,
    source_urls: &HashMap<&str, &'a str>,
    item_ids: &mut HashSet<&'a str>,
    now_ms: i64,
) -> Result<(), ApiError> {
    let it = item
        .as_object()
        .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (items)."))?;
    let iid = it
        .get("id")
        .and_then(Value::as_str)
        .filter(|v| is_valid_ai_id(v))
        .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (items.id)."))?;
    if !item_ids.insert(iid) {
        return Err(ApiError::bad_request("항목에 중복 식별자가 있어요."));
    }
    if !check_str_enum(it, "type", AI_ITEM_TYPES)
        || !check_str_enum(it, "provider", AI_PROVIDERS)
        || !check_str_enum(it, "status", AI_STATUSES)
        || !check_str_enum(it, "priority", AI_PRIORITIES)
        || !check_str_enum(it, "assurance", AI_ASSURANCES)
        || !it
            .get("title")
            .and_then(Value::as_str)
            .is_some_and(|t| !t.trim().is_empty() && t.chars().count() <= 240)
        || !it.get("approvalRequired").is_some_and(Value::is_boolean)
    {
        return Err(ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (items)."));
    }
    let fields = it
        .get("fields")
        .and_then(Value::as_array)
        .filter(|f| f.len() <= 60)
        .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (items.fields)."))?;
    let mut fkeys = HashSet::new();
    let mut extra_url: Option<&str> = None;
    for f in fields {
        let fo = f
            .as_object()
            .ok_or_else(|| ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (items.fields)."))?;
        let fk = fo
            .get("key")
            .and_then(Value::as_str)
            .filter(|v| is_valid_ai_id(v))
            .ok_or_else(|| {
                ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (items.fields.key).")
            })?;
        if !fkeys.insert(fk) {
            return Err(ApiError::bad_request("상세 필드에 중복 식별자가 있어요."));
        }
        if fk == "userEvidenceUrl" {
            extra_url = fo.get("value").and_then(Value::as_str).filter(|s| !s.is_empty());
        }
    }
    if let Some(u) = extra_url {
        if !safe_https_url(u, 4_000) {
            return Err(ApiError::bad_request(
                "추가 증빙 링크는 로그인 정보가 없는 HTTPS URL이어야 해요.",
            ));
        }
    }
    let src_ids = it
        .get("sourceIds")
        .and_then(Value::as_array)
        .filter(|s| s.len() <= 60)
        .ok_or_else(|| {
            ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (items.sourceIds).")
        })?;
    let mut seen_src = HashSet::new();
    let mut ev_urls: Vec<&str> = Vec::new();
    for sid_val in src_ids {
        let sid = sid_val.as_str().ok_or_else(|| {
            ApiError::bad_request("보드 기록 형식이 올바르지 않아요 (items.sourceIds).")
        })?;
        if !seen_src.insert(sid) {
            return Err(ApiError::bad_request("항목의 근거에 중복 식별자가 있어요."));
        }
        let Some(&u) = source_urls.get(sid) else {
            return Err(ApiError::bad_request("등록되지 않은 출처 ID가 있어요."));
        };
        ev_urls.push(u);
    }
    if let Some(u) = extra_url {
        ev_urls.push(u);
    }
    let verified_at = it.get("verifiedAt").and_then(Value::as_str).unwrap_or("");
    check_ai_instant(verified_at, true, now_ms, "항목")?;
    let approval_required = it["approvalRequired"].as_bool().unwrap_or(false);
    let status = it["status"].as_str().unwrap_or("");
    if approval_required && status != "승인 대기" {
        return Err(ApiError::bad_request(
            "운영 변경 승인 항목은 승인 대기로 유지해야 해요.",
        ));
    }
    if matches!(status, "검증 완료" | "main 반영 완료") {
        let vnote = it
            .get("verificationNote")
            .and_then(Value::as_str)
            .unwrap_or("");
        if verified_at.is_empty() || vnote.trim().is_empty() {
            return Err(ApiError::bad_request(
                "완료 상태에는 실제 검증 시각과 검증 결과가 필요해요.",
            ));
        }
        if ev_urls.is_empty() {
            return Err(ApiError::bad_request("완료 상태에는 검증 증빙 링크가 필요해요."));
        }
        if status == "main 반영 완료" {
            let item_sha = it.get("mainSha").and_then(Value::as_str).unwrap_or("");
            if !is_sha40(item_sha)
                || !ev_urls.iter().any(|u| is_toonstudio_commit_url(u, item_sha))
            {
                return Err(ApiError::bad_request(
                    "main 반영 완료에는 전체 SHA와 정확히 일치하는 ToonStudio 커밋 증빙이 필요해요.",
                ));
            }
        }
    }
    Ok(())
}

pub(super) fn validate_ai_operations_prior(
    next_snapshot: &Value,
    prior_snapshot: Option<&Value>,
) -> Result<(), ApiError> {
    let Some(prior_items) = prior_snapshot
        .and_then(|s| s.get("items"))
        .and_then(Value::as_array)
    else {
        return Ok(());
    };
    let next_map: HashMap<&str, &Value> = next_snapshot
        .get("items")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|i| i.get("id").and_then(Value::as_str).map(|id| (id, i)))
                .collect()
        })
        .unwrap_or_default();
    for item in prior_items {
        let Some(id) = item.get("id").and_then(Value::as_str) else {
            continue;
        };
        let replacement = next_map.get(id).copied();
        if item.get("approvalRequired").and_then(Value::as_bool) == Some(true)
            && replacement
                .is_none_or(|r| r.get("approvalRequired").and_then(Value::as_bool) != Some(true))
        {
            return Err(ApiError::bad_request(
                "기존 운영 변경 항목의 승인 제한을 해제하거나 삭제할 수 없어요.",
            ));
        }
        if let Some(rep) = replacement {
            if item.get("type") != rep.get("type") {
                return Err(ApiError::bad_request("기존 항목의 종류는 변경할 수 없어요."));
            }
        }
    }
    Ok(())
}
