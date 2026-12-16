#![forbid(unsafe_code)]
//! WebRTC SDP/ICE 및 P2P 다이렉트 릴레이 스키마 검증 · 동일 방 격리 · 서버 서명 발신자 스탬핑.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeSet, VecDeque};

pub const MAX_SIGNAL_SDP_BYTES: usize = 64 * 1024;
pub const MAX_ICE_CANDIDATE_BYTES: usize = 4 * 1024;
pub const MAX_DIRECT_RELAY_BYTES: usize = 48 * 1024;
pub const SIGNAL_RATE_WINDOW_MS: u64 = 60_000;
pub const SIGNAL_RATE_LIMIT_PER_MIN: usize = 240;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SignalKind {
    Description,
    Candidate,
    Bye,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ValidatedSignal {
    pub work_id: String,
    pub target_connection_id: Option<String>,
    pub share_id: Option<String>,
    pub kind: SignalKind,
    pub description: Option<Value>,
    pub candidate: Option<Value>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ValidatedDirectRelay {
    pub work_id: String,
    pub target_connection_id: String,
    pub protocol: String,
    pub payload: Value,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SignalError {
    InvalidPayload(&'static str),
    NotInRoom,
    CrossRoomTarget,
    TargetOffline,
    RateLimited,
}

impl SignalError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::InvalidPayload(_) => "INVALID_SIGNAL_PAYLOAD",
            Self::NotInRoom => "ROOM_JOIN_REQUIRED",
            Self::CrossRoomTarget => "SAME_ROOM_REQUIRED",
            Self::TargetOffline => "TARGET_OFFLINE",
            Self::RateLimited => "RATE_LIMIT_EXCEEDED",
        }
    }

    pub fn message(&self) -> &'static str {
        match self {
            Self::InvalidPayload(msg) => msg,
            Self::NotInRoom => "방에 먼저 참여한 뒤 시그널을 보낼 수 있어요.",
            Self::CrossRoomTarget => "같은 작업 방에 있는 피어에게만 시그널을 보낼 수 있어요.",
            Self::TargetOffline => "상대 피어 연결을 찾지 못했어요.",
            Self::RateLimited => "시그널 전송 빈도가 제한을 넘었어요.",
        }
    }
}

pub fn check_signal_rate_limit(
    history: &mut VecDeque<u64>,
    now_ms: u64,
) -> Result<(), SignalError> {
    let floor = now_ms.saturating_sub(SIGNAL_RATE_WINDOW_MS);
    while history.front().is_some_and(|&ts| ts < floor) {
        history.pop_front();
    }
    if history.len() >= SIGNAL_RATE_LIMIT_PER_MIN {
        return Err(SignalError::RateLimited);
    }
    history.push_back(now_ms);
    Ok(())
}

