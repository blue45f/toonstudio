#![forbid(unsafe_code)]
//! 승인 검수 납품 수신자 바인딩·원본 재검증·무압축 ZIP 다운로드 조립.

use std::sync::Mutex;

use serde_json::{json, Map, Value};

use crate::crypto::{sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::operation_policy_logic::runtime_license_fingerprint;
use crate::routes::admin_production_changes::capture_storage::CaptureStorageBackend;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use super::ledger_guard::{
    load_attested_source_snapshot, prune_delivery_events, work_scoped_key,
};
use super::review_deliveries::{
    check_replay, op_key, page_path, parse_action_body, private_json, DeliveryEventRecord,
    ReviewDeliveryRecord, MAX_PAGES, MAX_SOURCE_BYTES,
};
use super::review_delivery_zip::{
    assert_review_delivery_material_rights, build_review_delivery_zip, ZipEntry,
};
use super::{
    apply_private_share_headers, canonical_json_string, canonical_sha256,
    compute_work_manager_digest, err_code, now_iso, parse_capture_subject, resolve_actor,
    resolve_live_review_approval, with_ledger, CaptureSubject, PageRasterRecord,
    StudioProjectGraphCapturesLedger,
};

pub(super) struct RecipientBinding {
    pub user_id: String,
    pub display_name: String,
    pub digest: String,
    pub can_receive_source: bool,
}

pub(super) fn resolve_operation_mode(state: &CoreState, actor_id: &str) -> Result<String, ApiError> {
    let fp = runtime_license_fingerprint();
    match state
        .storage
        .get_operation_policy_public(actor_id, fp.as_deref(), unix_timestamp_ms())
    {
        Ok(val) => {
            let mode = val
                .get("mode")
                .and_then(Value::as_str)
                .filter(|m| matches!(*m, "free" | "paid"))
                .unwrap_or("free");
            Ok(mode.to_string())
        }
        Err(_) if state.storage.find_user_by_id(actor_id).is_none() => Ok("free".into()),
        Err(_) => Err(err_code(
            503,
            "studio_review_delivery_unavailable",
            "운영 정책을 확인할 수 없어요.",
        )),
    }
}

pub(super) fn resolve_recipient_binding(
    state: &CoreState,
    work_id: &str,
    user_id: &str,
) -> Result<Option<RecipientBinding>, ApiError> {
    let guard = state
        .creator_studio
        .inner
        .read()
        .map_err(|_| database_unavailable_503("creator_studio"))?;
    let Some(work) = guard.works.get(work_id) else {
        return Ok(None);
    };
    let (active, session_version, display_name) =
        if let Some(u) = state.storage.find_user_by_id(user_id) {
            let name = u
                .name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(user_id)
                .to_string();
            (u.status == "active", u.session_version.max(1), name)
        } else {
            (true, 1, user_id.to_string())
        };
    if !active {
        return Ok(None);
    }
    if work.author_id == user_id {
        let digest = canonical_sha256(&json!({
            "workId": work_id,
            "userId": user_id,
            "owner": true,
            "sessionVersion": session_version,
        }));
        let owner_name = if display_name == user_id {
            "Owner".to_string()
        } else {
            display_name
        };
        return Ok(Some(RecipientBinding {
            user_id: user_id.to_string(),
            display_name: owner_name,
            digest,
            can_receive_source: true,
        }));
    }
    let Some(member) = guard.team_members.get(work_id).and_then(|list| {
        list.iter()
            .find(|m| m.user_id == user_id && matches!(m.status.as_str(), "accepted" | "active"))
    }) else {
        return Ok(None);
    };
    let can_edit = matches!(member.role.as_str(), "owner" | "admin" | "editor");
    let digest = canonical_sha256(&json!({
        "workId": work_id,
        "userId": user_id,
        "sessionVersion": session_version,
        "role": member.role,
        "status": member.status,
        "invitedAt": member.invited_at,
    }));
    Ok(Some(RecipientBinding {
        user_id: user_id.to_string(),
        display_name,
        digest,
        can_receive_source: can_edit,
    }))
}

pub(super) fn job_view_json(
    state: &CoreState,
    actor_id: &str,
    rec: &ReviewDeliveryRecord,
) -> Result<Value, ApiError> {
    let is_manager = compute_work_manager_digest(state, actor_id, &rec.work_id).is_some();
    let is_recipient = actor_id == rec.recipient_user_id;
    let binding = if is_recipient {
        resolve_recipient_binding(state, &rec.work_id, actor_id)?
    } else {
        None
    };
    let current_recipient = is_recipient
        && binding
            .as_ref()
            .is_some_and(|b| b.digest == rec.recipient_binding_hash);
    if !is_manager && !is_recipient {
        return Err(err_code(
            403,
            "studio_review_delivery_forbidden",
            "이 납품 항목에 접근할 권한이 없어요.",
        ));
    }
    let recipient_name = state
        .storage
        .find_user_by_id(&rec.recipient_user_id)
        .and_then(|u| u.name)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| rec.recipient_user_id.clone());
    let active = rec.state != "cancelled";
    let can_issue = is_manager && rec.state == "prepared";
    let can_download = active
        && (is_manager
            || (current_recipient
                && matches!(rec.state.as_str(), "issued" | "delivered" | "accepted")));
    let can_accept = current_recipient && rec.state == "delivered";
    let can_cancel =
        is_manager && matches!(rec.state.as_str(), "prepared" | "issued" | "delivered");
    Ok(json!({
        "contract": "studio-review-delivery-job-v1",
        "id": rec.id,
        "workId": rec.work_id,
        "subject": rec.source["subject"],
        "title": rec.manifest["title"],
        "sourceDigest": rec.source_hash,
        "profile": rec.profile,
        "profileDigest": rec.profile_hash,
        "rights": rec.rights,
        "manifest": rec.manifest,
        "manifestDigest": rec.manifest_hash,
        "recipient": { "userId": rec.recipient_user_id, "displayName": recipient_name },
        "state": rec.state,
        "version": rec.version,
        "createdBy": rec.created_by,
        "createdAt": rec.created_at,
        "issuedAt": rec.issued_at,
        "deliveredAt": rec.delivered_at,
        "acceptedAt": rec.accepted_at,
        "cancelledAt": rec.cancelled_at,
        "archiveSha256": rec.archive_sha256,
        "archiveByteLength": rec.archive_byte_length,
        "currentRecipientBinding": current_recipient,
        "canIssue": can_issue,
        "canDownload": can_download,
        "canAccept": can_accept,
        "canCancel": can_cancel,
    }))
}

