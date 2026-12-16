#![forbid(unsafe_code)]
//! Engine.IO v4 패킷 코덱 (Open, Close, Ping, Pong, Message, Upgrade, Noop).

use serde::{Deserialize, Serialize};

pub const EIO_PROTOCOL_NUMBER: u8 = 4;
pub const EIO_PING_INTERVAL_MS: u64 = 25_000;
pub const EIO_PING_TIMEOUT_MS: u64 = 20_000;
pub const EIO_MAX_PAYLOAD_BYTES: usize = 16 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EioOpenHandshake {
    pub sid: String,
    pub upgrades: Vec<String>,
    pub ping_interval: u64,
    pub ping_timeout: u64,
    pub max_payload: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EioPacket {
    Open(EioOpenHandshake),
    Close,
    Ping(String),
    Pong(String),
    Message(String),
    Upgrade,
    Noop,
}

impl EioPacket {
    pub fn decode_text(raw: &str) -> Result<Self, &'static str> {
        let mut chars = raw.chars();
        let Some(tag) = chars.next() else {
            return Err("empty Engine.IO packet");
        };
        let rest = chars.as_str();
        match tag {
            '0' => {
                let open: EioOpenHandshake =
                    serde_json::from_str(rest).map_err(|_| "invalid EIO OPEN json")?;
                Ok(Self::Open(open))
            }
            '1' => Ok(Self::Close),
            '2' => Ok(Self::Ping(rest.to_string())),
            '3' => Ok(Self::Pong(rest.to_string())),
            '4' => Ok(Self::Message(rest.to_string())),
            '5' => Ok(Self::Upgrade),
            '6' => Ok(Self::Noop),
            _ => Err("unknown Engine.IO packet type"),
        }
    }

    pub fn encode_text(&self) -> String {
        match self {
            Self::Open(open) => {
                let body = serde_json::to_string(open).unwrap_or_else(|_| "{}".into());
                format!("0{body}")
            }
            Self::Close => "1".into(),
            Self::Ping(data) => format!("2{data}"),
            Self::Pong(data) => format!("3{data}"),
            Self::Message(data) => format!("4{data}"),
            Self::Upgrade => "5".into(),
            Self::Noop => "6".into(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_io_open_ping_pong_message_roundtrip() {
        let open = EioPacket::Open(EioOpenHandshake {
            sid: "sid_123".into(),
            upgrades: vec![],
            ping_interval: EIO_PING_INTERVAL_MS,
            ping_timeout: EIO_PING_TIMEOUT_MS,
            max_payload: EIO_MAX_PAYLOAD_BYTES,
        });
        let wire = open.encode_text();
        assert!(wire.starts_with("0{"));
        assert_eq!(EioPacket::decode_text(&wire).unwrap(), open);
        assert_eq!(
            EioPacket::decode_text("2probe").unwrap(),
            EioPacket::Ping("probe".into())
        );
        assert_eq!(
            EioPacket::decode_text("3").unwrap(),
            EioPacket::Pong(String::new())
        );
        assert_eq!(
            EioPacket::decode_text("440/studio-live,").unwrap(),
            EioPacket::Message("40/studio-live,".into())
        );
    }
}
