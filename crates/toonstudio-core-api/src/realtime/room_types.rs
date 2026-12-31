#![forbid(unsafe_code)]
//! 실시간 작업실 소켓 이벤트 공용 타입 · 권한 · 엄격 문자열 검증 · 사용자별 속도 제한 원장.

use serde_json::{json, Map, Value};
use std::collections::{HashMap, VecDeque};

use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::realtime::hub::{HubInner, RealtimeHub};

pub const STUDIO_LIVE_RATE_LIMIT_IDENTITY_CAPACITY: usize = 4_096;
pub const STUDIO_LIVE_RATE_LIMIT_PRUNE_INTERVAL_MS: u64 = 30_000;
pub const STUDIO_LIVE_CHAT_TEXT_MAX_LENGTH: usize = 500;
pub const STUDIO_LIVE_VOICE_MAX_PARTICIPANTS: usize = 6;
pub const MAX_WORK_ID_LEN: usize = 160;
pub const MAX_CLIENT_INSTANCE_ID_LEN: usize = 80;
pub const MAX_CONNECTION_ID_LEN: usize = 128;
pub const MAX_SCREEN_SHARE_ID_LEN: usize = 160;
pub const MAX_SCREEN_SHARE_LABEL_LEN: usize = 80;
pub const MAX_VOICE_CALL_ID_LEN: usize = 160;
pub const MAX_CHAT_MESSAGE_ID_LEN: usize = 160;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ParticipantRole {
    Owner,
    Admin,
    Editor,
    Commenter,
    Viewer,
}

