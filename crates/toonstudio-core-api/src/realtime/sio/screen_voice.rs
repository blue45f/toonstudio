#![forbid(unsafe_code)]
//! 실시간 채팅(`studio:chat:send`), 음성 대화(`studio:voice:*`) 핸들러 및 방 이벤트 디스패치·이탈 정리.

use serde_json::{json, Value};

use crate::crypto::{format_iso8601_utc, unix_timestamp_ms};
use crate::realtime::signal::relay::room_key_for_work;
use crate::realtime::sio::gesture_preview::{handle_gesture_preview_locked, GESTURE_PREVIEW_EVENT};
use crate::realtime::sio::packet::SioPacket;
use crate::realtime::sio::project_space::{
    dispatch_project_space_event_locked, is_project_space_event,
};
use crate::realtime::sio::room_types::{
    ack_err, ack_ok, parse_bounded_identifier, parse_strict_bool, parse_trimmed_text,
    require_strict_object, ActiveScreenShare, VoiceMembership, MAX_CHAT_MESSAGE_ID_LEN,
    MAX_VOICE_CALL_ID_LEN, MAX_WORK_ID_LEN, STUDIO_LIVE_CHAT_TEXT_MAX_LENGTH,
    STUDIO_LIVE_VOICE_MAX_PARTICIPANTS,
};
use crate::realtime::sio::screen_share::{
    handle_screen_access_locked, handle_screen_announce_locked, handle_screen_request_locked,
    handle_screen_set_locked, handle_screen_stop_locked,
};
use crate::realtime::sio::server::{HubInner, RealtimeHub};
use crate::realtime::sio::sink::{ClientSink, OutboundFrame};

const CHAT_RATE_LIMIT: usize = 20;
const CHAT_RATE_WINDOW_MS: u64 = 10_000;
const VOICE_JOIN_RATE_LIMIT: usize = 20;
const VOICE_STATE_RATE_LIMIT: usize = 90;
const MINUTE_WINDOW_MS: u64 = 60_000;

pub fn is_room_parity_event(event_name: &str) -> bool {
    matches!(
        event_name,
        "studio:chat:send"
            | GESTURE_PREVIEW_EVENT
            | "studio:screen:set"
            | "studio:screen:announce"
            | "studio:screen:request"
            | "studio:screen:access"
            | "studio:screen:stop"
            | "studio:voice:join"
            | "studio:voice:state"
            | "studio:voice:leave"
    ) || is_project_space_event(event_name)
}

pub(crate) fn dispatch_room_parity_event_with_remote_locked(
    guard: &mut HubInner,
    conn_id: &str,
    event_name: &str,
    payload: &Value,
    verified_remote_target: Option<&(String, String)>,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    dispatch_room_parity_event_inner(
        guard,
        conn_id,
        event_name,
        payload,
        unix_timestamp_ms(),
        verified_remote_target,
        outgoing,
    )
}

#[cfg(test)]
pub(crate) fn dispatch_room_parity_event_at_ms(
    guard: &mut HubInner,
    conn_id: &str,
    event_name: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    dispatch_room_parity_event_inner(guard, conn_id, event_name, payload, now_ms, None, outgoing)
}

