use super::*;
pub(crate) fn upsert_kv_raw_txn(
    db: &mut DbHandle,
    txn: TxnId,
    ns: &str,
    key: &str,
    json_str: String,
) -> Result<(), ToonDbError> {
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO core_state_kv (ns, k, payload_json) VALUES ($1, $2, $3)",
        &[
            DbValue::Text(ns.into()),
            DbValue::Text(key.into()),
            DbValue::Text(json_str),
        ],
    )?;
    Ok(())
}

pub(crate) fn upsert_kv_txn<T: Serialize>(
    db: &mut DbHandle,
    txn: TxnId,
    ns: &str,
    key: &str,
    val: &T,
) -> Result<(), ToonDbError> {
    let json_str =
        serde_json::to_string(val).map_err(|e| ToonDbError::Serialization(e.to_string()))?;
    upsert_kv_raw_txn(db, txn, ns, key, json_str)
}

pub(crate) fn persist_user_txn(
    db: &mut DbHandle,
    txn: TxnId,
    u: &UserRecord,
) -> Result<(), ToonDbError> {
    upsert_kv_txn(db, txn, "user", &u.id, u)?;
    let verified_ts = u.email_verified_at.as_deref().and_then(parse_iso8601_ms);
    let created_ts = parse_iso8601_ms(&u.created_at).unwrap_or(0);
    let role_json = serde_json::to_string(
        u.creator_role_profile
            .as_ref()
            .unwrap_or(&Value::Object(Default::default())),
    )
    .unwrap_or_else(|_| "{}".into());
    db.execute_in_txn(
        txn,
        "INSERT OR REPLACE INTO \"user\" (id, name, email, emailVerified, image, role, status, sessionVersion, passwordHash, creatorRoleProfile, createdAt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
        &[
            DbValue::Text(u.id.clone()),
            u.name.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
            DbValue::Text(u.email.clone()),
            verified_ts.map(DbValue::Int64).unwrap_or(DbValue::Null),
            u.image.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
            DbValue::Text(u.role.clone()),
            DbValue::Text(u.status.clone()),
            DbValue::Int64(u.session_version as i64),
            u.password_hash.clone().map(DbValue::Text).unwrap_or(DbValue::Null),
            DbValue::Text(role_json),
            DbValue::Int64(created_ts),
        ],
    )?;
    Ok(())
}

impl RustDbStorage {
    pub(super) fn open_from_env_impl() -> Result<Self, ToonDbError> {
        let r2_cfg = r2_durability::R2DurabilityConfig::from_env().map_err(ToonDbError::Io)?;
        if let Ok(path) = std::env::var("TOONSTUDIO_RUST_DB_PATH") {
            let trimmed = path.trim();
            if !trimmed.is_empty() {
                let db_path = Path::new(trimmed);
                let Some(cfg) = r2_cfg else {
                    return Self::open_file(db_path);
                };
                let _ = r2_durability::restore_from_r2_if_missing(db_path, &cfg)
                    .map_err(ToonDbError::Io)?;
                let mut handle = DbHandle::File(ToonDb::open_with_config(
                    db_path,
                    ToonDbConfig {
                        buffer_frames: cfg.pager_cache_pages,
                        ..ToonDbConfig::default()
                    },
                )?);
                let cache = InMemoryStorage::new();
                init_and_hydrate(&mut handle, &cache)?;
                let db = Arc::new(Mutex::new(handle));
                let r2_handle = r2_durability::R2DurabilityHandle::spawn(
                    Arc::clone(&db),
                    db_path.to_path_buf(),
                    cfg,
                )
                .map_err(ToonDbError::Io)?;
                return Ok(Self {
                    db,
                    cache,
                    fail_next_writes: WriteFaultInjector::new(),
                    poisoned: AtomicBool::new(false),
                    backend_label: "toonstudio-rust-db (file-wal+r2)".to_string(),
                    r2_durability: Some(r2_handle),
                    domain_revisions: Mutex::new(std::collections::HashMap::new()),
                });
            }
        }
        if r2_cfg.is_some() {
            return Err(ToonDbError::Io(
                "R2 내구성이 설정되었으나 TOONSTUDIO_RUST_DB_PATH가 비어 있습니다(fail-closed)"
                    .into(),
            ));
        }
        Self::open_in_memory()
    }

    pub(super) fn lock_db(&self) -> Result<std::sync::MutexGuard<'_, DbHandle>, StorageError> {
        self.db.lock().map_err(|_| {
            self.poisoned.store(true, Ordering::SeqCst);
            StorageError::Unavailable("db lock poisoned".into())
        })
    }

    pub(super) fn write_with_db<T>(
        &self,
        f: impl FnOnce(&mut DbHandle) -> Result<T, StorageError>,
    ) -> Result<T, StorageError> {
        let mut db = self.lock_db()?;
        let out = f(&mut db)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(out)
    }

    pub(super) fn write_domain<T>(
        &self,
        f: impl FnOnce(&mut DbHandle, &WriteFaultInjector, &InMemoryStorage) -> Result<T, StorageError>,
    ) -> Result<T, StorageError> {
        self.write_with_db(|db| f(db, &self.fail_next_writes, &self.cache))
    }

    pub(super) fn exec_graph_op<F>(
        &self,
        keys: GraphTouchedKeys,
        cache_op: F,
    ) -> Result<Value, StorageError>
    where
        F: FnOnce(&InMemoryStorage) -> Result<Value, StorageError>,
    {
        let mut db = self.lock_db()?;
        let backup = capture_graph_backup(&self.cache.inner, &keys);
        let out = cache_op(&self.cache)?;
        if out.get("replayed").and_then(Value::as_bool) == Some(true) {
            return Ok(out);
        }
        if let Err(err) = db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_graph_keys_in_txn(h, txn, &self.cache.inner, &keys)
        }) {
            restore_graph_backup(&self.cache.inner, backup);
            return Err(err);
        }
        drop(db);
        self.notify_r2_dirty();
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_ready_is_lock_free_while_db_mutex_is_held() {
        let storage = RustDbStorage::open_in_memory().expect("open in-memory");
        let _guard = storage.lock_db().expect("lock db");
        assert!(storage.is_ready());
    }
}
