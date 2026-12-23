//! `production-collaboration` 10개 컨트롤러 · 65개 HTTP 엔드포인트 순수 Rust 컷오버 통합 검증:
//! 조직/세계관/공용라이브러리/팀 워크스페이스(`transfer-work-owner` WAL 영속 포함),
//! 프로젝트 조건부 RFC 1952 Gzip(`>=1024B`) + `fnv1a64` CAS + 공개 리뷰, 스테이지 게이트 + 휘발성 프레즌스,
//! 9역할 분업 OS + No.9 로열티 장부, 순수 Rust PNG 표지 준비, NIST P-256 Web Push `aes128gcm`,
//! AES-256-GCM 원장 봉인 및 WAL 재기동 복구.

#![forbid(unsafe_code)]

mod common;

use bytes::Bytes;
use common::{base_config, KeepAliveClient};
use serde_json::{json, Value};
use std::collections::{BTreeSet, VecDeque};
use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};
use toonstudio_core_api::crypto::{
    base64url_encode, format_iso8601_utc, random_bytes, random_uuid_v4, sha256_hex,
    unix_timestamp_ms,
};
use toonstudio_core_api::gzip_inflate::inflate_gzip;
use toonstudio_core_api::http_server::{start_server, ServerHandle};
use toonstudio_core_api::outbound_http::{
    OutboundError, OutboundHttpClient, OutboundRequest, OutboundResponse,
};
use toonstudio_core_api::routes::production_collaboration::cover_png_codec::{
    encode_png_rgba, RgbaImage,
};
use toonstudio_core_api::routes::production_collaboration::ledger::stable_production_fingerprint;
use toonstudio_core_api::routes::production_collaboration::web_push_crypto::public_key_from_private;
use toonstudio_core_api::routes::CoreState;
use toonstudio_core_api::rust_db_adapter::RustDbStorage;
use toonstudio_core_api::storage::CoreStorage;
use toonstudio_core_api::storage_types::UserRecord;

static ENV_LOCK: Mutex<()> = Mutex::new(());
type CapturedReq = (String, String, Vec<(String, String)>, Vec<u8>);

struct EnvRestore(Vec<(String, Option<String>)>);
impl EnvRestore {
    fn set(pairs: &[(&str, Option<&str>)]) -> Self {
        Self(
            pairs
                .iter()
                .map(|(k, v)| {
                    let prev = std::env::var(k).ok();
                    match v {
                        Some(val) => std::env::set_var(k, val),
                        None => std::env::remove_var(k),
                    }
                    ((*k).to_string(), prev)
                })
                .collect(),
        )
    }
}
impl Drop for EnvRestore {
    fn drop(&mut self) {
        for (k, prev) in self.0.drain(..) {
            match prev {
                Some(val) => std::env::set_var(&k, val),
                None => std::env::remove_var(&k),
            }
        }
    }
}

struct RecordingOutbound {
    responses: Mutex<VecDeque<Result<OutboundResponse, OutboundError>>>,
    requests: Mutex<Vec<CapturedReq>>,
}
impl RecordingOutbound {
    fn new(items: Vec<Result<OutboundResponse, OutboundError>>) -> Arc<Self> {
        Arc::new(Self { responses: Mutex::new(items.into()), requests: Mutex::new(Vec::new()) })
    }
    fn captured(&self) -> Vec<CapturedReq> {
        self.requests.lock().expect("req lock").clone()
    }
}
impl OutboundHttpClient for RecordingOutbound {
    fn execute(&self, req: &OutboundRequest) -> Result<OutboundResponse, OutboundError> {
        self.requests.lock().expect("req lock").push((
            req.method.clone(),
            req.url.clone(),
            req.headers.clone(),
            req.body.as_ref().map(|b| b.to_vec()).unwrap_or_default(),
        ));
        self.responses.lock().expect("resp lock").pop_front().unwrap_or(Err(OutboundError::Network))
    }
}

