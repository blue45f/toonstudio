#![forbid(unsafe_code)]
//! 납품 권리 확인서, 외부 검수 링크, BYOK 정책, 모델러·IP·고객지원·스킬 라우터 단위 테스트.

use serde_json::{json, Value};

use super::handle;
use super::skill_router_catalog::redact_text;
use super::tests::{body_json, make_ctx, make_harness, make_req};
use super::types::{RoleAssignmentRecord, GUEST_REVIEW_PIN_MAX_ENTRIES};
use crate::http_types::HttpMethod;

#[test]
fn rights_certificate_guest_links_and_byok_policies() {
    let (state, ledger, runtime) = make_harness();

    let cert_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/rights-certificate",
            vec![],
            Some(json!({
                "workTitle": "게이트 브레이커",
                "episodeLabel": "48화 최종",
                "creatorName": "김작가",
                "zeroUnauthorizedAiConfirmed": true,
                "verifiedAssets": [{
                    "assetName": "교실_복도.glb",
                    "category": "3d-bg",
                    "licenseType": "상용 영구권",
                    "licenseVerified": true
                }]
            })),
        ),
        &make_ctx(Some("issuer-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(cert_res.status, 201);
    let cert_j = body_json(&cert_res);
    let cert_id = cert_j["certificateId"].as_str().expect("cert_id").to_string();
    let digest = cert_j["sha256Digest"].as_str().expect("digest").to_string();
    assert!(cert_id.starts_with("cert_"));
    assert_eq!(cert_id.len(), 37);

    let verify_ok = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/rights-certificate/verify",
            vec![],
            Some(json!({ "certificateId": cert_id, "digest": digest })),
        ),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&verify_ok)["valid"], json!(true));

    let verify_bad = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/rights-certificate/verify",
            vec![],
            Some(json!({ "certificateId": cert_id, "digest": "0".repeat(64) })),
        ),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&verify_bad)["valid"], json!(false));

    let link_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/guest-links",
            vec![],
            Some(json!({ "workspaceId": "ws-48", "episodeCutLabel": "48화 검수", "ttlHours": 24 })),
        ),
        &make_ctx(Some("pd-kim")),
    )
    .expect("ok")
    .expect("res");
    let link_j = body_json(&link_res);
    let token = link_j["token"].as_str().expect("token").to_string();
    assert!(token.starts_with("grv_"));
    assert!(!ledger.lock().expect("lock").guest_links.contains_key(&token));

    let sess = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/guest-links/session",
            vec![],
            Some(json!({ "token": token })),
        ),
        &make_ctx(None),
    )
    .expect("ok")
    .expect("res");
    assert!(body_json(&sess).get("token").is_none());

    for cut in 1..=GUEST_REVIEW_PIN_MAX_ENTRIES {
        let r = handle(
            &state,
            &ledger,
            &runtime,
            &make_req(
                HttpMethod::Post,
                "/api/studio-ecosystem/handoff/guest-links/pins",
                vec![],
                Some(json!({ "token": token, "reviewerLabel": "편집자", "cutNumber": cut, "noteKo": "수정" })),
            ),
            &make_ctx(None),
        )
        .expect("pin ok")
        .expect("res");
        assert_eq!(r.status, 201);
    }
    let pin_overflow = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/guest-links/pins",
            vec![],
            Some(json!({ "token": token, "reviewerLabel": "편집자", "cutNumber": 201, "noteKo": "초과" })),
        ),
        &make_ctx(None),
    )
    .map(|_| ()).expect_err("201st pin 409");
    assert_eq!(pin_overflow.status, 409);

    let revoke_forbid = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/guest-links/revoke",
            vec![],
            Some(json!({ "token": token })),
        ),
        &make_ctx(Some("other-user")),
    )
    .map(|_| ()).expect_err("revoke non-creator 403");
    assert_eq!(revoke_forbid.status, 403);

    let _ = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/guest-links/revoke",
            vec![],
            Some(json!({ "token": token })),
        ),
        &make_ctx(Some("pd-kim")),
    )
    .expect("revoked");

    let revoked_sess = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/guest-links/session",
            vec![],
            Some(json!({ "token": token })),
        ),
        &make_ctx(None),
    )
    .map(|_| ()).expect_err("revoked 403");
    assert_eq!(revoked_sess.status, 403);

    let byok_denied = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/handoff/byok/ws-team", vec![], None),
        &make_ctx(Some("member-1")),
    )
    .map(|_| ()).expect_err("non-owner 403");
    assert_eq!(byok_denied.status, 403);

    ledger.lock().expect("lock").set_workspace_owner("ws-team", "owner-1");
    let synthetic_hint = ["hint", "opaque", "9A7F"].join("-");
    let cfg_res = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/byok/ws-team",
            vec![],
            Some(json!({
                "workspaceId": "ignored-other-ws",
                "enabled": true,
                "provider": "openai",
                "keyTailHint": synthetic_hint
            })),
        ),
        &make_ctx(Some("owner-1")),
    )
    .expect("ok")
    .expect("res");
    let cfg_j = body_json(&cfg_res);
    assert_eq!(cfg_j["workspaceId"], json!("ws-team"));
    assert_eq!(cfg_j["maskedKeyHint"], json!("****-9A7F"));
    assert_eq!(cfg_j["platformTokenChargeKrw"], json!(0));
    assert!(!cfg_j.to_string().contains("opaque"));

    ledger.lock().expect("lock").set_workspace_owner("ws-team", "owner-2");
    let old_owner_err = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/handoff/byok/ws-team", vec![], None),
        &make_ctx(Some("owner-1")),
    )
    .map(|_| ()).expect_err("old owner 403");
    assert_eq!(old_owner_err.status, 403);

    let new_owner_get = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/handoff/byok/ws-team", vec![], None),
        &make_ctx(Some("owner-2")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&new_owner_get)["enabled"], json!(false));
    assert_eq!(body_json(&new_owner_get)["maskedKeyHint"], Value::Null);
    runtime.shutdown();
}

