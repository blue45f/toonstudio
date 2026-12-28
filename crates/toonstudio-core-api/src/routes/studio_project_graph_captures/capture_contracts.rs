#![forbid(unsafe_code)]
//! 검수 캡처 계약 파서·원고 버전 검증기·원장 불변식 검사.

use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use crate::crypto::parse_iso8601_ms;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError};

use super::ledger_guard::{
    MAX_ATTESTED_CAPTURES, MAX_PREPARED_CAPTURES, MAX_SOURCE_SNAPSHOT_BYTES,
};
use super::{
    canonical_sha256, check_exact_keys, err_code, is_sha256_hex, is_studio_entity_id,
    resolve_work_access, ActorInfo, CaptureSubject, PageRasterRecord,
    StudioProjectGraphCapturesLedger,
};

const ADMISSION_ENV: &str = "STUDIO_WORK_ASSET_ADMISSION";
const ADMISSION_TOKEN: &str = "enable-immutable-readonly-work-assets-v1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct PreparedCaptureRecord {
    pub intent_key: String,
    pub actor_user_id: String,
    pub capture_input: Value,
    pub intent: Value,
    pub status: String, // "pending" | "cancelled" | "completed"
    pub pages: BTreeMap<usize, PageRasterRecord>,
    pub subject: Option<CaptureSubject>,
    pub completed_pages: Vec<(usize, String)>,
    #[serde(default)]
    pub seq: u64,
}

pub(super) struct WorkSourceInfo {
    pub owner_id: String,
    pub revision: u64,
    pub doc: Value,
    pub can_manage: bool,
    pub active_members: HashSet<String>,
}

pub(super) fn validate_ledger(data: &StudioProjectGraphCapturesLedger) -> bool {
    data.prepared_captures.len() <= MAX_PREPARED_CAPTURES
        && data.attested_captures.len() <= MAX_ATTESTED_CAPTURES
        && data.prepared_captures.values().all(|c| {
            matches!(c.status.as_str(), "pending" | "cancelled" | "completed")
                && !c.intent_key.is_empty()
        })
        && data.attested_captures.iter().all(|(rid, c)| {
            rid == &c.subject.review_id
                && c.source_snapshot_ref.is_object()
                && is_sha256_hex(&c.source_snapshot_sha256)
                && c.source_snapshot_byte_length > 0
                && c.source_snapshot_byte_length <= MAX_SOURCE_SNAPSHOT_BYTES
                && !c.page_rasters.is_empty()
                && c.page_rasters
                    .iter()
                    .enumerate()
                    .all(|(i, p)| p.ordinal == i && is_sha256_hex(&p.sha256) && p.byte_length > 0)
        })
}

pub(super) fn assert_admission_enabled() -> Result<(), ApiError> {
    if std::env::var(ADMISSION_ENV).ok().as_deref() == Some(ADMISSION_TOKEN) {
        Ok(())
    } else {
        Err(err_code(
            403,
            "studio_work_asset_admission_disabled",
            "불변 원고 에셋 반입이 비활성화되어 있어요.",
        ))
    }
}

pub(super) fn is_valid_ordinal_str(raw: &str) -> Option<usize> {
    if raw == "0" {
        return Some(0);
    }
    let b = raw.as_bytes();
    if b.is_empty()
        || b.len() > 5
        || !(b'1'..=b'9').contains(&b[0])
        || !b.iter().all(u8::is_ascii_digit)
    {
        return None;
    }
    raw.parse().ok()
}

