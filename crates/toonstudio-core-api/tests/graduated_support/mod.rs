#![forbid(unsafe_code)]
#![allow(dead_code)]
//! 졸업 도메인(`studio_project_graph_captures`, `studio_scenario_node`, `studio_ai_extended`)
//! 실TCP·WAL 재기동 통합 테스트 공용 하네스(R2/PixVerse 목, 멀티파트·PNG·ZIP 검사).

use crate::common::{base_config, KeepAliveClient};
use bytes::Bytes;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use toonstudio_core_api::crypto::{
    hash_password, hex_encode, random_bytes, random_uuid_v4, sha256_hex,
};
use toonstudio_core_api::http_server::{start_server, ServerHandle};
use toonstudio_core_api::outbound_http::{
    OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse,
};
use toonstudio_core_api::routes::production_collaboration::cover_png_codec::{
    encode_png_rgba, RgbaImage,
};
use toonstudio_core_api::routes::CoreState;
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::storage::CoreStorage;
use toonstudio_core_api::storage_types::UserRecord;

pub fn test_passphrase() -> &'static str {
    static PASS: OnceLock<String> = OnceLock::new();
    PASS.get_or_init(|| hex_encode(&random_bytes(16).expect("random bytes")))
}

pub fn lock_env() -> MutexGuard<'static, ()> {
    crate::common::lock_process_env()
}

pub struct EnvGuard {
    key: &'static str,
    prev: Option<String>,
}

impl EnvGuard {
    pub fn set(key: &'static str, val: Option<&str>) -> Self {
        let prev = std::env::var(key).ok();
        match val {
            Some(v) => std::env::set_var(key, v),
            None => std::env::remove_var(key),
        }
        Self { key, prev }
    }
}

impl Drop for EnvGuard {
    fn drop(&mut self) {
        match &self.prev {
            Some(v) => std::env::set_var(self.key, v),
            None => std::env::remove_var(self.key),
        }
    }
}

/// Catalog/KMAS readers must not overlap a test that temporarily enables a provider.
/// Acquire the shared process lock before clearing credentials, and restore them
/// before releasing the lock (fields are dropped in declaration order).
pub struct KmasUnconfiguredEnv {
    _guards: [EnvGuard; 3],
    _lock: MutexGuard<'static, ()>,
}

pub fn lock_unconfigured_kmas_env() -> KmasUnconfiguredEnv {
    let lock = lock_env();
    let guards = [
        EnvGuard::set("KMAS_PRV_KEY", None),
        EnvGuard::set("KMAS_API_KEY", None),
        EnvGuard::set("KMAS_KEY", None),
    ];
    KmasUnconfiguredEnv {
        _guards: guards,
        _lock: lock,
    }
}

pub struct R2EnvBundle {
    _guards: Vec<EnvGuard>,
}

pub fn enable_test_r2_env() -> R2EnvBundle {
    let canonical = "source=cloudflare-r2\nderived=cloudflare-r2\nexport=cloudflare-r2";
    let fp = format!("sha256:{}", sha256_hex(canonical.as_bytes()));
    let guards = vec![
        EnvGuard::set("SUPABASE_OBJECT_STORAGE_ENABLED", None),
        EnvGuard::set("PRIVATE_OBJECT_STORAGE_ENABLED", Some("true")),
        EnvGuard::set("PRIVATE_OBJECT_STORAGE_SOURCE_PROVIDER", Some("cloudflare-r2")),
        EnvGuard::set("PRIVATE_OBJECT_STORAGE_DERIVED_PROVIDER", Some("cloudflare-r2")),
        EnvGuard::set("PRIVATE_OBJECT_STORAGE_EXPORT_PROVIDER", Some("cloudflare-r2")),
        EnvGuard::set("PRIVATE_OBJECT_STORAGE_ROUTING_FINGERPRINT", Some(&fp)),
        EnvGuard::set("R2_OBJECT_STORAGE_ENABLED", Some("true")),
        EnvGuard::set("R2_OBJECT_STORAGE_PRIVATE_BUCKETS_CONFIRMED", Some("true")),
        EnvGuard::set("R2_OBJECT_STORAGE_ENDPOINT", Some("https://r2.test.example")),
        EnvGuard::set("R2_OBJECT_STORAGE_REGION", Some("auto")),
        EnvGuard::set("R2_OBJECT_STORAGE_ACCESS_KEY_ID", Some("r2_test_access_key_01234567")),
        EnvGuard::set(
            "R2_OBJECT_STORAGE_SECRET_ACCESS_KEY",
            Some("r2_test_secret_access_key_0123456789abcdef"),
        ),
        EnvGuard::set("R2_OBJECT_STORAGE_DERIVED_BUCKET", Some("toon-derived")),
        EnvGuard::set("R2_OBJECT_STORAGE_SOURCE_BUCKET", Some("toon-source")),
        EnvGuard::set("R2_OBJECT_STORAGE_EXPORT_BUCKET", Some("toon-export")),
    ];
    R2EnvBundle { _guards: guards }
}

