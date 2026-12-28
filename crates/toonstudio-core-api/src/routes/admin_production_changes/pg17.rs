#![forbid(unsafe_code)]
//! 관리자 제작 변경 요청 원장(`/api/admin/production-changes*`) PG 17 직접 R/W 핸들러.
//! 모든 `PgRwPool` 호출은 동기 실행하며 multipart 파싱 및 오브젝트 저장소 HTTP 호출 동안 PG 트랜잭션을 보유하지 않는다.

use serde_json::{json, Value};

use crate::crypto::{random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::pg_rw::{admin_production_changes as pg_pc, PgRwError, PgRwPool};
use crate::pg_tls::redact_pg_error_text;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use super::capture_inspect::{parse_multipart_capture, validate_capture};
use super::capture_storage::{
    capture_storage_unavailable, CaptureObjectRef, CaptureStorageBackend,
    CONTRACT_PRIVATE_OBJECT_V2,
};
use super::transitions::{create_record, transition_record, update_record};
use super::workflow::{canonical_digest, validate_data, WorkflowActor, STATUSES};
use super::{
    bad_request, check_exact_keys, check_positive_version, check_uuid, conflict,
    parse_json_bounded, with_no_store, with_no_store_err, CAPTURE_BASE, DOMAIN_NAME,
    PRIVATE_NO_STORE,
};

fn log_pg_rw_error(kind: &str, message: &str) {
    let redacted = redact_pg_error_text(message, "");
    eprintln!(
        "{}",
        json!({
            "level": "error",
            "event": "pg17_admin_production_changes_error",
            "kind": kind,
            "message": redacted,
        })
    );
}

fn map_pg_rw_error(err: PgRwError) -> ApiError {
    let mapped = match err {
        PgRwError::Unauthorized(m) => ApiError::unauthorized(None, &m),
        PgRwError::Forbidden(m) => ApiError::forbidden(&m),
        PgRwError::NotFound(m) => ApiError::not_found(&m),
        PgRwError::BadRequest(m) => ApiError::bad_request(&m),
        PgRwError::Conflict {
            code,
            message,
            details,
        } => ApiError::conflict(
            code.as_deref().unwrap_or("production_changes_conflict"),
            &message,
            details,
        ),
        PgRwError::RateLimited(m) => ApiError::new(
            429,
            json!({ "statusCode": 429, "error": "Too Many Requests", "message": m }),
        ),
        PgRwError::Unavailable(msg) => {
            log_pg_rw_error("unavailable", &msg);
            database_unavailable_503(DOMAIN_NAME)
        }
        PgRwError::InvalidConfig(msg) => {
            log_pg_rw_error("invalid_config", &msg);
            database_unavailable_503(DOMAIN_NAME)
        }
    };
    with_no_store_err(mapped)
}

fn require_uid(ctx: &RequestContext) -> Result<&str, ApiError> {
    ctx.auth_user
        .as_ref()
        .map(|s| s.user_id.as_str())
        .filter(|id| !id.trim().is_empty() && id.encode_utf16().count() <= 256 && !id.contains('\0'))
        .ok_or_else(|| with_no_store_err(ApiError::unauthorized(None, pg_pc::LOGIN_REQUIRED_MESSAGE)))
}

fn to_workflow_actor(actor: &pg_pc::ProductionChangeActor) -> WorkflowActor {
    WorkflowActor {
        user_id: actor.user_id.clone(),
        display_name: actor.display_name.clone(),
    }
}

fn build_created_doc(
    normalized: &Value,
    request_id: &str,
    actor: &pg_pc::ProductionChangeActor,
    now_iso: &str,
    now_ms: u64,
) -> Result<Value, PgRwError> {
    let wf_actor = to_workflow_actor(actor);
    let mut record = create_record(normalized, &wf_actor, now_ms).map_err(PgRwError::BadRequest)?;
    let prefix = request_id.get(..8).unwrap_or(request_id).to_ascii_uppercase();
    record["id"] = json!(request_id);
    record["code"] = json!(format!("CR-{prefix}"));
    record["createdAt"] = json!(now_iso);
    record["updatedAt"] = json!(now_iso);
    if let Some(entry) = record["history"].as_array_mut().and_then(|h| h.first_mut()) {
        entry["at"] = json!(now_iso);
    }
    Ok(record)
}

fn verify_uploaded_capture_ref(reference: &Value, bytes: &[u8], mime: &str) -> Result<(), ApiError> {
    let unavailable = || with_no_store_err(capture_storage_unavailable());
    let expected_digest = format!("sha256:{}", sha256_hex(bytes));
    let obj = reference.as_object().ok_or_else(unavailable)?;
    let has_provider = obj
        .get("providerId")
        .and_then(Value::as_str)
        .is_some_and(|s| !s.trim().is_empty());
    if obj.get("contractVersion").and_then(Value::as_str) != Some(CONTRACT_PRIVATE_OBJECT_V2)
        || !has_provider
        || obj.get("purpose").and_then(Value::as_str) != Some("derived")
        || obj.get("digest").and_then(Value::as_str) != Some(expected_digest.as_str())
        || obj.get("byteLength").and_then(Value::as_u64) != Some(bytes.len() as u64)
        || obj.get("contentType").and_then(Value::as_str) != Some(mime)
    {
        return Err(unavailable());
    }
    Ok(())
}

fn verify_capture_read_ref(
    reference: &Value,
    row_content_type: &str,
    row_byte_length: i32,
) -> Result<(), ApiError> {
    let unavailable = || with_no_store_err(database_unavailable_503(DOMAIN_NAME));
    if !pg_pc::CAPTURE_ALLOWED_CONTENT_TYPES.contains(&row_content_type) {
        return Err(unavailable());
    }
    let expected_len = usize::try_from(row_byte_length)
        .ok()
        .filter(|&n| n > 0 && n <= pg_pc::CAPTURE_MAX_BYTES as usize)
        .ok_or_else(unavailable)?;
    let obj = reference.as_object().ok_or_else(unavailable)?;
    const ALLOWED_KEYS: &[&str] = &[
        "contractVersion",
        "providerId",
        "purpose",
        "digest",
        "objectPath",
        "byteLength",
        "contentType",
    ];
    if obj.keys().any(|k| !ALLOWED_KEYS.contains(&k.as_str())) {
        return Err(unavailable());
    }
    let version = obj.get("contractVersion").and_then(Value::as_str).unwrap_or("");
    let is_v1 = version == "toonspectrum.supabase-object-storage.v1";
    let is_v2 = version == CONTRACT_PRIVATE_OBJECT_V2
        || version == "toonstudio.private-object-storage.v2";
    if (!is_v1 && !is_v2)
        || (is_v1 && obj.contains_key("providerId"))
        || (is_v2
            && !obj
                .get("providerId")
                .and_then(Value::as_str)
                .is_some_and(|s| !s.trim().is_empty()))
    {
        return Err(unavailable());
    }
    let parsed: CaptureObjectRef =
        serde_json::from_value(reference.clone()).map_err(|_| unavailable())?;
    if parsed.purpose != "derived"
        || parsed.content_type != row_content_type
        || parsed.byte_length != expected_len
    {
        return Err(unavailable());
    }
    Ok(())
}

pub(super) fn handle(
    state: &CoreState,
    pool: &PgRwPool,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    let segs: Vec<&str> = req
        .path
        .split('/')
        .filter(|s| !s.is_empty())
        .skip(3)
        .collect();
    let is_read = req.method.is_read_only();
    let is_post = req.method == HttpMethod::Post;

    match (segs.as_slice(), is_read, is_post) {
        ([], true, _) => {
            let uid = require_uid(ctx)?;
            let requests = pg_pc::list_requests(pool, uid).map_err(map_pg_rw_error)?;
            Ok(Some(with_no_store(HttpResponse::json(
                200,
                &json!({ "requests": requests }),
            ))))
        }
        ([], _, true) => {
            let uid = require_uid(ctx)?;
            // 본문 검증 전에 관리자 권한과 원장 준비 상태를 먼저 확인해 400/403 오라클을 막는다.
            pg_pc::assert_write_ready(pool, uid).map_err(map_pg_rw_error)?;
            let body = parse_json_bounded(req).map_err(with_no_store_err)?;
            check_exact_keys(&body, &["data", "mutationId"]).map_err(with_no_store_err)?;
            let mutation_id = check_uuid(
                body["mutationId"].as_str().unwrap_or(""),
                pg_pc::INVALID_REQUEST_ID_MESSAGE,
            )
            .map_err(with_no_store_err)?;
            let normalized = validate_data(&body["data"], unix_timestamp_ms() as i64)
                .map_err(|_| with_no_store_err(bad_request()))?;
            let digest = canonical_digest(&json!({
                "action": "create",
                "command": { "data": normalized, "mutationId": mutation_id },
            }));
            let request_id = random_uuid_v4().to_ascii_lowercase();
            let req_id_for_doc = request_id.clone();
            let created = pg_pc::create_request(
                pool,
                uid,
                &request_id,
                &mutation_id,
                &digest,
                move |actor, now_iso, now_ms| {
                    build_created_doc(&normalized, &req_id_for_doc, actor, now_iso, now_ms)
                },
            )
            .map_err(map_pg_rw_error)?;
            Ok(Some(with_no_store(HttpResponse::json(
                201,
                &json!({ "request": created }),
            ))))
        }
        ([seg], _, true) if seg.eq_ignore_ascii_case("captures") => {
            let uid = require_uid(ctx)?;
            // multipart 파싱 및 R2/B2/Supabase PUT 전에 권한·원장 준비를 확인해 고아 오브젝트를 막는다.
            pg_pc::assert_write_ready(pool, uid).map_err(map_pg_rw_error)?;
            let upload = parse_multipart_capture(req).map_err(with_no_store_err)?;
            let _dims = validate_capture(&upload).map_err(with_no_store_err)?;
            let byte_length = i32::try_from(upload.bytes.len())
                .map_err(|_| with_no_store_err(capture_storage_unavailable()))?;
            let backend = CaptureStorageBackend::from_env()
                .ok_or_else(|| with_no_store_err(capture_storage_unavailable()))?;
            let id = random_uuid_v4().to_ascii_lowercase();
            let control_metadata = json!({
                "documentId": DOMAIN_NAME,
                "operationId": id,
                "labels": { "scope": "verification-capture" },
            })
            .to_string();
            let reference = backend
                .upload_immutable_v2(
                    state,
                    "derived",
                    &upload.bytes,
                    &upload.mime,
                    &control_metadata,
                )
                .map_err(with_no_store_err)?;
            verify_uploaded_capture_ref(&reference, &upload.bytes, &upload.mime)?;
            pg_pc::save_capture(pool, uid, &id, &reference, &upload.mime, byte_length)
                .map_err(map_pg_rw_error)?;
            Ok(Some(with_no_store(HttpResponse::json(
                201,
                &json!({ "url": format!("{CAPTURE_BASE}{id}") }),
            ))))
        }
        ([seg, id], true, _) if seg.eq_ignore_ascii_case("captures") => {
            let uid = require_uid(ctx)?;
            let Some((reference, row_content_type, row_byte_length)) =
                pg_pc::read_capture(pool, uid, id).map_err(map_pg_rw_error)?
            else {
                return Err(with_no_store_err(ApiError::not_found(
                    "저장된 캡처를 찾을 수 없어요.",
                )));
            };
            verify_capture_read_ref(&reference, &row_content_type, row_byte_length)?;
            let backend = CaptureStorageBackend::from_env()
                .ok_or_else(|| with_no_store_err(capture_storage_unavailable()))?;
            let (signed_url, signed_expires_at_ms) = backend
                .signed_read_url_v2(state, &reference, 60)
                .map_err(with_no_store_err)?;
            if signed_expires_at_ms <= unix_timestamp_ms() {
                return Err(with_no_store_err(capture_storage_unavailable()));
            }
            let mut res = HttpResponse::redirect(&signed_url);
            res.set_header("Cache-Control", PRIVATE_NO_STORE);
            res.set_header("X-Content-Type-Options", "nosniff");
            res.set_header("Referrer-Policy", "no-referrer");
            Ok(Some(res))
        }
        ([id, act], _, true) if act.eq_ignore_ascii_case("save") => {
            let uid = require_uid(ctx)?;
            pg_pc::assert_write_ready(pool, uid).map_err(map_pg_rw_error)?;
            let req_id =
                check_uuid(id, pg_pc::INVALID_REQUEST_ID_MESSAGE).map_err(with_no_store_err)?;
            let body = parse_json_bounded(req).map_err(with_no_store_err)?;
            check_exact_keys(&body, &["data", "expectedVersion", "mutationId"])
                .map_err(with_no_store_err)?;
            let expected =
                check_positive_version(&body["expectedVersion"]).map_err(with_no_store_err)?;
            let expected_i32 = i32::try_from(expected)
                .map_err(|_| with_no_store_err(conflict(pg_pc::VERSION_CONFLICT_MESSAGE)))?;
            let mutation_id = check_uuid(
                body["mutationId"].as_str().unwrap_or(""),
                pg_pc::INVALID_REQUEST_ID_MESSAGE,
            )
            .map_err(with_no_store_err)?;
            let normalized = validate_data(&body["data"], unix_timestamp_ms() as i64)
                .map_err(|_| with_no_store_err(bad_request()))?;
            let digest = canonical_digest(&json!({
                "action": "save",
                "id": req_id,
                "command": {
                    "data": normalized,
                    "expectedVersion": expected,
                    "mutationId": mutation_id,
                },
            }));
            let updated = pg_pc::mutate_request(
                pool,
                uid,
                &req_id,
                expected_i32,
                &mutation_id,
                &digest,
                "save",
                move |before, actor, _now_iso, now_ms| {
                    let wf_actor = to_workflow_actor(actor);
                    update_record(before, &normalized, &wf_actor, now_ms)
                        .map_err(PgRwError::BadRequest)
                },
            )
            .map_err(map_pg_rw_error)?;
            Ok(Some(with_no_store(HttpResponse::json(
                200,
                &json!({ "request": updated }),
            ))))
        }
        ([id, act], _, true) if act.eq_ignore_ascii_case("transition") => {
            let uid = require_uid(ctx)?;
            pg_pc::assert_write_ready(pool, uid).map_err(map_pg_rw_error)?;
            let req_id =
                check_uuid(id, pg_pc::INVALID_REQUEST_ID_MESSAGE).map_err(with_no_store_err)?;
            let body = parse_json_bounded(req).map_err(with_no_store_err)?;
            check_exact_keys(&body, &["status", "note", "expectedVersion", "mutationId"])
                .map_err(with_no_store_err)?;
            let expected =
                check_positive_version(&body["expectedVersion"]).map_err(with_no_store_err)?;
            let expected_i32 = i32::try_from(expected)
                .map_err(|_| with_no_store_err(conflict(pg_pc::VERSION_CONFLICT_MESSAGE)))?;
            let mutation_id = check_uuid(
                body["mutationId"].as_str().unwrap_or(""),
                pg_pc::INVALID_REQUEST_ID_MESSAGE,
            )
            .map_err(with_no_store_err)?;
            let status = body["status"]
                .as_str()
                .filter(|s| STATUSES.contains(s))
                .ok_or_else(|| with_no_store_err(bad_request()))?
                .to_string();
            let note = body["note"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.contains('\0') && s.encode_utf16().count() <= 4000)
                .ok_or_else(|| with_no_store_err(bad_request()))?
                .to_string();
            let digest = canonical_digest(&json!({
                "action": "transition",
                "id": req_id,
                "command": {
                    "status": status,
                    "note": note,
                    "expectedVersion": expected,
                    "mutationId": mutation_id,
                },
            }));
            let updated = pg_pc::mutate_request(
                pool,
                uid,
                &req_id,
                expected_i32,
                &mutation_id,
                &digest,
                "transition",
                move |before, actor, _now_iso, now_ms| {
                    let wf_actor = to_workflow_actor(actor);
                    transition_record(before, &status, &note, &wf_actor, now_ms)
                        .map_err(PgRwError::BadRequest)
                },
            )
            .map_err(map_pg_rw_error)?;
            Ok(Some(with_no_store(HttpResponse::json(
                200,
                &json!({ "request": updated }),
            ))))
        }
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::http_types::parse_request_target;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::storage::InMemoryStorage;
    use bytes::Bytes;
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};

    fn has_private_no_store(err: &ApiError) -> bool {
        err.headers
            .iter()
            .any(|(k, v)| k.eq_ignore_ascii_case("cache-control") && v == PRIVATE_NO_STORE)
    }

    fn mk_req(method: HttpMethod, target: &str) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        HttpRequest {
            method,
            raw_target: target.into(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers: vec![],
            body: Bytes::from_static(b"not-valid-payload"),
        }
    }

    fn mk_ctx(uid: Option<&str>) -> RequestContext {
        RequestContext {
            request_id: "req-pc-pg17".into(),
            auth_user: uid.map(|u| VerifiedSession {
                user_id: u.into(),
                session_version: 1,
                expires_at_ms: 9_999_999_999_999,
            }),
            auth_source: None,
        }
    }

    fn closed_pool(secret: &str) -> PgRwPool {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let port = listener.local_addr().expect("local addr").port();
        drop(listener);
        PgRwPool::from_settings(&PgReadSettings {
            dsn: format!("postgres://pcuser:{secret}@127.0.0.1:{port}/toonstudio?sslmode=disable"),
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        })
        .expect("closed-port pool")
    }

    #[test]
    fn pg17_fails_closed_when_pool_missing_and_never_falls_back_to_memory() {
        let mut cfg = ServerConfig::from_env_map(|_| None).expect("default cfg");
        cfg.rust_pg17_domains.insert(DOMAIN_NAME.into());
        assert!(cfg.is_pg17_domain_enabled(DOMAIN_NAME));
        let state = CoreState::with_storage(
            cfg,
            Arc::new(InMemoryStorage::new()),
            "in-memory-test",
        );
        let ledger = Mutex::new(super::super::ProductionChanges::default());
        for (method, path) in [
            (HttpMethod::Get, "/api/admin/production-changes"),
            (HttpMethod::Post, "/api/admin/production-changes/captures"),
        ] {
            let err = super::super::handle(&state, &ledger, &mk_req(method, path), &mk_ctx(Some("admin1")))
                .err()
                .expect("expected 503 when pg_rw is None");
            assert_eq!(err.status, 503);
            assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE");
            assert_eq!(err.body["capability"], DOMAIN_NAME);
            assert!(has_private_no_store(&err));
        }
    }

    #[test]
    fn pg17_enforces_anon_401_and_redacted_closed_port_503_with_private_no_store() {
        let secret = "pcHiddenSecretPw";
        let pool = closed_pool(secret);
        let state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).expect("default cfg"),
            Arc::new(InMemoryStorage::new()),
            "in-memory-test",
        );
        let sample_id = "11111111-2222-4333-8444-555555555555";
        let routes = [
            (HttpMethod::Get, "/api/admin/production-changes".to_string()),
            (HttpMethod::Head, "/api/admin/production-changes".to_string()),
            (HttpMethod::Post, "/api/admin/production-changes".to_string()),
            (HttpMethod::Post, "/api/admin/production-changes/captures".to_string()),
            (HttpMethod::Get, format!("/api/admin/production-changes/captures/{sample_id}")),
            (HttpMethod::Post, format!("/api/admin/production-changes/{sample_id}/save")),
            (HttpMethod::Post, format!("/api/admin/production-changes/{sample_id}/transition")),
        ];
        for (method, path) in &routes {
            for uid in [None, Some("   ")] {
                let err = handle(&state, &pool, &mk_req(method.clone(), path), &mk_ctx(uid))
                    .err()
                    .expect("expected 401");
                assert_eq!(err.status, 401, "{path}");
                assert!(has_private_no_store(&err), "{path}");
            }
            let err = handle(&state, &pool, &mk_req(method.clone(), path), &mk_ctx(Some("admin1")))
                .err()
                .expect("expected 503");
            assert_eq!(err.status, 503, "{path}");
            assert_eq!(err.body["code"], "DATABASE_UNAVAILABLE", "{path}");
            assert_eq!(err.body["capability"], DOMAIN_NAME, "{path}");
            assert!(has_private_no_store(&err), "{path}");
            let body_text = err.body.to_string();
            assert!(!body_text.contains(secret), "{path}");
            assert!(!body_text.contains("127.0.0.1"), "{path}");
        }
        assert!(matches!(
            handle(&state, &pool, &mk_req(HttpMethod::Delete, "/api/admin/production-changes"), &mk_ctx(None)),
            Ok(None)
        ));
    }

    #[test]
    fn pg17_maps_errors_and_verifies_capture_and_created_doc_contracts() {
        let mapped_cases = [
            (PgRwError::Unauthorized("u".into()), 401),
            (PgRwError::Forbidden("f".into()), 403),
            (PgRwError::NotFound("n".into()), 404),
            (PgRwError::BadRequest("b".into()), 400),
            (PgRwError::Conflict { code: None, message: "c".into(), details: None }, 409),
            (PgRwError::RateLimited("r".into()), 429),
            (PgRwError::Unavailable(concat!("postgres", "://", "u:pwSecret@db:5432/app").into()), 503),
            (PgRwError::InvalidConfig(concat!("postgres", "://", "u:pwSecret@db:5432/app").into()), 503),
        ];
        for (input, status) in mapped_cases {
            let err = map_pg_rw_error(input);
            assert_eq!(err.status, status);
            assert!(has_private_no_store(&err));
            assert!(!err.body.to_string().contains("pwSecret"));
        }

        let payload = b"png-bytes";
        let hex = sha256_hex(payload);
        let good_ref = json!({
            "contractVersion": CONTRACT_PRIVATE_OBJECT_V2,
            "providerId": "cloudflare-r2",
            "purpose": "derived",
            "digest": format!("sha256:{hex}"),
            "objectPath": format!("sha256/{}/{hex}", &hex[..2]),
            "byteLength": payload.len(),
            "contentType": "image/png",
        });
        assert!(verify_uploaded_capture_ref(&good_ref, payload, "image/png").is_ok());
        assert!(verify_capture_read_ref(&good_ref, "image/png", payload.len() as i32).is_ok());

        let mut bad_v1 = good_ref.clone();
        bad_v1["contractVersion"] = json!("toonspectrum.supabase-object-storage.v1");
        assert!(verify_uploaded_capture_ref(&bad_v1, payload, "image/png").is_err());
        assert_eq!(
            verify_capture_read_ref(&bad_v1, "image/png", payload.len() as i32)
                .expect_err("v1 with providerId must fail")
                .status,
            503
        );
        if let Some(map) = bad_v1.as_object_mut() {
            map.remove("providerId");
        }
        assert!(verify_capture_read_ref(&bad_v1, "image/png", payload.len() as i32).is_ok());

        let mut extra_field = good_ref.clone();
        extra_field["unexpected"] = json!(true);
        assert_eq!(
            verify_capture_read_ref(&extra_field, "image/png", payload.len() as i32)
                .expect_err("unknown field must fail")
                .status,
            503
        );

        let ct_err = verify_capture_read_ref(&good_ref, "image/webp", payload.len() as i32)
            .expect_err("content type mismatch");
        assert_eq!(ct_err.status, 503);
        assert!(has_private_no_store(&ct_err));

        let len_err = verify_capture_read_ref(&good_ref, "image/png", payload.len() as i32 + 1)
            .expect_err("byte length mismatch");
        assert_eq!(len_err.status, 503);
        assert!(has_private_no_store(&len_err));

        let req_id = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
        let actor = pg_pc::ProductionChangeActor {
            user_id: "admin1".into(),
            display_name: "관리자".into(),
        };
        let data = validate_data(&super::super::tests::sample_data(), 1_760_000_000_000).expect("data");
        let doc = build_created_doc(&data, req_id, &actor, "2026-12-27T09:00:00.000Z", 1_798_362_000_000)
            .expect("created doc");
        assert_eq!(doc["id"], req_id);
        assert_eq!(doc["code"], "CR-AAAAAAAA");
        assert_eq!(doc["createdAt"], "2026-12-27T09:00:00.000Z");
        assert_eq!(doc["history"][0]["at"], "2026-12-27T09:00:00.000Z");
    }
}
