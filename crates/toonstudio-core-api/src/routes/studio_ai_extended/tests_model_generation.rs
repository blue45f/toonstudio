//! Studio REST와 로컬 모델 저장의 경계. 서비스 호출 없이 실제 원장과 다운로드 정책을 확인한다.

use super::*;

fn reference(label: &str) -> Value {
    json!({
        "filename":format!("{label}.png"), "mimeType":"image/png", "label":label,
        "dataBase64": base64_encode(&[137,80,78,71,13,10,26,10,0,0,0,0])
    })
}

fn model_request(sides: &[&str]) -> Value {
    json!({
        "mode": if sides.len() == 1 { "image-to-3d" } else { "multiview-to-3d" },
        "images": sides.iter().map(|s| reference(s)).collect::<Vec<_>>(),
        "options": {
            "provider":"varco-3d", "surface":"studio", "targetFaceCount":20000, "meshMode":"Raw",
            "material":"PBR", "textureResolution":2048, "pose":"T-pose"
        }
    })
}

fn response(value: Value) -> OutboundResponse {
    OutboundResponse {
        status: 200,
        headers: vec![],
        body: Bytes::from(value.to_string()),
    }
}

#[test]
fn studio_model_views_reach_the_right_slots_and_download_one_glb() {
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    let _no_r2 = EnvReset::set("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false"));
    let dir = std::env::temp_dir().join(format!("toon-model-{}", random_uuid_v4()));
    let _storage = EnvReset::set("STUDIO_3D_ARTIFACT_DIR", Some(dir.to_str().unwrap()));
    let _daily = EnvReset::set("STUDIO_3D_DAILY_CREDIT_BUDGET", Some("2"));
    let _monthly = EnvReset::set("STUDIO_3D_MONTHLY_CREDIT_BUDGET", Some("2"));
    let file = make_valid_glb();
    let bytes = file.clone();
    let auth = "x-studio-3d-provider-key";
    let credential = "varco:local-model-fixture";
    let (st, out) = state_with(false, move |r| {
        if r.url == "https://cdn.example.com/models/pose.glb" {
            assert!(!r
                .headers
                .iter()
                .any(|(h, _)| h.eq_ignore_ascii_case("authorization")));
            return Ok(OutboundResponse {
                status: 200,
                headers: vec![],
                body: Bytes::from(bytes.clone()),
            });
        }
        let route = r
            .url
            .strip_prefix("https://3d.varco.ai/api/rest/v1/")
            .expect("공식 Studio 주소");
        assert!(r
            .headers
            .iter()
            .any(|(h, v)| h.eq_ignore_ascii_case("authorization")
                && v == "Bearer local-model-fixture"));
        let result = match (r.method.as_str(), route) {
            ("POST", "uploads") => {
                assert!(r.body.as_ref().unwrap().starts_with(&[137, 80, 78, 71]));
                response(json!({"url":"/api/objects/0123456789abcdef0123456789abcdef.png"}))
            }
            ("POST", "tasks/generate-textured-mesh") => {
                let body: Value = serde_json::from_slice(r.body.as_ref().unwrap()).unwrap();
                let image = "/api/objects/0123456789abcdef0123456789abcdef.png";
                assert_eq!(
                    body,
                    json!({
                        "workspace":"personal", "images":{"front":image,"back":image,"right":image},
                        "polygonCount":20000, "textureSize":2048, "topology":"tri",
                        "useTPoseEdit":true,"usePbrTexture":true
                    })
                );
                response(json!({"id":"studio-task","status":"PENDING"}))
            }
            ("GET", "tasks/studio-task") => {
                response(json!({"id":"studio-task","status":"COMPLETED"}))
            }
            ("GET", "tasks/studio-task/model?format=glb&pivotToBottom=true") => OutboundResponse {
                status: 302,
                headers: vec![(
                    "Location".into(),
                    "https://cdn.example.com/models/pose.glb".into(),
                )],
                body: Bytes::new(),
            },
            _ => panic!("예상하지 않은 모델 요청"),
        };
        Ok(result)
    });
    let create = |body| {
        handle(
            &st,
            &st.studio_ai_ledger,
            &req(
                HttpMethod::Post,
                "/api/studio-ai/3d/jobs",
                vec![("idempotency-key", "scene-one"), (auth, credential)],
                Some(body),
            ),
            &ctx(Some("view-user"), None),
        )
    };
    // 잘못된 입력은 예산·멱등 키·업로드를 사용하지 않아야 한다.
    for body in [
        model_request(&["front", "back", "left", "right", "side"]),
        model_request(&["front", "back", "right", "right"]),
        model_request(&["front", "left"]),
        json!({"mode":"text-to-3d","prompt":"maple tree","options":{"provider":"varco-3d","surface":"studio"}}),
    ] {
        assert_eq!(create(body).err().unwrap().status, 400);
    }
    assert!(out.calls.lock().unwrap().is_empty());
    let body = model_request(&["front", "back", "right"]);
    let job = body_json(&create(body.clone()).unwrap().unwrap());
    let id = job["id"].as_str().unwrap();
    assert_eq!(body_json(&create(body).unwrap().unwrap())["id"], id);
    assert_eq!(
        create(model_request(&["front", "back", "left"]))
            .err()
            .unwrap()
            .status,
        409
    );
    assert_eq!(out.calls.lock().unwrap().len(), 4);
    let advanced = handle(
        &st,
        &st.studio_ai_ledger,
        &req(
            HttpMethod::Post,
            &format!("/api/studio-ai/3d/jobs/{id}/advance"),
            vec![(auth, credential)],
            None,
        ),
        &ctx(Some("view-user"), None),
    )
    .unwrap()
    .unwrap();
    let rev = body_json(&advanced)["artifactRevision"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let read = |user| {
        handle(
            &st,
            &st.studio_ai_ledger,
            &req(
                HttpMethod::Get,
                &format!("/api/studio-ai/3d/artifacts/{rev}"),
                vec![],
                None,
            ),
            &ctx(Some(user), None),
        )
    };
    assert_eq!(body_bytes(&read("view-user").unwrap().unwrap()), file);
    assert_eq!(read("other-user").err().unwrap().status, 403);
    assert_eq!(out.calls.lock().unwrap().len(), 7);
    let attest = req(
        HttpMethod::Post,
        "/api/studio-ai/3d/rights-bom/attest",
        vec![],
        Some(json!({
            "jobId":id, "assetId":rev, "providerId":"varco-3d", "licenseTier":"paid-api-commercial",
            "sourceArtworkSha256":"1".repeat(64), "outputGlbSha256":sha256_hex(&file),
            "no3dAiTrainingClause":true
        })),
    );
    let result = handle(
        &st,
        &st.studio_ai_ledger,
        &attest,
        &ctx(Some("view-user"), None),
    )
    .unwrap()
    .unwrap();
    assert_eq!(body_json(&result)["commercialExportAllowed"], false);
    assert_eq!(
        body_json(&result)["licenseTier"],
        "non-commercial-restricted"
    );
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn studio_denied_upload_does_not_reserve_the_daily_limit() {
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    let _no_r2 = EnvReset::set("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false"));
    let _daily = EnvReset::set("STUDIO_3D_DAILY_CREDIT_BUDGET", Some("1"));
    let _monthly = EnvReset::set("STUDIO_3D_MONTHLY_CREDIT_BUDGET", Some("1"));
    let (st, out) = state_with(false, |r| {
        assert_eq!(r.url, "https://3d.varco.ai/api/rest/v1/uploads");
        Ok(OutboundResponse {
            status: 402,
            headers: vec![],
            body: Bytes::from(
                json!({"error":{"code":"INSUFFICIENT_POINT","message":"not for display"}})
                    .to_string(),
            ),
        })
    });
    for attempt in ["first", "after-top-up"] {
        let rejected = handle(
            &st,
            &st.studio_ai_ledger,
            &req(
                HttpMethod::Post,
                "/api/studio-ai/3d/jobs",
                vec![
                    ("idempotency-key", attempt),
                    ("x-studio-3d-provider-key", "varco:local-example"),
                ],
                Some(model_request(&["view-1"])),
            ),
            &ctx(Some("artist"), None),
        )
        .unwrap()
        .unwrap();
        let body = body_json(&rejected);
        assert_eq!(body["code"], "STUDIO_3D_PROVIDER_CREDITS_EXHAUSTED");
        assert!(!body.to_string().contains("not for display"));
        assert!(!body.to_string().contains("local-example"));
    }
    assert_eq!(out.calls.lock().unwrap().len(), 2);
}

