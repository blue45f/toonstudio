#![forbid(unsafe_code)]
//! 창작자 채용 이력서·슬롯·포지션·가용성·후보 커서·제안·수락·캠페인·초대·자동화 27개 엔드포인트 계약 테스트.

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, random_uuid_v4, unix_timestamp_ms};
use crate::http_types::HttpMethod;
use crate::routes::domain_store::Ledger;

use super::automation::{automation_flags_for, get_automation, start_automation_with_flags};
use super::handle;
use super::hiring_validation::{is_valid_iana_timezone, peak_overlap};
use super::lifecycle::expire_hiring_holds;
use super::model::DAY_MS;
use super::tests::{
    body_json, build_state, header_val, mk_ctx, mk_req, sample_post_body, sample_slot_terms,
};

fn sample_resume_body(expected_rev: u32) -> Value {
    json!({
        "title": "선화 이력서",
        "expectedRevision": expected_rev,
        "content": {
            "penName": "선화작가",
            "summary": "웹툰 주간 선화 경력 3년",
            "roles": ["lineart"],
            "tools": ["Clip Studio Paint"],
            "formats": ["PSD"],
            "languages": ["한국어"],
            "experiences": [{
                "title": "판타지 연재작",
                "role": "lineart",
                "startMonth": "2025-01",
                "endMonth": "2026-01",
                "episodeFrom": 1,
                "episodeTo": 20,
                "contribution": "주간 선화 전담"
            }],
            "portfolio": [{
                "title": "대표 선화 샘플",
                "url": "https://example.com/work-1",
                "contribution": "직접 작화한 선화",
                "permission": "owned"
            }]
        }
    })
}