pub struct MockR2Outbound {
    pub objects: Mutex<BTreeMap<String, Vec<u8>>>,
    content_types: Mutex<BTreeMap<String, String>>,
}

impl MockR2Outbound {
    pub fn new() -> Self {
        Self {
            objects: Mutex::new(BTreeMap::new()),
            content_types: Mutex::new(BTreeMap::new()),
        }
    }
}

impl OutboundHttpClient for MockR2Outbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        let base_url = req.url.split('?').next().unwrap_or(&req.url).to_string();
        match req.method.as_str() {
            "PUT" => {
                let bytes = req.body.as_deref().unwrap_or(&[]).to_vec();
                let ct = req
                    .headers
                    .iter()
                    .find(|(k, _)| k.eq_ignore_ascii_case("content-type"))
                    .map(|(_, v)| v.clone())
                    .unwrap_or_else(|| "application/octet-stream".into());
                self.objects.lock().unwrap().insert(base_url.clone(), bytes);
                self.content_types.lock().unwrap().insert(base_url, ct);
                Ok(OutboundResponse {
                    status: 200,
                    headers: vec![],
                    body: Bytes::new(),
                })
            }
            "HEAD" => {
                let objs = self.objects.lock().unwrap();
                let Some(data) = objs.get(&base_url) else {
                    return Ok(OutboundResponse {
                        status: 404,
                        headers: vec![],
                        body: Bytes::new(),
                    });
                };
                Ok(OutboundResponse {
                    status: 200,
                    headers: vec![
                        (
                            "x-amz-meta-toonstudio-digest".into(),
                            format!("sha256:{}", sha256_hex(data)),
                        ),
                        (
                            "x-amz-meta-toonstudio-byte-length".into(),
                            data.len().to_string(),
                        ),
                    ],
                    body: Bytes::new(),
                })
            }
            "GET" => {
                let objs = self.objects.lock().unwrap();
                let Some(data) = objs.get(&base_url) else {
                    return Ok(OutboundResponse {
                        status: 404,
                        headers: vec![],
                        body: Bytes::new(),
                    });
                };
                let ct = self
                    .content_types
                    .lock()
                    .unwrap()
                    .get(&base_url)
                    .cloned()
                    .unwrap_or_else(|| "application/octet-stream".into());
                Ok(OutboundResponse {
                    status: 200,
                    headers: vec![
                        ("Content-Type".into(), ct),
                        ("Content-Length".into(), data.len().to_string()),
                    ],
                    body: Bytes::from(data.clone()),
                })
            }
            "DELETE" => {
                self.objects.lock().unwrap().remove(&base_url);
                self.content_types.lock().unwrap().remove(&base_url);
                Ok(OutboundResponse {
                    status: 204,
                    headers: vec![],
                    body: Bytes::new(),
                })
            }
            _ => Err(OutboundError::Network),
        }
    }
}

pub struct MockMotionOutbound;

impl OutboundHttpClient for MockMotionOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        let body = if req.url.ends_with("/openapi/v2/video/upscale/generate") {
            json!({ "ErrCode": 0, "Resp": { "video_id": "9001", "credits": 10 } })
        } else if req.url.contains("/openapi/v2/video/result/9001") {
            json!({
                "ErrCode": 0,
                "Resp": { "id": "9001", "status": 1, "url": "https://media.pixverse.ai/out-9001.mp4" }
            })
        } else if req.url.contains("/openapi/v2/video/effects/templates/list") {
            json!({
                "ErrCode": 0,
                "Resp": {
                    "effect_items": [{ "template_id": "101", "display_name": "Zoom Cut" }],
                    "total": 1
                }
            })
        } else if req.url.ends_with("/openapi/v2/image/upload") {
            json!({ "ErrCode": 0, "Resp": { "img_id": "55501" } })
        } else {
            return Err(OutboundError::Network);
        };
        Ok(OutboundResponse {
            status: 200,
            headers: vec![("Content-Type".into(), "application/json".into())],
            body: Bytes::from(body.to_string()),
        })
    }
}

