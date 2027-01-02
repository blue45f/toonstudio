#![forbid(unsafe_code)]
//! 고정 검수 공유 생성·활성 재검증·페이지 조회 및 승인 납품·미리보기 배치 조회.

use serde_json::Value;

use super::digest_binding::compute_manager_digest_on_client;
use super::{
    approval_digest_for_pin, delivery_approval_required, delivery_source_changed,
    load_owned_preview_objects_on_client, read_review_decision_us_on_client, share_invalid_source,
    share_unavailable, ApprovedDeliverySource, PinnedShareCreateSource, PinnedSharePageLookup,
    ReviewPreviewBatch, ReviewPreviewBatchOutcome, VerifiedPreviewObject, MAX_DELIVERY_PAGES,
    SELECT_REVIEW_DECISION_US_RO_SQL, SELECT_WORK_CURRENT_DOC_RO_SQL,
};
use crate::pg_rw::studio_project_graph::capture_attestation::{
    canonical_sha256_pg, check_artifact_view_on_client, load_resolution_captures_on_client,
    validate_pin_input, CaptureSubjectPin,
};
use crate::pg_rw::studio_project_graph::{
    conflict, decode_err, map_graph_pg_error, require_id, require_user_401, FORBIDDEN_MSG,
    MAX_IDENTIFIER_CHARS, NOT_FOUND_MSG,
};
use crate::pg_rw::{PgRwError, PgRwPool};

/// 고정 검수 공유 생성용 매니저 다이제스트·승인 다이제스트·페이지 메타를 검증한다 (`objectPath` 비노출).
pub fn load_pinned_share_create_source(
    pool: &PgRwPool,
    actor_id: &str,
    subject: CaptureSubjectPin,
    ordinals: Vec<usize>,
    require_approved: bool,
) -> Result<PinnedShareCreateSource, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let pin = validate_pin_input(&subject)?;
    if ordinals.is_empty() || ordinals.len() > MAX_DELIVERY_PAGES {
        return Err(share_invalid_source());
    }
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let manager_digest = compute_manager_digest_on_client(&client, &actor, &pin.work_id)
                .await?
                .ok_or_else(|| PgRwError::Forbidden(FORBIDDEN_MSG.to_string()))?;
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            let Some(cap) = caps.into_iter().find(|c| c.subject == pin) else {
                return Err(share_invalid_source());
            };
            if cap.page_rasters.is_empty() {
                return Err(share_invalid_source());
            }
            let (status, decided_by, decided_at) =
                read_review_decision_us_on_client(&client, &pin).await?;
            if status == "cancelled" {
                return Err(share_invalid_source());
            }
            let approval_digest = match (status.as_str(), decided_by, decided_at) {
                ("approved", Some(by), Some(at)) => Some(approval_digest_for_pin(&pin, &by, &at)),
                _ => None,
            };
            if require_approved && approval_digest.is_none() {
                return Err(share_invalid_source());
            }
            let objects =
                load_owned_preview_objects_on_client(&client, &pin, &cap, &ordinals).await?;
            let pages = objects
                .iter()
                .map(VerifiedPreviewObject::public_page_json)
                .collect();
            Ok(PinnedShareCreateSource {
                pages,
                manager_digest,
                approval_digest,
            })
        })
    })
}

/// 공유 게스트 조회·페이지 다운로드 전 권한/캡처/승인 다이제스트를 재검증한다.
pub fn verify_pinned_share_active_ro(
    pool: &PgRwPool,
    work_id: &str,
    created_by: &str,
    subject: CaptureSubjectPin,
    expected_manager_digest: &str,
    expected_approval_digest: Option<String>,
    is_showcase: bool,
) -> Result<(), PgRwError> {
    let wid = require_id(work_id, MAX_IDENTIFIER_CHARS)?;
    let creator = require_id(created_by, MAX_IDENTIFIER_CHARS)?;
    let pin = validate_pin_input(&subject)?;
    let exp_mgr = expected_manager_digest.to_string();
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let mgr = compute_manager_digest_on_client(&client, &creator, &wid).await?;
            if mgr.as_deref() != Some(exp_mgr.as_str()) {
                return Err(conflict("studio_pinned_share_revoked", "공유 권한이 회수됐어요."));
            }
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            if !caps.into_iter().any(|c| c.subject == pin) {
                return Err(share_invalid_source());
            }
            let (status, decided_by, decided_at) =
                read_review_decision_us_on_client(&client, &pin).await?;
            if status == "cancelled" {
                return Err(share_invalid_source());
            }
            if is_showcase {
                let cur_approval = match (status.as_str(), decided_by, decided_at) {
                    ("approved", Some(by), Some(at)) => Some(approval_digest_for_pin(&pin, &by, &at)),
                    _ => None,
                };
                if cur_approval.is_none() || cur_approval != expected_approval_digest {
                    return Err(conflict("studio_pinned_share_revoked", "쇼케이스 승인이 해제됐어요."));
                }
            }
            Ok(())
        })
    })
}

