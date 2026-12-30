#![forbid(unsafe_code)]
//! PostgreSQL `LISTEN`/`NOTIFY` + `socket_io_attachments` 기반 다중 인스턴스 `RealtimeHub` pub/sub 어댑터.
//!
//! 런타임 DDL(`CREATE TABLE`)은 절대 실행하지 않으며, 마이그레이션 `0009_socket_io_postgres_adapter.sql`로
//! 생성된 `socket_io_attachments` 스키마와 교차 세션 `LISTEN`/`NOTIFY` 왕복을 사전 점검한 뒤에만 활성화한다.

use std::collections::{BTreeSet, HashMap};
use std::future::{poll_fn, Future};
use std::pin::pin;
use std::sync::mpsc::{sync_channel, RecvTimeoutError, SyncSender};
use std::sync::{Arc, Mutex, Weak};
use std::task::Poll;
use std::time::Duration;

use deadpool_postgres::Pool;
use tokio::runtime::Runtime;
use tokio::sync::{mpsc, Notify};
use tokio_postgres::{Config as PgConfig, Notification};

use crate::config::StudioLivePostgresConfig;
use crate::crypto::{random_uuid_v4, unix_timestamp_ms};
use crate::pg_read::{build_connection_config, build_deadpool, build_shared_pg_runtime};
use crate::pg_tls::{build_tls_client_config, parse_pg_dsn, PgConnectionMode};
pub use crate::realtime::pg_pubsub_preflight::preflight_studio_live_postgres;
use crate::realtime::pg_pubsub_room_rpc::{
    connect_dedicated_listener, enqueue_and_wait_room_member, resolve_room_member_reply,
    subscribe_channels, ActiveListenerHandle, ListenerQueueHealth, PendingRoomQueries,
};
use crate::realtime::pg_pubsub_wire::{
    bounded_redacted_pg_error, channel_for_namespace, decode_attachment_envelope,
    decode_notification_payload, encode_cluster_envelope, format_attachment_header,
    AcousticBindQueryPayload, AcousticBindReplyPayload, ClusterBody, ClusterEnvelope,
    DecodedNotification, EncodedClusterMessage, ListenerLifecycleStatus, ListenerStatusTracker,
    RoomMemberQueryPayload, RoomMemberReplyPayload, CLEANUP_ATTACHMENTS_SQL,
    INSERT_ATTACHMENT_SQL, PG_NOTIFY_SQL, SELECT_ATTACHMENT_SQL,
    STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX, STUDIO_LIVE_POSTGRES_CLEANUP_INTERVAL_MS,
    STUDIO_LIVE_POSTGRES_LISTENER_RECONNECT_GRACE_MS, STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES,
    STUDIO_LIVE_POSTGRES_QUERY_TIMEOUT_MS, STUDIO_LIVE_POSTGRES_RECONNECT_DELAY_MS,
    STUDIO_LIVE_REQUIRED_NAMESPACES,
};
use crate::realtime::acoustic_binding::AcousticCoreBinding;
use crate::realtime::hub::RealtimeHub;

const APPLICATION_NAME_POOL: &str = "toonstudio-core-api-studio-live-pool";
const APPLICATION_NAME_LISTENER: &str = "toonstudio-core-api-studio-live-listener";
const OUTBOX_CAPACITY: usize = 512;
const NOTIF_CHANNEL_CAPACITY: usize = 512;
const BIND_RPC_TIMEOUT_MS: u64 = 1_500;

enum PubSubCommand {
    Publish(ClusterEnvelope),
}

pub struct StudioLivePgPubSub {
    node_id: String,
    channel_prefix: String,
    query_timeout: Duration,
    status: Arc<Mutex<ListenerStatusTracker>>,
    queue_health: Arc<ListenerQueueHealth>,
    channels: Arc<Mutex<BTreeSet<String>>>,
    pending_bind_queries: Arc<Mutex<HashMap<String, SyncSender<AcousticCoreBinding>>>>,
    pending_room_queries: PendingRoomQueries,
    command_tx: mpsc::Sender<PubSubCommand>,
    shutdown_notify: Arc<Notify>,
    namespace_notify: Arc<Notify>,
    runtime: Mutex<Option<Arc<Runtime>>>,
    worker_handles: Mutex<Vec<tokio::task::JoinHandle<()>>>,
}

