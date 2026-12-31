#![forbid(unsafe_code)]
//! `RealtimeHub`와 PostgreSQL 17(`pg_rw::studio_live::locks_and_ops`, `studio_project_graph`,
//! `production_collaboration::projects`)을 연결하는 fail-closed 어댑터.
//!
//! - `Pg17LiveLockStore`: `LiveLockStore` 영속 구현체 (`creator_work_live_lock*`, `0006`+`0017`).
//! - `Pg17RoomAuthorizer`: `studio:join` 및 `studio:project-space:join` 시점에 PG17에서 활성 사용자,
//!   `sessionVersion`, 작품/프로젝트 ACL을 잠금 없는 `SELECT`로 재검증한다.
//! - `Pg17CrdtPersistenceStore`: 순수 Rust Yjs v1 코덱 기반 `CrdtPersistenceStore` 영속 구현체 (`pg17_crdt_store`).

use std::sync::Arc;

use serde_json::{json, Value};

use crate::crypto::unix_timestamp_ms;
use crate::pg_rw::production_collaboration::projects as pg_projects;
use crate::pg_rw::studio_live::locks_and_ops::{
    acquire_live_lock, release_connection_live_locks, release_live_lock, snapshot_live_locks,
    AcquireLiveLockInput, AcquireLiveLockResult, LiveLockRecord, LiveLockSnapshot,
    ReleaseLiveLockInput,
};
use crate::pg_rw::studio_project_graph::world_and_sessions::SELECT_WORK_MEMBER_RO_SQL;
use crate::pg_rw::studio_project_graph::{resolve_collaboration_access, CollaborationRole};
use crate::pg_rw::{PgRwError, PgRwPool};
use crate::realtime::lock_leases::{LiveLockStore, LockStoreError};
use crate::realtime::native_wire::{NativePacket, NativePacketKind};
use crate::realtime::project_space::{
    is_project_space_event, is_project_space_reauth_event, parse_subject, ProjectSpaceGrant,
    PROJECT_SPACE_ACCESS_CACHE_MS,
};
use crate::realtime::room_types::{
    ack_err, has_control_char, utf16_len, ParticipantCapabilities, ParticipantRole, MAX_WORK_ID_LEN,
};
use crate::realtime::hub::{HubInner, RealtimeHub};

/// PG17 `0006`+`0017` `creator_work_live_lock*` 영속 잠금 저장소 어댑터.
pub struct Pg17LiveLockStore {
    pool: Arc<PgRwPool>,
}

impl Pg17LiveLockStore {
    pub fn new(pool: Arc<PgRwPool>) -> Self {
        Self { pool }
    }
}

fn map_lock_pg_err(err: PgRwError) -> LockStoreError {
    match err {
        PgRwError::BadRequest(_) => LockStoreError::InvalidResource,
        _ => LockStoreError::Internal,
    }
}

impl LiveLockStore for Pg17LiveLockStore {
    fn is_durable(&self) -> bool {
        true
    }

    fn acquire(
        &self,
        input: &AcquireLiveLockInput,
        _now_ms: u64,
    ) -> Result<AcquireLiveLockResult, LockStoreError> {
        acquire_live_lock(&self.pool, input.clone()).map_err(map_lock_pg_err)
    }

    fn release(
        &self,
        input: &ReleaseLiveLockInput,
        _now_ms: u64,
    ) -> Result<Option<LiveLockRecord>, LockStoreError> {
        release_live_lock(&self.pool, input.clone()).map_err(map_lock_pg_err)
    }

    fn release_connection(
        &self,
        work_id: &str,
        owner_connection_id: &str,
        _now_ms: u64,
    ) -> Result<Vec<LiveLockRecord>, LockStoreError> {
        release_connection_live_locks(&self.pool, work_id, owner_connection_id)
            .map_err(map_lock_pg_err)
    }

