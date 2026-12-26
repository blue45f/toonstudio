#![forbid(unsafe_code)]
//! 관리자 트래픽(3)·개인 작업 보드(2)·AI 운영 보드(2) 핸들러 — 7개 엔드포인트.

use std::sync::Mutex;

use serde_json::{json, Value};

use super::ai_ops_validation::{validate_ai_operations_prior, validate_ai_operations_save};
use super::guard_and_audit::{
    canonical_digest, json_private_no_store, require_admin_actor, AdminAccessTier,
};
use super::traffic_aggregation::{
    build_traffic_overview, build_traffic_pulse, normalize_range_days,
};
use super::types::{
    AdminConsoleLedger, AiOperationsAuditEntry, AiOperationsReceipt, AiOperationsSingletonState,
    CloudWorkboardAuditEntry, CloudWorkboardReceipt, OwnerCloudWorkboardState,
    MAX_AI_OPS_AUDIT_ENTRIES, MAX_AI_OPS_RECEIPTS, MAX_WORKBOARD_AUDIT_ENTRIES,
    MAX_WORKBOARD_RECEIPTS,
};
use super::web_vitals_aggregation::{build_web_vitals_report, parse_web_vitals_device_type};
use super::workboard_validation::{
    empty_cloud_workboard, validate_cloud_workboard_save, validate_cloud_workboard_update,
    CLOUD_WORKBOARD_BOARD_ID,
};
use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::domain_store::run_ledger;
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub(super) fn handle_get_traffic_overview(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let days = normalize_range_days(req.query_first("days"));
        let mut out = Value::Null;
        state.storage.with_traffic_events(&mut |events| {
            out = build_traffic_overview(events, days, unix_timestamp_ms());
        });
        Ok(out)
    })?;
    Ok(json_private_no_store(200, &body))
}

pub(super) fn handle_get_traffic_web_vitals(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let device_type = parse_web_vitals_device_type(req)?;
        let days = normalize_range_days(req.query_first("days"));
        let mut out = Value::Null;
        state.storage.with_traffic_events(&mut |events| {
            out = build_web_vitals_report(events, days, device_type, unix_timestamp_ms());
        });
        Ok(out)
    })?;
    Ok(json_private_no_store(200, &body))
}

pub(super) fn handle_get_traffic_pulse(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let _actor = require_admin_actor(state, data, ctx, AdminAccessTier::Staff)?;
        let mut out = Value::Null;
        state.storage.with_traffic_events(&mut |events| {
            out = build_traffic_pulse(events, unix_timestamp_ms());
        });
        Ok(out)
    })?;
    Ok(json_private_no_store(200, &body))
}

fn project_cloud_workboard_snapshot(owner_state: &OwnerCloudWorkboardState) -> Value {
    let mut board = if owner_state.board.is_object() {
        owner_state.board.clone()
    } else {
        empty_cloud_workboard()
    };
    let audit_items: Vec<Value> = owner_state
        .audits
        .iter()
        .rev()
        .filter(|e| e.revision <= owner_state.revision)
        .take(MAX_WORKBOARD_AUDIT_ENTRIES)
        .map(|entry| {
            json!({
                "id": entry.mutation_id,
                "at": entry.occurred_at,
                "taskId": CLOUD_WORKBOARD_BOARD_ID,
                "title": "개인 작업 보드 저장",
                "detail": format!(
                    "작업 {}개를 저장했습니다. 외부 작업은 실행하지 않았습니다.",
                    entry.task_count
                ),
            })
        })
        .collect();
    if let Some(obj) = board.as_object_mut() {
        obj.insert("audit".into(), Value::Array(audit_items));
    }
    json!({
        "board": board,
        "revision": owner_state.revision,
        "storedAt": owner_state.stored_at,
    })
}

pub(super) fn handle_get_cloud_workboard(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::CloudWorkboardAdmin)?;
        match data.cloud_workboards.get(&actor.id) {
            Some(existing) => Ok(project_cloud_workboard_snapshot(existing)),
            None => Ok(json!({
                "board": empty_cloud_workboard(),
                "revision": 0,
                "storedAt": Value::Null,
            })),
        }
    })?;
    Ok(json_private_no_store(200, &body))
}

