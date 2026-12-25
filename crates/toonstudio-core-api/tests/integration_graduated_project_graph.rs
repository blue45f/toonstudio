#![forbid(unsafe_code)]
//! 순수 Rust 졸업 도메인(`studio_project_graph_captures` 38개 라우트) 실TCP · Mock R2 ·
//! PNG 정규화 · 워터마크 · ZIP · AES-256-GCM WAL 재기동 통합 테스트.

mod common;
mod graduated_support;

use common::{KeepAliveClient, RawHttpResponse};
use graduated_support::{
    build_multipart_body, canonical_sha256, csrf_hdrs, enable_test_r2_env, lock_env, login_cookie,
    make_solid_png, parse_store_zip_entries, read_wal_dir_lossy, run_capture_cycle,
    start_wal_server, temp_db_path, work_doc, EnvGuard, MockR2Outbound,
};
use serde_json::{json, Value};
use std::sync::Arc;
use toonstudio_core_api::crypto::random_uuid_v4;

#[allow(clippy::too_many_arguments)]
fn post_mp(
    client: &mut KeepAliveClient,
    path: &str,
    ck: &str,
    boundary: &str,
    meta: &Value,
    fname: &str,
    mime: &str,
    bytes: &[u8],
) -> RawHttpResponse {
    let mp = build_multipart_body(boundary, "metadata", &meta.to_string(), fname, mime, bytes);
    let ct = format!("multipart/form-data; boundary={boundary}");
    client.send(
        "POST",
        path,
        &[("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1"), ("Cookie", ck), ("Content-Type", &ct)],
        &mp,
    )
}

fn post_j(client: &mut KeepAliveClient, path: &str, ck: &str, body: &Value) -> RawHttpResponse {
    client.send("POST", path, &csrf_hdrs(ck), body.to_string().as_bytes())
}