pub(super) fn parse_capture_base(
    obj: &Map<String, Value>,
    allow_intent_fields: bool,
) -> Result<Value, ApiError> {
    let allowed: &[&str] = if allow_intent_fields {
        &[
            "intentId",
            "workId",
            "sourceServerRevision",
            "sourceContentDigest",
            "pageCount",
            "title",
            "deviceId",
            "createdAt",
            "reviewerIds",
            "sourceRevision",
            "writeContext",
            "projectId",
            "artifactId",
            "expectedHeadRevisionId",
            "expectedHeadRootGraphHash",
            "sourceRevisionScope",
        ]
    } else {
        &[
            "intentId",
            "workId",
            "sourceServerRevision",
            "sourceContentDigest",
            "pageCount",
            "title",
            "deviceId",
            "createdAt",
            "reviewerIds",
            "sourceRevision",
            "writeContext",
        ]
    };
    for k in obj.keys() {
        if !allowed.contains(&k.as_str()) {
            return Err(ApiError::bad_request("허용되지 않은 캡처 필드가 포함됐어요."));
        }
    }
    let req_id = |k: &str| -> Result<String, ApiError> {
        let s = obj.get(k).and_then(Value::as_str).unwrap_or("");
        if !is_studio_entity_id(s) {
            return Err(ApiError::bad_request(&format!("{k} 형식이 올바르지 않아요.")));
        }
        Ok(s.to_string())
    };
    let intent_id = req_id("intentId")?;
    let work_id = req_id("workId")?;
    let rev = obj
        .get("sourceServerRevision")
        .and_then(Value::as_u64)
        .filter(|&v| (1..=2_147_483_647).contains(&v))
        .ok_or_else(|| ApiError::bad_request("sourceServerRevision이 올바르지 않아요."))?;
    let digest = obj
        .get("sourceContentDigest")
        .and_then(Value::as_str)
        .filter(|s| is_sha256_hex(s))
        .ok_or_else(|| ApiError::bad_request("sourceContentDigest가 올바르지 않아요."))?;
    let page_count = obj
        .get("pageCount")
        .and_then(Value::as_u64)
        .filter(|&v| (1..=100_000).contains(&v))
        .ok_or_else(|| ApiError::bad_request("pageCount가 올바르지 않아요."))?;
    let title = obj
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.chars().count() <= 240)
        .ok_or_else(|| ApiError::bad_request("title이 올바르지 않아요."))?;
    let device_id = req_id("deviceId")?;
    let created_at = obj
        .get("createdAt")
        .and_then(Value::as_str)
        .filter(|s| parse_iso8601_ms(s).is_some())
        .ok_or_else(|| ApiError::bad_request("createdAt은 ISO-8601 시각이어야 해요."))?;

    let mut out = Map::new();
    out.insert("intentId".into(), json!(intent_id));
    out.insert("workId".into(), json!(work_id));
    out.insert("sourceServerRevision".into(), json!(rev));
    out.insert("sourceContentDigest".into(), json!(digest));
    out.insert("pageCount".into(), json!(page_count));
    out.insert("title".into(), json!(title));
    out.insert("deviceId".into(), json!(device_id));
    out.insert("createdAt".into(), json!(created_at));

    if let Some(rids) = obj.get("reviewerIds") {
        let arr = rids
            .as_array()
            .filter(|a| (1..=64).contains(&a.len()))
            .ok_or_else(|| ApiError::bad_request("reviewerIds 형식이 올바르지 않아요."))?;
        let mut seen = HashSet::new();
        let mut parsed = Vec::with_capacity(arr.len());
        for item in arr {
            let s = item
                .as_str()
                .filter(|s| is_studio_entity_id(s))
                .ok_or_else(|| ApiError::bad_request("reviewerIds 항목이 올바르지 않아요."))?;
            if !seen.insert(s) {
                return Err(ApiError::bad_request("reviewerIds에 중복이 있어요."));
            }
            parsed.push(json!(s));
        }
        out.insert("reviewerIds".into(), Value::Array(parsed));
    }
    if let Some(sr) = obj.get("sourceRevision") {
        let sr_obj = sr
            .as_object()
            .ok_or_else(|| ApiError::bad_request("sourceRevision 형식이 올바르지 않아요."))?;
        check_exact_keys(sr_obj, &["artifactId", "revisionId", "rootGraphHash"])?;
        let aid = sr_obj.get("artifactId").and_then(Value::as_str).unwrap_or("");
        let rid = sr_obj.get("revisionId").and_then(Value::as_str).unwrap_or("");
        let rgh = sr_obj.get("rootGraphHash").and_then(Value::as_str).unwrap_or("");
        if !is_studio_entity_id(aid) || !is_studio_entity_id(rid) || !is_sha256_hex(rgh) {
            return Err(ApiError::bad_request("sourceRevision 값이 올바르지 않아요."));
        }
        out.insert(
            "sourceRevision".into(),
            json!({ "artifactId": aid, "revisionId": rid, "rootGraphHash": rgh }),
        );
    }
    if let Some(wc) = obj.get("writeContext") {
        if crate::pg_rw::studio_project_graph::capture_scoped_write::parse_write_context(wc)
            .is_none()
        {
            return Err(ApiError::bad_request("writeContext 형식이 올바르지 않아요."));
        }
        out.insert("writeContext".into(), wc.clone());
    }
    Ok(Value::Object(out))
}