pub(super) fn handle_save_cloud_workboard(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::CloudWorkboardAdmin)?;
        let now_ms = unix_timestamp_ms();
        let parsed = validate_cloud_workboard_save(&req.body, now_ms as i64)?;

        let mut clean_board = parsed.board;
        if let Some(obj) = clean_board.as_object_mut() {
            obj.insert("audit".into(), Value::Array(Vec::new()));
        }
        let mut digest_input = serde_json::Map::new();
        digest_input.insert("board".into(), clean_board.clone());
        digest_input.insert("expectedRevision".into(), json!(parsed.expected_revision));
        digest_input.insert("mutationId".into(), json!(parsed.mutation_id));
        if let Some(imp) = parsed.import_history {
            digest_input.insert("importHistory".into(), json!(imp));
        }
        let request_digest = canonical_digest(&Value::Object(digest_input));

        let owner_state = data
            .cloud_workboards
            .entry(actor.id.clone())
            .or_insert_with(|| OwnerCloudWorkboardState {
                board: empty_cloud_workboard(),
                revision: 0,
                stored_at: None,
                audits: Vec::new(),
                receipts: Default::default(),
            });

        if let Some(prev_receipt) = owner_state.receipts.get(&parsed.mutation_id) {
            if prev_receipt.request_digest != request_digest {
                return Err(ApiError::conflict(
                    "cloud_workboard_conflict",
                    "같은 저장 요청 ID의 내용이 달라요.",
                    None,
                ));
            }
            return Ok(project_cloud_workboard_snapshot(owner_state));
        }

        if owner_state.revision != parsed.expected_revision {
            return Err(ApiError::conflict(
                "cloud_workboard_conflict",
                "다른 기기에서 보드를 변경했어요. 최신 내용을 불러온 뒤 다시 저장해주세요.",
                Some(json!({ "currentRevision": owner_state.revision })),
            ));
        }

        if parsed.import_history != Some(true) {
            validate_cloud_workboard_update(&clean_board, &owner_state.board, now_ms as i64)?;
        }

        let before_digest = canonical_digest(&owner_state.board);
        let after_digest = canonical_digest(&clean_board);
        let next_revision = owner_state.revision.saturating_add(1);
        let now_iso = format_iso8601_utc(now_ms);

        owner_state.board = clean_board;
        owner_state.revision = next_revision;
        owner_state.stored_at = Some(now_iso.clone());
        owner_state.audits.push(CloudWorkboardAuditEntry {
            revision: next_revision,
            mutation_id: parsed.mutation_id.clone(),
            occurred_at: now_iso,
            before_digest,
            after_digest,
            task_count: parsed.task_count,
        });
        if owner_state.audits.len() > MAX_WORKBOARD_AUDIT_ENTRIES {
            let excess = owner_state.audits.len() - MAX_WORKBOARD_AUDIT_ENTRIES;
            owner_state.audits.drain(0..excess);
        }
        if !owner_state.receipts.contains_key(&parsed.mutation_id) {
            while owner_state.receipts.len() >= MAX_WORKBOARD_RECEIPTS {
                let Some(oldest_key) = owner_state
                    .receipts
                    .iter()
                    .min_by(|(ka, va), (kb, vb)| {
                        va.accepted_revision
                            .cmp(&vb.accepted_revision)
                            .then_with(|| ka.cmp(kb))
                    })
                    .map(|(k, _)| k.clone())
                else {
                    break;
                };
                owner_state.receipts.remove(&oldest_key);
            }
        }
        owner_state.receipts.insert(
            parsed.mutation_id,
            CloudWorkboardReceipt {
                request_digest,
                accepted_revision: next_revision,
            },
        );
        Ok(project_cloud_workboard_snapshot(owner_state))
    })?;
    Ok(json_private_no_store(201, &body))
}