#[test]
fn studio_rejects_unknown_states_or_mismatched_results() {
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    use super::super::three_d_providers_http::ProviderIdentity;
    use super::super::three_d_providers_rodin_varco::varco_poll;
    for reply in [
        json!({"id":"other","status":"COMPLETED"}),
        json!({"id":"mine","status":"UNSUPPORTED"}),
        json!({"id":"mine","status":"SUCCESS"}),
        json!({"id":"mine","status":"DONE"}),
        json!({"id":"mine","status":"SUCCEEDED"}),
    ] {
        let (st, out) = state_with(false, move |_| Ok(response(reply.clone())));
        let identity = ProviderIdentity {
            provider_id: "varco-3d".into(),
            request_id: "a".into(),
            task_uuid: "mine".into(),
            subscription_key: "studio".into(),
            job_uuids: vec!["mine".into()],
        };
        assert!(varco_poll(&st, "local-example", &identity).is_err());
        assert_eq!(out.calls.lock().unwrap().len(), 1);
    }
}

#[test]
fn paid_export_accepts_only_one_public_file_redirect() {
    use super::super::three_d_providers_http::ProviderIdentity;
    use super::super::three_d_providers_rodin_varco::varco_download;
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    let identity = ProviderIdentity {
        provider_id: "varco-3d".into(),
        request_id: "a".into(),
        task_uuid: "first".into(),
        subscription_key: "studio".into(),
        job_uuids: vec!["first".into()],
    };
    let task = "https://3d.varco.ai/api/rest/v1/tasks/first/model?format=glb&pivotToBottom=true";
    let cdn = "https://cdn.example.com/model.glb";
    for (status, location, calls) in [
        (303, task, 1),
        (302, task, 1),
        (302, "https://3d.varco.ai/api/rest/v1/tasks/other/model", 1),
        (302, "/api/rest/v1/tasks/first/model", 1),
        (307, cdn, 1),
        (302, "http://cdn.example.com/model.glb", 1),
        (302, cdn, 2), // 공개 파일 서버에서 다시 이동하는 경우
    ] {
        let (st, out) = state_with(false, move |r| {
            if r.url == cdn {
                assert!(r.headers.is_empty());
            }
            Ok(OutboundResponse {
                status,
                headers: vec![("Location".into(), location.into())],
                body: Bytes::new(),
            })
        });
        assert!(varco_download(&st, "local-example", &identity).is_err());
        assert_eq!(out.calls.lock().unwrap().len(), calls);
    }
}