pub fn validate_signal_payload(raw: &Value) -> Result<ValidatedSignal, SignalError> {
    let obj = raw.as_object().ok_or(SignalError::InvalidPayload(
        "Signal payload must be a JSON object",
    ))?;
    let work_id = non_empty_bounded(obj.get("workId"), 128)
        .ok_or(SignalError::InvalidPayload("workId is required"))?;
    let target_connection_id = opt_non_empty_bounded(obj.get("targetConnectionId"), 128)?;
    let share_id = opt_non_empty_bounded(obj.get("shareId"), 128)?;

    let kind_raw = obj
        .get("kind")
        .and_then(Value::as_str)
        .ok_or(SignalError::InvalidPayload("kind is required"))?;
    let kind = match kind_raw {
        "description" => SignalKind::Description,
        "candidate" => SignalKind::Candidate,
        "bye" => SignalKind::Bye,
        _ => {
            return Err(SignalError::InvalidPayload(
                "kind must be description, candidate, or bye",
            ))
        }
    };

    let (description, candidate) = match kind {
        SignalKind::Description => {
            let desc = obj.get("description").filter(|v| v.is_object()).ok_or(
                SignalError::InvalidPayload("description object is required"),
            )?;
            let sdp_type = desc.get("type").and_then(Value::as_str).unwrap_or("");
            if !matches!(sdp_type, "offer" | "answer" | "pranswer" | "rollback") {
                return Err(SignalError::InvalidPayload("Invalid SDP description type"));
            }
            let sdp_bytes = desc
                .get("sdp")
                .and_then(Value::as_str)
                .map(str::len)
                .unwrap_or(0);
            if sdp_bytes == 0 || sdp_bytes > MAX_SIGNAL_SDP_BYTES {
                return Err(SignalError::InvalidPayload(
                    "SDP size must be between 1 and 65536 bytes",
                ));
            }
            (Some(desc.clone()), None)
        }
        SignalKind::Candidate => {
            let cand = obj
                .get("candidate")
                .filter(|v| v.is_object())
                .ok_or(SignalError::InvalidPayload("candidate object is required"))?;
            let len = cand
                .get("candidate")
                .and_then(Value::as_str)
                .map(str::len)
                .unwrap_or(0);
            if len > MAX_ICE_CANDIDATE_BYTES {
                return Err(SignalError::InvalidPayload(
                    "ICE candidate exceeds 4096 byte limit",
                ));
            }
            (None, Some(cand.clone()))
        }
        SignalKind::Bye => (None, None),
    };

    Ok(ValidatedSignal {
        work_id,
        target_connection_id,
        share_id,
        kind,
        description,
        candidate,
    })
}

pub fn validate_direct_relay_payload(raw: &Value) -> Result<ValidatedDirectRelay, SignalError> {
    let obj = raw.as_object().ok_or(SignalError::InvalidPayload(
        "Relay payload must be a JSON object",
    ))?;
    let work_id = non_empty_bounded(obj.get("workId"), 128)
        .ok_or(SignalError::InvalidPayload("workId is required"))?;
    let target_connection_id = non_empty_bounded(obj.get("targetConnectionId"), 128).ok_or(
        SignalError::InvalidPayload("targetConnectionId is required"),
    )?;
    let protocol = obj
        .get("protocol")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    if protocol != "studio-direct-v1" {
        return Err(SignalError::InvalidPayload(
            "protocol must be studio-direct-v1",
        ));
    }
    let payload = obj
        .get("payload")
        .ok_or(SignalError::InvalidPayload("payload is required"))?;
    let encoded_len = serde_json::to_vec(payload)
        .map(|v| v.len())
        .unwrap_or(usize::MAX);
    if encoded_len > MAX_DIRECT_RELAY_BYTES {
        return Err(SignalError::InvalidPayload(
            "Direct relay payload exceeds 48 KiB limit",
        ));
    }
    Ok(ValidatedDirectRelay {
        work_id,
        target_connection_id,
        protocol,
        payload: payload.clone(),
    })
}

pub fn build_stamped_signal_event(
    sig: &ValidatedSignal,
    from_connection_id: &str,
    from_name: &str,
) -> Value {
    let mut map = serde_json::Map::new();
    map.insert("workId".into(), json!(sig.work_id));
    map.insert("fromConnectionId".into(), json!(from_connection_id));
    map.insert("fromName".into(), json!(from_name));
    map.insert("kind".into(), json!(sig.kind));
    if let Some(target) = &sig.target_connection_id {
        map.insert("targetConnectionId".into(), json!(target));
    }
    if let Some(share) = &sig.share_id {
        map.insert("shareId".into(), json!(share));
    }
    if let Some(desc) = &sig.description {
        map.insert("description".into(), desc.clone());
    }
    if let Some(cand) = &sig.candidate {
        map.insert("candidate".into(), cand.clone());
    }
    Value::Object(map)
}

