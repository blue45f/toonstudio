#![forbid(unsafe_code)]
//! 실시간 양방향 `TSCR` (`TSHB` · `TSH1` · `TSHT`) 바이너리 스트로크 브로드캐스트 브로커.
//!
//! - 순수 RFC 6455 바이너리 WebSocket(`/api/studio/strokes/ws?roomId=...`, `OpCode::Binary` 제로 JSON 헤더) 구독자와
//!   Socket.IO v5(`/studio-live`, `studio:strokes:tscr` 바이너리 첨부 이벤트) 피어를 단일 팬아웃 경로로 통합한다.
//! - 발신자 자신(`except_session_id`)에 대한 에코를 서버 단에서 차단해 대역폭 낭비와 중복 타일 디코딩을 방지한다.

use bytes::Bytes;
use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;

use crate::realtime::crdt_bridge::{unwrap_tscr_stroke_wire, wrap_stroke_wire_in_tscr_envelope};
use crate::realtime::sio::sink::ClientSink;
use crate::realtime::ws::frame::{encode_server_frame, OpCode};

pub const STUDIO_STROKES_WS_PATH: &str = "/api/studio/strokes/ws";

#[derive(Clone)]
struct RawWsSubscriber {
    session_id: String,
    work_id: String,
    actor_id: String,
}

#[derive(Default)]
struct BrokerInner {
    by_session: HashMap<String, RawWsSubscriber>,
    by_room: HashMap<String, BTreeMap<String, ClientSink>>,
}

pub struct TscrStrokeStreamBroker {
    inner: Mutex<BrokerInner>,
}

impl Default for TscrStrokeStreamBroker {
    fn default() -> Self {
        Self::new()
    }
}

impl TscrStrokeStreamBroker {
    pub fn new() -> Self {
        Self {
            inner: Mutex::new(BrokerInner::default()),
        }
    }

    pub fn register_raw_ws_subscriber(
        &self,
        session_id: &str,
        work_id: &str,
        actor_id: &str,
        sink: ClientSink,
    ) {
        let trimmed_work = work_id.trim();
        if session_id.is_empty() || trimmed_work.is_empty() {
            return;
        }
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        if let Some(prev) = guard.by_session.remove(session_id) {
            if let Some(room_map) = guard.by_room.get_mut(&prev.work_id) {
                room_map.remove(session_id);
                if room_map.is_empty() {
                    guard.by_room.remove(&prev.work_id);
                }
            }
        }
        guard.by_session.insert(
            session_id.to_string(),
            RawWsSubscriber {
                session_id: session_id.to_string(),
                work_id: trimmed_work.to_string(),
                actor_id: actor_id.to_string(),
            },
        );
        guard
            .by_room
            .entry(trimmed_work.to_string())
            .or_default()
            .insert(session_id.to_string(), sink);
    }

    pub fn unregister_raw_ws_subscriber(&self, session_id: &str) {
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        if let Some(sub) = guard.by_session.remove(session_id) {
            if let Some(room_map) = guard.by_room.get_mut(&sub.work_id) {
                room_map.remove(&sub.session_id);
                if room_map.is_empty() {
                    guard.by_room.remove(&sub.work_id);
                }
            }
        }
    }

    pub fn subscriber_work_and_actor(&self, session_id: &str) -> Option<(String, String)> {
        let guard = self.inner.lock().ok()?;
        let sub = guard.by_session.get(session_id)?;
        Some((sub.work_id.clone(), sub.actor_id.clone()))
    }

