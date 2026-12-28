#![forbid(unsafe_code)]
//! `studio-bg3d-bundle` 상태 전이, 봉인 체인 검증, 영수증, 쿼터 오류, `writeContext` 파서.

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{json, Map, Value};

use crate::pg_rw::creator::bg3d_bundle_contract::{
    exact_keys, is_scoped_identity, parse_safe_uint, ParsedBg3dManifest,
    BG3D_BUNDLE_RECEIPT_CONTRACT, BG3D_BUNDLE_STATE_CONTRACT, BG3D_CAPABILITY_V1,
    BG3D_CHAIN_INVALID_CODE, BG3D_CHAIN_TOO_LARGE_CODE, BG3D_QUOTA_CODE, BG3D_QUOTA_MSG,
    BG3D_STATE_MAX_BYTES,
};
use crate::pg_rw::PgRwError;

pub fn assert_bundle_transition(
    previous: Option<&ParsedBg3dManifest>,
    next: &ParsedBg3dManifest,
) -> Result<(), &'static str> {
    let Some(before) = previous else {
        if next.parent_revision_id.is_some() {
            return Err("처음 만드는 6패스 bundle에는 부모 revision이 없어야 해요.");
        }
        return Ok(());
    };
    if next.parent_revision_id.as_deref() != Some(before.render_revision_id.as_str())
        || next.render_revision_id == before.render_revision_id
        || next.bundle_id != before.bundle_id
        || next.page_id != before.page_id
        || next.group_id != before.group_id
        || next.anchor_element_id != before.anchor_element_id
        || next.layer_element_ids != before.layer_element_ids
    {
        return Err("6패스 재캡처의 부모·bundle·요소 ID 결박이 일치하지 않아요.");
    }
    let unchanged = before.scene.content_hash == next.scene.content_hash
        && before.layer_artifacts[5].content_hash == next.layer_artifacts[5].content_hash;
    let expected_line_rev = before
        .line_pass_revision
        .checked_add(u64::from(!unchanged))
        .ok_or("6패스 main-line revision 번호가 범위를 벗어났어요.")?;
    if next.line_pass_revision != expected_line_rev {
        return Err("6패스 main-line 원본의 revision 번호가 재캡처와 일치하지 않아요.");
    }
    Ok(())
}

fn chain_invalid(msg: &str) -> PgRwError {
    PgRwError::Conflict {
        code: Some(BG3D_CHAIN_INVALID_CODE.to_string()),
        message: msg.to_string(),
        details: None,
    }
}

pub fn chain_too_large_error() -> PgRwError {
    PgRwError::Conflict {
        code: Some(BG3D_CHAIN_TOO_LARGE_CODE.to_string()),
        message: "6패스 보존 이력 전체가 16MiB 문서 예산을 초과했어요. 부분 이력으로 저장하거나 읽지 않았어요.".to_string(),
        details: Some(json!({ "__httpStatus": 413 })),
    }
}

pub fn quota_exceeded_error(quota: &str) -> PgRwError {
    PgRwError::Conflict {
        code: Some(BG3D_QUOTA_CODE.to_string()),
        message: BG3D_QUOTA_MSG.to_string(),
        details: Some(json!({ "__httpStatus": 413, "quota": quota })),
    }
}

pub fn assert_chain_byte_count(bytes: usize) -> Result<(), PgRwError> {
    if bytes > BG3D_STATE_MAX_BYTES {
        Err(chain_too_large_error())
    } else {
        Ok(())
    }
}

pub fn build_sealed_chain(
    work_id: &str,
    bundle_id: &str,
    revisions: &[ParsedBg3dManifest],
) -> Result<(Option<String>, Value), PgRwError> {
    let mut by_id: BTreeMap<&str, &ParsedBg3dManifest> = BTreeMap::new();
    let mut child: BTreeMap<&str, &ParsedBg3dManifest> = BTreeMap::new();
    let mut roots: Vec<&ParsedBg3dManifest> = Vec::new();
    for rev in revisions {
        if rev.bundle_id != bundle_id || by_id.contains_key(rev.render_revision_id.as_str()) {
            return Err(chain_invalid(
                "6패스 이력이 요청한 bundle과 다르거나 revision이 중복돼요.",
            ));
        }
        by_id.insert(rev.render_revision_id.as_str(), rev);
        match rev.parent_revision_id.as_deref() {
            None => roots.push(rev),
            Some(pid) => {
                if child.contains_key(pid) {
                    return Err(chain_invalid(
                        "6패스 봉인 이력이 분기되어 마지막 revision을 확정할 수 없어요.",
                    ));
                }
                child.insert(pid, rev);
            }
        }
    }
    if !revisions.is_empty() && roots.len() != 1 {
        return Err(chain_invalid("6패스 이력의 시작 revision이 유일하지 않아요."));
    }
    for rev in revisions {
        if let Some(pid) = rev.parent_revision_id.as_deref() {
            if !by_id.contains_key(pid) {
                return Err(chain_invalid("6패스 이력에 부모 revision이 누락됐어요."));
            }
        }
    }
    let mut ordered: Vec<&ParsedBg3dManifest> = Vec::with_capacity(revisions.len());
    let mut visited = BTreeSet::new();
    let mut prev: Option<&ParsedBg3dManifest> = None;
    let mut curr = roots.first().copied();
    while let Some(node) = curr {
        if !visited.insert(node.render_revision_id.as_str()) {
            return Err(chain_invalid("6패스 봉인 이력이 순환해요."));
        }
        assert_bundle_transition(prev, node)
            .map_err(|_| chain_invalid("6패스 이력의 부모·장면·레이어 식별자가 일치하지 않아요."))?;
        ordered.push(node);
        prev = Some(node);
        curr = child.get(node.render_revision_id.as_str()).copied();
    }
    if ordered.len() != revisions.len() {
        return Err(chain_invalid("6패스 이력의 전체 revision을 한 경로로 읽지 못했어요."));
    }
    let tip = ordered.last().map(|r| r.render_revision_id.clone());
    let ordered_values: Vec<Value> = ordered.iter().map(|r| r.normalized.clone()).collect();
    let bundles = if ordered_values.is_empty() {
        Value::Array(vec![])
    } else {
        json!([{
            "bundleId": bundle_id,
            "activeRevisionId": tip,
            "revisions": ordered_values,
        }])
    };
    let state = json!({
        "contract": BG3D_BUNDLE_STATE_CONTRACT,
        "version": 1,
        "minimumReaderCapability": BG3D_CAPABILITY_V1,
        "minimumProjectVersion": 5,
        "bundles": bundles,
    });
    let state_len = serde_json::to_vec(&state)
        .map_err(|_| chain_invalid("이력 직렬화 실패"))?
        .len();
    assert_chain_byte_count(state_len)?;
    let result = json!({
        "version": 1,
        "workId": work_id,
        "bundleId": bundle_id,
        "sealedTipRevisionId": tip,
        "revisions": ordered_values,
    });
    let res_len = serde_json::to_vec(&result)
        .map_err(|_| chain_invalid("이력 직렬화 실패"))?
        .len();
    assert_chain_byte_count(res_len)?;
    Ok((tip, result))
}

