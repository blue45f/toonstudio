#![forbid(unsafe_code)]
//! 스튜디오 생태계 실시간 SSE 브로드캐스트 런타임 (원장·저널 락 완전 분리).

use std::collections::{HashMap, VecDeque};
use std::sync::mpsc::{self, Receiver, SyncSender, TrySendError};
use std::sync::{Arc, Condvar, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use super::{no_store_json, now_iso, require_actor, service_unavailable};
use crate::crypto::random_uuid_v4;
use crate::http_types::{HttpRequest, HttpResponse, ResponseBody, SseStreamGuard};
use crate::security_middleware::{ApiError, RequestContext};

pub const STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT: usize = 100;
pub const STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS: usize = 500;
pub const STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR: usize = 5;
pub const STUDIO_ECOSYSTEM_SSE_HEARTBEAT_MS: u64 = 25_000;
const SSE_CHANNEL_CAPACITY: usize = 256;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudioEcosystemRealtimeEvent {
    pub id: String,
    #[serde(rename = "type")]
    pub event_type: String,
    pub payload: Value,
    pub created_at: String,
}

/// 인증만으로 안전하게 전달할 수 있는 공개 활동과 본인 배정만 보낸다.
pub fn can_receive_studio_ecosystem_event(
    event: &StudioEcosystemRealtimeEvent,
    actor_id: &str,
) -> bool {
    match event.event_type.as_str() {
        "plaza.party_created" | "plaza.presence_updated" | "plaza.emote_triggered" => true,
        "plaza.message_posted" => event
            .payload
            .get("partyId")
            .is_none_or(Value::is_null),
        "rbac.role_assigned" => event
            .payload
            .get("targetUserId")
            .and_then(Value::as_str)
            == Some(actor_id),
        _ => false,
    }
}

/// 일반 이벤트 SSE 프레임: `event:` 줄을 생략해야 브라우저 `EventSource.onmessage`로 전달된다.
pub fn format_event_sse_frame(event: &StudioEcosystemRealtimeEvent) -> String {
    let data = serde_json::to_string(event).unwrap_or_else(|_| "{}".to_string());
    format!("id: {}\ndata: {data}\n\n", event.id)
}

/// 하트비트 SSE 프레임: `id:` 줄을 생략해 `Last-Event-ID` 기준점을 건드리지 않는다.
pub fn format_heartbeat_sse_frame(created_at: &str) -> String {
    let data = serde_json::to_string(&json!({
        "type": "heartbeat",
        "createdAt": created_at,
    }))
    .unwrap_or_else(|_| r#"{"type":"heartbeat"}"#.to_string());
    format!("event: heartbeat\ndata: {data}\n\n")
}

struct SubscriberEntry {
    id: u64,
    actor_id: String,
    tx: SyncSender<String>,
}

struct RuntimeState {
    recent_events: VecDeque<StudioEcosystemRealtimeEvent>,
    subscribers: Vec<SubscriberEntry>,
    count_by_actor: HashMap<String, usize>,
    next_sub_id: u64,
    shutdown: bool,
    heartbeat_started: bool,
}

impl RuntimeState {
    fn new() -> Self {
        Self {
            recent_events: VecDeque::with_capacity(STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT),
            subscribers: Vec::new(),
            count_by_actor: HashMap::new(),
            next_sub_id: 1,
            shutdown: false,
            heartbeat_started: false,
        }
    }

    fn decrement_actor(&mut self, actor_id: &str) {
        let remove = match self.count_by_actor.get_mut(actor_id) {
            Some(count) if *count > 1 => {
                *count -= 1;
                false
            }
            Some(_) => true,
            None => false,
        };
        if remove {
            self.count_by_actor.remove(actor_id);
        }
    }

    fn list_recent_for_actor(
        &self,
        actor_id: &str,
        limit: usize,
    ) -> Vec<StudioEcosystemRealtimeEvent> {
        let cap = limit.clamp(1, STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT);
        self.recent_events
            .iter()
            .filter(|evt| can_receive_studio_ecosystem_event(evt, actor_id))
            .take(cap)
            .cloned()
            .collect()
    }

    fn list_after_for_actor(
        &self,
        actor_id: &str,
        event_id: &str,
    ) -> Option<Vec<StudioEcosystemRealtimeEvent>> {
        let readable =
            self.list_recent_for_actor(actor_id, STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT);
        let idx = readable.iter().position(|evt| evt.id == event_id)?;
        let mut missed = readable[..idx].to_vec();
        missed.reverse();
        Some(missed)
    }

    fn broadcast_frame(&mut self, filter: impl Fn(&SubscriberEntry) -> bool, frame: &str) {
        let mut removed_actors = Vec::new();
        self.subscribers.retain(|sub| {
            if !filter(sub) {
                return true;
            }
            match sub.tx.try_send(frame.to_string()) {
                Ok(()) => true,
                Err(TrySendError::Disconnected(_)) | Err(TrySendError::Full(_)) => {
                    removed_actors.push(sub.actor_id.clone());
                    false
                }
            }
        });
        for actor in removed_actors {
            self.decrement_actor(&actor);
        }
    }
}

struct RuntimeInner {
    state: Mutex<RuntimeState>,
    cond: Condvar,
    heartbeat_interval: Duration,
    heartbeat_thread: Mutex<Option<JoinHandle<()>>>,
}

impl RuntimeInner {
    fn shutdown_inner(&self) {
        if let Ok(mut guard) = self.state.lock() {
            if guard.shutdown {
                return;
            }
            guard.shutdown = true;
            guard.subscribers.clear();
            guard.count_by_actor.clear();
            self.cond.notify_all();
        }
        if let Ok(mut slot) = self.heartbeat_thread.lock() {
            if let Some(handle) = slot.take() {
                let _ = handle.join();
            }
        }
    }
}

impl Drop for RuntimeInner {
    fn drop(&mut self) {
        self.shutdown_inner();
    }
}

#[derive(Clone)]
pub struct StudioEcosystemRuntime {
    inner: Arc<RuntimeInner>,
}

impl Default for StudioEcosystemRuntime {
    fn default() -> Self {
        Self::with_heartbeat_interval(Duration::from_millis(STUDIO_ECOSYSTEM_SSE_HEARTBEAT_MS))
    }
}

impl StudioEcosystemRuntime {
    pub fn with_heartbeat_interval(heartbeat_interval: Duration) -> Self {
        Self {
            inner: Arc::new(RuntimeInner {
                state: Mutex::new(RuntimeState::new()),
                cond: Condvar::new(),
                heartbeat_interval,
                heartbeat_thread: Mutex::new(None),
            }),
        }
    }

    #[allow(dead_code)]
    pub fn shutdown(&self) {
        self.inner.shutdown_inner();
    }

    pub fn emit(&self, event_type: &str, payload: Value) -> StudioEcosystemRealtimeEvent {
        let event = StudioEcosystemRealtimeEvent {
            id: format!("evt-{}", random_uuid_v4()),
            event_type: event_type.to_string(),
            payload,
            created_at: now_iso(),
        };
        let frame = format_event_sse_frame(&event);
        if let Ok(mut guard) = self.inner.state.lock() {
            guard.recent_events.push_front(event.clone());
            while guard.recent_events.len() > STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT {
                guard.recent_events.pop_back();
            }
            guard.broadcast_frame(
                |sub| can_receive_studio_ecosystem_event(&event, &sub.actor_id),
                &frame,
            );
        }
        event
    }

    #[allow(dead_code)]
    pub fn list_recent(&self, limit: usize) -> Vec<StudioEcosystemRealtimeEvent> {
        let cap = limit.clamp(1, STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT);
        let Ok(guard) = self.inner.state.lock() else {
            return Vec::new();
        };
        guard.recent_events.iter().take(cap).cloned().collect()
    }

    pub fn list_recent_for_actor(
        &self,
        actor_id: &str,
        limit: usize,
    ) -> Vec<StudioEcosystemRealtimeEvent> {
        let Ok(guard) = self.inner.state.lock() else {
            return Vec::new();
        };
        guard.list_recent_for_actor(actor_id, limit)
    }

    #[allow(dead_code)]
    pub fn list_after_for_actor(
        &self,
        actor_id: &str,
        event_id: &str,
    ) -> Option<Vec<StudioEcosystemRealtimeEvent>> {
        let Ok(guard) = self.inner.state.lock() else {
            return None;
        };
        guard.list_after_for_actor(actor_id, event_id)
    }

    #[allow(dead_code)]
    pub fn subscriber_count(&self) -> usize {
        self.inner
            .state
            .lock()
            .map(|g| g.subscribers.len())
            .unwrap_or(0)
    }

    pub fn unsubscribe(&self, sub_id: u64) {
        if let Ok(mut guard) = self.inner.state.lock() {
            if let Some(pos) = guard.subscribers.iter().position(|s| s.id == sub_id) {
                let removed = guard.subscribers.swap_remove(pos);
                guard.decrement_actor(&removed.actor_id);
            }
        }
    }

    /// 구독을 먼저 등록하고 같은 동기 구간에서 리플레이 + 초기 하트비트를 적재한다.
    /// 원장·저널 락을 절대 잡지 않는다.
    pub fn open_stream(
        &self,
        actor_id: &str,
        last_event_id: Option<&str>,
    ) -> Option<(u64, Receiver<String>)> {
        let (tx, rx) = mpsc::sync_channel::<String>(SSE_CHANNEL_CAPACITY);
        let (sub_id, should_spawn_heartbeat) = {
            let mut guard = self.inner.state.lock().ok()?;
            if guard.shutdown {
                return None;
            }
            let actor_count = guard.count_by_actor.get(actor_id).copied().unwrap_or(0);
            if guard.subscribers.len() >= STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS
                || actor_count >= STUDIO_ECOSYSTEM_SSE_MAX_SUBSCRIBERS_PER_ACTOR
            {
                return None;
            }
            let sub_id = guard.next_sub_id;
            guard.next_sub_id = guard.next_sub_id.wrapping_add(1).max(1);
            if let Some(resume_from) = last_event_id.map(str::trim).filter(|s| !s.is_empty()) {
                let missed = guard
                    .list_after_for_actor(actor_id, resume_from)
                    .unwrap_or_else(|| {
                        let mut all = guard.list_recent_for_actor(
                            actor_id,
                            STUDIO_ECOSYSTEM_RECENT_EVENT_LIMIT,
                        );
                        all.reverse();
                        all
                    });
                for evt in &missed {
                    let _ = tx.try_send(format_event_sse_frame(evt));
                }
            }
            let _ = tx.try_send(format_heartbeat_sse_frame(&now_iso()));
            guard.subscribers.push(SubscriberEntry {
                id: sub_id,
                actor_id: actor_id.to_string(),
                tx,
            });
            *guard
                .count_by_actor
                .entry(actor_id.to_string())
                .or_insert(0) += 1;
            let spawn = !guard.heartbeat_started;
            if spawn {
                guard.heartbeat_started = true;
            }
            (sub_id, spawn)
        };
        if should_spawn_heartbeat {
            self.spawn_heartbeat_thread();
        }
        Some((sub_id, rx))
    }

    fn spawn_heartbeat_thread(&self) {
        let weak = Arc::downgrade(&self.inner);
        let interval = self.inner.heartbeat_interval;
        if let Ok(handle) = thread::Builder::new()
            .name("studio-ecosystem-sse-heartbeat".into())
            .spawn(move || loop {
                let Some(inner) = weak.upgrade() else {
                    break;
                };
                let mut guard = match inner.state.lock() {
                    Ok(g) => g,
                    Err(_) => break,
                };
                if guard.shutdown {
                    break;
                }
                let (next_guard, wait_res) = match inner.cond.wait_timeout(guard, interval) {
                    Ok(pair) => pair,
                    Err(_) => break,
                };
                guard = next_guard;
                if guard.shutdown {
                    break;
                }
                if wait_res.timed_out() && !guard.subscribers.is_empty() {
                    let frame = format_heartbeat_sse_frame(&now_iso());
                    guard.broadcast_frame(|_| true, &frame);
                }
            })
        {
            if let Ok(mut slot) = self.inner.heartbeat_thread.lock() {
                *slot = Some(handle);
            }
        }
    }
}

pub(super) fn handle_events_stream(
    runtime: &StudioEcosystemRuntime,
    req: &HttpRequest,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let last_event_id = req.single_header("last-event-id");
    let Some((sub_id, rx)) = runtime.open_stream(&actor, last_event_id) else {
        return Err(service_unavailable(
            "실시간 연결이 가득 찼어요. 잠시 뒤 다시 시도해 주세요.",
        ));
    };
    let runtime_cleanup = runtime.clone();
    let guard = SseStreamGuard::new(move || runtime_cleanup.unsubscribe(sub_id));
    Ok(HttpResponse {
        status: 200,
        headers: vec![
            (
                "Content-Type".to_string(),
                "text/event-stream; charset=utf-8".to_string(),
            ),
            ("Cache-Control".to_string(), "no-store, max-age=0".to_string()),
            ("X-Accel-Buffering".to_string(), "no".to_string()),
            ("Connection".to_string(), "close".to_string()),
        ],
        body: ResponseBody::SseChannel(rx, Some(guard)),
    })
}

pub(super) fn handle_events_recent(
    runtime: &StudioEcosystemRuntime,
    ctx: &RequestContext,
) -> Result<HttpResponse, ApiError> {
    let actor = require_actor(ctx)?;
    let items = runtime.list_recent_for_actor(&actor, 20);
    Ok(no_store_json(200, &json!({ "items": items })))
}