pub fn temp_db_path(label: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("toonstudio-grad-{label}-{}", random_uuid_v4()));
    std::fs::create_dir_all(&dir).expect("create temp db dir");
    dir.join("core.db")
}

pub fn seed_user(storage: &dyn CoreStorage, id: &str, email: &str, role: &str) {
    let _ = storage.create_user(UserRecord {
        id: id.into(),
        email: email.into(),
        name: Some(format!("테스터-{id}")),
        image: None,
        avatar: "#1f4435".into(),
        role: role.into(),
        password_hash: Some(hash_password(test_passphrase()).expect("hash password")),
        email_verified_at: Some("2026-12-01T00:00:00Z".into()),
        status: "active".into(),
        session_version: 1,
        linked_providers: BTreeSet::new(),
        created_at: "2026-12-01T00:00:00Z".into(),
        bio: None,
        creator_role_profile: None,
        region_settings: None,
        deleted_at: None,
    });
}

pub fn start_wal_server(
    db_path: &Path,
    seed: &[(&str, &str, &str)],
    outbound: Option<Arc<dyn OutboundHttpClient>>,
) -> (ServerHandle, KeepAliveClient) {
    let storage = Arc::new(RustDbStorage::open_file(db_path).expect("open rust db"));
    for (id, email, role) in seed {
        seed_user(storage.as_ref(), id, email, role);
    }
    let mut state = CoreState::with_storage(base_config(), storage, "rust-db-file-wal");
    if let Some(client) = outbound {
        state = state.with_outbound(client);
    }
    let handle = start_server("127.0.0.1:0", Arc::new(state)).expect("start server");
    let client = KeepAliveClient::connect(handle.addr());
    (handle, client)
}

pub fn login_cookie(client: &mut KeepAliveClient, email: &str) -> String {
    let hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
    ];
    let body = json!({ "email": email, "password": test_passphrase() }).to_string();
    let res = client.send("POST", "/api/auth/login", &hdrs, body.as_bytes());
    assert_eq!(res.status, 200, "login failed: {}", res.text());
    res.session_cookie_pair().expect("session cookie")
}

pub fn csrf_hdrs(cookie: &str) -> [(&'static str, &str); 3] {
    [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", cookie),
    ]
}

fn canonicalize_json(val: &Value) -> Value {
    match val {
        Value::Array(items) => Value::Array(items.iter().map(canonicalize_json).collect()),
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let mut sorted = serde_json::Map::with_capacity(map.len());
            for k in keys {
                sorted.insert(k.clone(), canonicalize_json(&map[k]));
            }
            Value::Object(sorted)
        }
        other => other.clone(),
    }
}

pub fn base64_encode(input: &[u8]) -> String {
    const LUT: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = chunk.get(1).copied().unwrap_or(0) as usize;
        let b2 = chunk.get(2).copied().unwrap_or(0) as usize;
        out.push(LUT[b0 >> 2] as char);
        out.push(LUT[((b0 & 3) << 4) | (b1 >> 4)] as char);
        out.push(if chunk.len() > 1 { LUT[((b1 & 0x0f) << 2) | (b2 >> 6)] as char } else { '=' });
        out.push(if chunk.len() > 2 { LUT[b2 & 0x3f] as char } else { '=' });
    }
    out
}

pub fn canonical_sha256(val: &Value) -> String {
    let canon = serde_json::to_string(&canonicalize_json(val)).unwrap_or_default();
    sha256_hex(canon.as_bytes())
}

pub fn make_solid_png(width: u32, height: u32, rgba: [u8; 4]) -> Vec<u8> {
    let mut data = Vec::with_capacity((width as usize) * (height as usize) * 4);
    for _ in 0..(width as usize * height as usize) {
        data.extend_from_slice(&rgba);
    }
    encode_png_rgba(&RgbaImage {
        width,
        height,
        data,
    })
}

pub fn build_multipart_body(
    boundary: &str,
    field_name: &str,
    field_json: &str,
    filename: &str,
    file_mime: &str,
    file_bytes: &[u8],
) -> Vec<u8> {
    let mut out = Vec::with_capacity(field_json.len() + file_bytes.len() + 256);
    out.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"{field_name}\"\r\n\r\n{field_json}\r\n"
        )
        .as_bytes(),
    );
    out.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\nContent-Type: {file_mime}\r\n\r\n"
        )
        .as_bytes(),
    );
    out.extend_from_slice(file_bytes);
    out.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    out
}

