#![forbid(unsafe_code)]

use bytes::Bytes;
use serde_json::json;

use super::custom_voice_provider::{inspect_custom_voice_wave, CUSTOM_VOICE_CONSENT_POLICY};
use super::custom_voices::CustomVoiceRecord;
use super::handle;
use super::mesh_tokens_and_glb::{
    inspect_glb_envelope_bytes, is_valid_artifact_filename, sign_mesh_artifact_token,
    sign_mesh_job_token, verify_mesh_artifact_token, verify_mesh_job_token,
    PrivateObjectReference, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES,
};
use super::tests::{
    ctx, expect_err, expect_ok, json_req, make_pcm16_wav, make_state, mk_req, ok_bytes, ok_json,
    resp_header, resp_json, EnvGuard, MockOutbound, ENV_LOCK,
};
use crate::crypto::{base64_encode, hex_encode, hmac_sha256, random_uuid_v4, sha256_hex, unix_timestamp_ms};
use crate::http_types::HttpMethod;
use crate::outbound_http::OutboundError;

fn make_glb(json_chunk: &[u8], bin_chunk: Option<&[u8]>) -> Vec<u8> {
    assert_eq!(json_chunk.len() % 4, 0);
    let mut out = Vec::new();
    let total = 12 + 8 + json_chunk.len() + bin_chunk.map(|b| 8 + b.len()).unwrap_or(0);
    out.extend_from_slice(&0x4654_6c67_u32.to_le_bytes());
    out.extend_from_slice(&2_u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(json_chunk.len() as u32).to_le_bytes());
    out.extend_from_slice(&0x4e4f_534a_u32.to_le_bytes());
    out.extend_from_slice(json_chunk);
    if let Some(bin) = bin_chunk {
        assert_eq!(bin.len() % 4, 0);
        out.extend_from_slice(&(bin.len() as u32).to_le_bytes());
        out.extend_from_slice(&0x004e_4942_u32.to_le_bytes());
        out.extend_from_slice(bin);
    }
    out
}

