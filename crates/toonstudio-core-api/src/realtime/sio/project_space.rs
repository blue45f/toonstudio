#![forbid(unsafe_code)]
//! `studio:project-space:{join,peer,chat,chat:replay,leave}` 인메모리 릴레이 및 채팅 저널.
//!
//! 인증 경계 메모: 현재 단일 인스턴스 `RealtimeHub`에는 PG17 `readProject` / `readWorkAuthorization`
//! 및 세션 재검증 리더가 아직 연결되어 있지 않다. 따라서 모든 `project-space` 참가는 기본적으로
//! fail-closed(`forbidden`)로 거절하며, 신뢰된 서버 인증 계층이
//! [`RealtimeHub::authorize_project_space_connection`]으로 유효한 [`ProjectSpaceGrant`]를 등록한
//! 연결만 허용한다.

use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap, VecDeque};

use crate::crypto::{format_iso8601_utc, random_uuid_v4};
use crate::realtime::sio::packet::SioPacket;
use crate::realtime::sio::room_types::{
    ack_err, ack_ok, parse_trimmed_text, require_strict_object, sliding_window_allow, utf16_len,
    MAX_CLIENT_INSTANCE_ID_LEN,
};
use crate::realtime::sio::server::{HubInner, RealtimeHub};
use crate::realtime::sio::sink::{ClientSink, OutboundFrame};

pub const PROJECT_SPACE_MAX_ROOMS: usize = 32;
pub const PROJECT_SPACE_MAX_MESSAGES_PER_ROOM: usize = 100;
pub const PROJECT_SPACE_CHAT_WINDOW_MS: u64 = 10_000;
pub const PROJECT_SPACE_CHAT_WINDOW_LIMIT: usize = 20;
pub const PROJECT_SPACE_ACCESS_CACHE_MS: u64 = 5_000;
const PROJECT_ID_MAX_LEN: usize = 160;
const CLIENT_MESSAGE_ID_MAX_LEN: usize = 80;
const MAX_CHAT_TEXT_LEN: usize = 500;
const CURSOR_COORD_MAGNITUDE: f64 = 1_000_000.0;
const MAX_SAFE_INT: u64 = 9_007_199_254_740_991;

/// 신뢰된 서버 인증/ACL 리더(향후 PG17 연동 지점)가 발급하는 프로젝트 공간 참가 승인서.
#[derive(Debug, Clone)]
pub struct ProjectSpaceGrant {
    pub connection_id: String,
    pub user_id: String,
    pub project_id: String,
    pub acl_work_id: String,
    pub can_comment: bool,
    pub session_expires_at_ms: u64,
    pub authorization_expires_at_ms: Option<u64>,
}

impl ProjectSpaceGrant {
    pub fn room_key(&self) -> String {
        project_space_room_key(&self.project_id)
    }

    pub fn document_key(&self) -> String {
        project_space_document_key(&self.project_id)
    }

    fn is_valid_at(&self, now_ms: u64) -> bool {
        self.session_expires_at_ms > now_ms
            && self
                .authorization_expires_at_ms
                .is_none_or(|exp| exp > now_ms)
    }
}

#[derive(Debug, Clone)]
struct IdentityClaim {
    room_key: String,
    connection_id: String,
    client_instance_id: String,
    claim_id: String,
    user_id: String,
}

#[derive(Debug, Clone)]
struct ProjectSpaceSession {
    project_id: String,
    acl_work_id: String,
    room_key: String,
    document_key: String,
    user_id: String,
    claim: IdentityClaim,
    authorized_at_ms: u64,
    session_expires_at_ms: u64,
    authorization_expires_at_ms: Option<u64>,
    chat_sent_at: VecDeque<u64>,
}

#[derive(Debug, Clone)]
struct ChatEntry {
    dedupe_key: String,
    seq: u64,
    sender_connection_id: String,
    text: String,
    sent_at: String,
}

impl ChatEntry {
    fn to_message_json(&self) -> Value {
        json!({
            "seq": self.seq,
            "senderConnectionId": self.sender_connection_id,
            "text": self.text,
            "sentAt": self.sent_at,
        })
    }
}

