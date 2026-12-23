#![forbid(unsafe_code)]
//! 창작자 경력 상대방 확인 소스 검증·활성 판정·응답 투영 도우미.

use serde_json::{json, Value};

use crate::crypto::format_iso8601_utc;
use crate::http_types::HttpRequest;
use crate::routes::domain_users::Profiles;
use crate::routes::CoreState;
use crate::security_middleware::ApiError;

use super::model::{
    bad_input, canonical_digest, display_name_of, is_blocked_between, member_key,
    require_active_account, CareerContent, ConfirmationRecord, HiringWorkspace,
};

pub struct ResolvedSource {
    pub career_id: String,
    pub version_id: String,
    pub team_id: String,
    pub target_account_id: String,
    pub snapshot: CareerContent,
    pub source_digest: String,
    pub version_revision: u32,
    pub requester_membership_revision: u32,
    pub target_membership_revision: u32,
    pub target_name: String,
}

pub fn check_allowed_query_keys(req: &HttpRequest, allowed: &[&str]) -> Result<(), ApiError> {
    for (k, vals) in &req.query {
        if !allowed.contains(&k.as_str()) || vals.len() > 1 {
            return Err(bad_input());
        }
    }
    Ok(())
}

pub fn is_valid_collab_cursor(raw: &str) -> bool {
    if raw.len() > 400 {
        return false;
    }
    let Some((left, right)) = raw.split_once(':') else {
        return false;
    };
    !left.is_empty()
        && !right.is_empty()
        && !right.contains(':')
        && left
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        && right
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub fn resolve_source(
    state: &CoreState,
    ws: &HiringWorkspace,
    actor: &str,
    career_id: &str,
    version_id: &str,
    team_id: &str,
    target_id: &str,
) -> Result<ResolvedSource, ApiError> {
    if actor == target_id {
        return Err(ApiError::forbidden("자신에게 확인을 요청할 수 없어요."));
    }
    // 팀 밖의 임의 계정 ID 존재 여부를 노출하지 않도록 팀·활성 멤버십을 먼저 확인한다.
    let own_mem = ws
        .team_members
        .get(&member_key(team_id, actor))
        .filter(|m| m.status == "active");
    let target_mem = ws
        .team_members
        .get(&member_key(team_id, target_id))
        .filter(|m| m.status == "active");
    let profiles = state.domain_profiles([actor, target_id], false)?;
    if own_mem.is_none()
        || target_mem.is_none()
        || !profiles.get(target_id).is_some_and(|p| p.active)
    {
        return Err(ApiError::forbidden(
            "현재 같은 팀에 참여 중인 구성원만 선택할 수 있어요.",
        ));
    }
    require_active_account(state, actor)?;
    require_active_account(state, target_id)?;
    if is_blocked_between(state, ws, actor, target_id)? {
        return Err(ApiError::forbidden(
            "차단된 관계에는 확인을 요청하거나 수락할 수 없어요.",
        ));
    }
    let career = ws
        .careers
        .get(career_id)
        .filter(|c| {
            c.user_id == actor && matches!(c.rights.as_str(), "owned" | "authorized")
        })
        .ok_or_else(|| {
            ApiError::conflict(
                "career_confirmation_source_invalid",
                "공유 권리가 있는 내 현재 경력을 선택해 주세요.",
                None,
            )
        })?;
    let version = ws
        .career_versions
        .get(version_id)
        .filter(|v| v.career_id == career_id && v.revision == career.revision)
        .ok_or_else(|| {
            ApiError::conflict(
                "career_confirmation_version_changed",
                "경력이 변경되었어요. 현재 버전을 다시 확인해 주세요.",
                None,
            )
        })?;
    let snap_val = serde_json::to_value(&version.content).map_err(|_| bad_input())?;
    Ok(ResolvedSource {
        career_id: career_id.to_string(),
        version_id: version_id.to_string(),
        team_id: team_id.to_string(),
        target_account_id: target_id.to_string(),
        snapshot: version.content.clone(),
        source_digest: canonical_digest(&snap_val),
        version_revision: career.revision,
        requester_membership_revision: own_mem.map_or(0, |m| m.invite_revision),
        target_membership_revision: target_mem.map_or(0, |m| m.invite_revision),
        target_name: display_name_of(&profiles, target_id),
    })
}

pub fn is_confirmation_live(
    state: &CoreState,
    ws: &HiringWorkspace,
    c: &ConfirmationRecord,
    profiles: &Profiles,
) -> Result<bool, ApiError> {
    if c.snapshot.is_none() || c.redacted_at_ms.is_some() {
        return Ok(false);
    }
    let career_ok = ws.careers.get(&c.career_id).is_some_and(|car| {
        car.user_id == c.requester_id
            && car.revision == c.version_revision
            && car.current_version_id == c.version_id
            && matches!(car.rights.as_str(), "owned" | "authorized")
    });
    if !career_ok
        || !profiles.get(&c.requester_id).is_some_and(|p| p.active)
        || !profiles.get(&c.target_id).is_some_and(|p| p.active)
    {
        return Ok(false);
    }
    let req_mem = ws
        .team_members
        .get(&member_key(&c.team_id, &c.requester_id))
        .is_some_and(|m| {
            m.status == "active" && m.invite_revision == c.requester_membership_revision
        });
    let tgt_mem = ws
        .team_members
        .get(&member_key(&c.team_id, &c.target_id))
        .is_some_and(|m| m.status == "active" && m.invite_revision == c.target_membership_revision);
    if !req_mem || !tgt_mem {
        return Ok(false);
    }
    Ok(!is_blocked_between(state, ws, &c.requester_id, &c.target_id)?)
}

pub fn project_request(
    c: &ConfirmationRecord,
    actor: &str,
    live: bool,
    counterpart_name: Option<&str>,
    now_ms: u64,
) -> Value {
    let usable = live && c.redaction_reason.is_none();
    let eff_state = if matches!(c.state.as_str(), "requested" | "confirmed") {
        if !usable {
            "revoked"
        } else if c.expires_at_ms <= now_ms {
            "expired"
        } else {
            c.state.as_str()
        }
    } else {
        c.state.as_str()
    };
    let unavailable_reason = if let Some(r) = c.redaction_reason.as_deref() {
        Some(r)
    } else if !usable {
        Some("unavailable")
    } else if eff_state == "expired" {
        Some("expired")
    } else {
        None
    };
    let snapshot_json = if usable {
        c.snapshot
            .as_ref()
            .and_then(|s| serde_json::to_value(s).ok())
            .unwrap_or(Value::Null)
    } else {
        Value::Null
    };
    json!({
        "id": c.id,
        "state": eff_state,
        "revision": c.revision,
        "careerId": c.career_id,
        "versionId": c.version_id,
        "versionRevision": c.version_revision,
        "direction": if c.requester_id == actor { "sent" } else { "received" },
        "counterpartName": counterpart_name.filter(|s| !s.is_empty()).unwrap_or("이용할 수 없는 계정"),
        "snapshot": snapshot_json,
        "sourceDigest": c.source_digest,
        "createdAt": format_iso8601_utc(c.created_at_ms),
        "expiresAt": format_iso8601_utc(c.expires_at_ms),
        "confirmedAt": c.confirmed_at_ms.map(format_iso8601_utc),
        "unavailableReason": unavailable_reason,
        "canRespond": eff_state == "requested" && actor == c.target_id,
        "canRevoke": matches!(eff_state, "requested" | "confirmed"),
    })
}
