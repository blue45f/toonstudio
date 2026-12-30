#![forbid(unsafe_code)]
//! OAuth 공급자 연결 해제 웹훅(`/api/webhooks/kakao/unlink`, `/api/webhooks/naver/unlink`).

use std::collections::{BTreeSet, HashMap};

use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

use super::domain_store::DomainState;
use super::CoreState;
use crate::aes_gcm::aes128_cbc_decrypt_pkcs7;
use crate::crypto::{
    base64url_decode, base64url_encode, constant_time_eq, format_iso8601_utc, hmac_sha256, md5,
    unix_timestamp_ms,
};
use crate::http_types::{percent_decode_str_plus, HttpMethod, HttpRequest, HttpResponse};
use crate::security_middleware::ApiError;

pub(crate) const KAKAO_PATH: &str = "/api/webhooks/kakao/unlink";
pub(crate) const NAVER_PATH: &str = "/api/webhooks/naver/unlink";
pub(crate) const NAVER_CLOCK_SKEW_SECONDS: u64 = 10 * 60;
pub(crate) const NAVER_BLOCK_BYTES: usize = 16;
pub(crate) const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

pub(crate) const KAKAO_REFERRER_TYPES: [&str; 5] = [
    "ACCOUNT_DELETE",
    "FORCED_ACCOUNT_DELETE",
    "UNLINK_FROM_APPS",
    "UNLINK_FROM_ADMIN",
    "INCOMPLETE_SIGN_UP",
];

#[derive(Default, Serialize, Deserialize)]
struct AuthSnapshotInner {
    password_overrides: HashMap<String, String>,
    extra_providers: HashMap<String, BTreeSet<String>>,
    #[serde(with = "super::domain_store::pairs")]
    oauth_subjects: HashMap<(String, String), String>,
    merged_into: HashMap<String, String>,
}

#[derive(Serialize, Deserialize)]
struct AuthSnapshot {
    inner: AuthSnapshotInner,
    sso: Value,
}

pub(super) fn matches_path(path: &str) -> bool {
    let trimmed = path.trim_end_matches('/');
    trimmed == KAKAO_PATH || trimmed == NAVER_PATH
}

pub(super) fn handle(req: &HttpRequest, state: &CoreState) -> Result<Option<HttpResponse>, ApiError> {
    if req.method != HttpMethod::Post {
        return Ok(None);
    }
    match req.normalized_lower_path.trim_end_matches('/') {
        KAKAO_PATH => handle_kakao(req, state).map(Some),
        NAVER_PATH => handle_naver(req, state).map(Some),
        _ => Ok(None),
    }
}

pub(crate) fn webhook_error(status: u16, message: &str) -> ApiError {
    let mut err = ApiError::new(status, json!({ "error": message }));
    err.headers
        .push(("Cache-Control".to_string(), "no-store".to_string()));
    err
}

pub(crate) fn env_exact(keys: &[&str]) -> Option<String> {
    for &key in keys {
        if let Ok(raw) = std::env::var(key) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() && trimmed == raw {
                return Some(raw);
            }
        }
    }
    None
}

pub(crate) fn is_ascii_digits(value: &str, min_len: usize, max_len: usize) -> bool {
    let len = value.len();
    len >= min_len && len <= max_len && value.bytes().all(|b| b.is_ascii_digit())
}

pub(crate) fn parse_webhook_body(req: &HttpRequest) -> Option<Map<String, Value>> {
    let is_form = req.single_header("content-type").is_some_and(|ct| {
        ct.split(';')
            .next()
            .is_some_and(|mime| mime.trim().eq_ignore_ascii_case("application/x-www-form-urlencoded"))
    });
    if is_form {
        let raw = std::str::from_utf8(&req.body).ok()?;
        let mut map = Map::new();
        if raw.is_empty() {
            return Some(map);
        }
        for pair in raw.split('&') {
            if pair.is_empty() {
                continue;
            }
            let (k_raw, v_raw) = pair.split_once('=').unwrap_or((pair, ""));
            let key = percent_decode_str_plus(k_raw)?;
            let val = percent_decode_str_plus(v_raw)?;
            if map.contains_key(&key) {
                return None;
            }
            map.insert(key, Value::String(val));
        }
        return Some(map);
    }
    match serde_json::from_slice::<Value>(&req.body).ok()? {
        Value::Object(map) => Some(map),
        _ => None,
    }
}

pub(crate) fn kakao_scalar(body: &Map<String, Value>, key: &str) -> Option<String> {
    body.get(key)
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
}