fn ok_json(status: u16, value: Value) -> Result<OutboundResponse, OutboundError> {
    Ok(OutboundResponse {
        status,
        headers: vec![("content-type".into(), "application/json".into())],
        body: Bytes::from(serde_json::to_vec(&value).expect("json")),
    })
}

fn test_passphrase() -> &'static str {
    static PASS: OnceLock<String> = OnceLock::new();
    PASS.get_or_init(|| toonstudio_core_api::crypto::hex_encode(&random_bytes(16).expect("rand")))
}

fn seed_user(storage: &dyn CoreStorage, id: &str, email: &str, role: &str) {
    assert!(storage
        .create_user(UserRecord {
            id: id.into(),
            email: email.into(),
            name: Some(format!("{role}-tester")),
            image: None,
            avatar: "#1f4435".into(),
            role: role.into(),
            password_hash: Some(
                toonstudio_core_api::crypto::hash_password(test_passphrase()).expect("hash")
            ),
            email_verified_at: Some("2026-12-01T00:00:00Z".into()),
            status: "active".into(),
            session_version: 1,
            linked_providers: BTreeSet::new(),
            created_at: "2026-12-01T00:00:00Z".into(),
            bio: None,
            creator_role_profile: None,
            region_settings: None,
            deleted_at: None,
        })
        .expect("seed user"));
}

fn login_cookie(client: &mut KeepAliveClient, email: &str) -> String {
    let hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")];
    let body = json!({ "email": email, "password": test_passphrase() }).to_string();
    let res = client.send("POST", "/api/auth/login", &hdrs, body.as_bytes());
    assert_eq!(res.status, 200, "login failed: {}", res.text());
    res.session_cookie_pair().expect("session cookie")
}

