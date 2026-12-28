#![forbid(unsafe_code)]
//! 신뢰 배지, 파티 인계 팩, PSD 바이너리 프리플라이트, 무상 합평 클래스룸 단위 테스트.

use serde_json::json;

use super::handle;
use super::plaza_preflight::parse_psd_header_base64;
use super::tests::{body_json, make_ctx, make_harness, make_req};
use crate::crypto::base64_encode;
use crate::http_types::HttpMethod;

fn build_psd_header_b64(width: u32, height: u32, color_mode: u16) -> String {
    let mut buf = [0_u8; 26];
    buf[0..4].copy_from_slice(b"8BPS");
    buf[4..6].copy_from_slice(&1_u16.to_be_bytes());
    buf[12..14].copy_from_slice(&4_u16.to_be_bytes());
    buf[14..18].copy_from_slice(&height.to_be_bytes());
    buf[18..22].copy_from_slice(&width.to_be_bytes());
    buf[22..24].copy_from_slice(&8_u16.to_be_bytes());
    buf[24..26].copy_from_slice(&color_mode.to_be_bytes());
    base64_encode(&buf)
}

#[test]
fn trust_badges_self_record_dedupe_pair_limit_and_tiers() {
    let (state, ledger, runtime) = make_harness();

    let empty = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/plaza/trust-badges", vec![], None),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&empty)["items"], json!([]));

    let self_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/trust-badges/record",
            vec![],
            Some(json!({
                "avatarId": "av-1",
                "handoffReference": "h-self",
                "deliveredOnTime": true,
                "passedFirstLock": true
            })),
        ),
        &make_ctx(Some("av-1")),
    )
    .map(|_| ()).expect_err("self record forbidden");
    assert_eq!(self_err.status, 403);

    let rec1 = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/trust-badges/record",
            vec![],
            Some(json!({
                "avatarId": "av-1",
                "nickname": "민서",
                "handoffReference": "h-1",
                "deliveredOnTime": true,
                "passedFirstLock": true,
                "responseMinutes": 8
            })),
        ),
        &make_ctx(Some("pd-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(rec1.status, 201);
    assert_eq!(body_json(&rec1)["badgeTier"], json!("unverified"));

    let dup_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/trust-badges/record",
            vec![],
            Some(json!({
                "avatarId": "av-1",
                "handoffReference": "h-1",
                "deliveredOnTime": true,
                "passedFirstLock": true
            })),
        ),
        &make_ctx(Some("pd-1")),
    )
    .map(|_| ()).expect_err("dup conflict");
    assert_eq!(dup_err.status, 409);

    for (idx, reporter) in [(2, "pd-1"), (3, "pd-2")] {
        let r = handle(
            &state,
            &ledger,
            &runtime,
            &make_req(
                HttpMethod::Post,
                "/api/studio-ecosystem/plaza/trust-badges/record",
                vec![],
                Some(json!({
                    "avatarId": "av-1",
                    "handoffReference": format!("h-{idx}"),
                    "deliveredOnTime": true,
                    "passedFirstLock": true,
                    "responseMinutes": 9
                })),
            ),
            &make_ctx(Some(reporter)),
        )
        .expect("ok")
        .expect("res");
        if idx == 3 {
            let b = body_json(&r);
            assert_eq!(b["badgeTier"], json!("verified-handoff"));
            assert_eq!(b["distinctReporterCount"], json!(2));
            assert_eq!(b["basis"], json!("reporter-declared"));
        }
    }

    for idx in 3..=10 {
        let _ = handle(
            &state,
            &ledger,
            &runtime,
            &make_req(
                HttpMethod::Post,
                "/api/studio-ecosystem/plaza/trust-badges/record",
                vec![],
                Some(json!({
                    "avatarId": "av-1",
                    "handoffReference": format!("pair-{idx}"),
                    "deliveredOnTime": true,
                    "passedFirstLock": true
                })),
            ),
            &make_ctx(Some("pd-1")),
        )
        .expect("within 10");
    }
    let limit_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/trust-badges/record",
            vec![],
            Some(json!({
                "avatarId": "av-1",
                "handoffReference": "pair-11",
                "deliveredOnTime": true,
                "passedFirstLock": true
            })),
        ),
        &make_ctx(Some("pd-1")),
    )
    .map(|_| ()).expect_err("pair limit 409");
    assert_eq!(limit_err.status, 409);
    runtime.shutdown();
}