pub(super) fn verify_approved_source_and_rights(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    actor_id: &str,
    subject: &CaptureSubject,
    include_editable_source: bool,
) -> Result<(String, String, Vec<PageRasterRecord>, Value), ApiError> {
    let cap = with_ledger(state, ledger, true, |data| {
        data.attested_captures
            .get(&subject.review_id)
            .filter(|c| &c.subject == subject)
            .cloned()
            .ok_or_else(|| {
                err_code(
                    409,
                    "studio_review_delivery_approval_required",
                    "검증된 검수 캡처를 찾을 수 없어요.",
                )
            })
    })?;
    let live = resolve_live_review_approval(state, subject, actor_id)?;
    let (decided_by, decided_at) = match live {
        Some(r) if r.status == "approved" => match (r.decided_by, r.decided_at) {
            (Some(by), Some(at)) => (by, at),
            _ => {
                return Err(err_code(
                    409,
                    "studio_review_delivery_approval_required",
                    "승인 완료된 검수만 납품할 수 있어요.",
                ));
            }
        },
        _ => {
            return Err(err_code(
                409,
                "studio_review_delivery_approval_required",
                "승인 완료된 검수만 납품할 수 있어요.",
            ));
        }
    };
    if cap.page_rasters.is_empty() || cap.page_rasters.len() > MAX_PAGES {
        return Err(err_code(
            409,
            "studio_review_delivery_approval_required",
            "납품 페이지 수가 허용 범위를 벗어났어요.",
        ));
    }

    let snapshot = load_attested_source_snapshot(state, &cap).map_err(|_| {
        err_code(
            503,
            "studio_review_delivery_unavailable",
            "승인 원고 스냅샷을 불러오지 못했어요.",
        )
    })?;
    assert_review_delivery_material_rights(&snapshot, include_editable_source)?;

    let guard = state
        .creator_studio
        .inner
        .read()
        .map_err(|_| database_unavailable_503("creator_studio"))?;
    let work_matches = guard.works.get(&subject.work_id).is_some_and(|w| {
        w.current_revision == cap.source_server_revision
            && canonical_sha256(&w.content) == subject.root_graph_hash
    });
    if !work_matches {
        return Err(err_code(
            409,
            "studio_review_delivery_source_changed",
            "승인 이후 원고가 변경되어 납품을 진행할 수 없어요.",
        ));
    }

    let approval_digest = canonical_sha256(&json!({
        "subject": subject.to_json(),
        "decidedBy": decided_by,
        "decidedAt": decided_at,
    }));
    Ok((approval_digest, decided_at, cap.page_rasters, snapshot))
}

