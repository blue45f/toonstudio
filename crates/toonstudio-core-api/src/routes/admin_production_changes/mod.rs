#![forbid(unsafe_code)]
//! 관리자 제작 변경 요청 원장(`/api/admin/production-changes*`) 6개 엔드포인트 구현.

pub mod capture_inspect;
pub mod capture_storage;
mod pg17;
pub mod transitions;
pub mod workflow;

use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::{HttpMethod, HttpRequest, HttpResponse};
use crate::routes::domain_store::{run_ledger, Ledger};
use crate::routes::me_validation::is_valid_uuid;
use crate::routes::CoreState;
use crate::security_middleware::{database_unavailable_503, ApiError, RequestContext};

use capture_inspect::{parse_multipart_capture, validate_capture};
use capture_storage::{capture_storage_unavailable, CaptureObjectRef, CaptureStorageBackend};
use transitions::{create_record, transition_record, update_record};
use workflow::{
    canonical_digest, valid_stored_record, validate_data, WorkflowActor,
    PRODUCTION_CHANGE_RECORD_MAX_BYTES, STATUSES,
};

const DOMAIN_NAME: &str = "admin-production-changes";
const PRIVATE_NO_STORE: &str = "private, no-store";
const MAX_VERSION: u64 = 2_147_483_647;
const CAPTURE_BASE: &str = "/api/admin/production-changes/captures/";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AuditReceipt {
    id: String,
    request_id: String,
    version: u64,
    actor_id: String,
    mutation_id: String,
    request_digest: String,
    action: String,
    before_document: Option<Value>,
    after_document: Value,
    created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CaptureRecord {
    id: String,
    object: CaptureObjectRef,
    content_type: String,
    byte_length: usize,
    created_by: String,
    created_at: String,
}

#[derive(Default, Serialize, Deserialize)]
pub struct ProductionChanges {
    requests: BTreeMap<String, Value>,
    audits: Vec<AuditReceipt>,
    #[serde(default, with = "crate::routes::domain_store::pairs")]
    receipt_index: HashMap<(String, String), usize>,
    captures: BTreeMap<String, CaptureRecord>,
}

impl Ledger for ProductionChanges {
    const NAME: &'static str = "admin_production_changes";

    fn valid(&self) -> bool {
        self.requests
            .iter()
            .all(|(id, doc)| doc["id"] == *id && valid_stored_record(doc))
            && self.receipt_index.values().all(|&idx| idx < self.audits.len())
            && self
                .captures
                .iter()
                .all(|(id, c)| c.id == *id && is_valid_uuid(id) && c.byte_length > 0)
    }
}

pub(super) fn matches_path(normalized_lower_path: &str) -> bool {
    normalized_lower_path == "/api/admin/production-changes"
        || normalized_lower_path.starts_with("/api/admin/production-changes/")
}

fn bad_request() -> ApiError {
    ApiError::bad_request("변경 요청의 입력 형식과 버전·요청 ID를 확인해 주세요.")
}

fn conflict(message: &str) -> ApiError {
    ApiError::conflict("production_changes_conflict", message, None)
}

fn resolve_actor(
    state: &CoreState,
    ctx: &RequestContext,
    write: bool,
) -> Result<WorkflowActor, ApiError> {
    let session = ctx
        .auth_user
        .as_ref()
        .ok_or_else(|| ApiError::unauthorized(None, "로그인이 필요해요."))?;
    let id = session.user_id.as_str();
    if id.trim().is_empty() || id.len() > 256 {
        return Err(ApiError::unauthorized(None, "로그인이 필요해요."));
    }
    if !state.storage.is_ready() {
        return Err(database_unavailable_503(ProductionChanges::NAME));
    }
    let denied = || {
        ApiError::forbidden(
            "제작 변경 조회는 활성 관리자·운영자, 수정은 관리자 권한이 필요해요.",
        )
    };
    let actor = match state.domain_actor(ctx) {
        Ok(Some(a)) => a,
        Ok(None) => return Err(denied()),
        Err(e) if e.status == 403 => return Err(denied()),
        Err(e) => return Err(e),
    };
    if actor.role != "admin" && (write || actor.role != "operator") {
        return Err(denied());
    }
    let display_name = state
        .domain_profiles([actor.id.as_str()], false)?
        .get(&actor.id)
        .and_then(|p| p.name.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&actor.id)
        .chars()
        .take(240)
        .collect();
    Ok(WorkflowActor {
        user_id: actor.id,
        display_name,
    })
}

fn parse_json_bounded(req: &HttpRequest) -> Result<Value, ApiError> {
    if req.body.len() > PRODUCTION_CHANGE_RECORD_MAX_BYTES {
        return Err(ApiError::bad_request("변경 요청 본문은 2MiB 이하여야 해요."));
    }
    serde_json::from_slice(&req.body).map_err(|_| bad_request())
}

fn check_exact_keys(v: &Value, keys: &[&str]) -> Result<(), ApiError> {
    let obj = v.as_object().ok_or_else(bad_request)?;
    if obj.len() != keys.len() || !keys.iter().all(|k| obj.contains_key(*k)) {
        return Err(bad_request());
    }
    Ok(())
}

fn check_uuid(raw: &str, msg: &str) -> Result<String, ApiError> {
    if !is_valid_uuid(raw) {
        return Err(ApiError::bad_request(msg));
    }
    Ok(raw.to_string())
}

fn check_positive_version(v: &Value) -> Result<u64, ApiError> {
    v.as_u64()
        .filter(|n| (1..=9_007_199_254_740_991).contains(n))
        .ok_or_else(bad_request)
}

fn with_no_store(mut res: HttpResponse) -> HttpResponse {
    res.set_header("Cache-Control", PRIVATE_NO_STORE);
    res
}

fn with_no_store_err(mut err: ApiError) -> ApiError {
    err.headers
        .retain(|(k, _)| !k.eq_ignore_ascii_case("cache-control"));
    err.headers
        .push(("Cache-Control".into(), PRIVATE_NO_STORE.into()));
    err
}

impl ProductionChanges {
    fn list_sorted(&self) -> Value {
        let mut items: Vec<&Value> = self.requests.values().collect();
        items.sort_by(|a, b| {
            b["updatedAt"]
                .as_str()
                .unwrap_or("")
                .cmp(a["updatedAt"].as_str().unwrap_or(""))
                .then_with(|| {
                    a["id"]
                        .as_str()
                        .unwrap_or("")
                        .cmp(b["id"].as_str().unwrap_or(""))
                })
        });
        json!({ "requests": items })
    }

    fn replay_current(
        &self,
        actor_id: &str,
        mutation_id: &str,
        digest: &str,
    ) -> Result<Option<Value>, ApiError> {
        let Some(&idx) = self
            .receipt_index
            .get(&(actor_id.to_string(), mutation_id.to_string()))
        else {
            return Ok(None);
        };
        let prior = self
            .audits
            .get(idx)
            .ok_or_else(|| database_unavailable_503(Self::NAME))?;
        if prior.request_digest != digest {
            return Err(conflict(
                "같은 저장 요청 ID에 다른 내용이 전달됐어요. 입력을 보존하고 새 요청으로 저장해 주세요.",
            ));
        }
        let current = self
            .requests
            .get(&prior.request_id)
            .ok_or_else(|| ApiError::not_found("제작 변경 요청을 찾을 수 없어요."))?;
        Ok(Some(json!({ "request": current })))
    }

    #[allow(clippy::too_many_arguments)]
    fn record_audit(
        &mut self,
        actor: &WorkflowActor,
        mutation_id: &str,
        digest: &str,
        action: &str,
        before: Option<Value>,
        after: &Value,
        at: &str,
    ) {
        let idx = self.audits.len();
        self.audits.push(AuditReceipt {
            id: random_uuid_v4(),
            request_id: after["id"].as_str().unwrap_or("").to_string(),
            version: after["version"].as_u64().unwrap_or(1),
            actor_id: actor.user_id.clone(),
            mutation_id: mutation_id.to_string(),
            request_digest: digest.to_string(),
            action: action.to_string(),
            before_document: before,
            after_document: after.clone(),
            created_at: at.to_string(),
        });
        self.receipt_index
            .insert((actor.user_id.clone(), mutation_id.to_string()), idx);
    }

    fn create(
        &mut self,
        actor: &WorkflowActor,
        mutation_id: &str,
        normalized_data: &Value,
        digest: &str,
        now_ms: u64,
    ) -> Result<Value, ApiError> {
        if let Some(replayed) = self.replay_current(&actor.user_id, mutation_id, digest)? {
            return Ok(replayed);
        }
        let record = create_record(normalized_data, actor, now_ms)
            .map_err(|msg| ApiError::bad_request(&msg))?;
        let id = record["id"].as_str().unwrap_or("").to_string();
        let at = format_iso8601_utc(now_ms);
        self.requests.insert(id, record.clone());
        self.record_audit(actor, mutation_id, digest, "create", None, &record, &at);
        Ok(json!({ "request": record }))
    }

    #[allow(clippy::too_many_arguments)]
    fn mutate_existing(
        &mut self,
        actor: &WorkflowActor,
        id: &str,
        mutation_id: &str,
        expected_version: u64,
        action: &str,
        digest: &str,
        now_ms: u64,
        apply: impl FnOnce(&Value) -> Result<Value, String>,
    ) -> Result<Value, ApiError> {
        if let Some(replayed) = self.replay_current(&actor.user_id, mutation_id, digest)? {
            return Ok(replayed);
        }
        let before = self
            .requests
            .get(id)
            .cloned()
            .ok_or_else(|| ApiError::not_found("제작 변경 요청을 찾을 수 없어요."))?;
        let cur_ver = before["version"].as_u64().unwrap_or(0);
        if cur_ver != expected_version {
            return Err(conflict(
                "다른 관리자가 요청을 변경했어요. 현재 입력을 보존한 뒤 최신 요청을 다시 열어 주세요.",
            ));
        }
        if cur_ver >= MAX_VERSION {
            return Err(conflict(
                "버전 한도에 도달했어요. 기록을 보존한 뒤 후속 요청을 만들어 주세요.",
            ));
        }
        let after = apply(&before).map_err(|msg| ApiError::bad_request(&msg))?;
        let at = format_iso8601_utc(now_ms);
        self.requests.insert(id.to_string(), after.clone());
        self.record_audit(actor, mutation_id, digest, action, Some(before), &after, &at);
        Ok(json!({ "request": after }))
    }
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<ProductionChanges>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    if state.config.is_pg17_domain_enabled(DOMAIN_NAME) {
        let Some(pool) = state.pg_rw.as_deref() else {
            return Err(with_no_store_err(database_unavailable_503(DOMAIN_NAME)));
        };
        return pg17::handle(state, pool, req, ctx);
    }
    handle_in_memory(state, ledger, req, ctx).map_err(with_no_store_err)
}

fn handle_in_memory(
    state: &CoreState,
    ledger: &Mutex<ProductionChanges>,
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
            let _actor = resolve_actor(state, ctx, false)?;
            let out = run_ledger(state, ledger, true, |store| Ok(store.list_sorted()))?;
            Ok(Some(with_no_store(HttpResponse::json(200, &out))))
        }
        ([], _, true) => {
            let actor = resolve_actor(state, ctx, true)?;
            let body = parse_json_bounded(req)?;
            check_exact_keys(&body, &["data", "mutationId"])?;
            let mutation_id = check_uuid(
                body["mutationId"].as_str().unwrap_or(""),
                "유효한 요청 ID가 필요해요.",
            )?;
            let normalized = validate_data(&body["data"], unix_timestamp_ms() as i64)
                .map_err(|_| bad_request())?;
            let digest = canonical_digest(&json!({
                "action": "create",
                "command": { "data": normalized, "mutationId": mutation_id },
            }));
            let out = run_ledger(state, ledger, false, |store| {
                store.create(&actor, &mutation_id, &normalized, &digest, unix_timestamp_ms())
            })?;
            Ok(Some(with_no_store(HttpResponse::json(201, &out))))
        }
        ([seg], _, true) if seg.eq_ignore_ascii_case("captures") => {
            // 업로드 가드: multipart 파싱 전에 인증(401)·관리자 권한(403)을 먼저 확인한다.
            let actor = resolve_actor(state, ctx, true)?;
            let upload = parse_multipart_capture(req)?;
            let _dims = validate_capture(&upload)?;
            let backend =
                CaptureStorageBackend::from_env().ok_or_else(capture_storage_unavailable)?;
            let id = random_uuid_v4();
            let control_metadata = json!({
                "documentId": DOMAIN_NAME,
                "operationId": id,
                "labels": { "scope": "verification-capture" },
            })
            .to_string();
            let raw_ref = backend.upload_immutable_v2(
                state,
                "derived",
                &upload.bytes,
                &upload.mime,
                &control_metadata,
            )?;
            let reference: CaptureObjectRef =
                serde_json::from_value(raw_ref).map_err(|_| capture_storage_unavailable())?;
            let verified_actor = resolve_actor(state, ctx, true)?;
            if verified_actor.user_id != actor.user_id {
                return Err(ApiError::forbidden("권한이 변경되었어요."));
            }
            let record = CaptureRecord {
                id: id.clone(),
                object: reference,
                content_type: upload.mime,
                byte_length: upload.bytes.len(),
                created_by: verified_actor.user_id,
                created_at: format_iso8601_utc(unix_timestamp_ms()),
            };
            let out = run_ledger(state, ledger, false, |store| {
                store.captures.insert(id.clone(), record);
                Ok(json!({ "url": format!("{CAPTURE_BASE}{id}") }))
            })?;
            Ok(Some(with_no_store(HttpResponse::json(201, &out))))
        }
        ([seg, id], true, _) if seg.eq_ignore_ascii_case("captures") => {
            let _actor = resolve_actor(state, ctx, false)?;
            let cap_id = check_uuid(id, "유효한 요청 ID가 필요해요.")?;
            let raw = run_ledger(state, ledger, true, |store| {
                let rec = store
                    .captures
                    .get(&cap_id)
                    .ok_or_else(|| ApiError::not_found("저장된 캡처를 찾을 수 없어요."))?;
                serde_json::to_value(&rec.object)
                    .map_err(|_| database_unavailable_503(ProductionChanges::NAME))
            })?;
            let reference: CaptureObjectRef = serde_json::from_value(raw)
                .map_err(|_| database_unavailable_503(ProductionChanges::NAME))?;
            let backend =
                CaptureStorageBackend::from_env().ok_or_else(capture_storage_unavailable)?;
            let signed_url = backend.signed_read_url(state, &reference, 60)?;
            let mut res = HttpResponse::redirect(&signed_url);
            res.set_header("Cache-Control", "private, no-store");
            res.set_header("X-Content-Type-Options", "nosniff");
            res.set_header("Referrer-Policy", "no-referrer");
            Ok(Some(res))
        }
        ([id, act], _, true) if act.eq_ignore_ascii_case("save") => {
            let actor = resolve_actor(state, ctx, true)?;
            let req_id = check_uuid(id, "유효한 요청 ID가 필요해요.")?;
            let body = parse_json_bounded(req)?;
            check_exact_keys(&body, &["data", "expectedVersion", "mutationId"])?;
            let expected = check_positive_version(&body["expectedVersion"])?;
            let mutation_id = check_uuid(
                body["mutationId"].as_str().unwrap_or(""),
                "유효한 요청 ID가 필요해요.",
            )?;
            let normalized = validate_data(&body["data"], unix_timestamp_ms() as i64)
                .map_err(|_| bad_request())?;
            let digest = canonical_digest(&json!({
                "action": "save",
                "id": req_id,
                "command": {
                    "data": normalized,
                    "expectedVersion": expected,
                    "mutationId": mutation_id,
                },
            }));
            let out = run_ledger(state, ledger, false, |store| {
                let now = unix_timestamp_ms();
                store.mutate_existing(
                    &actor,
                    &req_id,
                    &mutation_id,
                    expected,
                    "save",
                    &digest,
                    now,
                    |before| update_record(before, &normalized, &actor, now),
                )
            })?;
            Ok(Some(with_no_store(HttpResponse::json(200, &out))))
        }
        ([id, act], _, true) if act.eq_ignore_ascii_case("transition") => {
            let actor = resolve_actor(state, ctx, true)?;
            let req_id = check_uuid(id, "유효한 요청 ID가 필요해요.")?;
            let body = parse_json_bounded(req)?;
            check_exact_keys(&body, &["status", "note", "expectedVersion", "mutationId"])?;
            let expected = check_positive_version(&body["expectedVersion"])?;
            let mutation_id = check_uuid(
                body["mutationId"].as_str().unwrap_or(""),
                "유효한 요청 ID가 필요해요.",
            )?;
            let status = body["status"]
                .as_str()
                .filter(|s| STATUSES.contains(s))
                .ok_or_else(bad_request)?
                .to_string();
            let note = body["note"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.contains('\0') && s.encode_utf16().count() <= 4000)
                .ok_or_else(bad_request)?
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
            let out = run_ledger(state, ledger, false, |store| {
                let now = unix_timestamp_ms();
                store.mutate_existing(
                    &actor,
                    &req_id,
                    &mutation_id,
                    expected,
                    "transition",
                    &digest,
                    now,
                    |before| transition_record(before, &status, &note, &actor, now),
                )
            })?;
            Ok(Some(with_no_store(HttpResponse::json(200, &out))))
        }
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(super) fn sample_data() -> Value {
        json!({
            "title": "합성 변경 요청", "description": "제작 에셋 수정 검토",
            "project": "", "episode": "", "assets": "", "baseRevision": "", "owner": "",
            "impact": "medium", "nextAction": "담당자 검토", "notes": "", "links": [],
            "requestedActions": { "code": false, "deploy": false, "data": false },
            "conflictState": "none",
            "conflict": {
                "local": { "baseRevision": "", "revision": "", "author": "", "observedAt": "", "summary": "", "captureUrl": "" },
                "remote": { "baseRevision": "", "revision": "", "author": "", "observedAt": "", "summary": "", "captureUrl": "" },
                "visualDiff": "", "structuralDiff": [], "impactScope": "단일 에셋",
                "publishingImpact": "none", "cause": "", "method": "unknown",
                "resolutionNotes": "", "resolvedBy": "", "resolvedAt": "", "resolutionEvidence": "", "resultRevision": ""
            },
            "application": { "scheduledAt": "", "scheduleNote": "", "appliedAt": "", "appliedBy": "", "resultRevision": "", "evidenceUrl": "", "notes": "" },
            "verification": {
                "beforeCaptureUrl": "", "beforeCapturedAt": "", "beforeRevision": "",
                "afterCaptureUrl": "", "afterCapturedAt": "", "afterRevision": "",
                "tests": [], "result": "unknown", "regression": "unknown",
                "verifiedBy": "", "verifiedAt": "", "targetRevision": "", "summary": "",
                "unknowns": "", "unknownsReviewed": false, "freshnessHours": 72
            }
        })
    }

    #[test]
    fn workflow_approval_scope_invalidation_and_idempotent_current_replay() {
        let mut store = ProductionChanges::default();
        let actor = WorkflowActor { user_id: "admin".into(), display_name: "관리자".into() };
        let now = 1_760_000_000_000u64;
        let data = validate_data(&sample_data(), now as i64).unwrap();
        let m1 = random_uuid_v4();
        let d1 = canonical_digest(&json!({ "action": "create", "m": m1 }));
        let created = store.create(&actor, &m1, &data, &d1, now).unwrap();
        let id = created["request"]["id"].as_str().unwrap().to_string();

        let mut ver = 1u64;
        for next_st in ["submitted", "analysis", "review", "approved"] {
            let mid = random_uuid_v4();
            let dig = canonical_digest(&json!({ "s": next_st, "m": mid }));
            let ts = now + ver * 1000;
            let res = store
                .mutate_existing(&actor, &id, &mid, ver, "transition", &dig, ts, |b| {
                    transition_record(b, next_st, "검토 통과", &actor, ts)
                })
                .unwrap();
            ver = res["request"]["version"].as_u64().unwrap();
        }
        assert_eq!(store.requests[&id]["status"], "approved");
        assert_eq!(store.requests[&id]["approval"]["valid"], true);

        let mut edited = data.clone();
        edited["description"] = json!("승인 후 변경한 범위");
        let m_save = random_uuid_v4();
        let d_save = canonical_digest(&json!({ "save": edited, "m": m_save }));
        let saved = store
            .mutate_existing(&actor, &id, &m_save, ver, "save", &d_save, now + 9000, |b| {
                update_record(b, &edited, &actor, now + 9000)
            })
            .unwrap();
        assert_eq!(saved["request"]["status"], "review");
        assert_eq!(saved["request"]["approval"]["valid"], false);

        let replayed = store.create(&actor, &m1, &data, &d1, now + 10_000).unwrap();
        assert_eq!(replayed["request"]["status"], "review");
        assert_eq!(replayed["request"]["version"], saved["request"]["version"]);
        assert!(store.valid());
    }

    #[test]
    fn enforces_path_matching_401_403_auth_before_multipart_and_fail_closed_storage() {
        use crate::aes_gcm::VerifiedSession;
        use crate::config::ServerConfig;
        use crate::http_types::parse_request_target;
        use crate::storage::{CoreStorage, InMemoryStorage};
        use crate::storage_types::UserRecord;
        use bytes::Bytes;
        use std::sync::Arc;

        assert!(matches_path("/api/admin/production-changes"));
        assert!(matches_path("/api/admin/production-changes/captures"));
        assert!(!matches_path("/api/admin/production-changes-other"));
        assert!(CaptureStorageBackend::from_env_map(|_| None).is_none());

        let storage = Arc::new(InMemoryStorage::new());
        for (id, role) in [("user1", "user"), ("oper1", "operator"), ("admin1", "admin")] {
            storage.create_user(UserRecord {
                id: id.into(), email: format!("{id}@example.test"), name: Some(id.into()),
                image: None, avatar: String::new(), role: role.into(), status: "active".into(),
                password_hash: None, email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
                session_version: 1, linked_providers: Default::default(),
                created_at: "2026-01-01T00:00:00.000Z".into(),
                bio: None, creator_role_profile: None, region_settings: None, deleted_at: None,
            }).expect("seed");
        }
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), storage, "in-memory");
        let ledger = Mutex::new(ProductionChanges::default());
        let mk_req = |method: HttpMethod, target: &str| {
            let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
            HttpRequest { method, raw_target: target.into(), path, normalized_lower_path, raw_query, query, headers: vec![], body: Bytes::from_static(b"not-multipart") }
        };
        let mk_ctx = |uid: Option<&str>| RequestContext {
            request_id: "r".into(),
            auth_user: uid.map(|u| VerifiedSession { user_id: u.into(), session_version: 1, expires_at_ms: 9_999_999_999_999 }),
            auth_source: None,
        };

        assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/admin/production-changes"), &mk_ctx(None)).err().expect("err").status, 401);
        assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/admin/production-changes"), &mk_ctx(Some("user1"))).err().expect("err").status, 403);
        assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/admin/production-changes"), &mk_ctx(Some("oper1"))).unwrap().unwrap().status, 200);
        // 업로드 가드: 깨진 multipart 본문보다 인증(401)·권한(403)이 먼저 실행된다.
        assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/admin/production-changes/captures"), &mk_ctx(None)).err().expect("err").status, 401);
        assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/admin/production-changes/captures"), &mk_ctx(Some("oper1"))).err().expect("err").status, 403);
        assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/admin/production-changes/captures"), &mk_ctx(Some("admin1"))).err().expect("err").status, 400);
    }
}