#[derive(Debug, Default)]
struct ChatRoom {
    latest: u64,
    entries: VecDeque<ChatEntry>,
}

#[derive(Debug, Default)]
pub struct ProjectSpaceRegistry {
    grants: HashMap<String, HashMap<String, ProjectSpaceGrant>>,
    sessions: HashMap<String, ProjectSpaceSession>,
    pub(super) rooms: HashMap<String, BTreeSet<String>>,
    identity_claims: HashMap<(String, String), IdentityClaim>,
    chats: HashMap<String, ChatRoom>,
}

impl ProjectSpaceRegistry {
    pub fn grant(&mut self, grant: ProjectSpaceGrant) {
        self.grants
            .entry(grant.connection_id.clone())
            .or_default()
            .insert(grant.project_id.clone(), grant);
    }

    pub fn revoke_grant(&mut self, conn_id: &str, project_id: &str) {
        if let Some(map) = self.grants.get_mut(conn_id) {
            map.remove(project_id);
            if map.is_empty() {
                self.grants.remove(conn_id);
            }
        }
    }

    pub fn cleanup_connection(&mut self, conn_id: &str) {
        self.leave_session(conn_id);
        self.grants.remove(conn_id);
    }

    fn leave_session(&mut self, conn_id: &str) {
        let Some(session) = self.sessions.remove(conn_id) else {
            return;
        };
        if let Some(members) = self.rooms.get_mut(&session.room_key) {
            members.remove(conn_id);
            if members.is_empty() {
                self.rooms.remove(&session.room_key);
            }
        }
        let key = (
            session.claim.room_key.clone(),
            session.claim.client_instance_id.clone(),
        );
        let owns_claim = self
            .identity_claims
            .get(&key)
            .is_some_and(|cur| cur.claim_id == session.claim.claim_id && cur.connection_id == conn_id);
        if owns_claim {
            self.identity_claims.remove(&key);
        }
    }

    fn owns_claim(&self, claim: &IdentityClaim) -> bool {
        let key = (claim.room_key.clone(), claim.client_instance_id.clone());
        self.identity_claims.get(&key).is_some_and(|cur| {
            cur.claim_id == claim.claim_id
                && cur.connection_id == claim.connection_id
                && cur.user_id == claim.user_id
        })
    }

    fn current_grant(&self, conn_id: &str, project_id: &str, user_id: &str, now_ms: u64) -> Option<ProjectSpaceGrant> {
        let grant = self.grants.get(conn_id)?.get(project_id)?;
        if grant.user_id != user_id || !grant.is_valid_at(now_ms) {
            return None;
        }
        Some(grant.clone())
    }

    pub(super) fn needs_reauthorization(
        &self,
        conn_id: &str,
        user_id: &str,
        project_id: &str,
        now_ms: u64,
    ) -> bool {
        let Some(session) = self.sessions.get(conn_id) else {
            return false;
        };
        if session.project_id != project_id
            || session.user_id != user_id
            || !self.owns_claim(&session.claim)
        {
            return false;
        }
        let session_cache_expires = session
            .authorized_at_ms
            .saturating_add(PROJECT_SPACE_ACCESS_CACHE_MS)
            .min(session.session_expires_at_ms)
            .min(session.authorization_expires_at_ms.unwrap_or(u64::MAX));
        now_ms >= session_cache_expires
            || self.current_grant(conn_id, project_id, user_id, now_ms).is_none()
    }

    pub(super) fn refresh_grant(&mut self, grant: ProjectSpaceGrant, now_ms: u64) -> bool {
        if let Some(session) = self.sessions.get_mut(&grant.connection_id) {
            if session.project_id != grant.project_id
                || session.user_id != grant.user_id
                || session.acl_work_id != grant.acl_work_id
                || session.room_key != grant.room_key()
            {
                let conn_id = grant.connection_id.clone();
                let project_id = grant.project_id.clone();
                self.revoke_grant(&conn_id, &project_id);
                return false;
            }
            session.authorized_at_ms = now_ms;
            session.session_expires_at_ms = grant.session_expires_at_ms;
            session.authorization_expires_at_ms = grant.authorization_expires_at_ms;
        }
        self.grant(grant);
        true
    }

