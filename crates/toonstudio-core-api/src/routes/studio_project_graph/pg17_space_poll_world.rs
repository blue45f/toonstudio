#![forbid(unsafe_code)]
//! 공간 투표(2) · 가상 월드 발행(2) PostgreSQL 17 직접 R/W 라우트 핸들러.

use std::collections::BTreeSet;

use serde_json::{json, Value};

use super::pg17::{
    map_pg_err, no_store_json, parse_json_object_no_store, require_idempotency_key_no_store,
    require_pg17_actor, with_no_store_err,
};
use super::world_and_poll::{validate_world_manifest, validate_world_scope};
use super::{canonical_sha256, is_uuid, new_id, now_iso, require_entity_id, CACHE_POLL_NO_STORE};
use crate::crypto::{random_uuid_v4, sha256_hex};
use crate::http_types::{HttpRequest, HttpResponse};
use crate::pg_rw::studio_project_graph::world_and_sessions::{
    self as pg_world, CreateSpacePollInput, PublishWorldInput, SpacePollSnapshot,
};
use crate::pg_rw::PgRwPool;
use crate::security_middleware::{ApiError, RequestContext};

const DEFAULT_POLL_CLOSES_IN_MS: i64 = 86_400_000;

fn poll_res(value: &Value) -> HttpResponse {
    let mut res = HttpResponse::json(200, value);
    res.set_header("Cache-Control", CACHE_POLL_NO_STORE);
    res
}

fn poll_dto(s: &SpacePollSnapshot) -> Value {
    let poll = s.poll_id.as_ref().map(|id| {
        let options: Vec<Value> = s
            .options
            .iter()
            .map(|o| {
                json!({
                    "text": o.text,
                    "count": o.count,
                    "voters": if s.anonymous { &[] as &[String] } else { o.voters.as_slice() },
                })
            })
            .collect();
        json!({
            "id": id,
            "question": s.question,
            "anonymous": s.anonymous,
            "closed": s.closed,
            "expired": s.expired,
            "createdByName": s.creator_name,
            "createdAt": s.created_at,
            "deadline": s.deadline,
            "options": options,
        })
    });
    json!({
        "canCreate": s.can_create,
        "canClose": s.can_close,
        "canVote": s.can_vote,
        "didVote": s.did_vote,
        "poll": poll,
    })
}

pub(super) fn get_space_poll(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let world = match req.query_first("world") {
        None => "default".to_string(),
        Some(r) => validate_world_scope(r).map_err(with_no_store_err)?,
    };
    let snap = pg_world::get_current_space_poll(pool, &actor.id, wid, &world).map_err(map_pg_err)?;
    Ok(poll_res(&poll_dto(&snap)))
}

pub(super) fn mutate_space_poll(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let body = parse_json_object_no_store(req)?;
    let world = validate_world_scope(
        body.get("world").and_then(Value::as_str).unwrap_or("default"),
    )
    .map_err(with_no_store_err)?;
    let action = body
        .get("action")
        .and_then(Value::as_str)
        .filter(|a| matches!(*a, "create" | "vote" | "close"))
        .ok_or_else(|| {
            with_no_store_err(ApiError::bad_request(
                "action은 create, vote, close 중 하나여야 해요.",
            ))
        })?;
    let req_hash = canonical_sha256(&Value::Object(body.clone()));

    match action {
        "create" => {
            let poll_id = match body.get("id") {
                None => random_uuid_v4(),
                Some(v) => v
                    .as_str()
                    .filter(|s| is_uuid(s))
                    .ok_or_else(|| with_no_store_err(ApiError::bad_request("poll id는 UUID 형식이어야 해요.")))?
                    .to_string(),
            };
            let previous_id = match body.get("previousId") {
                None | Some(Value::Null) => None,
                Some(v) => Some(
                    v.as_str()
                        .filter(|s| is_uuid(s))
                        .ok_or_else(|| with_no_store_err(ApiError::bad_request("previousId는 UUID 형식이어야 해요.")))?
                        .to_string(),
                ),
            };
            let question = body
                .get("question")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 200)
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("question은 1~200자여야 해요.")))?
                .to_string();
            let raw_opts = body
                .get("options")
                .and_then(Value::as_array)
                .filter(|a| (2..=6).contains(&a.len()))
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("options는 2~6개의 항목이어야 해요.")))?;
            let mut seen = BTreeSet::new();
            let mut options = Vec::with_capacity(raw_opts.len());
            for item in raw_opts {
                let t = item
                    .as_str()
                    .map(str::trim)
                    .filter(|s| !s.is_empty() && s.chars().count() <= 60)
                    .ok_or_else(|| with_no_store_err(ApiError::bad_request("각 선택지는 1~60자여야 해요.")))?;
                if !seen.insert(t.to_string()) {
                    return Err(with_no_store_err(ApiError::bad_request("선택지는 중복될 수 없어요.")));
                }
                options.push(t.to_string());
            }
            let anonymous = match body.get("anonymous") {
                None => false,
                Some(Value::Bool(b)) => *b,
                _ => return Err(with_no_store_err(ApiError::bad_request("anonymous는 불리언이어야 해요."))),
            };
            let closes_in_ms = match body.get("closesInMs") {
                None | Some(Value::Null) => DEFAULT_POLL_CLOSES_IN_MS,
                Some(v) => v
                    .as_i64()
                    .filter(|&ms| (1_000..=86_400_000).contains(&ms))
                    .ok_or_else(|| {
                        with_no_store_err(ApiError::bad_request("closesInMs는 1000~86400000 범위여야 해요."))
                    })?,
            };
            let _replayed = pg_world::create_space_poll(
                pool,
                &actor.id,
                CreateSpacePollInput {
                    poll_id,
                    work_id: wid.to_string(),
                    world: world.clone(),
                    question,
                    options,
                    anonymous,
                    previous_id,
                    request_hash: req_hash,
                    closes_in_ms,
                },
            )
            .map_err(map_pg_err)?;
        }
        "vote" => {
            let poll_id = body
                .get("id")
                .and_then(Value::as_str)
                .filter(|s| is_uuid(s))
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("id는 UUID 형식이어야 해요.")))?;
            let option_index = body
                .get("optionIndex")
                .and_then(Value::as_i64)
                .filter(|&i| (0..=5).contains(&i))
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("optionIndex가 올바르지 않아요.")))?
                as i16;
            let _replayed =
                pg_world::vote_space_poll(pool, &actor.id, wid, &world, poll_id, option_index)
                    .map_err(map_pg_err)?;
        }
        _ => {
            let poll_id = body
                .get("id")
                .and_then(Value::as_str)
                .filter(|s| is_uuid(s))
                .ok_or_else(|| with_no_store_err(ApiError::bad_request("id는 UUID 형식이어야 해요.")))?;
            pg_world::close_space_poll(pool, &actor.id, wid, &world, poll_id).map_err(map_pg_err)?;
        }
    }

    let snap = pg_world::get_current_space_poll(pool, &actor.id, wid, &world).map_err(map_pg_err)?;
    Ok(poll_res(&poll_dto(&snap)))
}

