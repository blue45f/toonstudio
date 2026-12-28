#![forbid(unsafe_code)]
//! 단일 인스턴스 `RealtimeHub` 실시간 음향 바인딩 검증·티켓 인증·단일 대상 무효화 힌트.

use bytes::Bytes;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::aes_gcm::{verify_session_token, VerifiedSession};
use crate::crypto::{base64url_decode, constant_time_eq, hmac_sha256, parse_iso8601_ms};
use crate::realtime::sio::packet::SioPacket;
use crate::realtime::sio::sink::OutboundFrame;
use crate::realtime::ws::frame::{encode_server_frame, OpCode};

pub const STUDIO_ACOUSTIC_CONVERSATION_EVENT: &str = "studio:acoustic:invalidate";
const STUDIO_LIVE_JWT_ISSUER: &str = "toonstudio";
const STUDIO_LIVE_JWT_AUDIENCE: &str = "toonstudio-studio-live";
const STUDIO_LIVE_AUTH_TICKET_MAX_TTL_SECS: u64 = 60;
const MAX_TICKET_LEN: usize = 4_096;
const MAX_SUB_CHARS: usize = 512;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AcousticBindingLookup {
    Found(AcousticCoreBinding),
    NotFound,
    ClusterUnavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcousticCoreBinding {
    pub connection_id: String,
    pub client_instance_id: String,
    pub joined_at: String,
}

#[derive(Deserialize)]
struct TicketHeader {
    alg: String,
    typ: String,
}

#[derive(Deserialize)]
struct TicketClaims {
    iss: String,
    aud: String,
    sub: String,
    sv: u64,
    iat: u64,
    exp: u64,
    sexp: u64,
    jti: String,
}

#[inline]
fn has_control_chars(raw: &str) -> bool {
    raw.chars().any(|c| {
        let cp = u32::from(c);
        cp < 0x20 || (0x7f..=0x9f).contains(&cp)
    })
}

fn is_uuid_v4(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b[8] == b'-'
        && b[13] == b'-'
        && b[18] == b'-'
        && b[23] == b'-'
        && b[14] == b'4'
        && matches!(b[19], b'8' | b'9' | b'a' | b'b' | b'A' | b'B')
        && b.iter()
            .enumerate()
            .all(|(i, &ch)| matches!(i, 8 | 13 | 18 | 23) || ch.is_ascii_hexdigit())
}

fn is_uuid_any(raw: &str) -> bool {
    let b = raw.as_bytes();
    b.len() == 36
        && b[8] == b'-'
        && b[13] == b'-'
        && b[18] == b'-'
        && b[23] == b'-'
        && b.iter()
            .enumerate()
            .all(|(i, &ch)| matches!(i, 8 | 13 | 18 | 23) || ch.is_ascii_hexdigit())
}

/// `studio-live-auth-ticket` HS256 JWT(`aud=toonstudio-studio-live`) 검증.
/// (`apps/api/src/server/session.ts:verifyStudioLiveAdmissionTicket` 계약 일치.)
pub fn verify_studio_live_admission_ticket(
    token: &str,
    secret: &str,
    now_ms: u64,
) -> Option<VerifiedSession> {
    if token.is_empty() || token.len() > MAX_TICKET_LEN || secret.is_empty() {
        return None;
    }
    let (hdr_b64, rest) = token.split_once('.')?;
    let (body_b64, sig_b64) = rest.split_once('.')?;
    if sig_b64.contains('.') || hdr_b64.is_empty() || body_b64.is_empty() || sig_b64.is_empty() {
        return None;
    }
    let signing_input = token.as_bytes().get(..hdr_b64.len() + 1 + body_b64.len())?;
    let expected = crate::crypto::base64url_encode(&hmac_sha256(secret.as_bytes(), signing_input));
    if !constant_time_eq(sig_b64.as_bytes(), expected.as_bytes()) {
        return None;
    }
    let hdr_bytes = base64url_decode(hdr_b64)?;
    let hdr: TicketHeader = serde_json::from_slice(&hdr_bytes).ok()?;
    if hdr.alg != "HS256" || hdr.typ != "JWT" {
        return None;
    }
    let body_bytes = base64url_decode(body_b64)?;
    let claims: TicketClaims = serde_json::from_slice(&body_bytes).ok()?;
    let now_s = now_ms / 1_000;
    if claims.iss != STUDIO_LIVE_JWT_ISSUER
        || claims.aud != STUDIO_LIVE_JWT_AUDIENCE
        || claims.sub.is_empty()
        || claims.sub.chars().count() > MAX_SUB_CHARS
        || has_control_chars(&claims.sub)
        || claims.sv < 1
        || !is_uuid_v4(&claims.jti)
        || claims.iat > now_s.saturating_add(5)
        || claims.exp <= now_s
        || claims.sexp <= now_s
        || claims.sexp < claims.exp
        || claims.exp.saturating_sub(claims.iat) > STUDIO_LIVE_AUTH_TICKET_MAX_TTL_SECS
    {
        return None;
    }
    let expires_at_ms = claims.sexp.checked_mul(1_000)?;
    Some(VerifiedSession {
        user_id: claims.sub,
        session_version: claims.sv,
        expires_at_ms,
    })
}

/// Socket.IO `CONNECT` 페이로드에서 검증된 세션 정보를 추출한다.
/// - `auth.sessionToken`이 명시된 경우 반드시 서명 검증에 성공해야 하며, 실패 시 쿠키나 평문 필드로 폴백하지 않는다.
/// - `auth.sessionToken`이 없으면 HTTP/WS 업그레이드 단계에서 검증된 쿠키 세션만 사용한다.
/// - 클라이언트가 보낸 평문 `sessionVersion`은 어떤 경우에도 신뢰하지 않는다.
pub(super) fn resolve_connect_verified_session(
    connect_data: Option<&Value>,
    cookie_session: Option<&VerifiedSession>,
    auth_secret: Option<&str>,
    now_ms: u64,
) -> Option<VerifiedSession> {
    let explicit_token = connect_data.and_then(|d| d.get("sessionToken"));
    if let Some(tok_val) = explicit_token {
        let token = tok_val.as_str()?.trim();
        let secret = auth_secret?;
        return verify_studio_live_admission_ticket(token, secret, now_ms)
            .or_else(|| verify_session_token(token, secret, now_ms));
    }
    cookie_session
        .filter(|s| s.expires_at_ms > now_ms && s.session_version >= 1 && !s.user_id.is_empty())
        .cloned()
}

pub(super) fn validate_invalidation_payload(payload: &Value) -> Option<Value> {
    let obj = payload.as_object()?;
    if obj.len() != 4 || obj.get("version").and_then(Value::as_u64) != Some(1) {
        return None;
    }
    let work_id = obj
        .get("workId")
        .and_then(Value::as_str)
        .filter(|s| {
            !s.is_empty() && s == &s.trim() && s.chars().count() <= 160 && !has_control_chars(s)
        })?;
    let conv_id = obj
        .get("conversationId")
        .and_then(Value::as_str)
        .filter(|s| is_uuid_any(s))?;
    let self_epoch = obj
        .get("selfSessionEpoch")
        .and_then(Value::as_str)
        .filter(|s| is_uuid_any(s))?;
    Some(json!({
        "version": 1,
        "workId": work_id,
        "conversationId": conv_id,
        "selfSessionEpoch": self_epoch,
    }))
}

pub(super) fn build_invalidation_frame(nsp: &str, payload: &Value) -> Option<OutboundFrame> {
    let clean = validate_invalidation_payload(payload)?;
    let pkt = SioPacket::event(
        nsp,
        None,
        STUDIO_ACOUSTIC_CONVERSATION_EVENT,
        vec![clean],
    );
    let wire: std::sync::Arc<str> = std::sync::Arc::from(format!("4{}", pkt.encode()));
    let ws_wire = Bytes::from(encode_server_frame(OpCode::Text, wire.as_bytes()));
    Some(OutboundFrame::PreencodedText {
        ws_wire,
        sio_text: wire,
    })
}

pub(super) fn is_valid_binding_timestamp(raw: &str) -> bool {
    parse_iso8601_ms(raw).is_some()
}

impl super::server::RealtimeHub {
    /// Socket.IO `CONNECT`의 `auth.sessionToken` 서명 검증용 비밀키를 설정한다.
    pub fn set_auth_session_secret(&self, secret: &str) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.auth_session_secret = if secret.is_empty() {
                None
            } else {
                Some(std::sync::Arc::from(secret))
            };
        }
    }

    /// 로컬 또는 다중 인스턴스 pub/sub RPC로 소켓 음향 바인딩을 검증하고, 미연결·타임아웃을 `ClusterUnavailable`로 구분한다.
    pub fn lookup_acoustic_binding(
        &self,
        work_id: &str,
        user_id: &str,
        session_version: i64,
        connection_id: &str,
        client_instance_id: &str,
    ) -> AcousticBindingLookup {
        if let Some(binding) = self.verify_acoustic_binding_local(
            work_id,
            user_id,
            session_version,
            connection_id,
            client_instance_id,
        ) {
            return AcousticBindingLookup::Found(binding);
        }
        let pubsub = self.inner.lock().ok().and_then(|g| g.pg_pubsub.clone());
        let Some(ps) = pubsub else {
            return AcousticBindingLookup::NotFound;
        };
        match ps.query_remote_acoustic_binding(
            work_id,
            user_id,
            session_version,
            connection_id,
            client_instance_id,
        ) {
            Ok(Some(binding)) => AcousticBindingLookup::Found(binding),
            Ok(None) | Err(_) => AcousticBindingLookup::ClusterUnavailable,
        }
    }

    /// 단일 인스턴스 `RealtimeHub`에 실제 연결·입장한 소켓의 음향 바인딩을 검증한다.
    /// `session_version`·`user_id`는 서명 검증된 세션에서 추출된 값만 일치 처리하며 락을 DB 호출까지 보유하지 않는다.
    pub fn verify_acoustic_binding(
        &self,
        work_id: &str,
        user_id: &str,
        session_version: i64,
        connection_id: &str,
        client_instance_id: &str,
    ) -> Option<AcousticCoreBinding> {
        match self.lookup_acoustic_binding(
            work_id,
            user_id,
            session_version,
            connection_id,
            client_instance_id,
        ) {
            AcousticBindingLookup::Found(binding) => Some(binding),
            AcousticBindingLookup::NotFound | AcousticBindingLookup::ClusterUnavailable => None,
        }
    }

    pub(crate) fn verify_acoustic_binding_local(
        &self,
        work_id: &str,
        user_id: &str,
        session_version: i64,
        connection_id: &str,
        client_instance_id: &str,
    ) -> Option<AcousticCoreBinding> {
        if work_id.trim().is_empty()
            || user_id.trim().is_empty()
            || session_version <= 0
            || connection_id.trim().is_empty()
            || client_instance_id.trim().is_empty()
        {
            return None;
        }
        let now_ms = crate::crypto::unix_timestamp_ms();
        let room_key = crate::realtime::signal::relay::room_key_for_work(work_id);
        let guard = self.inner.lock().ok()?;
        let conn = guard.connections.get(connection_id)?;
        let room_member = guard
            .rooms
            .get(&room_key)
            .is_some_and(|r| r.members.contains(connection_id));
        if !room_member
            || !conn.rooms.contains(&room_key)
            || conn.user_id != user_id
            || conn.session_version != Some(session_version)
            || conn.session_expires_at_ms.is_some_and(|exp| exp <= now_ms)
            || conn.meta.client_instance_id.as_deref() != Some(client_instance_id)
        {
            return None;
        }
        let joined_at = conn
            .meta
            .joined_at
            .as_deref()
            .filter(|ts| is_valid_binding_timestamp(ts))?;
        Some(AcousticCoreBinding {
            connection_id: conn.connection_id.clone(),
            client_instance_id: client_instance_id.to_string(),
            joined_at: joined_at.to_string(),
        })
    }

    /// 단일 대상 소켓에만 음향 대화 무효화 힌트를 전송한다(방 브로드캐스트 금지).
    /// 로컬에 없으면 연결된 PostgreSQL pub/sub 어댑터로 단일 대상 RPC를 전달한다.
    pub fn notify_acoustic_conversation_invalidation(
        &self,
        connection_id: &str,
        payload: &Value,
    ) -> bool {
        if connection_id.trim().is_empty() {
            return false;
        }
        let Some(clean_payload) = validate_invalidation_payload(payload) else {
            return false;
        };
        let (target, pubsub) = {
            let Ok(guard) = self.inner.lock() else {
                return false;
            };
            let local = guard.connections.get(connection_id).and_then(|conn| {
                build_invalidation_frame(&conn.nsp, &clean_payload)
                    .map(|frame| (conn.sink.clone(), frame))
            });
            (local, guard.pg_pubsub.clone())
        };
        if let Some((sink, frame)) = target {
            return sink.send_frames(&[frame]);
        }
        if let Some(ps) = pubsub {
            let env = crate::realtime::pg_pubsub_wire::ClusterEnvelope::acoustic_invalidate(
                "/studio-live",
                ps.node_id(),
                crate::realtime::pg_pubsub_wire::AcousticInvalidatePayload {
                    target_conn_id: connection_id.to_string(),
                    payload: clean_payload,
                },
            );
            return ps.enqueue_publish(env);
        }
        false
    }

    pub(crate) fn deliver_remote_acoustic_invalidation(
        &self,
        nsp: &str,
        connection_id: &str,
        payload: &Value,
    ) -> bool {
        if connection_id.trim().is_empty() {
            return false;
        }
        let target = {
            let Ok(guard) = self.inner.lock() else {
                return false;
            };
            let Some(conn) = guard.connections.get(connection_id) else {
                return false;
            };
            if conn.nsp != nsp {
                return false;
            }
            build_invalidation_frame(&conn.nsp, payload).map(|frame| (conn.sink.clone(), frame))
        };
        match target {
            Some((sink, frame)) => sink.send_frames(&[frame]),
            None => false,
        }
    }

    pub fn open_eio_session(&self, eio_sid: &str, sink: crate::realtime::sio::sink::ClientSink) {
        self.open_eio_session_with_auth(eio_sid, sink, None);
    }

    pub fn open_eio_session_with_auth(
        &self,
        eio_sid: &str,
        sink: crate::realtime::sio::sink::ClientSink,
        verified_session: Option<VerifiedSession>,
    ) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.eio_sessions.insert(
                eio_sid.to_string(),
                super::server::EioSessionState {
                    sink,
                    verified_session,
                    nsp_connections: std::collections::BTreeMap::new(),
                },
            );
        }
    }
}
