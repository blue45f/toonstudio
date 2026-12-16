use super::*;

fn ensure_op_policy_mut(g: &mut StoreInner, now_iso: &str) -> OperationPolicyStateRecord {
    g.operation_policy
        .get_or_insert_with(|| OperationPolicyStateRecord {
            revision: 0,
            draft: initial_operation_policy(),
            updated_at: now_iso.to_string(),
        })
        .clone()
}

pub(crate) fn get_operation_policy_public(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, StorageError> {
    let now_iso = crate::crypto::format_iso8601_utc(now_ms);
    let mut g = lock_write(inner)?;
    let active = g
        .users_by_id
        .get(actor_id)
        .is_some_and(|u| u.status == "active");
    if !active {
        return Err(StorageError::Forbidden("로그인이 필요해요.".into()));
    }
    let rec = ensure_op_policy_mut(&mut g, &now_iso);
    Ok(resolve_operation_policy(&rec, fingerprint, now_ms))
}

pub(crate) fn get_operation_policy_admin(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, StorageError> {
    let now_iso = crate::crypto::format_iso8601_utc(now_ms);
    let mut g = lock_write(inner)?;
    if !is_active_admin_only(&g, actor_id) {
        return Err(StorageError::Forbidden(
            "운영 모드는 서비스 관리자만 관리할 수 있어요.".into(),
        ));
    }
    let policy = ensure_op_policy_mut(&mut g, &now_iso);
    let effective = resolve_operation_policy(&policy, fingerprint, now_ms);
    let mut audits: Vec<&OperationPolicyAuditRecord> = g.operation_policy_audits.iter().collect();
    audits.sort_by_key(|a| std::cmp::Reverse(a.revision));
    let audit_json: Vec<Value> = audits
        .into_iter()
        .take(30)
        .map(|a| {
            json!({
                "revision": a.revision,
                "actorUserId": a.actor_user_id,
                "reason": a.reason,
                "occurredAt": a.occurred_at,
            })
        })
        .collect();
    Ok(json!({
        "policy": policy,
        "effective": effective,
        "runtimeFingerprint": fingerprint,
        "audit": audit_json,
    }))
}

pub(crate) fn preview_operation_policy(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    expected_rev: i64,
    draft: Value,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<Value, StorageError> {
    let now_iso = crate::crypto::format_iso8601_utc(now_ms);
    let mut g = lock_write(inner)?;
    if !is_active_admin_only(&g, actor_id) {
        return Err(StorageError::Forbidden(
            "운영 모드는 서비스 관리자만 관리할 수 있어요.".into(),
        ));
    }
    let rec = ensure_op_policy_mut(&mut g, &now_iso);
    if rec.revision != expected_rev {
        return Err(StorageError::Conflict {
            code: "operation_policy_conflict".into(),
            message: "다른 관리자가 설정을 변경했어요. 최신 내용을 다시 확인해주세요.".into(),
            details: Some(json!({ "currentRevision": rec.revision })),
        });
    }
    Ok(build_operation_policy_preview(
        &rec,
        &draft,
        fingerprint,
        now_ms,
    ))
}

pub(crate) type OperationPolicyAppliedBundle = (
    OperationPolicyStateRecord,
    OperationPolicyAuditRecord,
    OperationPolicyReceiptRecord,
);

pub(crate) fn apply_operation_policy(
    inner: &RwLock<StoreInner>,
    input: OperationPolicyApplyInput,
    fingerprint: Option<&str>,
    now_ms: u64,
) -> Result<(Value, Option<OperationPolicyAppliedBundle>), StorageError> {
    let now_iso = crate::crypto::format_iso8601_utc(now_ms);
    let mut g = lock_write(inner)?;
    if !is_active_admin_only(&g, &input.actor_user_id) {
        return Err(StorageError::Forbidden(
            "운영 모드는 서비스 관리자만 관리할 수 있어요.".into(),
        ));
    }
    let rec = ensure_op_policy_mut(&mut g, &now_iso);
    if let Some(prev) = g
        .operation_policy_receipts
        .get(&(input.actor_user_id.clone(), input.mutation_id.clone()))
    {
        if prev.request_digest != input.request_digest {
            return Err(StorageError::Conflict {
                code: "MUTATION_ID_CONFLICT".into(),
                message: "같은 요청 ID의 내용이 달라요.".into(),
                details: None,
            });
        }
        return Ok((json!({ "acceptedRevision": prev.accepted_revision }), None));
    }
    if rec.revision != input.expected_revision {
        return Err(StorageError::Conflict {
            code: "operation_policy_conflict".into(),
            message: "다른 관리자가 설정을 변경했어요. 최신 내용을 다시 확인해주세요.".into(),
            details: Some(json!({ "currentRevision": rec.revision })),
        });
    }
    let preview = build_operation_policy_preview(&rec, &input.draft, fingerprint, now_ms);
    let blockers = operation_transition_blockers(&input.draft, fingerprint, now_ms);
    if !blockers.is_empty() {
        return Err(StorageError::Conflict {
            code: "license_review_required".into(),
            message: blockers.join(" "),
            details: None,
        });
    }
    if preview.get("digest").and_then(Value::as_str) != Some(input.preview_digest.as_str()) {
        return Err(StorageError::Conflict {
            code: "DIGEST_MISMATCH".into(),
            message: "변경 내용을 다시 미리 확인해주세요.".into(),
            details: None,
        });
    }
    let new_rev = rec.revision + 1;
    let next_state = OperationPolicyStateRecord {
        revision: new_rev,
        draft: input.draft.clone(),
        updated_at: now_iso.clone(),
    };
    let audit = OperationPolicyAuditRecord {
        revision: new_rev,
        actor_user_id: input.actor_user_id.clone(),
        reason: input.reason,
        before_digest: policy_digest(&rec.draft),
        after_digest: policy_digest(&input.draft),
        occurred_at: now_iso,
    };
    let receipt = OperationPolicyReceiptRecord {
        actor_user_id: input.actor_user_id.clone(),
        mutation_id: input.mutation_id.clone(),
        request_digest: input.request_digest,
        accepted_revision: new_rev,
    };
    g.operation_policy = Some(next_state.clone());
    g.operation_policy_audits.push(audit.clone());
    g.operation_policy_receipts
        .insert((input.actor_user_id, input.mutation_id), receipt.clone());
    Ok((
        json!({ "acceptedRevision": new_rev }),
        Some((next_state, audit, receipt)),
    ))
}

pub(crate) fn create_business_inquiry(
    inner: &RwLock<StoreInner>,
    input: NewBusinessInquiryInput,
    now_ms: u64,
    now_iso: &str,
) -> Result<Option<BusinessInquiryRecord>, StorageError> {
    let mut g = lock_write(inner)?;
    let dup_cutoff = now_ms.saturating_sub(12 * 60 * 60 * 1000);
    if g.business_inquiries
        .values()
        .any(|b| b.fingerprint == input.fingerprint && b.created_at_ms >= dup_cutoff)
    {
        return Ok(None);
    }
    let rate_cutoff = now_ms.saturating_sub(60 * 60 * 1000);
    let recent_count = g
        .business_inquiries
        .values()
        .filter(|b| b.email == input.email && b.created_at_ms >= rate_cutoff)
        .count();
    if recent_count >= 4 {
        return Err(StorageError::Conflict {
            code: "RATE_LIMITED".into(),
            message: "문의가 연속으로 접수됐어요. 잠시 후 다시 시도해 주세요.".into(),
            details: None,
        });
    }
    let rec = BusinessInquiryRecord {
        id: random_uuid_v4(),
        inquiry_type: input.inquiry_type,
        organization: input.organization,
        contact_name: input.contact_name,
        email: input.email,
        website: input.website,
        message: input.message,
        source_path: input.source_path,
        consent_version: input.consent_version,
        fingerprint: input.fingerprint,
        status: "new".into(),
        created_at: now_iso.to_string(),
        created_at_ms: now_ms,
        updated_at: now_iso.to_string(),
    };
    g.business_inquiries.insert(rec.id.clone(), rec.clone());
    Ok(Some(rec))
}

fn inquiry_json(b: &BusinessInquiryRecord) -> Value {
    json!({
        "id": b.id,
        "type": b.inquiry_type,
        "organization": b.organization,
        "contactName": b.contact_name,
        "email": b.email,
        "website": b.website,
        "message": b.message,
        "sourcePath": b.source_path,
        "status": b.status,
        "createdAt": b.created_at,
        "updatedAt": b.updated_at,
    })
}

pub(crate) fn list_business_inquiries_admin(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    status: Option<&str>,
    limit: usize,
) -> Result<Value, StorageError> {
    let g = lock_read(inner)?;
    if !is_official_role(&g, actor_id) {
        return Err(StorageError::Forbidden("운영자 권한이 필요해요.".into()));
    }
    let mut rows: Vec<&BusinessInquiryRecord> = g
        .business_inquiries
        .values()
        .filter(|b| status.is_none_or(|st| b.status == st))
        .collect();
    rows.sort_by(|a, b| {
        b.created_at_ms
            .cmp(&a.created_at_ms)
            .then_with(|| b.id.cmp(&a.id))
    });
    let total = rows.len();
    let items: Vec<Value> = rows.into_iter().take(limit).map(inquiry_json).collect();
    Ok(json!({ "items": items, "total": total }))
}

pub(crate) fn set_business_inquiry_status(
    inner: &RwLock<StoreInner>,
    actor_id: &str,
    inquiry_id: &str,
    status: &str,
    now_iso: &str,
) -> Result<(BusinessInquiryRecord, Value), StorageError> {
    let mut g = lock_write(inner)?;
    if !is_official_role(&g, actor_id) {
        return Err(StorageError::Forbidden("운영자 권한이 필요해요.".into()));
    }
    let Some(rec) = g.business_inquiries.get_mut(inquiry_id) else {
        return Err(StorageError::NotFound("문의를 찾을 수 없어요.".into()));
    };
    rec.status = status.to_string();
    rec.updated_at = now_iso.to_string();
    let snap = rec.clone();
    Ok((snap.clone(), inquiry_json(&snap)))
}