#[test]
fn mesh_job_and_artifact_tokens_meshy_redaction_and_307_redirect() {
    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let r2_fp = format!(
        "sha256:{}",
        sha256_hex(b"source=cloudflare-r2\nderived=cloudflare-r2\nexport=cloudflare-r2")
    );
    let _env = EnvGuard::set(&[
        ("NODE_ENV", Some("test")),
        ("AUTH_SESSION_SECRET", Some("mesh-secret-0123456789abcdef0123456789")),
        ("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED", Some("true")),
        ("CREATOR_INTELLIGENCE_MESHY_ENABLED", Some("true")),
        ("MESHY_API_KEY", Some("meshy-top-secret-key")),
        ("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false")),
        ("SUPABASE_OBJECT_STORAGE_ENABLED", None),
    ]);
    let job_id = "018a210d-8ba4-705c-b111-1f1776f7f578";
    let err_msg = format!("{} meshy-top-secret-key https://priv.example.org/a?tok=1", "x".repeat(490));
    let mock = MockOutbound::new(vec![
        ok_json(202, json!({ "id": job_id })),
        ok_json(200, json!({ "id": job_id, "status": "FAILED", "progress": 10, "task_error": { "message": err_msg }, "output": null })),
    ]);
    let (state, ledger) = make_state(mock.clone(), false);

    let created = handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/mesh/jobs", &[("idempotency-key", "mesh-key-0001")], &json!({ "imageUrl": "https://images.example.org/ref.png" })), &ctx(Some("user-a")), None).unwrap().unwrap();
    assert_eq!(created.status, 201);
    let signed_job = resp_json(&created)["jobId"].as_str().unwrap().to_string();
    assert!(signed_job.starts_with("v1."));
    assert_ne!(signed_job, job_id);

    let wrong_user = expect_err(handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/creator-intelligence/mesh/jobs/{signed_job}"), &[], Bytes::new()), &ctx(Some("user-b")), None));
    assert_eq!(wrong_user.status, 400);

    let polled = handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/creator-intelligence/mesh/jobs/{signed_job}"), &[], Bytes::new()), &ctx(Some("user-a")), None).unwrap().unwrap();
    assert_eq!(polled.status, 200);
    let polled_json = resp_json(&polled);
    assert_eq!(polled_json["jobId"], json!(signed_job));
    assert!(!polled_json["taskError"].as_str().unwrap().contains("meshy-top-secret"));
    assert!(polled_json["taskError"].as_str().unwrap().starts_with(&format!("{} [redacted", "x".repeat(490))));

    let tok = sign_mesh_job_token(&state, "user-a", job_id, 1_000).unwrap();
    assert_eq!(verify_mesh_job_token(&state, &tok, "user-a", 2_000).as_deref(), Some(job_id));
    assert!(verify_mesh_job_token(&state, &format!("{tok}x"), "user-a", 2_000).is_none());
    assert!(verify_mesh_job_token(&state, &tok, "user-a", 8 * 86_400_000).is_none());
    assert!(is_valid_artifact_filename("mesh_job_123.glb"));
    assert!(!is_valid_artifact_filename("../evil.glb"));
    assert!(!is_valid_artifact_filename("bad\"quote.glb"));

    let _r2_env = EnvGuard::set(&[
        ("PRIVATE_OBJECT_STORAGE_ENABLED", Some("true")),
        ("PRIVATE_OBJECT_STORAGE_SOURCE_PROVIDER", Some("cloudflare-r2")),
        ("PRIVATE_OBJECT_STORAGE_DERIVED_PROVIDER", Some("cloudflare-r2")),
        ("PRIVATE_OBJECT_STORAGE_EXPORT_PROVIDER", Some("cloudflare-r2")),
        ("PRIVATE_OBJECT_STORAGE_ROUTING_FINGERPRINT", Some(&r2_fp)),
        ("R2_OBJECT_STORAGE_ENABLED", Some("true")),
        ("R2_OBJECT_STORAGE_PRIVATE_BUCKETS_CONFIRMED", Some("true")),
        ("R2_OBJECT_STORAGE_ENDPOINT", Some("https://r2.example.test")),
        ("R2_OBJECT_STORAGE_REGION", Some("auto")),
        ("R2_OBJECT_STORAGE_ACCESS_KEY_ID", Some("AKIA12345678")),
        ("R2_OBJECT_STORAGE_SECRET_ACCESS_KEY", Some("secret-access-key-0123456789")),
        ("R2_OBJECT_STORAGE_DERIVED_BUCKET", Some("toon-derived")),
    ]);
    let digest = "a".repeat(64);
    let obj = PrivateObjectReference {
        contract_version: "toonspectrum.private-object-storage.v2".into(),
        provider_id: Some("cloudflare-r2".into()),
        purpose: "derived".into(),
        digest: format!("sha256:{digest}"),
        object_path: format!("sha256/aa/{digest}"),
        byte_length: 128,
        content_type: "model/gltf-binary".into(),
    };
    let art_tok = sign_mesh_artifact_token(&state, "user-a", obj, "mesh_job_123.glb", unix_timestamp_ms()).unwrap();
    assert!(verify_mesh_artifact_token(&state, &art_tok, "user-b", unix_timestamp_ms()).is_none());
    let redir = handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/creator-intelligence/mesh/artifacts/{art_tok}"), &[], Bytes::new()), &ctx(Some("user-a")), None).unwrap().unwrap();
    assert_eq!(redir.status, 307);
    assert_eq!(resp_header(&redir, "content-disposition"), Some("inline; filename=\"mesh_job_123.glb\""));
    assert_eq!(resp_header(&redir, "x-content-type-options"), Some("nosniff"));
    assert_eq!(resp_header(&redir, "cache-control"), Some("private, no-store"));
    assert!(resp_header(&redir, "location").unwrap().starts_with("https://r2.example.test/toon-derived/sha256/aa/"));
}