fn project_ai_operations_view(ai: &AiOperationsSingletonState, can_edit: bool) -> Value {
    let audit: Vec<&AiOperationsAuditEntry> = ai.audits.iter().rev().take(50).collect();
    json!({
        "snapshot": ai.snapshot,
        "revision": ai.revision,
        "updatedAt": ai.updated_at,
        "canEdit": can_edit,
        "audit": audit,
    })
}

pub(super) fn handle_get_ai_operations(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, true, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AiOpsRead)?;
        Ok(project_ai_operations_view(
            &data.ai_operations,
            actor.role == "admin",
        ))
    })?;
    Ok(json_private_no_store(200, &body))
}

pub(super) fn handle_save_ai_operations(
    state: &CoreState,
    ledger: &Mutex<AdminConsoleLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let body = run_ledger(state, ledger, false, |data| {
        let actor = require_admin_actor(state, data, ctx, AdminAccessTier::AiOpsWrite)?;
        let now_ms = unix_timestamp_ms();
        let parsed = validate_ai_operations_save(&req.body, now_ms as i64)?;
        let request_digest = canonical_digest(&json!({
            "expectedRevision": parsed.expected_revision,
            "mutationId": parsed.mutation_id,
            "snapshot": parsed.snapshot,
        }));

        let receipt_key = (actor.id.clone(), parsed.mutation_id.clone());
        if let Some(prev) = data.ai_operations.receipts.get(&receipt_key) {
            if prev.request_digest != request_digest {
                return Err(ApiError::conflict(
                    "ai_operations_conflict",
                    "같은 저장 요청 ID의 내용이 달라요.",
                    None,
                ));
            }
            return Ok(project_ai_operations_view(&data.ai_operations, true));
        }

        if data.ai_operations.revision != parsed.expected_revision {
            return Err(ApiError::conflict(
                "ai_operations_revision_conflict",
                "다른 관리자가 기록을 변경했어요. 입력을 백업한 뒤 최신 저장본을 다시 읽으세요.",
                Some(json!({ "currentRevision": data.ai_operations.revision })),
            ));
        }

        validate_ai_operations_prior(&parsed.snapshot, data.ai_operations.snapshot.as_ref())?;

        let before_digest =
            canonical_digest(data.ai_operations.snapshot.as_ref().unwrap_or(&Value::Null));
        let after_digest = canonical_digest(&parsed.snapshot);
        let next_revision = data.ai_operations.revision.saturating_add(1);
        let now_iso = format_iso8601_utc(now_ms);

        data.ai_operations.snapshot = Some(parsed.snapshot);
        data.ai_operations.revision = next_revision;
        data.ai_operations.updated_at = Some(now_iso.clone());
        data.ai_operations.audits.push(AiOperationsAuditEntry {
            revision: next_revision,
            actor_user_id: actor.id.clone(),
            at: now_iso,
            before_digest,
            after_digest,
        });
        if data.ai_operations.audits.len() > MAX_AI_OPS_AUDIT_ENTRIES {
            let excess = data.ai_operations.audits.len() - MAX_AI_OPS_AUDIT_ENTRIES;
            data.ai_operations.audits.drain(0..excess);
        }
        if !data.ai_operations.receipts.contains_key(&receipt_key) {
            while data.ai_operations.receipts.len() >= MAX_AI_OPS_RECEIPTS {
                let Some(oldest_key) = data
                    .ai_operations
                    .receipts
                    .iter()
                    .min_by(|(ka, va), (kb, vb)| {
                        va.accepted_revision
                            .cmp(&vb.accepted_revision)
                            .then_with(|| ka.cmp(kb))
                    })
                    .map(|(k, _)| k.clone())
                else {
                    break;
                };
                data.ai_operations.receipts.remove(&oldest_key);
            }
        }
        data.ai_operations.receipts.insert(
            receipt_key,
            AiOperationsReceipt {
                request_digest,
                accepted_revision: next_revision,
            },
        );
        Ok(project_ai_operations_view(&data.ai_operations, true))
    })?;
    Ok(json_private_no_store(201, &body))
}