fn dispatch_room_parity_event_inner(
    guard: &mut HubInner,
    conn_id: &str,
    event_name: &str,
    payload: &Value,
    now_ms: u64,
    verified_remote_target: Option<&(String, String)>,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    if is_project_space_event(event_name) {
        return dispatch_project_space_event_locked(
            guard, conn_id, event_name, payload, now_ms, outgoing,
        );
    }
    match event_name {
        "studio:chat:send" => handle_chat_send_locked(guard, conn_id, payload, now_ms, outgoing),
        GESTURE_PREVIEW_EVENT => {
            handle_gesture_preview_locked(guard, conn_id, payload, now_ms, outgoing)
        }
        "studio:screen:set" => handle_screen_set_locked(guard, conn_id, payload, now_ms, outgoing),
        "studio:screen:announce" => {
            handle_screen_announce_locked(guard, conn_id, payload, now_ms, outgoing)
        }
        "studio:screen:request" => handle_screen_request_locked(
            guard,
            conn_id,
            payload,
            now_ms,
            verified_remote_target,
            outgoing,
        ),
        "studio:screen:access" => handle_screen_access_locked(
            guard,
            conn_id,
            payload,
            now_ms,
            verified_remote_target,
            outgoing,
        ),
        "studio:screen:stop" => {
            handle_screen_stop_locked(guard, conn_id, payload, now_ms, outgoing)
        }
        "studio:voice:join" => handle_voice_join_locked(guard, conn_id, payload, now_ms, outgoing),
        "studio:voice:state" => {
            handle_voice_state_locked(guard, conn_id, payload, now_ms, outgoing)
        }
        "studio:voice:leave" => handle_voice_leave_locked(guard, conn_id, payload, outgoing),
        _ => ack_err("invalid_payload", "지원하지 않는 실시간 이벤트예요."),
    }
}

/// 방 퇴장(`studio:leave`) 또는 연결 종료 시 활성 화면 공유와 음성 참가 상태를 정리한다.
pub(crate) fn cleanup_ephemeral_room_state_locked(
    guard: &mut HubInner,
    conn_id: &str,
    nsp: &str,
    work_id: &str,
    members: &[String],
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) {
    let (display_name, stopped_share, left_voice) = match guard.connections.get_mut(conn_id) {
        Some(conn) => {
            let share = if conn
                .meta
                .active_screen_share
                .as_ref()
                .is_some_and(|s| s.work_id == work_id)
                && conn.meta.sharing_screen
            {
                conn.meta.sharing_screen = false;
                conn.meta.active_screen_share.take()
            } else {
                None
            };
            let voice = if conn
                .meta
                .voice_member
                .as_ref()
                .is_some_and(|v| v.work_id == work_id)
            {
                conn.meta.voice_member.take()
            } else {
                None
            };
            (conn.display_name.clone(), share, voice)
        }
        None => return,
    };
    emit_cleanup_ephemeral_events(
        guard,
        conn_id,
        nsp,
        work_id,
        &display_name,
        stopped_share,
        left_voice,
        members,
        outgoing,
    );
}

/// 연결 제거 직후 이미 꺼내둔 `ConnectionEntry` 기준으로 화면 공유·음성 종료 이벤트를 알린다.
#[allow(clippy::too_many_arguments)]
pub(crate) fn emit_disconnect_ephemeral_cleanup_locked(
    guard: &HubInner,
    conn_id: &str,
    nsp: &str,
    display_name: &str,
    work_id: &str,
    stopped_share: Option<ActiveScreenShare>,
    left_voice: Option<VoiceMembership>,
    members: &[String],
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) {
    let voice_for_work = left_voice.filter(|v| v.work_id == work_id);
    let share_for_work = stopped_share.filter(|s| s.work_id == work_id);
    emit_cleanup_ephemeral_events(
        guard,
        conn_id,
        nsp,
        work_id,
        display_name,
        share_for_work,
        voice_for_work,
        members,
        outgoing,
    );
}

#[allow(clippy::too_many_arguments)]
fn emit_cleanup_ephemeral_events(
    guard: &HubInner,
    conn_id: &str,
    nsp: &str,
    work_id: &str,
    display_name: &str,
    stopped_share: Option<ActiveScreenShare>,
    left_voice: Option<VoiceMembership>,
    members: &[String],
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) {
    let room_key = room_key_for_work(work_id);
    if let Some(voice) = left_voice {
        let ev = SioPacket::event(
            nsp,
            None,
            "studio:voice:leave",
            vec![json!({
                "connectionId": conn_id,
                "callId": voice.call_id,
                "reason": "removed",
            })],
        );
        RealtimeHub::queue_room_broadcast(guard, &room_key, members, Some(conn_id), ev, outgoing);
    }
    if let Some(share) = stopped_share {
        let ev = SioPacket::event(
            nsp,
            None,
            "studio:screen:stop",
            vec![json!({
                "fromConnectionId": conn_id,
                "fromName": display_name,
                "shareId": share.share_id,
            })],
        );
        RealtimeHub::queue_room_broadcast(guard, &room_key, members, Some(conn_id), ev, outgoing);
    }
}

