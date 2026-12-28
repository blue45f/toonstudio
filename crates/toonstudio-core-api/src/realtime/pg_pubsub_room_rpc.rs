#![forbid(unsafe_code)]
//! PostgreSQL `LISTEN`/`NOTIFY` 수신 큐 과부하 감지 및 원격 방 소속 검증 보조 모듈.

use std::collections::{BTreeSet, HashMap};
use std::future::poll_fn;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::SyncSender;
use std::sync::{Arc, Mutex};
use std::task::Poll;
use std::time::Duration;

use tokio::io::{AsyncRead, AsyncWrite};
use tokio::sync::mpsc;
use tokio_postgres::{AsyncMessage, Client as PgClient, Config as PgConfig, Connection, NoTls, Notification};
use tokio_postgres_rustls::MakeRustlsConnect;

use crate::realtime::pg_pubsub_wire::{
    bounded_redacted_pg_error, quote_pg_ident, ListenerStatusTracker,
};

pub(crate) struct ActiveListenerHandle {
    pub(crate) client: PgClient,
    pub(crate) driver_task: tokio::task::JoinHandle<()>,
}

/// 수신 큐(`NOTIF_CHANNEL_CAPACITY`) 오버플로 시 무음 유실을 차단하고 관측·재연결을 트리거한다.
#[derive(Default)]
pub(crate) struct ListenerQueueHealth {
    pub(crate) overflowed: AtomicBool,
    pub(crate) dropped_notifications: AtomicU64,
    pub(crate) overflow_events: AtomicU64,
}

impl ListenerQueueHealth {
    pub(crate) fn new() -> Arc<Self> {
        Arc::new(Self::default())
    }

    pub(crate) fn record_overflow(&self, status: &Mutex<ListenerStatusTracker>) {
        self.dropped_notifications.fetch_add(1, Ordering::Relaxed);
        self.overflow_events.fetch_add(1, Ordering::Relaxed);
        self.overflowed.store(true, Ordering::Release);
        if let Ok(mut tracker) = status.lock() {
            tracker.mark_overflow();
        }
    }

    pub(crate) fn take_overflowed(&self) -> bool {
        self.overflowed.swap(false, Ordering::AcqRel)
    }

    pub(crate) fn dropped_count(&self) -> u64 {
        self.dropped_notifications.load(Ordering::Relaxed)
    }

    pub(crate) fn overflow_event_count(&self) -> u64 {
        self.overflow_events.load(Ordering::Relaxed)
    }
}

/// 수신 큐가 가득 차면 알림을 조용히 버리지 않고 `Stale` 전환 후 연결 드라이버 종료를 요청한다.
pub(crate) fn try_enqueue_notification<T>(
    notif_tx: &mpsc::Sender<T>,
    notif: T,
    status: &Mutex<ListenerStatusTracker>,
    health: &ListenerQueueHealth,
) -> bool {
    match notif_tx.try_send(notif) {
        Ok(()) => true,
        Err(mpsc::error::TrySendError::Full(_)) => {
            health.record_overflow(status);
            false
        }
        Err(mpsc::error::TrySendError::Closed(_)) => false,
    }
}

pub(crate) type PendingRoomQueries = Arc<Mutex<HashMap<String, SyncSender<bool>>>>;

pub(crate) fn enqueue_and_wait_room_member(
    pending_room_queries: &PendingRoomQueries,
    request_id: String,
    wait_ms: u64,
    enqueue: impl FnOnce() -> bool,
) -> Result<bool, String> {
    let (tx, rx) = std::sync::mpsc::sync_channel(1);
    {
        let mut map = pending_room_queries
            .lock()
            .map_err(|_| "pending room query map poisoned".to_string())?;
        map.insert(request_id.clone(), tx);
    }
    if !enqueue() {
        if let Ok(mut map) = pending_room_queries.lock() {
            map.remove(&request_id);
        }
        return Err("failed to enqueue room member query".into());
    }
    let res = rx.recv_timeout(std::time::Duration::from_millis(wait_ms));
    if let Ok(mut map) = pending_room_queries.lock() {
        map.remove(&request_id);
    }
    Ok(matches!(res, Ok(true)))
}

pub(crate) fn resolve_room_member_reply(
    pending_room_queries: &PendingRoomQueries,
    request_id: &str,
    in_room: bool,
) {
    if !in_room {
        return;
    }
    if let Ok(mut pending) = pending_room_queries.lock() {
        if let Some(tx) = pending.remove(request_id) {
            let _ = tx.try_send(true);
        }
    }
}

pub(crate) fn spawn_connection_driver<S, T>(
    mut conn: Connection<S, T>,
    notif_tx: mpsc::Sender<Notification>,
    status: Arc<Mutex<ListenerStatusTracker>>,
    health: Arc<ListenerQueueHealth>,
) -> tokio::task::JoinHandle<()>
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
    T: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    tokio::spawn(async move {
        let _ = poll_fn(|cx| loop {
            match Pin::new(&mut conn).poll_message(cx) {
                Poll::Ready(Some(Ok(AsyncMessage::Notification(n)))) => {
                    if !try_enqueue_notification(&notif_tx, n, &status, &health) {
                        return Poll::Ready(());
                    }
                }
                Poll::Ready(Some(Ok(_))) => {}
                Poll::Ready(Some(Err(_))) | Poll::Ready(None) => return Poll::Ready(()),
                Poll::Pending => return Poll::Pending,
            }
        })
        .await;
    })
}

pub(crate) async fn connect_dedicated_listener(
    pg_cfg: PgConfig,
    tls_cfg: Option<rustls::ClientConfig>,
    notif_tx: mpsc::Sender<Notification>,
    status: Arc<Mutex<ListenerStatusTracker>>,
    health: Arc<ListenerQueueHealth>,
    timeout: Duration,
    redaction_dsn: &str,
) -> Result<ActiveListenerHandle, String> {
    match tls_cfg {
        None => {
            let (client, conn) = tokio::time::timeout(timeout, pg_cfg.connect(NoTls))
                .await
                .map_err(|_| "PostgreSQL listener connection timed out".to_string())?
                .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;
            Ok(ActiveListenerHandle {
                client,
                driver_task: spawn_connection_driver(conn, notif_tx, status, health),
            })
        }
        Some(cfg) => {
            let (client, conn) =
                tokio::time::timeout(timeout, pg_cfg.connect(MakeRustlsConnect::new(cfg)))
                    .await
                    .map_err(|_| "PostgreSQL listener TLS connection timed out".to_string())?
                    .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;
            Ok(ActiveListenerHandle {
                client,
                driver_task: spawn_connection_driver(conn, notif_tx, status, health),
            })
        }
    }
}

pub(crate) async fn subscribe_channels(
    client: &PgClient,
    channels: &BTreeSet<String>,
    timeout: Duration,
    redaction_dsn: &str,
) -> Result<(), String> {
    for ch in channels {
        let sql = format!("LISTEN {}", quote_pg_ident(ch));
        tokio::time::timeout(timeout, client.batch_execute(&sql))
            .await
            .map_err(|_| "PostgreSQL LISTEN timed out".to_string())?
            .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;
    }
    Ok(())
}