    #[cfg(test)]
    pub(super) fn expire_cache_for_test(&mut self, conn_id: &str, project_id: &str, expired_at_ms: u64) {
        if let Some(session) = self.sessions.get_mut(conn_id) {
            if session.project_id == project_id {
                session.authorized_at_ms = expired_at_ms.saturating_sub(PROJECT_SPACE_ACCESS_CACHE_MS);
                session.authorization_expires_at_ms = Some(expired_at_ms);
            }
        }
        if let Some(grant) = self.grants.get_mut(conn_id).and_then(|m| m.get_mut(project_id)) {
            grant.authorization_expires_at_ms = Some(expired_at_ms);
        }
    }
}

pub(super) fn is_project_space_reauth_event(event_name: &str) -> bool {
    matches!(
        event_name,
        "studio:project-space:peer"
            | "studio:project-space:chat"
            | "studio:project-space:chat:replay"
    )
}

pub fn is_project_space_event(event_name: &str) -> bool {
    matches!(
        event_name,
        "studio:project-space:join"
            | "studio:project-space:peer"
            | "studio:project-space:chat"
            | "studio:project-space:chat:replay"
            | "studio:project-space:leave"
    )
}

pub(crate) fn dispatch_project_space_event_locked(
    guard: &mut HubInner,
    conn_id: &str,
    event_name: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    match event_name {
        "studio:project-space:join" => handle_join_locked(guard, conn_id, payload, now_ms),
        "studio:project-space:peer" => handle_peer_locked(guard, conn_id, payload, now_ms, outgoing),
        "studio:project-space:chat" => handle_chat_locked(guard, conn_id, payload, now_ms, outgoing),
        "studio:project-space:chat:replay" => handle_chat_replay_locked(guard, conn_id, payload, now_ms),
        "studio:project-space:leave" => handle_leave_locked(guard, conn_id),
        _ => ack_err("forbidden", "프로젝트 공간 요청을 처리할 수 없어요."),
    }
}

pub(crate) fn cleanup_project_space_connection_locked(guard: &mut HubInner, conn_id: &str) {
    guard.project_spaces.cleanup_connection(conn_id);
}

fn handle_join_locked(guard: &mut HubInner, conn_id: &str, payload: &Value, now_ms: u64) -> Value {
    let Some(obj) = require_strict_object(payload, &["subject", "clientInstanceId"]) else {
        return ack_err("forbidden", "프로젝트 공간에 참가할 수 없어요.");
    };
    let Some(project_id) = parse_subject(obj.get("subject")) else {
        return ack_err("forbidden", "프로젝트 공간에 참가할 수 없어요.");
    };
    let Some(client_instance_id) = obj
        .get("clientInstanceId")
        .and_then(Value::as_str)
        .filter(|s| {
            let len = utf16_len(s);
            len > 0 && len <= MAX_CLIENT_INSTANCE_ID_LEN && *s == s.trim()
        })
        .map(str::to_string)
    else {
        return ack_err("forbidden", "프로젝트 공간에 참가할 수 없어요.");
    };
    if guard.project_spaces.sessions.contains_key(conn_id) {
        return ack_err("forbidden", "프로젝트 공간에 참가할 수 없어요.");
    }
    let Some(user_id) = guard.connections.get(conn_id).map(|c| c.user_id.clone()) else {
        return ack_err("forbidden", "프로젝트 공간에 참가할 수 없어요.");
    };
    let Some(grant) = guard
        .project_spaces
        .current_grant(conn_id, &project_id, &user_id, now_ms)
    else {
        return ack_err("forbidden", "프로젝트 공간에 참가할 수 없어요.");
    };

    let room_key = grant.room_key();
    let document_key = grant.document_key();
    let claim_key = (room_key.clone(), client_instance_id.clone());
    if guard
        .project_spaces
        .identity_claims
        .get(&claim_key)
        .is_some_and(|existing| existing.user_id != user_id)
    {
        return ack_err("forbidden", "프로젝트 공간에 참가할 수 없어요.");
    }
    let claim = IdentityClaim {
        room_key: room_key.clone(),
        connection_id: conn_id.to_string(),
        client_instance_id,
        claim_id: random_uuid_v4(),
        user_id: user_id.clone(),
    };
    guard
        .project_spaces
        .identity_claims
        .insert(claim_key, claim.clone());
    guard
        .project_spaces
        .rooms
        .entry(room_key.clone())
        .or_default()
        .insert(conn_id.to_string());
    guard.project_spaces.sessions.insert(
        conn_id.to_string(),
        ProjectSpaceSession {
            project_id: project_id.clone(),
            acl_work_id: grant.acl_work_id,
            room_key,
            document_key,
            user_id,
            claim,
            authorized_at_ms: now_ms,
            session_expires_at_ms: grant.session_expires_at_ms,
            authorization_expires_at_ms: grant.authorization_expires_at_ms,
            chat_sent_at: VecDeque::new(),
        },
    );
    ack_ok(json!({ "joined": true, "projectId": project_id }))
}

