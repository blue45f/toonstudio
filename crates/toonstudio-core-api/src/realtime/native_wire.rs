#![forbid(unsafe_code)]
//! 네이티브 `/studio-live` WebSocket 와이어 코덱 (JSON 텍스트 프레임 + 원자적 `TSLV` 바이너리 프레임).
//!
//! - 비바이너리 제어·이벤트·ACK 프레임은 UTF-8 JSON 텍스트 프레임으로 오간다.
//!   - 서버 초기 오픈: `{"t":"open","sid":"...","pingIntervalMs":25000,"pingTimeoutMs":20000}`
//!   - 네임스페이스 연결: `{"t":"connect","nsp":"/studio-live","d":{...}}`
//!   - 연결 오류: `{"t":"connect_error","nsp":"/studio-live","d":{"message":"..."}}`
//!   - 연결 종료: `{"t":"disconnect","nsp":"/studio-live"}`
//!   - 이벤트: `{"t":"event","nsp":"/studio-live","e":"...","d":[...],"ack":<opt_u64>}`
//!   - ACK: `{"t":"ack","nsp":"/studio-live","ack":<u64>,"d":[...]}`
//!   - 앱 레벨 핑/퐁: `{"t":"ping"}` ↔ `{"t":"pong"}`
//! - 바이너리 첨부 이벤트·ACK 프레임은 base64나 2중 프레임(`451-`) 없이 단일 RFC 6455
//!   바이너리 프레임 `[4B "TSLV"][4B BE u32 header_len][UTF-8 header JSON][raw payload...]`으로 전송한다.
//!   헤더 내 첨부 자리표시자는 `{"_bin": <index>}` 형태를 사용한다.

use serde_json::{json, Map, Value};

pub const NATIVE_WS_BINARY_MAGIC: &[u8; 4] = b"TSLV";
pub const NATIVE_LIVE_PING_INTERVAL_MS: u64 = 25_000;
pub const NATIVE_LIVE_PING_TIMEOUT_MS: u64 = 20_000;
pub const NATIVE_WS_MAX_HEADER_BYTES: usize = 1_048_576; // 1 MiB
pub const NATIVE_WS_MAX_ATTACHMENTS: usize = 256;
pub const NATIVE_WS_MAX_FRAME_BYTES: usize = 16_777_216; // 16 MiB
pub const NATIVE_LIVE_PATH: &str = "/studio-live";
pub const NATIVE_LIVE_COLLAB_PATH: &str = "/studio-live-collab";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NativePacketKind {
    Connect,
    Disconnect,
    Event,
    Ack,
    ConnectError,
}

#[derive(Debug, Clone, PartialEq)]
pub enum NativeTextFrame {
    Ping,
    Pong,
    Packet(NativePacket),
}

#[derive(Debug, Clone, PartialEq)]
pub struct NativePacket {
    pub kind: NativePacketKind,
    pub nsp: String,
    pub id: Option<u64>,
    pub data: Option<Value>,
}

impl NativePacket {
    pub fn connect(nsp: &str, data: Option<Value>) -> Self {
        Self {
            kind: NativePacketKind::Connect,
            nsp: normalize_nsp(nsp),
            id: None,
            data,
        }
    }

    pub fn connect_error(nsp: &str, message: &str) -> Self {
        Self {
            kind: NativePacketKind::ConnectError,
            nsp: normalize_nsp(nsp),
            id: None,
            data: Some(json!({ "message": message })),
        }
    }

    pub fn disconnect(nsp: &str) -> Self {
        Self {
            kind: NativePacketKind::Disconnect,
            nsp: normalize_nsp(nsp),
            id: None,
            data: None,
        }
    }

    pub fn event(nsp: &str, id: Option<u64>, event_name: &str, args: Vec<Value>) -> Self {
        let mut arr = Vec::with_capacity(1 + args.len());
        arr.push(Value::String(event_name.to_string()));
        arr.extend(args);
        Self {
            kind: NativePacketKind::Event,
            nsp: normalize_nsp(nsp),
            id,
            data: Some(Value::Array(arr)),
        }
    }