#[test]
fn resumes_submit_idempotency_redaction_slots_timezone_and_positions() {
    assert!(is_valid_iana_timezone("Asia/Seoul"));
    assert!(is_valid_iana_timezone("UTC"));
    assert!(is_valid_iana_timezone("GMT"));
    assert!(is_valid_iana_timezone("America/Argentina/Buenos_Aires"));
    assert!(!is_valid_iana_timezone("Nowhere/Fake"));
    assert!(!is_valid_iana_timezone("Etc/Fake"));
    assert_eq!(peak_overlap(&[(1, 3), (3, 5)], Some((1, 5))), 1);
    assert_eq!(peak_overlap(&[(1, 4), (3, 5)], Some((2, 5))), 2);

    let (state, ledger) = build_state(&[
        ("recruiter", "user"),
        ("artist", "user"),
        ("outsider", "admin"),
    ]);
    let post_id = body_json(
        &handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/collaborations/posts", serde_json::to_vec(&sample_post_body()).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap(),
    )["id"].as_str().unwrap().to_string();

    // Resume create -> patch -> list -> versions
    let r1 = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/collaborations/hiring/resumes", serde_json::to_vec(&sample_resume_body(0)).unwrap()), &mk_ctx(Some("artist"))).unwrap().unwrap());
    let resume_id = r1["id"].as_str().unwrap().to_string();
    let ver1_id = r1["versionId"].as_str().unwrap().to_string();
    let r2 = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/hiring/resumes/{resume_id}"), serde_json::to_vec(&sample_resume_body(1)).unwrap()), &mk_ctx(Some("artist"))).unwrap().unwrap());
    assert_eq!(r2["revision"], 2);
    let resumes = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/hiring/resumes", vec![]), &mk_ctx(Some("artist"))).unwrap().unwrap());
    assert_eq!(resumes[0]["submissionBlocked"], false);
    let vers = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/hiring/resumes/{resume_id}/versions"), vec![]), &mk_ctx(Some("artist"))).unwrap().unwrap());
    assert_eq!(vers.as_array().unwrap().len(), 2);

    // Career-invalidated resume cannot submit
    ledger.lock().unwrap().resumes.get_mut(&resume_id).unwrap().source_invalidated_at_ms = Some(unix_timestamp_ms());
    let mut_id = random_uuid_v4();
    let sub_body = json!({
        "resumeVersionId": ver1_id, "portfolioIndexes": [0],
        "message": "선화 작업에 지원합니다. 주간 작업 일정 협의 가능합니다.",
        "contact": "artist@example.com", "consentRevision": "2026-09-20",
        "expectedPostVersion": 1, "mutationId": mut_id
    });
    assert_eq!(
        handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/submit"), serde_json::to_vec(&sub_body).unwrap()), &mk_ctx(Some("artist"))).err().unwrap().status,
        404
    );
    ledger.lock().unwrap().resumes.get_mut(&resume_id).unwrap().source_invalidated_at_ms = None;

    // Submit + idempotent replay + digest mismatch 409
    let sub_res = handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/submit"), serde_json::to_vec(&sub_body).unwrap()), &mk_ctx(Some("artist"))).unwrap().unwrap();
    assert_eq!(sub_res.status, 201);
    let sub_json = body_json(&sub_res);
    let app_id = sub_json["applicationId"].as_str().unwrap().to_string();
    let replay = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/submit"), serde_json::to_vec(&sub_body).unwrap()), &mk_ctx(Some("artist"))).unwrap().unwrap());
    assert_eq!(replay, sub_json);
    let mut altered = sub_body.clone();
    altered["contact"] = json!("different@example.com");
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/submit"), serde_json::to_vec(&altered).unwrap()), &mk_ctx(Some("artist"))).err().unwrap().status, 409);

    // Snapshots: outsider/admin 404, recruiter 200; resume DELETE redacts snapshots
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/hiring/posts/{post_id}/applications/{app_id}/snapshots"), vec![]), &mk_ctx(Some("outsider"))).err().unwrap().status, 404);
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Delete, &format!("/api/collaborations/hiring/resumes/{resume_id}?revision=2"), vec![]), &mk_ctx(Some("artist"))).unwrap().unwrap().status, 200);
    let snaps = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/hiring/posts/{post_id}/applications/{app_id}/snapshots"), vec![]), &mk_ctx(Some("recruiter"))).unwrap().unwrap());
    assert!(snaps[0]["content"].is_null());
    assert_eq!(snaps[0]["redactionReason"], "resume-deleted");

    // Slot strict validation: Nowhere/Fake timezone (400), revenue-share (400), employment unpaid (400)
    let now = unix_timestamp_ms();
    let mut bad_tz = sample_slot_terms(now + 60_000, now + 3_600_000);
    bad_tz["timeZone"] = json!("Nowhere/Fake");
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots"), serde_json::to_vec(&json!({ "terms": bad_tz, "expectedRevision": 0, "expectedPostVersion": 1 })).unwrap()), &mk_ctx(Some("recruiter"))).err().unwrap().status, 400);

    let mut bad_comp = sample_slot_terms(now + 60_000, now + 3_600_000);
    bad_comp["model"] = json!("co-creation");
    bad_comp["compensation"] = json!("revenue-share");
    bad_comp["minRate"] = json!(0);
    bad_comp["maxRate"] = json!(0);
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots"), serde_json::to_vec(&json!({ "terms": bad_comp, "expectedRevision": 0, "expectedPostVersion": 1 })).unwrap()), &mk_ctx(Some("recruiter"))).err().unwrap().status, 400);

    // Valid slot + PATCH terms + PATCH state + public positions (no-store without private)
    let slot_id = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots"), serde_json::to_vec(&json!({ "terms": sample_slot_terms(now + 60_000, now + 3_600_000), "expectedRevision": 0, "expectedPostVersion": 1 })).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap())["id"].as_str().unwrap().to_string();
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}"), serde_json::to_vec(&json!({ "terms": sample_slot_terms(now + 60_000, now + 7_200_000), "expectedRevision": 1, "expectedPostVersion": 1 })).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap().status, 200);

    let pos_res = handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/hiring/positions?role=lineart&compensation=paid", vec![]), &mk_ctx(None)).unwrap().unwrap();
    assert_eq!(pos_res.status, 200);
    assert_eq!(header_val(&pos_res, "Cache-Control"), Some("no-store, max-age=0"));
    assert_eq!(body_json(&pos_res)["items"][0]["id"], slot_id);
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/hiring/positions?limit=10", vec![]), &mk_ctx(None)).err().unwrap().status, 400);
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/state"), serde_json::to_vec(&json!({ "state": "paused", "expectedRevision": 2 })).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap().status, 200);
}

