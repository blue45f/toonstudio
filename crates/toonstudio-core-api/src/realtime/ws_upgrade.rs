#![forbid(unsafe_code)]
//! HTTP WebSocket 업그레이드 판정 및 프록시 터널 동시 연결 상한 상수.

use crate::http_types::{HttpMethod, HttpRequest};

pub(crate) const MAX_WS_TUNNELS: usize = 256;

pub(crate) fn has_websocket_upgrade_headers(req: &HttpRequest) -> bool {
    let has_ws_upgrade = req
        .single_header("upgrade")
        .is_some_and(|v| v.trim().eq_ignore_ascii_case("websocket"));
    let has_conn_upgrade = req.headers.iter().any(|(k, v)| {
        k == "connection"
            && v.split(',')
                .any(|tok| tok.trim().eq_ignore_ascii_case("upgrade"))
    });
    has_ws_upgrade && has_conn_upgrade
}

pub fn is_websocket_upgrade_request(req: &HttpRequest) -> bool {
    if req.method != HttpMethod::Get {
        return false;
    }
    let path = req.normalized_lower_path.as_str();
    if path != "/studio-live"
        && !path.starts_with("/studio-live/")
        && path != "/studio-live-collab"
        && !path.starts_with("/studio-live-collab/")
        && path != "/api/studio/strokes/ws"
    {
        return false;
    }
    has_websocket_upgrade_headers(req)
}
