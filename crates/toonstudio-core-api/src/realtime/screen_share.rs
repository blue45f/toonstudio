#![forbid(unsafe_code)]
//! 실시간 작업실 화면 공유(`studio:screen:{set,announce,request,access,stop}`) 핸들러.

use serde_json::{json, Value};

use crate::crypto::format_iso8601_utc;
use crate::realtime::signal::relay::room_key_for_work;
use crate::realtime::native_wire::NativePacket;
use crate::realtime::room_types::{
    ack_err, ack_ok, parse_bounded_identifier, parse_strict_bool, require_strict_object,
    ActiveScreenShare, MAX_CONNECTION_ID_LEN, MAX_SCREEN_SHARE_ID_LEN, MAX_SCREEN_SHARE_LABEL_LEN,
    MAX_WORK_ID_LEN,
};
use crate::realtime::screen_voice::{consume_user_rate_limit, room_members};
use crate::realtime::hub::{HubInner, RealtimeHub};
use crate::realtime::sink::{ClientSink, OutboundFrame};

const SCREEN_SET_RATE_LIMIT: usize = 30;
const SCREEN_ANNOUNCE_RATE_LIMIT: usize = 30;
const SCREEN_REQUEST_RATE_LIMIT: usize = 60;
const SCREEN_ACCESS_RATE_LIMIT: usize = 60;
const SCREEN_STOP_RATE_LIMIT: usize = 30;
const MINUTE_WINDOW_MS: u64 = 60_000;

pub(crate) fn handle_screen_set_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some(obj) = require_strict_object(payload, &["workId", "sharing"]) else {
        return ack_err("invalid_payload", "화면 공유 상태가 올바르지 않아요.");
    };
    let (Some(work_id), Some(sharing)) = (
        parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN),
        parse_strict_bool(obj.get("sharing")),
    ) else {
        return ack_err("invalid_payload", "화면 공유 상태가 올바르지 않아요.");
    };
    if !consume_user_rate_limit(
        guard,
        conn_id,
        "screen-set",
        SCREEN_SET_RATE_LIMIT,
        MINUTE_WINDOW_MS,
        now_ms,
    ) {
        return ack_err("rate_limited", "화면 공유 상태 갱신이 너무 많아요.");
    }
    let room_key = room_key_for_work(&work_id);
    let (nsp, display_name, stopped_share, safe_participant) = {
        let Some(conn) = guard.connections.get_mut(conn_id) else {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        };
        if !conn.rooms.contains(&room_key) {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        }
        let active_share = if sharing {
            None
        } else {
            let matches_work = conn
                .meta
                .active_screen_share
                .as_ref()
                .is_some_and(|s| s.work_id == work_id);
            if matches_work {
                conn.meta.active_screen_share.take()
            } else {
                None
            }
        };
        conn.meta.sharing_screen = sharing;
        conn.meta.updated_at = format_iso8601_utc(now_ms);
        let safe = conn.meta.public_participant_json(conn_id, &conn.display_name);
        (conn.nsp.clone(), conn.display_name.clone(), active_share, safe)
    };
    let members = room_members(guard, &room_key);
    if let Some(share) = stopped_share {
        let stop_ev = NativePacket::event(
            &nsp,
            None,
            "studio:screen:stop",
            vec![json!({
                "fromConnectionId": conn_id,
                "fromName": display_name,
                "shareId": share.share_id,
            })],
        );
        RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, stop_ev, outgoing);
    }
    let presence_ev =
        NativePacket::event(&nsp, None, "studio:presence:update", vec![safe_participant.clone()]);
    RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, presence_ev, outgoing);
    ack_ok(json!({ "participant": safe_participant }))
}

