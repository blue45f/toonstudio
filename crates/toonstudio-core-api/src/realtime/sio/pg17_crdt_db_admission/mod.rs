#![forbid(unsafe_code)]
//! PostgreSQL 17 트랜잭션 내부 Studio CRDT DB admission 검증 통합 진입점.

pub(crate) mod asset_db;
pub(crate) mod baseline_doc;
pub(crate) mod bg3d_db;
pub(crate) mod r8_png_decode;

#[cfg(test)]
mod tests;

use std::collections::BTreeSet;

use deadpool_postgres::Transaction;
use serde_json::Value;

use crate::realtime::sio::crdt_state::CrdtStoreError;
use crate::realtime::sio::pg17_crdt_guards::STUDIO_READER_CAPABILITIES;
use crate::realtime::yjs_protocol_v1::YjsUpdate;

/// 호출자(Track B 래스터 가드 등)가 컴파일 의존성 없이 전달하는 신규 래스터 자산 메타데이터.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct AppendedRasterAssetCheck {
    pub asset_id: String,
    pub sha256: String,
    pub byte_length: i32,
    pub media_type: String,
    pub width: i32,
    pub height: i32,
}

/// 단일 CRDT 후보 업데이트의 트랜잭션 DB admission 입력 묶음.
pub(crate) struct CrdtDbAdmissionInput<'a> {
    pub work_id: &'a str,
    pub actor_user_id: &'a str,
    pub before_update: &'a YjsUpdate,
    pub candidate_update: &'a YjsUpdate,
    pub merged_update: &'a YjsUpdate,
    pub reader_capabilities: &'a [String],
    pub appended_raster_assets: &'a [AppendedRasterAssetCheck],
    pub allow_scoped_view: bool,
}

/// `creator_work.doc` JSONB에서 필수 reader capability를 추출한다(`crdt_tx_append` 공용 로직).
#[cfg_attr(not(test), allow(dead_code))]
pub(crate) fn extract_baseline_doc_reader_capabilities(doc: &Value) -> Vec<String> {
    baseline_doc::extract_baseline_doc_reader_capabilities(doc)
}

pub(crate) fn merge_canonical_readers(lists: &[&[String]]) -> Vec<String> {
    let mut set: BTreeSet<&str> = BTreeSet::new();
    for list in lists {
        for cap in *list {
            set.insert(cap.as_str());
        }
    }
    STUDIO_READER_CAPABILITIES
        .iter()
        .filter(|cap| set.contains(**cap))
        .map(|cap| (*cap).to_owned())
        .collect()
}

/// 단일 PG17 쓰기 트랜잭션 안에서 후보 CRDT 업데이트의 모든 DB 기반 admission을 검증한다.
/// 반환값은 `CandidateValidation.required_reader_capabilities`에 병합할 DB 유래 reader capabilities다.
pub(crate) async fn verify_crdt_candidate_db_admissions_tx(
    tx: &Transaction<'_>,
    input: &CrdtDbAdmissionInput<'_>,
) -> Result<Vec<String>, CrdtStoreError> {
    let baseline_readers = baseline_doc::verify_baseline_doc_and_legacy_pigment_tx(
        tx,
        input.work_id,
        input.before_update,
        input.merged_update,
        input.reader_capabilities,
    )
    .await?;

    asset_db::verify_appended_raster_assets_tx(
        tx,
        input.work_id,
        input.actor_user_id,
        input.appended_raster_assets,
        input.allow_scoped_view,
    )
    .await?;

    asset_db::verify_appended_work_assets_and_r8_tx(
        tx,
        input.work_id,
        input.actor_user_id,
        input.before_update,
        input.merged_update,
        input.allow_scoped_view,
    )
    .await?;

    let bg3d_readers = bg3d_db::verify_bg3d_bundle_admission_tx(
        tx,
        input.work_id,
        input.before_update,
        input.candidate_update,
        input.merged_update,
        input.reader_capabilities,
    )
    .await?;

    Ok(merge_canonical_readers(&[&baseline_readers, &bg3d_readers]))
}