    pub fn ack(nsp: &str, id: u64, values: Vec<Value>) -> Self {
        Self {
            kind: NativePacketKind::Ack,
            nsp: normalize_nsp(nsp),
            id: Some(id),
            data: Some(Value::Array(values)),
        }
    }

    pub fn event_name_and_args(&self) -> Option<(&str, &[Value])> {
        let Some(Value::Array(arr)) = self.data.as_ref() else {
            return None;
        };
        let Some(Value::String(name)) = arr.first() else {
            return None;
        };
        Some((name.as_str(), &arr[1..]))
    }

    fn header_object(&self, bins: Option<&[usize]>) -> Result<Map<String, Value>, &'static str> {
        let mut obj = Map::new();
        let nsp = normalize_nsp(&self.nsp);
        match self.kind {
            NativePacketKind::Connect => {
                obj.insert("t".into(), Value::String("connect".into()));
                obj.insert("nsp".into(), Value::String(nsp));
                if let Some(ref data) = self.data {
                    obj.insert("d".into(), data.clone());
                }
            }
            NativePacketKind::Disconnect => {
                obj.insert("t".into(), Value::String("disconnect".into()));
                obj.insert("nsp".into(), Value::String(nsp));
            }
            NativePacketKind::ConnectError => {
                obj.insert("t".into(), Value::String("connect_error".into()));
                obj.insert("nsp".into(), Value::String(nsp));
                if let Some(ref data) = self.data {
                    obj.insert("d".into(), data.clone());
                }
            }
            NativePacketKind::Event => {
                let Some((event_name, args)) = self.event_name_and_args() else {
                    return Err("event packet missing event name");
                };
                obj.insert("t".into(), Value::String("event".into()));
                obj.insert("nsp".into(), Value::String(nsp));
                obj.insert("e".into(), Value::String(event_name.to_string()));
                obj.insert("d".into(), Value::Array(args.to_vec()));
                if let Some(id) = self.id {
                    obj.insert("ack".into(), Value::Number(id.into()));
                }
            }
            NativePacketKind::Ack => {
                let Some(id) = self.id else {
                    return Err("ack packet missing ack id");
                };
                obj.insert("t".into(), Value::String("ack".into()));
                obj.insert("nsp".into(), Value::String(nsp));
                obj.insert("ack".into(), Value::Number(id.into()));
                let arr = match self.data {
                    Some(Value::Array(ref values)) => values.clone(),
                    Some(ref single) => vec![single.clone()],
                    None => Vec::new(),
                };
                obj.insert("d".into(), Value::Array(arr));
            }
        }
        if let Some(bin_lens) = bins {
            obj.insert(
                "bins".into(),
                Value::Array(bin_lens.iter().map(|&n| Value::Number((n as u64).into())).collect()),
            );
        }
        Ok(obj)
    }

    pub fn encode_text(&self) -> String {
        match self.header_object(None) {
            Ok(obj) => Value::Object(obj).to_string(),
            Err(_) => String::new(),
        }
    }

    pub fn encode_binary_frame(&self, binaries: &[&[u8]]) -> Result<Vec<u8>, &'static str> {
        if !matches!(self.kind, NativePacketKind::Event | NativePacketKind::Ack) {
            return Err("only event and ack packets support TSLV binary framing");
        }
        if binaries.len() > NATIVE_WS_MAX_ATTACHMENTS {
            return Err("too many binary attachments");
        }
        validate_binary_placeholders(self.data.as_ref(), binaries.len())?;
        let bins: Vec<usize> = binaries.iter().map(|b| b.len()).collect();
        let header_json = Value::Object(self.header_object(Some(&bins))?).to_string();
        encode_tslv_from_header(&header_json, binaries)
    }

    pub fn decode_text_or_control(raw: &str) -> Result<NativeTextFrame, &'static str> {
        if raw.is_empty() || raw.len() > NATIVE_WS_MAX_HEADER_BYTES {
            return Err("invalid native text frame length");
        }
        let val: Value =
            serde_json::from_str(raw).map_err(|_| "invalid native frame JSON payload")?;
        if let Some(kind) = val.as_object().and_then(|m| m.get("t")).and_then(Value::as_str) {
            if kind == "ping" {
                return Ok(NativeTextFrame::Ping);
            }
            if kind == "pong" {
                return Ok(NativeTextFrame::Pong);
            }
        }
        Self::from_header_value(val, false).map(|(pkt, _)| NativeTextFrame::Packet(pkt))
    }

    pub fn decode_text(raw: &str) -> Result<Self, &'static str> {
        match Self::decode_text_or_control(raw)? {
            NativeTextFrame::Packet(pkt) => Ok(pkt),
            NativeTextFrame::Ping | NativeTextFrame::Pong => Err("unsupported native frame type"),
        }
    }

    pub fn decode_binary(bytes: &[u8]) -> Result<(Self, Vec<Vec<u8>>), &'static str> {
        if bytes.len() < 8 || bytes.len() > NATIVE_WS_MAX_FRAME_BYTES {
            return Err("invalid TSLV frame length");
        }
        if &bytes[0..4] != NATIVE_WS_BINARY_MAGIC {
            return Err("invalid TSLV magic");
        }
        let header_len = u32::from_be_bytes([bytes[4], bytes[5], bytes[6], bytes[7]]) as usize;
        if !(2..=NATIVE_WS_MAX_HEADER_BYTES).contains(&header_len) {
            return Err("invalid TSLV header length");
        }
        let payload_start = 8usize
            .checked_add(header_len)
            .ok_or("TSLV header offset overflow")?;
        if payload_start > bytes.len() {
            return Err("truncated TSLV header");
        }
        let header_str = std::str::from_utf8(&bytes[8..payload_start])
            .map_err(|_| "TSLV header is not valid UTF-8")?;
        let val: Value =
            serde_json::from_str(header_str).map_err(|_| "invalid TSLV header JSON")?;
        let (pkt, bin_lens) = Self::from_header_value(val, true)?;
        let mut total_payload = 0usize;
        for &len in &bin_lens {
            total_payload = total_payload
                .checked_add(len)
                .ok_or("TSLV attachment length overflow")?;
        }
        let remaining = &bytes[payload_start..];
        if total_payload != remaining.len() {
            return Err("TSLV payload length mismatch");
        }
        let mut cursor = 0usize;
        let mut binaries = Vec::with_capacity(bin_lens.len());
        for len in bin_lens {
            let end = cursor + len;
            binaries.push(remaining[cursor..end].to_vec());
            cursor = end;
        }
        Ok((pkt, binaries))
    }

    fn from_header_value(
        val: Value,
        require_binary: bool,
    ) -> Result<(Self, Vec<usize>), &'static str> {
        let Value::Object(mut map) = val else {
            return Err("native frame header must be an object");
        };
        let kind_str = map
            .remove("t")
            .and_then(|v| match v {
                Value::String(s) => Some(s),
                _ => None,
            })
            .ok_or("native frame missing type 't'")?;
        let nsp = normalize_nsp(map.get("nsp").and_then(Value::as_str).unwrap_or("/"));
        let bin_lens = if require_binary {
            let raw_bins = map
                .remove("bins")
                .and_then(|v| v.as_array().cloned())
                .ok_or("TSLV header missing 'bins' array")?;
            if raw_bins.len() > NATIVE_WS_MAX_ATTACHMENTS {
                return Err("too many binary attachments");
            }
            let mut parsed = Vec::with_capacity(raw_bins.len());
            for item in raw_bins {
                let len = item.as_u64().ok_or("invalid TSLV bin length")?;
                let len_usize = usize::try_from(len).map_err(|_| "TSLV bin length overflow")?;
                parsed.push(len_usize);
            }
            parsed
        } else {
            Vec::new()
        };

        let pkt = match kind_str.as_str() {
            "connect" if !require_binary => Self {
                kind: NativePacketKind::Connect,
                nsp,
                id: None,
                data: map.remove("d").or_else(|| map.remove("auth")),
            },
            "disconnect" if !require_binary => Self {
                kind: NativePacketKind::Disconnect,
                nsp,
                id: None,
                data: None,
            },
            "connect_error" if !require_binary => Self {
                kind: NativePacketKind::ConnectError,
                nsp,
                id: None,
                data: map.remove("d"),
            },
            "event" => {
                let event_name = map
                    .remove("e")
                    .and_then(|v| match v {
                        Value::String(s) if !s.is_empty() => Some(s),
                        _ => None,
                    })
                    .ok_or("event frame missing name 'e'")?;
                let id = match map.remove("ack") {
                    None | Some(Value::Null) => None,
                    Some(v) => Some(v.as_u64().ok_or("invalid ack id")?),
                };
                let args = match map.remove("d") {
                    None => Vec::new(),
                    Some(Value::Array(arr)) => arr,
                    Some(single) => vec![single],
                };
                let mut data = Vec::with_capacity(1 + args.len());
                data.push(Value::String(event_name));
                data.extend(args);
                Self {
                    kind: NativePacketKind::Event,
                    nsp,
                    id,
                    data: Some(Value::Array(data)),
                }
            }
            "ack" => {
                let id = map
                    .remove("ack")
                    .and_then(|v| v.as_u64())
                    .ok_or("ack frame missing id 'ack'")?;
                let data = match map.remove("d") {
                    None => Some(Value::Array(Vec::new())),
                    Some(Value::Array(arr)) => Some(Value::Array(arr)),
                    Some(single) => Some(Value::Array(vec![single])),
                };
                Self {
                    kind: NativePacketKind::Ack,
                    nsp,
                    id: Some(id),
                    data,
                }
            }
            _ => return Err("unsupported native frame type"),
        };
        if require_binary {
            validate_binary_placeholders(pkt.data.as_ref(), bin_lens.len())?;
        }
        Ok((pkt, bin_lens))
    }
}

