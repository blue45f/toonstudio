#![forbid(unsafe_code)]
//! PostgreSQL `LISTEN`/`NOTIFY` 채널·엔벨로프 인코딩/디코딩·리스너 수명주기 상태 기계.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::realtime::sio::acoustic_binding::AcousticCoreBinding;
use crate::realtime::ws::handshake::{base64_std_decode, base64_std_encode};

pub const STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE: &str = "socket_io_attachments";
pub const STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX: &str = "toonspectrum:studio-live:v1";
pub const STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL: &str = "toonspectrum_studio_live_preflight_v1";
pub const STUDIO_LIVE_REQUIRED_NAMESPACES: [&str; 2] = ["/", "/studio-live"];

pub const POSTGRES_CHANNEL_IDENTIFIER_MAX_BYTES: usize = 63;
pub const STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES: usize = 8_000;
pub const STUDIO_LIVE_POSTGRES_CLEANUP_INTERVAL_MS: u64 = 30_000;
pub const STUDIO_LIVE_POSTGRES_QUERY_TIMEOUT_MS: u64 = 5_000;
pub const STUDIO_LIVE_POSTGRES_RECONNECT_DELAY_MS: u64 = 1_000;
pub const STUDIO_LIVE_POSTGRES_LISTENER_RECONNECT_GRACE_MS: u64 = 20_000;
pub const STUDIO_LIVE_POSTGRES_ERROR_MESSAGE_MAX_LENGTH: usize = 512;

pub const ENVELOPE_TYPE_ROOM_BROADCAST: u8 = 1;
pub const ENVELOPE_TYPE_ACOUSTIC_INVALIDATE: u8 = 2;
pub const ENVELOPE_TYPE_ACOUSTIC_BIND_QUERY: u8 = 3;
pub const ENVELOPE_TYPE_ACOUSTIC_BIND_REPLY: u8 = 4;
pub const ENVELOPE_TYPE_ROOM_MEMBER_QUERY: u8 = 5;
pub const ENVELOPE_TYPE_ROOM_MEMBER_REPLY: u8 = 6;

pub(crate) const PREFLIGHT_CATALOG_SQL: &str = r#"SELECT
  to_regclass($1)::text AS "attachmentTable",
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_constraint AS constraint_record
    WHERE constraint_record.conrelid = to_regclass($1)
      AND constraint_record.contype = 'p'
      AND cardinality(constraint_record.conkey) = 1
      AND (
        SELECT attribute.attname
        FROM pg_catalog.pg_attribute AS attribute
        WHERE attribute.attrelid = constraint_record.conrelid
          AND attribute.attnum = constraint_record.conkey[1]
      ) = 'id'
  ) AS "hasPrimaryKey",
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_index AS index_record
    JOIN pg_catalog.pg_attribute AS attribute
      ON attribute.attrelid = index_record.indrelid
     AND attribute.attnum = ANY(index_record.indkey::smallint[])
    WHERE index_record.indrelid = to_regclass($1)
      AND index_record.indisvalid
      AND attribute.attname = 'created_at'
  ) AS "hasCreatedAtIndex",
  (
    SELECT pg_catalog.pg_get_expr(default_record.adbin, default_record.adrelid)
    FROM pg_catalog.pg_attribute AS attribute
    JOIN pg_catalog.pg_attrdef AS default_record
      ON default_record.adrelid = attribute.attrelid
     AND default_record.adnum = attribute.attnum
    WHERE attribute.attrelid = to_regclass($1)
      AND attribute.attname = 'created_at'
  ) AS "createdAtDefault""#;

pub(crate) const INSERT_ATTACHMENT_SQL: &str =
    r#"INSERT INTO "socket_io_attachments" ("payload") VALUES ($1) RETURNING "id""#;
pub(crate) const SELECT_ATTACHMENT_SQL: &str =
    r#"SELECT "payload" FROM "socket_io_attachments" WHERE "id" = $1"#;
pub(crate) const PREFLIGHT_SELECT_ATTACHMENT_SQL: &str = r#"SELECT "payload", ("created_at" IS NOT NULL) AS "hasCreatedAt", pg_catalog.pg_typeof("id")::text AS "idType", pg_catalog.pg_typeof("created_at")::text AS "createdAtType", pg_catalog.pg_typeof("payload")::text AS "payloadType" FROM "socket_io_attachments" WHERE "id" = $1"#;
pub(crate) const DELETE_ATTACHMENT_BY_ID_SQL: &str =
    r#"DELETE FROM "socket_io_attachments" WHERE "id" = $1"#;
