#![forbid(unsafe_code)]
//! Socket.IO v5 패킷 파서·직렬화기 (`0` Connect, `1` Disconnect, `2` Event, `3` Ack, `4` Error, `5` BinaryEvent, `6` BinaryAck).

use serde_json::{json, Value};

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SioPacketKind {
    Connect = 0,
    Disconnect = 1,
    Event = 2,
    Ack = 3,
    ConnectError = 4,
    BinaryEvent = 5,
    BinaryAck = 6,
}

impl SioPacketKind {
    pub fn from_char(c: char) -> Result<Self, &'static str> {
        match c {
            '0' => Ok(Self::Connect),
            '1' => Ok(Self::Disconnect),
            '2' => Ok(Self::Event),
            '3' => Ok(Self::Ack),
            '4' => Ok(Self::ConnectError),
            '5' => Ok(Self::BinaryEvent),
            '6' => Ok(Self::BinaryAck),
            _ => Err("unknown Socket.IO packet kind"),
        }
    }

    pub fn has_attachments(self) -> bool {
        matches!(self, Self::BinaryEvent | Self::BinaryAck)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct SioPacket {
    pub kind: SioPacketKind,
    pub attachments: usize,
    pub nsp: String,
    pub id: Option<u64>,
    pub data: Option<Value>,
}

impl SioPacket {
    pub fn connect(nsp: &str, data: Option<Value>) -> Self {
        Self {
            kind: SioPacketKind::Connect,
            attachments: 0,
            nsp: normalize_nsp(nsp),
            id: None,
            data,
        }
    }

    pub fn connect_error(nsp: &str, message: &str) -> Self {
        Self {
            kind: SioPacketKind::ConnectError,
            attachments: 0,
            nsp: normalize_nsp(nsp),
            id: None,
            data: Some(json!({ "message": message })),
        }
    }

    pub fn event(nsp: &str, id: Option<u64>, event_name: &str, args: Vec<Value>) -> Self {
        let mut arr = Vec::with_capacity(1 + args.len());
        arr.push(Value::String(event_name.to_string()));
        arr.extend(args);
        Self {
            kind: SioPacketKind::Event,
            attachments: 0,
            nsp: normalize_nsp(nsp),
            id,
            data: Some(Value::Array(arr)),
        }
    }

    pub fn ack(nsp: &str, id: u64, values: Vec<Value>) -> Self {
        Self {
            kind: SioPacketKind::Ack,
            attachments: 0,
            nsp: normalize_nsp(nsp),
            id: Some(id),
            data: Some(Value::Array(values)),
        }
    }

    pub fn decode(raw: &str) -> Result<Self, &'static str> {
        let mut chars = raw.chars();
        let Some(kind_char) = chars.next() else {
            return Err("empty Socket.IO packet");
        };
        let kind = SioPacketKind::from_char(kind_char)?;
        let mut rest = chars.as_str();

        let attachments = if kind.has_attachments() {
            let Some((cnt_s, after)) = rest.split_once('-') else {
                return Err("missing binary attachment separator '-'");
            };
            let cnt = cnt_s
                .parse::<usize>()
                .map_err(|_| "invalid binary attachment count")?;
            if cnt > 16 {
                return Err("too many binary attachments");
            }
            rest = after;
            cnt
        } else {
            0
        };

        let nsp = if rest.starts_with('/') {
            if let Some((path, after)) = rest.split_once(',') {
                rest = after;
                normalize_nsp(path)
            } else {
                let p = normalize_nsp(rest);
                rest = "";
                p
            }
        } else {
            "/".into()
        };

        let id_end = rest.bytes().take_while(|b| b.is_ascii_digit()).count();
        let id = if id_end > 0 {
            let parsed = rest[..id_end]
                .parse::<u64>()
                .map_err(|_| "invalid Socket.IO ack id")?;
            rest = &rest[id_end..];
            Some(parsed)
        } else {
            None
        };

        let data = if rest.is_empty() {
            None
        } else {
            Some(
                serde_json::from_str::<Value>(rest)
                    .map_err(|_| "invalid Socket.IO JSON payload")?,
            )
        };

        Ok(Self {
            kind,
            attachments,
            nsp,
            id,
            data,
        })
    }

    pub fn encode(&self) -> String {
        let mut out = String::new();
        out.push(char::from(b'0' + (self.kind as u8)));
        if self.kind.has_attachments() {
            out.push_str(&self.attachments.to_string());
            out.push('-');
        }
        let nsp = normalize_nsp(&self.nsp);
        if nsp != "/" {
            out.push_str(&nsp);
            out.push(',');
        }
        if let Some(id) = self.id {
            out.push_str(&id.to_string());
        }
        if let Some(ref data) = self.data {
            out.push_str(&data.to_string());
        }
        out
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

pub fn extract_placeholders_len(value: &Value) -> usize {
    match value {
        Value::Object(map) => {
            if map.get("_placeholder").and_then(Value::as_bool) == Some(true) {
                return 1;
            }
            map.values().map(extract_placeholders_len).sum()
        }
        Value::Array(items) => items.iter().map(extract_placeholders_len).sum(),
        _ => 0,
    }
}

pub fn resolve_binary_placeholder(value: &Value, binaries: &[Vec<u8>]) -> Option<Vec<u8>> {
    let map = value.as_object()?;
    if map.get("_placeholder").and_then(Value::as_bool) == Some(true) {
        let num = map.get("num").and_then(Value::as_u64)? as usize;
        return binaries.get(num).cloned();
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn socketio_v5_namespace_ack_and_binary_event_roundtrip() {
        let pkt = SioPacket::decode(r#"2/studio-live,42["studio:join",{"workId":"w1"}]"#).unwrap();
        assert_eq!(pkt.kind, SioPacketKind::Event);
        assert_eq!(pkt.nsp, "/studio-live");
        assert_eq!(pkt.id, Some(42));
        let (ev, args) = pkt.event_name_and_args().unwrap();
        assert_eq!(ev, "studio:join");
        assert_eq!(args[0]["workId"], json!("w1"));
        assert_eq!(
            pkt.encode(),
            r#"2/studio-live,42["studio:join",{"workId":"w1"}]"#
        );

        let bin_pkt = SioPacket::decode(
            r#"51-/studio-live-collab,["studio:crdt:binary:update",{"envelope":{"_placeholder":true,"num":0}}]"#,
        )
        .unwrap();
        assert_eq!(bin_pkt.kind, SioPacketKind::BinaryEvent);
        assert_eq!(bin_pkt.attachments, 1);
        assert_eq!(bin_pkt.nsp, "/studio-live-collab");
        assert_eq!(extract_placeholders_len(bin_pkt.data.as_ref().unwrap()), 1);
    }
}