pub(super) fn parse_intent(val: Option<&Value>) -> Result<Value, ApiError> {
    let obj = val
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("intent는 JSON 객체여야 해요."))?;
    let mut base = parse_capture_base(obj, true)?;
    let out = base.as_object_mut().expect("object");
    let pid = obj.get("projectId").and_then(Value::as_str).unwrap_or("");
    let aid = obj.get("artifactId").and_then(Value::as_str).unwrap_or("");
    let head = obj
        .get("expectedHeadRevisionId")
        .and_then(Value::as_str)
        .unwrap_or("");
    let head_hash = obj
        .get("expectedHeadRootGraphHash")
        .and_then(Value::as_str)
        .unwrap_or("");
    if !is_studio_entity_id(pid)
        || !is_studio_entity_id(aid)
        || !is_studio_entity_id(head)
        || !is_sha256_hex(head_hash)
    {
        return Err(ApiError::bad_request(
            "intent 식별자 또는 해시 형식이 올바르지 않아요.",
        ));
    }
    out.insert("projectId".into(), json!(pid));
    out.insert("artifactId".into(), json!(aid));
    out.insert("expectedHeadRevisionId".into(), json!(head));
    out.insert("expectedHeadRootGraphHash".into(), json!(head_hash));
    if let Some(scope) = obj.get("sourceRevisionScope") {
        if scope.get("projectId").and_then(Value::as_str) != Some(pid) {
            return Err(ApiError::bad_request(
                "sourceRevisionScope projectId가 일치하지 않아요.",
            ));
        }
        out.insert("sourceRevisionScope".into(), scope.clone());
    }
    let has_sr = out.contains_key("sourceRevision");
    let has_scope = out.contains_key("sourceRevisionScope");
    if has_sr != has_scope
        || (has_sr
            && out["sourceRevision"]["rootGraphHash"].as_str()
                != out["sourceContentDigest"].as_str())
    {
        return Err(ApiError::bad_request(
            "sourceRevision과 저장 원고 해시가 일치해야 해요.",
        ));
    }
    Ok(base)
}

pub(super) fn intent_key_for(actor_id: &str, work_id: &str, intent_id: &str) -> String {
    canonical_sha256(&json!({
        "actorUserId": actor_id,
        "workId": work_id,
        "intentId": intent_id,
    }))
}

pub(super) fn load_and_verify_work_source(
    state: &CoreState,
    actor: &ActorInfo,
    work_id: &str,
    expected_rev: u64,
    expected_digest: &str,
    expected_pages: usize,
    require_version_match: bool,
) -> Result<WorkSourceInfo, ApiError> {
    let access = resolve_work_access(state, actor, work_id)?.ok_or_else(|| {
        err_code(
            404,
            "preview-source-unavailable",
            "작품 원고를 찾을 수 없어요.",
        )
    })?;
    // writeContext가 전달되더라도 edit 권한 없이는 캡처를 거부한다.
    if !access.edit {
        return Err(err_code(
            403,
            "preview-access-denied",
            "원고 편집 권한이 필요해요.",
        ));
    }
    let guard = state
        .creator_studio
        .inner
        .read()
        .map_err(|_| database_unavailable_503("creator_studio"))?;
    let work = guard.works.get(work_id).ok_or_else(|| {
        err_code(
            404,
            "preview-source-unavailable",
            "작품 원고를 찾을 수 없어요.",
        )
    })?;
    if require_version_match {
        let pages_len = work
            .content
            .get("pagesList")
            .and_then(Value::as_array)
            .map(Vec::len);
        if work.current_revision != expected_rev
            || canonical_sha256(&work.content) != expected_digest
            || pages_len != Some(expected_pages)
        {
            return Err(err_code(
                409,
                "preview-source-version-mismatch",
                "저장 원고 버전 또는 내용 해시가 일치하지 않아요.",
            ));
        }
    }
    let mut active_members = HashSet::new();
    active_members.insert(work.author_id.clone());
    if let Some(list) = guard.team_members.get(work_id) {
        for m in list {
            if matches!(m.status.as_str(), "accepted" | "active") {
                active_members.insert(m.user_id.clone());
            }
        }
    }
    Ok(WorkSourceInfo {
        owner_id: work.author_id.clone(),
        revision: work.current_revision,
        doc: work.content.clone(),
        can_manage: access.manage,
        active_members,
    })
}