fn handle_peer_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some((project_id, peer_payload)) = parse_peer_input(payload) else {
        return ack_err("forbidden", "프로젝트 공간 상태를 보낼 수 없어요.");
    };
    let Some(nsp) = guard.connections.get(conn_id).map(|c| c.nsp.clone()) else {
        return ack_err("forbidden", "프로젝트 공간 상태를 보낼 수 없어요.");
    };
    let Some(session) = guard.project_spaces.sessions.get(conn_id) else {
        return ack_err("forbidden", "프로젝트 공간 상태를 보낼 수 없어요.");
    };
    let cache_expires_at = session
        .authorized_at_ms
        .saturating_add(PROJECT_SPACE_ACCESS_CACHE_MS)
        .min(session.session_expires_at_ms)
        .min(session.authorization_expires_at_ms.unwrap_or(u64::MAX));
    let in_room = guard
        .project_spaces
        .rooms
        .get(&session.room_key)
        .is_some_and(|m| m.contains(conn_id));
    if session.project_id != project_id || now_ms >= cache_expires_at || !in_room {
        return ack_err("forbidden", "프로젝트 공간 상태를 보낼 수 없어요.");
    }
    let members: Vec<String> = guard
        .project_spaces
        .rooms
        .get(&session.room_key)
        .map(|m| m.iter().cloned().collect())
        .unwrap_or_default();
    let ev = SioPacket::event(
        &nsp,
        None,
        "studio:project-space:peer",
        vec![json!({
            "subject": { "kind": "project-space", "projectId": session.project_id },
            "senderConnectionId": conn_id,
            "payload": peer_payload,
        })],
    );
    RealtimeHub::queue_room_broadcast(guard, &session.room_key, &members, Some(conn_id), ev, outgoing);
    ack_ok(json!({ "accepted": true }))
}

