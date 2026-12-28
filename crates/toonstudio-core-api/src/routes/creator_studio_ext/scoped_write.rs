#![forbid(unsafe_code)]
//! `StudioScopedWriteController` 2개 엔드포인트 (`GET`/`POST /api/creator/works/:id/scoped-write`).

use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::Mutex;

use super::super::domain_store::run_ledger;
use super::super::CoreState;
use super::ledger::{CreatorStudioExtLedger, StoredScopedWritePolicy, StoredScopedWriteReceipt};
use super::{
    is_scoped_work_id, load_work_access, parse_json_body, private_no_store_json,
    require_auth_forbidden, WorkAccess,
};
use crate::crypto::{format_iso8601_utc, parse_iso8601_ms, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn project_scoped_policy(
    work_id: &str,
    actor_id: &str,
    access: WorkAccess,
    policy: &StoredScopedWritePolicy,
    now_ms: u64,
) -> Value {
    let requires_reconcile = policy
        .grants
        .iter()
        .any(|g| g.get("actorUserId").and_then(Value::as_str) == Some(actor_id));
    let active_grants: Vec<Value> = policy
        .grants
        .iter()
        .filter(|g| {
            if g.get("actorUserId").and_then(Value::as_str) != Some(actor_id)
                || !g.get("revokedAt").is_none_or(Value::is_null)
            {
                return false;
            }
            let starts_ok = g
                .get("startsAt")
                .and_then(Value::as_str)
                .and_then(parse_iso8601_ms)
                .is_some_and(|s| s <= now_ms as i64);
            let ends_ok = match g.get("endsAt") {
                None | Some(Value::Null) => true,
                Some(Value::String(s)) => parse_iso8601_ms(s).is_some_and(|e| e > now_ms as i64),
                _ => false,
            };
            starts_ok && ends_ok
        })
        .cloned()
        .collect();
    let selected_tids: HashSet<String> = active_grants
        .iter()
        .flat_map(|g| {
            g.get("targetIds")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|v| v.as_str().map(str::to_string))
        })
        .collect();
    let visible_targets: Vec<Value> = if access.manage_members {
        policy.targets.clone()
    } else {
        policy
            .targets
            .iter()
            .filter(|t| {
                t.pointer("/definition/id")
                    .and_then(Value::as_str)
                    .is_some_and(|id| selected_tids.contains(id))
            })
            .cloned()
            .collect()
    };
    let visible_tids: HashSet<&str> = visible_targets
        .iter()
        .filter_map(|t| t.pointer("/definition/id").and_then(Value::as_str))
        .collect();
    let owned_entities: Vec<Value> = policy
        .ownership
        .iter()
        .filter(|(_, tid)| visible_tids.contains(tid.as_str()))
        .filter_map(|(k, tid)| {
            let (kind, id) = k.split_once(':')?;
            Some(json!({ "kind": kind, "id": id, "targetId": tid }))
        })
        .collect();
    let mut out = json!({
        "version": 1,
        "workId": work_id,
        "policyVersion": policy.policy_version,
        "canManage": access.manage_members,
        "fullEdit": access.edit,
        "scopedWrite": !active_grants.is_empty(),
        "scopedWriteReady": true,
        "requiresScopedSaveReconciliation": requires_reconcile,
        "targets": visible_targets,
        "grants": if access.manage_members { policy.grants.clone() } else { active_grants },
        "ownedEntities": owned_entities,
    });
    if let (Some(rp), Some(map)) = (&policy.role_pipeline, out.as_object_mut()) {
        map.insert("rolePipeline".into(), rp.clone());
    }
    out
}