#[test]
fn studio_expiring_during_poll_does_not_start_an_export() {
    use crate::crypto::unix_timestamp_ms;
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    let _no_r2 = EnvReset::set("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false"));
    let client = Arc::new(OnceLock::<std::sync::Weak<CoreState>>::new());
    let target = Arc::clone(&client);
    let (st, out) = state_with(false, move |r| {
        let path = r
            .url
            .strip_prefix("https://3d.varco.ai/api/rest/v1/")
            .unwrap();
        Ok(match path {
            "uploads" => {
                response(json!({"url":"/api/objects/0123456789abcdef0123456789abcdef.png"}))
            }
            "tasks/generate-textured-mesh" => response(json!({"id":"ending","status":"PENDING"})),
            "tasks/ending" => {
                // 조회 직후부터 선점 직전까지 기한이 지난 상황을 대기 없이 재현한다.
                let state = target.get().unwrap().upgrade().unwrap();
                let mut g = state.studio_ai_ledger.lock().unwrap();
                let job = g.three_d_jobs.jobs.values_mut().next().unwrap();
                job.deadline_at_ms = unix_timestamp_ms();
                response(json!({"id":"ending","status":"COMPLETED"}))
            }
            _ => panic!("만료된 모델 내보내기 요청"),
        })
    });
    assert!(client.set(Arc::downgrade(&st)).is_ok());
    let key = ("x-studio-3d-provider-key", "varco:local-model-fixture");
    let request = |req| {
        body_json(
            &handle(&st, &st.studio_ai_ledger, &req, &ctx(Some("artist"), None))
                .unwrap()
                .unwrap(),
        )
    };
    let job = request(req(
        HttpMethod::Post,
        "/api/studio-ai/3d/jobs",
        vec![("idempotency-key", "ending"), key],
        Some(model_request(&["front"])),
    ));
    let id = job["id"].as_str().unwrap();
    let result = request(req(
        HttpMethod::Post,
        &format!("/api/studio-ai/3d/jobs/{id}/advance"),
        vec![key],
        None,
    ));
    assert_eq!(result["state"], "expired");
    assert_eq!(result["terminalReason"], "deadline-exceeded");
    assert_eq!(out.calls.lock().unwrap().len(), 3);
    let ledger = st.studio_ai_ledger.lock().unwrap();
    assert!(!ledger.three_d_jobs.sealed_identities.contains_key(id));
}

