#![forbid(unsafe_code)]
//! `socket_io_attachments` 스키마·바이트 왕복·교차 세션 `LISTEN`/`NOTIFY` 사전 점검 (런타임 DDL 금지).

use std::time::Duration;

use deadpool_postgres::Pool;
use tokio::sync::mpsc;
use tokio_postgres::{Client as PgClient, Notification};

use crate::crypto::random_uuid_v4;
use crate::realtime::pg_pubsub_wire::{
    bounded_redacted_pg_error, normalize_created_at_default, quote_pg_ident,
    DELETE_ATTACHMENT_BY_ID_SQL, INSERT_ATTACHMENT_SQL, PG_NOTIFY_SQL, PREFLIGHT_CATALOG_SQL,
    PREFLIGHT_SELECT_ATTACHMENT_SQL, STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE,
    STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL,
};

/// 마이그레이션으로 생성된 `socket_io_attachments` 계약과 교차 세션 `LISTEN`/`NOTIFY` 왕복을 검증한다(DDL 금지).
pub async fn preflight_studio_live_postgres(
    listener: &PgClient,
    pool: &Pool,
    notif_rx: &mut mpsc::Receiver<Notification>,
    timeout: Duration,
    redaction_dsn: &str,
) -> Result<(), String> {
    let row = tokio::time::timeout(
        timeout,
        listener.query_one(
            PREFLIGHT_CATALOG_SQL,
            &[&STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE],
        ),
    )
    .await
    .map_err(|_| "Studio live PostgreSQL preflight catalog check timed out".to_string())?
    .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;

    let table: Option<String> = row.try_get(0).map_err(|e| e.to_string())?;
    if table.is_none() {
        return Err(format!(
            "{STUDIO_LIVE_POSTGRES_ATTACHMENT_TABLE} is missing; apply the database migrations first"
        ));
    }
    let has_pk: bool = row.try_get(1).map_err(|e| e.to_string())?;
    let has_idx: bool = row.try_get(2).map_err(|e| e.to_string())?;
    let created_default: Option<String> = row.try_get(3).map_err(|e| e.to_string())?;
    let norm_default = created_default
        .as_deref()
        .map(normalize_created_at_default)
        .unwrap_or_default();
    if !has_pk || !has_idx || !matches!(norm_default.as_str(), "now()" | "current_timestamp") {
        return Err("Socket.IO attachment table must have an id primary key, a valid created_at index, and a current timestamp default".into());
    }

    let listen_sql = format!("LISTEN {}", quote_pg_ident(STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL));
    let unlisten_sql = format!(
        "UNLISTEN {}",
        quote_pg_ident(STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL)
    );
    tokio::time::timeout(timeout, listener.batch_execute(&listen_sql))
        .await
        .map_err(|_| "PostgreSQL preflight LISTEN timed out".to_string())?
        .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;

    let nonce = random_uuid_v4();
    let probe_res =
        verify_preflight_notify_and_attachment(pool, notif_rx, &nonce, timeout, redaction_dsn).await;
    let _ = tokio::time::timeout(timeout, listener.batch_execute(&unlisten_sql)).await;
    probe_res
}

async fn verify_preflight_notify_and_attachment(
    pool: &Pool,
    notif_rx: &mut mpsc::Receiver<Notification>,
    nonce: &str,
    timeout: Duration,
    redaction_dsn: &str,
) -> Result<(), String> {
    let mut client = tokio::time::timeout(timeout, pool.get())
        .await
        .map_err(|_| "Studio live PostgreSQL preflight pool wait timed out".to_string())?
        .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;
    tokio::time::timeout(
        timeout,
        client.execute(
            PG_NOTIFY_SQL,
            &[&STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL, &nonce],
        ),
    )
    .await
    .map_err(|_| "PostgreSQL preflight NOTIFY timed out".to_string())?
    .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;

    tokio::time::timeout(timeout, async {
        loop {
            match notif_rx.recv().await {
                Some(n)
                    if n.channel() == STUDIO_LIVE_POSTGRES_PREFLIGHT_CHANNEL
                        && n.payload() == nonce =>
                {
                    return Ok(());
                }
                Some(_) => continue,
                None => {
                    return Err(
                        "PostgreSQL preflight listener ended before notification delivery"
                            .to_string(),
                    );
                }
            }
        }
    })
    .await
    .map_err(|_| "PostgreSQL cross-session notification was not received before timeout".to_string())??;

    let expected_payload = format!("toonstudio-studio-live-preflight:{nonce}").into_bytes();
    let tx = tokio::time::timeout(timeout, client.transaction())
        .await
        .map_err(|_| "Socket.IO attachment preflight BEGIN timed out".to_string())?
        .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;
    let probe: Result<(), String> = async {
        let inserted = tokio::time::timeout(
            timeout,
            tx.query_one(INSERT_ATTACHMENT_SQL, &[&expected_payload.as_slice()]),
        )
        .await
        .map_err(|_| "Socket.IO attachment preflight INSERT timed out".to_string())?
        .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;
        let attachment_id: i64 = inserted.try_get(0).map_err(|e| e.to_string())?;
        let selected = tokio::time::timeout(
            timeout,
            tx.query_one(PREFLIGHT_SELECT_ATTACHMENT_SQL, &[&attachment_id]),
        )
        .await
        .map_err(|_| "Socket.IO attachment preflight SELECT timed out".to_string())?
        .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;
        let actual_payload: Vec<u8> = selected.try_get(0).map_err(|e| e.to_string())?;
        let has_created_at: bool = selected.try_get(1).map_err(|e| e.to_string())?;
        let id_type: String = selected.try_get(2).map_err(|e| e.to_string())?;
        let created_type: String = selected.try_get(3).map_err(|e| e.to_string())?;
        let payload_type: String = selected.try_get(4).map_err(|e| e.to_string())?;
        if actual_payload != expected_payload {
            return Err("Socket.IO attachment preflight bytea roundtrip did not match".into());
        }
        if !has_created_at
            || !matches!(id_type.as_str(), "bigint" | "int8")
            || created_type != "timestamp with time zone"
            || payload_type != "bytea"
        {
            return Err("Socket.IO attachment preflight expected non-null created_at and int8/timestamptz/bytea columns".into());
        }
        let deleted = tokio::time::timeout(
            timeout,
            tx.execute(DELETE_ATTACHMENT_BY_ID_SQL, &[&attachment_id]),
        )
        .await
        .map_err(|_| "Socket.IO attachment preflight DELETE timed out".to_string())?
        .map_err(|e| bounded_redacted_pg_error(&e.to_string(), redaction_dsn))?;
        if deleted != 1 {
            return Err(
                "Socket.IO attachment preflight DELETE did not remove its temporary row".into(),
            );
        }
        Ok(())
    }
    .await;
    let _ = tokio::time::timeout(timeout, tx.rollback()).await;
    probe
}