pub(super) fn read_scoped_write(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    if !is_scoped_work_id(work_id) {
        return Err(ApiError::bad_request("작품 식별자 형식이 올바르지 않아요."));
    }
    let work = load_work_access(state, work_id, Some(actor))?
        .filter(|w| w.access.view)
        .ok_or_else(|| ApiError::forbidden("이 원고에 접근할 수 없어요."))?;
    let now_ms = unix_timestamp_ms();
    let val = run_ledger(state, ledger, true, |data| {
        let policy = data
            .scoped_write_policies
            .get(work_id)
            .cloned()
            .unwrap_or_default();
        Ok(project_scoped_policy(
            work_id,
            actor,
            work.access,
            &policy,
            now_ms,
        ))
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn manage_scoped_write(
    state: &CoreState,
    ledger: &Mutex<CreatorStudioExtLedger>,
    work_id: &str,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_auth_forbidden(ctx)?;
    if !is_scoped_work_id(work_id) {
        return Err(ApiError::bad_request("작품 식별자 형식이 올바르지 않아요."));
    }
    let parsed = parse_json_body(req)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| ApiError::bad_request("제한 편집 명령 형식이 올바르지 않아요."))?;
    if obj.keys().any(|k| {
        !matches!(
            k.as_str(),
            "mutationId" | "expectedPolicyVersion" | "command"
        )
    }) {
        return Err(ApiError::bad_request(
            "허용되지 않은 필드가 포함되어 있어요.",
        ));
    }
    let mutation_id = obj
        .get("mutationId")
        .and_then(Value::as_str)
        .filter(|s| s.len() == 36 && s.chars().all(|c| c.is_ascii_hexdigit() || c == '-'))
        .ok_or_else(|| ApiError::bad_request("유효한 UUID mutationId가 필요해요."))?;
    let expected_ver = obj
        .get("expectedPolicyVersion")
        .and_then(Value::as_i64)
        .filter(|&v| (0..=i32::MAX as i64).contains(&v))
        .ok_or_else(|| ApiError::bad_request("expectedPolicyVersion을 확인해 주세요."))?;
    let cmd = obj
        .get("command")
        .and_then(Value::as_object)
        .ok_or_else(|| ApiError::bad_request("command 객체가 필요해요."))?;
    let cmd_type = cmd.get("type").and_then(Value::as_str).unwrap_or("");
    let work = load_work_access(state, work_id, Some(actor))?
        .filter(|w| w.access.view)
        .ok_or_else(|| ApiError::forbidden("이 원고에 접근할 수 없어요."))?;
    if !work.access.manage_members && cmd_type != "handoff-role-pipeline" {
        return Err(ApiError::forbidden(
            "제작 관리자만 편집 범위를 연결할 수 있어요.",
        ));
    }
    let req_hash = sha256_hex(parsed.to_string().as_bytes());
    let now_ms = unix_timestamp_ms();
    let now_iso = format_iso8601_utc(now_ms);
    let receipt_key = format!("{work_id}\x1f{mutation_id}");

    let val = run_ledger(state, ledger, false, |data| {
        if let Some(rcpt) = data.scoped_write_receipts.get(&receipt_key) {
            if rcpt.actor_user_id != actor || rcpt.request_hash != req_hash {
                return Err(ApiError::new(
                    409,
                    json!({
                        "statusCode": 409,
                        "error": "Conflict",
                        "message": "같은 저장 ID의 다른 변경을 적용할 수 없어요.",
                    }),
                ));
            }
            let cur = data
                .scoped_write_policies
                .get(work_id)
                .cloned()
                .unwrap_or_default();
            return Ok(project_scoped_policy(
                work_id,
                actor,
                work.access,
                &cur,
                now_ms,
            ));
        }
        let mut policy = data
            .scoped_write_policies
            .get(work_id)
            .cloned()
            .unwrap_or_default();
        if policy.policy_version != expected_ver {
            return Err(ApiError::conflict(
                "studio_scoped_policy_changed",
                "편집 정책이 변경됐어요. 현재 범위를 확인한 뒤 다시 적용하세요.",
                Some(json!({ "policyVersion": policy.policy_version })),
            ));
        }
        apply_scoped_command(
            &mut policy,
            cmd_type,
            cmd,
            work_id,
            actor,
            work.current_revision,
            &now_iso,
        )?;
        policy.policy_version += 1;
        let out = project_scoped_policy(work_id, actor, work.access, &policy, now_ms);
        data.scoped_write_policies
            .insert(work_id.to_string(), policy.clone());
        data.scoped_write_receipts.insert(
            receipt_key,
            StoredScopedWriteReceipt {
                actor_user_id: actor.to_string(),
                request_hash: req_hash,
                policy_version: policy.policy_version,
                created_at: now_iso,
            },
        );
        Ok(out)
    })?;
    Ok(private_no_store_json(200, &val))
}

pub(super) fn apply_scoped_command(
    policy: &mut StoredScopedWritePolicy,
    cmd_type: &str,
    cmd: &serde_json::Map<String, Value>,
    work_id: &str,
    actor: &str,
    current_revision: u64,
    now_iso: &str,
) -> Result<(), ApiError> {
    match cmd_type {
        "register-target" => {
            let target_def = cmd
                .get("target")
                .and_then(Value::as_object)
                .ok_or_else(|| ApiError::bad_request("target 정의가 필요해요."))?;
            let tid = target_def
                .get("id")
                .and_then(Value::as_str)
                .filter(|s| is_scoped_work_id(s))
                .ok_or_else(|| ApiError::bad_request("target.id를 확인해 주세요."))?;
            if policy
                .targets
                .iter()
                .any(|t| t.pointer("/definition/id").and_then(Value::as_str) == Some(tid))
            {
                return Err(ApiError::new(
                    409,
                    json!({ "statusCode": 409, "error": "Conflict", "message": "기존 범위 ID를 다시 사용할 수 없어요." }),
                ));
            }
            if target_def
                .get("source")
                .and_then(|s| s.get("workId"))
                .and_then(Value::as_str)
                != Some(work_id)
            {
                return Err(ApiError::new(
                    400,
                    json!({ "statusCode": 400, "error": "Bad Request", "code": "studio_scoped_policy", "message": "대상 작품 범위가 일치하지 않아요." }),
                ));
            }
            if let Some(ents) = target_def.get("entities").and_then(Value::as_array) {
                for e in ents {
                    if let (Some(k), Some(eid)) = (
                        e.get("kind").and_then(Value::as_str),
                        e.get("id").and_then(Value::as_str),
                    ) {
                        let key = format!("{k}:{eid}");
                        if policy.ownership.contains_key(&key) {
                            return Err(ApiError::new(
                                400,
                                json!({ "statusCode": 400, "error": "Bad Request", "code": "studio_scoped_ambiguous", "message": "이미 다른 범위에 귀속된 객체예요." }),
                            ));
                        }
                        policy.ownership.insert(key, tid.to_string());
                    }
                }
            }
            policy.targets.push(json!({
                "definition": Value::Object(target_def.clone()),
                "sourceServerRevision": current_revision.max(1),
                "captureSequence": 1,
                "createdBy": actor,
                "createdAt": now_iso,
                "revokedAt": Value::Null,
            }));
        }
        "grant" => {
            let gid = cmd
                .get("id")
                .and_then(Value::as_str)
                .filter(|s| is_scoped_work_id(s))
                .ok_or_else(|| ApiError::bad_request("배정 id를 확인해 주세요."))?;
            if policy
                .grants
                .iter()
                .any(|g| g.get("id").and_then(Value::as_str) == Some(gid))
            {
                return Err(ApiError::new(
                    409,
                    json!({ "statusCode": 409, "error": "Conflict", "message": "기존 배정 ID를 다시 사용할 수 없어요." }),
                ));
            }
            let target_ids: Vec<String> = cmd
                .get("targetIds")
                .and_then(Value::as_array)
                .filter(|a| !a.is_empty())
                .map(|a| {
                    a.iter()
                        .filter_map(|v| v.as_str().map(str::to_string))
                        .collect()
                })
                .ok_or_else(|| ApiError::bad_request("targetIds가 필요해요."))?;
            for tid in &target_ids {
                let active = policy.targets.iter().any(|t| {
                    t.pointer("/definition/id").and_then(Value::as_str) == Some(tid.as_str())
                        && t.get("revokedAt").is_none_or(Value::is_null)
                });
                if !active {
                    return Err(ApiError::new(
                        400,
                        json!({ "statusCode": 400, "error": "Bad Request", "code": "studio_scoped_policy", "message": "활성 범위에만 배정할 수 있어요." }),
                    ));
                }
            }
            let actor_uid = cmd
                .get("actorUserId")
                .or_else(|| cmd.get("assignmentId"))
                .and_then(Value::as_str)
                .filter(|s| is_scoped_work_id(s))
                .ok_or_else(|| ApiError::bad_request("배정 대상 식별자가 필요해요."))?;
            let starts_at = cmd
                .get("startsAt")
                .and_then(Value::as_str)
                .filter(|s| parse_iso8601_ms(s).is_some())
                .ok_or_else(|| ApiError::bad_request("startsAt 시각이 필요해요."))?;
            let ends_at = cmd.get("endsAt").cloned().unwrap_or(Value::Null);
            if let Some(e) = ends_at.as_str() {
                let s_ms = parse_iso8601_ms(starts_at).unwrap_or(0);
                let e_ms = parse_iso8601_ms(e)
                    .ok_or_else(|| ApiError::bad_request("endsAt 형식을 확인해 주세요."))?;
                if e_ms <= s_ms {
                    return Err(ApiError::new(
                        400,
                        json!({ "statusCode": 400, "error": "Bad Request", "code": "studio_scoped_policy", "message": "종료 시각은 시작 시각보다 뒤여야 해요." }),
                    ));
                }
            }
            policy.grants.push(json!({
                "id": gid,
                "actorUserId": actor_uid,
                "assignmentId": cmd.get("assignmentId").and_then(Value::as_str).unwrap_or(gid),
                "taskId": cmd.get("taskId").and_then(Value::as_str).unwrap_or("task-1"),
                "productionProjectId": cmd.get("productionProjectId").and_then(Value::as_str).unwrap_or("proj-1"),
                "targetIds": target_ids,
                "startsAt": starts_at,
                "endsAt": ends_at,
                "createdBy": actor,
                "createdAt": now_iso,
                "revokedAt": Value::Null,
            }));
        }
        "revoke-target" => {
            let tid = cmd
                .get("targetId")
                .and_then(Value::as_str)
                .ok_or_else(|| ApiError::bad_request("targetId가 필요해요."))?;
            let mut found = false;
            for t in &mut policy.targets {
                if t.pointer("/definition/id").and_then(Value::as_str) == Some(tid)
                    && t.get("revokedAt").is_none_or(Value::is_null)
                {
                    if let Some(obj) = t.as_object_mut() {
                        obj.insert("revokedAt".into(), json!(now_iso));
                        found = true;
                    }
                }
            }
            if !found {
                return Err(ApiError::new(
                    409,
                    json!({ "statusCode": 409, "error": "Conflict", "message": "현재 활성 범위를 선택하세요." }),
                ));
            }
        }
        "revoke-grant" => {
            let gid = cmd
                .get("grantId")
                .and_then(Value::as_str)
                .ok_or_else(|| ApiError::bad_request("grantId가 필요해요."))?;
            let mut found = false;
            for g in &mut policy.grants {
                if g.get("id").and_then(Value::as_str) == Some(gid)
                    && g.get("revokedAt").is_none_or(Value::is_null)
                {
                    if let Some(obj) = g.as_object_mut() {
                        obj.insert("revokedAt".into(), json!(now_iso));
                        found = true;
                    }
                }
            }
            if !found {
                return Err(ApiError::new(
                    409,
                    json!({ "statusCode": 409, "error": "Conflict", "message": "현재 활성 배정을 선택하세요." }),
                ));
            }
        }
        _ => {
            return Err(ApiError::new(
                400,
                json!({ "statusCode": 400, "error": "Bad Request", "code": "studio_scoped_policy", "message": "지원하지 않는 제한 편집 명령이에요." }),
            ));
        }
    }
    Ok(())
}