#[test]
fn custom_voices_lifecycle_all_six_routes_capacity_and_hmac_refresh() {
    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let meta_secret = "fixture-only-voice-metadata-secret-32b";
    let _env = EnvGuard::set(&[
        ("NODE_ENV", Some("test")),
        ("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED", Some("true")),
        ("CREATOR_INTELLIGENCE_CUSTOM_VOICE_ENABLED", Some("true")),
        ("ELEVENLABS_API_KEY", Some("el-cv-key")),
        ("CREATOR_CUSTOM_VOICE_METADATA_SECRET", Some(meta_secret)),
    ]);
    let wav5 = make_pcm16_wav(8_000, 5);
    assert!(inspect_custom_voice_wave(&wav5, 5.0, 60.0, None).is_ok());
    let wav24 = make_pcm16_wav(24_000, 2);
    let mock = MockOutbound::new(vec![
        ok_json(200, json!({ "voice_id": "el_v_ready", "requires_verification": false })),
        ok_bytes(200, "application/octet-stream", vec![0, 0, 255, 127]),
        ok_bytes(200, "audio/wav", wav24.clone()),
        Err(OutboundError::Network),
        ok_bytes(404, "application/json", vec![]),
    ]);
    let (state, ledger) = make_state(mock.clone(), false);

    assert_eq!(expect_err(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/custom-voices", &[], Bytes::new()), &ctx(None), None)).status, 401);
    assert_eq!(expect_err(handle(&state, &ledger, &mk_req(HttpMethod::Delete, "/api/creator-intelligence/custom-voices/not-a-uuid", &[], Bytes::new()), &ctx(Some("owner")), None)).status, 400);

    let create_body = json!({
        "expectedOwnerId": "owner",
        "requestId": random_uuid_v4(),
        "name": "내 목소리",
        "sampleBase64": base64_encode(&wav5),
        "consent": {
            "policy": CUSTOM_VOICE_CONSENT_POLICY,
            "ownVoice": true,
            "allowSynthesis": true,
            "allowProviderProcessing": true
        }
    });
    let c1 = handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/custom-voices", &[("idempotency-key", "cv-create-0001")], &create_body), &ctx(Some("owner")), None).unwrap().unwrap();
    assert_eq!(c1.status, 201);
    let v1 = resp_json(&c1);
    assert_eq!(v1["state"], json!("ready"));
    assert!(v1.get("providerVoiceId").is_none());
    let v1_id = v1["id"].as_str().unwrap().to_string();

    let list_owner = handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/custom-voices", &[], Bytes::new()), &ctx(Some("owner")), None).unwrap().unwrap();
    assert_eq!(list_owner.status, 200);
    assert_eq!(resp_json(&list_owner)["voices"].as_array().unwrap().len(), 1);
    let list_other = handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/custom-voices", &[], Bytes::new()), &ctx(Some("other")), None).unwrap().unwrap();
    assert_eq!(resp_json(&list_other)["voices"].as_array().unwrap().len(), 0);

    let syn = handle(&state, &ledger, &json_req(HttpMethod::Post, &format!("/api/creator-intelligence/custom-voices/{v1_id}/synthesize"), &[("idempotency-key", "cv-syn-0001")], &json!({ "text": "대사 테스트" })), &ctx(Some("owner")), None).unwrap().unwrap();
    assert_eq!(syn.status, 201);
    assert_eq!(resp_json(&syn)["mimeType"], json!("audio/wav"));

    let conv = handle(&state, &ledger, &json_req(HttpMethod::Post, &format!("/api/creator-intelligence/custom-voices/{v1_id}/convert"), &[("idempotency-key", "cv-conv-0001")], &json!({
        "expectedOwnerId": "owner",
        "audioBase64": base64_encode(&wav5),
        "consent": { "ownOrAuthorizedSource": true, "allowVoiceConversion": true, "allowProviderProcessing": true }
    })), &ctx(Some("owner")), None).unwrap().unwrap();
    assert_eq!(conv.status, 201);
    assert_eq!(resp_json(&conv)["sampleRate"], json!(24_000));

    let mut wav5_b = wav5.clone();
    wav5_b[44] = 99;
    let c2 = handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/custom-voices", &[("idempotency-key", "cv-create-0002")], &json!({
        "expectedOwnerId": "owner",
        "requestId": random_uuid_v4(),
        "name": "두번째 목소리",
        "sampleBase64": base64_encode(&wav5_b),
        "consent": { "policy": CUSTOM_VOICE_CONSENT_POLICY, "ownVoice": true, "allowSynthesis": true, "allowProviderProcessing": true }
    })), &ctx(Some("owner")), None).unwrap().unwrap();
    assert_eq!(c2.status, 201);
    let v2 = resp_json(&c2);
    assert_eq!(v2["state"], json!("ambiguous"));
    let v2_id = v2["id"].as_str().unwrap().to_string();

    let v2_sample_hash = sha256_hex(&wav5_b);
    let binding_payload = serde_json::to_string(&["owner", v2_id.as_str(), v2_sample_hash.as_str()]).unwrap();
    let binding = hex_encode(&hmac_sha256(meta_secret.as_bytes(), binding_payload.as_bytes()));
    mock.responses.lock().unwrap().push_front(ok_json(200, json!({
        "voices": [{
            "voice_id": "el_v_recovered",
            "name": format!("toonstudio-{v2_id}"),
            "labels": { "toonstudio_voice_id": v2_id, "toonstudio_binding": binding },
            "voice_verification": { "requires_verification": false, "is_verified": true }
        }]
    })));
    let ref_res = handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/creator-intelligence/custom-voices/{v2_id}/refresh"), &[], Bytes::new()), &ctx(Some("owner")), None).unwrap().unwrap();
    assert_eq!(ref_res.status, 201);
    assert_eq!(resp_json(&ref_res)["state"], json!("ready"));

    let del = handle(&state, &ledger, &mk_req(HttpMethod::Delete, &format!("/api/creator-intelligence/custom-voices/{v1_id}"), &[], Bytes::new()), &ctx(Some("owner")), None).unwrap().unwrap();
    assert_eq!(del.status, 200);
    assert_eq!(resp_json(&del)["state"], json!("deleted"));

    {
        let mut g = ledger.lock().unwrap();
        for i in 0..9 {
            let rid = random_uuid_v4();
            g.custom_voices.insert(rid.clone(), CustomVoiceRecord {
                id: rid, owner_id: "owner".into(),
                key_hash: sha256_hex(format!("k{i}").as_bytes()),
                request_hash: sha256_hex(format!("r{i}").as_bytes()),
                sample_hash: sha256_hex(format!("s{i}").as_bytes()),
                name: format!("v{i}"), provider: "elevenlabs".into(), provider_voice_id: None,
                state: "ready".into(), consent_policy: CUSTOM_VOICE_CONSENT_POLICY.into(),
                consent_at_ms: 1_000, revoked_at_ms: None, created_at_ms: 1_000, updated_at_ms: 1_000,
            });
        }
    }
    let mut wav5_c = wav5.clone();
    wav5_c[45] = 77;
    let cap_err = expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/custom-voices", &[("idempotency-key", "cv-create-0011")], &json!({
        "expectedOwnerId": "owner",
        "requestId": random_uuid_v4(),
        "name": "초과 음성",
        "sampleBase64": base64_encode(&wav5_c),
        "consent": { "policy": CUSTOM_VOICE_CONSENT_POLICY, "ownVoice": true, "allowSynthesis": true, "allowProviderProcessing": true }
    })), &ctx(Some("owner")), None));
    assert_eq!(cap_err.status, 409);
    assert_eq!(cap_err.body["code"], json!("custom_voice_capacity"));
}