pub(crate) fn naver_scalar(body: &Map<String, Value>, key: &str, max_len: usize) -> Option<String> {
    let raw = body.get(key).and_then(Value::as_str)?;
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed != raw || trimmed.encode_utf16().count() > max_len {
        return None;
    }
    Some(trimmed.to_string())
}

fn handle_kakao(req: &HttpRequest, state: &CoreState) -> Result<HttpResponse, ApiError> {
    let admin_key = env_exact(&["KAKAO_ADMIN_KEY"])
        .ok_or_else(|| webhook_error(503, "Kakao unlink webhook is not configured."))?;
    let expected_app_id = env_exact(&["KAKAO_APP_ID"])
        .ok_or_else(|| webhook_error(503, "Kakao unlink webhook is not configured."))?;

    let expected_auth = format!("KakaoAK {admin_key}");
    let provided_auth = req.single_header("authorization").map(str::trim).unwrap_or("");
    if !constant_time_eq(provided_auth.as_bytes(), expected_auth.as_bytes()) {
        return Err(webhook_error(401, "Invalid Kakao webhook authority."));
    }

    let body = parse_webhook_body(req)
        .ok_or_else(|| webhook_error(400, "Invalid Kakao unlink webhook payload."))?;
    let app_id = kakao_scalar(&body, "app_id").unwrap_or_default();
    if !is_ascii_digits(&app_id, 1, 20)
        || !constant_time_eq(app_id.as_bytes(), expected_app_id.as_bytes())
    {
        return Err(webhook_error(401, "Invalid Kakao webhook authority."));
    }

    let user_id = kakao_scalar(&body, "user_id").unwrap_or_default();
    if !is_ascii_digits(&user_id, 1, 32) {
        return Err(webhook_error(400, "Invalid Kakao unlink webhook payload."));
    }
    let referrer_type = kakao_scalar(&body, "referrer_type").unwrap_or_default();
    if !KAKAO_REFERRER_TYPES.contains(&referrer_type.as_str()) {
        return Err(webhook_error(400, "Invalid Kakao unlink webhook payload."));
    }

    // Kakao는 내부 정리 실패 시에도 200 응답을 요구한다.
    let _ = unlink_provider_subject(state, "kakao", &user_id);

    let mut res = HttpResponse::static_json(200, crate::http_types::JSON_OK_BYTES);
    res.set_header("Cache-Control", "no-store");
    Ok(res)
}