pub fn encode_open_frame(sid: &str) -> String {
    json!({
        "t": "open",
        "sid": sid,
        "pingIntervalMs": NATIVE_LIVE_PING_INTERVAL_MS,
        "pingTimeoutMs": NATIVE_LIVE_PING_TIMEOUT_MS,
    })
    .to_string()
}

pub fn encode_app_pong_frame() -> &'static str {
    r#"{"t":"pong"}"#
}

pub fn encode_tslv_from_header(
    header_json: &str,
    binaries: &[&[u8]],
) -> Result<Vec<u8>, &'static str> {
    let header_bytes = header_json.as_bytes();
    if header_bytes.len() < 2 || header_bytes.len() > NATIVE_WS_MAX_HEADER_BYTES {
        return Err("invalid TSLV header length");
    }
    if binaries.len() > NATIVE_WS_MAX_ATTACHMENTS {
        return Err("too many binary attachments");
    }
    let mut payload_len = 0usize;
    for bin in binaries {
        payload_len = payload_len
            .checked_add(bin.len())
            .ok_or("TSLV payload overflow")?;
    }
    let total = 8usize
        .checked_add(header_bytes.len())
        .and_then(|v| v.checked_add(payload_len))
        .ok_or("TSLV total frame overflow")?;
    if total > NATIVE_WS_MAX_FRAME_BYTES {
        return Err("TSLV frame exceeds maximum allowed size");
    }
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(NATIVE_WS_BINARY_MAGIC);
    out.extend_from_slice(&(header_bytes.len() as u32).to_be_bytes());
    out.extend_from_slice(header_bytes);
    for bin in binaries {
        out.extend_from_slice(bin);
    }
    Ok(out)
}