    pub fn room_raw_subscriber_count(&self, work_id: &str) -> usize {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.by_room.get(work_id.trim()).map(BTreeMap::len))
            .unwrap_or(0)
    }

    /// 지정 `work_id`에 연결된 모든 순수 바이너리 WebSocket 피어(발신 세션 제외)에게 `OpCode::Binary` `TSCR` 프레임을 전송한다.
    /// `BrokerInner` 락과 `creator_state.inner.read()` 중첩을 제거하고, RFC 6455 프레임을 `Bytes`로 1회만 사전 인코딩한다.
    pub fn fanout_raw_ws_tscr(
        &self,
        work_id: &str,
        tscr_bytes: &[u8],
        except_session_id: Option<&str>,
        creator_state: &crate::routes::creator_studio_store::CreatorStudioState,
    ) -> usize {
        self.fanout_raw_ws_tscr_with_mode(
            work_id,
            tscr_bytes,
            except_session_id,
            false,
            None,
            creator_state,
        )
    }

    /// `pg17_active == true`일 때는 인메모리 상태를 절대 읽지 않고 단일 잠금 없는 PG17 배치 `SELECT`로
    /// 허용된 수신자만 선별한다. DB 풀이 없거나 장애가 나면 fail-closed(`0`)로 차단한다.
    pub fn fanout_raw_ws_tscr_with_mode(
        &self,
        work_id: &str,
        tscr_bytes: &[u8],
        except_session_id: Option<&str>,
        pg17_active: bool,
        pg_rw: Option<&crate::pg_rw::PgRwPool>,
        creator_state: &crate::routes::creator_studio_store::CreatorStudioState,
    ) -> usize {
        let candidates: Vec<(String, String, ClientSink)> = {
            let Ok(guard) = self.inner.lock() else {
                return 0;
            };
            let Some(room_map) = guard.by_room.get(work_id.trim()) else {
                return 0;
            };
            room_map
                .iter()
                .filter(|(sid, _)| except_session_id != Some(sid.as_str()))
                .filter_map(|(sid, sink)| {
                    let sub = guard.by_session.get(sid)?;
                    Some((sub.actor_id.clone(), sub.work_id.clone(), sink.clone()))
                })
                .collect()
        };
        if candidates.is_empty() {
            return 0;
        }
        let targets: Vec<ClientSink> = if pg17_active {
            let Some(pool) = pg_rw else {
                return 0;
            };
            let actor_ids: Vec<String> = candidates.iter().map(|(a, _, _)| a.clone()).collect();
            let Ok(allowed) = crate::routes::studio_stroke_access::filter_authorized_actors_pg17(
                pool,
                work_id.trim(),
                &actor_ids,
                false,
            ) else {
                return 0;
            };
            candidates
                .into_iter()
                .filter_map(|(actor_id, _, sink)| allowed.contains(&actor_id).then_some(sink))
                .collect()
        } else {
            let Ok(guard) = creator_state.inner.read() else {
                return 0;
            };
            candidates
                .into_iter()
                .filter_map(|(actor_id, work_id, sink)| {
                    crate::routes::studio_stroke_access::has_access_locked(
                        &guard, &actor_id, &work_id, false,
                    )
                    .then_some(sink)
                })
                .collect()
        };
        if targets.is_empty() {
            return 0;
        }
        let ws_wire = Bytes::from(encode_server_frame(OpCode::Binary, tscr_bytes));
        let raw_payload = Bytes::copy_from_slice(tscr_bytes);
        let mut delivered = 0usize;
        for sink in targets {
            if sink.send_preencoded_binary(&ws_wire, &raw_payload) {
                delivered += 1;
            }
        }
        delivered
    }
}