pub(crate) const CLEANUP_ATTACHMENTS_SQL: &str = r#"DELETE FROM "socket_io_attachments" WHERE "created_at" < now() - ($1::bigint * interval '1 millisecond')"#;
pub(crate) const PG_NOTIFY_SQL: &str = "SELECT pg_catalog.pg_notify($1, $2)";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ListenerLifecycleStatus {
    Active,
    Reconnecting,
    Stale,
    Closed,
}

impl ListenerLifecycleStatus {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Reconnecting => "reconnecting",
            Self::Stale => "stale",
            Self::Closed => "closed",
        }
    }
}

/// 리스너 재연결 유예(`20s`) 상태 기계. 재시도 실패가 유예 기준 시각을 밀어내지 못하게 고정한다.
#[derive(Debug, Clone)]
pub struct ListenerStatusTracker {
    grace_ms: u64,
    closed: bool,
    active: bool,
    unavailable_since_ms: Option<u64>,
}

impl ListenerStatusTracker {
    pub fn new(grace_ms: u64) -> Result<Self, String> {
        if !(1..=60_000).contains(&grace_ms) {
            return Err(
                "Studio live PostgreSQL listener reconnect grace must be between 1 and 60000 ms"
                    .into(),
            );
        }
        Ok(Self {
            grace_ms,
            closed: false,
            active: false,
            unavailable_since_ms: None,
        })
    }

    pub fn mark_active(&mut self) {
        if !self.closed {
            self.active = true;
            self.unavailable_since_ms = None;
        }
    }

    pub fn mark_disconnected(&mut self, now_ms: u64) {
        if self.closed {
            return;
        }
        if self.active {
            self.active = false;
            self.unavailable_since_ms = Some(now_ms);
        }
    }

    /// 수신 큐 초과로 NOTIFY가 유실됐음을 즉시 `Stale`로 표시해 정상(`Active`) 오인을 막는다.
    pub fn mark_overflow(&mut self) {
        if self.closed {
            return;
        }
        self.active = false;
        self.unavailable_since_ms = None;
    }

    pub fn mark_closed(&mut self) {
        self.closed = true;
        self.active = false;
    }

    pub fn status(&self, now_ms: u64) -> ListenerLifecycleStatus {
        if self.closed {
            return ListenerLifecycleStatus::Closed;
        }
        if self.active {
            return ListenerLifecycleStatus::Active;
        }
        let Some(since) = self.unavailable_since_ms else {
            return ListenerLifecycleStatus::Stale;
        };
        if now_ms >= since && now_ms.saturating_sub(since) <= self.grace_ms {
            ListenerLifecycleStatus::Reconnecting
        } else {
            ListenerLifecycleStatus::Stale
        }
    }
}