impl StudioLivePgPubSub {
    pub fn node_id(&self) -> &str {
        &self.node_id
    }

    pub fn lifecycle_status(&self) -> ListenerLifecycleStatus {
        self.status
            .lock()
            .map(|s| s.status(unix_timestamp_ms()))
            .unwrap_or(ListenerLifecycleStatus::Stale)
    }

    pub fn is_ready(&self) -> bool {
        self.lifecycle_status() == ListenerLifecycleStatus::Active
    }

    pub fn dropped_notification_count(&self) -> u64 {
        self.queue_health.dropped_count()
    }

    pub fn overflow_event_count(&self) -> u64 {
        self.queue_health.overflow_event_count()
    }

    pub fn query_remote_room_member(
        &self,
        nsp: &str,
        room_key: &str,
        target_connection_id: &str,
    ) -> Result<bool, String> {
        if !self.is_ready() {
            return Err("listener not ready".into());
        }
        let request_id = random_uuid_v4();
        let envelope = ClusterEnvelope::room_member_query(
            nsp,
            &self.node_id,
            RoomMemberQueryPayload {
                request_id: request_id.clone(),
                room_key: room_key.to_string(),
                target_connection_id: target_connection_id.to_string(),
            },
        );
        let wait_ms = BIND_RPC_TIMEOUT_MS.min(self.query_timeout.as_millis() as u64);
        enqueue_and_wait_room_member(&self.pending_room_queries, request_id, wait_ms, || {
            self.enqueue_publish(envelope)
        })
    }

    pub fn enqueue_publish(&self, envelope: ClusterEnvelope) -> bool {
        if !self.is_ready() {
            return false;
        }
        self.command_tx
            .try_send(PubSubCommand::Publish(envelope))
            .is_ok()
    }

    pub fn ensure_namespace(&self, namespace: &str) {
        let Ok(channel) = channel_for_namespace(&self.channel_prefix, namespace) else {
            return;
        };
        record_namespace(&self.channels, &self.namespace_notify, channel);
    }

    pub fn query_remote_acoustic_binding(
        &self,
        work_id: &str,
        user_id: &str,
        session_version: i64,
        connection_id: &str,
        client_instance_id: &str,
    ) -> Result<Option<AcousticCoreBinding>, String> {
        if !self.is_ready() {
            return Err("listener not ready".into());
        }
        let request_id = random_uuid_v4();
        let (tx, rx) = sync_channel(1);
        {
            let mut map = self
                .pending_bind_queries
                .lock()
                .map_err(|_| "pending map poisoned".to_string())?;
            map.insert(request_id.clone(), tx);
        }
        let envelope = ClusterEnvelope::acoustic_bind_query(
            "/studio-live",
            &self.node_id,
            AcousticBindQueryPayload {
                request_id: request_id.clone(),
                work_id: work_id.to_string(),
                user_id: user_id.to_string(),
                session_version,
                connection_id: connection_id.to_string(),
                client_instance_id: client_instance_id.to_string(),
            },
        );
        if !self.enqueue_publish(envelope) {
            if let Ok(mut map) = self.pending_bind_queries.lock() {
                map.remove(&request_id);
            }
            return Err("failed to enqueue acoustic bind query".into());
        }
        let wait_ms = BIND_RPC_TIMEOUT_MS.min(self.query_timeout.as_millis() as u64);
        let res = rx.recv_timeout(Duration::from_millis(wait_ms));
        if let Ok(mut map) = self.pending_bind_queries.lock() {
            map.remove(&request_id);
        }
        match res {
            Ok(binding) => Ok(Some(binding)),
            Err(RecvTimeoutError::Timeout) | Err(RecvTimeoutError::Disconnected) => Ok(None),
        }
    }

    pub fn close(&self) {
        if let Ok(mut tracker) = self.status.lock() {
            tracker.mark_closed();
        }
        if let Ok(mut pending) = self.pending_bind_queries.lock() {
            pending.clear();
        }
        if let Ok(mut pending) = self.pending_room_queries.lock() {
            pending.clear();
        }
        self.shutdown_notify.notify_waiters();
        let handles = self
            .worker_handles
            .lock()
            .map(|mut h| std::mem::take(&mut *h))
            .unwrap_or_default();
        if let Ok(mut rt_guard) = self.runtime.lock() {
            if let Some(rt) = rt_guard.take() {
                rt.block_on(async {
                    for mut handle in handles {
                        if tokio::time::timeout(self.query_timeout, &mut handle).await.is_err() {
                            handle.abort();
                            let _ = handle.await;
                        }
                    }
                });
            }
        }
    }