pub fn normalize_nsp(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "/" {
        "/".into()
    } else if trimmed.starts_with('/') {
        trimmed.trim_end_matches('/').to_string()
    } else {
        format!("/{}", trimmed.trim_end_matches('/'))
    }
}

pub fn binary_placeholder(index: usize) -> Value {
    json!({ "_bin": index })
}

pub fn resolve_binary_placeholder(value: &Value, binaries: &[Vec<u8>]) -> Option<Vec<u8>> {
    let map = value.as_object()?;
    if map.len() != 1 {
        return None;
    }
    let idx = usize::try_from(map.get("_bin")?.as_u64()?).ok()?;
    binaries.get(idx).cloned()
}

fn validate_binary_placeholders_walk(
    value: &Value,
    bin_count: usize,
    seen: &mut [bool],
) -> Result<(), &'static str> {
    match value {
        Value::Array(items) => {
            for item in items {
                validate_binary_placeholders_walk(item, bin_count, seen)?;
            }
            Ok(())
        }
        Value::Object(map) => {
            if let Some(raw_idx) = map.get("_bin") {
                if map.len() != 1 {
                    return Err("binary placeholder must contain only '_bin'");
                }
                let idx = raw_idx
                    .as_u64()
                    .and_then(|n| usize::try_from(n).ok())
                    .ok_or("invalid '_bin' placeholder index")?;
                if idx >= bin_count {
                    return Err("'_bin' placeholder index out of bounds");
                }
                if seen[idx] {
                    return Err("duplicate '_bin' placeholder index");
                }
                seen[idx] = true;
                return Ok(());
            }
            for child in map.values() {
                validate_binary_placeholders_walk(child, bin_count, seen)?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

pub fn validate_binary_placeholders(
    data: Option<&Value>,
    bin_count: usize,
) -> Result<(), &'static str> {
    let mut seen = vec![false; bin_count];
    if let Some(value) = data {
        validate_binary_placeholders_walk(value, bin_count, &mut seen)?;
    }
    if seen.iter().any(|&used| !used) {
        return Err("missing '_bin' placeholder for attachment");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn native_text_and_tslv_binary_roundtrip() {
        let open = encode_open_frame("sid-1");
        let parsed_open: Value = serde_json::from_str(&open).unwrap();
        assert_eq!(parsed_open["t"], "open");
        assert_eq!(parsed_open["sid"], "sid-1");
        assert_eq!(parsed_open["pingIntervalMs"], NATIVE_LIVE_PING_INTERVAL_MS);

        let ev = NativePacket::event("/studio-live/", Some(42), "studio:join", vec![json!({ "workId": "w1" })]);
        let decoded = NativePacket::decode_text(&ev.encode_text()).unwrap();
        assert_eq!(decoded.kind, NativePacketKind::Event);
        assert_eq!(decoded.nsp, "/studio-live");
        assert_eq!(decoded.id, Some(42));
        assert_eq!(decoded.event_name_and_args().unwrap().0, "studio:join");

        let bin_ev = NativePacket::event(
            "/studio-live-collab",
            Some(7),
            "studio:crdt:binary:update",
            vec![json!({ "workId": "w9", "update": binary_placeholder(0) })],
        );
        let raw_payload = [1u8, 2, 3, 4, 5];
        let frame = bin_ev.encode_binary_frame(&[&raw_payload]).unwrap();
        let (decoded_bin, bins) = NativePacket::decode_binary(&frame).unwrap();
        assert_eq!(decoded_bin.kind, NativePacketKind::Event);
        assert_eq!(decoded_bin.nsp, "/studio-live-collab");
        assert_eq!(decoded_bin.id, Some(7));
        assert_eq!(bins, vec![raw_payload.to_vec()]);
        let (_, args) = decoded_bin.event_name_and_args().unwrap();
        assert_eq!(
            resolve_binary_placeholder(&args[0]["update"], &bins),
            Some(raw_payload.to_vec())
        );

        let ack = NativePacket::ack("/studio-live", 7, vec![json!({ "ok": true, "blob": binary_placeholder(0) })]);
        let ack_frame = ack.encode_binary_frame(&[b"abc"]).unwrap();
        let (decoded_ack, ack_bins) = NativePacket::decode_binary(&ack_frame).unwrap();
        assert_eq!(decoded_ack.kind, NativePacketKind::Ack);
        assert_eq!(decoded_ack.id, Some(7));
        assert_eq!(ack_bins, vec![b"abc".to_vec()]);
    }

    #[test]
    fn native_binary_rejects_malformed_headers_and_bounds() {
        assert!(NativePacket::decode_binary(b"BAD!0000").is_err());
        assert!(NativePacket::decode_binary(b"TSLV\x00\x00\x00\x01x").is_err());
        assert!(NativePacket::decode_binary(b"TSLV\x00\x00\x00\x20{}").is_err());
        assert!(NativePacket::decode_binary(b"TSLV\x7f\xff\xff\xff{}").is_err());
        let bad_sum = encode_tslv_from_header(
            r#"{"t":"event","nsp":"/studio-live","e":"x","d":[],"bins":[5]}"#,
            &[b"12"],
        )
        .unwrap();
        assert!(NativePacket::decode_binary(&bad_sum).is_err());
        let bad_type = encode_tslv_from_header(
            r#"{"t":"connect","nsp":"/studio-live","bins":[]}"#,
            &[],
        )
        .unwrap();
        assert!(NativePacket::decode_binary(&bad_type).is_err());
        assert_eq!(
            resolve_binary_placeholder(&json!({ "_bin": 0, "extra": true }), &[vec![1]]),
            None
        );
    }

    #[test]
    fn binary_placeholders_require_exact_bijection_and_reject_oversize_text() {
        let cases = [
            (r#"{"t":"event","nsp":"/studio-live","e":"ev","d":[{"_bin":0},{"_bin":0}],"bins":[1]}"#, &[b"a".as_slice()][..]),
            (r#"{"t":"event","nsp":"/studio-live","e":"ev","d":[{}],"bins":[1]}"#, &[b"a".as_slice()][..]),
            (r#"{"t":"event","nsp":"/studio-live","e":"ev","d":[{"_bin":99}],"bins":[1]}"#, &[b"a".as_slice()][..]),
            (r#"{"t":"event","nsp":"/studio-live","e":"ev","d":[{"_bin":0,"x":1}],"bins":[1]}"#, &[b"a".as_slice()][..]),
            (r#"{"t":"event","nsp":"/studio-live","e":"ev","d":[{"_bin":0}],"bins":[]}"#, &[][..]),
        ];
        for (hdr, bins) in cases {
            let frame = encode_tslv_from_header(hdr, bins).unwrap();
            assert!(NativePacket::decode_binary(&frame).is_err(), "expected decode reject: {hdr}");
        }
        assert!(NativePacket::event("/studio-live", None, "ev", vec![json!({"_bin": 0}), json!({"_bin": 0})]).encode_binary_frame(&[b"a"]).is_err());
        assert!(NativePacket::event("/studio-live", None, "ev", vec![json!({})]).encode_binary_frame(&[b"a"]).is_err());
        assert!(NativePacket::event("/studio-live", None, "ev", vec![json!({"_bin": 99})]).encode_binary_frame(&[b"a"]).is_err());
        assert!(NativePacket::event("/studio-live", None, "ev", vec![json!({"_bin": 0, "x": 1})]).encode_binary_frame(&[b"a"]).is_err());

        assert_eq!(NativePacket::decode_text_or_control(r#"{"t":"ping"}"#).unwrap(), NativeTextFrame::Ping);
        assert_eq!(NativePacket::decode_text_or_control(r#"{"t":"pong"}"#).unwrap(), NativeTextFrame::Pong);
        assert!(matches!(
            NativePacket::decode_text_or_control(r#"{"t":"event","nsp":"/studio-live","e":"ev","d":[]}"#).unwrap(),
            NativeTextFrame::Packet(_)
        ));
        assert!(NativePacket::decode_text(r#"{"t":"ping"}"#).is_err());
        let oversized = "a".repeat(NATIVE_WS_MAX_HEADER_BYTES + 1);
        assert!(NativePacket::decode_text_or_control(&oversized).is_err());
    }
}