#[test]
fn modeler_ip_support_triage_and_skill_router_redaction() {
    let (state, ledger, runtime) = make_harness();

    let modeler = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/modeler/compile",
            vec![],
            Some(json!({
                "artStyle": "rofan-glow",
                "cameraShot": "bust-shot",
                "lighting": "sunlit-window",
                "backgroundPrompt": "황궁 테라스"
            })),
        ),
        &make_ctx(Some("u-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(
        body_json(&modeler)["renderPasses"],
        json!(["lineart", "flat-color", "cel-shade", "composite"])
    );

    let ip_ready = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/ip/evaluate",
            vec![],
            Some(json!({ "workTitle": "게이트", "publishedEpisodes": 40, "hasCleanRightsBom": true })),
        ),
        &make_ctx(Some("u-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&ip_ready)["status"], json!("ready"));

    let triage = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/support/triage",
            vec![],
            Some(json!({ "message": "환불 문의합니다" })),
        ),
        &make_ctx(Some("u-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(body_json(&triage)["category"], json!("billing-refund"));
    assert_eq!(body_json(&triage)["suggestHumanEscalation"], json!(true));

    let dyn_secret = ["sk", "synthetic", "00000000000000000000"].join("-");
    let email = format!("creator.lead@{}", "studio.example.test");
    let routed = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/skills/route",
            vec![],
            Some(json!({
                "query": format!("웹툰 ㅈ듀헤ㅕ 브러쉬 쉐이더 최적화 {dyn_secret} {email} /Users/alice/.agents/skills/demo"),
                "files": "src/gpu/brush.wgsl",
                "topK": 3,
                "maxParallelAgents": 2,
                "includePlan": true
            })),
        ),
        &make_ctx(Some("u-1")),
    )
    .expect("ok")
    .expect("res");
    assert_eq!(routed.status, 201);
    let rj = body_json(&routed);
    let raw_out = rj.to_string();
    assert_eq!(rj["inputRedacted"], json!(true));
    assert!(!raw_out.contains(&dyn_secret));
    assert!(!raw_out.contains(&email));
    assert!(!raw_out.contains("/Users/"));
    assert!(rj["totalMatched"].as_u64().unwrap_or(0) > 0);

    let bundle = &rj["activationBundle"];
    let wall = bundle["estimatedWallClockSec"].as_u64().unwrap_or(0);
    let save = bundle["realizedSaveSec"].as_u64().unwrap_or(0);
    let seq = bundle["estimatedSequentialSec"].as_u64().unwrap_or(0);
    let idle = bundle["idleWorkerSlotSec"].as_u64().unwrap_or(0);
    let conc = bundle["maxConcurrency"].as_u64().unwrap_or(1);
    assert_eq!(wall + save, seq);
    assert_eq!(seq + idle, conc * wall);

    let bad_topk = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/skills/route",
            vec![],
            Some(json!({ "query": "웹툰 브러시", "topK": 99 })),
        ),
        &make_ctx(Some("u-1")),
    )
    .map(|_| ()).expect_err("topK 99 400");
    assert_eq!(bad_topk.status, 400);
    runtime.shutdown();
}