pub fn build_stamped_direct_relay_event(
    relay: &ValidatedDirectRelay,
    from_connection_id: &str,
    from_name: &str,
) -> Value {
    json!({
        "workId": relay.work_id,
        "targetConnectionId": relay.target_connection_id,
        "fromConnectionId": from_connection_id,
        "fromName": from_name,
        "protocol": relay.protocol,
        "payload": relay.payload,
    })
}

pub fn verify_same_room_delivery<'a>(
    sender_rooms: &BTreeSet<String>,
    work_id: &str,
    room_members: &'a BTreeSet<String>,
    target_connection_id: Option<&str>,
) -> Result<Vec<&'a str>, SignalError> {
    let room_key = room_key_for_work(work_id);
    if !sender_rooms.contains(&room_key) {
        return Err(SignalError::NotInRoom);
    }
    if let Some(target) = target_connection_id {
        if let Some(member) = room_members.get(target) {
            return Ok(vec![member.as_str()]);
        }
        return Err(SignalError::CrossRoomTarget);
    }
    Ok(room_members.iter().map(String::as_str).collect())
}

pub fn room_key_for_work(work_id: &str) -> String {
    format!("work:{work_id}")
}

fn non_empty_bounded(val: Option<&Value>, max_chars: usize) -> Option<String> {
    let s = val?.as_str()?.trim();
    if s.is_empty() || s.chars().count() > max_chars {
        return None;
    }
    Some(s.to_string())
}

fn opt_non_empty_bounded(
    val: Option<&Value>,
    max_chars: usize,
) -> Result<Option<String>, SignalError> {
    match val {
        None | Some(Value::Null) => Ok(None),
        Some(v) => {
            non_empty_bounded(Some(v), max_chars)
                .map(Some)
                .ok_or(SignalError::InvalidPayload(
                    "String field invalid or too long",
                ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signal_validation_enforces_sdp_size_and_server_stamped_sender() {
        let raw = json!({
            "workId": "work-1",
            "targetConnectionId": "peer-b",
            "fromConnectionId": "spoofed-peer",
            "fromName": "Attacker",
            "kind": "description",
            "description": { "type": "offer", "sdp": "v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n" }
        });
        let valid = validate_signal_payload(&raw).unwrap();
        let stamped = build_stamped_signal_event(&valid, "real-peer-a", "Alice");
        assert_eq!(stamped["fromConnectionId"], json!("real-peer-a"));
        assert_eq!(stamped["fromName"], json!("Alice"));

        let huge = "a".repeat(MAX_SIGNAL_SDP_BYTES + 1);
        let bad = json!({
            "workId": "work-1",
            "kind": "description",
            "description": { "type": "offer", "sdp": huge }
        });
        assert!(matches!(
            validate_signal_payload(&bad),
            Err(SignalError::InvalidPayload(_))
        ));
    }

    #[test]
    fn same_room_check_rejects_cross_room_target() {
        let mut sender_rooms = BTreeSet::new();
        sender_rooms.insert(room_key_for_work("work-1"));
        let mut room_members = BTreeSet::new();
        room_members.insert("peer-a".into());
        room_members.insert("peer-b".into());

        let hit = verify_same_room_delivery(&sender_rooms, "work-1", &room_members, Some("peer-b"))
            .unwrap();
        assert_eq!(hit, vec!["peer-b"]);

        let err =
            verify_same_room_delivery(&sender_rooms, "work-1", &room_members, Some("peer-other"))
                .unwrap_err();
        assert_eq!(err, SignalError::CrossRoomTarget);
    }

    #[test]
    fn rate_limit_blocks_above_240_per_minute() {
        let mut q = VecDeque::new();
        for _ in 0..SIGNAL_RATE_LIMIT_PER_MIN {
            check_signal_rate_limit(&mut q, 10_000).unwrap();
        }
        assert_eq!(
            check_signal_rate_limit(&mut q, 10_500),
            Err(SignalError::RateLimited)
        );
        check_signal_rate_limit(&mut q, 71_000).unwrap();
    }
}