/// 고정 검수 공유 페이지 래스터 다운로드 전용 내부 객체 참조를 검증·반환한다.
pub fn read_pinned_share_page_object(
    pool: &PgRwPool,
    lookup: PinnedSharePageLookup<'_>,
) -> Result<VerifiedPreviewObject, PgRwError> {
    let wid = require_id(lookup.work_id, MAX_IDENTIFIER_CHARS)?;
    let creator = require_id(lookup.created_by, MAX_IDENTIFIER_CHARS)?;
    let pin = validate_pin_input(&lookup.subject)?;
    let exp_mgr = lookup.expected_manager_digest.to_string();
    let expected_approval_digest = lookup.expected_approval_digest;
    let is_showcase = lookup.is_showcase;
    let ordinal = lookup.ordinal;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            let mgr = compute_manager_digest_on_client(&client, &creator, &wid).await?;
            if mgr.as_deref() != Some(exp_mgr.as_str()) {
                return Err(conflict("studio_pinned_share_revoked", "공유 권한이 회수됐어요."));
            }
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            let Some(cap) = caps.into_iter().find(|c| c.subject == pin) else {
                return Err(share_invalid_source());
            };
            let (status, decided_by, decided_at) =
                read_review_decision_us_on_client(&client, &pin).await?;
            if status == "cancelled" {
                return Err(share_invalid_source());
            }
            if is_showcase {
                let cur_approval = match (status.as_str(), decided_by, decided_at) {
                    ("approved", Some(by), Some(at)) => Some(approval_digest_for_pin(&pin, &by, &at)),
                    _ => None,
                };
                if cur_approval.is_none() || cur_approval != expected_approval_digest {
                    return Err(conflict("studio_pinned_share_revoked", "쇼케이스 승인이 해제됐어요."));
                }
            }
            let mut objects =
                load_owned_preview_objects_on_client(&client, &pin, &cap, &[ordinal]).await?;
            objects.pop().ok_or_else(share_unavailable)
        })
    })
}

/// 승인 검수 납품(`prepare`/`download`)용 승인·현재 원고 일치·소유된 파생 객체를 검증한다.
pub fn load_approved_delivery_source(
    pool: &PgRwPool,
    actor_id: &str,
    subject: CaptureSubjectPin,
    ordinals: Option<Vec<usize>>,
    require_manager: bool,
) -> Result<ApprovedDeliverySource, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let pin = validate_pin_input(&subject)?;
    pool.with_query_client(move |client| {
        Box::pin(async move {
            if require_manager {
                if compute_manager_digest_on_client(&client, &actor, &pin.work_id)
                    .await?
                    .is_none()
                {
                    return Err(PgRwError::Forbidden(FORBIDDEN_MSG.to_string()));
                }
            } else {
                check_artifact_view_on_client(&client, &actor, &pin).await?;
            }
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            let Some(cap) = caps.into_iter().find(|c| c.subject == pin) else {
                return Err(delivery_approval_required());
            };
            if cap.page_rasters.is_empty() || cap.page_rasters.len() > MAX_DELIVERY_PAGES {
                return Err(delivery_approval_required());
            }
            let (status, decided_by, decided_at) =
                read_review_decision_us_on_client(&client, &pin)
                    .await
                    .map_err(|_| delivery_approval_required())?;
            let (Some(by), Some(at)) = (
                (status == "approved").then_some(decided_by).flatten(),
                decided_at,
            ) else {
                return Err(delivery_approval_required());
            };
            let work_row = client
                .query_opt(SELECT_WORK_CURRENT_DOC_RO_SQL, &[&pin.work_id])
                .await
                .map_err(map_graph_pg_error)?
                .ok_or_else(delivery_source_changed)?;
            let cur_rev: i32 = work_row.try_get(0).map_err(decode_err)?;
            let cur_doc: Option<Value> = work_row.try_get(1).map_err(decode_err)?;
            let doc_matches = cur_rev > 0
                && cur_rev as u64 == cap.source_server_revision
                && cur_doc
                    .as_ref()
                    .is_some_and(|d| canonical_sha256_pg(d) == pin.root_graph_hash);
            if !doc_matches {
                return Err(delivery_source_changed());
            }
            let target_ords: Vec<usize> =
                ordinals.unwrap_or_else(|| (0..cap.page_rasters.len()).collect());
            if target_ords.is_empty() || target_ords.len() > MAX_DELIVERY_PAGES {
                return Err(delivery_approval_required());
            }
            let items =
                load_owned_preview_objects_on_client(&client, &pin, &cap, &target_ords).await?;
            let approval_digest = approval_digest_for_pin(&pin, &by, &at);
            Ok(ApprovedDeliverySource {
                approval_digest,
                decided_at: at,
                items,
                source_snapshot: cap.source_snapshot,
            })
        })
    })
}