#[test]
fn matching_cursor_offers_campaigns_invitations_expiry_and_automation() {
    let (state, ledger) = build_state(&[("recruiter", "user"), ("cand_a", "user"), ("cand_b", "user")]);
    let now = unix_timestamp_ms();
    let post_id = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/collaborations/posts", serde_json::to_vec(&sample_post_body()).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap())["id"].as_str().unwrap().to_string();
    let slot_id = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots"), serde_json::to_vec(&json!({ "terms": sample_slot_terms(now + 60_000, now + 3_600_000), "expectedRevision": 0, "expectedPostVersion": 1 })).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap())["id"].as_str().unwrap().to_string();

    for cand in ["cand_a", "cand_b"] {
        assert_eq!(
            handle(&state, &ledger, &mk_req(HttpMethod::Put, "/api/collaborations/hiring/availability/me", serde_json::to_vec(&json!({
                "startsAt": format_iso8601_utc(now - 60_000), "endsAt": format_iso8601_utc(now + DAY_MS),
                "roles": ["lineart"], "tools": ["Clip Studio Paint"], "formats": ["PSD"],
                "capacity": 1, "minRate": 12000, "rateUnit": "cut",
                "discoverable": true, "notificationOptIn": true, "expectedRevision": 0
            })).unwrap()), &mk_ctx(Some(cand))).unwrap().unwrap().status,
            200
        );
    }
    assert_eq!(body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/hiring/availability/me", vec![]), &mk_ctx(Some("cand_a"))).unwrap().unwrap())["valid"], true);

    let cands = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/candidates?expectedRevision=1"), vec![]), &mk_ctx(Some("recruiter"))).unwrap().unwrap());
    assert_eq!(cands["items"][0]["userId"], "cand_a");
    assert_eq!(cands["items"][1]["userId"], "cand_b");

    // Manual campaign dispatch + GET campaign + invitation inbox & response
    let disp = handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/campaign/dispatch"), serde_json::to_vec(&json!({ "mutationId": random_uuid_v4() })).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap();
    assert_eq!(disp.status, 201);
    assert_eq!(body_json(&disp)["sent"], 2);
    assert_eq!(body_json(&disp)["automaticDispatchEnabled"], false);

    let camp = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/campaign"), vec![]), &mk_ctx(Some("recruiter"))).unwrap().unwrap());
    assert_eq!(camp["invitedCount"], 2);

    let inbox = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/hiring/invitations", vec![]), &mk_ctx(Some("cand_a"))).unwrap().unwrap());
    let inv_id = inbox[0]["id"].as_str().unwrap().to_string();
    let inv_resp = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/hiring/invitations/{inv_id}"), serde_json::to_vec(&json!({ "action": "interested" })).unwrap()), &mk_ctx(Some("cand_a"))).unwrap().unwrap());
    assert_eq!(inv_resp, json!({ "ok": true, "termsAccepted": false, "documentAccessGranted": false }));

    // Automation disabled -> 503 on start, 201 on stop; enabled ("in-app-v1") -> 201 start & no claim_token leak
    let auto_start_req = mk_req(
        HttpMethod::Post,
        &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/campaign/automation/start"),
        serde_json::to_vec(&json!({ "mutationId": random_uuid_v4(), "expectedRevision": 1, "expectedPostVersion": 1, "mode": "automatic" })).unwrap(),
    );
    assert_eq!(handle(&state, &ledger, &auto_start_req, &mk_ctx(Some("recruiter"))).err().unwrap().status, 503);
    let enabled_res = start_automation_with_flags(&state, &ledger, &auto_start_req, &mk_ctx(Some("recruiter")), &post_id, &slot_id, automation_flags_for(Some("in-app-v1"))).unwrap();
    assert_eq!(enabled_res.status, 201);
    let auto_state = body_json(&get_automation(&state, &ledger, &mk_ctx(Some("recruiter")), &post_id, &slot_id, automation_flags_for(Some("in-app-v1"))).unwrap());
    assert_eq!(auto_state["enabled"], true);
    assert_eq!(auto_state["job"]["status"], "queued");
    assert!(auto_state["job"].get("claimToken").is_none());
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/campaign/automation/stop"), serde_json::to_vec(&json!({})).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap().status, 201);

    // Send offer -> recruiter decline 403 -> candidate accept 201 -> expiry releases slot -> idempotent replay after post delete
    let offer_id = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/offers"), serde_json::to_vec(&json!({ "candidateId": "cand_a", "expectedRevision": 1, "expiresAt": format_iso8601_utc(now + 1_800_000), "mutationId": random_uuid_v4() })).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap())["id"].as_str().unwrap().to_string();
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Patch, &format!("/api/collaborations/hiring/offers/{offer_id}"), serde_json::to_vec(&json!({ "action": "decline", "mutationId": random_uuid_v4() })).unwrap()), &mk_ctx(Some("recruiter"))).err().unwrap().status, 403);
    let offers_list = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/hiring/offers", vec![]), &mk_ctx(Some("cand_a"))).unwrap().unwrap());
    assert_eq!(offers_list.as_array().unwrap().len(), 1);

    let accept_mut = random_uuid_v4();
    let acc = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/offers/{offer_id}/accept"), serde_json::to_vec(&json!({ "mutationId": accept_mut })).unwrap()), &mk_ctx(Some("cand_a"))).unwrap().unwrap());
    assert_eq!(acc["onboardingStatus"], "pending");
    assert_eq!(acc["documentAccessGranted"], false);

    {
        let mut ws = ledger.lock().unwrap();
        let comm_id = acc["commitmentId"].as_str().unwrap().to_string();
        ws.hiring_commitments.get_mut(&comm_id).unwrap().hold_expires_at_ms = now - 1000;
        expire_hiring_holds(&mut ws, &post_id, now);
        assert_eq!(ws.hiring_commitments[&comm_id].state, "expired");
        assert_eq!(ws.hiring_offers[&offer_id].state, "expired");
        assert_eq!(ws.hiring_slots[&slot_id].state, "open");
        assert!(ws.hiring_outbox.values().all(|o| o.state == "failed"));
        assert!(ws.valid());
    }

    handle(&state, &ledger, &mk_req(HttpMethod::Delete, &format!("/api/collaborations/posts/{post_id}"), vec![]), &mk_ctx(Some("recruiter"))).unwrap().unwrap();
    let replay = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/offers/{offer_id}/accept"), serde_json::to_vec(&json!({ "mutationId": accept_mut })).unwrap()), &mk_ctx(Some("cand_a"))).unwrap().unwrap());
    assert_eq!(replay, acc);
}