fn handle_chat_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some(obj) = require_strict_object(payload, &["subject", "clientMessageId", "text"]) else {
        return ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.");
    };
    let (Some(project_id), Some(client_message_id), Some(text)) = (
        parse_subject(obj.get("subject")),
        parse_client_message_id(obj.get("clientMessageId")),
        parse_trimmed_text(obj.get("text"), MAX_CHAT_TEXT_LEN, false),
    ) else {
        return ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.");
    };
    let Some(nsp) = guard.connections.get(conn_id).map(|c| c.nsp.clone()) else {
        return ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.");
    };
    let rate_ok = guard
        .project_spaces
        .sessions
        .get_mut(conn_id)
        .is_some_and(|s| {
            sliding_window_allow(
                &mut s.chat_sent_at,
                PROJECT_SPACE_CHAT_WINDOW_LIMIT,
                PROJECT_SPACE_CHAT_WINDOW_MS,
                now_ms,
            )
        });
    if !rate_ok {
        return ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.");
    }
    let Some(session) = guard.project_spaces.sessions.get(conn_id).cloned() else {
        return ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.");
    };
    if session.project_id != project_id || !guard.project_spaces.owns_claim(&session.claim) {
        return ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.");
    }
    let Some(grant) = guard
        .project_spaces
        .current_grant(conn_id, &project_id, &session.user_id, now_ms)
    else {
        return ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.");
    };
    if !grant.can_comment
        || grant.acl_work_id != session.acl_work_id
        || grant.room_key() != session.room_key
    {
        return ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.");
    }

    let dedupe_key = serde_json::to_string(&[&session.user_id, &client_message_id])
        .unwrap_or_else(|_| format!("{}\0{}", session.user_id, client_message_id));
    if !guard.project_spaces.chats.contains_key(&session.document_key)
        && guard.project_spaces.chats.len() >= PROJECT_SPACE_MAX_ROOMS
    {
        return ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.");
    }
    let room = guard
        .project_spaces
        .chats
        .entry(session.document_key.clone())
        .or_default();
    if let Some(prev) = room.entries.iter().find(|e| e.dedupe_key == dedupe_key) {
        return if prev.text == text {
            ack_ok(prev.to_message_json())
        } else {
            ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.")
        };
    }
    if room.latest >= MAX_SAFE_INT {
        return ack_err("forbidden", "프로젝트 공간 채팅을 보낼 수 없어요.");
    }
    room.latest += 1;
    let entry = ChatEntry {
        dedupe_key,
        seq: room.latest,
        sender_connection_id: conn_id.to_string(),
        text,
        sent_at: format_iso8601_utc(now_ms),
    };
    let msg_json = entry.to_message_json();
    room.entries.push_back(entry);
    if room.entries.len() > PROJECT_SPACE_MAX_MESSAGES_PER_ROOM {
        room.entries.pop_front();
    }
    let members: Vec<String> = guard
        .project_spaces
        .rooms
        .get(&session.room_key)
        .map(|m| m.iter().cloned().collect())
        .unwrap_or_default();
    let ev = SioPacket::event(
        &nsp,
        None,
        "studio:project-space:chat",
        vec![json!({
            "subject": { "kind": "project-space", "projectId": session.project_id },
            "message": msg_json,
        })],
    );
    RealtimeHub::queue_room_broadcast(guard, &session.room_key, &members, Some(conn_id), ev, outgoing);
    ack_ok(msg_json)
}

fn handle_chat_replay_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
) -> Value {
    let Some(obj) = require_strict_object(payload, &["subject", "after"]) else {
        return ack_err("forbidden", "프로젝트 공간 채팅을 불러올 수 없어요.");
    };
    let (Some(project_id), Some(after)) = (
        parse_subject(obj.get("subject")),
        obj.get("after")
            .and_then(Value::as_u64)
            .filter(|&n| n <= MAX_SAFE_INT),
    ) else {
        return ack_err("forbidden", "프로젝트 공간 채팅을 불러올 수 없어요.");
    };
    let Some(session) = guard.project_spaces.sessions.get(conn_id).cloned() else {
        return ack_err("forbidden", "프로젝트 공간 채팅을 불러올 수 없어요.");
    };
    if session.project_id != project_id || !guard.project_spaces.owns_claim(&session.claim) {
        return ack_err("forbidden", "프로젝트 공간 채팅을 불러올 수 없어요.");
    }
    let Some(grant) = guard
        .project_spaces
        .current_grant(conn_id, &project_id, &session.user_id, now_ms)
    else {
        return ack_err("forbidden", "프로젝트 공간 채팅을 불러올 수 없어요.");
    };
    if grant.acl_work_id != session.acl_work_id || grant.room_key() != session.room_key {
        return ack_err("forbidden", "프로젝트 공간 채팅을 불러올 수 없어요.");
    }
    let Some(room) = guard.project_spaces.chats.get(&session.document_key) else {
        return ack_ok(json!({
            "messages": [],
            "latest": 0,
            "missingOlder": after > 0,
        }));
    };
    let earliest = room.entries.front().map(|e| e.seq).unwrap_or(1);
    let messages: Vec<Value> = room
        .entries
        .iter()
        .filter(|e| e.seq > after)
        .map(ChatEntry::to_message_json)
        .collect();
    ack_ok(json!({
        "messages": messages,
        "latest": room.latest,
        "missingOlder": after > room.latest || after.saturating_add(1) < earliest,
    }))
}