    pub fn connect_and_start(
        cfg: &StudioLivePostgresConfig,
        hub_weak: Weak<RealtimeHub>,
    ) -> Result<Arc<Self>, String> {
        let runtime = build_shared_pg_runtime()?;
        Self::connect_and_start_with_runtime(cfg, hub_weak, runtime)
    }

    pub fn connect_and_start_with_runtime(
        cfg: &StudioLivePostgresConfig,
        hub_weak: Weak<RealtimeHub>,
        runtime: Arc<Runtime>,
    ) -> Result<Arc<Self>, String> {
        let parsed = parse_pg_dsn(&cfg.dsn, PgConnectionMode::Direct)
            .map_err(|e| bounded_redacted_pg_error(&e, &cfg.dsn))?;
        let extra_refs: Vec<&str> = cfg.extra_ca_paths.iter().map(String::as_str).collect();
        let tls_cfg = build_tls_client_config(parsed.tls_mode, &extra_refs, cfg.cert_sha256_pin)
            .map_err(|e| bounded_redacted_pg_error(&e, &cfg.dsn))?;
        let pool_pg_cfg = build_connection_config(
            &parsed,
            APPLICATION_NAME_POOL,
            Some(merge_statement_timeout(parsed.extra_options.as_deref())),
        );
        let listener_pg_cfg = build_connection_config(
            &parsed,
            APPLICATION_NAME_LISTENER,
            parsed.extra_options.clone(),
        );
        let pool = build_deadpool(pool_pg_cfg, tls_cfg.clone(), cfg.pool_max, &cfg.dsn)
            .map_err(|e| bounded_redacted_pg_error(&e.to_string(), &cfg.dsn))?;

        let query_timeout = Duration::from_millis(STUDIO_LIVE_POSTGRES_QUERY_TIMEOUT_MS);
        let mut initial_channels = BTreeSet::new();
        for nsp in STUDIO_LIVE_REQUIRED_NAMESPACES {
            initial_channels.insert(channel_for_namespace(
                STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX,
                nsp,
            )?);
        }

        let status = Arc::new(Mutex::new(ListenerStatusTracker::new(
            STUDIO_LIVE_POSTGRES_LISTENER_RECONNECT_GRACE_MS,
        )?));
        let queue_health = ListenerQueueHealth::new();
        let (initial_notif_tx, mut initial_notif_rx) = mpsc::channel(NOTIF_CHANNEL_CAPACITY);
        let initial_listener = match runtime.block_on(async {
            let listener = connect_dedicated_listener(
                listener_pg_cfg.clone(),
                tls_cfg.clone(),
                initial_notif_tx,
                Arc::clone(&status),
                Arc::clone(&queue_health),
                query_timeout,
                &cfg.dsn,
            )
            .await?;
            if let Err(err) = preflight_studio_live_postgres(
                &listener.client,
                &pool,
                &mut initial_notif_rx,
                query_timeout,
                &cfg.dsn,
            )
            .await
            {
                listener.driver_task.abort();
                return Err(err);
            }
            if let Err(err) =
                subscribe_channels(&listener.client, &initial_channels, query_timeout, &cfg.dsn)
                    .await
            {
                listener.driver_task.abort();
                return Err(err);
            }
            Ok::<_, String>(listener)
        }) {
            Ok(l) => l,
            Err(err) => {
                pool.close();
                return Err(bounded_redacted_pg_error(&err, &cfg.dsn));
            }
        };

        if let Ok(mut s) = status.lock() {
            s.mark_active();
        }
        let channels = Arc::new(Mutex::new(initial_channels));
        let pending_bind_queries = Arc::new(Mutex::new(HashMap::new()));
        let pending_room_queries: PendingRoomQueries = Arc::new(Mutex::new(HashMap::new()));
        let (command_tx, command_rx) = mpsc::channel(OUTBOX_CAPACITY);
        let shutdown_notify = Arc::new(Notify::new());
        let namespace_notify = Arc::new(Notify::new());
        let node_id = format!("rust_{}", random_uuid_v4());

        let pubsub = Arc::new(Self {
            node_id: node_id.clone(),
            channel_prefix: STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX.to_string(),
            query_timeout,
            status: Arc::clone(&status),
            queue_health: Arc::clone(&queue_health),
            channels: Arc::clone(&channels),
            pending_bind_queries: Arc::clone(&pending_bind_queries),
            pending_room_queries: Arc::clone(&pending_room_queries),
            command_tx: command_tx.clone(),
            shutdown_notify: Arc::clone(&shutdown_notify),
            namespace_notify: Arc::clone(&namespace_notify),
            runtime: Mutex::new(Some(runtime)),
            worker_handles: Mutex::new(Vec::new()),
        });

        let listener_ctx = ListenerLoopContext {
            listener_pg_cfg,
            tls_cfg,
            pool: pool.clone(),
            status: Arc::clone(&status),
            queue_health: Arc::clone(&queue_health),
            channels: Arc::clone(&channels),
            pending_bind_queries: Arc::clone(&pending_bind_queries),
            pending_room_queries: Arc::clone(&pending_room_queries),
            node_id,
            channel_prefix: STUDIO_LIVE_POSTGRES_CHANNEL_PREFIX.to_string(),
            payload_threshold_bytes: STUDIO_LIVE_POSTGRES_PAYLOAD_THRESHOLD_BYTES,
            inline_binary_payloads: cfg.inline_binary_payloads,
            query_timeout,
            reconnect_delay: Duration::from_millis(STUDIO_LIVE_POSTGRES_RECONNECT_DELAY_MS),
            redaction_dsn: cfg.dsn.clone(),
            shutdown_notify: Arc::clone(&shutdown_notify),
            namespace_notify: Arc::clone(&namespace_notify),
            command_tx,
            hub_weak,
        };
        let cleanup_shutdown = Arc::clone(&shutdown_notify);
        let cleanup_status = Arc::clone(&status);
        let cleanup_dsn = cfg.dsn.clone();

        if let Ok(rt_guard) = pubsub.runtime.lock() {
            if let Some(rt) = rt_guard.as_ref() {
                let main_handle = rt.spawn(run_listener_and_command_loop(
                    listener_ctx,
                    initial_listener,
                    initial_notif_rx,
                    command_rx,
                ));
                let cleanup_handle = rt.spawn(run_cleanup_loop(
                    pool,
                    cleanup_status,
                    cleanup_shutdown,
                    query_timeout,
                    Duration::from_millis(STUDIO_LIVE_POSTGRES_CLEANUP_INTERVAL_MS),
                    cleanup_dsn,
                ));
                if let Ok(mut handles) = pubsub.worker_handles.lock() {
                    handles.push(main_handle);
                    handles.push(cleanup_handle);
                }
            }
        }
        Ok(pubsub)
    }
}

