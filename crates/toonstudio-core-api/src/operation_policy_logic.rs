//! `operation-policy` 정본 계산·검증·해시 로직 (`packages/contracts/src/operation-policy.ts` 100% 계약 일치).

use serde_json::{json, Value};

use crate::crypto::{parse_iso8601_ms, sha256_hex};

pub fn runtime_license_fingerprint() -> Option<String> {
    let val = std::env::var("TOONSTUDIO_LICENSE_FINGERPRINT").ok()?;
    let trimmed = val.trim();
    if is_sha256_fingerprint(trimmed) {
        Some(trimmed.to_string())
    } else {
        None
    }
}

pub fn is_sha256_fingerprint(value: &str) -> bool {
    let Some(hex) = value.strip_prefix("sha256:") else {
        return false;
    };
    hex.len() == 64 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn is_hex64(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

pub fn canonical_json_value(value: &Value) -> Value {
    match value {
        Value::Array(arr) => Value::Array(arr.iter().map(canonical_json_value).collect()),
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut out = serde_json::Map::with_capacity(map.len());
            for k in keys {
                out.insert(k.clone(), canonical_json_value(&map[k]));
            }
            Value::Object(out)
        }
        other => other.clone(),
    }
}

pub fn policy_digest(value: &Value) -> String {
    let canonical = canonical_json_value(value);
    let text = serde_json::to_string(&canonical).unwrap_or_else(|_| "null".into());
    sha256_hex(text.as_bytes())
}

fn default_mode_profile(notice: &str) -> Value {
    json!({
        "limits": {
            "ownedWorkspaces": 2,
            "projectsPerWorkspace": 5,
            "membersPerWorkspace": 10
        },
        "features": {
            "team-workspace": true,
            "licensed-assets": false,
            "ai-shading": false
        },
        "notice": notice
    })
}

fn pending_review() -> Value {
    json!({
        "state": "pending",
        "approvedModes": [],
        "subjectDigest": "",
        "evidenceRef": "",
        "validUntil": null
    })
}

pub fn initial_operation_policy() -> Value {
    json!({
        "schemaVersion": 1,
        "mode": "free",
        "profiles": {
            "free": default_mode_profile("현재 무료 운영 중이에요. 공통 이용 한도와 작품별 권한이 적용돼요."),
            "paid": default_mode_profile("유료 운영 정책이 적용돼요. 별도 동의 없이 요금이 청구되지 않으며 결제는 아직 제공하지 않아요."),
        },
        "releaseReview": pending_review(),
        "featureReviews": {
            "licensed-assets": pending_review(),
            "ai-shading": pending_review()
        }
    })
}

pub fn license_review_allows(
    review: &Value,
    mode: &str,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> bool {
    let Some(fp) = fingerprint.filter(|v| is_sha256_fingerprint(v)) else {
        return false;
    };
    if review.get("state").and_then(Value::as_str) != Some("approved") {
        return false;
    }
    let has_mode = review
        .get("approvedModes")
        .and_then(Value::as_array)
        .map(|arr| arr.iter().any(|item| item.as_str() == Some(mode)))
        .unwrap_or(false);
    let subject_ok = review.get("subjectDigest").and_then(Value::as_str) == Some(fp);
    let evidence_ok = review
        .get("evidenceRef")
        .and_then(Value::as_str)
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    if !has_mode || !subject_ok || !evidence_ok {
        return false;
    }
    let now_i64 = i64::try_from(now_ms).unwrap_or(i64::MAX);
    match review.get("validUntil") {
        None | Some(Value::Null) => true,
        Some(Value::String(s)) => parse_iso8601_ms(s).is_some_and(|exp| exp > now_i64),
        _ => false,
    }
}

pub fn operation_transition_blockers(
    draft: &Value,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Vec<String> {
    if draft.get("mode").and_then(Value::as_str) == Some("paid")
        && !license_review_allows(&draft["releaseReview"], "paid", fingerprint, now_ms)
    {
        return vec!["현재 배포물과 일치하는 유료 운영 라이선스 검토 근거가 필요해요.".into()];
    }
    Vec::new()
}
pub fn resolve_operation_policy(
    record: &crate::storage_domain_types::OperationPolicyStateRecord,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Value {
    let mode = record
        .draft
        .get("mode")
        .and_then(Value::as_str)
        .unwrap_or("free");
    let profile = &record.draft["profiles"][mode];
    let blockers = operation_transition_blockers(&record.draft, fingerprint, now_ms);
    let feat_entry = |key: &str| -> Value {
        let enabled_in_cfg = profile["features"][key].as_bool().unwrap_or(false);
        if !enabled_in_cfg {
            return json!({ "enabled": false, "reason": "운영 설정에서 비활성화되어 있어요." });
        }
        if key != "team-workspace" {
            if !license_review_allows(
                &record.draft["featureReviews"][key],
                mode,
                fingerprint,
                now_ms,
            ) {
                return json!({ "enabled": false, "reason": "이 운영 모드의 라이선스 검토가 필요해요." });
            }
            return json!({ "enabled": false, "reason": "제공자·권한 경로의 연동 검증이 아직 완료되지 않았어요." });
        }
        if let Some(reason) = blockers.first() {
            json!({ "enabled": false, "reason": reason })
        } else {
            json!({ "enabled": true, "reason": Value::Null })
        }
    };
    json!({
        "mode": mode,
        "revision": record.revision,
        "limits": profile["limits"],
        "features": {
            "team-workspace": feat_entry("team-workspace"),
            "licensed-assets": feat_entry("licensed-assets"),
            "ai-shading": feat_entry("ai-shading"),
        },        "notice": profile["notice"],
        "billing": {
            "state": "disabled",
            "checkoutEnabled": false,
            "automaticEnrollment": false
        },
        "existingData": "preserve"
    })
}

pub fn build_operation_policy_preview(
    record: &crate::storage_domain_types::OperationPolicyStateRecord,
    draft: &Value,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Value {
    let mut changes: Vec<String> = Vec::new();
    let old_mode = record
        .draft
        .get("mode")
        .and_then(Value::as_str)
        .unwrap_or("free");
    let new_mode = draft.get("mode").and_then(Value::as_str).unwrap_or("free");
    if old_mode != new_mode {
        changes.push(format!("운영 모드: {old_mode} → {new_mode}"));
    }
    for m in ["free", "paid"] {
        if policy_digest(&record.draft["profiles"][m]) != policy_digest(&draft["profiles"][m]) {
            changes.push(format!("{m} 기능·이용 한도·안내 변경"));
        }
    }
    if policy_digest(&record.draft["releaseReview"]) != policy_digest(&draft["releaseReview"]) {
        changes.push("배포물 라이선스 검토 근거 변경".into());
    }
    if policy_digest(&record.draft["featureReviews"]) != policy_digest(&draft["featureReviews"]) {
        changes.push("기능별 라이선스 검토 근거 변경".into());
    }
    changes.push(
        "기존 회원·작품·파일은 보존돼요. 결제·자동 가입·정기 청구는 활성화되지 않아요.".into(),
    );
    let digest = policy_digest(&json!({
        "revision": record.revision,
        "draft": draft,
        "fingerprint": fingerprint,
    }));
    let blocked = operation_transition_blockers(draft, fingerprint, now_ms);
    let temp = crate::storage_domain_types::OperationPolicyStateRecord {
        revision: record.revision,
        draft: draft.clone(),
        updated_at: record.updated_at.clone(),
    };
    let effective = resolve_operation_policy(&temp, fingerprint, now_ms);
    json!({
        "expectedRevision": record.revision,
        "digest": digest,
        "blockedReasons": blocked,
        "effective": effective,
        "changes": changes,
    })
}

pub fn validate_operation_policy_draft(value: &Value) -> Result<Value, &'static str> {
    let Some(obj) = value.as_object() else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if obj.len() != 5 || obj.get("schemaVersion").and_then(Value::as_i64) != Some(1) {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let Some(mode) = obj
        .get("mode")
        .and_then(Value::as_str)
        .filter(|m| *m == "free" || *m == "paid")
    else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    let Some(profiles) = obj.get("profiles").and_then(Value::as_object) else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if profiles.len() != 2 {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let free_prof = validate_mode_profile(profiles.get("free"))?;
    let paid_prof = validate_mode_profile(profiles.get("paid"))?;
    let rel_rev = validate_license_review(obj.get("releaseReview"))?;
    let Some(feat_map) = obj.get("featureReviews").and_then(Value::as_object) else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if feat_map.len() != 2 {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let licensed_rev = validate_license_review(feat_map.get("licensed-assets"))?;
    let shading_rev = validate_license_review(feat_map.get("ai-shading"))?;
    Ok(json!({
        "schemaVersion": 1,
        "mode": mode,
        "profiles": { "free": free_prof, "paid": paid_prof },
        "releaseReview": rel_rev,
        "featureReviews": {
            "licensed-assets": licensed_rev,
            "ai-shading": shading_rev,
        }
    }))
}

fn validate_mode_profile(value: Option<&Value>) -> Result<Value, &'static str> {
    let Some(obj) = value.and_then(Value::as_object) else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if obj.len() != 3 {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let Some(lim) = obj.get("limits").and_then(Value::as_object) else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if lim.len() != 3 {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let owned = lim
        .get("ownedWorkspaces")
        .and_then(Value::as_i64)
        .filter(|v| (1..=100).contains(v));
    let projects = lim
        .get("projectsPerWorkspace")
        .and_then(Value::as_i64)
        .filter(|v| (1..=1000).contains(v));
    let members = lim
        .get("membersPerWorkspace")
        .and_then(Value::as_i64)
        .filter(|v| (1..=1000).contains(v));
    let (Some(owned), Some(projects), Some(members)) = (owned, projects, members) else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    let Some(feats) = obj.get("features").and_then(Value::as_object) else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if feats.len() != 3 {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let tw = feats.get("team-workspace").and_then(Value::as_bool);
    let la = feats.get("licensed-assets").and_then(Value::as_bool);
    let ai = feats.get("ai-shading").and_then(Value::as_bool);
    let (Some(tw), Some(la), Some(ai)) = (tw, la, ai) else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    let notice = obj
        .get("notice")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if notice.is_empty() || notice.chars().count() > 500 {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    Ok(json!({
        "limits": {
            "ownedWorkspaces": owned,
            "projectsPerWorkspace": projects,
            "membersPerWorkspace": members
        },
        "features": {
            "team-workspace": tw,
            "licensed-assets": la,
            "ai-shading": ai
        },
        "notice": notice
    }))
}

fn validate_license_review(value: Option<&Value>) -> Result<Value, &'static str> {
    let Some(obj) = value.and_then(Value::as_object) else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if obj.len() != 5 {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let Some(state) = obj
        .get("state")
        .and_then(Value::as_str)
        .filter(|s| matches!(*s, "pending" | "approved" | "blocked"))
    else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    let Some(modes_arr) = obj.get("approvedModes").and_then(Value::as_array) else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if modes_arr.len() > 2 {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let mut approved_modes: Vec<String> = Vec::with_capacity(modes_arr.len());
    for item in modes_arr {
        let Some(m) = item.as_str().filter(|m| *m == "free" || *m == "paid") else {
            return Err("운영 정책의 형식과 한도를 확인해주세요.");
        };
        if approved_modes.iter().any(|existing| existing == m) {
            return Err("운영 정책의 형식과 한도를 확인해주세요.");
        }
        approved_modes.push(m.to_string());
    }
    let Some(digest) = obj.get("subjectDigest").and_then(Value::as_str) else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if digest.chars().count() > 71 || (!digest.is_empty() && !is_sha256_fingerprint(digest)) {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let Some(evidence) = obj
        .get("evidenceRef")
        .and_then(Value::as_str)
        .map(str::trim)
    else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if evidence.chars().count() > 512 {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let valid_until = match obj.get("validUntil") {
        Some(Value::Null) => Value::Null,
        Some(Value::String(ts)) if parse_iso8601_ms(ts).is_some() => Value::String(ts.clone()),
        _ => return Err("운영 정책의 형식과 한도를 확인해주세요."),
    };
    if state == "approved"
        && (approved_modes.is_empty() || digest.is_empty() || evidence.is_empty())
    {
        return Err("승인에는 운영 모드·배포물 digest·검토 근거가 필요해요.");
    }
    Ok(json!({
        "state": state,
        "approvedModes": approved_modes,
        "subjectDigest": digest,
        "evidenceRef": evidence,
        "validUntil": valid_until,
    }))
}

pub fn parse_preview_request(body: &Value) -> Result<(i64, Value), &'static str> {
    let Some(obj) = body.as_object() else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    if obj.len() != 2 {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    }
    let Some(rev) = obj
        .get("expectedRevision")
        .and_then(Value::as_i64)
        .filter(|r| (0..=2_147_483_646).contains(r))
    else {
        return Err("운영 정책의 형식과 한도를 확인해주세요.");
    };
    let draft = validate_operation_policy_draft(obj.get("draft").unwrap_or(&Value::Null))?;
    Ok((rev, draft))
}

pub fn parse_apply_request(
    body: &Value,
) -> Result<(i64, Value, String, String, String, String), &'static str> {
    let Some(obj) = body.as_object() else {
        return Err("미리보기와 변경 사유를 확인해주세요.");
    };
    if obj.len() != 5 {
        return Err("미리보기와 변경 사유를 확인해주세요.");
    }
    let Some(rev) = obj
        .get("expectedRevision")
        .and_then(Value::as_i64)
        .filter(|r| (0..=2_147_483_646).contains(r))
    else {
        return Err("미리보기와 변경 사유를 확인해주세요.");
    };
    let draft = validate_operation_policy_draft(obj.get("draft").unwrap_or(&Value::Null))
        .map_err(|_| "미리보기와 변경 사유를 확인해주세요.")?;
    let Some(mutation_id) = obj
        .get("mutationId")
        .and_then(Value::as_str)
        .filter(|s| crate::routes::me_validation::is_valid_uuid(s))
    else {
        return Err("미리보기와 변경 사유를 확인해주세요.");
    };
    let Some(preview_digest) = obj
        .get("previewDigest")
        .and_then(Value::as_str)
        .filter(|s| is_hex64(s))
    else {
        return Err("미리보기와 변경 사유를 확인해주세요.");
    };
    let reason = obj
        .get("reason")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    let char_len = reason.chars().count();
    if !(5..=500).contains(&char_len) {
        return Err("미리보기와 변경 사유를 확인해주세요.");
    }
    let req_digest = policy_digest(&json!({
        "expectedRevision": rev,
        "draft": draft,
        "mutationId": mutation_id,
        "previewDigest": preview_digest,
        "reason": reason,
    }));
    Ok((
        rev,
        draft,
        mutation_id.to_string(),
        preview_digest.to_string(),
        reason.to_string(),
        req_digest,
    ))
}