pub(super) fn verify_delivery_source_still_current(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    actor_id: &str,
    row: &ReviewDeliveryRecord,
) -> Result<(Vec<PageRasterRecord>, Value), ApiError> {
    let subject = parse_capture_subject(row.source.get("subject")).map_err(|_| {
        err_code(
            409,
            "studio_review_delivery_source_changed",
            "납품 원본 형식이 올바르지 않아요.",
        )
    })?;
    let include_editable =
        row.profile.get("includeEditableSource").and_then(Value::as_bool) == Some(true);
    let (approval_digest, decided_at, rasters, snapshot) =
        verify_approved_source_and_rights(state, ledger, actor_id, &subject, include_editable)?;
    if row.source["approvalDigest"].as_str() != Some(approval_digest.as_str())
        || row.source["decidedAt"].as_str() != Some(decided_at.as_str())
        || canonical_sha256(&row.source) != row.source_hash
    {
        return Err(err_code(
            409,
            "studio_review_delivery_source_changed",
            "승인 원본이 변경됐어요.",
        ));
    }
    let pages_now: Vec<Value> = rasters
        .iter()
        .map(|r| {
            json!({
                "ordinal": r.ordinal,
                "sha256": r.sha256,
                "byteLength": r.byte_length,
                "mediaType": r.media_type,
                "width": r.width,
                "height": r.height,
            })
        })
        .collect();
    if canonical_json_string(&Value::Array(pages_now))
        != canonical_json_string(&row.source["pages"])
    {
        return Err(err_code(
            409,
            "studio_review_delivery_source_changed",
            "승인 페이지 목록이 변경됐어요.",
        ));
    }
    if include_editable {
        let rec_binding = resolve_recipient_binding(state, &row.work_id, &row.recipient_user_id)?;
        if !rec_binding
            .as_ref()
            .is_some_and(|b| b.can_receive_source && b.digest == row.recipient_binding_hash)
        {
            return Err(err_code(
                409,
                "studio_review_delivery_editor_required",
                "수신자의 편집 권한이 변경됐어요.",
            ));
        }
    }
    Ok((rasters, snapshot))
}