pub(crate) fn handle_screen_announce_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some(obj) = require_strict_object(payload, &["workId", "shareId", "label"]) else {
        return ack_err("invalid_payload", "화면 공유 안내 정보가 올바르지 않아요.");
    };
    let (Some(work_id), Some(share_id), Some(label)) = (
        parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN),
        parse_bounded_identifier(obj.get("shareId"), MAX_SCREEN_SHARE_ID_LEN),
        parse_bounded_identifier(obj.get("label"), MAX_SCREEN_SHARE_LABEL_LEN),
    ) else {
        return ack_err("invalid_payload", "화면 공유 안내 정보가 올바르지 않아요.");
    };
    if !consume_user_rate_limit(
        guard,
        conn_id,
        "screen-announce",
        SCREEN_ANNOUNCE_RATE_LIMIT,
        MINUTE_WINDOW_MS,
        now_ms,
    ) {
        return ack_err("rate_limited", "화면 공유 안내 전송이 너무 많아요.");
    }
    let room_key = room_key_for_work(&work_id);
    let (nsp, display_name, previous_share, safe_participant) = {
        let Some(conn) = guard.connections.get_mut(conn_id) else {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        };
        if !conn.rooms.contains(&room_key) {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        }
        let prev = conn.meta.active_screen_share.replace(ActiveScreenShare {
            work_id: work_id.clone(),
            connection_id: conn_id.to_string(),
            share_id: share_id.clone(),
            label: label.clone(),
        });
        conn.meta.sharing_screen = true;
        conn.meta.updated_at = format_iso8601_utc(now_ms);
        let safe = conn.meta.public_participant_json(conn_id, &conn.display_name);
        (conn.nsp.clone(), conn.display_name.clone(), prev, safe)
    };
    let members = room_members(guard, &room_key);
    let presence_ev = NativePacket::event(&nsp, None, "studio:presence:update", vec![safe_participant]);
    RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, presence_ev, outgoing);
    if let Some(prev) = previous_share.filter(|s| s.share_id != share_id) {
        let stop_ev = NativePacket::event(
            &nsp,
            None,
            "studio:screen:stop",
            vec![json!({
                "fromConnectionId": conn_id,
                "fromName": display_name,
                "shareId": prev.share_id,
            })],
        );
        RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, stop_ev, outgoing);
    }
    let announce_ev = NativePacket::event(
        &nsp,
        None,
        "studio:screen:announce",
        vec![json!({
            "fromConnectionId": conn_id,
            "fromName": display_name,
            "shareId": share_id,
            "label": label,
        })],
    );
    RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, announce_ev, outgoing);
    ack_ok(json!({ "delivered": true }))
}

pub(crate) fn handle_screen_request_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    verified_remote_target: Option<&(String, String)>,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some(obj) = require_strict_object(payload, &["workId", "targetConnectionId", "shareId"])
    else {
        return ack_err("invalid_payload", "화면 공유 접근 요청이 올바르지 않아요.");
    };
    let (Some(work_id), Some(target_id), Some(share_id)) = (
        parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN),
        parse_bounded_identifier(obj.get("targetConnectionId"), MAX_CONNECTION_ID_LEN),
        parse_bounded_identifier(obj.get("shareId"), MAX_SCREEN_SHARE_ID_LEN),
    ) else {
        return ack_err("invalid_payload", "화면 공유 접근 요청이 올바르지 않아요.");
    };
    if !consume_user_rate_limit(
        guard,
        conn_id,
        "screen-request",
        SCREEN_REQUEST_RATE_LIMIT,
        MINUTE_WINDOW_MS,
        now_ms,
    ) {
        return ack_err("rate_limited", "화면 공유 접근 요청이 너무 많아요.");
    }
    let (nsp, display_name) = match verify_same_room_target(
        guard,
        conn_id,
        &work_id,
        &target_id,
        verified_remote_target,
        "본인에게 화면 공유 접근을 요청할 수 없어요.",
    ) {
        Ok(sender) => sender,
        Err(err) => return err,
    };
    let ev = NativePacket::event(
        &nsp,
        None,
        "studio:screen:request",
        vec![json!({
            "fromConnectionId": conn_id,
            "fromName": display_name,
            "shareId": share_id,
        })],
    );
    RealtimeHub::queue_targets_broadcast(guard, &room_key_for_work(&work_id), &[target_id], None, ev, outgoing);
    ack_ok(json!({ "delivered": true }))
}

pub(crate) fn handle_screen_access_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    verified_remote_target: Option<&(String, String)>,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some(obj) =
        require_strict_object(payload, &["workId", "targetConnectionId", "shareId", "decision"])
    else {
        return ack_err("invalid_payload", "화면 공유 접근 결정이 올바르지 않아요.");
    };
    let (Some(work_id), Some(target_id), Some(share_id), Some(decision)) = (
        parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN),
        parse_bounded_identifier(obj.get("targetConnectionId"), MAX_CONNECTION_ID_LEN),
        parse_bounded_identifier(obj.get("shareId"), MAX_SCREEN_SHARE_ID_LEN),
        obj.get("decision")
            .and_then(Value::as_str)
            .filter(|d| matches!(*d, "approved" | "rejected" | "ended")),
    ) else {
        return ack_err("invalid_payload", "화면 공유 접근 결정이 올바르지 않아요.");
    };
    if !consume_user_rate_limit(
        guard,
        conn_id,
        "screen-access",
        SCREEN_ACCESS_RATE_LIMIT,
        MINUTE_WINDOW_MS,
        now_ms,
    ) {
        return ack_err("rate_limited", "화면 공유 접근 결정 전송이 너무 많아요.");
    }
    let (nsp, display_name) = match verify_same_room_target(
        guard,
        conn_id,
        &work_id,
        &target_id,
        verified_remote_target,
        "본인에게 화면 공유 접근 결정을 보낼 수 없어요.",
    ) {
        Ok(sender) => sender,
        Err(err) => return err,
    };
    let ev = NativePacket::event(
        &nsp,
        None,
        "studio:screen:access",
        vec![json!({
            "fromConnectionId": conn_id,
            "fromName": display_name,
            "shareId": share_id,
            "decision": decision,
        })],
    );
    RealtimeHub::queue_targets_broadcast(guard, &room_key_for_work(&work_id), &[target_id], None, ev, outgoing);
    ack_ok(json!({ "delivered": true }))
}