#[test]
fn byok_blocks_cross_workspace_studio_owner_takeover_and_preserves_owner() {
    let (state, ledger, runtime) = make_harness();
    {
        let mut guard = ledger.lock().expect("lock");
        guard.provision_assignment(RoleAssignmentRecord {
            user_id: "owner-alpha".into(),
            display_name: "알파 대표".into(),
            role_id: "studio_owner".into(),
            scope_type: "studio".into(),
            scope_id: "ws-alpha".into(),
            extra_granted: None,
            explicitly_revoked: None,
            allowed_ip_cidrs: None,
        });
        guard.provision_assignment(RoleAssignmentRecord {
            user_id: "owner-beta".into(),
            display_name: "베타 대표".into(),
            role_id: "studio_owner".into(),
            scope_type: "studio".into(),
            scope_id: "ws-beta".into(),
            extra_granted: None,
            explicitly_revoked: None,
            allowed_ip_cidrs: None,
        });
        guard.provision_assignment(RoleAssignmentRecord {
            user_id: "owner-global".into(),
            display_name: "전역 대표".into(),
            role_id: "studio_owner".into(),
            scope_type: "studio".into(),
            scope_id: "*".into(),
            extra_granted: None,
            explicitly_revoked: None,
            allowed_ip_cidrs: None,
        });
    }

    let created = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/byok/ws-alpha",
            vec![],
            Some(json!({ "enabled": true, "provider": "openai", "keyTailHint": "1234" })),
        ),
        &make_ctx(Some("owner-alpha")),
    )
    .expect("alpha owner sets byok")
    .expect("res");
    assert_eq!(created.status, 201);

    // 타 워크스페이스(ws-beta) studio_owner는 ws-alpha BYOK 조회·변경 모두 403 차단.
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &make_req(HttpMethod::Get, "/api/studio-ecosystem/handoff/byok/ws-alpha", vec![], None),
            &make_ctx(Some("owner-beta")),
        )
        .map(|_| ())
        .expect_err("cross-ws GET forbidden")
        .status,
        403
    );
    assert_eq!(
        handle(
            &state,
            &ledger,
            &runtime,
            &make_req(
                HttpMethod::Post,
                "/api/studio-ecosystem/handoff/byok/ws-alpha",
                vec![],
                Some(json!({ "enabled": true, "provider": "gemini", "keyTailHint": "9999" })),
            ),
            &make_ctx(Some("owner-beta")),
        )
        .map(|_| ())
        .expect_err("cross-ws POST takeover forbidden")
        .status,
        403
    );

    // 와일드카드("*") studio_owner가 갱신해도 기존 owner_user_id("owner-alpha")를 덮어쓰지 않고 보존.
    let updated = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(
            HttpMethod::Post,
            "/api/studio-ecosystem/handoff/byok/ws-alpha",
            vec![],
            Some(json!({ "enabled": true, "provider": "anthropic", "keyTailHint": "ABCD" })),
        ),
        &make_ctx(Some("owner-global")),
    )
    .expect("global owner update ok")
    .expect("res");
    assert_eq!(updated.status, 201);
    assert_eq!(
        ledger
            .lock()
            .expect("lock")
            .byok_policies
            .get("ws-alpha")
            .map(|p| p.owner_user_id.as_str()),
        Some("owner-alpha")
    );
    let alpha_get = handle(
        &state,
        &ledger,
        &runtime,
        &make_req(HttpMethod::Get, "/api/studio-ecosystem/handoff/byok/ws-alpha", vec![], None),
        &make_ctx(Some("owner-alpha")),
    )
    .expect("alpha owner still retains access")
    .expect("res");
    assert_eq!(body_json(&alpha_get)["provider"], json!("anthropic"));
    runtime.shutdown();
}

#[test]
fn skill_router_redacts_case_insensitive_bearer_and_full_pem_blocks() {
    let tok_a = ["abcde12345", "fghij67890", "klmno"].join("");
    let tok_b = ["ZYXWV98765", "UTSRQ43210", "PONML"].join("");
    let bearer_input = format!("auth1: bearer {tok_a} / auth2: BEARER {tok_b} / auth3: Bearer {tok_a}");
    let bearer_out = redact_text(&bearer_input);
    assert!(!bearer_out.contains(&tok_a), "{bearer_out}");
    assert!(!bearer_out.contains(&tok_b), "{bearer_out}");
    assert_eq!(bearer_out.matches("[비밀값 마스킹됨]").count(), 3);

    let secret_b64 = "MIIEowIBAAKCAQEASyntheticPrivateKeyBodyLine1234567890==";
    let pem_begin = ["-----BEGIN ", "RSA ", "PRIVATE KEY-----"].join("");
    let pem_end = ["-----END ", "RSA ", "PRIVATE KEY-----"].join("");
    let closed_pem = format!("before\n{pem_begin}\n{secret_b64}\nSECOND_SECRET_LINE\n{pem_end}\nafter");
    let closed_out = redact_text(&closed_pem);
    assert!(!closed_out.contains(secret_b64), "{closed_out}");
    assert!(!closed_out.contains("SECOND_SECRET_LINE"), "{closed_out}");
    assert!(!closed_out.contains("END RSA"), "{closed_out}");
    assert!(closed_out.contains("before\n[비밀값 마스킹됨]\nafter"), "{closed_out}");

    let unclosed_begin = ["-----BEGIN ", "PRIVATE KEY-----"].join("");
    let unclosed_pem = format!("prefix\n{unclosed_begin}\n{secret_b64}\ntrailing_key_bytes");
    let unclosed_out = redact_text(&unclosed_pem);
    assert!(!unclosed_out.contains(secret_b64), "{unclosed_out}");
    assert!(!unclosed_out.contains("trailing_key_bytes"), "{unclosed_out}");
    assert_eq!(unclosed_out, "prefix\n[비밀값 마스킹됨]");
}