pub(super) fn download_delivery(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
    delivery_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let (op_id, expected_ver, digest, canon) = parse_action_body(req, false)?;
    let is_manager = compute_work_manager_digest(state, &actor.id, work_id).is_some();
    let binding = resolve_recipient_binding(state, work_id, &actor.id)?;
    if !is_manager && binding.is_none() {
        return Err(err_code(
            403,
            "studio_review_delivery_forbidden",
            "납품 다운로드 권한이 없어요.",
        ));
    }
    let req_hash = canonical_sha256(&canon);
    let dkey = work_scoped_key(work_id, delivery_id);
    let event_key = op_key(work_id, &actor.id, &op_id);

    let (row, current_recipient, replayed) = with_ledger(state, ledger, true, |data| {
        let r = data
            .review_deliveries
            .get(&dkey)
            .filter(|r| r.work_id == work_id && r.id == delivery_id)
            .cloned()
            .ok_or_else(|| {
                err_code(
                    404,
                    "studio_review_delivery_not_found",
                    "납품 작업을 찾을 수 없어요.",
                )
            })?;
        let cur_rec = actor.id == r.recipient_user_id
            && binding
                .as_ref()
                .is_some_and(|b| b.digest == r.recipient_binding_hash);
        if !is_manager && !cur_rec {
            return Err(err_code(
                403,
                "studio_review_delivery_forbidden",
                "납품 다운로드 권한이 없어요.",
            ));
        }
        let rep = check_replay(data, &event_key, &dkey, &req_hash)?;
        Ok((r, cur_rec, rep))
    })?;
    if !replayed {
        if row.version != expected_ver
            || row.manifest_hash != digest
            || row.state == "cancelled"
            || (!is_manager
                && !(current_recipient
                    && matches!(row.state.as_str(), "issued" | "delivered" | "accepted")))
        {
            return Err(err_code(
                409,
                "studio_review_delivery_conflict",
                "다운로드할 수 없는 납품 상태예요.",
            ));
        }
    } else if row.state == "cancelled"
        || (!is_manager && !matches!(row.state.as_str(), "issued" | "delivered" | "accepted"))
    {
        return Err(err_code(
            409,
            "studio_review_delivery_conflict",
            "다운로드할 수 없는 납품 상태예요.",
        ));
    }

    let (rasters, snapshot) = verify_delivery_source_still_current(state, ledger, &actor.id, &row)?;
    let storage = CaptureStorageBackend::from_env().ok_or_else(|| {
        err_code(
            503,
            "studio_review_delivery_unavailable",
            "납품 저장소를 사용할 수 없어요.",
        )
    })?;

    let mut page_blobs: Vec<Vec<u8>> = Vec::with_capacity(rasters.len());
    let mut total_bytes = 0usize;
    for r in &rasters {
        let bytes = storage
            .fetch_signed_object(
                state,
                &r.object_ref,
                &r.media_type,
                r.byte_length,
                &r.sha256,
                MAX_SOURCE_BYTES,
            )
            .map_err(|_| {
                err_code(
                    503,
                    "studio_review_delivery_unavailable",
                    "승인 페이지 이미지를 읽지 못했어요.",
                )
            })?;
        total_bytes = total_bytes.saturating_add(bytes.len());
        if total_bytes > MAX_SOURCE_BYTES {
            return Err(err_code(
                503,
                "studio_review_delivery_unavailable",
                "납품 크기 한도를 초과했어요.",
            ));
        }
        page_blobs.push(bytes);
    }

    let include_editable = row.manifest.get("editableSource").is_some();
    let editable_bytes: Option<Vec<u8>> = if include_editable {
        let raw = canonical_json_string(&snapshot).into_bytes();
        let expected_sha = row.manifest["editableSource"]["sha256"]
            .as_str()
            .unwrap_or("");
        if sha256_hex(&raw) != expected_sha
            || total_bytes.saturating_add(raw.len()) > MAX_SOURCE_BYTES
        {
            return Err(err_code(
                503,
                "studio_review_delivery_unavailable",
                "편집 원본 해시가 일치하지 않아요.",
            ));
        }
        Some(raw)
    } else {
        None
    };

    let manifest_bytes = format!("{}\n", canonical_json_string(&row.manifest)).into_bytes();
    let readme_bytes: &[u8] = if editable_bytes.is_some() {
        "승인 당시의 서버 원고를 source/manuscript.toonstudio-work.json에 담았습니다. 외부 소재는 원본 작품에서 참조합니다. 원고와 PNG의 SHA-256은 manifest.json에서 확인할 수 있습니다.\n".as_bytes()
    } else {
        b"ToonStudio approved review delivery\nOriginal approved review image bytes with SHA-256 checksums.\nThis receipt is not publication, editable source, DRM, or legal certification.\n"
    };

    let mut entries: Vec<ZipEntry<'_>> = Vec::with_capacity(3 + rasters.len());
    entries.push(ZipEntry {
        path: "manifest.json".into(),
        bytes: &manifest_bytes,
    });
    if let Some(ref eb) = editable_bytes {
        entries.push(ZipEntry {
            path: "source/manuscript.toonstudio-work.json".into(),
            bytes: eb,
        });
    }
    entries.push(ZipEntry {
        path: "README.txt".into(),
        bytes: readme_bytes,
    });
    for (idx, r) in rasters.iter().enumerate() {
        entries.push(ZipEntry {
            path: page_path(r.ordinal, &r.media_type),
            bytes: &page_blobs[idx],
        });
    }

    let archive = build_review_delivery_zip(&entries)?;
    let now = now_iso();
    with_ledger(state, ledger, false, |data| {
        let is_manager_now = compute_work_manager_digest(state, &actor.id, work_id).is_some();
        let binding_now = resolve_recipient_binding(state, work_id, &actor.id)?;
        let (rec_uid, rec_hash, slot_state, slot_archive) = {
            let slot = data
                .review_deliveries
                .get(&dkey)
                .filter(|r| r.work_id == work_id && r.id == delivery_id)
                .ok_or_else(|| {
                    err_code(
                        404,
                        "studio_review_delivery_not_found",
                        "납품 작업을 찾을 수 없어요.",
                    )
                })?;
            (
                slot.recipient_user_id.clone(),
                slot.recipient_binding_hash.clone(),
                slot.state.clone(),
                (slot.archive_sha256.clone(), slot.archive_byte_length),
            )
        };
        let current_recipient_now = actor.id == rec_uid
            && binding_now.as_ref().is_some_and(|b| b.digest == rec_hash);
        if !is_manager_now && !current_recipient_now {
            return Err(err_code(
                403,
                "studio_review_delivery_forbidden",
                "납품 다운로드 권한이 없어요.",
            ));
        }
        if include_editable
            && !is_manager_now
            && !binding_now.as_ref().is_some_and(|b| b.can_receive_source)
        {
            return Err(err_code(
                403,
                "studio_review_delivery_forbidden",
                "편집 원본 다운로드 권한이 변경됐어요.",
            ));
        }
        if slot_state == "cancelled"
            || (!is_manager_now && !matches!(slot_state.as_str(), "issued" | "delivered" | "accepted"))
        {
            return Err(err_code(
                409,
                "studio_review_delivery_conflict",
                "납품 상태가 변경됐어요.",
            ));
        }
        if check_replay(data, &event_key, &dkey, &req_hash)? {
            if let (Some(prev_sha), Some(prev_len)) = slot_archive {
                if prev_sha != archive.sha256 || prev_len != archive.bytes.len() {
                    return Err(err_code(
                        409,
                        "studio_review_delivery_archive_changed",
                        "생성된 납품 아카이브 해시가 기존 기록과 달라요.",
                    ));
                }
            }
            return Ok(());
        }
        let slot = data.review_deliveries.get_mut(&dkey).expect("present");
        if slot.version != expected_ver || slot.manifest_hash != digest {
            return Err(err_code(
                409,
                "studio_review_delivery_conflict",
                "납품 상태가 변경됐어요.",
            ));
        }
        if slot.archive_sha256.is_none() {
            slot.archive_sha256 = Some(archive.sha256.clone());
            slot.archive_byte_length = Some(archive.bytes.len());
            slot.updated_at = now.clone();
        } else if slot.archive_sha256.as_deref() != Some(archive.sha256.as_str())
            || slot.archive_byte_length != Some(archive.bytes.len())
        {
            return Err(err_code(
                409,
                "studio_review_delivery_archive_changed",
                "생성된 납품 아카이브 해시가 기존 기록과 달라요.",
            ));
        }
        if current_recipient_now && slot.state == "issued" {
            slot.state = "delivered".into();
            slot.version += 1;
            slot.delivered_at = Some(now.clone());
            slot.updated_at = now.clone();
        }
        prune_delivery_events(data);
        let ev_seq = data.alloc_seq();
        data.review_delivery_events.insert(
            event_key,
            DeliveryEventRecord {
                delivery_id: delivery_id.to_string(),
                delivery_key: dkey,
                request_hash: req_hash,
                action: "download".into(),
                created_at: now,
                seq: ev_seq,
            },
        );
        data.revision = data.revision.saturating_add(1);
        Ok(())
    })?;

    let mut res = HttpResponse::text(200, "application/zip", archive.bytes);
    apply_private_share_headers(&mut res);
    res.set_header(
        "Content-Disposition",
        &format!("attachment; filename=\"toonstudio-approved-delivery-{delivery_id}.zip\""),
    );
    Ok(res)
}