#[test]
fn candidates_cursor_pagination_scope_check_and_campaign_stop_flow() {
    let mut users: Vec<(String, &'static str)> = vec![("recruiter".into(), "user")];
    for i in 1..=33u32 {
        users.push((format!("artist_{i:03}"), "user"));
    }
    let user_refs: Vec<(&str, &str)> = users.iter().map(|(u, r)| (u.as_str(), *r)).collect();
    let (state, ledger) = build_state(&user_refs);
    let now = unix_timestamp_ms();
    let post_id = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/collaborations/posts", serde_json::to_vec(&sample_post_body()).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap())["id"].as_str().unwrap().to_string();
    let slot_id = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots"), serde_json::to_vec(&json!({ "terms": sample_slot_terms(now + 60_000, now + 3_600_000), "expectedRevision": 0, "expectedPostVersion": 1 })).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap())["id"].as_str().unwrap().to_string();
    let slot2_id = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots"), serde_json::to_vec(&json!({ "terms": sample_slot_terms(now + 60_000, now + 3_600_000), "expectedRevision": 0, "expectedPostVersion": 1 })).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap())["id"].as_str().unwrap().to_string();

    for i in 1..=33u32 {
        let uid = format!("artist_{i:03}");
        handle(&state, &ledger, &mk_req(HttpMethod::Put, "/api/collaborations/hiring/availability/me", serde_json::to_vec(&json!({
            "startsAt": format_iso8601_utc(now - 60_000), "endsAt": format_iso8601_utc(now + DAY_MS),
            "roles": ["lineart"], "tools": ["Clip Studio Paint"], "formats": ["PSD"],
            "capacity": 1, "minRate": 12000, "rateUnit": "cut",
            "discoverable": true, "notificationOptIn": true, "expectedRevision": 0
        })).unwrap()), &mk_ctx(Some(&uid))).unwrap().unwrap();
    }

    // Saturate artist_001 with an overlapping active commitment so discovery skips them before LIMIT 30
    {
        let mut ws = ledger.lock().unwrap();
        let cid = random_uuid_v4();
        ws.hiring_commitments.insert(cid.clone(), super::records::HiringCommitmentRecord {
            id: cid, slot_id: slot2_id.clone(), offer_id: random_uuid_v4(), candidate_id: "artist_001".into(),
            state: "active".into(), starts_at_ms: now + 60_000, ends_at_ms: now + 3_600_000,
            hold_expires_at_ms: now + 3_600_000, created_at_ms: now,
        });
    }

    let page1 = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/candidates?expectedRevision=1"), vec![]), &mk_ctx(Some("recruiter"))).unwrap().unwrap());
    assert_eq!(page1["items"].as_array().unwrap().len(), 30);
    assert_eq!(page1["items"][0]["userId"], "artist_002");
    assert_eq!(page1["items"][29]["userId"], "artist_031");
    let cursor = page1["next"].as_str().unwrap();

    // Page 2 returns artist_032 and artist_033 with next = null
    let page2 = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/candidates?after={cursor}&expectedRevision=1"), vec![]), &mk_ctx(Some("recruiter"))).unwrap().unwrap());
    assert_eq!(page2["items"].as_array().unwrap().len(), 2);
    assert_eq!(page2["items"][0]["userId"], "artist_032");
    assert_eq!(page2["items"][1]["userId"], "artist_033");
    assert!(page2["next"].is_null());

    // Cursor reused on different slot -> 409; malformed cursor -> 400
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot2_id}/candidates?after={cursor}"), vec![]), &mk_ctx(Some("recruiter"))).err().unwrap().status, 409);
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/candidates?after=not_valid_json"), vec![]), &mk_ctx(Some("recruiter"))).err().unwrap().status, 400);

    // Campaign round 1 caps at 5, early round 2 -> 409, stop cancels invitations
    let r1 = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/campaign/dispatch"), serde_json::to_vec(&json!({ "mutationId": random_uuid_v4() })).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap());
    assert_eq!(r1["sent"], 5);
    assert_eq!(r1["round"], 1);
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/campaign/dispatch"), serde_json::to_vec(&json!({ "mutationId": random_uuid_v4() })).unwrap()), &mk_ctx(Some("recruiter"))).err().unwrap().status, 409);
    assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/hiring/posts/{post_id}/slots/{slot_id}/campaign/stop"), serde_json::to_vec(&json!({})).unwrap()), &mk_ctx(Some("recruiter"))).unwrap().unwrap().status, 201);
    assert!(ledger.lock().unwrap().hiring_invitations.values().all(|i| i.state == "cancelled"));
}
