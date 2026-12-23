#![forbid(unsafe_code)]
//! 창작자 협업·채용(회의실·팀·경력·상대방 확인) 37개 엔드포인트 통합 라우터.

pub mod career;
pub mod confirmation_rules;
pub mod confirmations;
pub mod model;
pub mod rooms;
pub mod teams;

use std::sync::Mutex;

use crate::http_types::{HttpRequest, HttpResponse};
use crate::routes::CoreState;
use crate::security_middleware::{ApiError, RequestContext};

pub use model::HiringWorkspace;

fn matches_prefix(path: &str, prefix: &str) -> bool {
    path == prefix
        || path
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.starts_with('/'))
}

pub(super) fn matches_path(normalized_lower_path: &str) -> bool {
    matches_prefix(normalized_lower_path, "/api/collaborations/rooms")
        || matches_prefix(normalized_lower_path, "/api/collaborations/teams")
        || matches_prefix(normalized_lower_path, "/api/collaborations/career")
        || matches_prefix(
            normalized_lower_path,
            "/api/collaborations/career-confirmations",
        )
}

fn apply_cache_control(mut res: HttpResponse, is_private: bool) -> HttpResponse {
    res.set_header(
        "Cache-Control",
        if is_private {
            "private, no-store, max-age=0"
        } else {
            "no-store, max-age=0"
        },
    );
    res
}

