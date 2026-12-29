#![forbid(unsafe_code)]
//! 제한 편집(`studio-scoped-write`) 요청 해시·영수증 검증·재전송 확인·신규 귀속 영속화.

use deadpool_postgres::Transaction;
use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, sha256_hex};
use crate::pg_rw::admin_nestjs_quality::canonical_json;
use crate::pg_rw::creator::bg3d_bundles_auth::ScopedAuthorization;
use crate::pg_rw::creator::scoped_write_effects::{
    scoped_entity_key, ScopedEntityDecl, ScopedWriteDeniedCode,
};
use crate::pg_rw::creator::{decode_err, map_creator_pg_error};
use crate::pg_rw::PgRwError;

pub(crate) const SELECT_SCOPED_RECEIPT_SQL: &str = r#"SELECT "actorUserId"::text, "requestHash"::text, "policyVersion"::int4, "targetIds", "response" FROM public."creator_work_scoped_write_receipt" WHERE "workId" = $1::text AND "kind" = $2::text AND "mutationId" = $3::text"#;
pub(crate) const INSERT_SCOPED_RECEIPT_SQL: &str = r#"INSERT INTO public."creator_work_scoped_write_receipt" ("workId", "kind", "mutationId", "actorUserId", "requestHash", "policyVersion", "targetIds", "response", "createdAt") VALUES ($1::text, $2::text, $3::text, $4::text, $5::text, $6::int4, $7::jsonb, $8::jsonb, $9::text::timestamptz)"#;
pub(crate) const UPDATE_SCOPED_OWNERSHIP_SQL: &str = r#"UPDATE public."creator_work_scoped_write_policy" SET "ownership" = $3::jsonb WHERE "workId" = $1::text AND "policyVersion" = $2::int4"#;

const WORK_ACCESS_DENIED_MSG: &str = "이 원고에 접근할 수 없어요.";
const RECEIPT_CONFLICT_MSG: &str = "같은 저장 ID의 다른 변경을 적용할 수 없어요.";

#[derive(Debug, Clone)]
pub struct ScopedReceipt {
    pub actor_user_id: String,
    #[allow(dead_code)]
    pub request_hash: String,
    pub policy_version: i32,
    pub target_ids: Vec<String>,
    #[allow(dead_code)]
    pub response: Value,
}

pub fn scoped_request_hash(value: &Value) -> String {
    sha256_hex(canonical_json(value).as_bytes())
}

pub async fn load_scoped_receipt_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    actor_user_id: &str,
    kind: &str,
    mutation_id: &str,
    request_hash: &str,
) -> Result<Option<ScopedReceipt>, PgRwError> {
    let rows = tx
        .query(SELECT_SCOPED_RECEIPT_SQL, &[&work_id, &kind, &mutation_id])
        .await
        .map_err(map_creator_pg_error)?;
    let Some(row) = rows.first() else {
        return Ok(None);
    };
    let row_actor: String = row.try_get(0).map_err(decode_err)?;
    let row_hash: String = row.try_get(1).map_err(decode_err)?;
    let policy_version: i32 = row.try_get(2).map_err(decode_err)?;
    let target_ids_val: Value = row.try_get(3).map_err(decode_err)?;
    let response: Value = row.try_get(4).map_err(decode_err)?;
    if rows.len() != 1 || row_actor != actor_user_id || row_hash != request_hash {
        return Err(PgRwError::Conflict {
            code: None,
            message: RECEIPT_CONFLICT_MSG.to_string(),
            details: None,
        });
    }
    if policy_version < 1 {
        return Err(PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()));
    }
    let target_ids = target_ids_val
        .as_array()
        .and_then(|arr| arr.iter().map(|v| v.as_str().map(str::to_string)).collect())
        .ok_or_else(|| PgRwError::Forbidden(WORK_ACCESS_DENIED_MSG.to_string()))?;
    Ok(Some(ScopedReceipt {
        actor_user_id: row_actor,
        request_hash: row_hash,
        policy_version,
        target_ids,
        response,
    }))
}

pub fn assert_scoped_write_replay(
    auth: &ScopedAuthorization,
    actor_user_id: &str,
    receipt: Option<&ScopedReceipt>,
) -> Result<(), ScopedWriteDeniedCode> {
    if !auth.requires_effect_admission() {
        return Ok(());
    }
    let Some(receipt) = receipt else {
        return Err(ScopedWriteDeniedCode::Policy);
    };
    if receipt.actor_user_id != actor_user_id
        || receipt.policy_version != auth.policy.version
        || receipt
            .target_ids
            .iter()
            .any(|id| !auth.target_ids.contains(id))
    {
        return Err(ScopedWriteDeniedCode::Policy);
    }
    Ok(())
}