pub fn build_bundle_receipt(
    work_id: &str,
    state: &str,
    manifest: &ParsedBg3dManifest,
    manifest_hash: &str,
    sealed_at: Option<&str>,
    uploaded_roles: Vec<&'static str>,
) -> Value {
    let receipt = if state == "sealed" {
        json!({
            "contract": BG3D_BUNDLE_RECEIPT_CONTRACT,
            "version": 1,
            "scope": "work",
            "workId": work_id,
            "state": "sealed",
            "bundleId": manifest.bundle_id,
            "renderRevisionId": manifest.render_revision_id,
            "manifestHash": manifest_hash,
        })
    } else {
        Value::Null
    };
    json!({
        "version": 1,
        "workId": work_id,
        "state": state,
        "manifest": manifest.normalized,
        "manifestHash": manifest_hash,
        "sealedAt": sealed_at,
        "receipt": receipt,
        "uploadedRoles": uploaded_roles,
    })
}

fn parse_scoped_entity_list(obj: &Map<String, Value>, key: &str) -> Result<Vec<Value>, &'static str> {
    let arr = obj
        .get(key)
        .and_then(Value::as_array)
        .filter(|a| a.len() <= 100_000)
        .ok_or("writeContext 엔티티 배열이 올바르지 않아요.")?;
    let mut seen = BTreeSet::new();
    let mut out = Vec::with_capacity(arr.len());
    for entry in arr {
        let e = entry.as_object().ok_or("엔티티 항목은 객체여야 해요.")?;
        if !exact_keys(e, &["kind", "id", "targetId"]) {
            return Err("엔티티 항목 필드가 올바르지 않아요.");
        }
        let kind = e
            .get("kind")
            .and_then(Value::as_str)
            .filter(|k| matches!(*k, "element" | "stroke" | "group" | "surface"))
            .ok_or("엔티티 kind가 올바르지 않아요.")?;
        let id = e
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| is_scoped_identity(s))
            .ok_or("엔티티 id가 올바르지 않아요.")?;
        let target_id = e
            .get("targetId")
            .and_then(Value::as_str)
            .filter(|s| is_scoped_identity(s))
            .ok_or("엔티티 targetId가 올바르지 않아요.")?;
        let dedupe = if kind == "group" {
            format!("{kind}:{id}:{target_id}")
        } else {
            format!("{kind}:{id}")
        };
        if !seen.insert(dedupe) {
            return Err("엔티티 항목이 중복됐어요.");
        }
        out.push(json!({ "kind": kind, "id": id, "targetId": target_id }));
    }
    Ok(out)
}

pub fn parse_scoped_write_context(value: &Value) -> Result<Value, &'static str> {
    let obj = value.as_object().ok_or("writeContext는 객체여야 해요.")?;
    if !exact_keys(
        obj,
        &["version", "policyVersion", "grantIds", "creations", "restorations"],
    ) {
        return Err("writeContext 필드가 올바르지 않아요.");
    }
    if parse_safe_uint(obj.get("version"), 1, 1)? != 1 {
        return Err("writeContext version이 올바르지 않아요.");
    }
    let policy_version = parse_safe_uint(obj.get("policyVersion"), 1, i32::MAX as u64)?;
    let raw_grants = obj
        .get("grantIds")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty() && a.len() <= 100_000)
        .ok_or("grantIds가 올바르지 않아요.")?;
    let mut grant_set = BTreeSet::new();
    let mut grant_ids = Vec::with_capacity(raw_grants.len());
    for g in raw_grants {
        let s = g
            .as_str()
            .filter(|id| is_scoped_identity(id))
            .ok_or("grantId 형식이 올바르지 않아요.")?;
        if !grant_set.insert(s) {
            return Err("grantIds에 중복이 있어요.");
        }
        grant_ids.push(json!(s));
    }
    let creations = parse_scoped_entity_list(obj, "creations")?;
    let restorations = parse_scoped_entity_list(obj, "restorations")?;
    Ok(json!({
        "version": 1,
        "policyVersion": policy_version,
        "grantIds": grant_ids,
        "creations": creations,
        "restorations": restorations,
    }))
}