/// 완료된 불변 캡처는 검수 결정(cancelled 포함) 이후에도 현재 ACL이 유효하면 조회를 유지한다.
pub(crate) fn classify_completed_preview_capture(
    decision_ok: bool,
    cap_subject: &CaptureSubjectPin,
    pin: &CaptureSubjectPin,
) -> Option<ReviewPreviewBatchOutcome> {
    (!decision_ok || cap_subject != pin).then_some(ReviewPreviewBatchOutcome::VersionMismatch)
}

/// `GET /api/studio-project-graph/reviews/:reviewId/previews`용 ACL 선검증 + 파생 객체 참조 조회.
pub fn read_review_preview_page_objects(
    pool: &PgRwPool,
    actor_id: &str,
    subject: CaptureSubjectPin,
    cursor: Option<(usize, String)>,
    page_size: usize,
) -> Result<ReviewPreviewBatchOutcome, PgRwError> {
    let actor = require_user_401(actor_id)?;
    let pin = validate_pin_input(&subject)?;
    let limit = page_size.clamp(1, 32);
    pool.with_query_client(move |client| {
        Box::pin(async move {
            // 스토리지 준비 여부 확인 전에 작품·아티팩트 조회 권한을 먼저 검증한다.
            check_artifact_view_on_client(&client, &actor, &pin).await?;
            let caps = load_resolution_captures_on_client(
                &client,
                &pin.artifact_id,
                std::slice::from_ref(&pin.review_id),
            )
            .await?;
            let Some(cap) = caps.into_iter().next() else {
                let row = client
                    .query_opt(
                        SELECT_REVIEW_DECISION_US_RO_SQL,
                        &[&pin.review_id, &pin.artifact_id, &pin.revision_id],
                    )
                    .await
                    .map_err(map_graph_pg_error)?;
                let Some(r) = row else {
                    return Err(PgRwError::NotFound(NOT_FOUND_MSG.to_string()));
                };
                let status: String = r.try_get(0).map_err(decode_err)?;
                return Ok(if status == "cancelled" {
                    ReviewPreviewBatchOutcome::Closed
                } else {
                    ReviewPreviewBatchOutcome::Unavailable
                });
            };
            let decision_ok = read_review_decision_us_on_client(&client, &cap.subject).await.is_ok();
            if let Some(outcome) = classify_completed_preview_capture(decision_ok, &cap.subject, &pin) {
                return Ok(outcome);
            }
            let start_idx = match cursor {
                None => 0,
                Some((ord, ref hex)) => {
                    if let Some(pos) = cap
                        .page_rasters
                        .iter()
                        .position(|p| p.ordinal == ord && p.sha256 == *hex)
                    {
                        pos + 1
                    } else {
                        cap.page_rasters
                            .iter()
                            .position(|p| p.ordinal > ord)
                            .unwrap_or(cap.page_rasters.len())
                    }
                }
            };
            let end_idx = cap.page_rasters.len().min(start_idx + limit);
            let Some(slice) = cap.page_rasters.get(start_idx..end_idx) else {
                return Ok(ReviewPreviewBatchOutcome::Unavailable);
            };
            if slice.is_empty() {
                return Ok(ReviewPreviewBatchOutcome::Unavailable);
            }
            let ordinals: Vec<usize> = slice.iter().map(|r| r.ordinal).collect();
            let items = match load_owned_preview_objects_on_client(&client, &pin, &cap, &ordinals)
                .await
            {
                Ok(v) => v,
                Err(_) => return Ok(ReviewPreviewBatchOutcome::Unavailable),
            };
            let next_cursor = if end_idx < cap.page_rasters.len() {
                items.last().map(|p| format!("{}.{}", p.ordinal, p.sha256))
            } else {
                None
            };
            Ok(ReviewPreviewBatchOutcome::Ready(Box::new(ReviewPreviewBatch {
                subject: cap.subject,
                source_server_revision: cap.source_server_revision,
                source_snapshot: cap.source_snapshot,
                items,
                next_cursor,
            })))
        })
    })
}