pub async fn persist_scoped_creations_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    auth: &ScopedAuthorization,
    created: &[ScopedEntityDecl],
) -> Result<(), PgRwError> {
    if created.is_empty() || !auth.requires_effect_admission() {
        return Ok(());
    }
    let mut ownership = auth.policy.ownership.clone();
    for entry in created {
        let page_id = auth.targets.iter().find_map(|t| {
            (t.pointer("/definition/id").and_then(Value::as_str) == Some(entry.target_id.as_str()))
                .then(|| t.pointer("/definition/pageId").and_then(Value::as_str))
                .flatten()
        });
        let key = scoped_entity_key(&entry.kind, &entry.id, page_id)
            .map_err(ScopedWriteDeniedCode::into_pg_error)?;
        if ownership.contains_key(&key) {
            return Err(ScopedWriteDeniedCode::Context.into_pg_error());
        }
        ownership.insert(key, entry.target_id.clone());
    }
    let json_ownership = serde_json::to_value(&ownership).map_err(|_| {
        PgRwError::Unavailable("제한 편집 귀속 정보를 직렬화하지 못했어요.".into())
    })?;
    tx.execute(
        UPDATE_SCOPED_OWNERSHIP_SQL,
        &[&work_id, &auth.policy.version, &json_ownership],
    )
    .await
    .map_err(map_creator_pg_error)?;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
pub async fn record_scoped_receipt_tx(
    tx: &Transaction<'_>,
    work_id: &str,
    actor_user_id: &str,
    auth: &ScopedAuthorization,
    kind: &str,
    mutation_id: &str,
    request_hash: &str,
    target_ids: &[String],
    response: &Value,
) -> Result<(), PgRwError> {
    if !auth.requires_effect_admission() {
        return Ok(());
    }
    let now_iso = format_iso8601_utc(auth.now_ms.max(0) as u64);
    let target_ids_json = json!(target_ids);
    tx.execute(
        INSERT_SCOPED_RECEIPT_SQL,
        &[
            &work_id,
            &kind,
            &mutation_id,
            &actor_user_id,
            &request_hash,
            &auth.policy.version,
            &target_ids_json,
            response,
            &now_iso,
        ],
    )
    .await
    .map_err(map_creator_pg_error)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use super::*;
    use crate::pg_rw::creator::bg3d_bundles_auth::{ScopedPolicy, ScopedWorkAccess};
    use crate::pg_rw::creator::{
        assert_no_bare_for_update_on_join, assert_no_runtime_ddl,
        assert_no_secret_or_object_path_projection, assert_sequential_placeholders,
    };

    #[test]
    fn receipt_sql_is_safe_and_replay_rejects_foreign_stale_or_out_of_scope() {
        for (sql, n) in [
            (SELECT_SCOPED_RECEIPT_SQL, 3),
            (INSERT_SCOPED_RECEIPT_SQL, 9),
            (UPDATE_SCOPED_OWNERSHIP_SQL, 3),
        ] {
            assert_no_runtime_ddl(sql);
            assert_no_secret_or_object_path_projection(sql);
            assert_sequential_placeholders(sql, n);
            assert_no_bare_for_update_on_join(sql);
        }

        let auth = ScopedAuthorization {
            work: ScopedWorkAccess {
                view: true,
                edit: false,
                authorization_expires_at_ms: None,
                owner_user_id: "owner".into(),
                revision: 1,
                work_doc: json!({ "pagesList": [] }),
                work_now_ms: 1000,
            },
            policy: ScopedPolicy {
                version: 3,
                targets: vec![],
                grants: vec![],
                ownership: BTreeMap::new(),
                role_pipeline: None,
            },
            targets: vec![],
            target_ids: BTreeSet::from(["t1".to_string()]),
            grants: vec![],
            context: Some(json!({ "version": 1 })),
            mapped_full: None,
            now_ms: 1000,
        };
        let valid_receipt = ScopedReceipt {
            actor_user_id: "actor-1".into(),
            request_hash: scoped_request_hash(&json!({ "a": 1, "b": 2 })),
            policy_version: 3,
            target_ids: vec!["t1".into()],
            response: json!({ "sequence": "1" }),
        };
        assert!(assert_scoped_write_replay(&auth, "actor-1", Some(&valid_receipt)).is_ok());
        assert_eq!(
            assert_scoped_write_replay(&auth, "actor-1", None),
            Err(ScopedWriteDeniedCode::Policy)
        );
        assert_eq!(
            assert_scoped_write_replay(&auth, "actor-2", Some(&valid_receipt)),
            Err(ScopedWriteDeniedCode::Policy)
        );
        let stale = ScopedReceipt {
            policy_version: 2,
            ..valid_receipt.clone()
        };
        assert_eq!(
            assert_scoped_write_replay(&auth, "actor-1", Some(&stale)),
            Err(ScopedWriteDeniedCode::Policy)
        );
        let out_of_scope = ScopedReceipt {
            target_ids: vec!["t1".into(), "t2".into()],
            ..valid_receipt
        };
        assert_eq!(
            assert_scoped_write_replay(&auth, "actor-1", Some(&out_of_scope)),
            Err(ScopedWriteDeniedCode::Policy)
        );
    }
}