#[test]
fn glb_preflight_all_error_codes_and_data_plane_relay_semantics() {
    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _env = EnvGuard::set(&[
        ("STUDIO_RUST_DATA_PLANE_URL", None),
        ("STUDIO_DATA_PLANE_RS_URL", None),
    ]);
    let valid_glb = make_glb(b"{}  ", Some(b"1234"));
    let mock = MockOutbound::new(vec![]);
    let (state, ledger) = make_state(mock.clone(), false);

    let bin_res = handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/creator-intelligence/glb/preflight", &[("content-type", "model/gltf-binary")], Bytes::from(valid_glb.clone())), &ctx(None), None).unwrap().unwrap();
    assert_eq!(bin_res.status, 200);
    assert_eq!(resp_header(&bin_res, "cache-control"), Some("private, no-store"));
    let bj = resp_json(&bin_res);
    assert_eq!(bj["valid"], json!(true));
    assert_eq!(bj["contentType"], json!("model/gltf-binary"));
    assert_eq!(bj["jsonByteLength"], json!(4));
    assert_eq!(bj["binByteLength"], json!(4));
    assert_eq!(bj["jsonRange"], json!({ "start": 20, "end": 24 }));
    assert_eq!(bj["binRange"], json!({ "start": 32, "end": 36 }));

    let b64_res = handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/glb/preflight", &[("content-type", "application/json")], &json!({ "base64": base64_encode(&valid_glb) })), &ctx(None), None).unwrap().unwrap();
    assert_eq!(b64_res.status, 200);
    assert_eq!(resp_json(&b64_res)["valid"], json!(true));

    assert_eq!(inspect_glb_envelope_bytes(&[], MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("EMPTY_PAYLOAD"));
    assert_eq!(inspect_glb_envelope_bytes(&valid_glb, 10, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().status, 413);
    assert_eq!(expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, "/api/creator-intelligence/glb/preflight", &[], &json!({ "base64": "%%%bad%%%" })), &ctx(None), None)).body["code"], json!("INVALID_BASE64_PAYLOAD"));
    assert_eq!(inspect_glb_envelope_bytes(&valid_glb[..19], MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("TRUNCATED_HEADER"));

    let mut bad_magic = valid_glb.clone(); bad_magic[0] = b'X';
    assert_eq!(inspect_glb_envelope_bytes(&bad_magic, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("INVALID_MAGIC"));

    let mut bad_ver = valid_glb.clone(); bad_ver[4] = 1;
    assert_eq!(inspect_glb_envelope_bytes(&bad_ver, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("UNSUPPORTED_VERSION"));

    let mut bad_len = valid_glb.clone(); bad_len[8] = 99;
    assert_eq!(inspect_glb_envelope_bytes(&bad_len, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("DECLARED_LENGTH_MISMATCH"));

    let mut bad_align = make_glb(b"{}  ", None); bad_align[12] = 3;
    assert_eq!(inspect_glb_envelope_bytes(&bad_align, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("INVALID_CHUNK_ALIGNMENT"));

    let mut bad_bounds = make_glb(b"{}  ", None); bad_bounds[12] = 100;
    assert_eq!(inspect_glb_envelope_bytes(&bad_bounds, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("INVALID_CHUNK_BOUNDS"));

    let mut no_json = make_glb(b"{}  ", None); no_json[16..20].copy_from_slice(&0x004e_4942_u32.to_le_bytes());
    assert_eq!(inspect_glb_envelope_bytes(&no_json, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("MISSING_JSON_CHUNK"));

    let mut dup_json = make_glb(b"{}  ", Some(b"{}  ")); dup_json[28..32].copy_from_slice(&0x4e4f_534a_u32.to_le_bytes());
    assert_eq!(inspect_glb_envelope_bytes(&dup_json, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("DUPLICATE_JSON_CHUNK"));

    let mut dup_bin = valid_glb.clone();
    dup_bin.extend_from_slice(&4_u32.to_le_bytes());
    dup_bin.extend_from_slice(&0x004e_4942_u32.to_le_bytes());
    dup_bin.extend_from_slice(b"5678");
    let new_len = dup_bin.len() as u32;
    dup_bin[8..12].copy_from_slice(&new_len.to_le_bytes());
    assert_eq!(inspect_glb_envelope_bytes(&dup_bin, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("DUPLICATE_BIN_CHUNK"));

    assert_eq!(inspect_glb_envelope_bytes(&valid_glb, MAX_STUDIO_GLB_BYTES, 2).unwrap_err().body["code"], json!("JSON_CHUNK_TOO_LARGE"));

    let mut bad_chunk = make_glb(b"{}  ", Some(b"1234")); bad_chunk[28..32].copy_from_slice(b"XXXX");
    assert_eq!(inspect_glb_envelope_bytes(&bad_chunk, MAX_STUDIO_GLB_BYTES, MAX_STUDIO_GLB_JSON_BYTES).unwrap_err().body["code"], json!("UNSUPPORTED_CHUNK_TYPE"));

    let _dp_env = EnvGuard::set(&[
        ("STUDIO_RUST_DATA_PLANE_URL", Some("https://dp.example.test")),
        ("STUDIO_AI_RS_GATEWAY_TOKEN", Some("dp-token-0123456789abcdef")),
    ]);
    let dp_mock = MockOutbound::new(vec![
        ok_json(200, json!({ "valid": true, "jsonByteLength": 4, "binByteLength": 4, "pointerBits": 64 })),
        ok_json(422, json!({ "valid": false, "code": "invalid-magic" })),
        ok_bytes(401, "application/json", b"{}".to_vec()),
        ok_bytes(502, "text/plain", b"bad".to_vec()),
        Err(OutboundError::Timeout),
        Err(OutboundError::Network),
    ]);
    let (dp_state, dp_ledger) = make_state(dp_mock.clone(), false);

    let dp_ok = expect_ok(handle(&dp_state, &dp_ledger, &mk_req(HttpMethod::Post, "/api/creator-intelligence/glb/preflight", &[("content-type", "model/gltf-binary")], Bytes::from(valid_glb.clone())), &ctx(None), None));
    assert_eq!(dp_ok.status, 200);
    assert_eq!(resp_json(&dp_ok)["engine"], json!("native64-data-plane"));
    assert_eq!(dp_mock.last_url().as_deref(), Some("https://dp.example.test/v1/glb/preflight"));

    let dp_422 = expect_err(handle(&dp_state, &dp_ledger, &mk_req(HttpMethod::Post, "/api/creator-intelligence/glb/preflight", &[("content-type", "model/gltf-binary")], Bytes::from(valid_glb.clone())), &ctx(None), None));
    assert_eq!(dp_422.status, 400);
    assert_eq!(dp_422.body["code"], json!("INVALID_MAGIC"));

    let dp_401 = expect_err(handle(&dp_state, &dp_ledger, &mk_req(HttpMethod::Post, "/api/creator-intelligence/glb/preflight", &[("content-type", "model/gltf-binary")], Bytes::from(valid_glb.clone())), &ctx(None), None));
    assert_eq!(dp_401.status, 503);

    let dp_502 = expect_err(handle(&dp_state, &dp_ledger, &mk_req(HttpMethod::Post, "/api/creator-intelligence/glb/preflight", &[("content-type", "model/gltf-binary")], Bytes::from(valid_glb.clone())), &ctx(None), None));
    assert_eq!(dp_502.status, 503);

    let dp_to = expect_err(handle(&dp_state, &dp_ledger, &mk_req(HttpMethod::Post, "/api/creator-intelligence/glb/preflight", &[("content-type", "model/gltf-binary")], Bytes::from(valid_glb.clone())), &ctx(None), None));
    assert_eq!(dp_to.status, 503);

    let dp_fb = expect_ok(handle(&dp_state, &dp_ledger, &mk_req(HttpMethod::Post, "/api/creator-intelligence/glb/preflight", &[("content-type", "model/gltf-binary")], Bytes::from(valid_glb)), &ctx(None), None));
    assert_eq!(dp_fb.status, 200);
    assert_eq!(resp_json(&dp_fb)["engine"], json!("native64-inproc"));
}

#[test]
fn custom_voice_120_per_min_limiter_revocation_guard_and_mesh_poll_bypasses_paid_gate() {
    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _env = EnvGuard::set(&[
        ("NODE_ENV", Some("test")),
        ("AUTH_SESSION_SECRET", Some("mesh-secret-0123456789abcdef0123456789")),
        ("CREATOR_INTELLIGENCE_PAID_EXECUTION_ENABLED", Some("false")),
        ("CREATOR_INTELLIGENCE_MESHY_ENABLED", Some("true")),
        ("MESHY_API_KEY", Some("meshy-key")),
        ("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false")),
        ("SUPABASE_OBJECT_STORAGE_ENABLED", None),
        ("CREATOR_INTELLIGENCE_CUSTOM_VOICE_ENABLED", Some("true")),
        ("ELEVENLABS_API_KEY", Some("el-key")),
        ("CREATOR_CUSTOM_VOICE_METADATA_SECRET", Some("fixture-only-voice-metadata-secret-32b")),
    ]);
    let job_id = "mesh_job_poll_001";
    let mock = MockOutbound::new(vec![
        ok_json(200, json!({ "id": job_id, "status": "IN_PROGRESS", "progress": 42, "output": null })),
        Err(OutboundError::Network),
    ]);
    let (state, ledger) = make_state(mock, false);

    // GET /mesh/jobs/:jobId succeeds even when paid execution is disabled
    let tok = sign_mesh_job_token(&state, "u-poll", job_id, unix_timestamp_ms()).unwrap();
    let polled = expect_ok(handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/creator-intelligence/mesh/jobs/{tok}"), &[], Bytes::new()), &ctx(Some("u-poll")), None));
    assert_eq!(polled.status, 200);
    assert_eq!(resp_json(&polled)["progress"], json!(42));

    // Seed an active voice, fail DELETE once -> delete-pending -> synthesize blocked (403)
    let vid = random_uuid_v4();
    {
        let mut g = ledger.lock().unwrap();
        g.custom_voices.insert(vid.clone(), CustomVoiceRecord {
            id: vid.clone(), owner_id: "u-lim".into(),
            key_hash: "a".repeat(64), request_hash: "b".repeat(64), sample_hash: "c".repeat(64),
            name: "test".into(), provider: "elevenlabs".into(), provider_voice_id: Some("el_p1".into()),
            state: "ready".into(), consent_policy: CUSTOM_VOICE_CONSENT_POLICY.into(),
            consent_at_ms: 1_000, revoked_at_ms: None, created_at_ms: 1_000, updated_at_ms: 1_000,
        });
    }
    let del_pending = expect_ok(handle(&state, &ledger, &mk_req(HttpMethod::Delete, &format!("/api/creator-intelligence/custom-voices/{vid}"), &[], Bytes::new()), &ctx(Some("u-lim")), None));
    assert_eq!(del_pending.status, 200);
    assert_eq!(resp_json(&del_pending)["state"], json!("delete-pending"));
    let syn_blocked = expect_err(handle(&state, &ledger, &json_req(HttpMethod::Post, &format!("/api/creator-intelligence/custom-voices/{vid}/synthesize"), &[("idempotency-key", "syn-revoked-01")], &json!({ "text": "hello" })), &ctx(Some("u-lim")), None));
    assert_eq!(syn_blocked.status, 403);
    assert_eq!(syn_blocked.body["code"], json!("custom_voice_unavailable"));

    // Remaining 118 requests pass, 121st hits 429
    for _ in 0..118 {
        assert_eq!(expect_ok(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/custom-voices", &[], Bytes::new()), &ctx(Some("u-lim")), None)).status, 200);
    }
    let limited = expect_err(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/custom-voices", &[], Bytes::new()), &ctx(Some("u-lim")), None));
    assert_eq!(limited.status, 429);
}

#[test]
fn audit_regressions_h1_rollback_preserves_runtime_m3_sidecar_bounds_m5_crlf_redirect() {
    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let dir = std::env::temp_dir().join(format!("toon-ci-audit-{}", random_uuid_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let db_path = dir.join("ci.rdb");
    let storage = std::sync::Arc::new(
        crate::rust_db_adapter::RustDbStorage::open_file(&db_path).expect("open wal"),
    );

    // H1: Failed DELETE on journaled WAL storage must NOT wipe runtime limiters.
    let _env = EnvGuard::set(&[
        ("NODE_ENV", Some("test")),
        ("CREATOR_INTELLIGENCE_CUSTOM_VOICE_ENABLED", Some("true")),
        ("ELEVENLABS_API_KEY", Some("el-key")),
        ("CREATOR_CUSTOM_VOICE_METADATA_SECRET", Some("fixture-only-voice-metadata-secret-32b")),
        ("STUDIO_RUST_DATA_PLANE_URL", Some("https://dp.example.test")),
        ("STUDIO_AI_RS_GATEWAY_TOKEN", Some("dp-token-0123456789abcdef")),
        ("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false")),
        ("SUPABASE_OBJECT_STORAGE_ENABLED", Some("true")),
        ("SUPABASE_OBJECT_STORAGE_URL", Some("https://sb.example.test")),
        ("SUPABASE_OBJECT_STORAGE_SECRET_KEY", Some("sb-secret-key-0123456789abcdef0123456789")),
        ("SUPABASE_OBJECT_STORAGE_DERIVED_BUCKET", Some("toon-derived")),
    ]);
    let mock = MockOutbound::new(vec![
        // M3: sidecar reports binByteLength exceeding actual glb_bytes.len()
        ok_json(200, json!({ "valid": true, "jsonByteLength": 4, "binByteLength": 999_999, "pointerBits": 64 })),
        // M5: Supabase returns CRLF-injected signedURL
        ok_json(200, json!({ "signedURL": "/object/sign/toon-derived/sha256/aa/aaaa?token=ok\r\nSet-Cookie: evil=1" })),
    ]);
    let cfg = crate::config::ServerConfig::from_env_map(|_| None).unwrap();
    let state = crate::routes::CoreState::with_storage(cfg, storage, "rust-db-file-wal")
        .with_outbound(mock);
    let ledger = std::sync::Mutex::new(super::CreatorIntelligenceLedger::default());

    // Exhaust 119 calls, trigger a 404 DELETE rollback on #120 -> #121 must still hit 429!
    for _ in 0..119 {
        assert_eq!(expect_ok(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/custom-voices", &[], Bytes::new()), &ctx(Some("u-h1")), None)).status, 200);
    }
    let missing_id = random_uuid_v4();
    assert_eq!(expect_err(handle(&state, &ledger, &mk_req(HttpMethod::Delete, &format!("/api/creator-intelligence/custom-voices/{missing_id}"), &[], Bytes::new()), &ctx(Some("u-h1")), None)).status, 404);
    assert_eq!(expect_err(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/creator-intelligence/custom-voices", &[], Bytes::new()), &ctx(Some("u-h1")), None)).status, 429);

    // M3: out-of-bounds binByteLength fails closed with 503.
    let valid_glb = make_glb(b"{}  ", Some(b"1234"));
    let m3_err = expect_err(handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/creator-intelligence/glb/preflight", &[("content-type", "model/gltf-binary")], Bytes::from(valid_glb)), &ctx(None), None));
    assert_eq!(m3_err.status, 503);

    // M5: CRLF in signed read URL fails closed with 503 instead of emitting Location header.
    let digest = "a".repeat(64);
    let obj = PrivateObjectReference {
        contract_version: "toonspectrum.supabase-object-storage.v1".into(),
        provider_id: None,
        purpose: "derived".into(),
        digest: format!("sha256:{digest}"),
        object_path: format!("sha256/aa/{digest}"),
        byte_length: 36,
        content_type: "model/gltf-binary".into(),
    };
    let art_tok = sign_mesh_artifact_token(&state, "u-m5", obj, "safe.glb", unix_timestamp_ms()).unwrap();
    let m5_err = expect_err(handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/creator-intelligence/mesh/artifacts/{art_tok}"), &[], Bytes::new()), &ctx(Some("u-m5")), None));
    assert_eq!(m5_err.status, 503);

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn ephemeral_dev_mesh_secret_roundtrips_in_dev_and_fails_closed_503_in_production() {
    let _lock = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let _env = EnvGuard::set(&[
        ("NODE_ENV", Some("test")),
        ("AUTH_SESSION_SECRET", None),
        ("AUTH_STATE_SECRET", None),
    ]);
    let job_id = "018a210d-8ba4-705c-b111-1f1776f7f578";
    let now_ms = 1_700_000_000_000_u64;

    let (dev_state_a, _) = make_state(MockOutbound::new(vec![]), false);
    let (dev_state_b, _) = make_state(MockOutbound::new(vec![]), false);
    assert!(crate::config::is_ephemeral_dev_session_secret(
        &dev_state_a.config.auth_session_secret
    ));

    // 동일 프로세스 내 서로 다른 dev CoreState 간에도 임시 메시 키 일관성 유지
    let job_tok = sign_mesh_job_token(&dev_state_a, "user-dev", job_id, now_ms).unwrap();
    assert!(job_tok.starts_with("v1."));
    assert_eq!(
        verify_mesh_job_token(&dev_state_b, &job_tok, "user-dev", now_ms + 1_000).as_deref(),
        Some(job_id)
    );

    let digest = "b".repeat(64);
    let obj = PrivateObjectReference {
        contract_version: "toonspectrum.private-object-storage.v2".into(),
        provider_id: Some("cloudflare-r2".into()),
        purpose: "derived".into(),
        digest: format!("sha256:{digest}"),
        object_path: format!("sha256/bb/{digest}"),
        byte_length: 256,
        content_type: "model/gltf-binary".into(),
    };
    let art_tok =
        sign_mesh_artifact_token(&dev_state_a, "user-dev", obj.clone(), "mesh.glb", now_ms)
            .unwrap();
    assert!(art_tok.starts_with("v1a."));
    let verified = verify_mesh_artifact_token(&dev_state_b, &art_tok, "user-dev", now_ms + 1_000)
        .expect("dev artifact token must verify across dev states");
    assert_eq!(verified.filename, "mesh.glb");

    // 메시 개발 임시 키는 세션 개발 임시 키와 독립적인 별도 도메인 키여야 한다
    let parts: Vec<&str> = job_tok.split('.').collect();
    let body = format!("{}.{}", parts[0], parts[1]);
    let forged_sig = crate::crypto::base64url_encode(&hmac_sha256(
        dev_state_a.config.auth_session_secret.as_bytes(),
        body.as_bytes(),
    ));
    let forged_tok = format!("{body}.{forged_sig}");
    assert!(verify_mesh_job_token(&dev_state_a, &forged_tok, "user-dev", now_ms + 1_000).is_none());

    // dev ServerConfig를 유지한 채 NODE_ENV=production으로 전환해도 임시 세션 키를 허용하지 않고 503 fail-closed
    let _prod_env = EnvGuard::set(&[
        ("NODE_ENV", Some("production")),
        ("AUTH_SESSION_SECRET", None),
        ("AUTH_STATE_SECRET", None),
    ]);
    let sign_job_err = sign_mesh_job_token(&dev_state_a, "user-dev", job_id, now_ms).unwrap_err();
    assert_eq!(sign_job_err.status, 503);
    assert_eq!(
        sign_job_err.body["code"],
        json!("creator_intelligence_mesh_token_unconfigured")
    );
    let sign_art_err =
        sign_mesh_artifact_token(&dev_state_a, "user-dev", obj, "mesh.glb", now_ms).unwrap_err();
    assert_eq!(sign_art_err.status, 503);
    assert_eq!(
        sign_art_err.body["code"],
        json!("creator_intelligence_mesh_token_unconfigured")
    );
    assert!(verify_mesh_job_token(&dev_state_a, &job_tok, "user-dev", now_ms + 1_000).is_none());
    assert!(
        verify_mesh_artifact_token(&dev_state_a, &art_tok, "user-dev", now_ms + 1_000).is_none()
    );
}

