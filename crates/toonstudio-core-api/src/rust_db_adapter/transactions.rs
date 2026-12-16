use super::*;
pub(crate) fn upsert_kv_txn<T: Serialize>(
    db: &mut DbHandle,
    txn: TxnId,
    ns: &str,
    key: &str,
    val: &T,
) -> Result<(), ToonDbError> {
    let json_str =
        serde_json::to_string(val).map_err(|e| ToonDbError::Serialization(e.to_string()))?;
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
    pub(super) fn lock_db(&self) -> Result<std::sync::MutexGuard<'_, DbHandle>, StorageError> {
        self.db
            .lock()
            .map_err(|_| StorageError::Unavailable("db lock poisoned".into()))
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
        Ok(out)
    }
}
