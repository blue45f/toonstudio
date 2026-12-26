use super::*;
impl RustDbStorage {
    pub(super) fn db_create_upload_session(
        &self,
        session: UploadSessionRecord,
    ) -> Result<UploadSessionRecord, StorageError> {
        self.write_domain(|db, f, c| crate::rust_db_uploads::create_upload_session_db(db, f, c, session))
    }
    pub(super) fn db_get_upload_session(
        &self,
        owner: &str,
        session_id: &str,
        now_ms: u64,
    ) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
        self.cache.get_upload_session(owner, session_id, now_ms)
    }
    pub(super) fn db_put_upload_chunk(
        &self,
        owner: &str,
        session_id: &str,
        chunk_index: u32,
        bytes: bytes::Bytes,
        now_ms: u64,
        ttl_ms: u64,
    ) -> Result<(bool, usize, u32, String), StorageError> {
        self.write_domain(|db, f, c| {
            crate::rust_db_uploads::put_upload_chunk_db(
                db,
                f,
                c,
                crate::rust_db_uploads::PutUploadChunkCmd {
                    owner,
                    session_id,
                    chunk_index,
                    bytes,
                    now_ms,
                    ttl_ms,
                },
            )
        })
    }
    pub(super) fn db_complete_upload_session(
        &self,
        owner: &str,
        session_id: &str,
        now_ms: u64,
    ) -> Result<Value, StorageError> {
        self.write_domain(|db, f, c| {
            crate::rust_db_uploads::complete_upload_session_db(db, f, c, owner, session_id, now_ms)
        })
    }
    pub(super) fn db_abort_upload_session(
        &self,
        owner: &str,
        session_id: &str,
    ) -> Result<(UploadSessionRecord, Vec<u32>, u64), StorageError> {
        self.write_domain(|db, f, c| {
            crate::rust_db_uploads::abort_upload_session_db(db, f, c, owner, session_id)
        })
    }
    pub(super) fn db_purge_expired_upload_sessions(
        &self,
        now_ms: u64,
    ) -> Result<(Vec<String>, usize), StorageError> {
        self.write_domain(|db, f, c| {
            crate::rust_db_uploads::purge_expired_upload_sessions_db(db, f, c, now_ms)
        })
    }
    pub(super) fn db_record_traffic_event(
        &self,
        event: TrafficEventRecord,
    ) -> Result<(), StorageError> {
        self.write_with_db(|db| {
            let id = format!(
                "tr_{}_{}",
                unix_timestamp_ms(),
                self.cache.traffic_event_count() + 1
            );
            db.with_txn(&self.fail_next_writes, |h, txn| {
                upsert_kv_txn(h, txn, "traffic_event", &id, &event)?;
                h.execute_in_txn(
                    txn,
                    "INSERT OR REPLACE INTO traffic_analytics_event (id, occurredAt, visitorHash, sessionHash, path, source, medium, deviceType, isBot) VALUES ($1, $2, $3, $4, $5, 'web', 'direct', 'desktop', 0)",
                    &[
                        DbValue::Text(id.clone()),
                        DbValue::Text(event.occurred_at.clone()),
                        DbValue::Text(event.visitor_hash.clone()),
                        DbValue::Text(event.session_hash.clone()),
                        DbValue::Text(event.path.clone()),
                    ],
                )?;
                Ok(())
            })?;
            self.cache.record_traffic_event(event)
        })
    }
    pub(super) fn db_traffic_event_count(&self) -> usize {
        self.cache.traffic_event_count()
    }
    pub(super) fn db_with_traffic_events(&self, f: &mut dyn FnMut(&[TrafficEventRecord])) {
        self.cache.with_traffic_events(f);
    }
    pub(super) fn db_get_monthly_credits_snapshot(
        &self,
        user_id: Option<&str>,
        utc_month: &str,
        utc_day: &str,
    ) -> MonthlyCreditsSnapshot {
        let mut snap = self
            .cache
            .get_monthly_credits_snapshot(user_id, utc_month, utc_day);
        snap.source = "toonstudio-rust-db".into();
        snap
    }
    pub(super) fn db_corrupt_upload_chunk_bytes(&self, session_id: &str, chunk_index: u32) -> bool {
        let Ok(mut db) = self.lock_db() else {
            return false;
        };
        if !self
            .cache
            .corrupt_upload_chunk_bytes(session_id, chunk_index)
        {
            return false;
        }
        let chunk_snap = self.cache.inner.read().ok().and_then(|g| {
            g.upload_chunks
                .get(&(session_id.to_string(), chunk_index))
                .cloned()
        });
        if let Some(chunk) = chunk_snap {
            let ok = db
                .with_txn(&self.fail_next_writes, |h, txn| {
                    crate::rust_db_uploads::persist_upload_chunk_txn(
                        h,
                        txn,
                        session_id,
                        chunk_index,
                        &chunk.sha256,
                        &chunk.bytes,
                    )
                })
                .is_ok();
            drop(db);
            if ok {
                self.notify_r2_dirty();
            }
            return ok;
        }
        false
    }
}