pub(super) fn get_world(
    pool: &PgRwPool,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let summary = pg_world::get_current_world_publication(pool, &actor.id, wid).map_err(map_pg_err)?;
    let publication = summary.and_then(|s| s.receipt_response).unwrap_or(Value::Null);
    Ok(no_store_json(200, &json!({ "publication": publication })))
}

pub(super) fn publish_world(
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
    raw_wid: &str,
) -> Result<HttpResponse, ApiError> {
    let actor = require_pg17_actor(ctx)?;
    let wid = require_entity_id(raw_wid, "workId").map_err(with_no_store_err)?;
    let idem_key = require_idempotency_key_no_store(req)?;
    let body = parse_json_object_no_store(req)?;
    let expected_rev = match body.get("expectedPublishedRevisionId") {
        Some(Value::Null) => None,
        Some(Value::String(s)) => Some(
            require_entity_id(s, "expectedPublishedRevisionId")
                .map_err(with_no_store_err)?
                .to_string(),
        ),
        _ => {
            return Err(with_no_store_err(ApiError::bad_request(
                "expectedPublishedRevisionId는 문자열 또는 null이어야 해요.",
            )));
        }
    };
    let manifest = body
        .get("manifest")
        .cloned()
        .ok_or_else(|| with_no_store_err(ApiError::bad_request("manifest가 필요해요.")))?;
    validate_world_manifest(&manifest).map_err(with_no_store_err)?;

    let request_hash = canonical_sha256(&json!({ "workId": wid, "input": Value::Object(body) }));
    let idempotency_key_hash =
        canonical_sha256(&json!({ "contract": "studio-world-publish-key-v1", "key": idem_key }));
    let content_hash = canonical_sha256(&manifest);
    let payload_hash = sha256_hex(manifest.to_string().as_bytes());
    let revision_id = new_id("world-publication");
    let published_at = now_iso();
    let artifact_id = pg_world::world_artifact_id_for(wid);

    // SELECT_WORLD_PUBLICATION_RO_SQL이 `o.operation->>'idempotencyKeyHash'`로 영수증을 조인한다.
    let operation = json!({
        "idempotencyKeyHash": idempotency_key_hash,
        "contentHash": content_hash,
        "expectedPublishedRevisionId": expected_rev,
    });
    let receipt_response = json!({
        "contract": "studio-world-publication-v1",
        "workId": wid,
        "artifactId": artifact_id,
        "revisionId": revision_id,
        "previousPublishedRevisionId": expected_rev,
        "contentHash": content_hash,
        "publishedBy": actor.id,
        "publishedAt": published_at,
        "manifest": manifest,
    });

    let (publication, replayed) = pg_world::publish_world(
        pool,
        &actor.id,
        PublishWorldInput {
            work_id: wid.to_string(),
            project_id_if_new: new_id("world-project"),
            origin_revision_id_if_new: new_id("world-origin"),
            workspace_id_if_new: new_id("world-workspace"),
            revision_id,
            command_id: new_id("world-publish"),
            expected_published_revision_id: expected_rev,
            content_hash,
            payload_hash,
            request_hash,
            idempotency_key_hash,
            operation,
            receipt_response,
            published_at,
        },
    )
    .map_err(map_pg_err)?;

    Ok(no_store_json(
        200,
        &json!({ "publication": publication, "replayed": replayed }),
    ))
}