// Keep registration independent of the bounded publish queue. Notify coalesces
// changes; the desired set is authoritative on initial reconciliation and reconnect.
fn record_namespace(channels: &Mutex<BTreeSet<String>>, notify: &Notify, channel: String) {
    if channels.lock().map(|mut set| set.insert(channel)).unwrap_or(false) {
        notify.notify_one();
    }
}

fn merge_statement_timeout(extra: Option<&str>) -> String {
    match extra.filter(|s| !s.is_empty()) {
        Some(prev) => format!("{prev} -c statement_timeout=4500"),
        None => "-c statement_timeout=4500".to_string(),
    }
}

struct ListenerLoopContext {
    listener_pg_cfg: PgConfig,
    tls_cfg: Option<rustls::ClientConfig>,
    pool: Pool,
    status: Arc<Mutex<ListenerStatusTracker>>,
    queue_health: Arc<ListenerQueueHealth>,
    channels: Arc<Mutex<BTreeSet<String>>>,
    pending_bind_queries: Arc<Mutex<HashMap<String, SyncSender<AcousticCoreBinding>>>>,
    pending_room_queries: PendingRoomQueries,
    node_id: String,
    channel_prefix: String,
    payload_threshold_bytes: usize,
    inline_binary_payloads: bool,
    query_timeout: Duration,
    reconnect_delay: Duration,
    redaction_dsn: String,
    shutdown_notify: Arc<Notify>,
    namespace_notify: Arc<Notify>,
    command_tx: mpsc::Sender<PubSubCommand>,
    hub_weak: Weak<RealtimeHub>,
}