pub(crate) fn handle_screen_stop_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some(obj) = require_strict_object(payload, &["workId", "shareId"]) else {
        return ack_err("invalid_payload", "화면 공유 종료 정보가 올바르지 않아요.");
    };
    let (Some(work_id), Some(share_id)) = (
        parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN),
        parse_bounded_identifier(obj.get("shareId"), MAX_SCREEN_SHARE_ID_LEN),
    ) else {
        return ack_err("invalid_payload", "화면 공유 종료 정보가 올바르지 않아요.");
    };
    if !consume_user_rate_limit(
        guard,
        conn_id,
        "screen-stop",
        SCREEN_STOP_RATE_LIMIT,
        MINUTE_WINDOW_MS,
        now_ms,
    ) {
        return ack_err("rate_limited", "화면 공유 종료 전송이 너무 많아요.");
    }
    let room_key = room_key_for_work(&work_id);
    let (nsp, display_name, should_notify, safe_participant) = {
        let Some(conn) = guard.connections.get_mut(conn_id) else {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        };
        if !conn.rooms.contains(&room_key) {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        }
        // 이전 화면 공유 수명주기의 지연 종료 요청이 현재 공유를 덮어쓰지 않도록 무시한다.
        if conn
            .meta
            .active_screen_share
            .as_ref()
            .is_some_and(|s| s.work_id == work_id && s.share_id != share_id)
        {
            return ack_ok(json!({ "delivered": true }));
        }
        let had_active = if conn
            .meta
            .active_screen_share
            .as_ref()
            .is_some_and(|s| s.work_id == work_id)
        {
            conn.meta.active_screen_share.take().is_some()
        } else {
            false
        };
        let notify = had_active || conn.meta.sharing_screen;
        conn.meta.sharing_screen = false;
        conn.meta.updated_at = format_iso8601_utc(now_ms);
        let safe = conn.meta.public_participant_json(conn_id, &conn.display_name);
        (conn.nsp.clone(), conn.display_name.clone(), notify, safe)
    };
    let members = room_members(guard, &room_key);
    let presence_ev = NativePacket::event(&nsp, None, "studio:presence:update", vec![safe_participant]);
    RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, presence_ev, outgoing);
    if should_notify {
        let stop_ev = NativePacket::event(
            &nsp,
            None,
            "studio:screen:stop",
            vec![json!({
                "fromConnectionId": conn_id,
                "fromName": display_name,
                "shareId": share_id,
            })],
        );
        RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, stop_ev, outgoing);
    }
    ack_ok(json!({ "delivered": true }))
}

fn verify_same_room_target(
    guard: &HubInner,
    conn_id: &str,
    work_id: &str,
    target_id: &str,
    verified_remote_target: Option<&(String, String)>,
    self_target_msg: &'static str,
) -> Result<(String, String), Value> {
    let room_key = room_key_for_work(work_id);
    let Some(sender) = guard.connections.get(conn_id) else {
        return Err(ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요."));
    };
    if !sender.rooms.contains(&room_key) {
        return Err(ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요."));
    }
    if conn_id == target_id {
        return Err(ack_err("peer_unavailable", self_target_msg));
    }
    let in_same_room = guard
        .rooms
        .get(&room_key)
        .is_some_and(|r| r.members.contains(target_id))
        && guard.connections.contains_key(target_id);
    let in_remote_room = verified_remote_target
        .is_some_and(|(rk, tid)| rk == &room_key && tid == target_id);
    if !in_same_room && !in_remote_room {
        return Err(ack_err("peer_unavailable", "연결할 팀원이 작업실에 없어요."));
    }
    Ok((sender.nsp.clone(), sender.display_name.clone()))
}