fn verify_booth_and_voice_notes(
    client: &mut KeepAliveClient,
    r2: &MockR2Outbound,
    work_id: &str,
    owner_ck: &str,
    collab_ck: &str,
    subj2: &Value,
) {
    let webm_bytes = [0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81];
    let booth_base = format!("/api/studio-project-graph/works/{work_id}/recording-booth-assets");
    let vn_base = format!("/api/studio-project-graph/works/{work_id}/review-voice-notes");

    let b_up = post_mp(
        client, &booth_base, owner_ck, "----BoothGrad1",
        &json!({ "operationId": "op-booth-1", "assetId": "booth-1", "name": "주연 녹음 1트랙", "boothId": "booth-room-a", "durationMs": 4200 }),
        "take1.webm", "audio/webm", &webm_bytes,
    );
    assert_eq!(b_up.status, 200, "{}", b_up.text());
    let booth_sha = b_up.json()["view"]["asset"]["sha256"].as_str().unwrap().to_string();

    // Same WebM audio uploaded to voice notes shares R2 object; deleting booth must preserve it
    let shared_vn = post_mp(
        client, &vn_base, collab_ck, "----SharedAudio1",
        &json!({ "operationId": "op-vn-shared", "noteId": "vn-shared", "subject": subj2, "title": "공유 오디오", "transcript": "교차 테이블 참조 검증", "durationMs": 2000, "retentionDays": 7 }),
        "shared.webm", "audio/webm", &webm_bytes,
    );
    assert_eq!(shared_vn.status, 200, "{}", shared_vn.text());
    let b_q = post_j(client, &format!("{booth_base}/query"), owner_ck, &json!({}));
    assert_eq!(b_q.status, 200);
    assert_eq!(b_q.json()["items"].as_array().unwrap().len(), 1);
    let b_rd = post_j(client, &format!("{booth_base}/booth-1/read"), owner_ck, &json!({}));
    assert_eq!(b_rd.status, 200, "{}", b_rd.text());
    assert!(b_rd.json()["signedRead"]["url"].as_str().unwrap().starts_with("https://r2.test.example/"));
    let b_del = post_j(client, &format!("{booth_base}/booth-1/delete"), owner_ck, &json!({ "operationId": "op-booth-del-1", "expectedSha256": booth_sha }));
    assert_eq!(b_del.status, 200, "{}", b_del.text());
    assert!(b_del.json()["asset"]["deletedAt"].is_string());
    assert!(
        r2.objects.lock().unwrap().keys().any(|k| k.ends_with(&format!("/{booth_sha}"))),
        "shared audio blob must be preserved while referenced by review_voice_notes"
    );
    let shared_del = post_j(client, &format!("{vn_base}/vn-shared/delete"), collab_ck, &json!({ "operationId": "op-vn-shared-del", "expectedSha256": booth_sha }));
    assert_eq!(shared_del.status, 200, "{}", shared_del.text());
    assert!(
        !r2.objects.lock().unwrap().keys().any(|k| k.ends_with(&format!("/{booth_sha}"))),
        "audio blob should be removed once unreferenced across all tables"
    );

    // ADTS-AAC (0xFF 0xF1) must be rejected as audio/mpeg
    let aac_res = post_mp(
        client, &vn_base, collab_ck, "----AacReject1",
        &json!({ "operationId": "op-vn-aac", "noteId": "vn-aac", "subject": subj2, "title": "잘못된 MP3", "transcript": "ADTS-AAC 차단", "durationMs": 1000, "retentionDays": 7 }),
        "fake.mp3", "audio/mpeg", &[0xff, 0xf1, 0x50, 0x80, 0x00, 0x1f, 0xfc],
    );
    assert_eq!(aac_res.status, 415, "{}", aac_res.text());
    assert_eq!(aac_res.json()["code"], "studio_review_voice_note_signature");

    let ogg_bytes = b"OggS\x00\x02\x00\x00\x00\x00\x00\x00\x00\x00voice-note-payload";
    let v_up = post_mp(
        client, &vn_base, collab_ck, "----VoiceGrad1",
        &json!({ "operationId": "op-vn-1", "noteId": "vn-1", "subject": subj2, "title": "톤 메모", "transcript": "배경 명도를 조금 낮춰 주세요.", "durationMs": 3200, "retentionDays": 7 }),
        "memo.ogg", "audio/ogg", ogg_bytes,
    );
    assert_eq!(v_up.status, 200, "{}", v_up.text());
    let vn_sha = v_up.json()["view"]["note"]["sha256"].as_str().unwrap().to_string();
    let v_q = post_j(client, &format!("{vn_base}/query"), owner_ck, &json!({ "subject": subj2 }));
    assert_eq!(v_q.status, 200, "{}", v_q.text());
    assert_eq!(v_q.json()["items"].as_array().unwrap().len(), 1);
    let v_rd = post_j(client, &format!("{vn_base}/vn-1/read"), owner_ck, &json!({}));
    assert_eq!(v_rd.status, 200, "{}", v_rd.text());
    assert!(v_rd.json()["signedRead"]["url"].as_str().unwrap().starts_with("https://r2.test.example/"));
    let v_del = post_j(client, &format!("{vn_base}/vn-1/delete"), collab_ck, &json!({ "operationId": "op-vn-del-1", "expectedSha256": vn_sha }));
    assert_eq!(v_del.status, 200, "{}", v_del.text());
    assert!(v_del.json()["note"]["deletedAt"].is_string());
}