fn handle_chat_send_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    let Some(obj) = require_strict_object(payload, &["workId", "messageId", "text"]) else {
        return ack_err("invalid_payload", "채팅 메시지가 올바르지 않아요.");
    };
    let (Some(work_id), Some(message_id), Some(text)) = (
        parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN),
        parse_bounded_identifier(obj.get("messageId"), MAX_CHAT_MESSAGE_ID_LEN),
        parse_trimmed_text(obj.get("text"), STUDIO_LIVE_CHAT_TEXT_MAX_LENGTH, true),
    ) else {
        return ack_err("invalid_payload", "채팅 메시지가 올바르지 않아요.");
    };
    if !consume_user_rate_limit(guard, conn_id, "chat", CHAT_RATE_LIMIT, CHAT_RATE_WINDOW_MS, now_ms)
    {
        return ack_err("rate_limited", "채팅 메시지를 너무 빨리 보내고 있어요.");
    }
    let room_key = room_key_for_work(&work_id);
    let (in_room, can_chat, nsp, display_name) = match guard.connections.get(conn_id) {
        Some(c) => (
            c.rooms.contains(&room_key),
            c.meta.capabilities.comment || c.meta.capabilities.edit,
            c.nsp.clone(),
            c.display_name.clone(),
        ),
        None => return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요."),
    };
    if !in_room {
        return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
    }
    if !can_chat {
        return ack_err("forbidden", "이 작품에서 채팅을 보낼 권한이 없어요.");
    }
    let sent_at = format_iso8601_utc(now_ms);
    let members = room_members(guard, &room_key);
    let ev = SioPacket::event(
        &nsp,
        None,
        "studio:chat:message",
        vec![json!({
            "fromConnectionId": conn_id,
            "fromName": display_name,
            "messageId": message_id,
            "text": text,
            "sentAt": sent_at,
        })],
    );
    RealtimeHub::queue_room_broadcast(guard, &room_key, &members, Some(conn_id), ev, outgoing);
    ack_ok(json!({ "delivered": true, "sentAt": sent_at }))
}