pub fn channel_for_namespace(prefix: &str, namespace: &str) -> Result<String, String> {
    if prefix.is_empty()
        || namespace.is_empty()
        || !namespace.starts_with('/')
        || prefix.chars().any(char::is_control)
        || namespace.chars().any(char::is_control)
    {
        return Err("Studio live PostgreSQL channel prefix or namespace is invalid".into());
    }
    let channel = format!("{prefix}#{namespace}");
    if channel.len() > POSTGRES_CHANNEL_IDENTIFIER_MAX_BYTES {
        return Err("Studio live PostgreSQL channel exceeds the 63-byte identifier limit".into());
    }
    Ok(channel)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomBroadcastPayload {
    pub room_key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub except_conn_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_conn_ids: Option<Vec<String>>,
    #[serde(default)]
    pub binary_room_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub work_id: Option<String>,
    pub sio_text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub binary_base64: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcousticInvalidatePayload {
    pub target_conn_id: String,
    pub payload: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcousticBindQueryPayload {
    pub request_id: String,
    pub work_id: String,
    pub user_id: String,
    pub session_version: i64,
    pub connection_id: String,
    pub client_instance_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcousticBindReplyPayload {
    pub request_id: String,
    pub binding: Option<AcousticCoreBinding>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomMemberQueryPayload {
    pub request_id: String,
    pub room_key: String,
    pub target_connection_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoomMemberReplyPayload {
    pub request_id: String,
    pub in_room: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ClusterBody {
    RoomBroadcast(RoomBroadcastPayload),
    AcousticInvalidate(AcousticInvalidatePayload),
    AcousticBindQuery(AcousticBindQueryPayload),
    AcousticBindReply(AcousticBindReplyPayload),
    RoomMemberQuery(RoomMemberQueryPayload),
    RoomMemberReply(RoomMemberReplyPayload),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ClusterEnvelope {
    pub nsp: String,
    pub uid: String,
    #[serde(rename = "type")]
    pub msg_type: u8,
    pub body: ClusterBody,
}

impl ClusterEnvelope {
    pub fn room_broadcast(nsp: &str, uid: &str, payload: RoomBroadcastPayload) -> Self {
        Self {
            nsp: nsp.to_string(),
            uid: uid.to_string(),
            msg_type: ENVELOPE_TYPE_ROOM_BROADCAST,
            body: ClusterBody::RoomBroadcast(payload),
        }
    }

    pub fn acoustic_invalidate(nsp: &str, uid: &str, payload: AcousticInvalidatePayload) -> Self {
        Self {
            nsp: nsp.to_string(),
            uid: uid.to_string(),
            msg_type: ENVELOPE_TYPE_ACOUSTIC_INVALIDATE,
            body: ClusterBody::AcousticInvalidate(payload),
        }
    }

    pub fn acoustic_bind_query(nsp: &str, uid: &str, payload: AcousticBindQueryPayload) -> Self {
        Self {
            nsp: nsp.to_string(),
            uid: uid.to_string(),
            msg_type: ENVELOPE_TYPE_ACOUSTIC_BIND_QUERY,
            body: ClusterBody::AcousticBindQuery(payload),
        }
    }

    pub fn acoustic_bind_reply(nsp: &str, uid: &str, payload: AcousticBindReplyPayload) -> Self {
        Self {
            nsp: nsp.to_string(),
            uid: uid.to_string(),
            msg_type: ENVELOPE_TYPE_ACOUSTIC_BIND_REPLY,
            body: ClusterBody::AcousticBindReply(payload),
        }
    }

    pub fn room_member_query(nsp: &str, uid: &str, payload: RoomMemberQueryPayload) -> Self {
        Self {
            nsp: nsp.to_string(),
            uid: uid.to_string(),
            msg_type: ENVELOPE_TYPE_ROOM_MEMBER_QUERY,
            body: ClusterBody::RoomMemberQuery(payload),
        }
    }

    pub fn room_member_reply(nsp: &str, uid: &str, payload: RoomMemberReplyPayload) -> Self {
        Self {
            nsp: nsp.to_string(),
            uid: uid.to_string(),
            msg_type: ENVELOPE_TYPE_ROOM_MEMBER_REPLY,
            body: ClusterBody::RoomMemberReply(payload),
        }
    }

    pub fn has_binary(&self) -> bool {
        matches!(
            &self.body,
            ClusterBody::RoomBroadcast(p) if p.binary_base64.is_some()
        )
    }

    pub fn is_type_consistent(&self) -> bool {
        matches!(
            (self.msg_type, &self.body),
            (ENVELOPE_TYPE_ROOM_BROADCAST, ClusterBody::RoomBroadcast(_))
                | (
                    ENVELOPE_TYPE_ACOUSTIC_INVALIDATE,
                    ClusterBody::AcousticInvalidate(_)
                )
                | (
                    ENVELOPE_TYPE_ACOUSTIC_BIND_QUERY,
                    ClusterBody::AcousticBindQuery(_)
                )
                | (
                    ENVELOPE_TYPE_ACOUSTIC_BIND_REPLY,
                    ClusterBody::AcousticBindReply(_)
                )
                | (
                    ENVELOPE_TYPE_ROOM_MEMBER_QUERY,
                    ClusterBody::RoomMemberQuery(_)
                )
                | (
                    ENVELOPE_TYPE_ROOM_MEMBER_REPLY,
                    ClusterBody::RoomMemberReply(_)
                )
        )
    }

    pub fn is_from_node(&self, node_id: &str) -> bool {
        self.uid == node_id
    }
}

#[derive(Serialize)]
struct InlineHeader<'a> {
    nsp: &'a str,
    uid: &'a str,
    #[serde(rename = "type")]
    msg_type: u8,
    #[serde(rename = "inlinePayload")]
    inline_payload: &'a str,
}

#[derive(Serialize)]
struct AttachmentHeader<'a> {
    nsp: &'a str,
    uid: &'a str,
    #[serde(rename = "type")]
    msg_type: u8,
    #[serde(rename = "attachmentId")]
    attachment_id: &'a str,
}

#[derive(Serialize)]
struct AttachmentNumHeader<'a> {
    nsp: &'a str,
    uid: &'a str,
    #[serde(rename = "type")]
    msg_type: u8,
    #[serde(rename = "attachmentId")]
    attachment_id: i64,
}

pub fn format_inline_header(nsp: &str, uid: &str, msg_type: u8, inline_payload: &str) -> String {
    serde_json::to_string(&InlineHeader {
        nsp,
        uid,
        msg_type,
        inline_payload,
    })
    .unwrap_or_default()
}

pub fn format_attachment_header(nsp: &str, uid: &str, msg_type: u8, attachment_id: &str) -> String {
    serde_json::to_string(&AttachmentHeader {
        nsp,
        uid,
        msg_type,
        attachment_id,
    })
    .unwrap_or_default()
}

#[derive(Debug, Clone, PartialEq)]
pub enum EncodedClusterMessage {
    DirectNotify(String),
    InlineBinaryNotify(String),
    AttachmentOverflow { bytes: Vec<u8> },
}

pub fn encode_cluster_envelope(
    envelope: &ClusterEnvelope,
    inline_binary_payloads: bool,
    payload_threshold_bytes: usize,
) -> Result<EncodedClusterMessage, String> {
    if !envelope.is_type_consistent() || envelope.nsp.is_empty() || envelope.uid.is_empty() {
        return Err("Cluster envelope metadata is invalid".into());
    }
    let json = serde_json::to_string(envelope)
        .map_err(|_| "Failed to serialize cluster envelope".to_string())?;
    if envelope.has_binary() {
        let raw_bytes = json.into_bytes();
        if inline_binary_payloads {
            let b64 = base64_std_encode(&raw_bytes);
            let header = format_inline_header(&envelope.nsp, &envelope.uid, envelope.msg_type, &b64);
            if header.len() < payload_threshold_bytes {
                return Ok(EncodedClusterMessage::InlineBinaryNotify(header));
            }
        }
        return Ok(EncodedClusterMessage::AttachmentOverflow { bytes: raw_bytes });
    }
    if json.len() >= payload_threshold_bytes {
        return Ok(EncodedClusterMessage::AttachmentOverflow {
            bytes: json.into_bytes(),
        });
    }
    Ok(EncodedClusterMessage::DirectNotify(json))
}

#[derive(Debug, Clone, PartialEq)]
pub enum DecodedNotification {
    Direct(ClusterEnvelope),
    AttachmentRef {
        nsp: String,
        uid: String,
        msg_type: u8,
        attachment_id: i64,
    },
    IgnoredSelf,
}

fn parse_positive_attachment_id(raw: &Value) -> Result<(String, i64), String> {
    let as_str = match raw {
        Value::String(s) if !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) => s.clone(),
        Value::Number(n) => n
            .as_i64()
            .filter(|&v| v > 0)
            .map(|v| v.to_string())
            .ok_or_else(|| "Socket.IO attachment notification had an invalid attachment id".to_string())?,
        _ => {
            return Err(
                "Socket.IO attachment notification had an invalid attachment id".into(),
            );
        }
    };
    let parsed = as_str
        .parse::<i64>()
        .ok()
        .filter(|&v| v > 0 && v.to_string() == as_str)
        .ok_or_else(|| "Socket.IO attachment notification had an invalid attachment id".to_string())?;
    Ok((as_str, parsed))
}

fn assert_matching_metadata(
    nsp: &str,
    uid: &str,
    msg_type: u8,
    decoded: &ClusterEnvelope,
    source: &str,
) -> Result<(), String> {
    if decoded.nsp != nsp
        || decoded.uid != uid
        || decoded.msg_type != msg_type
        || !decoded.is_type_consistent()
    {
        return Err(format!(
            "Socket.IO {source} notification metadata did not match its decoded cluster envelope"
        ));
    }
    Ok(())
}

pub fn decode_attachment_envelope(
    nsp: &str,
    uid: &str,
    msg_type: u8,
    bytes: &[u8],
) -> Result<ClusterEnvelope, String> {
    let decoded: ClusterEnvelope = serde_json::from_slice(bytes)
        .map_err(|_| "Socket.IO attachment decoded to an invalid cluster envelope".to_string())?;
    assert_matching_metadata(nsp, uid, msg_type, &decoded, "attachment")?;
    Ok(decoded)
}

pub fn decode_notification_payload(
    raw_payload: &str,
    self_node_id: &str,
    payload_threshold_bytes: usize,
) -> Result<DecodedNotification, String> {
    let header: Value = serde_json::from_str(raw_payload)
        .map_err(|_| "Socket.IO notification payload was not valid JSON".to_string())?;
    let obj = header
        .as_object()
        .ok_or_else(|| "Socket.IO notification payload must be a JSON object".to_string())?;
    let nsp = obj
        .get("nsp")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Socket.IO notification missing nsp".to_string())?;
    let uid = obj
        .get("uid")
        .and_then(Value::as_str)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Socket.IO notification missing uid".to_string())?;
    let msg_type = obj
        .get("type")
        .and_then(Value::as_u64)
        .and_then(|v| u8::try_from(v).ok())
        .ok_or_else(|| "Socket.IO notification missing type".to_string())?;

    let has_inline = obj.contains_key("inlinePayload");
    let has_attachment = obj.contains_key("attachmentId");
    if has_inline && has_attachment {
        return Err(
            "Socket.IO notification cannot contain both inlinePayload and attachmentId".into(),
        );
    }

    if has_inline {
        let inline = obj
            .get("inlinePayload")
            .and_then(Value::as_str)
            .ok_or_else(|| "Socket.IO inline notification payload must be a string".to_string())?;
        if raw_payload.len() >= payload_threshold_bytes {
            return Err("Socket.IO inline notification exceeded the payload threshold".into());
        }
        let canonical = format_inline_header(nsp, uid, msg_type, inline);
        if raw_payload != canonical {
            return Err("Socket.IO inline notification header was not canonical".into());
        }
        if uid == self_node_id {
            return Ok(DecodedNotification::IgnoredSelf);
        }
        let raw_bytes = base64_std_decode(inline).ok_or_else(|| {
            "Socket.IO inline notification payload was not canonical base64".to_string()
        })?;
        let decoded: ClusterEnvelope = serde_json::from_slice(&raw_bytes).map_err(|_| {
            "Socket.IO inline notification decoded to an invalid cluster envelope".to_string()
        })?;
        assert_matching_metadata(nsp, uid, msg_type, &decoded, "inline")?;
        return Ok(DecodedNotification::Direct(decoded));
    }

    if has_attachment {
        let (id_str, attachment_id) =
            parse_positive_attachment_id(obj.get("attachmentId").expect("has_attachment checked"))?;
        let canonical = match obj.get("attachmentId") {
            Some(Value::String(_)) => format_attachment_header(nsp, uid, msg_type, &id_str),
            Some(Value::Number(_)) => serde_json::to_string(&AttachmentNumHeader {
                nsp,
                uid,
                msg_type,
                attachment_id,
            })
            .unwrap_or_default(),
            _ => String::new(),
        };
        if raw_payload != canonical {
            return Err("Socket.IO attachment notification header was not canonical".into());
        }
        if uid == self_node_id {
            return Ok(DecodedNotification::IgnoredSelf);
        }
        return Ok(DecodedNotification::AttachmentRef {
            nsp: nsp.to_string(),
            uid: uid.to_string(),
            msg_type,
            attachment_id,
        });
    }

    if uid == self_node_id {
        return Ok(DecodedNotification::IgnoredSelf);
    }
    let nsp_owned = nsp.to_string();
    let uid_owned = uid.to_string();
    let decoded: ClusterEnvelope = serde_json::from_value(header)
        .map_err(|_| "Socket.IO notification decoded to an invalid cluster envelope".to_string())?;
    assert_matching_metadata(&nsp_owned, &uid_owned, msg_type, &decoded, "direct")?;
    Ok(DecodedNotification::Direct(decoded))
}

pub(crate) fn bounded_redacted_pg_error(raw: &str, dsn: &str) -> String {
    let redacted = crate::pg_tls::redact_pg_error_text(raw, dsn);
    redacted
        .chars()
        .take(STUDIO_LIVE_POSTGRES_ERROR_MESSAGE_MAX_LENGTH)
        .collect()
}

pub(crate) fn normalize_created_at_default(raw: &str) -> String {
    raw.chars()
        .filter(|c| !c.is_whitespace())
        .collect::<String>()
        .to_ascii_lowercase()
}

pub(crate) fn quote_pg_ident(value: &str) -> String {
    format!("\"{}\"", value.replace('"', "\"\""))
}