impl ParticipantRole {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Admin => "admin",
            Self::Editor => "editor",
            Self::Commenter => "commenter",
            Self::Viewer => "viewer",
        }
    }

    pub const fn is_viewer(self) -> bool {
        matches!(self, Self::Viewer)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ParticipantCapabilities {
    pub view: bool,
    pub comment: bool,
    pub edit: bool,
    pub manage_members: bool,
}

impl ParticipantCapabilities {
    /// 서버 검증 이전 소켓은 최소 권한(`viewer`)으로 fail-closed 초기화한다.
    pub const fn view_only() -> Self {
        Self {
            view: true,
            comment: false,
            edit: false,
            manage_members: false,
        }
    }

    pub fn to_json(self) -> Value {
        json!({
            "view": true,
            "comment": self.comment,
            "edit": self.edit,
            "manageMembers": self.manage_members,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ActiveScreenShare {
    pub work_id: String,
    pub connection_id: String,
    pub share_id: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VoiceMembership {
    pub work_id: String,
    pub connection_id: String,
    pub call_id: String,
    pub muted: bool,
}

impl VoiceMembership {
    pub fn to_public_json(&self) -> Value {
        json!({
            "connectionId": self.connection_id,
            "callId": self.call_id,
            "muted": self.muted,
        })
    }
}

#[derive(Debug, Clone)]
pub struct RoomConnectionMeta {
    pub client_instance_id: Option<String>,
    pub role: ParticipantRole,
    pub capabilities: ParticipantCapabilities,
    pub state: String,
    pub page_id: Option<String>,
    pub tool: Option<String>,
    pub sharing_screen: bool,
    pub joined_at: Option<String>,
    pub updated_at: String,
    pub active_screen_share: Option<ActiveScreenShare>,
    pub voice_member: Option<VoiceMembership>,
}

impl RoomConnectionMeta {
    pub fn new(_connection_id: &str) -> Self {
        let now = format_iso8601_utc(unix_timestamp_ms());
        Self {
            client_instance_id: None,
            role: ParticipantRole::Viewer,
            capabilities: ParticipantCapabilities::view_only(),
            state: "active".to_string(),
            page_id: None,
            tool: None,
            sharing_screen: false,
            joined_at: None,
            updated_at: now,
            active_screen_share: None,
            voice_member: None,
        }
    }

    pub fn public_participant_json(&self, connection_id: &str, display_name: &str) -> Value {
        let fallback_instance: String = connection_id
            .chars()
            .take(MAX_CLIENT_INSTANCE_ID_LEN)
            .collect();
        json!({
            "connectionId": connection_id,
            "clientInstanceId": self.client_instance_id.as_deref().unwrap_or(&fallback_instance),
            "name": display_name,
            "role": self.role.as_str(),
            "capabilities": self.capabilities.to_json(),
            "state": self.state,
            "pageId": self.page_id,
            "tool": self.tool,
            "sharingScreen": self.sharing_screen,
            "joinedAt": self.joined_at.as_deref().unwrap_or(&self.updated_at),
            "updatedAt": self.updated_at,
        })
    }
}

/// Canonical browser join payload, built only from the admitted room and real lock ledger.
pub(crate) fn canonical_join_data(
    guard: &HubInner,
    conn_id: &str,
    peer_ids: &[String],
    work_id: &str,
    locks: &Value,
    lock_snapshot_rev: &str,
    crdt_wire_epoch: &str,
) -> Option<Value> {
    use crate::realtime::crdt_protocol::STUDIO_CRDT_SUPPORTED_WIRE_FORMATS;
    use crate::realtime::lock_leases::{
        STUDIO_LIVE_LOCK_PROTOCOL_VERSION, STUDIO_LIVE_LOCK_REVISION_VERSION,
    };
    let connection = guard.connections.get(conn_id)?;
    let self_participant = connection.meta.public_participant_json(conn_id, &connection.display_name);
    let participants: Vec<Value> = peer_ids.iter()
        .filter_map(|id| guard.connections.get(id))
        .map(|c| c.meta.public_participant_json(&c.connection_id, &c.display_name))
        .collect();
    let voice_members: Vec<Value> = peer_ids.iter()
        .filter_map(|id| guard.connections.get(id)?.meta.voice_member.as_ref())
        .filter(|member| member.work_id == work_id)
        .map(VoiceMembership::to_public_json)
        .collect();
    let screen_shares: Vec<Value> = peer_ids.iter()
        .filter_map(|id| guard.connections.get(id)?.meta.active_screen_share.as_ref())
        .filter(|share| share.work_id == work_id)
        .map(|share| json!({
            "connectionId": share.connection_id, "shareId": share.share_id, "label": share.label,
        }))
        .collect();
    Some(json!({
        "self": self_participant, "participants": participants, "locks": locks,
        "voiceMembers": voice_members, "screenShares": screen_shares,
        "lockProtocolVersion": STUDIO_LIVE_LOCK_PROTOCOL_VERSION,
        "lockRevisionVersion": STUDIO_LIVE_LOCK_REVISION_VERSION,
        "lockSnapshotRevision": lock_snapshot_rev,
        "crdtWireFormats": STUDIO_CRDT_SUPPORTED_WIRE_FORMATS,
        "crdtWireSelectionEpoch": crdt_wire_epoch,
    }))
}

#[derive(Debug, Clone, Copy)]
struct RateLimitBucket {
    count: usize,
    resets_at_ms: u64,
}

/// NestJS `consumeRateLimit`와 동일한 사용자(`userId`) 단위 고정 윈도우 속도 제한 원장.
/// 소켓 재연결 시에도 버킷이 유지되어 재접속으로 예산을 초기화할 수 없다.
#[derive(Debug, Default)]
pub struct RateLimitLedger {
    buckets: HashMap<String, HashMap<&'static str, RateLimitBucket>>,
    last_prune_ms: Option<u64>,
}

impl RateLimitLedger {
    pub fn consume(
        &mut self,
        identity: &str,
        action: &'static str,
        maximum: usize,
        window_ms: u64,
        now_ms: u64,
    ) -> bool {
        if identity.trim().is_empty() {
            return true;
        }
        self.prune(now_ms);
        if !self.buckets.contains_key(identity)
            && self.buckets.len() >= STUDIO_LIVE_RATE_LIMIT_IDENTITY_CAPACITY
        {
            return false;
        }
        let per_user = self.buckets.entry(identity.to_string()).or_default();
        match per_user.get_mut(action) {
            Some(bucket) if bucket.resets_at_ms > now_ms => {
                if bucket.count >= maximum {
                    return false;
                }
                bucket.count += 1;
                true
            }
            _ => {
                per_user.insert(
                    action,
                    RateLimitBucket {
                        count: 1,
                        resets_at_ms: now_ms.saturating_add(window_ms),
                    },
                );
                true
            }
        }
    }

    fn prune(&mut self, now_ms: u64) {
        if self
            .last_prune_ms
            .is_some_and(|last| now_ms.saturating_sub(last) < STUDIO_LIVE_RATE_LIMIT_PRUNE_INTERVAL_MS)
        {
            return;
        }
        self.last_prune_ms = Some(now_ms);
        self.buckets.retain(|_, actions| {
            actions.retain(|_, bucket| bucket.resets_at_ms > now_ms);
            !actions.is_empty()
        });
    }
}

pub fn ack_ok(data: Value) -> Value {
    json!({ "ok": true, "data": data })
}

/// NestJS `studioLiveFailure` 및 웹 클라이언트 `parseFailure`(`studio-live-socket-wire.ts`) 계약 일치.
pub fn ack_err(code: &'static str, message: &'static str) -> Value {
    json!({ "ok": false, "code": code, "message": message })
}

pub fn utf16_len(value: &str) -> usize {
    value.encode_utf16().count()
}

pub fn has_control_char(value: &str) -> bool {
    value.chars().any(|ch| {
        let cp = ch as u32;
        cp <= 0x1f || (0x7f..=0x9f).contains(&cp)
    })
}

/// `studio:crdt:sync:binary:v1`처럼 다중 바이너리 첨부가 필요한 ACK와 일반 JSON ACK를 함께 표현한다.
#[derive(Debug, Clone)]
pub(crate) enum SioHandlerAck {
    Json(Value),
    Binary {
        attachments: usize,
        payload: Value,
        binaries: Vec<Vec<u8>>,
    },
}

/// Zod `z.uuid()` 및 웹 `UUID_PATTERN`과 동일한 RFC 4122/9562 UUID(버전 1~8, 변형 8/9/a/b) 검사.
pub fn is_valid_rfc_uuid(value: &str) -> bool {
    let bytes = value.as_bytes();
    if bytes.len() != 36 {
        return false;
    }
    for (idx, &byte) in bytes.iter().enumerate() {
        match idx {
            8 | 13 | 18 | 23 => {
                if byte != b'-' {
                    return false;
                }
            }
            14 => {
                if !(b'1'..=b'8').contains(&byte) {
                    return false;
                }
            }
            19 => {
                if !matches!(byte, b'8' | b'9' | b'a' | b'b' | b'A' | b'B') {
                    return false;
                }
            }
            _ => {
                if !byte.is_ascii_hexdigit() {
                    return false;
                }
            }
        }
    }
    true
}

pub fn require_strict_object<'a>(value: &'a Value, allowed_keys: &[&str]) -> Option<&'a Map<String, Value>> {
    let obj = value.as_object()?;
    if obj.keys().any(|k| !allowed_keys.contains(&k.as_str())) {
        return None;
    }
    Some(obj)
}

pub fn parse_bounded_identifier(value: Option<&Value>, max_len: usize) -> Option<String> {
    let s = value?.as_str()?;
    let len = utf16_len(s);
    if len == 0 || len > max_len || s != s.trim() || has_control_char(s) {
        return None;
    }
    Some(s.to_string())
}

pub fn parse_trimmed_text(
    value: Option<&Value>,
    max_len: usize,
    forbid_control_chars: bool,
) -> Option<String> {
    let trimmed = value?.as_str()?.trim();
    let len = utf16_len(trimmed);
    if len == 0 || len > max_len {
        return None;
    }
    if forbid_control_chars && has_control_char(trimmed) {
        return None;
    }
    Some(trimmed.to_string())
}

pub fn parse_strict_bool(value: Option<&Value>) -> Option<bool> {
    value?.as_bool()
}

pub fn sliding_window_allow(history: &mut VecDeque<u64>, limit: usize, window_ms: u64, now_ms: u64) -> bool {
    history.retain(|&ts| now_ms.saturating_sub(ts) < window_ms);
    if history.len() >= limit {
        return false;
    }
    history.push_back(now_ms);
    true
}

impl RealtimeHub {
    /// 음성 대화(`STUDIO_LIVE_VOICE_ENABLED === "true"`) 정책 플래그를 명시해 허브를 생성한다.
    pub fn with_voice_enabled(voice_enabled: bool) -> Self {
        let hub = Self::new();
        if let Ok(mut guard) = hub.inner.lock() {
            guard.voice_enabled = voice_enabled;
        }
        hub
    }

    pub fn set_voice_enabled(&self, voice_enabled: bool) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.voice_enabled = voice_enabled;
        }
    }

    /// 신뢰된 서버 세션/ACL 검증 계층이 연결의 역할과 권한을 주입하는 단일 경계.
    /// 클라이언트 패킷에서는 절대 호출하지 않는다.
    pub fn set_connection_participant_auth(
        &self,
        conn_id: &str,
        role: ParticipantRole,
        capabilities: ParticipantCapabilities,
    ) -> bool {
        let Ok(mut guard) = self.inner.lock() else {
            return false;
        };
        let Some(conn) = guard.connections.get_mut(conn_id) else {
            return false;
        };
        conn.meta.role = role;
        conn.meta.capabilities = capabilities;
        true
    }

    pub(crate) fn update_connection_join_meta(
        guard: &mut HubInner,
        conn_id: &str,
        payload: &Value,
        newly_joined: bool,
    ) {
        let Some(conn) = guard.connections.get_mut(conn_id) else {
            return;
        };
        let now_iso = format_iso8601_utc(unix_timestamp_ms());
        if newly_joined || conn.meta.joined_at.is_none() {
            conn.meta.joined_at = Some(now_iso.clone());
        }
        conn.meta.updated_at = now_iso;
        if payload.get("clientInstanceId").is_some() {
            conn.meta.client_instance_id =
                parse_bounded_identifier(payload.get("clientInstanceId"), MAX_CLIENT_INSTANCE_ID_LEN);
        }
    }
}