/// 무압축 ZIP(`zip-store`) 로컬 파일 헤더를 순회해 `(경로, 내용)` 맵으로 추출한다.
pub fn parse_store_zip_entries(zip_bytes: &[u8]) -> BTreeMap<String, Vec<u8>> {
    let mut entries = BTreeMap::new();
    let mut pos = 0usize;
    while pos + 30 <= zip_bytes.len() && &zip_bytes[pos..pos + 4] == b"PK\x03\x04" {
        let comp_size = u32::from_le_bytes([
            zip_bytes[pos + 18],
            zip_bytes[pos + 19],
            zip_bytes[pos + 20],
            zip_bytes[pos + 21],
        ]) as usize;
        let name_len = u16::from_le_bytes([zip_bytes[pos + 26], zip_bytes[pos + 27]]) as usize;
        let extra_len = u16::from_le_bytes([zip_bytes[pos + 28], zip_bytes[pos + 29]]) as usize;
        let name_start = pos + 30;
        let data_start = name_start + name_len + extra_len;
        let data_end = data_start + comp_size;
        let name = String::from_utf8_lossy(&zip_bytes[name_start..name_start + name_len]).into_owned();
        entries.insert(name, zip_bytes[data_start..data_end].to_vec());
        pos = data_end;
    }
    entries
}

pub fn read_wal_dir_lossy(db_path: &Path) -> String {
    let mut blob = Vec::new();
    for entry in std::fs::read_dir(db_path.parent().unwrap()).expect("read db dir") {
        let p = entry.expect("entry").path();
        if p.is_file() {
            blob.extend_from_slice(&std::fs::read(&p).expect("read wal file"));
        }
    }
    String::from_utf8_lossy(&blob).into_owned()
}

pub fn work_doc(dialogue: &str) -> Value {
    json!({
        "width": 64,
        "pagesList": [{
            "id": "page-1",
            "canvasH": 64,
            "elements": [
                { "id": "frame-1", "type": "frame", "x": 0, "y": 0, "width": 64, "height": 64 },
                { "id": "dlg-1", "type": "text", "frameClipId": "frame-1", "text": dialogue }
            ]
        }]
    })
}

#[allow(clippy::too_many_arguments)]
pub fn run_capture_cycle(
    client: &mut KeepAliveClient,
    cookie: &str,
    work_id: &str,
    intent_id: &str,
    source_rev: u64,
    digest: &str,
    title: &str,
    png_bytes: &[u8],
) -> Value {
    let prep = client.send(
        "POST",
        "/api/studio-project-graph/review-captures/prepare",
        &csrf_hdrs(cookie),
        json!({
            "intentId": intent_id,
            "workId": work_id,
            "sourceServerRevision": source_rev,
            "sourceContentDigest": digest,
            "pageCount": 1,
            "title": title,
            "deviceId": "dev-grad-1",
            "createdAt": "2026-12-24T01:00:00.000Z",
            "reviewerIds": ["owner-1", "collab-1"]
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(prep.status, 201, "prepare {intent_id}: {}", prep.text());
    let intent = prep.json();

    let status = client.send(
        "POST",
        "/api/studio-project-graph/review-captures/status",
        &csrf_hdrs(cookie),
        intent.to_string().as_bytes(),
    );
    assert_eq!(status.status, 201, "status {intent_id}: {}", status.text());
    assert_eq!(status.json()["status"], "pending");

    let boundary = format!("----GradCap{intent_id}");
    let mp = build_multipart_body(
        &boundary,
        "intent",
        &intent.to_string(),
        "page-0.png",
        "image/png",
        png_bytes,
    );
    let ct = format!("multipart/form-data; boundary={boundary}");
    let put_hdrs = [
        ("Origin", "http://localhost:5173"),
        ("x-toonstudio-csrf", "1"),
        ("Cookie", cookie),
        ("Content-Type", ct.as_str()),
    ];
    let put_res = client.send(
        "PUT",
        "/api/studio-project-graph/review-captures/pages/0",
        &put_hdrs,
        &mp,
    );
    assert_eq!(put_res.status, 200, "put page 0: {}", put_res.text());
    let pj = put_res.json();
    assert_eq!(pj["width"], 64);
    assert_eq!(pj["height"], 64);
    let page_sha = pj["sha256"].as_str().expect("page sha256").to_string();

    let comp = client.send(
        "POST",
        "/api/studio-project-graph/review-captures/complete",
        &csrf_hdrs(cookie),
        json!({
            "intent": intent,
            "pages": [{ "ordinal": 0, "sha256": page_sha }]
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(comp.status, 201, "complete {intent_id}: {}", comp.text());
    let cj = comp.json();
    assert_eq!(cj["status"], "completed");
    cj["subject"].clone()
}