enum ActiveLoopEvent {
    Shutdown,
    NamespacesChanged,
    Notif(Option<Notification>),
    Cmd(Option<PubSubCommand>),
}

async fn next_active_event(
    status: &Mutex<ListenerStatusTracker>,
    shutdown: &Notify,
    namespace_notify: &Notify,
    notif_rx: &mut mpsc::Receiver<Notification>,
    command_rx: &mut mpsc::Receiver<PubSubCommand>,
) -> ActiveLoopEvent {
    let mut notified = pin!(shutdown.notified());
    let mut changed = pin!(namespace_notify.notified());
    poll_fn(|cx| {
        if is_closed(status) {
            return Poll::Ready(ActiveLoopEvent::Shutdown);
        }
        if notified.as_mut().poll(cx).is_ready() || is_closed(status) {
            return Poll::Ready(ActiveLoopEvent::Shutdown);
        }
        if changed.as_mut().poll(cx).is_ready() {
            return Poll::Ready(ActiveLoopEvent::NamespacesChanged);
        }
        if let Poll::Ready(n) = notif_rx.poll_recv(cx) {
            return Poll::Ready(ActiveLoopEvent::Notif(n));
        }
        if let Poll::Ready(c) = command_rx.poll_recv(cx) {
            return Poll::Ready(ActiveLoopEvent::Cmd(c));
        }
        Poll::Pending
    })
    .await
}

/// 지정 시간 동안 대기하되 종료 신호(`mark_closed` + `notify_waiters`)가 오면 즉시 `true`를 반환한다.
async fn sleep_or_shutdown(
    status: &Mutex<ListenerStatusTracker>,
    shutdown: &Notify,
    duration: Duration,
) -> bool {
    let mut notified = pin!(shutdown.notified());
    let mut timer = pin!(tokio::time::sleep(duration));
    poll_fn(|cx| {
        if is_closed(status) || notified.as_mut().poll(cx).is_ready() {
            return Poll::Ready(true);
        }
        if timer.as_mut().poll(cx).is_ready() {
            return Poll::Ready(is_closed(status));
        }
        Poll::Pending
    })
    .await
}

async fn run_listener_and_command_loop(
    ctx: ListenerLoopContext,
    initial_listener: ActiveListenerHandle,
    initial_rx: mpsc::Receiver<Notification>,
    mut command_rx: mpsc::Receiver<PubSubCommand>,
) {
    let mut active = Some((initial_listener, initial_rx));
    loop {
        if is_closed(&ctx.status) {
            break;
        }
        if let Some((handle, mut rx)) = active.take() {
            loop {
                match next_active_event(
                    &ctx.status,
                    &ctx.shutdown_notify,
                    &ctx.namespace_notify,
                    &mut rx,
                    &mut command_rx,
                )
                .await
                {
                    ActiveLoopEvent::Shutdown => {
                        let _ = tokio::time::timeout(
                            ctx.query_timeout,
                            handle.client.batch_execute("UNLISTEN *"),
                        )
                        .await;
                        handle.driver_task.abort();
                        return;
                    }
                    ActiveLoopEvent::Notif(Some(notif)) => {
                        handle_incoming_notification(&ctx, notif).await;
                    }
                    ActiveLoopEvent::Notif(None) => {
                        handle.driver_task.abort();
                        if ctx.queue_health.take_overflowed() {
                            if let Ok(mut tracker) = ctx.status.lock() {
                                tracker.mark_overflow();
                            }
                        } else {
                            mark_disconnected(&ctx.status);
                        }
                        break;
                    }
                    ActiveLoopEvent::Cmd(None) => {
                        let _ = tokio::time::timeout(
                            ctx.query_timeout,
                            handle.client.batch_execute("UNLISTEN *"),
                        )
                        .await;
                        handle.driver_task.abort();
                        return;
                    }
                    ActiveLoopEvent::Cmd(Some(PubSubCommand::Publish(env))) => {
                        let _ = publish_envelope(&ctx, &env).await;
                    }
                    ActiveLoopEvent::NamespacesChanged => {
                        let desired = ctx.channels.lock().ok().map(|c| c.clone());
                        let result = match desired {
                            Some(channels) => {
                                subscribe_channels(
                                    &handle.client,
                                    &channels,
                                    ctx.query_timeout,
                                    &ctx.redaction_dsn,
                                )
                                .await
                            }
                            None => Err("listener channel set poisoned".to_string()),
                        };
                        if result.is_err() {
                            handle.driver_task.abort();
                            mark_disconnected(&ctx.status);
                            break;
                        }
                    }
                }
            }
        }
        if sleep_or_shutdown(&ctx.status, &ctx.shutdown_notify, ctx.reconnect_delay).await {
            return;
        }
        let channels = ctx.channels.lock().map(|c| c.clone()).unwrap_or_default();
        let (tx, rx) = mpsc::channel(NOTIF_CHANNEL_CAPACITY);
        match connect_dedicated_listener(
            ctx.listener_pg_cfg.clone(),
            ctx.tls_cfg.clone(),
            tx,
            Arc::clone(&ctx.status),
            Arc::clone(&ctx.queue_health),
            ctx.query_timeout,
            &ctx.redaction_dsn,
        )
        .await
        {
            Ok(listener) => {
                if subscribe_channels(
                    &listener.client,
                    &channels,
                    ctx.query_timeout,
                    &ctx.redaction_dsn,
                )
                .await
                .is_ok()
                {
                    if let Ok(mut tracker) = ctx.status.lock() {
                        tracker.mark_active();
                    }
                    active = Some((listener, rx));
                } else {
                    listener.driver_task.abort();
                }
            }
            Err(_) => {
                mark_disconnected(&ctx.status);
            }
        }
    }
}