#[test]
fn starter_kit_ownership_psd_preflight_and_academy_classrooms() {
    let (state, ledger, runtime) = make_harness();

    let party_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/parties",
            vec![],
            Some(json!({ "title": "시계탑 파티" })),
        ),
        &make_ctx(Some("party-owner")),
    )
    .expect("ok")
    .expect("res");
    let party_id = body_json(&party_res)["partyId"].as_str().expect("id").to_string();
    let kit_path = format!("/api/studio-ecosystem/plaza/parties/{party_id}/starter-kit");
    let kit_body = json!({
        "workTitle": "황녀의 시계탑",
        "canvasWidthPx": 1440,
        "dpi": 300,
        "colorProfile": "sRGB",
        "brushSpecKo": "G펜 6px",
        "perspectiveGuideKo": "1점 투시",
        "colorChips": [{ "roleKo": "여주 눈동자", "hex": "#7c3aed" }]
    });

    let intruder_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Post, &kit_path, vec![], Some(kit_body.clone())),
        &make_ctx(Some("intruder")),
    )
    .map(|_| ()).expect_err("squatter forbidden");
    assert_eq!(intruder_err.status, 403);

    let saved = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Post, &kit_path, vec![], Some(kit_body)),
        &make_ctx(Some("party-owner")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(saved.status, 201);
    assert_eq!(body_json(&saved)["colorChips"][0]["hex"], json!("#7C3AED"));

    let fetched = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, &kit_path, vec![], None),
        &make_ctx(Some("party-owner")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(fetched.status, 200);
    assert_eq!(body_json(&fetched)["canvasWidthPx"], json!(1440));

    let ok_psd = build_psd_header_b64(1440, 8000, 3);
    let parsed = parse_psd_header_base64(&ok_psd).expect("valid psd");
    assert_eq!(parsed.width_px, 1440);
    assert_eq!(parsed.height_px, 8000);
    assert_eq!(parsed.color_profile, "sRGB");

    let pass_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/preflight-check",
            vec![],
            Some(json!({
                "partyId": party_id,
                "fileName": "ep01.psd",
                "headerBase64": ok_psd,
                "reportedDpi": 300,
                "changedLayerNames": ["선화_수정"],
                "unresolvedMandatoryPinCount": 0
            })),
        ),
        &make_ctx(Some("party-owner")),
    )
    .expect("ok")
    .expect("res");
    let pj = body_json(&pass_res);
    assert_eq!(pj["passed"], json!(true));
    assert_eq!(pj["parsedFromBinary"], json!(true));
    assert_eq!(pj["issues"], json!([]));

    let bad_cmyk = build_psd_header_b64(1200, 8000, 4);
    let block_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/plaza/preflight-check",
            vec![],
            Some(json!({
                "partyId": party_id,
                "fileName": "wrong.psd",
                "headerBase64": bad_cmyk,
                "reportedDpi": 72,
                "changedLayerNames": [],
                "unresolvedMandatoryPinCount": 2
            })),
        ),
        &make_ctx(Some("party-owner")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&block_res)["passed"], json!(false));

    let room_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/academy/classrooms",
            vec![],
            Some(json!({
                "institutionName": "한국웹툰대학교",
                "courseTitle": "웹툰 제작실습",
                "instructorName": "박교수",
                "cohortSize": 30
            })),
        ),
        &make_ctx(Some("instructor-1")),
    )
    .expect("ok")
    .expect("res");
    let room_j = body_json(&room_res);
    assert_eq!(room_j["feeKrw"], json!(0));
    let room_id = room_j["classroomId"].as_str().expect("id").to_string();
    let invite = room_j["inviteCode"].as_str().expect("invite").to_string();
    assert!(invite.starts_with("ACAD-"));

    let sub_path = format!("/api/studio-ecosystem/academy/classrooms/{room_id}/submissions");
    let outsider_sub = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            &sub_path,
            vec![],
            Some(json!({ "studentName": "외부인", "episodeCutLabel": "침입" })),
        ),
        &make_ctx(Some("outsider")),
    )
    .map(|_| ()).expect_err("invite required");
    assert_eq!(outsider_sub.status, 403);

    let ok_sub = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            &sub_path,
            vec![],
            Some(json!({
                "studentName": "김서윤",
                "episodeCutLabel": "1화",
                "inviteCode": invite,
                "unresolvedPinCount": 0,
                "passedSpecPreflight": true
            })),
        ),
        &make_ctx(Some("student-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&ok_sub)["approvalLocked"], json!(false));

    let outsider_list = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/academy/classrooms", vec![], None),
        &make_ctx(Some("outsider")),
    )
    .expect("ok")
    .expect("res");
    let masked = &body_json(&outsider_list)["items"][0];
    assert!(masked.get("inviteCode").is_none());
    assert_eq!(masked["submissions"], json!([]));

    let owner_list = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/academy/classrooms", vec![], None),
        &make_ctx(Some("instructor-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(
        body_json(&owner_list)["items"][0]["submissions"].as_array().map(Vec::len),
        Some(1)
    );
    runtime.shutdown();
}

#[test]
fn with_ledger_bypasses_journal_in_pg17_runtime_and_preserves_standalone_wal() {
    use std::sync::{Arc, Mutex};

    use crate::config::{CoreRuntimeMode, ServerConfig};
    use crate::routes::domain_store::{DomainStore, Ledger};
    use crate::routes::studio_ecosystem::{with_ledger, StudioEcosystemLedger};
    use crate::routes::CoreState;
    use crate::rust_db_adapter::RustDbStorage;

    // 1) rust-pg17-runtime: single-instance ephemeral Mutex, never journal.run / WAL.
    let pg_db = Arc::new(RustDbStorage::open_in_memory().unwrap());
    let mut pg_state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        pg_db.clone(),
        pg_db.backend_label(),
    );
    pg_state.config.runtime_mode = CoreRuntimeMode::RustPg17Runtime;
    let pg_ledger = Mutex::new(StudioEcosystemLedger::default());
    with_ledger(&pg_state, &pg_ledger, false, |d| {
        d.set_workspace_owner("ws-ephemeral", "owner-1");
        Ok(())
    })
    .expect("ephemeral mutation ok");
    assert!(pg_db.load(StudioEcosystemLedger::NAME).unwrap().is_none());
    assert_eq!(
        pg_ledger
            .lock()
            .unwrap()
            .workspace_owners
            .get("ws-ephemeral")
            .map(String::as_str),
        Some("owner-1")
    );

    // 2) rust-standalone: preserves WAL persistence through journal.run.
    let wal_db = Arc::new(RustDbStorage::open_in_memory().unwrap());
    let wal_state = CoreState::with_storage(
        ServerConfig::from_env_map(|_| None).unwrap(),
        wal_db.clone(),
        wal_db.backend_label(),
    );
    let wal_ledger = Mutex::new(StudioEcosystemLedger::default());
    with_ledger(&wal_state, &wal_ledger, false, |d| {
        d.set_workspace_owner("ws-wal", "owner-1");
        Ok(())
    })
    .expect("wal mutation ok");
    assert!(wal_db.load(StudioEcosystemLedger::NAME).unwrap().is_some());
}