pub(super) fn list_deliveries(
    state: &CoreState,
    ledger: &Mutex<StudioProjectGraphCapturesLedger>,
    req: &HttpRequest,
    ctx: &RequestContext,
    work_id: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = resolve_actor(state, ctx)?;
    let editable_source = req.query_first("editableSource") == Some("1");
    let is_manager = compute_work_manager_digest(state, &actor.id, work_id).is_some();

    let rows: Vec<ReviewDeliveryRecord> = with_ledger(state, ledger, true, |data| {
        let mut matched: Vec<ReviewDeliveryRecord> = data
            .review_deliveries
            .values()
            .filter(|r| {
                r.work_id == work_id
                    && (is_manager || r.recipient_user_id == actor.id)
                    && (editable_source || r.profile.get("includeEditableSource").is_none())
            })
            .cloned()
            .collect();
        matched.sort_by(|a, b| b.created_at.cmp(&a.created_at).then_with(|| a.id.cmp(&b.id)));
        matched.truncate(100);
        Ok(matched)
    })?;

    if !is_manager && rows.is_empty() {
        return Err(err_code(
            403,
            "studio_review_delivery_forbidden",
            "납품 목록을 볼 권한이 없어요.",
        ));
    }

    let mut recipients = Vec::new();
    if is_manager {
        let candidate_ids: Vec<String> = {
            let guard = state
                .creator_studio
                .inner
                .read()
                .map_err(|_| database_unavailable_503("creator_studio"))?;
            let mut ids = Vec::new();
            if let Some(work) = guard.works.get(work_id) {
                ids.push(work.author_id.clone());
                if let Some(members) = guard.team_members.get(work_id) {
                    for m in members {
                        if matches!(m.status.as_str(), "accepted" | "active")
                            && !ids.contains(&m.user_id)
                        {
                            ids.push(m.user_id.clone());
                        }
                    }
                }
            }
            ids.sort();
            ids
        };
        if candidate_ids.len() > 1_000 {
            return Err(err_code(
                409,
                "studio_review_delivery_recipient_limit",
                "수신 대상자 한도를 초과했어요.",
            ));
        }
        for cid in candidate_ids {
            if cid == actor.id {
                continue;
            }
            if let Some(b) = resolve_recipient_binding(state, work_id, &cid)? {
                let mut rec_obj = Map::new();
                rec_obj.insert("userId".into(), json!(b.user_id));
                rec_obj.insert("displayName".into(), json!(b.display_name));
                if editable_source {
                    rec_obj.insert("canReceiveSource".into(), json!(b.can_receive_source));
                }
                recipients.push(Value::Object(rec_obj));
            }
        }
    }

    let mode = resolve_operation_mode(state, &actor.id)?;
    let mut items = Vec::with_capacity(rows.len());
    for row in &rows {
        items.push(job_view_json(state, &actor.id, row)?);
    }
    Ok(private_json(
        200,
        &json!({
            "items": items,
            "recipients": recipients,
            "canPrepare": is_manager,
            "mode": mode,
        }),
    ))
}