async fn run_cleanup_loop(
    pool: Pool,
    status: Arc<Mutex<ListenerStatusTracker>>,
    shutdown: Arc<Notify>,
    query_timeout: Duration,
    interval: Duration,
    redaction_dsn: String,
) {
    let ms = i64::try_from(interval.as_millis()).unwrap_or(30_000);
    loop {
        if sleep_or_shutdown(&status, &shutdown, interval).await {
            return;
        }
        if let Ok(Ok(client)) = tokio::time::timeout(query_timeout, pool.get()).await {
            let _ = tokio::time::timeout(
                query_timeout,
                client.execute(CLEANUP_ATTACHMENTS_SQL, &[&ms]),
            )
            .await
            .map_err(|_| bounded_redacted_pg_error("attachment cleanup timed out", &redaction_dsn));
        }
    }
}

async fn publish_envelope(
    ctx: &ListenerLoopContext,
    envelope: &ClusterEnvelope,
) -> Result<(), String> {
    let channel = channel_for_namespace(&ctx.channel_prefix, &envelope.nsp)?;
    let encoded = encode_cluster_envelope(
        envelope,
        ctx.inline_binary_payloads,
        ctx.payload_threshold_bytes,
    )?;
    let client = tokio::time::timeout(ctx.query_timeout, ctx.pool.get())
        .await
        .map_err(|_| "PostgreSQL adapter pool wait timed out".to_string())?
        .map_err(|e| bounded_redacted_pg_error(&e.to_string(), &ctx.redaction_dsn))?;

    let payload = match encoded {
        EncodedClusterMessage::DirectNotify(json)
        | EncodedClusterMessage::InlineBinaryNotify(json) => json,
        EncodedClusterMessage::AttachmentOverflow { bytes } => {
            let row = tokio::time::timeout(
                ctx.query_timeout,
                client.query_one(INSERT_ATTACHMENT_SQL, &[&bytes.as_slice()]),
            )
            .await
            .map_err(|_| "Socket.IO attachment INSERT timed out".to_string())?
            .map_err(|e| bounded_redacted_pg_error(&e.to_string(), &ctx.redaction_dsn))?;
            let id: i64 = row.try_get(0).map_err(|e| e.to_string())?;
            format_attachment_header(&envelope.nsp, &envelope.uid, envelope.msg_type, &id.to_string())
        }
    };
    tokio::time::timeout(
        ctx.query_timeout,
        client.execute(PG_NOTIFY_SQL, &[&channel, &payload]),
    )
    .await
    .map_err(|_| "PostgreSQL pg_notify timed out".to_string())?
    .map_err(|e| bounded_redacted_pg_error(&e.to_string(), &ctx.redaction_dsn))?;
    Ok(())
}