    fn snapshot(&self, work_id: &str, _now_ms: u64) -> Result<LiveLockSnapshot, LockStoreError> {
        snapshot_live_locks(&self.pool, work_id).map_err(map_lock_pg_err)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkJoinGrant {
    pub role: ParticipantRole,
    pub capabilities: ParticipantCapabilities,
}

/// 소켓 입장 시점에 신뢰된 세션의 작품/프로젝트 권한을 검증하는 서버 경계.
pub trait RoomAuthorizer: Send + Sync {
    fn authorize_work(
        &self,
        user_id: &str,
        session_version: i64,
        work_id: &str,
    ) -> Option<WorkJoinGrant>;

    fn authorize_project_space(
        &self,
        connection_id: &str,
        user_id: &str,
        session_version: i64,
        session_expires_at_ms: u64,
        project_id: &str,
    ) -> Option<ProjectSpaceGrant>;
}

/// PG17 기반 실시간 방·프로젝트 공간 인가 리더(실패 시 fail-closed `None`).
pub struct Pg17RoomAuthorizer {
    pool: Arc<PgRwPool>,
}

impl Pg17RoomAuthorizer {
    pub fn new(pool: Arc<PgRwPool>) -> Self {
        Self { pool }
    }
}

fn is_valid_auth_id(raw: &str, max_utf16: usize) -> bool {
    let trimmed = raw.trim();
    !trimmed.is_empty()
        && trimmed == raw
        && utf16_len(raw) <= max_utf16
        && !has_control_char(raw)
}

fn role_to_participant(role: CollaborationRole) -> ParticipantRole {
    match role {
        CollaborationRole::Owner => ParticipantRole::Owner,
        CollaborationRole::Admin => ParticipantRole::Admin,
        CollaborationRole::Editor => ParticipantRole::Editor,
        CollaborationRole::Commenter => ParticipantRole::Commenter,
        CollaborationRole::Viewer => ParticipantRole::Viewer,
    }
}

impl RoomAuthorizer for Pg17RoomAuthorizer {
    fn authorize_work(
        &self,
        user_id: &str,
        session_version: i64,
        work_id: &str,
    ) -> Option<WorkJoinGrant> {
        if session_version <= 0
            || !is_valid_auth_id(user_id, 160)
            || !is_valid_auth_id(work_id, MAX_WORK_ID_LEN)
        {
            return None;
        }
        let uid = user_id.to_string();
        let wid = work_id.to_string();
        self.pool
            .with_query_client(move |client| {
                Box::pin(async move {
                    let Some(row) = client
                        .query_opt(SELECT_WORK_MEMBER_RO_SQL, &[&wid, &uid])
                        .await
                        .map_err(|_| PgRwError::Unavailable("work auth failed".into()))?
                    else {
                        return Err(PgRwError::Forbidden("forbidden".into()));
                    };
                    let owner: String = row.try_get(0).map_err(|_| PgRwError::Unavailable("decode".into()))?;
                    let role: Option<String> = row.try_get(1).map_err(|_| PgRwError::Unavailable("decode".into()))?;
                    let status: Option<String> = row.try_get(2).map_err(|_| PgRwError::Unavailable("decode".into()))?;
                    let user_status: String = row.try_get(3).map_err(|_| PgRwError::Unavailable("decode".into()))?;
                    let db_sv: i32 = row.try_get(5).map_err(|_| PgRwError::Unavailable("decode".into()))?;
                    if user_status != "active" || i64::from(db_sv) != session_version {
                        return Err(PgRwError::Forbidden("forbidden".into()));
                    }
                    let access = resolve_collaboration_access(
                        &uid,
                        &owner,
                        role.as_deref(),
                        status.as_deref(),
                    );
                    let Some(collab_role) = access.role.filter(|_| access.view) else {
                        return Err(PgRwError::Forbidden("forbidden".into()));
                    };
                    Ok(WorkJoinGrant {
                        role: role_to_participant(collab_role),
                        capabilities: ParticipantCapabilities {
                            view: true,
                            comment: access.comment,
                            edit: access.edit,
                            manage_members: access.manage_members,
                        },
                    })
                })
            })
            .ok()
    }

    fn authorize_project_space(
        &self,
        connection_id: &str,
        user_id: &str,
        session_version: i64,
        session_expires_at_ms: u64,
        project_id: &str,
    ) -> Option<ProjectSpaceGrant> {
        let now_ms = unix_timestamp_ms();
        if session_version <= 0
            || session_expires_at_ms <= now_ms
            || !is_valid_auth_id(connection_id, 128)
            || !is_valid_auth_id(user_id, 160)
            || !is_valid_auth_id(project_id, 160)
        {
            return None;
        }
        let record = pg_projects::get_project(&self.pool, user_id, project_id).ok()?;
        if !record.access.view
            || record.aggregate.get("projectId").and_then(Value::as_str) != Some(project_id)
        {
            return None;
        }
        let acl_work_id = record
            .aggregate
            .get("workId")
            .and_then(Value::as_str)
            .filter(|id| is_valid_auth_id(id, MAX_WORK_ID_LEN))?;
        let work_grant = self.authorize_work(user_id, session_version, acl_work_id)?;
        let auth_exp = now_ms
            .saturating_add(PROJECT_SPACE_ACCESS_CACHE_MS)
            .min(session_expires_at_ms);
        Some(ProjectSpaceGrant {
            connection_id: connection_id.to_string(),
            user_id: user_id.to_string(),
            project_id: project_id.to_string(),
            acl_work_id: acl_work_id.to_string(),
            can_comment: record.access.comment && work_grant.capabilities.comment,
            session_expires_at_ms,
            authorization_expires_at_ms: Some(auth_exp),
        })
    }
}

pub(super) enum PreJoinAuthOutcome {
    NotNeeded,
    WorkAuthorized {
        conn_id: String,
        user_id: String,
        session_version: i64,
        grant: WorkJoinGrant,
    },
    ProjectSpaceAuthorized {
        conn_id: String,
        user_id: String,
        session_version: i64,
        grant: ProjectSpaceGrant,
    },
    Denied(Value),
}

pub(super) struct JoinAuthContext {
    pub(super) conn_id: String,
    pub(super) user_id: String,
    pub(super) session_version: Option<i64>,
    pub(super) session_expires_at_ms: Option<u64>,
    pub(super) authorizer: Arc<dyn RoomAuthorizer>,
}

/// 락(`Mutex<HubInner>`) 밖에서 DB 기반 방/프로젝트 공간 인가를 수행해 다른 방 지연을 차단한다.
pub(super) fn evaluate_pre_join_auth(
    ctx: JoinAuthContext,
    event_name: &str,
    payload: &Value,
    now_ms: u64,
) -> PreJoinAuthOutcome {
    let valid_session = ctx
        .session_version
        .filter(|&sv| sv > 0)
        .zip(ctx.session_expires_at_ms.filter(|&exp| exp > now_ms));
    match event_name {
        "studio:join" => {
            let Some(work_id) = payload
                .get("workId")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty() && s.chars().count() <= 128)
            else {
                return PreJoinAuthOutcome::Denied(json!({ "ok": false, "code": "INVALID_WORK_ID" }));
            };
            let Some((sv, _)) = valid_session else {
                return PreJoinAuthOutcome::Denied(ack_err(
                    "forbidden",
                    "이 작업실에 참가할 권한이 없어요.",
                ));
            };
            match ctx.authorizer.authorize_work(&ctx.user_id, sv, work_id) {
                Some(grant) => PreJoinAuthOutcome::WorkAuthorized {
                    conn_id: ctx.conn_id,
                    user_id: ctx.user_id,
                    session_version: sv,
                    grant,
                },
                None => PreJoinAuthOutcome::Denied(ack_err(
                    "forbidden",
                    "이 작업실에 참가할 권한이 없어요.",
                )),
            }
        }
        "studio:project-space:join" => {
            let Some(project_id) = super::project_space::parse_subject(payload.get("subject")) else {
                return PreJoinAuthOutcome::Denied(ack_err(
                    "forbidden",
                    "프로젝트 공간에 참가할 수 없어요.",
                ));
            };
            let Some((sv, exp)) = valid_session else {
                return PreJoinAuthOutcome::Denied(ack_err(
                    "forbidden",
                    "프로젝트 공간에 참가할 수 없어요.",
                ));
            };
            match ctx
                .authorizer
                .authorize_project_space(&ctx.conn_id, &ctx.user_id, sv, exp, &project_id)
            {
                Some(grant) => PreJoinAuthOutcome::ProjectSpaceAuthorized {
                    conn_id: ctx.conn_id,
                    user_id: ctx.user_id,
                    session_version: sv,
                    grant,
                },
                None => PreJoinAuthOutcome::Denied(ack_err(
                    "forbidden",
                    "프로젝트 공간에 참가할 수 없어요.",
                )),
            }
        }
        _ => PreJoinAuthOutcome::NotNeeded,
    }
}

pub(super) fn prepare_pre_join_auth(
    hub: &RealtimeHub,
    eio_sid: &str,
    nsp: &str,
    pkt: &NativePacket,
) -> Option<PreJoinAuthOutcome> {
    if pkt.kind != NativePacketKind::Event {
        return None;
    }
    let (ev, args) = pkt.event_name_and_args()?;
    let is_join = matches!(ev, "studio:join" | "studio:project-space:join");
    let is_space_reauth = is_project_space_reauth_event(ev);
    if !is_join && !is_space_reauth {
        return None;
    }
    let payload = args.first().cloned().unwrap_or(Value::Null);
    let now_ms = unix_timestamp_ms();
    let project_id = if is_space_reauth {
        Some(parse_subject(payload.get("subject"))?)
    } else {
        None
    };
    let ctx = {
        let guard = hub.inner.lock().ok()?;
        let authorizer = guard.room_authorizer.clone()?;
        let conn_id = guard
            .eio_sessions
            .get(eio_sid)
            .and_then(|s| s.nsp_connections.get(nsp))
            .cloned()?;
        let conn = guard.connections.get(&conn_id)?;
        if let Some(pid) = project_id.as_deref() {
            if !guard
                .project_spaces
                .needs_reauthorization(&conn_id, &conn.user_id, pid, now_ms)
            {
                return None;
            }
        }
        JoinAuthContext {
            conn_id,
            user_id: conn.user_id.clone(),
            session_version: conn.session_version,
            session_expires_at_ms: conn.session_expires_at_ms,
            authorizer,
        }
    };
    let auth_ev = if is_space_reauth {
        "studio:project-space:join"
    } else {
        ev
    };
    Some(evaluate_pre_join_auth(ctx, auth_ev, &payload, now_ms))
}

pub(super) fn apply_pre_join_auth_locked(
    guard: &mut HubInner,
    conn_id: &str,
    event_name: &str,
    payload: &Value,
    outcome: PreJoinAuthOutcome,
) -> Result<(), Value> {
    let now_ms = unix_timestamp_ms();
    match outcome {
        PreJoinAuthOutcome::NotNeeded => Ok(()),
        PreJoinAuthOutcome::Denied(err_ack) => {
            if is_project_space_event(event_name) {
                if let Some(pid) = parse_subject(payload.get("subject")) {
                    guard.project_spaces.revoke_grant(conn_id, &pid);
                }
            }
            Err(err_ack)
        }
        PreJoinAuthOutcome::WorkAuthorized {
            conn_id: expected_id,
            user_id,
            session_version,
            grant,
        } => {
            let valid = guard.connections.get_mut(conn_id).is_some_and(|c| {
                let ok = c.connection_id == expected_id
                    && c.user_id == user_id
                    && c.session_version == Some(session_version)
                    && c.session_expires_at_ms.is_some_and(|exp| exp > now_ms);
                if ok {
                    c.meta.role = grant.role;
                    c.meta.capabilities = grant.capabilities;
                }
                ok
            });
            if valid {
                Ok(())
            } else {
                Err(ack_err("forbidden", "이 작업실에 참가할 권한이 없어요."))
            }
        }
        PreJoinAuthOutcome::ProjectSpaceAuthorized {
            conn_id: expected_id,
            user_id,
            session_version,
            grant,
        } => {
            let valid = guard.connections.get(conn_id).is_some_and(|c| {
                c.connection_id == expected_id
                    && c.user_id == user_id
                    && c.session_version == Some(session_version)
                    && c.session_expires_at_ms.is_some_and(|exp| exp > now_ms)
            });
            if !valid {
                guard.project_spaces.revoke_grant(conn_id, &grant.project_id);
                return Err(ack_err("forbidden", "프로젝트 공간에 참가할 수 없어요."));
            }
            if event_name == "studio:project-space:join" {
                guard.project_spaces.grant(grant);
                Ok(())
            } else if guard.project_spaces.refresh_grant(grant, now_ms) {
                Ok(())
            } else {
                Err(ack_err("forbidden", "프로젝트 공간에 참가할 수 없어요."))
            }
        }
    }
}

impl RealtimeHub {
    /// PG17 `studio:join` 및 `studio:project-space:join` 인가 리더를 주입한다.
    pub fn set_room_authorizer(&self, authorizer: Arc<dyn RoomAuthorizer>) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.room_authorizer = Some(authorizer);
        }
    }

    pub fn has_room_authorizer(&self) -> bool {
        self.inner
            .lock()
            .ok()
            .is_some_and(|g| g.room_authorizer.is_some())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::aes_gcm::VerifiedSession;
    use crate::config::ServerConfig;
    use crate::pg_read::PgReadSettings;
    use crate::pg_tls::PgConnectionMode;
    use crate::realtime::native_wire::NativePacket;
    use crate::realtime::sink::ClientSink;
    use crate::routes::CoreState;
    use crate::storage::InMemoryStorage;

    struct FakeAuthorizer {
        work_grant: Option<WorkJoinGrant>,
        space_grant: Option<ProjectSpaceGrant>,
    }

    impl RoomAuthorizer for FakeAuthorizer {
        fn authorize_work(&self, user_id: &str, sv: i64, work_id: &str) -> Option<WorkJoinGrant> {
            (user_id == "u-verified" && sv == 3 && work_id == "w-auth")
                .then(|| self.work_grant.clone())
                .flatten()
        }

        fn authorize_project_space(
            &self,
            conn_id: &str,
            user_id: &str,
            sv: i64,
            exp: u64,
            project_id: &str,
        ) -> Option<ProjectSpaceGrant> {
            if user_id != "u-verified" || sv != 3 || project_id != "proj-1" {
                return None;
            }
            let mut grant = self.space_grant.clone()?;
            grant.connection_id = conn_id.to_string();
            grant.user_id = user_id.to_string();
            grant.session_expires_at_ms = exp;
            Some(grant)
        }
    }

    fn connect_with_session(
        hub: &RealtimeHub,
        eio_sid: &str,
        verified: Option<VerifiedSession>,
        claimed_user: &str,
    ) -> (String, ClientSink) {
        let sink = ClientSink::new_capture();
        hub.open_live_session_with_auth(eio_sid, sink.clone(), verified);
        hub.handle_native_packet(
            eio_sid,
            NativePacket::connect("/studio-live", Some(json!({ "userId": claimed_user }))),
            &[],
        );
        let frames = sink.drain_captured_texts().expect("connect frames");
        let conn_id = NativePacket::decode_text(&frames[0])
            .ok()
            .and_then(|p| p.data)
            .and_then(|d| d["sid"].as_str().map(str::to_string))
            .expect("sid");
        (conn_id, sink)
    }

    fn call_ack(hub: &RealtimeHub, eio_sid: &str, sink: &ClientSink, event: &str, payload: Value) -> Value {
        hub.handle_native_packet(
            eio_sid,
            NativePacket::event("/studio-live", Some(7), event, vec![payload]),
            &[],
        );
        let frames = sink.drain_captured_texts().expect("ack frames");
        frames
            .iter()
            .filter_map(|raw| NativePacket::decode_text(raw).ok())
            .find(|p| p.id == Some(7))
            .and_then(|p| p.data)
            .and_then(|d| d.as_array().and_then(|a| a.first().cloned()))
            .expect("ack payload")
    }

    fn closed_pool() -> Arc<PgRwPool> {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        drop(listener);
        Arc::new(
            PgRwPool::from_settings(&PgReadSettings {
                dsn: format!("{}://app:secretPw@127.0.0.1:{port}/app?sslmode=disable", "postgres"),
                max_size: 1,
                connection_mode: PgConnectionMode::Direct,
                extra_ca_paths: vec![],
                cert_sha256_pin: None,
            })
            .expect("pool"),
        )
    }

    #[test]
    fn room_authorizer_enforces_verified_session_and_applies_grants_fail_closed() {
        let hub = RealtimeHub::new();
        let future_ms = unix_timestamp_ms().saturating_add(60_000);
        hub.set_room_authorizer(Arc::new(FakeAuthorizer {
            work_grant: Some(WorkJoinGrant {
                role: ParticipantRole::Editor,
                capabilities: ParticipantCapabilities {
                    view: true,
                    comment: true,
                    edit: true,
                    manage_members: false,
                },
            }),
            space_grant: Some(ProjectSpaceGrant {
                connection_id: String::new(),
                user_id: String::new(),
                project_id: "proj-1".into(),
                acl_work_id: "w-auth".into(),
                can_comment: true,
                session_expires_at_ms: future_ms,
                authorization_expires_at_ms: Some(future_ms),
            }),
        }));

        // 미인증 게스트가 u-verified를 사칭해도 fail-closed 거부되고 방·음향 바인딩에 등록되지 않는다.
        let (guest_id, guest_sink) = connect_with_session(&hub, "e-guest", None, "u-verified");
        let denied = call_ack(
            &hub,
            "e-guest",
            &guest_sink,
            "studio:join",
            json!({ "workId": "w-auth", "clientInstanceId": "tab-g" }),
        );
        assert_eq!(denied["ok"], json!(false));
        assert_eq!(denied["code"], json!("forbidden"));
        assert!(denied.get("data").is_none());
        assert!(!hub.has_room_member_connection("w-auth", "u-verified", &guest_id));
        assert!(hub.verify_acoustic_binding("w-auth", "u-verified", 3, &guest_id, "tab-g").is_none());

        // 검증된 세션도 권한이 없는 작품/프로젝트는 거부된다.
        let (ok_id, ok_sink) = connect_with_session(
            &hub,
            "e-ok",
            Some(VerifiedSession {
                user_id: "u-verified".into(),
                session_version: 3,
                expires_at_ms: future_ms,
            }),
            "ignored-client-claim",
        );
        let denied_work = call_ack(
            &hub,
            "e-ok",
            &ok_sink,
            "studio:join",
            json!({ "workId": "w-denied", "clientInstanceId": "tab-1" }),
        );
        assert_eq!(denied_work["code"], json!("forbidden"));
        assert!(denied_work.get("data").is_none());
        assert!(!hub.has_room_member_connection("w-denied", "u-verified", &ok_id));

        // 승인된 작품 참가 시 역할·권한이 meta에 기록되고 단일 source-of-truth로 음향 바인딩이 통과한다.
        let joined = call_ack(
            &hub,
            "e-ok",
            &ok_sink,
            "studio:join",
            json!({ "workId": "w-auth", "clientInstanceId": "tab-1", "role": "owner",
                "capabilities": { "manageMembers": true } }),
        );
        assert_eq!(joined["ok"], json!(true));
        assert_eq!(joined["data"]["self"]["connectionId"], json!(ok_id));
        assert_eq!(joined["data"]["self"]["clientInstanceId"], json!("tab-1"));
        assert_eq!(joined["data"]["self"]["role"], json!("editor"));
        assert_eq!(joined["data"]["self"]["capabilities"]["edit"], json!(true));
        assert_eq!(joined["data"]["self"]["capabilities"]["manageMembers"], json!(false));
        assert_eq!(joined["data"]["participants"], json!([joined["data"]["self"].clone()]));
        assert!(joined["data"]["self"].get("userId").is_none());
        {
            let guard = hub.inner.lock().expect("lock");
            let conn = guard.connections.get(&ok_id).expect("conn");
            assert_eq!(conn.meta.role, ParticipantRole::Editor);
            assert!(conn.meta.capabilities.edit);
        }
        assert!(hub.verify_acoustic_binding("w-auth", "u-verified", 3, &ok_id, "tab-1").is_some());

        // project-space 참가도 authorizer 결과로 동적 승인/거부된다.
        let space_ok = call_ack(
            &hub,
            "e-ok",
            &ok_sink,
            "studio:project-space:join",
            json!({ "subject": { "kind": "project-space", "projectId": "proj-1" }, "clientInstanceId": "tab-1" }),
        );
        assert_eq!(space_ok["ok"], json!(true));
        let space_denied = call_ack(
            &hub,
            "e-guest",
            &guest_sink,
            "studio:project-space:join",
            json!({ "subject": { "kind": "project-space", "projectId": "proj-1" }, "clientInstanceId": "tab-g" }),
        );
        assert_eq!(space_denied["code"], json!("forbidden"));

        // 방 이탈 후 joined_at이 비워져 음향 바인딩이 즉시 무효화된다.
        let left = call_ack(&hub, "e-ok", &ok_sink, "studio:leave", json!({ "workId": "w-auth" }));
        assert_eq!(left["ok"], json!(true));
        assert!(hub.verify_acoustic_binding("w-auth", "u-verified", 3, &ok_id, "tab-1").is_none());
    }

    #[test]
    fn pg17_adapters_fail_closed_and_core_state_wires_only_honest_seams() {
        let pool = closed_pool();
        let lock_store = Pg17LiveLockStore::new(Arc::clone(&pool));
        assert!(lock_store.is_durable());
        assert_eq!(
            lock_store.snapshot("w-1", unix_timestamp_ms()),
            Err(LockStoreError::Internal)
        );
        let auth = Pg17RoomAuthorizer::new(pool);
        assert!(auth.authorize_work("", 1, "w-1").is_none());
        assert!(auth.authorize_work("u-1", 0, "w-1").is_none());
        assert!(auth.authorize_work("u-1", 1, "w-1").is_none());
        assert!(auth
            .authorize_project_space("c-1", "u-1", 1, unix_timestamp_ms() + 10_000, "p-1")
            .is_none());

        let mut cfg = ServerConfig::from_env_map(|_| None).expect("cfg");
        cfg.rust_pg17_domains.insert("studio-live".into());
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
        let port = listener.local_addr().expect("addr").port();
        drop(listener);
        cfg.pg_rw_settings = Some(PgReadSettings {
            dsn: format!("{}://app:secretPw@127.0.0.1:{port}/app?sslmode=disable", "postgres"),
            max_size: 1,
            connection_mode: PgConnectionMode::Direct,
            extra_ca_paths: vec![],
            cert_sha256_pin: None,
        });
        let state = CoreState::try_with_storage(cfg, Arc::new(InMemoryStorage::new()), "test")
            .expect("state");
        assert!(state.realtime_hub.has_durable_lock_store());
        assert!(state.realtime_hub.has_room_authorizer());
        assert!(state.realtime_hub.has_durable_crdt_store());
    }
}
