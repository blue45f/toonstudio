#![forbid(unsafe_code)]
//! 모델 파일을 원장 밖에 저장하고, 완료 전이가 중단되면 같은 파일로 이어간다.

use super::{
    json_no_store, persist_glb_off_wal, run_ledger, sha256_hex, transition_intermediate,
    transition_terminal, unix_timestamp_ms, ApiError, CoreState, HttpResponse, Mutex,
    PendingImport, Progress, ProviderDownloadResult, StoredArtifactMetadata, StudioAiLedger,
    ThreeDArtifactRevision, ThreeDJobRecord, Value,
};

fn persist(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    job: &ThreeDJobRecord,
    downloaded: ProviderDownloadResult,
    metered: bool,
) -> Result<StoredArtifactMetadata, ApiError> {
    let user_id = &job.user_id;
    let storage_ref = match persist_glb_off_wal(
        state,
        user_id,
        &job.id,
        &downloaded.mime_type,
        &downloaded.bytes,
    ) {
        Ok(storage) => storage,
        Err(err) => {
            if metered
                && !state.three_d_artifacts.defer_import(
                    &job.id,
                    job.deadline_at_ms,
                    PendingImport::Downloaded(downloaded),
                )
            {
                transition_terminal(
                    state,
                    ledger,
                    &job.id,
                    job.generation,
                    "failed",
                    "임시 저장 공간이 부족해요. VARCO 3D에서 완성한 모델을 GLB로 가져와 주세요."
                        .into(),
                )?;
            }
            return Err(err);
        }
    };
    let content_hash = sha256_hex(&downloaded.bytes);
    let rev_digest = sha256_hex(format!("{}\0{}", job.id, content_hash).as_bytes());
    let rev_id = format!("3drev_{}", &rev_digest[..24]);
    let model_id = format!("model_{}", &content_hash[..24]);
    let object_key = format!("studio-3d/{user_id}/{}/{content_hash}.glb", job.id);
    let now_ms = unix_timestamp_ms();
    let revision = ThreeDArtifactRevision {
        id: rev_id,
        model_id,
        content_hash_sha256: content_hash,
        byte_length: downloaded.bytes.len(),
        mime_type: downloaded.mime_type.to_ascii_lowercase(),
        object_key,
        validation_version: "glb-v2-header-v1".into(),
        created_at_ms: now_ms,
        source_job_id: job.id.clone(),
    };

    Ok(StoredArtifactMetadata {
        revision,
        storage: storage_ref,
    })
}

pub(super) fn import_download(
    state: &CoreState,
    ledger: &Mutex<StudioAiLedger>,
    job: &ThreeDJobRecord,
    file: PendingImport,
    metered: bool,
) -> Result<HttpResponse, ApiError> {
    let mut current_gen = job.generation;
    let mut progress = |step: Progress<'_>| {
        let val = transition_intermediate(state, ledger, &job.id, current_gen, step)?;
        current_gen = val["generation"].as_u64().unwrap_or(current_gen + 1);
        Ok::<(), ApiError>(())
    };
    // 다른 공급자의 상태 전이 및 저장 순서는 유지한다.
    if !metered {
        progress(Progress::Validate(None))?;
        progress(Progress::Import)?;
    }
    let receipt = match file {
        PendingImport::Downloaded(file) => persist(state, ledger, job, file, metered)?,
        PendingImport::Stored(receipt) => *receipt,
    };
    if metered {
        if job.state == "downloading" {
            // 첫 기록에도 실패하면 원본 대신 이미 저장된 파일의 참조만 잠시 보관한다.
            if let Err(err) = progress(Progress::Validate(Some(&receipt))) {
                if err.status >= 500 {
                    state.three_d_artifacts.defer_import(
                        &job.id,
                        job.deadline_at_ms,
                        PendingImport::Stored(Box::new(receipt)),
                    );
                }
                return Err(err);
            }
        }
        if job.state != "importing" {
            progress(Progress::Import)?;
        }
    }
    let ready_val = run_ledger(state, ledger, false, |g| {
        finish_import(g, job, current_gen, &receipt)
    })?;
    Ok(json_no_store(200, &ready_val))
}

/// 새 작업을 예약하기 전에 같은 계정의 저장 완료분만 연결해 동시 생성 자리를 돌려준다.
pub(super) fn finish_overdue_for_owner(
    g: &mut StudioAiLedger,
    user_id: &str,
    now_ms: u64,
) -> Result<(), ApiError> {
    let store = &g.three_d_jobs;
    let pending: Vec<_> = store
        .pending_imports
        .iter()
        .filter_map(|(id, file)| {
            let job = store.jobs.get(id)?;
            (job.user_id == user_id && job.deadline_at_ms <= now_ms && job.can_resume_import(file))
                .then(|| (job.clone(), file.clone()))
        })
        .collect();
    for (job, receipt) in pending {
        finish_import(g, &job, job.generation, &receipt)?;
    }
    Ok(())
}

fn finish_import(
    g: &mut StudioAiLedger,
    job: &ThreeDJobRecord,
    current_gen: u64,
    receipt: &StoredArtifactMetadata,
) -> Result<Value, ApiError> {
    let j = g
        .three_d_jobs
        .jobs
        .get_mut(&job.id)
        .ok_or_else(|| ApiError::not_found("3D 생성 작업을 찾을 수 없어요."))?;
    if j.cancellation_requested_at_ms.is_some() || j.state == "cancelled" {
        return Err(ApiError::conflict(
            "STUDIO_3D_JOB_CANCELLED",
            "취소된 3D 작업에는 결과를 연결할 수 없어요.",
            None,
        ));
    }
    let pending = g.three_d_jobs.pending_imports.get(&job.id);
    let from_validation = j.state == "validating" && pending.is_some();
    if j.generation != current_gen
        || pending.is_some_and(|saved| saved != receipt || !j.can_resume_import(saved))
        || (j.state != "importing" && !from_validation)
        || j.user_id != job.user_id
        || receipt.revision.source_job_id != j.id
        || g.three_d_jobs
            .artifact_refs
            .get(&receipt.revision.id)
            .is_some_and(|stored| stored.revision.source_job_id != j.id)
    {
        return Err(ApiError::conflict(
            "STUDIO_3D_STALE_UPDATE",
            "3D 작업 상태가 동시 갱신되었어요. 최신 상태를 다시 확인해 주세요.",
            None,
        ));
    }
    // 만료 후 보관함을 정리할 때만 가져오기와 완료를 같은 원장 쓰기로 확정한다.
    j.generation = j
        .generation
        .saturating_add(if from_validation { 2 } else { 1 });
    j.state = "ready".into();
    j.updated_at_ms = unix_timestamp_ms();
    j.actual_credits = Some(j.estimated_credits);
    j.artifact_revision = Some(receipt.revision.clone());
    let out = serde_json::to_value(&*j).unwrap_or(Value::Null);
    g.three_d_jobs
        .artifact_refs
        .insert(receipt.revision.id.clone(), receipt.clone());
    g.three_d_jobs.pending_imports.remove(&job.id);
    g.three_d_jobs.sealed_identities.remove(&job.id);
    g.revision = g.revision.saturating_add(1);
    Ok(out)
}
