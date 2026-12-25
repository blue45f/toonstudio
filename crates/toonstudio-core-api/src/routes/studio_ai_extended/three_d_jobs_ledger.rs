#![forbid(unsafe_code)]
//! 3D 생성 작업 WAL 원장 스키마(`ThreeDJobsLedger`), 작업 레코드 및 외부 아티팩트 메타데이터 정의.
//! 원시 GLB 바이너리는 절대 이 원장에 넣지 않으며, 최대 4,096건 바운디드 퇴거를 강제한다.

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, VecDeque};

use super::three_d_input::ThreeDJobRequestSummary;
use super::three_d_storage::ArtifactStorageRef;

pub(super) const STUDIO_3D_JOB_VERSION: u8 = 1;
pub(super) const MAX_3D_JOBS: usize = 4_096;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ThreeDArtifactRevision {
    pub id: String,
    pub model_id: String,
    pub content_hash_sha256: String,
    pub byte_length: usize,
    pub mime_type: String,
    pub object_key: String,
    pub validation_version: String,
    pub created_at_ms: u64,
    pub source_job_id: String,
}

impl ThreeDArtifactRevision {
    pub(super) fn valid(&self) -> bool {
        !self.id.is_empty()
            && self.id.len() <= 128
            && !self.model_id.is_empty()
            && self.model_id.len() <= 160
            && self.content_hash_sha256.len() == 64
            && self.byte_length >= 20
            && !self.mime_type.is_empty()
            && self.mime_type.len() <= 120
            && !self.object_key.is_empty()
            && self.object_key.len() <= 1_024
            && !self.source_job_id.is_empty()
            && self.source_job_id.len() <= 160
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ThreeDJobRecord {
    pub version: u8,
    pub id: String,
    pub user_id: String,
    pub idempotency_key_hash: String,
    pub request_hash: String,
    pub request: ThreeDJobRequestSummary,
    pub state: String,
    pub generation: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_subscription_key_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_task_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider_request_id_hash: Option<String>,
    pub estimated_credits: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub actual_credits: Option<u64>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub deadline_at_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cancellation_requested_at_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub terminal_reason: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artifact_revision: Option<ThreeDArtifactRevision>,
}

impl ThreeDJobRecord {
    pub(super) fn is_terminal(&self) -> bool {
        is_terminal_state(&self.state)
    }

    pub(super) fn valid(&self) -> bool {
        self.version == STUDIO_3D_JOB_VERSION
            && !self.id.is_empty()
            && self.id.len() <= 160
            && !self.user_id.is_empty()
            && self.user_id.len() <= 256
            && self.idempotency_key_hash.len() == 64
            && self.request_hash.len() == 64
            && self.request.valid()
            && is_known_state(&self.state)
            && self.estimated_credits >= 1
            && self
                .terminal_reason
                .as_ref()
                .is_none_or(|r| r.chars().count() <= 240)
            && self
                .artifact_revision
                .as_ref()
                .is_none_or(ThreeDArtifactRevision::valid)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StoredArtifactMetadata {
    pub revision: ThreeDArtifactRevision,
    pub storage: ArtifactStorageRef,
}

impl StoredArtifactMetadata {
    fn valid(&self) -> bool {
        self.revision.valid() && self.storage.valid()
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreeDJobsLedger {
    #[serde(default)]
    pub jobs: BTreeMap<String, ThreeDJobRecord>,
    #[serde(default)]
    pub order: VecDeque<String>,
    #[serde(default)]
    pub sealed_identities: BTreeMap<String, String>,
    #[serde(default)]
    pub artifact_refs: BTreeMap<String, StoredArtifactMetadata>,
}

impl ThreeDJobsLedger {
    pub fn valid(&self) -> bool {
        let mut seen = BTreeSet::new();
        self.jobs.len() <= MAX_3D_JOBS
            && self.order.len() <= MAX_3D_JOBS
            && self.sealed_identities.len() <= MAX_3D_JOBS
            && self.artifact_refs.len() <= MAX_3D_JOBS
            && self
                .order
                .iter()
                .all(|id| self.jobs.contains_key(id) && seen.insert(id.as_str()))
            && self.jobs.values().all(ThreeDJobRecord::valid)
            && self.artifact_refs.values().all(StoredArtifactMetadata::valid)
    }

    pub(super) fn evict_oldest_terminal_if_full(&mut self) -> bool {
        if self.jobs.len() < MAX_3D_JOBS {
            return true;
        }
        let pos = self
            .order
            .iter()
            .position(|id| self.jobs.get(id).is_some_and(ThreeDJobRecord::is_terminal));
        let Some(idx) = pos else {
            return false;
        };
        if let Some(evicted_id) = self.order.remove(idx) {
            if let Some(old_job) = self.jobs.remove(&evicted_id) {
                self.sealed_identities.remove(&evicted_id);
                if let Some(rev) = old_job.artifact_revision {
                    if self
                        .artifact_refs
                        .get(&rev.id)
                        .is_some_and(|e| e.revision.source_job_id == old_job.id)
                    {
                        self.artifact_refs.remove(&rev.id);
                    }
                }
            }
        }
        self.jobs.len() < MAX_3D_JOBS
    }
}

pub(super) fn expire_overdue_jobs(store: &mut ThreeDJobsLedger, now_ms: u64) -> bool {
    let mut expired_ids = Vec::new();
    for (id, job) in store.jobs.iter_mut() {
        if !job.is_terminal() && now_ms >= job.deadline_at_ms {
            job.state = "expired".into();
            job.terminal_reason = Some("deadline-exceeded".into());
            job.updated_at_ms = now_ms;
            job.generation = job.generation.saturating_add(1);
            expired_ids.push(id.clone());
        }
    }
    for id in &expired_ids {
        store.sealed_identities.remove(id);
    }
    !expired_ids.is_empty()
}

fn is_known_state(s: &str) -> bool {
    matches!(
        s,
        "queued"
            | "uploading"
            | "generating-geometry"
            | "generating-texture"
            | "downloading"
            | "validating"
            | "importing"
            | "ready"
            | "failed"
            | "cancelled"
            | "expired"
    )
}

pub(super) fn is_terminal_state(s: &str) -> bool {
    matches!(s, "ready" | "failed" | "cancelled" | "expired")
}