async fn handle_incoming_notification(ctx: &ListenerLoopContext, notif: Notification) {
    let subscribed = ctx
        .channels
        .lock()
        .map(|set| set.contains(notif.channel()))
        .unwrap_or(false);
    if !subscribed || notif.payload().is_empty() {
        return;
    }
    let decoded = match decode_notification_payload(
        notif.payload(),
        &ctx.node_id,
        ctx.payload_threshold_bytes,
    ) {
        Ok(DecodedNotification::IgnoredSelf) => return,
        Ok(DecodedNotification::Direct(env)) => env,
        Ok(DecodedNotification::AttachmentRef {
            nsp,
            uid,
            msg_type,
            attachment_id,
        }) => {
            let Ok(Ok(client)) = tokio::time::timeout(ctx.query_timeout, ctx.pool.get()).await else {
                return;
            };
            let Ok(Ok(Some(row))) = tokio::time::timeout(
                ctx.query_timeout,
                client.query_opt(SELECT_ATTACHMENT_SQL, &[&attachment_id]),
            )
            .await
            else {
                return;
            };
            let Ok(bytes) = row.try_get::<_, Vec<u8>>(0) else {
                return;
            };
            let Ok(env) = decode_attachment_envelope(&nsp, &uid, msg_type, &bytes) else {
                return;
            };
            env
        }
        Err(_) => return,
    };
    if decoded.is_from_node(&ctx.node_id) {
        return;
    }
    match decoded.body {
        ClusterBody::RoomBroadcast(payload) => {
            if let Some(hub) = ctx.hub_weak.upgrade() {
                hub.deliver_remote_room_broadcast(&decoded.nsp, payload);
            }
        }
        ClusterBody::AcousticInvalidate(payload) => {
            if let Some(hub) = ctx.hub_weak.upgrade() {
                let _ = hub.deliver_remote_acoustic_invalidation(
                    &decoded.nsp,
                    &payload.target_conn_id,
                    &payload.payload,
                );
            }
        }
        ClusterBody::AcousticBindQuery(q) => {
            if let Some(hub) = ctx.hub_weak.upgrade() {
                if let Some(binding) = hub.verify_acoustic_binding_local(
                    &q.work_id,
                    &q.user_id,
                    q.session_version,
                    &q.connection_id,
                    &q.client_instance_id,
                ) {
                    let reply = ClusterEnvelope::acoustic_bind_reply(
                        &decoded.nsp,
                        &ctx.node_id,
                        AcousticBindReplyPayload {
                            request_id: q.request_id,
                            binding: Some(binding),
                        },
                    );
                    let _ = ctx.command_tx.try_send(PubSubCommand::Publish(reply));
                }
            }
        }
        ClusterBody::AcousticBindReply(r) => {
            if let Some(binding) = r.binding {
                if let Ok(mut pending) = ctx.pending_bind_queries.lock() {
                    if let Some(tx) = pending.remove(&r.request_id) {
                        let _ = tx.try_send(binding);
                    }
                }
            }
        }
        ClusterBody::RoomMemberQuery(q) => {
            if let Some(hub) = ctx.hub_weak.upgrade() {
                if hub.has_local_room_member(&decoded.nsp, &q.room_key, &q.target_connection_id) {
                    let reply = ClusterEnvelope::room_member_reply(
                        &decoded.nsp,
                        &ctx.node_id,
                        RoomMemberReplyPayload {
                            request_id: q.request_id,
                            in_room: true,
                        },
                    );
                    let _ = ctx.command_tx.try_send(PubSubCommand::Publish(reply));
                }
            }
        }
        ClusterBody::RoomMemberReply(r) => {
            resolve_room_member_reply(&ctx.pending_room_queries, &r.request_id, r.in_room);
        }
    }
}

fn is_closed(status: &Mutex<ListenerStatusTracker>) -> bool {
    status
        .lock()
        .map(|s| s.status(unix_timestamp_ms()) == ListenerLifecycleStatus::Closed)
        .unwrap_or(true)
}

fn mark_disconnected(status: &Mutex<ListenerStatusTracker>) {
    if let Ok(mut tracker) = status.lock() {
        tracker.mark_disconnected(unix_timestamp_ms());
    }
}

impl Drop for StudioLivePgPubSub {
    fn drop(&mut self) {
        self.close();
    }
}

#[cfg(test)]
#[path = "pg_pubsub_tests.rs"]
mod tests;