fn handle_voice_join_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    if !guard.voice_enabled {
        return ack_err(
            "forbidden",
            "서버 비용 절감 정책으로 음성 대화가 비활성화되어 있어요.",
        );
    }
    let Some(obj) = require_strict_object(payload, &["workId", "callId", "muted"]) else {
        return ack_err("invalid_payload", "음성 대화 참가 정보가 올바르지 않아요.");
    };
    let (Some(work_id), Some(call_id), Some(muted)) = (
        parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN),
        parse_bounded_identifier(obj.get("callId"), MAX_VOICE_CALL_ID_LEN),
        parse_strict_bool(obj.get("muted")),
    ) else {
        return ack_err("invalid_payload", "음성 대화 참가 정보가 올바르지 않아요.");
    };
    if !consume_user_rate_limit(
        guard,
        conn_id,
        "voice-join",
        VOICE_JOIN_RATE_LIMIT,
        MINUTE_WINDOW_MS,
        now_ms,
    ) {
        return ack_err("rate_limited", "음성 대화 참가 요청이 너무 많아요.");
    }
    let room_key = room_key_for_work(&work_id);
    let (in_room, is_viewer, nsp, current_voice) = match guard.connections.get(conn_id) {
        Some(c) => (
            c.rooms.contains(&room_key),
            c.meta.role.is_viewer(),
            c.nsp.clone(),
            c.meta.voice_member.clone(),
        ),
        None => return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요."),
    };
    if !in_room {
        return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
    }
    if is_viewer {
        return ack_err("forbidden", "보기 전용 권한으로는 음성 대화에 참여할 수 없어요.");
    }

    let mut other_members: Vec<VoiceMembership> = guard
        .connections
        .values()
        .filter(|c| c.connection_id != conn_id)
        .filter_map(|c| c.meta.voice_member.as_ref())
        .filter(|v| v.work_id == work_id && v.call_id == call_id)
        .cloned()
        .collect();
    if other_members.len() >= STUDIO_LIVE_VOICE_MAX_PARTICIPANTS {
        if current_voice
            .as_ref()
            .is_some_and(|v| v.work_id == work_id && v.call_id == call_id)
        {
            if let Some(conn) = guard.connections.get_mut(conn_id) {
                conn.meta.voice_member = None;
            }
            let members = room_members(guard, &room_key);
            let leave_ev = SioPacket::event(
                &nsp,
                None,
                "studio:voice:leave",
                vec![json!({
                    "connectionId": conn_id,
                    "callId": call_id,
                    "reason": "capacity",
                })],
            );
            RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, leave_ev, outgoing);
        }
        return ack_err("rate_limited", "음성 대화 정원은 최대 6명이에요.");
    }

    if let Some(prev) = current_voice.filter(|v| v.call_id != call_id || v.work_id != work_id) {
        let prev_room_key = room_key_for_work(&prev.work_id);
        let prev_members = room_members(guard, &prev_room_key);
        let leave_ev = SioPacket::event(
            &nsp,
            None,
            "studio:voice:leave",
            vec![json!({
                "connectionId": conn_id,
                "callId": prev.call_id,
                "reason": "switched",
            })],
        );
        RealtimeHub::queue_room_broadcast(guard, &prev_room_key, &prev_members, None, leave_ev, outgoing);
    }

    let membership = VoiceMembership {
        work_id: work_id.clone(),
        connection_id: conn_id.to_string(),
        call_id: call_id.clone(),
        muted,
    };
    if let Some(conn) = guard.connections.get_mut(conn_id) {
        conn.meta.voice_member = Some(membership.clone());
    }
    other_members.push(membership);
    other_members.sort_by(|a, b| a.connection_id.cmp(&b.connection_id));
    let members_json: Vec<Value> = other_members
        .iter()
        .map(VoiceMembership::to_public_json)
        .collect();

    let members = room_members(guard, &room_key);
    let join_ev = SioPacket::event(
        &nsp,
        None,
        "studio:voice:join",
        vec![json!({
            "connectionId": conn_id,
            "callId": call_id,
            "muted": muted,
        })],
    );
    RealtimeHub::queue_room_broadcast(guard, &room_key, &members, Some(conn_id), join_ev, outgoing);

    let snapshot_ev = SioPacket::event(
        &nsp,
        None,
        "studio:voice:snapshot",
        vec![json!({
            "workId": work_id,
            "callId": call_id,
            "members": members_json,
        })],
    );
    RealtimeHub::queue_room_except(guard, &[conn_id.to_string()], None, snapshot_ev, outgoing);
    ack_ok(json!({ "members": members_json }))
}