fn handle_leave_locked(guard: &mut HubInner, conn_id: &str) -> Value {
    guard.project_spaces.leave_session(conn_id);
    ack_ok(json!({ "left": true }))
}

pub(crate) fn parse_subject(value: Option<&Value>) -> Option<String> {
    let obj = require_strict_object(value?, &["kind", "projectId"])?;
    if obj.get("kind")?.as_str()? != "project-space" {
        return None;
    }
    let project_id = obj.get("projectId")?.as_str()?;
    let len = utf16_len(project_id);
    if len == 0
        || len > PROJECT_ID_MAX_LEN
        || project_id != project_id.trim()
        || project_id == "."
        || project_id == ".."
        || project_id.contains('\\')
        || project_id.chars().any(|c| {
            let cp = c as u32;
            cp < 32 || cp == 127
        })
    {
        return None;
    }
    Some(project_id.to_string())
}

fn parse_client_message_id(value: Option<&Value>) -> Option<String> {
    let s = value?.as_str()?;
    if s.is_empty()
        || s.len() > CLIENT_MESSAGE_ID_MAX_LEN
        || !s
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return None;
    }
    Some(s.to_string())
}

fn parse_peer_input(value: &Value) -> Option<(String, Value)> {
    let obj = require_strict_object(value, &["subject", "payload"])?;
    let project_id = parse_subject(obj.get("subject"))?;
    let payload_val = obj.get("payload")?;
    let payload_obj = payload_val.as_object()?;
    match payload_obj.get("kind")?.as_str()? {
        "presence" => {
            let p = require_strict_object(payload_val, &["kind", "state"])?;
            let state = p
                .get("state")?
                .as_str()
                .filter(|s| matches!(*s, "active" | "idle" | "away"))?;
            Some((project_id, json!({ "kind": "presence", "state": state })))
        }
        "cursor" => {
            let p = require_strict_object(payload_val, &["kind", "x", "y"])?;
            let x = p.get("x")?.as_f64()?;
            let y = p.get("y")?.as_f64()?;
            if !x.is_finite()
                || !y.is_finite()
                || !(-CURSOR_COORD_MAGNITUDE..=CURSOR_COORD_MAGNITUDE).contains(&x)
                || !(-CURSOR_COORD_MAGNITUDE..=CURSOR_COORD_MAGNITUDE).contains(&y)
            {
                return None;
            }
            Some((project_id, json!({ "kind": "cursor", "x": x, "y": y })))
        }
        _ => None,
    }
}

pub fn project_space_room_key(project_id: &str) -> String {
    let scope = serde_json::to_string(&[project_id]).unwrap_or_else(|_| format!("[\"{project_id}\"]"));
    format!("studio-project-space:v1:{scope}")
}

pub fn project_space_document_key(project_id: &str) -> String {
    let scope = serde_json::to_string(&[project_id]).unwrap_or_else(|_| format!("[\"{project_id}\"]"));
    format!("studio-project-space-document:v1:{scope}")
}

impl RealtimeHub {
    /// 신뢰된 서버 인증/PG17 ACL 리더가 발급한 `project-space` 승인서를 연결에 등록한다.
    pub fn authorize_project_space_connection(&self, grant: ProjectSpaceGrant) -> bool {
        let Ok(mut guard) = self.inner.lock() else {
            return false;
        };
        if !guard
            .connections
            .get(&grant.connection_id)
            .is_some_and(|c| c.user_id == grant.user_id)
        {
            return false;
        }
        guard.project_spaces.grant(grant);
        true
    }

    pub fn revoke_project_space_grant(&self, conn_id: &str, project_id: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.project_spaces.revoke_grant(conn_id, project_id);
        }
    }
}
