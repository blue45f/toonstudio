#![forbid(unsafe_code)]
//! `StudioCrdtService` 제한 편집(`scoped-write`) 효과 admission·opaque GC 차단·참조 원본 조회.
//!
//! `studio-scoped-crdt-authority.ts`, `studio-scoped-crdt-opaque.ts`,
//! `studio-scoped-crdt-reference-sources.ts`를 순수 안전 Rust로 1:1 이식한다.

mod authority_projection;
mod opaque;

use std::collections::{BTreeMap, BTreeSet};

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

pub(crate) use authority_projection::project_scoped_crdt_authority;
pub(crate) use opaque::assert_scoped_opaque_gc_admission;

use crate::pg_rw::creator::bg3d_bundles_auth::ScopedAuthorization;
use crate::pg_rw::creator::scoped_write_effects::{
    admit_scoped_write_effects, parse_scoped_write_context_data, ScopedWriteDeniedCode,
    ScopedWriteEffectAdmission,
};
use crate::pg_rw::studio_live::crdt_store::load_document_tx;
use crate::pg_rw::PgRwError;
use crate::realtime::pg17_crdt_guards::decode_yjs_v1_strict;
use crate::realtime::pg17_crdt_root_schema::doc_model::MaterializedDoc;
use crate::realtime::pg17_crdt_root_schema::scene_work_asset::snapshot_studio_work_asset_references;
use crate::realtime::pg17_crdt_scoped_authoring::encode_uri_component;
use crate::realtime::yjs_protocol_v1::{self, YjsUpdate};

const SELECT_WORK_ASSET_REF_SOURCES_SQL: &str = r#"SELECT "assetId"::text, "elementType"::text, "descriptor" FROM public."creator_work_asset" WHERE "workId" = $1::text AND "assetId" = ANY($2::text[]) FOR SHARE"#;

pub(crate) async fn load_reference_sources_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    baseline: &Value,
    updates: &[&YjsUpdate],
) -> Result<BTreeMap<String, Value>, ScopedWriteDeniedCode> {
    let pages = baseline
        .get("pagesList")
        .and_then(Value::as_array)
        .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
    let mut present = BTreeSet::new();
    for page in pages {
        let els = page
            .get("elements")
            .and_then(Value::as_array)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        for el in els {
            if let Some(id) = el.get("id").and_then(Value::as_str) {
                present.insert(id.to_string());
            }
        }
    }
    let mut wanted: BTreeMap<String, String> = BTreeMap::new();
    for upd in updates {
        let doc = MaterializedDoc::from_update(upd).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let refs = snapshot_studio_work_asset_references(&doc);
        for (aid, r) in refs.admitted_references {
            if !present.contains(&aid) {
                wanted.insert(aid, r.element_type);
            }
        }
    }
    if wanted.is_empty() {
        return Ok(BTreeMap::new());
    }
    let ids: Vec<String> = wanted.keys().cloned().collect();
    let rows = tx
        .query(SELECT_WORK_ASSET_REF_SOURCES_SQL, &[&work_id, &ids])
        .await
        .map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
    let mut result = BTreeMap::new();
    for row in rows {
        let asset_id: String = row.try_get(0).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let el_type: String = row.try_get(1).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let descriptor: Value = row.try_get(2).map_err(|_| ScopedWriteDeniedCode::Ambiguous)?;
        let Some(expected_type) = wanted.get(&asset_id) else {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        };
        let desc_el = descriptor
            .get("element")
            .and_then(Value::as_object)
            .ok_or(ScopedWriteDeniedCode::Ambiguous)?;
        if &el_type != expected_type
            || desc_el.get("id").and_then(Value::as_str) != Some(asset_id.as_str())
            || desc_el.get("type").and_then(Value::as_str) != Some(el_type.as_str())
            || result.contains_key(&asset_id)
        {
            return Err(ScopedWriteDeniedCode::Ambiguous);
        }
        let mut el = desc_el.clone();
        el.insert(
            "src".into(),
            json!(format!("work-asset://{el_type}/{}", encode_uri_component(&asset_id))),
        );
        result.insert(asset_id, Value::Object(el));
    }
    if result.len() != wanted.len() {
        return Err(ScopedWriteDeniedCode::Ambiguous);
    }
    Ok(result)
}

/// REST `PATCH /api/creator/works/:id` 역할 파이프라인 전체 문서 검사용 현재 CRDT Authoring 문서 조회.
pub(crate) async fn load_scoped_crdt_authority_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    baseline: &Value,
) -> Result<Value, PgRwError> {
    let hydration = load_document_tx(tx, work_id, None).await?;
    let mut parts: Vec<&[u8]> = Vec::new();
    if let Some(ref snap) = hydration.snapshot {
        parts.push(&snap.snapshot);
    }
    for upd in &hydration.updates {
        parts.push(&upd.payload);
    }
    let merged_bytes = if parts.is_empty() {
        yjs_protocol_v1::empty_update()
    } else if parts.len() == 1 {
        parts[0].to_vec()
    } else {
        yjs_protocol_v1::merge_updates(&parts)
            .map_err(|_| ScopedWriteDeniedCode::Unresolved.into_pg_error())?
    };
    let merged = decode_yjs_v1_strict(&merged_bytes)
        .map_err(|_| ScopedWriteDeniedCode::Ambiguous.into_pg_error())?;
    let refs = load_reference_sources_tx(tx, work_id, baseline, &[&merged])
        .await
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    let (_, authoring) = project_scoped_crdt_authority(&merged, baseline, &refs)
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    Ok(authoring)
}