fn handle_voice_state_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    now_ms: u64,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    if !guard.voice_enabled {
        return ack_err(
            "forbidden",
            "서버 비용 절감 정책으로 음성 대화가 비활성화되어 있어요.",
        );
    }
    let Some(obj) = require_strict_object(payload, &["workId", "callId", "muted"]) else {
        return ack_err("invalid_payload", "음성 대화 상태가 올바르지 않아요.");
    };
    let (Some(work_id), Some(call_id), Some(muted)) = (
        parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN),
        parse_bounded_identifier(obj.get("callId"), MAX_VOICE_CALL_ID_LEN),
        parse_strict_bool(obj.get("muted")),
    ) else {
        return ack_err("invalid_payload", "음성 대화 상태가 올바르지 않아요.");
    };
    if !consume_user_rate_limit(
        guard,
        conn_id,
        "voice-state",
        VOICE_STATE_RATE_LIMIT,
        MINUTE_WINDOW_MS,
        now_ms,
    ) {
        return ack_err("rate_limited", "음성 대화 상태 변경이 너무 빨라요.");
    }
    let room_key = room_key_for_work(&work_id);
    let (nsp, member_json) = {
        let Some(conn) = guard.connections.get_mut(conn_id) else {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        };
        if !conn.rooms.contains(&room_key) {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        }
        if conn.meta.role.is_viewer() {
            return ack_err("forbidden", "현재 음성 대화의 상태만 변경할 수 있어요.");
        }
        let Some(voice) = conn.meta.voice_member.as_mut() else {
            return ack_err("forbidden", "현재 음성 대화의 상태만 변경할 수 있어요.");
        };
        if voice.work_id != work_id || voice.call_id != call_id {
            return ack_err("forbidden", "현재 음성 대화의 상태만 변경할 수 있어요.");
        }
        voice.muted = muted;
        (conn.nsp.clone(), voice.to_public_json())
    };
    let members = room_members(guard, &room_key);
    let state_ev = SioPacket::event(&nsp, None, "studio:voice:state", vec![member_json.clone()]);
    RealtimeHub::queue_room_broadcast(guard, &room_key, &members, Some(conn_id), state_ev, outgoing);
    ack_ok(json!({ "member": member_json }))
}

fn handle_voice_leave_locked(
    guard: &mut HubInner,
    conn_id: &str,
    payload: &Value,
    outgoing: &mut Vec<(ClientSink, Vec<OutboundFrame>)>,
) -> Value {
    if !guard.voice_enabled {
        return ack_err(
            "forbidden",
            "서버 비용 절감 정책으로 음성 대화가 비활성화되어 있어요.",
        );
    }
    let Some(obj) = require_strict_object(payload, &["workId", "callId"]) else {
        return ack_err("invalid_payload", "음성 대화 종료 정보가 올바르지 않아요.");
    };
    let (Some(work_id), Some(call_id)) = (
        parse_bounded_identifier(obj.get("workId"), MAX_WORK_ID_LEN),
        parse_bounded_identifier(obj.get("callId"), MAX_VOICE_CALL_ID_LEN),
    ) else {
        return ack_err("invalid_payload", "음성 대화 종료 정보가 올바르지 않아요.");
    };
    let room_key = room_key_for_work(&work_id);
    let nsp = {
        let Some(conn) = guard.connections.get_mut(conn_id) else {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        };
        if !conn.rooms.contains(&room_key) {
            return ack_err("not_joined", "실시간 작업실에 다시 참여해 주세요.");
        }
        let matches_active = conn
            .meta
            .voice_member
            .as_ref()
            .is_some_and(|v| v.work_id == work_id && v.call_id == call_id);
        if !matches_active {
            return ack_err("invalid_payload", "현재 참가 중인 음성 대화와 일치하지 않아요.");
        }
        conn.meta.voice_member = None;
        conn.nsp.clone()
    };
    let members = room_members(guard, &room_key);
    let leave_ev = SioPacket::event(
        &nsp,
        None,
        "studio:voice:leave",
        vec![json!({
            "connectionId": conn_id,
            "callId": call_id,
            "reason": "left",
        })],
    );
    RealtimeHub::queue_room_broadcast(guard, &room_key, &members, None, leave_ev, outgoing);
    ack_ok(json!({ "left": true }))
}

pub(crate) fn consume_user_rate_limit(
    guard: &mut HubInner,
    conn_id: &str,
    action: &'static str,
    limit: usize,
    window_ms: u64,
    now_ms: u64,
) -> bool {
    let Some(user_id) = guard.connections.get(conn_id).map(|c| c.user_id.clone()) else {
        return true;
    };
    guard
        .rate_limits
        .consume(&user_id, action, limit, window_ms, now_ms)
}

pub(crate) fn room_members(guard: &HubInner, room_key: &str) -> Vec<String> {
    guard
        .rooms
        .get(room_key)
        .map(|r| r.members.iter().cloned().collect())
        .unwrap_or_default()
}