fn verify_pinned_shares(
    client: &mut KeepAliveClient,
    work_id: &str,
    owner_ck: &str,
    subj2: &Value,
    png_v2: &[u8],
    share1_id: &str,
    showcase_id: &str,
) -> String {
    let srcs = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/pinned-review-shares/sources"),
        &csrf_hdrs(owner_ck),
        json!({ "subject": subj2, "offset": 0 }).to_string().as_bytes(),
    );
    assert_eq!(srcs.status, 200, "{}", srcs.text());
    assert_eq!(srcs.json()["approved"], true);

    let sh1 = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/pinned-review-shares"),
        &csrf_hdrs(owner_ck),
        json!({
            "id": share1_id, "operationId": random_uuid_v4(), "subject": subj2,
            "title": "외부 검수 워터마크 링크", "instructions": "대사 확인 부탁드려요.",
            "purpose": "external-review", "role": "commenter", "pageOrdinals": [0],
            "expiresInHours": 24, "watermark": true, "downloadPolicy": "blocked",
            "guestDecision": "approve-or-request-changes", "versionPolicy": "pinned",
            "rightsStatement": "검수 열람 전용", "publicationConsent": false
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(sh1.status, 200, "{}", sh1.text());
    let share1_token = sh1.json()["token"].as_str().expect("share token").to_string();

    let sh_pub = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/pinned-review-shares"),
        &csrf_hdrs(owner_ck),
        json!({
            "id": showcase_id, "operationId": random_uuid_v4(), "subject": subj2,
            "title": "공개 승인 쇼케이스", "instructions": "", "purpose": "showcase",
            "role": "viewer", "pageOrdinals": [0], "expiresInHours": 24, "watermark": false,
            "rightsStatement": "작가 공개 동의 완료", "publicationConsent": true
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(sh_pub.status, 200, "{}", sh_pub.text());
    assert!(sh_pub.json()["token"].is_null());

    let sh_list = client.send(
        "GET",
        &format!("/api/creator/works/{work_id}/pinned-review-shares"),
        &[("Cookie", owner_ck)],
        &[],
    );
    assert_eq!(sh_list.status, 200);
    assert_eq!(sh_list.json()["items"].as_array().unwrap().len(), 2);
    assert_eq!(
        client
            .send(
                "GET",
                &format!("/api/creator/works/{work_id}/pinned-review-shares/{share1_id}"),
                &[("Cookie", owner_ck)],
                &[],
            )
            .status,
        200
    );

    let guest_no_csrf = client.send(
        "POST",
        "/api/creator/pinned-review-shares/view",
        &[("Origin", "http://localhost:5173")],
        json!({ "access": { "token": share1_token } }).to_string().as_bytes(),
    );
    assert_eq!(guest_no_csrf.status, 403, "missing CSRF must fail closed");

    let guest_hdrs = [("Origin", "http://localhost:5173"), ("x-toonstudio-csrf", "1")];
    let gv1 = client.send(
        "POST",
        "/api/creator/pinned-review-shares/view",
        &guest_hdrs,
        json!({ "access": { "token": share1_token } }).to_string().as_bytes(),
    );
    assert_eq!(gv1.status, 200, "{}", gv1.text());
    assert_eq!(gv1.json()["feedback"], json!([]));

    let gpage = client.send(
        "POST",
        "/api/creator/pinned-review-shares/page",
        &guest_hdrs,
        json!({ "access": { "token": share1_token }, "ordinal": 0, "intent": "view" })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(gpage.status, 200, "{}", gpage.text());
    assert_eq!(gpage.header("content-type"), Some("image/png"));
    assert_eq!(&gpage.body[..8], &[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert_ne!(gpage.body.as_ref(), png_v2, "watermarked PNG must differ from raw");

    let gfb = client.send(
        "POST",
        "/api/creator/pinned-review-shares/feedback",
        &guest_hdrs,
        json!({
            "access": { "token": share1_token },
            "feedback": {
                "id": random_uuid_v4(), "pageOrdinal": 0,
                "reviewerName": "외부 편집자", "body": "말풍선 여백 좋습니다."
            }
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(gfb.status, 200, "{}", gfb.text());

    let gdec = client.send(
        "POST",
        "/api/creator/pinned-review-shares/decision",
        &guest_hdrs,
        json!({
            "access": { "token": share1_token },
            "decision": {
                "id": random_uuid_v4(), "reviewerName": "외부 편집자",
                "decision": "approved", "note": "출고 승인"
            }
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(gdec.status, 200, "{}", gdec.text());

    let gv2 = client.send(
        "POST",
        "/api/creator/pinned-review-shares/view",
        &guest_hdrs,
        json!({ "access": { "token": share1_token } }).to_string().as_bytes(),
    );
    assert_eq!(gv2.status, 200);
    assert_eq!(gv2.json()["feedback"], json!([]), "guest view must mask feedback");
    assert_eq!(gv2.json()["decisions"][0]["reviewerName"], "외부 검수자");

    let showcase = client.send("GET", "/api/creator/pinned-review-shares/showcase", &[], &[]);
    assert_eq!(showcase.status, 200, "{}", showcase.text());
    assert_eq!(showcase.json()["items"][0]["id"], showcase_id);

    let rev_sh = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/pinned-review-shares/{share1_id}/revoke"),
        &csrf_hdrs(owner_ck),
        b"{}",
    );
    assert_eq!(rev_sh.status, 200, "{}", rev_sh.text());
    assert_eq!(
        client
            .send(
                "POST",
                "/api/creator/pinned-review-shares/view",
                &guest_hdrs,
                json!({ "access": { "token": share1_token } }).to_string().as_bytes(),
            )
            .status,
        410
    );
    share1_token
}

fn verify_deliveries_and_work_sessions(
    client: &mut KeepAliveClient,
    work_id: &str,
    owner_ck: &str,
    collab_ck: &str,
    subj2: &Value,
    digest_v2: &str,
    delivery_id: &str,
) {
    let del_list = client.send(
        "GET",
        &format!("/api/creator/works/{work_id}/review-deliveries"),
        &[("Cookie", owner_ck)],
        &[],
    );
    assert_eq!(del_list.status, 200, "{}", del_list.text());
    assert_eq!(del_list.json()["canPrepare"], true);

    let profile = json!({
        "contract": "studio-review-delivery-profile-v1",
        "id": "approved-review-original-zip",
        "version": 1, "container": "zip-store", "includeReadme": true
    });
    let rights_stmt = "승인 완료된 원고의 납품 권리를 확인했습니다.";
    let rights_digest = canonical_sha256(&json!({
        "subject": subj2, "recipient": "collab-1", "mode": "free",
        "statement": rights_stmt, "profile": profile,
    }));
    let del_prep = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/review-deliveries"),
        &csrf_hdrs(owner_ck),
        json!({
            "id": delivery_id, "operationId": random_uuid_v4(), "subject": subj2,
            "title": "1화 최종 승인 납품", "recipientUserId": "collab-1", "profile": profile,
            "rights": {
                "contract": "studio-review-delivery-rights-v1", "statementVersion": 1,
                "mode": "free", "rightsGraphDigest": rights_digest,
                "confirmed": true, "statement": rights_stmt
            }
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(del_prep.status, 200, "{}", del_prep.text());
    let manifest_digest = del_prep.json()["manifestDigest"].as_str().unwrap().to_string();

    let del_issue = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/review-deliveries/{delivery_id}/issue"),
        &csrf_hdrs(owner_ck),
        json!({ "operationId": random_uuid_v4(), "expectedVersion": 0, "manifestDigest": manifest_digest })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(del_issue.status, 200, "{}", del_issue.text());
    assert_eq!(del_issue.json()["state"], "issued");

    let del_dl = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/review-deliveries/{delivery_id}/download"),
        &csrf_hdrs(collab_ck),
        json!({ "operationId": random_uuid_v4(), "expectedVersion": 1, "manifestDigest": manifest_digest })
            .to_string()
            .as_bytes(),
    );
    assert_eq!(del_dl.status, 200, "{}", del_dl.text());
    assert_eq!(del_dl.header("content-type"), Some("application/zip"));
    assert_eq!(&del_dl.body[..4], b"PK\x03\x04");
    let zip_entries = parse_store_zip_entries(&del_dl.body);
    assert!(zip_entries.contains_key("manifest.json"), "ZIP missing manifest.json");
    assert!(zip_entries.contains_key("pages/000001.png"), "ZIP missing pages/000001.png");
    let manifest_json: Value = serde_json::from_slice(&zip_entries["manifest.json"]).unwrap();
    assert_eq!(manifest_json["jobId"], delivery_id);
    assert_eq!(&zip_entries["pages/000001.png"][..8], &[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    let del_acc = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/review-deliveries/{delivery_id}/accept"),
        &csrf_hdrs(collab_ck),
        json!({
            "operationId": random_uuid_v4(), "expectedVersion": 2,
            "manifestDigest": manifest_digest, "confirmed": true
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(del_acc.status, 200, "{}", del_acc.text());
    assert_eq!(del_acc.json()["state"], "accepted");

    let ws_create = client.send(
        "POST",
        &format!("/api/creator/works/{work_id}/work-sessions"),
        &csrf_hdrs(owner_ck),
        json!({
            "operationId": "ws-op-create-1", "id": "ws-sess-1",
            "title": "1화 연출 점검", "purpose": "대사 및 구도 확인",
            "kind": "review", "input": subj2, "invitedUserIds": ["collab-1"]
        })
        .to_string()
        .as_bytes(),
    );
    assert_eq!(ws_create.status, 200, "{}", ws_create.text());
    assert_eq!(ws_create.json()["view"]["session"]["version"], 1);
    assert_eq!(
        client
            .send("GET", &format!("/api/creator/works/{work_id}/work-sessions"), &[("Cookie", owner_ck)], &[])
            .json()["items"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        client
            .send(
                "GET",
                &format!("/api/creator/works/{work_id}/work-sessions/ws-sess-1"),
                &[("Cookie", collab_ck)],
                &[],
            )
            .status,
        200
    );

    let cmd_path = format!("/api/creator/works/{work_id}/work-sessions/ws-sess-1/commands");
    for (ck, payload) in [
        (collab_ck, json!({ "operationId": "ws-op-join", "expectedVersion": 1, "action": "join" })),
        (owner_ck, json!({ "operationId": "ws-op-ready", "expectedVersion": 2, "action": "ready" })),
        (owner_ck, json!({ "operationId": "ws-op-start", "expectedVersion": 3, "action": "start" })),
        (
            owner_ck,
            json!({
                "operationId": "ws-op-agenda", "expectedVersion": 4, "action": "agenda-add",
                "item": {
                    "id": "ag-1",
                    "source": {
                        "version": 1, "sourceServerRevision": 2, "sourceContentDigest": digest_v2,
                        "pageOrdinal": 0, "pageId": "page-1", "frameId": "frame-1"
                    },
                    "title": "1컷 대사 점검", "purpose": "톤 통일",
                    "dialogue": "수정된 최종 대사입니다!", "assignedUserId": "collab-1"
                }
            }),
        ),
        (
            collab_ck,
            json!({
                "operationId": "ws-op-note", "expectedVersion": 5, "action": "note",
                "category": "note", "body": "색감 대비 깔끔해요."
            }),
        ),
    ] {
        let r = client.send("POST", &cmd_path, &csrf_hdrs(ck), payload.to_string().as_bytes());
        assert_eq!(r.status, 200, "cmd {payload}: {}", r.text());
    }

    let ws_res = client.send(
        "GET",
        &format!("/api/creator/works/{work_id}/work-sessions/ws-sess-1/resources"),
        &[("Cookie", owner_ck)],
        &[],
    );
    assert_eq!(ws_res.status, 200, "{}", ws_res.text());
    assert_eq!(ws_res.json()["sourceStatus"], "mapped");

    let ws_op = client.send(
        "GET",
        &format!("/api/creator/works/{work_id}/work-sessions/ws-sess-1/operations/ws-op-note"),
        &[("Cookie", collab_ck)],
        &[],
    );
    assert_eq!(ws_op.status, 200, "{}", ws_op.text());
    assert_eq!(ws_op.json()["receipt"]["resultVersion"], 6);

    let ws_ev = client.send(
        "GET",
        &format!("/api/creator/works/{work_id}/work-sessions/ws-sess-1/evidence"),
        &[("Cookie", owner_ck)],
        &[],
    );
    assert_eq!(ws_ev.status, 200, "{}", ws_ev.text());
    assert_eq!(ws_ev.json()["inputDigest"], digest_v2);
}

fn verify_cross_work_isolation_and_revoked_replay(
    client: &mut KeepAliveClient,
    owner_ck: &str,
    collab_ck: &str,
    outsider_ck: &str,
    same_delivery_id: &str,
    png_v2: &[u8],
) {
    let doc_b = work_doc("작품 B 원고 대사");
    let dig_b = canonical_sha256(&doc_b);
    let wb = post_j(client, "/api/creator/works", owner_ck, &json!({ "title": "작품 B", "content": doc_b }));
    assert_eq!(wb.status, 201, "{}", wb.text());
    let work_b = wb.json()["work"]["id"].as_str().unwrap().to_string();
    assert_eq!(post_j(client, &format!("/api/creator/works/{work_b}/team"), owner_ck, &json!({ "userId": "collab-1", "role": "editor", "autoAccept": true })).status, 201);
    let subj_b = run_capture_cycle(client, owner_ck, &work_b, "intent-b-1", 1, &dig_b, "B 캡처", png_v2);
    let rev_b = subj_b["reviewId"].as_str().unwrap();
    assert_eq!(post_j(client, &format!("/api/studio-project-graph/reviews/{rev_b}/decision"), owner_ck, &json!({ "status": "approved" })).status, 200);
    // Work B can reuse same assetId ("booth-1"), noteId ("vn-1"), deliveryId without colliding with Work A
    let webm = [0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x02];
    assert_eq!(post_mp(client, &format!("/api/studio-project-graph/works/{work_b}/recording-booth-assets"), owner_ck, "----WorkBBooth", &json!({ "operationId": "op-booth-1", "assetId": "booth-1", "name": "B 트랙", "boothId": "b", "durationMs": 1000 }), "b.webm", "audio/webm", &webm).status, 200);
    assert_eq!(post_mp(client, &format!("/api/studio-project-graph/works/{work_b}/review-voice-notes"), collab_ck, "----WorkBVn", &json!({ "operationId": "op-vn-1", "noteId": "vn-1", "subject": subj_b, "title": "B 메모", "transcript": "격리", "durationMs": 1000 }), "b.ogg", "audio/ogg", b"OggS\x00\x02work-b-note").status, 200);
    let profile = json!({ "contract": "studio-review-delivery-profile-v1", "id": "approved-review-original-zip", "version": 1, "container": "zip-store", "includeReadme": true });
    let stmt = "작품 B 납품 권리 확인";
    let rdig = canonical_sha256(&json!({ "subject": subj_b, "recipient": "collab-1", "mode": "free", "statement": stmt, "profile": profile }));
    let del_base = format!("/api/creator/works/{work_b}/review-deliveries");
    let prep_b = post_j(client, &del_base, owner_ck, &json!({ "id": same_delivery_id, "operationId": random_uuid_v4(), "subject": subj_b, "title": "B 납품", "recipientUserId": "collab-1", "profile": profile, "rights": { "contract": "studio-review-delivery-rights-v1", "statementVersion": 1, "mode": "free", "rightsGraphDigest": rdig, "confirmed": true, "statement": stmt } }));
    assert_eq!(prep_b.status, 200, "{}", prep_b.text());
    let md = prep_b.json()["manifestDigest"].as_str().unwrap().to_string();
    let del_item = format!("{del_base}/{same_delivery_id}");
    let out_issue = post_j(client, &format!("{del_item}/issue"), outsider_ck, &json!({ "operationId": random_uuid_v4(), "expectedVersion": 0, "manifestDigest": md }));
    assert_eq!(out_issue.status, 403);
    assert_eq!(out_issue.json()["code"], "studio_review_delivery_forbidden");
    assert_eq!(post_j(client, &format!("{del_item}/issue"), owner_ck, &json!({ "operationId": random_uuid_v4(), "expectedVersion": 0, "manifestDigest": md })).status, 200);
    let dl_body = json!({ "operationId": random_uuid_v4(), "expectedVersion": 1, "manifestDigest": md });
    assert_eq!(post_j(client, &format!("{del_item}/download"), collab_ck, &dl_body).status, 200);
    let acc_body = json!({ "operationId": random_uuid_v4(), "expectedVersion": 2, "manifestDigest": md, "confirmed": true });
    assert_eq!(post_j(client, &format!("{del_item}/accept"), collab_ck, &acc_body).status, 200);
    // Revoke collab-1 membership, then replay exact download & accept operationIds -> must return 403!
    assert_eq!(client.send("DELETE", &format!("/api/creator/works/{work_b}/team/members/collab-1"), &csrf_hdrs(owner_ck), &[]).status, 200);
    let rep_dl = post_j(client, &format!("{del_item}/download"), collab_ck, &dl_body);
    assert_eq!(rep_dl.status, 403, "revoked download replay must be 403: {}", rep_dl.text());
    assert_eq!(rep_dl.json()["code"], "studio_review_delivery_forbidden");
    let rep_acc = post_j(client, &format!("{del_item}/accept"), collab_ck, &acc_body);
    assert_eq!(rep_acc.status, 403, "revoked accept replay must be 403: {}", rep_acc.text());
    assert_eq!(rep_acc.json()["code"], "studio_review_delivery_forbidden");
}

#[test]
fn graduated_project_graph_captures_storage_bridge_watermark_zip_and_wal_restart() {
    let _env_lock = lock_env();
    let _r2_env = enable_test_r2_env();
    let _adm_off = EnvGuard::set("STUDIO_WORK_ASSET_ADMISSION", None);

    let db_path = temp_db_path("captures-e2e");
    let r2 = Arc::new(MockR2Outbound::new());
    let seed = [
        ("owner-1", "owner1.grad@example.com", "user"),
        ("collab-1", "collab1.grad@example.com", "user"),
        ("outsider-1", "outsider1.grad@example.com", "user"),
    ];

    let work_id: String;
    let share1_id = random_uuid_v4();
    let showcase_id = random_uuid_v4();
    let share1_token: String;
    let delivery_id = random_uuid_v4();

    {
        let (handle, mut client) = start_wal_server(&db_path, &seed, Some(r2.clone()));
        let owner_ck = login_cookie(&mut client, "owner1.grad@example.com");
        let collab_ck = login_cookie(&mut client, "collab1.grad@example.com");
        let outsider_ck = login_cookie(&mut client, "outsider1.grad@example.com");

        let doc_v1 = work_doc("초안 대사입니다.");
        let digest_v1 = canonical_sha256(&doc_v1);
        let create_w = client.send(
            "POST",
            "/api/creator/works",
            &csrf_hdrs(&owner_ck),
            json!({ "title": "졸업 테스트 원고", "content": doc_v1 }).to_string().as_bytes(),
        );
        assert_eq!(create_w.status, 201, "{}", create_w.text());
        work_id = create_w.json()["work"]["id"].as_str().unwrap().to_string();

        let add_m = client.send(
            "POST",
            &format!("/api/creator/works/{work_id}/team"),
            &csrf_hdrs(&owner_ck),
            json!({ "userId": "collab-1", "role": "editor", "autoAccept": true })
                .to_string()
                .as_bytes(),
        );
        assert_eq!(add_m.status, 201, "{}", add_m.text());

        let denied = client.send(
            "POST",
            "/api/studio-project-graph/review-captures/prepare",
            &csrf_hdrs(&owner_ck),
            json!({
                "intentId": "intent-denied", "workId": work_id, "sourceServerRevision": 1,
                "sourceContentDigest": digest_v1, "pageCount": 1, "title": "차단 확인",
                "deviceId": "dev-1", "createdAt": "2026-12-24T01:00:00.000Z"
            })
            .to_string()
            .as_bytes(),
        );
        assert_eq!(denied.status, 403, "{}", denied.text());
        assert_eq!(denied.json()["code"], "studio_work_asset_admission_disabled");

        let _adm_on = EnvGuard::set(
            "STUDIO_WORK_ASSET_ADMISSION",
            Some("enable-immutable-readonly-work-assets-v1"),
        );

        let png_v1 = make_solid_png(64, 64, [240, 232, 220, 255]);
        let subj1 = run_capture_cycle(
            &mut client, &owner_ck, &work_id, "intent-cap-1", 1, &digest_v1, "1차 검수 캡처", &png_v1,
        );
        let rev1_id = subj1["reviewId"].as_str().unwrap();
        let preview_q = format!(
            "/api/studio-project-graph/reviews/{rev1_id}/previews?projectId={}&workId={}&artifactId={}&revisionId={}&rootGraphHash={}",
            subj1["projectId"].as_str().unwrap(), work_id,
            subj1["artifactId"].as_str().unwrap(), subj1["revisionId"].as_str().unwrap(), digest_v1,
        );
        let prev_ok = client.send("GET", &preview_q, &[("Cookie", &owner_ck)], &[]);
        assert_eq!(prev_ok.status, 200, "{}", prev_ok.text());
        let pj = prev_ok.json();
        assert_eq!(pj["ok"], true);
        assert_eq!(pj["previews"].as_array().unwrap().len(), 1);
        assert_eq!(pj["previews"][0]["mapping"]["status"], "mapped");
        assert_eq!(client.send("GET", &preview_q, &[("Cookie", &outsider_ck)], &[]).status, 403);

        let approve1 = client.send(
            "POST",
            &format!("/api/studio-project-graph/reviews/{rev1_id}/decision"),
            &csrf_hdrs(&owner_ck),
            json!({ "status": "approved" }).to_string().as_bytes(),
        );
        assert_eq!(approve1.status, 200, "{}", approve1.text());
        assert_eq!(approve1.json()["status"], "approved");

        let doc_v2 = work_doc("수정된 최종 대사입니다!");
        let digest_v2 = canonical_sha256(&doc_v2);
        let patch_w = client.send(
            "PATCH",
            &format!("/api/creator/works/{work_id}"),
            &csrf_hdrs(&owner_ck),
            json!({ "content": doc_v2 }).to_string().as_bytes(),
        );
        assert_eq!(patch_w.status, 200, "{}", patch_w.text());

        let png_v2 = make_solid_png(64, 64, [215, 235, 225, 255]);
        let subj2 = run_capture_cycle(
            &mut client, &owner_ck, &work_id, "intent-cap-2", 2, &digest_v2, "2차 수정 캡처", &png_v2,
        );
        assert!(
            r2.objects.lock().unwrap().keys().any(|k| k.ends_with(&format!("/{digest_v2}"))),
            "canonical source_snapshot must be offloaded to object storage"
        );
        let rev2_id = subj2["reviewId"].as_str().unwrap();

        let diff = client.send(
            "POST",
            "/api/studio-project-graph/approved-cut-changes",
            &csrf_hdrs(&owner_ck),
            json!({ "approved": subj1, "current": subj2 }).to_string().as_bytes(),
        );
        assert_eq!(diff.status, 200, "{}", diff.text());
        let dj = diff.json();
        assert_eq!(dj["changes"][0]["pageId"], "page-1");
        assert_eq!(dj["changes"][0]["frameId"], "frame-1");
        assert_eq!(dj["changes"][0]["dialogue"][0]["elementId"], "dlg-1");
        assert_eq!(dj["changes"][0]["dialogue"][0]["before"], "초안 대사입니다.");
        assert_eq!(dj["changes"][0]["dialogue"][0]["after"], "수정된 최종 대사입니다!");

        let approve2 = client.send(
            "POST",
            &format!("/api/studio-project-graph/reviews/{rev2_id}/decision"),
            &csrf_hdrs(&owner_ck),
            json!({ "status": "approved" }).to_string().as_bytes(),
        );
        assert_eq!(approve2.status, 200, "{}", approve2.text());

        verify_booth_and_voice_notes(&mut client, &r2, &work_id, &owner_ck, &collab_ck, &subj2);
        share1_token = verify_pinned_shares(
            &mut client, &work_id, &owner_ck, &subj2, &png_v2, &share1_id, &showcase_id,
        );
        verify_deliveries_and_work_sessions(
            &mut client, &work_id, &owner_ck, &collab_ck, &subj2, &digest_v2, &delivery_id,
        );
        verify_cross_work_isolation_and_revoked_replay(
            &mut client, &owner_ck, &collab_ck, &outsider_ck, &delivery_id, &png_v2,
        );

        drop(client);
        handle.shutdown();
    }

    let wal_text = read_wal_dir_lossy(&db_path);
    assert!(!wal_text.contains(&share1_token), "raw WAL must not contain plaintext secret share token");
    assert!(!wal_text.contains("말풍선 여백 좋습니다."), "raw WAL must not contain unsealed feedback");

    {
        let (handle, mut client) = start_wal_server(&db_path, &[], Some(r2));
        let owner_ck = login_cookie(&mut client, "owner1.grad@example.com");

        let ws_after = client.send(
            "GET",
            &format!("/api/creator/works/{work_id}/work-sessions/ws-sess-1"),
            &[("Cookie", &owner_ck)],
            &[],
        );
        assert_eq!(ws_after.status, 200, "{}", ws_after.text());
        assert_eq!(ws_after.json()["session"]["version"], 6);
        assert_eq!(ws_after.json()["session"]["status"], "active");
        assert_eq!(ws_after.json()["session"]["notes"].as_array().unwrap().len(), 1);

        let sh_after = client.send(
            "GET",
            &format!("/api/creator/works/{work_id}/pinned-review-shares"),
            &[("Cookie", &owner_ck)],
            &[],
        );
        assert_eq!(sh_after.status, 200, "{}", sh_after.text());
        assert_eq!(sh_after.json()["items"].as_array().unwrap().len(), 2);

        let show_after = client.send("GET", "/api/creator/pinned-review-shares/showcase", &[], &[]);
        assert_eq!(show_after.status, 200);
        assert_eq!(show_after.json()["items"][0]["id"], showcase_id);

        let del_after = client.send(
            "GET",
            &format!("/api/creator/works/{work_id}/review-deliveries"),
            &[("Cookie", &owner_ck)],
            &[],
        );
        assert_eq!(del_after.status, 200, "{}", del_after.text());
        assert_eq!(del_after.json()["items"][0]["id"], delivery_id);
        assert_eq!(del_after.json()["items"][0]["state"], "accepted");
        assert_eq!(del_after.json()["items"][0]["version"], 3);

        drop(client);
        handle.shutdown();
    }

    let _ = std::fs::remove_dir_all(db_path.parent().unwrap());
}