pub(super) fn handle(
    state: &CoreState,
    ledger: &Mutex<HiringWorkspace>,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<Option<HttpResponse>, ApiError> {
    if !matches_path(&req.normalized_lower_path) {
        return Ok(None);
    }
    let parts: Vec<&str> = req.path.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() < 3
        || !parts[0].eq_ignore_ascii_case("api")
        || !parts[1].eq_ignore_ascii_case("collaborations")
    {
        return Ok(None);
    }
    let domain = parts[2].to_ascii_lowercase();
    let tail = &parts[3..];
    match domain.as_str() {
        "rooms" => Ok(rooms::handle_rooms(state, ledger, req, ctx, tail)?
            .map(|res| apply_cache_control(res, true))),
        "teams" => Ok(teams::handle_teams(state, ledger, req, ctx, tail)?
            .map(|res| apply_cache_control(res, true))),
        "career" => Ok(career::handle_career(state, ledger, req, ctx, tail)?
            .map(|(res, priv_cc)| apply_cache_control(res, priv_cc))),
        "career-confirmations" => {
            Ok(
                confirmations::handle_confirmations(state, ledger, req, ctx, tail)?
                    .map(|(res, priv_cc)| apply_cache_control(res, priv_cc)),
            )
        }
        _ => Ok(None),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::{random_uuid_v4, sha256_hex};
    use crate::routes::domain_store::Ledger;
    use model::{
        admission_key, member_key, public_confirmation_digest, CareerContent, CareerRecord,
        ConfirmationRecord, RoomAdmissionRecord, RoomRecord, TeamMemberRecord, TeamRecord,
        CONFIRMATION_TTL_MS,
    };

    fn sample_content(visibility: &str) -> CareerContent {
        CareerContent {
            title: "연재 선화 작업".into(),
            role: "lineart".into(),
            start_month: "2026-01".into(),
            end_month: Some("2026-06".into()),
            episode_from: Some(1),
            episode_to: Some(5),
            scope: "5회 선화 범위".into(),
            contribution: "선화 직접 제작".into(),
            portfolio_url: "https://example.com/private-evidence".into(),
            cover_image_url: None,
            rights: "owned".into(),
            visibility: visibility.into(),
        }
    }

    #[test]
    fn matches_only_target_hiring_prefixes() {
        assert!(matches_path("/api/collaborations/rooms"));
        assert!(matches_path("/api/collaborations/rooms/123"));
        assert!(matches_path("/api/collaborations/teams/invitations"));
        assert!(matches_path("/api/collaborations/career/gallery"));
        assert!(matches_path("/api/collaborations/career-confirmations/public-summaries"));
        assert!(!matches_path("/api/collaborations/roomservice"));
        assert!(!matches_path("/api/collaborations/posts"));
    }

    #[test]
    fn atomic_redaction_and_member_room_revocation_invariants() {
        let mut ws = HiringWorkspace::default();
        let team_id = random_uuid_v4();
        let career_id = random_uuid_v4();
        let ver_id = random_uuid_v4();
        let room_id = random_uuid_v4();
        let conf_id = random_uuid_v4();
        let now = 1_760_000_000_000u64;

        ws.teams.insert(
            team_id.clone(),
            TeamRecord {
                id: team_id.clone(),
                name: "선화팀".into(),
                owner_id: "author".into(),
                revision: 1,
                created_at_ms: now,
            },
        );
        for uid in ["author", "target"] {
            ws.team_members.insert(
                member_key(&team_id, uid),
                TeamMemberRecord {
                    team_id: team_id.clone(),
                    user_id: uid.into(),
                    status: "active".into(),
                    invite_expires_at_ms: None,
                    invite_revision: 1,
                },
            );
        }
        ws.rooms.insert(
            room_id.clone(),
            RoomRecord {
                id: room_id.clone(),
                title: "주간 회의".into(),
                kind: "meeting".into(),
                host_id: "author".into(),
                team_id: Some(team_id.clone()),
                application_id: None,
                starts_at_ms: now,
                ends_at_ms: now + 3_600_000,
                status: "live".into(),
                epoch: 1,
                created_at_ms: now,
            },
        );
        ws.room_admissions.insert(
            admission_key(&room_id, "target"),
            RoomAdmissionRecord {
                room_id: room_id.clone(),
                user_id: "target".into(),
                status: "admitted".into(),
                epoch: 1,
            },
        );
        let content = sample_content("public");
        ws.careers.insert(
            career_id.clone(),
            CareerRecord {
                id: career_id.clone(),
                user_id: "author".into(),
                revision: 1,
                rights: "owned".into(),
                visibility: "public".into(),
                content: content.clone(),
                updated_at_ms: now,
                current_version_id: ver_id.clone(),
            },
        );
        ws.confirmations.insert(
            conf_id.clone(),
            ConfirmationRecord {
                id: conf_id.clone(),
                requester_id: "author".into(),
                target_id: "target".into(),
                career_id: career_id.clone(),
                version_id: ver_id,
                version_revision: 1,
                team_id: team_id.clone(),
                requester_membership_revision: 1,
                target_membership_revision: 1,
                snapshot: Some(content.clone()),
                source_digest: sha256_hex(b"src"),
                consent: "exact-version-2026-09-20".into(),
                state: "confirmed".into(),
                revision: 2,
                created_at_ms: now,
                expires_at_ms: now + CONFIRMATION_TTL_MS,
                confirmed_at_ms: Some(now + 1000),
                redacted_at_ms: None,
                redaction_reason: None,
            },
        );

        assert_eq!(public_confirmation_digest(&content).len(), 64);

        // 팀원 제거 시 회의실 epoch 증가·admission removed 및 확인 원장 단방향 redaction이 원자적으로 수행된다.
        ws.revoke_member_rooms(&team_id, "target");
        ws.redact_confirmations(
            |c| c.team_id == team_id && (c.requester_id == "target" || c.target_id == "target"),
            "relationship-ended",
            now + 5000,
        );
        assert_eq!(ws.rooms[&room_id].epoch, 2);
        assert_eq!(ws.room_admissions[&admission_key(&room_id, "target")].status, "removed");
        assert!(ws.confirmations[&conf_id].snapshot.is_none());
        assert_eq!(ws.confirmations[&conf_id].state, "revoked");
        assert_eq!(
            ws.confirmations[&conf_id].redaction_reason.as_deref(),
            Some("relationship-ended")
        );
        assert!(ws.valid());
    }

    #[test]
    fn http_contract_auth_public_revoke_expiry_media_503_and_participant_isolation() {
        use crate::aes_gcm::VerifiedSession;
        use crate::config::ServerConfig;
        use crate::crypto::unix_timestamp_ms;
        use crate::http_types::{parse_request_target, HttpMethod, ResponseBody};
        use crate::storage::{CoreStorage, InMemoryStorage};
        use crate::storage_types::UserRecord;
        use bytes::Bytes;
        use serde_json::{json, Value};
        use std::sync::Arc;

        let storage = Arc::new(InMemoryStorage::new());
        for uid in ["host", "guest1", "guest2"] {
            storage.create_user(UserRecord {
                id: uid.into(), email: format!("{uid}@example.test"), name: Some(uid.into()),
                image: None, avatar: String::new(), role: "user".into(), status: "active".into(),
                password_hash: None, email_verified_at: Some("2026-01-01T00:00:00.000Z".into()),
                session_version: 1, linked_providers: Default::default(),
                created_at: "2026-01-01T00:00:00.000Z".into(),
                bio: None, creator_role_profile: None, region_settings: None, deleted_at: None,
            }).expect("seed");
        }
        let state = CoreState::with_storage(ServerConfig::from_env_map(|_| None).unwrap(), storage, "in-memory");
        let ledger = Mutex::new(HiringWorkspace::default());
        let mk_req = |method: HttpMethod, target: &str, body: Vec<u8>| {
            let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
            HttpRequest { method, raw_target: target.into(), path, normalized_lower_path, raw_query, query, headers: vec![], body: Bytes::from(body) }
        };
        let mk_ctx = |uid: Option<&str>| RequestContext {
            request_id: "r".into(),
            auth_user: uid.map(|u| VerifiedSession { user_id: u.into(), session_version: 1, expires_at_ms: 9_999_999_999_999 }),
            auth_source: None,
        };
        let body_json = |res: &HttpResponse| -> Value {
            let ResponseBody::Bytes(ref b) = res.body else { panic!("bytes"); };
            serde_json::from_slice(b).expect("json")
        };

        // 1) 익명 비공개 라우트는 401, 공개 갤러리·요약은 로그인 없이 허용 + 민감 필드 미노출
        assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/rooms", vec![]), &mk_ctx(None)).err().expect("err").status, 401);
        let gallery = handle(&state, &ledger, &mk_req(HttpMethod::Get, "/api/collaborations/career/gallery", vec![]), &mk_ctx(None)).unwrap().unwrap();
        assert_eq!(gallery.status, 200);

        let now = unix_timestamp_ms();
        let (team_id, career_id, ver_id, conf_id, room_id) = (random_uuid_v4(), random_uuid_v4(), random_uuid_v4(), random_uuid_v4(), random_uuid_v4());
        let content = sample_content("public");
        {
            let mut ws = ledger.lock().unwrap();
            ws.teams.insert(team_id.clone(), TeamRecord { id: team_id.clone(), name: "선화팀".into(), owner_id: "host".into(), revision: 1, created_at_ms: now });
            for uid in ["host", "guest1", "guest2"] {
                ws.team_members.insert(member_key(&team_id, uid), TeamMemberRecord { team_id: team_id.clone(), user_id: uid.into(), status: "active".into(), invite_expires_at_ms: None, invite_revision: 1 });
            }
            ws.careers.insert(career_id.clone(), CareerRecord { id: career_id.clone(), user_id: "host".into(), revision: 100, rights: "owned".into(), visibility: "public".into(), content: content.clone(), updated_at_ms: now, current_version_id: ver_id.clone() });
            ws.career_versions.insert(ver_id.clone(), model::CareerVersionRecord { id: ver_id.clone(), career_id: career_id.clone(), revision: 100, content: content.clone(), created_at_ms: now });
            ws.confirmations.insert(conf_id.clone(), ConfirmationRecord {
                id: conf_id.clone(), requester_id: "host".into(), target_id: "guest1".into(),
                career_id: career_id.clone(), version_id: ver_id.clone(), version_revision: 100,
                team_id: team_id.clone(), requester_membership_revision: 1, target_membership_revision: 1,
                snapshot: Some(content.clone()), source_digest: public_confirmation_digest(&content),
                consent: "exact-version-2026-09-20".into(), state: "confirmed".into(), revision: 2,
                created_at_ms: now, expires_at_ms: now + CONFIRMATION_TTL_MS, confirmed_at_ms: Some(now),
                redacted_at_ms: None, redaction_reason: None,
            });
            ws.rooms.insert(room_id.clone(), RoomRecord { id: room_id.clone(), title: "회의".into(), kind: "meeting".into(), host_id: "host".into(), team_id: Some(team_id.clone()), application_id: None, starts_at_ms: now - 1000, ends_at_ms: now + 3_600_000, status: "live".into(), epoch: 1, created_at_ms: now - 2000 });
            for uid in ["host", "guest1", "guest2"] {
                ws.room_admissions.insert(admission_key(&room_id, uid), RoomAdmissionRecord { room_id: room_id.clone(), user_id: uid.into(), status: "admitted".into(), epoch: 1 });
            }
        }
        let pub_res = handle(&state, &ledger, &mk_req(HttpMethod::Post, "/api/collaborations/career-confirmations/public-summaries", serde_json::to_vec(&json!({ "careerIds": [career_id] })).unwrap()), &mk_ctx(None)).unwrap().unwrap();
        assert_eq!(pub_res.status, 201);
        let pub_body = body_json(&pub_res);
        assert_eq!(pub_body.as_array().unwrap().len(), 1);
        assert!(pub_body[0].get("portfolioUrl").is_none() && pub_body[0].get("snapshot").is_none());

        // 2) 비호스트 방 조회의 participants 는 본인 + 호스트만 노출(guest2 비노출) + /media 는 503 fail-closed
        let room_res = handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/rooms/{room_id}"), vec![]), &mk_ctx(Some("guest1"))).unwrap().unwrap();
        assert_eq!(room_res.status, 200);
        let room_body = body_json(&room_res);
        let p_ids: Vec<&str> = room_body["participants"].as_array().unwrap().iter().map(|v| v["userId"].as_str().unwrap()).collect();
        assert_eq!(p_ids.len(), 2);
        assert!(!p_ids.contains(&"guest2"));
        let host_room = body_json(&handle(&state, &ledger, &mk_req(HttpMethod::Get, &format!("/api/collaborations/rooms/{room_id}"), vec![]), &mk_ctx(Some("host"))).unwrap().unwrap());
        assert_eq!(host_room["participants"].as_array().unwrap().len(), 3);
        assert_eq!(handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/rooms/{room_id}/media"), serde_json::to_vec(&json!({ "expectedEpoch": 1 })).unwrap()), &mk_ctx(Some("host"))).err().expect("err").status, 503);

        // 3) 30일 경과 요청에 명령 시 201 + state="expired" 반환
        let exp_conf = random_uuid_v4();
        ledger.lock().unwrap().confirmations.insert(exp_conf.clone(), ConfirmationRecord {
            id: exp_conf.clone(), requester_id: "host".into(), target_id: "guest1".into(),
            career_id: career_id.clone(), version_id: ver_id.clone(), version_revision: 100,
            team_id: team_id.clone(), requester_membership_revision: 1, target_membership_revision: 1,
            snapshot: Some(content.clone()), source_digest: public_confirmation_digest(&content),
            consent: "exact-version-2026-09-20".into(), state: "requested".into(), revision: 1,
            created_at_ms: now - CONFIRMATION_TTL_MS - 2000, expires_at_ms: now - 1000,
            confirmed_at_ms: None, redacted_at_ms: None, redaction_reason: None,
        });
        let exp_res = handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/career-confirmations/requests/{exp_conf}/actions"), serde_json::to_vec(&json!({ "action": "declined", "expectedRevision": 1, "mutationId": random_uuid_v4() })).unwrap()), &mk_ctx(Some("guest1"))).unwrap().unwrap();
        assert_eq!(exp_res.status, 201);
        assert_eq!(body_json(&exp_res)["state"], "expired");

        // 4) 버전 100 한도에 도달한 경력도 /revoke 는 101로 회수 허용
        let rev_res = handle(&state, &ledger, &mk_req(HttpMethod::Post, &format!("/api/collaborations/career/{career_id}/revoke"), vec![]), &mk_ctx(Some("host"))).unwrap().unwrap();
        assert_eq!(rev_res.status, 201);
        assert_eq!(body_json(&rev_res)["revision"], 101);

        // 5) 방 호스트 제어: 비호스트는 대상 계정 상태보다 먼저 403, 호스트의 비활성 admit은 403(401 금지), 비활성 remove는 201 허용
        state.storage.soft_delete_user("guest2", "2026-06-01T00:00:00Z").expect("deactivate guest2");
        {
            let mut ws = ledger.lock().unwrap();
            ws.room_admissions.get_mut(&admission_key(&room_id, "guest2")).unwrap().status = "waiting".into();
        }
        let non_host_err = handle(
            &state,
            &ledger,
            &mk_req(
                HttpMethod::Post,
                &format!("/api/collaborations/rooms/{room_id}/host"),
                serde_json::to_vec(&json!({ "expectedEpoch": 1, "action": "admit", "targetAccountId": "guest2" })).unwrap(),
            ),
            &mk_ctx(Some("guest1")),
        ).err().expect("non-host forbidden");
        assert_eq!(non_host_err.status, 403);
        let admit_inactive_err = handle(
            &state,
            &ledger,
            &mk_req(
                HttpMethod::Post,
                &format!("/api/collaborations/rooms/{room_id}/host"),
                serde_json::to_vec(&json!({ "expectedEpoch": 1, "action": "admit", "targetAccountId": "guest2" })).unwrap(),
            ),
            &mk_ctx(Some("host")),
        ).err().expect("admit inactive forbidden");
        assert_eq!(admit_inactive_err.status, 403);
        let remove_inactive = handle(
            &state,
            &ledger,
            &mk_req(
                HttpMethod::Post,
                &format!("/api/collaborations/rooms/{room_id}/host"),
                serde_json::to_vec(&json!({ "expectedEpoch": 1, "action": "remove", "targetAccountId": "guest2" })).unwrap(),
            ),
            &mk_ctx(Some("host")),
        ).unwrap().unwrap();
        assert_eq!(remove_inactive.status, 201);
        assert_eq!(ledger.lock().unwrap().room_admissions[&admission_key(&room_id, "guest2")].status, "removed");
    }
}