fn handle_naver(req: &HttpRequest, state: &CoreState) -> Result<HttpResponse, ApiError> {
    let expected_client_id = env_exact(&["NAVER_OAUTH_CLIENT_ID", "NAVER_CLIENT_ID"])
        .ok_or_else(|| webhook_error(503, "Naver unlink webhook is not configured."))?;
    let client_secret = env_exact(&["NAVER_OAUTH_CLIENT_SECRET", "NAVER_CLIENT_SECRET"])
        .ok_or_else(|| webhook_error(503, "Naver unlink webhook is not configured."))?;

    let body = parse_webhook_body(req)
        .ok_or_else(|| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    let client_id = naver_scalar(&body, "clientId", 512)
        .ok_or_else(|| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    let encrypt_unique_id = naver_scalar(&body, "encryptUniqueId", 4_096)
        .ok_or_else(|| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    let timestamp_text = naver_scalar(&body, "timestamp", 20)
        .ok_or_else(|| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    let signature = naver_scalar(&body, "signature", 512)
        .ok_or_else(|| webhook_error(400, "Invalid Naver unlink webhook payload."))?;

    if !constant_time_eq(client_id.as_bytes(), expected_client_id.as_bytes()) {
        return Err(webhook_error(403, "Invalid Naver unlink webhook authority."));
    }
    if !is_ascii_digits(&timestamp_text, 1, 20) {
        return Err(webhook_error(400, "Invalid Naver unlink webhook payload."));
    }
    let now_seconds = unix_timestamp_ms() / 1_000;
    let Ok(timestamp) = timestamp_text.parse::<u64>() else {
        return Err(webhook_error(403, "Invalid Naver unlink webhook authority."));
    };
    if timestamp > MAX_SAFE_INTEGER || now_seconds.abs_diff(timestamp) > NAVER_CLOCK_SKEW_SECONDS {
        return Err(webhook_error(403, "Invalid Naver unlink webhook authority."));
    }

    let key = md5(client_secret.as_bytes());
    let base = format!(
        "clientId={client_id}&encryptUniqueId={encrypt_unique_id}&timestamp={timestamp_text}"
    );
    let expected_sig = base64url_encode(&hmac_sha256(&key, base.as_bytes()));
    if !constant_time_eq(signature.as_bytes(), expected_sig.as_bytes()) {
        return Err(webhook_error(403, "Invalid Naver unlink webhook authority."));
    }

    let encrypted_bytes = base64url_decode(&encrypt_unique_id)
        .ok_or_else(|| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    if encrypted_bytes.len() < NAVER_BLOCK_BYTES * 2
        || !(encrypted_bytes.len() - NAVER_BLOCK_BYTES).is_multiple_of(NAVER_BLOCK_BYTES)
    {
        return Err(webhook_error(400, "Invalid Naver unlink webhook payload."));
    }
    let iv: [u8; 16] = encrypted_bytes[..NAVER_BLOCK_BYTES]
        .try_into()
        .map_err(|_| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    let plain = aes128_cbc_decrypt_pkcs7(&key, &iv, &encrypted_bytes[NAVER_BLOCK_BYTES..])
        .ok_or_else(|| webhook_error(403, "Invalid Naver unlink webhook authority."))?;

    let user_id = String::from_utf8(plain)
        .map_err(|_| webhook_error(400, "Invalid Naver unlink webhook payload."))?;
    let has_control = user_id
        .chars()
        .any(|c| (c as u32) <= 0x1f || (c as u32) == 0x7f);
    if user_id.is_empty()
        || user_id != user_id.trim()
        || user_id.encode_utf16().count() > 512
        || has_control
    {
        return Err(webhook_error(400, "Invalid Naver unlink webhook payload."));
    }

    if unlink_provider_subject(state, "naver", &user_id).is_err() {
        return Err(webhook_error(500, "Naver unlink cleanup failed."));
    }

    let mut res = HttpResponse::empty(204);
    res.set_header("Cache-Control", "no-store");
    Ok(res)
}

fn load_auth_snapshot(state: &CoreState) -> Result<AuthSnapshot, String> {
    let raw = state
        .auth_extended
        .snapshot()
        .map_err(|_| "auth snapshot unavailable".to_string())?;
    serde_json::from_value(raw).map_err(|_| "auth snapshot decode failed".to_string())
}

fn save_auth_snapshot(state: &CoreState, snap: AuthSnapshot) -> Result<(), String> {
    let raw = serde_json::to_value(snap).map_err(|_| "auth snapshot encode failed".to_string())?;
    state
        .auth_extended
        .restore(raw)
        .map_err(|_| "auth snapshot restore failed".to_string())
}

fn unlink_provider_subject(
    state: &CoreState,
    provider: &str,
    provider_user_id: &str,
) -> Result<(), String> {
    let mut snap = load_auth_snapshot(state)?;
    let key = (provider.to_string(), provider_user_id.to_string());
    let Some(uid) = snap.inner.oauth_subjects.get(&key).cloned() else {
        return Ok(());
    };

    let Some(user) = state.storage.find_user_by_id(&uid) else {
        snap.inner.oauth_subjects.remove(&key);
        return save_auth_snapshot(state, snap);
    };
    if user.status != "active" {
        snap.inner.oauth_subjects.remove(&key);
        return save_auth_snapshot(state, snap);
    }

    let has_password =
        user.password_hash.is_some() || snap.inner.password_overrides.contains_key(&uid);
    let has_other_subject = snap.inner.oauth_subjects.iter().any(|((p, sub), owner)| {
        owner == &uid && (p.as_str() != provider || sub.as_str() != provider_user_id)
    });
    let has_other_user_provider = user.linked_providers.iter().any(|p| p != provider);
    let has_other_extra_provider = snap
        .inner
        .extra_providers
        .get(&uid)
        .is_some_and(|providers| providers.iter().any(|p| p != provider));
    let has_another_login_method =
        has_password || has_other_subject || has_other_user_provider || has_other_extra_provider;

    if !has_another_login_method {
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        state
            .storage
            .soft_delete_user(&uid, &now_iso)
            .map_err(|e| e.to_string())?;
        snap.inner.oauth_subjects.retain(|_, owner| owner != &uid);
        snap.inner.extra_providers.remove(&uid);
        snap.inner.password_overrides.remove(&uid);
        return save_auth_snapshot(state, snap);
    }

    // 세션을 먼저 폐기해 연동 삭제가 일시 실패해도 다음 웹훅 재시도가 안전하다.
    state
        .storage
        .revoke_user_sessions(&uid)
        .map_err(|e| e.to_string())?;

    snap.inner.oauth_subjects.remove(&key);
    let still_has_same_provider = snap
        .inner
        .oauth_subjects
        .iter()
        .any(|((p, _), owner)| owner == &uid && p.as_str() == provider);
    if !still_has_same_provider {
        if let Some(extra) = snap.inner.extra_providers.get_mut(&uid) {
            extra.remove(provider);
            if extra.is_empty() {
                snap.inner.extra_providers.remove(&uid);
            }
        }
        if user.linked_providers.contains(provider) {
            state
                .storage
                .force_unlink_provider(&uid, provider)
                .map_err(|err| err.to_string())?;
        }
    }
    save_auth_snapshot(state, snap)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn req_with(ct: &str, body: &[u8]) -> HttpRequest {
        HttpRequest {
            method: HttpMethod::Post,
            raw_target: KAKAO_PATH.into(),
            path: KAKAO_PATH.into(),
            normalized_lower_path: KAKAO_PATH.into(),
            raw_query: String::new(),
            query: HashMap::new(),
            headers: vec![("content-type".into(), ct.into())],
            body: bytes::Bytes::copy_from_slice(body),
        }
    }

    #[test]
    fn webhook_body_parser_handles_json_and_form_and_rejects_pollution() {
        let json_req = req_with("application/json", br#"{"app_id":"1578766"}"#);
        assert_eq!(
            parse_webhook_body(&json_req).unwrap().get("app_id"),
            Some(&json!("1578766"))
        );
        assert!(parse_webhook_body(&req_with("application/json", b"[1,2]")).is_none());
        assert!(parse_webhook_body(&req_with("application/json", b"null")).is_none());

        let form_req = req_with(
            "application/x-www-form-urlencoded; charset=utf-8",
            b"app_id=1578766&user_id=987654321&referrer_type=UNLINK_FROM_APPS",
        );
        let parsed = parse_webhook_body(&form_req).unwrap();
        assert_eq!(parsed.get("user_id"), Some(&json!("987654321")));

        let polluted = req_with(
            "application/x-www-form-urlencoded",
            b"app_id=1578766&user_id=1&user_id=2",
        );
        assert!(parse_webhook_body(&polluted).is_none());
    }

    #[test]
    fn unlink_primary_kakao_clears_user_record_so_subsequent_naver_unlink_soft_deletes() {
        use crate::config::ServerConfig;
        use crate::rust_db_adapter::RustDbStorage;
        use std::sync::Arc;

        let storage = Arc::new(RustDbStorage::open_in_memory().unwrap());
        let state = CoreState::with_storage(
            ServerConfig::from_env_map(|_| None).unwrap(),
            storage,
            "toonstudio-rust-db (in-memory-wal)",
        );

        let user = state.auth_extended.upsert_oauth_user(
            "kakao",
            "kakao-sub-1",
            "dual-oauth@example.com",
            None,
            state.storage.as_ref(),
        );
        state
            .auth_extended
            .link_oauth_subject("naver", "naver-sub-1", &user.id)
            .unwrap();

        let initial = state.storage.find_user_by_id(&user.id).unwrap();
        assert!(initial.password_hash.is_none());
        assert_eq!(
            initial.linked_providers,
            BTreeSet::from(["kakao".to_string()])
        );
        assert_eq!(
            state.auth_extended.linked_providers_for(&initial),
            BTreeSet::from(["kakao".to_string(), "naver".to_string()])
        );

        unlink_provider_subject(&state, "kakao", "kakao-sub-1").unwrap();

        let after_kakao = state.storage.find_user_by_id(&user.id).unwrap();
        assert_eq!(after_kakao.status, "active");
        assert!(after_kakao.linked_providers.is_empty());
        assert_eq!(after_kakao.session_version, 2);
        assert_eq!(
            state.auth_extended.linked_providers_for(&after_kakao),
            BTreeSet::from(["naver".to_string()])
        );

        unlink_provider_subject(&state, "naver", "naver-sub-1").unwrap();

        let after_naver = state.storage.find_user_by_id(&user.id).unwrap();
        assert_eq!(after_naver.status, "deleted");
        assert!(after_naver.deleted_at.is_some());
        let snap = load_auth_snapshot(&state).unwrap();
        assert!(snap.inner.oauth_subjects.is_empty());
        assert!(!snap.inner.extra_providers.contains_key(&user.id));
    }
}