/// 원시 스트로크 바이트(`TSHB` · `TSH1` · `TSHT`) 또는 이미 포장된 `TSCR` 바이트를 정규화해
/// `(tscr_envelope_bytes, inner_stroke_wire_bytes)` 쌍으로 반환한다.
pub fn normalize_to_tscr_and_inner(raw: &[u8]) -> Result<(Vec<u8>, Vec<u8>), String> {
    if raw.len() >= 24 && &raw[0..4] == b"TSCR" {
        let inner = unwrap_tscr_stroke_wire(raw).map_err(|e| e.to_string())?;
        Ok((raw.to_vec(), inner))
    } else {
        let tscr = wrap_stroke_wire_in_tscr_envelope(raw).map_err(|e| e.to_string())?;
        Ok((tscr, raw.to_vec()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use bytes::Bytes;
    use serde_json::json;
    use std::collections::VecDeque;
    use std::sync::Arc;
    use studio_crdt_sync_kernel::{
        encode_raw_tsh1_frame, encode_tshb_wire_batch, verify_and_decode_tshb_wire_batch,
        verify_and_decode_tsht_tombstone_wire, TshbBatchEntryInput, TSHB_WIRE_MAGIC,
        TSHT_WIRE_MAGIC,
    };

    use crate::aes_gcm::sign_session_jwt;
    use crate::config::ServerConfig;
    use crate::crypto::unix_timestamp_ms;
    use crate::http_types::{parse_request_target, HttpMethod, HttpRequest, ResponseBody};
    use crate::realtime::sio::packet::SioPacket;
    use crate::routes::{dispatch_request, CoreState};

    fn make_polling_sink() -> ClientSink {
        ClientSink::Polling(Arc::new(Mutex::new(VecDeque::new())))
    }

    fn authed_req(
        method: HttpMethod,
        target: &str,
        body: Vec<u8>,
        state: &CoreState,
    ) -> HttpRequest {
        let (path, normalized_lower_path, raw_query, query) = parse_request_target(target);
        let token = sign_session_jwt(
            "demo-artist-01",
            1,
            &state.config.auth_session_secret,
            unix_timestamp_ms(),
        );
        let mut headers = vec![
            ("x-user-id".to_string(), token),
            (
                "content-type".to_string(),
                "application/octet-stream".to_string(),
            ),
        ];
        if method.is_csrf_protected() {
            headers.push(("origin".to_string(), "http://localhost:5173".to_string()));
        }
        HttpRequest {
            method,
            raw_target: target.to_string(),
            path,
            normalized_lower_path,
            raw_query,
            query,
            headers,
            body: Bytes::from(body),
        }
    }

    #[test]
    fn tscr_broadcast_limits_raw_strokes_to_authorized_peers() {
        let config = ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::new(config);
        crate::routes::studio_stroke_access::seed_work(
            &state.creator_studio,
            "work-collab-99",
            "artist-b",
        );

        // 피어 B: 순수 바이너리 WebSocket(`/api/studio/strokes/ws`) 구독자
        let sink_b = make_polling_sink();
        state.realtime_hub.stroke_stream.register_raw_ws_subscriber(
            "ws_peer_b",
            "work-collab-99",
            "artist-b",
            sink_b.clone(),
        );

        // 피어 C: Socket.IO `/studio-live` 룸 참여자
        let sink_c = make_polling_sink();
        state
            .realtime_hub
            .open_eio_session("eio_peer_c", sink_c.clone());
        state.realtime_hub.handle_sio_packet(
            "eio_peer_c",
            SioPacket::connect("/studio-live", Some(json!({ "userId": "artist-c" }))),
            &[],
        );
        state.realtime_hub.handle_sio_packet(
            "eio_peer_c",
            SioPacket::event(
                "/studio-live",
                Some(1),
                "studio:join",
                vec![json!({ "workId": "work-collab-99", "userName": "채색담당C" })],
            ),
            &[],
        );
        let _ = sink_c.drain_raw_binary_frames();

        // 작가 A가 확정 획 배치를 커밋하면 WAL 영속화와 동시에 권한이 확인된 피어 B에만 원본 바이너리를 전송한다.
        let f1 = encode_raw_tsh1_frame((12_000_u64 << 16) | 1, 77, 2, 16, &[0x04, 0x08, 0x0c]);
        let tshb = encode_tshb_wire_batch(
            0,
            &[TshbBatchEntryInput {
                material_domain_id: "cut-05:km38-material",
                stroke_id: "st-live-1",
                fencing_epoch: 3,
                tsh1_bytes: &f1,
            }],
        )
        .unwrap();

        let post_res = dispatch_request(
            &authed_req(
                HttpMethod::Post,
                "/api/studio/strokes/tsh1?roomId=work-collab-99&materialDomainId=cut-05:km38-material",
                tshb,
                &state,
            ),
            &state,
        );
        assert_eq!(post_res.status, 200);
        let post_body: serde_json::Value = match post_res.body {
            ResponseBody::Bytes(b) => serde_json::from_slice(&b).unwrap(),
            _ => panic!("expected json receipt"),
        };
        assert_eq!(post_body["broadcastPeers"], 1);

        // 피어 B 수신 검증: 순수 TSCR[TSHB] 바이너리 프레임
        let frames_b = sink_b.drain_raw_binary_frames().unwrap();
        assert_eq!(frames_b.len(), 1);
        assert_eq!(&frames_b[0][0..4], b"TSCR");
        let inner_b = unwrap_tscr_stroke_wire(&frames_b[0]).unwrap();
        assert_eq!(&inner_b[0..4], &TSHB_WIRE_MAGIC);
        let (_, entries_b) = verify_and_decode_tshb_wire_batch(&inner_b).unwrap();
        assert_eq!(entries_b.len(), 1);
        assert_eq!(entries_b[0].stroke_id, "st-live-1");

        // 기존 Socket.IO 룸은 원본 스트로크 수신 권한을 증명하지 않는다.
        assert!(sink_c.drain_raw_binary_frames().unwrap().is_empty());

        // 작가 A가 Undo(DELETE) 실행 시 무JSON TSCR[TSHT] 바이너리 Tombstone이 권한이 확인된 피어 B에 전송된다.
        let del_res = dispatch_request(
            &authed_req(
                HttpMethod::Delete,
                &format!(
                    "/api/studio/strokes/tsh1?roomId=work-collab-99&materialDomainId=cut-05:km38-material&strokeId=st-live-1&fencingEpoch=3&actorId=77&hlc={}",
                    (12_500_u64 << 16) | 2
                ),
                Vec::new(),
                &state,
            ),
            &state,
        );
        assert_eq!(del_res.status, 200);

        let tomb_frames_b = sink_b.drain_raw_binary_frames().unwrap();
        assert_eq!(tomb_frames_b.len(), 1);
        let inner_tomb = unwrap_tscr_stroke_wire(&tomb_frames_b[0]).unwrap();
        assert_eq!(&inner_tomb[0..4], &TSHT_WIRE_MAGIC);
        let parsed_tomb = verify_and_decode_tsht_tombstone_wire(&inner_tomb).unwrap();
        assert_eq!(parsed_tomb.stroke_id, "st-live-1");
        assert_eq!(parsed_tomb.material_domain_id, "cut-05:km38-material");
        assert_eq!(parsed_tomb.fencing_epoch, 3);
    }

    #[test]
    fn preencoded_broadcast_fans_out_identical_ws_wire_bytes_to_multiple_peers() {
        use std::io::Read;
        use std::net::{TcpListener, TcpStream};
        use std::sync::{Arc, Mutex};
        use std::time::Duration;
        use crate::realtime::ws::frame::{encode_server_frame, OpCode};

        let make_ws_pair = || {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            let client = TcpStream::connect(addr).unwrap();
            let (server, _) = listener.accept().unwrap();
            client.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
            (ClientSink::WebSocket(Arc::new(Mutex::new(server))), client)
        };

        let config = ServerConfig::from_env_map(|_| None).unwrap();
        let state = CoreState::new(config);
        crate::routes::studio_stroke_access::seed_work(
            &state.creator_studio,
            "work-fanout-1",
            "artist-b",
        );

        let (ws_owner, mut rx_owner) = make_ws_pair();
        let (ws_b, mut rx_b) = make_ws_pair();
        let (ws_sender, mut rx_sender) = make_ws_pair();
        let polling_d = make_polling_sink();
        let (ws_unauth, mut rx_unauth) = make_ws_pair();

        state.realtime_hub.stroke_stream.register_raw_ws_subscriber(
            "ws_owner",
            "work-fanout-1",
            "demo-artist-01",
            ws_owner,
        );
        state.realtime_hub.stroke_stream.register_raw_ws_subscriber(
            "ws_b",
            "work-fanout-1",
            "artist-b",
            ws_b,
        );
        state.realtime_hub.stroke_stream.register_raw_ws_subscriber(
            "ws_sender",
            "work-fanout-1",
            "demo-artist-01",
            ws_sender,
        );
        state.realtime_hub.stroke_stream.register_raw_ws_subscriber(
            "ws_d",
            "work-fanout-1",
            "artist-b",
            polling_d.clone(),
        );
        state.realtime_hub.stroke_stream.register_raw_ws_subscriber(
            "ws_u",
            "work-fanout-1",
            "stranger",
            ws_unauth,
        );

        let f1 = encode_raw_tsh1_frame((13_000_u64 << 16) | 1, 88, 2, 16, &[0x11, 0x22, 0x33]);
        let tshb = encode_tshb_wire_batch(
            0,
            &[TshbBatchEntryInput {
                material_domain_id: "cut-01:ink",
                stroke_id: "st-fanout-1",
                fencing_epoch: 5,
                tsh1_bytes: &f1,
            }],
        )
        .unwrap();
        let tscr = wrap_stroke_wire_in_tscr_envelope(&tshb).unwrap();
        let expected_wire = encode_server_frame(OpCode::Binary, &tscr);

        let sent = state.realtime_hub.stroke_stream.fanout_raw_ws_tscr(
            "work-fanout-1",
            &tscr,
            Some("ws_sender"),
            &state.creator_studio,
        );
        assert_eq!(sent, 3);

        let mut buf_owner = vec![0_u8; expected_wire.len()];
        let mut buf_b = vec![0_u8; expected_wire.len()];
        rx_owner.read_exact(&mut buf_owner).unwrap();
        rx_b.read_exact(&mut buf_b).unwrap();
        assert_eq!(buf_owner, expected_wire);
        assert_eq!(buf_b, expected_wire);

        let poll_frames = polling_d.drain_raw_binary_frames().unwrap();
        assert_eq!(poll_frames.len(), 1);
        assert_eq!(poll_frames[0], tscr);

        rx_sender
            .set_read_timeout(Some(Duration::from_millis(80)))
            .unwrap();
        rx_unauth
            .set_read_timeout(Some(Duration::from_millis(80)))
            .unwrap();
        let mut ubuf = [0_u8; 8];
        assert!(rx_sender.read(&mut ubuf).is_err());
        assert!(rx_unauth.read(&mut ubuf).is_err());
    }
}