/// CRDT 후보 업데이트의 제한 편집(`scoped-write` / `mappedFull`) 효과를 트랜잭션 내부에서 승인한다.
pub(crate) async fn admit_scoped_crdt_update_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    before_update: &YjsUpdate,
    candidate_update: &YjsUpdate,
    merged_update: &YjsUpdate,
    auth: &ScopedAuthorization,
) -> Result<ScopedWriteEffectAdmission, PgRwError> {
    let refs = load_reference_sources_tx(
        tx,
        work_id,
        &auth.work.work_doc,
        &[before_update, merged_update],
    )
    .await
    .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    assert_scoped_opaque_gc_admission(before_update, candidate_update, merged_update, auth, &refs)
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    let (before_state, _) = project_scoped_crdt_authority(before_update, &auth.work.work_doc, &refs)
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    let (after_state, _) = project_scoped_crdt_authority(merged_update, &auth.work.work_doc, &refs)
        .map_err(ScopedWriteDeniedCode::into_pg_error)?;
    let ctx_data = match auth.context.as_ref() {
        Some(raw) => parse_scoped_write_context_data(raw)
            .map_err(ScopedWriteDeniedCode::into_pg_error)?,
        None => crate::pg_rw::creator::scoped_write_effects::ScopedWriteContextData {
            policy_version: auth.policy.version,
            grant_ids: Vec::new(),
            creations: Vec::new(),
            restorations: Vec::new(),
        },
    };
    let targets = auth.parsed_targets();
    let controlled = auth.parsed_controlled_targets();
    admit_scoped_write_effects(
        &before_state,
        &after_state,
        &ctx_data,
        &targets,
        &auth.policy.ownership,
        controlled.as_deref(),
    )
    .map_err(ScopedWriteDeniedCode::into_pg_error)
}

#[cfg(test)]
mod tests {
    use super::opaque::snapshot_opaque_roots;
    use super::*;
    use crate::pg_rw::creator::{
        assert_no_bare_for_update_on_join, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
    };
    use crate::realtime::yjs_protocol_v1::{ItemContent, ItemParent, YjsId, YjsItem, YjsStruct};

    #[test]
    fn ref_source_sql_is_safe_and_opaque_root_detects_foreign_mutation() {
        assert_no_runtime_ddl(SELECT_WORK_ASSET_REF_SOURCES_SQL);
        assert_no_secret_or_object_path_projection(SELECT_WORK_ASSET_REF_SOURCES_SQL);
        assert_sequential_placeholders(SELECT_WORK_ASSET_REF_SOURCES_SQL, 2);
        assert_no_bare_for_update_on_join(SELECT_WORK_ASSET_REF_SOURCES_SQL);

        let empty = yjs_protocol_v1::decode_update_strict(&yjs_protocol_v1::empty_update())
            .expect("empty");
        assert_eq!(snapshot_opaque_roots(&empty), Ok(json!([])));
        let custom = yjs_protocol_v1::encode_update(&YjsUpdate {
            clients: vec![yjs_protocol_v1::ClientStructBlock {
                client: 1,
                structs: vec![YjsStruct::Item(YjsItem {
                    id: YjsId { client: 1, clock: 0 },
                    origin: None,
                    right_origin: None,
                    parent: Some(ItemParent::YKey("custom-3d-root".into())),
                    parent_sub: Some("k".into()),
                    has_parent_sub_bit: true,
                    content: ItemContent::Json(vec!["\"v1\"".into()]),
                })],
            }],
            delete_set: yjs_protocol_v1::DeleteSet::default(),
        });
        let custom_upd = yjs_protocol_v1::decode_update_strict(&custom.expect("encode custom"))
            .expect("custom");
        assert_ne!(
            snapshot_opaque_roots(&empty),
            snapshot_opaque_roots(&custom_upd)
        );
    }

    #[test]
    fn opaque_gc_without_owned_stroke_anchor_is_denied() {
        let before = yjs_protocol_v1::decode_update_strict(&yjs_protocol_v1::empty_update())
            .expect("empty");
        let gc_upd = yjs_protocol_v1::decode_update_strict(&yjs_protocol_v1::encode_update(
            &YjsUpdate {
                clients: vec![yjs_protocol_v1::ClientStructBlock {
                    client: 9,
                    structs: vec![YjsStruct::Gc {
                        id: YjsId { client: 9, clock: 0 },
                        len: 1,
                    }],
                }],
                delete_set: yjs_protocol_v1::DeleteSet::default(),
            },
        )
        .expect("encode gc"))
        .expect("gc");
        let auth = ScopedAuthorization {
            work: crate::pg_rw::creator::bg3d_bundles_auth::ScopedWorkAccess {
                view: true,
                edit: false,
                authorization_expires_at_ms: None,
                owner_user_id: "owner".into(),
                revision: 1,
                work_doc: json!({ "pagesList": [] }),
                work_now_ms: 1000,
            },
            policy: crate::pg_rw::creator::bg3d_bundles_auth::ScopedPolicy {
                version: 1,
                targets: vec![],
                grants: vec![],
                ownership: BTreeMap::new(),
                role_pipeline: None,
            },
            targets: vec![],
            target_ids: BTreeSet::new(),
            grants: vec![],
            context: Some(json!({ "version": 1 })),
            mapped_full: None,
            now_ms: 1000,
        };
        assert_eq!(
            assert_scoped_opaque_gc_admission(&before, &gc_upd, &gc_upd, &auth, &BTreeMap::new()),
            Err(ScopedWriteDeniedCode::Scope)
        );
    }
}