#[test]
fn simultaneous_checks_and_recovering_storage_share_one_export() {
    use super::super::three_d_providers_http::PROVIDER_TIMEOUT_MS;
    use super::super::three_d_storage::PendingImport;
    use crate::crypto::unix_timestamp_ms;
    use std::sync::mpsc;
    use std::time::Duration;
    let _guard = TEST_ENV_LOCK.get_or_init(|| Mutex::new(())).lock().unwrap();
    let _no_r2 = EnvReset::set("PRIVATE_OBJECT_STORAGE_ENABLED", Some("false"));
    let dir = std::env::temp_dir().join(format!("toon-import-{}", random_uuid_v4()));
    let _storage = EnvReset::set("STUDIO_3D_ARTIFACT_DIR", Some(dir.to_str().unwrap()));
    let (started, wait) = mpsc::channel();
    let (release, resume) = mpsc::channel();
    let resume = Mutex::new(resume);
    let (st, out) = state_with(false, move |r| {
        let path = r
            .url
            .strip_prefix("https://3d.varco.ai/api/rest/v1/")
            .unwrap();
        Ok(match path {
            "uploads" => {
                response(json!({"url":"/api/objects/0123456789abcdef0123456789abcdef.png"}))
            }
            "tasks/generate-textured-mesh" => response(json!({"id":"review","status":"PENDING"})),
            "tasks/review" => response(json!({"id":"review","status":"COMPLETED"})),
            "tasks/review/model?format=glb&pivotToBottom=true" => {
                started.send(()).unwrap();
                resume
                    .lock()
                    .unwrap()
                    .recv_timeout(Duration::from_secs(12))
                    .unwrap();
                OutboundResponse {
                    status: 200,
                    headers: vec![],
                    body: Bytes::from(make_valid_glb()),
                }
            }
            _ => panic!("예상하지 않은 모델 경로"),
        })
    });
    let key = ("x-studio-3d-provider-key", "varco:local-model-fixture");
    let create = req(
        HttpMethod::Post,
        "/api/studio-ai/3d/jobs",
        vec![("idempotency-key", "save-once"), key],
        Some(model_request(&["front"])),
    );
    let user = ctx(Some("artist"), None);
    let job = body_json(
        &handle(&st, &st.studio_ai_ledger, &create, &user)
            .unwrap()
            .unwrap(),
    );
    let id = job["id"].as_str().unwrap();
    let check = req(
        HttpMethod::Post,
        &format!("/api/studio-ai/3d/jobs/{id}/advance"),
        vec![key],
        None,
    );
    let advance = || handle(&st, &st.studio_ai_ledger, &check, &user);
    let before = unix_timestamp_ms();
    let sealed = {
        let mut ledger = st.studio_ai_ledger.lock().unwrap();
        let store = &mut ledger.three_d_jobs;
        store.jobs.get_mut(id).unwrap().deadline_at_ms = before + 60_000;
        store.sealed_identities[id].clone()
    };
    // 다음 저장만 실패하도록 잠시 파일로 막는다.
    std::fs::create_dir_all(&dir).unwrap();
    let blocked = dir.join("studio-3d-artifacts");
    std::fs::write(&blocked, b"occupied").unwrap();
    std::thread::scope(|scope| {
        let owner = scope.spawn(|| advance().err().unwrap().status);
        wait.recv_timeout(Duration::from_secs(12)).unwrap();
        let concurrent = advance().unwrap().unwrap();
        release.send(()).unwrap();
        assert_eq!(body_json(&concurrent)["state"], "downloading");
        assert!(
            body_json(&concurrent)["deadlineAtMs"].as_u64().unwrap()
                >= before + 3 * PROVIDER_TIMEOUT_MS
        );
        assert_eq!(owner.join().unwrap(), 503);
    });
    assert_eq!(advance().err().unwrap().status, 503);
    std::fs::remove_file(blocked).unwrap();
    let ready = body_json(&advance().unwrap().unwrap());
    assert_eq!(ready["state"], "ready");
    assert_eq!(
        ready["artifactRevision"]["contentHashSha256"],
        sha256_hex(&make_valid_glb())
    );
    assert_eq!(body_json(&advance().unwrap().unwrap()), ready);
    // 파일을 받은 뒤 각 원장 쓰기 직전의 상태에서 다시 시작한다.
    let rev = ready["artifactRevision"]["id"].as_str().unwrap();
    for (stage, remaining, overdue, resume) in [
        ("downloading", 3, false, &check),
        ("validating", 2, false, &check),
        ("importing", 1, false, &check),
        ("validating", 2, true, &check),
        ("importing", 1, true, &check),
        ("validating", 2, true, &create),
        ("importing", 1, true, &create),
    ] {
        {
            let mut ledger = st.studio_ai_ledger.lock().unwrap();
            let store = &mut ledger.three_d_jobs;
            let file = store.artifact_refs.remove(rev).unwrap();
            let job = store.jobs.get_mut(id).unwrap();
            job.state = stage.into();
            job.generation -= remaining;
            if overdue {
                job.deadline_at_ms = before;
            }
            job.artifact_revision = None;
            job.actual_credits = None;
            store.sealed_identities.insert(id.into(), sealed.clone());
            if stage == "downloading" {
                assert!(st.three_d_artifacts.defer_import(
                    id,
                    job.deadline_at_ms,
                    PendingImport::Stored(Box::new(file))
                ));
            } else {
                store.pending_imports.insert(id.into(), file);
                let bytes = serde_json::to_vec(&*store).unwrap();
                *store = serde_json::from_slice(&bytes).unwrap();
            }
            assert!(store.valid());
            if overdue {
                let job = &store.jobs[id];
                let file = &store.pending_imports[id];
                assert!(job.should_expire(before, None));
                let mut wrong_subscription = job.clone();
                wrong_subscription.provider_subscription_key_hash = Some(sha256_hex(b"nc-openapi"));
                assert!(wrong_subscription.should_expire(before, Some(file)));
                let mut wrong_owner = job.clone();
                wrong_owner.user_id = "other".into();
                assert!(wrong_owner.should_expire(before, Some(file)));
                let mut cancelled = job.clone();
                cancelled.cancellation_requested_at_ms = Some(before);
                assert!(cancelled.should_expire(before, Some(file)));
            }
        }
        if overdue {
            // 목록과 개별 조회에서 만료를 표시하면 편집기가 이어받기를 중단한다.
            let read = |path: &str, uid| {
                handle(
                    &st,
                    &st.studio_ai_ledger,
                    &req(HttpMethod::Get, path, vec![], None),
                    &ctx(Some(uid), None),
                )
            };
            let detail = format!("/api/studio-ai/3d/jobs/{id}");
            let shown = body_json(&read(&detail, "artist").unwrap().unwrap());
            assert_eq!(shown["state"], stage);
            assert!(shown.get("artifactRevision").is_none());
            let list = body_json(&read("/api/studio-ai/3d/jobs", "artist").unwrap().unwrap());
            assert_eq!(list[0], shown);
            assert_eq!(read(&detail, "other").err().unwrap().status, 403);
            assert_eq!(
                read(&format!("/api/studio-ai/3d/artifacts/{rev}"), "artist")
                    .err()
                    .unwrap()
                    .status,
                404
            );
        }
        let resumed = body_json(
            &handle(&st, &st.studio_ai_ledger, resume, &user)
                .unwrap()
                .unwrap(),
        );
        assert_eq!(resumed["state"], "ready");
        assert_eq!(resumed["generation"], ready["generation"]);
        assert_eq!(resumed["actualCredits"], ready["actualCredits"]);
        assert_eq!(resumed["artifactRevision"], ready["artifactRevision"]);
        assert!(resumed.get("receipt").is_none());
        let ledger = st.studio_ai_ledger.lock().unwrap();
        assert!(ledger.three_d_jobs.pending_imports.is_empty());
        assert_eq!(ledger.three_d_jobs.artifact_refs.len(), 1);
    }
    let artifact = req(
        HttpMethod::Get,
        &format!("/api/studio-ai/3d/artifacts/{rev}"),
        vec![],
        None,
    );
    let read = |uid| handle(&st, &st.studio_ai_ledger, &artifact, &ctx(Some(uid), None));
    assert_eq!(
        body_bytes(&read("artist").unwrap().unwrap()),
        make_valid_glb()
    );
    assert_eq!(read("other").err().unwrap().status, 403);
    assert_eq!(out.calls.lock().unwrap().len(), 4);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn decoded_views_share_the_inline_budget() {
    use super::super::three_d_input::{validate_create_input, STUDIO_3D_INLINE_INPUT_MAX_BYTES};
    let mut request = model_request(&["front", "back"]);
    for image in request["images"].as_array_mut().unwrap() {
        let mut data = vec![0; STUDIO_3D_INLINE_INPUT_MAX_BYTES / 2 + 20];
        data[..8].copy_from_slice(&[137, 80, 78, 71, 13, 10, 26, 10]);
        image["dataBase64"] = json!(base64_encode(&data));
    }
    assert_eq!(
        validate_create_input(
            &serde_json::to_vec(&request).unwrap(),
            "artist",
            "large-view",
            "varco:local-model-fixture"
        )
        .err()
        .unwrap()
        .status,
        400
    );
}