fn csrf_hdrs(cookie: &str) -> [(&'static str, &str); 3] {
    [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", cookie)]
}

fn start_wal_server(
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

#[test]
fn production_collaboration_all_controllers_gzip_web_push_and_sealed_wal_restart() {
    let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut vapid_priv = [0u8; 32];
    vapid_priv[31] = 7;
    let vapid_pub = public_key_from_private(&vapid_priv).expect("vapid pub");
    let mut sub_priv = [0u8; 32];
    sub_priv[31] = 11;
    let sub_pub = public_key_from_private(&sub_priv).expect("sub pub");
    let sub_auth = [0x42u8; 16];

    let _env = EnvRestore::set(&[
        ("PRODUCTION_WEB_PUSH_VAPID_SUBJECT", Some("mailto:ops@toonstudio.cloud")),
        ("PRODUCTION_WEB_PUSH_VAPID_PUBLIC_KEY", Some(&base64url_encode(&vapid_pub))),
        ("PRODUCTION_WEB_PUSH_VAPID_PRIVATE_KEY", Some(&base64url_encode(&vapid_priv))),
    ]);

    let dir = std::env::temp_dir().join(format!("toon-p12-prod-{}", random_uuid_v4()));
    fs::create_dir_all(&dir).expect("mkdir");
    let db_path = dir.join("production.rdb");
    let push_secret_endpoint = "https://fcm.googleapis.com/fcm/send/phase12-sealed-endpoint-sentinel";
    let (org_id, ws_id, project_id, work_id);

    {
        let outbound = RecordingOutbound::new(vec![ok_json(201, json!({ "ok": true }))]);
        let (handle, mut c) = start_wal_server(
            &db_path,
            &[
                ("u-pd-1", "prod-pd@toonstudio.test", "user"),
                ("u-art-2", "prod-art@toonstudio.test", "user"),
            ],
            Some(outbound.clone()),
        );
        assert_eq!(c.send("GET", "/api/production/projects", &[], &[]).status, 403);

        let pd_cookie = login_cookie(&mut c, "prod-pd@toonstudio.test");
        let art_cookie = login_cookie(&mut c, "prod-art@toonstudio.test");
        let pd_h = csrf_hdrs(&pd_cookie);
        let art_h = csrf_hdrs(&art_cookie);

        // 1) Creator 작품 생성
        let work_res = c.send(
            "POST",
            "/api/creator/works",
            &pd_h,
            json!({ "title": "네온 스튜디오 원고", "visibility": "private" }).to_string().as_bytes(),
        );
        assert_eq!(work_res.status, 201, "{}", work_res.text());
        work_id = work_res.json()["work"]["id"].as_str().expect("work id").to_string();

        // 2) Organization + Worldview + Shared Library (P1)
        let org_res = c.send(
            "POST",
            "/api/production/organizations",
            &pd_h,
            json!({ "mutationId": random_uuid_v4(), "name": "툰스튜디오 본부", "kind": "studio" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(org_res.status, 201, "{}", org_res.text());
        org_id = org_res.json()["organizationId"].as_str().expect("org id").to_string();

        assert_eq!(
            c.send(
                "POST",
                &format!("/api/production/organizations/{org_id}/worldviews"),
                &pd_h,
                json!({ "mutationId": random_uuid_v4(), "title": "아틀리에 세계관", "summary": "공용 설정" })
                    .to_string()
                    .as_bytes(),
            )
            .status,
            201
        );

        assert_eq!(
            c.send(
                "POST",
                "/api/production/shared-library",
                &pd_h,
                json!({ "kind": "brush", "title": "불법 마켓", "placement": { "scope": "market" } })
                    .to_string()
                    .as_bytes(),
            )
            .status,
            403
        );
        assert_eq!(
            c.send(
                "POST",
                "/api/production/shared-library",
                &pd_h,
                json!({
                    "kind": "brush", "title": "스튜디오 표준 브러시",
                    "placement": { "scope": "organization", "organizationId": org_id }
                })
                .to_string()
                .as_bytes(),
            )
            .status,
            201
        );
        // H-2: 비소유자는 타인 작품(scope="work") 공용 라이브러리에 주입할 수 없다
        assert_eq!(
            c.send(
                "POST",
                "/api/production/shared-library",
                &art_h,
                json!({
                    "kind": "brush", "title": "타인 작품 주입 시도",
                    "placement": { "scope": "work", "workId": work_id }
                })
                .to_string()
                .as_bytes(),
            )
            .status,
            403
        );
        let work_lib_res = c.send(
            "POST",
            "/api/production/shared-library",
            &pd_h,
            json!({
                "kind": "brush", "title": "작품 전용 브러시",
                "placement": { "scope": "work", "workId": work_id }
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(work_lib_res.status, 201, "{}", work_lib_res.text());
        let work_lib_item_id = work_lib_res.json()["id"].as_str().expect("work lib id").to_string();

        // 3) Team Workspace + Invite + Accept (P1)
        let ws_res = c.send(
            "POST",
            "/api/production/workspaces",
            &pd_h,
            json!({ "mutationId": random_uuid_v4(), "name": "1팀 제작실" }).to_string().as_bytes(),
        );
        assert_eq!(ws_res.status, 201, "{}", ws_res.text());
        ws_id = ws_res.json()["workspaceId"].as_str().expect("ws id").to_string();
        let ws_inv = c.send(
            "POST",
            &format!("/api/production/workspaces/{ws_id}/commands"),
            &pd_h,
            json!({
                "type": "invite", "mutationId": random_uuid_v4(), "expectedRevision": 0,
                "email": "prod-art@toonstudio.test", "role": "member"
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(ws_inv.status, 201, "{}", ws_inv.text());
        let ws_token = ws_inv.json()["token"].as_str().expect("invite token").to_string();
        assert_eq!(
            c.send(
                "POST",
                "/api/production/workspaces/accept-invite",
                &art_h,
                json!({ "mutationId": random_uuid_v4(), "token": ws_token }).to_string().as_bytes(),
            )
            .status,
            201
        );

        // 4) Project + Commands(upsert-episode/task/task-batch CAS/configure-collaboration) + Public Review + Gzip (P3)
        project_id = format!("proj_{}", &random_uuid_v4()[..8]);
        let proj_res = c.send(
            "POST",
            "/api/production/projects",
            &pd_h,
            json!({
                "projectId": project_id, "workId": work_id, "organizationId": org_id,
                "title": "네온 스튜디오 1부", "collaborationModel": "studio-production",
                "ownerPartyId": "party-pd-1", "ownerDisplayName": "총괄 PD",
                "clientMutationId": random_uuid_v4()
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(proj_res.status, 201, "{}", proj_res.text());
        let proj_json = proj_res.json();
        let mut rev = proj_json["aggregate"]["revision"].as_i64().unwrap_or(1);
        let owner_assign_id = proj_json["aggregate"]["assignments"][0]["id"]
            .as_str()
            .expect("owner assign id")
            .to_string();

        let ep_cmd = c.send(
            "POST",
            &format!("/api/production/projects/{project_id}/commands"),
            &pd_h,
            json!({
                "expectedRevision": rev, "mutationId": random_uuid_v4(),
                "command": { "type": "upsert-episode", "episode": { "id": "ep-1", "projectId": project_id, "episodeNumber": 1, "title": "1화 개막", "state": "episode-planning", "revision": 0 } }
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(ep_cmd.status, 201, "{}", ep_cmd.text());
        rev = ep_cmd.json()["aggregate"]["revision"].as_i64().unwrap();

        let task_cmd = c.send(
            "POST",
            &format!("/api/production/projects/{project_id}/commands"),
            &pd_h,
            json!({
                "expectedRevision": rev, "mutationId": random_uuid_v4(),
                "command": { "type": "upsert-task", "task": { "id": "task-1", "projectId": project_id, "episodeId": "ep-1", "stageId": "line", "assigneePartyId": "party-pd-1", "title": "1화 선화 컷 1-20", "status": "ready", "priority": "high" } }
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(task_cmd.status, 201, "{}", task_cmd.text());
        let t1_fp = stable_production_fingerprint(&task_cmd.json()["aggregate"]["tasks"][0]);
        rev = task_cmd.json()["aggregate"]["revision"].as_i64().unwrap();

        let batch_cmd = c.send(
            "POST",
            &format!("/api/production/projects/{project_id}/commands"),
            &pd_h,
            json!({
                "expectedRevision": rev, "mutationId": random_uuid_v4(),
                "command": {
                    "type": "upsert-task-batch",
                    "expectedTasks": { "task-1": t1_fp },
                    "expectedAbsentTaskIds": ["task-2"],
                    "tasks": [
                        { "id": "task-1", "projectId": project_id, "episodeId": "ep-1", "stageId": "line", "assigneePartyId": "party-pd-1", "title": "1화 선화 완료", "status": "ready", "priority": "high" },
                        { "id": "task-2", "projectId": project_id, "episodeId": "ep-1", "stageId": "shade", "assigneePartyId": "party-pd-1", "title": "1화 명암", "status": "ready", "priority": "medium" }
                    ]
                }
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(batch_cmd.status, 201, "{}", batch_cmd.text());
        rev = batch_cmd.json()["aggregate"]["revision"].as_i64().unwrap();

        let review_token = "phase12_external_review_secret_token_32chars_ok";
        let collab_cmd = c.send(
            "POST",
            &format!("/api/production/projects/{project_id}/commands"),
            &pd_h,
            json!({
                "expectedRevision": rev, "mutationId": random_uuid_v4(),
                "command": {
                    "type": "upsert-operations-record",
                    "record": {
                        "kind": "external-review-access",
                        "value": {
                            "id": "rev-link-1", "projectId": project_id, "label": "편집부 1화 검수",
                            "createdByAssignmentId": owner_assign_id,
                            "episodeId": "ep-1", "status": "active",
                            "tokenDigest": format!("sha256:{}", sha256_hex(review_token.as_bytes())),
                            "permissions": ["view", "comment", "approve"], "expiresAt": "2030-12-31T00:00:00Z"
                        }
                    }
                }
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(collab_cmd.status, 201, "{}", collab_cmd.text());

        assert_eq!(
            c.send(
                "GET",
                &format!("/api/production/public-reviews/{project_id}/rev-link-1"),
                &[("Authorization", &format!("Bearer {review_token}"))],
                &[],
            )
            .status,
            200
        );
        assert_eq!(
            c.send(
                "POST",
                &format!("/api/production/public-reviews/{project_id}/rev-link-1/responses"),
                &[],
                json!({
                    "responseId": random_uuid_v4(), "token": review_token,
                    "reviewerName": "담당 편집자", "decision": "approve", "note": "구도가 좋습니다."
                })
                .to_string()
                .as_bytes(),
            )
            .status,
            201
        );

        let gz_get = c.send(
            "GET",
            &format!("/api/production/projects/{project_id}"),
            &[("Cookie", &pd_cookie), ("Accept-Encoding", "gzip")],
            &[],
        );
        assert_eq!(gz_get.status, 200);
        assert_eq!(gz_get.header("content-encoding"), Some("gzip"));
        assert!(gz_get.header("vary").unwrap_or("").contains("Accept-Encoding"));
        let inflated: Value = serde_json::from_slice(&inflate_gzip(&gz_get.body).expect("gzip")).expect("json");
        assert_eq!(inflated["aggregate"]["projectId"], json!(project_id));

        // 5) Stage Gates + Presence + Division OS + Pure-Rust PNG Cover Prepare (P2)
        assert_eq!(
            c.send(
                "POST",
                &format!("/api/production/projects/{project_id}/episodes/ep-1/stage-gates/plan/commands"),
                &pd_h,
                json!({ "type": "assign-lead", "mutationId": random_uuid_v4(), "expectedRevision": 0, "leadReviewerId": "u-pd-1" })
                    .to_string()
                    .as_bytes(),
            )
            .status,
            201
        );
        assert_eq!(
            c.send("GET", &format!("/api/production/projects/{project_id}/episodes/ep-1/stage-gates"), &[("Cookie", &pd_cookie)], &[]).status,
            200
        );
        assert_eq!(
            c.send(
                "POST",
                &format!("/api/production/projects/{project_id}/presence/sync"),
                &pd_h,
                json!({
                    "episodeId": "ep-1", "pageId": "page-1",
                    "presence": [{
                        "pageId": "page-1", "actorId": "u-pd-1", "displayName": "총괄 PD",
                        "mode": "viewing", "heartbeatAt": format_iso8601_utc(unix_timestamp_ms())
                    }],
                    "liveView": null, "session": null, "leaving": false
                })
                .to_string()
                .as_bytes(),
            )
            .status,
            201
        );
        assert_eq!(
            c.send("GET", &format!("/api/production/projects/{project_id}/presence?episodeId=ep-1&pageId=page-1"), &[("Cookie", &pd_cookie)], &[]).status,
            200
        );

        let part_res = c.send(
            "POST",
            "/api/production/episodes/ep-1/slices/partition",
            &pd_h,
            json!({ "projectId": project_id, "stageCode": "line", "totalCuts": 20, "sliceCount": 2, "assigneeUserIds": ["u-pd-1"] })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(part_res.status, 201, "{}", part_res.text());
        let slice_id = part_res.json()["slices"][0]["id"].as_str().expect("slice id").to_string();

        assert_eq!(
            c.send(
                "POST",
                "/api/production/locks/acquire",
                &pd_h,
                json!({ "projectId": project_id, "assetKey": "ep1/cut01.clip", "lockReason": "선화 작업" })
                    .to_string()
                    .as_bytes(),
            )
            .status,
            201
        );
        // H-1: 별도 프로젝트 소유자(u-art-2)는 타 프로젝트(project_id) 잠금을 조회·강제회수·해제할 수 없다
        let w2_res = c.send("POST", "/api/creator/works", &art_h, json!({ "title": "별도 작품", "visibility": "private" }).to_string().as_bytes());
        assert_eq!(w2_res.status, 201, "{}", w2_res.text());
        let work2_id = w2_res.json()["work"]["id"].as_str().expect("work2 id").to_string();
        let proj2_id = format!("proj2_{}", &random_uuid_v4()[..8]);
        assert_eq!(
            c.send(
                "POST",
                "/api/production/projects",
                &art_h,
                json!({
                    "projectId": proj2_id, "workId": work2_id, "title": "별도 프로젝트",
                    "collaborationModel": "studio-production", "ownerPartyId": "party-art-2",
                    "ownerDisplayName": "아티스트 PD", "clientMutationId": random_uuid_v4()
                })
                .to_string()
                .as_bytes(),
            )
            .status,
            201
        );
        let art_lock = c.send(
            "POST",
            "/api/production/locks/acquire",
            &art_h,
            json!({ "projectId": proj2_id, "assetKey": "ep1/cut01.clip", "lockReason": "별도 프로젝트 작업", "forceTakeover": true })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(art_lock.status, 201, "{}", art_lock.text());
        assert_eq!(art_lock.json()["evictedPreviousHolder"], Value::Null);
        let art_rel_own = c.send("DELETE", "/api/production/locks/ep1/cut01.clip", &art_h, &[]);
        assert_eq!(art_rel_own.status, 200, "{}", art_rel_own.text());
        assert_eq!(art_rel_own.json()["projectId"], json!(proj2_id));
        assert_eq!(c.send("DELETE", "/api/production/locks/ep1/cut01.clip", &art_h, &[]).status, 404);
        assert_eq!(c.send("DELETE", &format!("/api/production/locks/ep1/cut01.clip?projectId={project_id}"), &art_h, &[]).status, 403);
        let pd_renew = c.send(
            "POST",
            "/api/production/locks/acquire",
            &pd_h,
            json!({ "projectId": project_id, "assetKey": "ep1/cut01.clip", "lockReason": "선화 연장" }).to_string().as_bytes(),
        );
        assert_eq!(pd_renew.status, 201, "{}", pd_renew.text());
        assert_eq!(pd_renew.json()["renewed"], json!(true));
        assert_eq!(
            c.send(
                "POST",
                &format!("/api/production/slices/{slice_id}/qa-inspect"),
                &pd_h,
                json!({
                    "projectId": project_id, "revisionHash": sha256_hex(b"slice-rev-1"),
                    "paletteDriftMax": 1.2, "lineWidthCv": 0.08, "colorscriptMoodDrift": 0.05,
                    "mobile375Ok": true, "rightsBomOk": true, "verdict": "approved",
                    "payeeUserId": "u-pd-1", "roleCode": "line"
                })
                .to_string()
                .as_bytes(),
            )
            .status,
            201
        );
        assert_eq!(
            c.send("GET", &format!("/api/production/projects/{project_id}/royalty-ledger"), &[("Cookie", &pd_cookie)], &[]).status,
            200
        );

        let png = encode_png_rgba(&RgbaImage { width: 4, height: 4, data: vec![0x80; 64] });
        let boundary = "----ToonPhase12Boundary";
        let mut mp = format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"cover.png\"\r\nContent-Type: image/png\r\n\r\n").into_bytes();
        mp.extend_from_slice(&png);
        mp.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        let cover_ct = format!("multipart/form-data; boundary={boundary}");
        let cover_ok = c.send(
            "POST",
            &format!("/api/production/projects/{project_id}/cover/prepare"),
            &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", &pd_cookie), ("Content-Type", &cover_ct)],
            &mp,
        );
        assert_eq!(cover_ok.status, 200, "{}", cover_ok.text());
        assert!(cover_ok.json()["coverImageUrl"].as_str().unwrap_or("").starts_with("data:image/png;base64,"));

        // 6) Integrations + Web Push P-256 aes128gcm (P4) + M-3/M-4/L-3/L-4 회귀 검증
        assert_eq!(c.send("GET", &format!("/api/production/projects/{project_id}/integrations/capabilities"), &[("Cookie", &pd_cookie)], &[]).status, 200);
        // L-3: 알림 URL 경로 경계·역슬래시 차단
        for bad_url in ["/production-evil", "/production\\@evil.com"] {
            assert_eq!(
                c.send(
                    "POST",
                    &format!("/api/production/projects/{project_id}/integrations/notifications"),
                    &pd_h,
                    json!({ "mutationId": random_uuid_v4(), "channel": "web-push", "title": "경고", "body": "차단", "url": bad_url })
                        .to_string()
                        .as_bytes(),
                )
                .status,
                400
            );
        }
        // M-4: 미설정 채널·Google 프리플라이트 실패는 일일 예산을 소진하지 않는다
        assert_eq!(
            c.send(
                "POST",
                &format!("/api/production/projects/{project_id}/integrations/notifications"),
                &pd_h,
                json!({ "mutationId": random_uuid_v4(), "channel": "discord", "title": "미설정", "body": "예산 보존" }).to_string().as_bytes(),
            )
            .status,
            400
        );
        assert_eq!(
            c.send(
                "POST",
                &format!("/api/production/projects/{project_id}/integrations/google/calendar/sync"),
                &pd_h,
                json!({ "mutationId": random_uuid_v4() }).to_string().as_bytes(),
            )
            .status,
            400
        );
        // M-3 & M-4: filename=이 name=보다 먼저 오는 multipart + 비정상 %PDF- -> 400 invalid_pdf_upload, 일일 예산 20 유지
        let doc_b = "----DocumensoBoundary";
        let doc_meta = json!({
            "mutationId": random_uuid_v4(), "title": "계약서", "distribute": false,
            "recipients": [{ "email": "signer@toonstudio.test", "name": "서명자", "role": "SIGNER" }]
        });
        let doc_mp = format!(
            "--{doc_b}\r\nContent-Disposition: form-data; name=\"metadata\"\r\n\r\n{doc_meta}\r\n--{doc_b}\r\nContent-Disposition: form-data; filename=\"a.pdf\"; name=\"file\"\r\nContent-Type: application/pdf\r\n\r\nNOT_A_PDF\r\n--{doc_b}--\r\n"
        );
        let doc_ct = format!("multipart/form-data; boundary={doc_b}");
        let doc_bad = c.send(
            "POST",
            &format!("/api/production/projects/{project_id}/integrations/documenso/envelopes"),
            &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", &pd_cookie), ("Content-Type", &doc_ct)],
            doc_mp.as_bytes(),
        );
        assert_eq!(doc_bad.status, 400, "{}", doc_bad.text());
        assert!(doc_bad.text().contains("invalid_pdf_upload"), "{}", doc_bad.text());
        let cap_after = c.send("GET", &format!("/api/production/projects/{project_id}/integrations/capabilities"), &[("Cookie", &pd_cookie)], &[]).json();
        assert_eq!(cap_after["budget"]["remaining"]["documensoEnvelopes"], json!(20));
        assert_eq!(cap_after["budget"]["remaining"]["notifications"], json!(200));
        assert_eq!(cap_after["budget"]["remaining"]["googleCalendarSyncs"], json!(20));
        // L-4: 슬래시 없는 bare https://app.documenso.com 은 self-hosted 로 오분류되지 않는다
        {
            let _doc_env = EnvRestore::set(&[
                ("DOCUMENSO_BASE_URL", Some("https://app.documenso.com")),
                ("DOCUMENSO_API_TOKEN", Some("tok_bare_check")),
            ]);
            let cap_bare = c.send("GET", &format!("/api/production/projects/{project_id}/integrations/capabilities"), &[("Cookie", &pd_cookie)], &[]).json();
            assert_eq!(cap_bare["signatures"]["selfHosted"], json!(false));
            assert_eq!(cap_bare["signatures"]["documensoConfigured"], json!(false));
        }
        let ics = c.send("GET", &format!("/api/production/projects/{project_id}/integrations/calendar.ics"), &[("Cookie", &pd_cookie)], &[]);
        assert_eq!(ics.status, 200);
        assert!(ics.text().contains("BEGIN:VCALENDAR"));

        assert_eq!(
            c.send(
                "POST",
                &format!("/api/production/projects/{project_id}/integrations/push/subscriptions"),
                &pd_h,
                json!({ "endpoint": push_secret_endpoint, "keys": { "p256dh": base64url_encode(&sub_pub), "auth": base64url_encode(&sub_auth) } })
                    .to_string()
                    .as_bytes(),
            )
            .status,
            201
        );
        assert_eq!(
            c.send(
                "POST",
                &format!("/api/production/projects/{project_id}/integrations/notifications"),
                &pd_h,
                json!({ "mutationId": random_uuid_v4(), "channel": "web-push", "title": "1화 검수 승인", "body": "선화 슬라이스가 통과됐어요.", "url": "/production" })
                    .to_string()
                    .as_bytes(),
            )
            .status,
            201
        );
        assert!(outbound.captured().iter().any(|(m, u, h, b)| {
            m == "POST"
                && u == push_secret_endpoint
                && h.iter().any(|(k, v)| k.eq_ignore_ascii_case("content-encoding") && v == "aes128gcm")
                && !b.is_empty()
        }));

        // 7) attach-project + transfer-work-owner -> creator_studio 소유자 이전 + WAL 영속 확인
        let ws_detail = c.send("GET", &format!("/api/production/workspaces/{ws_id}"), &[("Cookie", &pd_cookie)], &[]).json();
        let ws_rev = ws_detail["revision"].as_i64().or_else(|| ws_detail["workspace"]["revision"].as_i64()).expect("ws rev");
        let attach = c.send(
            "POST",
            &format!("/api/production/workspaces/{ws_id}/commands"),
            &pd_h,
            json!({ "type": "attach-project", "mutationId": random_uuid_v4(), "expectedRevision": ws_rev, "projectId": project_id })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(attach.status, 201, "{}", attach.text());
        let ws_rev2 = attach.json()["revision"].as_i64().unwrap_or(ws_rev + 1);
        let xfer = c.send(
            "POST",
            &format!("/api/production/workspaces/{ws_id}/commands"),
            &pd_h,
            json!({ "type": "transfer-work-owner", "mutationId": random_uuid_v4(), "expectedRevision": ws_rev2, "projectId": project_id, "userId": "u-art-2" })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(xfer.status, 201, "{}", xfer.text());
        // H-2: 작품 소유권을 이전받은 u-art-2 는 작품 스코프 공용 라이브러리 항목을 삭제할 수 있다
        assert_eq!(
            c.send(
                "POST",
                "/api/production/shared-library/commands",
                &art_h,
                json!({ "type": "remove", "itemId": work_lib_item_id }).to_string().as_bytes(),
            )
            .status,
            201
        );

        drop(c);
        handle.shutdown();
    }

    // AES-256-GCM 봉인 확인
    let mut raw_disk = fs::read(&db_path).unwrap_or_default();
    if let Ok(wal) = fs::read(db_path.with_extension("rdb.wal")) {
        raw_disk.extend_from_slice(&wal);
    }
    let sentinel = push_secret_endpoint.as_bytes();
    assert!(!raw_disk.windows(sentinel.len()).any(|w| w == sentinel), "ProductionCollaborationLedger WAL must be sealed");

    // WAL 재기동 후 영속성 + transfer-work-owner 소유권 이전 영속성 검증
    let (handle2, mut c2) = start_wal_server(&db_path, &[], None);
    let pd_cookie2 = login_cookie(&mut c2, "prod-pd@toonstudio.test");
    let art_cookie2 = login_cookie(&mut c2, "prod-art@toonstudio.test");
    let proj_after = c2.send("GET", &format!("/api/production/projects/{project_id}"), &[("Cookie", &pd_cookie2)], &[]);
    assert_eq!(proj_after.status, 200, "{}", proj_after.text());
    assert_eq!(proj_after.json()["aggregate"]["tasks"].as_array().map(Vec::len), Some(2));
    assert_eq!(c2.send("GET", &format!("/api/production/organizations/{org_id}"), &[("Cookie", &pd_cookie2)], &[]).status, 200);
    let work_after = c2.send("GET", &format!("/api/creator/works/{work_id}"), &[("Cookie", &art_cookie2)], &[]);
    assert_eq!(work_after.status, 200, "{}", work_after.text());
    assert_eq!(work_after.json()["work"]["authorId"], json!("u-art-2"));
    handle2.shutdown();
    let _ = fs::remove_dir_all(&dir);
}
