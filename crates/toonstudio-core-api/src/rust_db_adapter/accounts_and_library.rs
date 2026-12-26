use super::*;
impl RustDbStorage {
    pub(super) fn hydrate_session_floor_from_db(
        handle: &mut DbHandle,
        cache: &InMemoryStorage,
    ) -> Result<(), ToonDbError> {
        let rows = handle.execute(
            "SELECT payload_json FROM core_state_kv WHERE ns = $1 AND k = $2",
            &[
                DbValue::Text("auth_meta".into()),
                DbValue::Text("min_session_version".into()),
            ],
        )?;
        if let Some(json_str) = rows
            .rows
            .first()
            .and_then(|r| r.first())
            .and_then(DbValue::as_str)
        {
            if let Ok(min_ver) = serde_json::from_str::<u64>(json_str) {
                if let Ok(mut g) = cache.inner.write() {
                    g.min_session_version = g.min_session_version.max(min_ver);
                }
            }
        }
        Ok(())
    }
    pub(super) fn db_create_user(&self, mut user: UserRecord) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        if self.cache.find_user_by_email(&user.email).is_some() {
            return Ok(false);
        }
        let floor = self
            .cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock poisoned".into()))?
            .min_session_version
            .max(1);
        user.session_version = user.session_version.max(floor);
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &user)
        })?;
        let out = self.cache.create_user(user)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(out)
    }
    pub(super) fn db_rollback_provisional_user(&self, user_id: &str) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        let Some(user) = self.cache.find_user_by_id(user_id) else {
            return Ok(false);
        };
        if user.password_hash.is_some() || !user.linked_providers.is_empty() {
            return Ok(false);
        }
        db.with_txn(&self.fail_next_writes, |h, txn| {
            h.execute_in_txn(
                txn,
                "DELETE FROM core_state_kv WHERE ns = 'user' AND k = $1",
                &[DbValue::Text(user_id.into())],
            )?;
            h.execute_in_txn(
                txn,
                "DELETE FROM \"user\" WHERE id = $1",
                &[DbValue::Text(user_id.into())],
            )?;
            Ok(())
        })
        .inspect_err(|err| {
            eprintln!(
                "{}",
                serde_json::json!({
                    "level": "error",
                    "event": "rust_db_rollback_provisional_user_failed",
                    "userId": user_id,
                    "error": err.to_string(),
                })
            );
        })?;
        let removed = self
            .cache
            .rollback_provisional_user(user_id)
            .inspect_err(|err| {
                eprintln!(
                    "{}",
                    serde_json::json!({
                        "level": "error",
                        "event": "cache_rollback_provisional_user_failed",
                        "userId": user_id,
                        "error": err.to_string(),
                    })
                );
            })?;
        drop(db);
        self.notify_r2_dirty();
        Ok(removed)
    }
    pub(super) fn db_verify_user_email(
        &self,
        user_id: &str,
        verified_at: &str,
    ) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        let Some(mut u) = self.cache.find_user_by_id(user_id) else {
            return Ok(false);
        };
        if u.status != "active" {
            return Ok(false);
        }
        u.email_verified_at = Some(verified_at.to_string());
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &u)
        })?;
        let out = self.cache.verify_user_email(user_id, verified_at)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(out)
    }
    pub(super) fn db_revoke_user_sessions(&self, user_id: &str) -> Result<u64, StorageError> {
        if user_id.starts_with("demo-") {
            return Ok(1);
        }
        let mut db = self.lock_db()?;
        let floor = self
            .cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock poisoned".into()))?
            .min_session_version
            .max(1);
        let mut u = self
            .cache
            .find_user_by_id(user_id)
            .ok_or_else(|| StorageError::NotFound("user_not_found".into()))?;
        u.session_version = u.session_version.saturating_add(1).max(floor);
        let next_ver = u.session_version;
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &u)
        })?;
        let _ = self.cache.revoke_user_sessions(user_id)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(next_ver)
    }
    pub(super) fn db_revoke_all_user_sessions(
        &self,
        min_session_version: u64,
    ) -> Result<usize, StorageError> {
        let mut db = self.lock_db()?;
        let (next_floor, mutated_users) = {
            let g = self
                .cache
                .inner
                .read()
                .map_err(|_| StorageError::Unavailable("cache lock poisoned".into()))?;
            let next_floor = g.min_session_version.max(min_session_version.max(1));
            let users: Vec<UserRecord> = g
                .users_by_id
                .values()
                .cloned()
                .map(|mut u| {
                    u.session_version = u.session_version.saturating_add(1).max(next_floor);
                    u
                })
                .collect();
            (next_floor, users)
        };
        db.with_txn(&self.fail_next_writes, |h, txn| {
            upsert_kv_txn(h, txn, "auth_meta", "min_session_version", &next_floor)?;
            for u in &mutated_users {
                persist_user_txn(h, txn, u)?;
            }
            Ok(())
        })?;
        let count = self.cache.revoke_all_user_sessions(next_floor)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(count)
    }
    pub(super) fn db_admin_set_user_role(
        &self,
        user_id: &str,
        role: &str,
    ) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        let floor = self
            .cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock poisoned".into()))?
            .min_session_version
            .max(1);
        let Some(mut u) = self.cache.find_user_by_id(user_id) else {
            return Ok(false);
        };
        u.role = role.to_string();
        u.session_version = u.session_version.saturating_add(1).max(floor);
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &u)
        })?;
        let out = self.cache.admin_set_user_role(user_id, role)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(out)
    }
    pub(super) fn db_admin_set_user_status(
        &self,
        user_id: &str,
        status: &str,
        now_iso: &str,
    ) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        let floor = self
            .cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock poisoned".into()))?
            .min_session_version
            .max(1);
        let Some(mut u) = self.cache.find_user_by_id(user_id) else {
            return Ok(false);
        };
        u.status = status.to_string();
        if status == "active" {
            u.deleted_at = None;
        } else {
            if status == "deleted" {
                u.deleted_at = Some(now_iso.to_string());
            }
            u.session_version = u.session_version.saturating_add(1).max(floor);
        }
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &u)
        })?;
        let out = self.cache.admin_set_user_status(user_id, status, now_iso)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(out)
    }
    pub(super) fn db_unlink_provider(
        &self,
        user_id: &str,
        provider: &str,
    ) -> Result<(bool, u64), StorageError> {
        let mut db = self.lock_db()?;
        let mut u = self
            .cache
            .find_user_by_id(user_id)
            .ok_or_else(|| StorageError::Forbidden("다시 로그인해 주세요.".into()))?;
        if !u.linked_providers.contains(provider) {
            return Ok((false, u.session_version));
        }
        let method_count = u.linked_providers.len() + usize::from(u.password_hash.is_some());
        if method_count <= 1 {
            return Err(StorageError::Conflict {
                code: "LAST_LOGIN_METHOD".into(),
                message:
                    "마지막 로그인 수단은 해제할 수 없어요. 다른 로그인 수단을 먼저 연결해 주세요."
                        .into(),
                details: None,
            });
        }
        u.linked_providers.remove(provider);
        u.session_version += 1;
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &u)
        })?;
        let out = self.cache.unlink_provider(user_id, provider)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(out)
    }
    pub(super) fn db_force_unlink_provider(
        &self,
        user_id: &str,
        provider: &str,
    ) -> Result<bool, StorageError> {
        let mut db = self.lock_db()?;
        let Some(mut u) = self.cache.find_user_by_id(user_id) else {
            return Ok(false);
        };
        if !u.linked_providers.remove(provider) {
            return Ok(false);
        }
        db.with_txn(&self.fail_next_writes, |h, txn| {
            persist_user_txn(h, txn, &u)
        })?;
        let out = self.cache.force_unlink_provider(user_id, provider)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(out)
    }
    pub(super) fn db_issue_one_time_token(
        &self,
        purpose: &str,
        user_id: &str,
        token_hash: &str,
        expires_at_ms: u64,
    ) -> Result<(), StorageError> {
        let mut db = self.lock_db()?;
        let tok = StoredToken {
            purpose: purpose.to_string(),
            token_hash: token_hash.to_string(),
            entry: OneTimeTokenEntry {
                user_id: user_id.to_string(),
                expires_at_ms,
                consumed: false,
            },
        };
        db.with_txn(&self.fail_next_writes, |h, txn| {
            upsert_kv_txn(
                h,
                txn,
                "one_time_token",
                &format!("{purpose}:{token_hash}"),
                &tok,
            )
        })?;
        self.cache
            .issue_one_time_token(purpose, user_id, token_hash, expires_at_ms)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(())
    }
    pub(super) fn db_consume_one_time_token(
        &self,
        purpose: &str,
        token_hash: &str,
        now_ms: u64,
    ) -> Result<Option<String>, StorageError> {
        let mut db = self.lock_db()?;
        let existing = self.cache.inner.read().ok().and_then(|g| {
            g.one_time_tokens
                .get(&(purpose.to_string(), token_hash.to_string()))
                .cloned()
        });
        let Some(mut entry) = existing else {
            return Ok(None);
        };
        if entry.consumed || entry.expires_at_ms <= now_ms {
            return Ok(None);
        }
        entry.consumed = true;
        let tok = StoredToken {
            purpose: purpose.to_string(),
            token_hash: token_hash.to_string(),
            entry: entry.clone(),
        };
        db.with_txn(&self.fail_next_writes, |h, txn| {
            upsert_kv_txn(
                h,
                txn,
                "one_time_token",
                &format!("{purpose}:{token_hash}"),
                &tok,
            )
        })?;
        let out = self
            .cache
            .consume_one_time_token(purpose, token_hash, now_ms)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(out)
    }
    pub(super) fn db_get_project_library(&self, user_id: &str) -> Vec<StudioProjectLibraryEntry> {
        self.cache.get_project_library(user_id)
    }
    pub(super) fn db_sync_project_library(
        &self,
        user_id: &str,
        incoming: Vec<StudioProjectLibraryEntry>,
        deleted_ids: Vec<String>,
    ) -> Result<Vec<StudioProjectLibraryEntry>, StorageError> {
        let mut db = self.lock_db()?;
        let prev_map = self
            .cache
            .inner
            .read()
            .map_err(|_| StorageError::Unavailable("cache lock poisoned".into()))?
            .project_libraries
            .get(user_id)
            .cloned();
        let merged = self
            .cache
            .sync_project_library(user_id, incoming, deleted_ids.clone())?;
        let now = unix_timestamp_ms() as i64;
        let res = db.with_txn(&self.fail_next_writes, |h, txn| {
            for del in &deleted_ids {
                h.execute_in_txn(
                    txn,
                    "DELETE FROM core_state_kv WHERE ns = 'project_library' AND k = $1",
                    &[DbValue::Text(format!("{user_id}:{del}"))],
                )?;
                h.execute_in_txn(
                    txn,
                    "DELETE FROM studio_project_library WHERE userId = $1 AND projectId = $2",
                    &[DbValue::Text(user_id.into()), DbValue::Text(del.clone())],
                )?;
            }
            for entry in &merged {
                upsert_kv_txn(h, txn, "project_library", &format!("{user_id}:{}", entry.id), entry)?;
                let j = serde_json::to_string(entry)
                    .map_err(|e| ToonDbError::Serialization(e.to_string()))?;
                let upd = parse_iso8601_ms(&entry.updated_at).unwrap_or(now);
                h.execute_in_txn(
                    txn,
                    "INSERT OR REPLACE INTO studio_project_library (userId, projectId, entryJson, entryUpdatedAt, syncedAt) VALUES ($1, $2, $3, $4, $5)",
                    &[DbValue::Text(user_id.into()), DbValue::Text(entry.id.clone()), DbValue::Text(j), DbValue::Int64(upd), DbValue::Int64(now)],
                )?;
            }
            Ok(())
        });
        if let Err(err) = res {
            if let Ok(mut g) = self.cache.inner.write() {
                match prev_map {
                    Some(m) => {
                        g.project_libraries.insert(user_id.to_string(), m);
                    }
                    None => {
                        g.project_libraries.remove(user_id);
                    }
                }
            }
            return Err(err);
        }
        drop(db);
        self.notify_r2_dirty();
        Ok(merged)
    }
}
