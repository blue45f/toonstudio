use super::*;
use crate::routes::domain_store::{DomainStore, Snapshot, StoreError};
use serde::Deserialize;

#[derive(Deserialize)]
struct RevisionOnly {
    revision: i64,
}

fn load(db: &mut DbHandle, name: &str) -> Result<Option<Snapshot>, StoreError> {
    let result = db
        .execute(
            "SELECT payload_json FROM core_state_kv WHERE ns = $1 AND k = $2",
            &[DbValue::Text("domain".into()), DbValue::Text(name.into())],
        )
        .map_err(|_| StoreError)?;
    result
        .rows
        .first()
        .map(|row| {
            let text = row.first().and_then(DbValue::as_str).ok_or(StoreError)?;
            serde_json::from_str(text).map_err(|_| StoreError)
        })
        .transpose()
}

fn load_revision(db: &mut DbHandle, name: &str) -> Result<i64, StoreError> {
    let result = db
        .execute(
            "SELECT payload_json FROM core_state_kv WHERE ns = $1 AND k = $2",
            &[DbValue::Text("domain".into()), DbValue::Text(name.into())],
        )
        .map_err(|_| StoreError)?;
    match result.rows.first() {
        None => Ok(0),
        Some(row) => {
            let text = row.first().and_then(DbValue::as_str).ok_or(StoreError)?;
            let parsed: RevisionOnly = serde_json::from_str(text).map_err(|_| StoreError)?;
            Ok(parsed.revision)
        }
    }
}

impl RustDbStorage {
    fn resolve_next_revision(
        &self,
        db: &mut DbHandle,
        name: &str,
        expected_next: i64,
    ) -> Result<(), StoreError> {
        let cached = self
            .domain_revisions
            .lock()
            .ok()
            .and_then(|map| map.get(name).copied());
        let revision = match cached {
            Some(rev) => rev,
            None => load_revision(db, name)?,
        };
        if revision.checked_add(1) != Some(expected_next) {
            return Err(StoreError);
        }
        Ok(())
    }

    fn record_loaded_revision(&self, name: &str, revision: i64) {
        if let Ok(mut map) = self.domain_revisions.lock() {
            match map.get_mut(name) {
                Some(cur) if *cur >= revision => {}
                Some(cur) => *cur = revision,
                None => {
                    map.insert(name.to_string(), revision);
                }
            }
        }
    }

    fn record_saved_revision(&self, name: &str, revision: i64, ok: bool) {
        if let Ok(mut map) = self.domain_revisions.lock() {
            if ok {
                map.insert(name.to_string(), revision);
            } else {
                map.remove(name);
            }
        }
    }
}

impl DomainStore for RustDbStorage {
    fn load(&self, name: &str) -> Result<Option<Snapshot>, StoreError> {
        let mut db = self.lock_db().map_err(|_| StoreError)?;
        let snap = load(&mut db, name)?;
        if let Some(ref s) = snap {
            self.record_loaded_revision(name, s.revision);
        }
        Ok(snap)
    }
    fn save(&self, name: &str, next: &Snapshot) -> Result<(), StoreError> {
        let mut db = self.lock_db().map_err(|_| StoreError)?;
        self.resolve_next_revision(&mut db, name, next.revision)?;
        let res = db
            .with_txn(&self.fail_next_writes, |db, txn| {
                upsert_kv_txn(db, txn, "domain", name, next)
            })
            .map_err(|_| StoreError);
        self.record_saved_revision(name, next.revision, res.is_ok());
        drop(db);
        res?;
        self.notify_r2_dirty();
        Ok(())
    }
    fn save_raw_json(
        &self,
        name: &str,
        revision: i64,
        payload_json: &[u8],
    ) -> Result<(), StoreError> {
        let payload_str = std::str::from_utf8(payload_json).map_err(|_| StoreError)?;
        serde_json::from_str::<serde::de::IgnoredAny>(payload_str).map_err(|_| StoreError)?;
        let mut raw = String::with_capacity(32 + payload_str.len());
        raw.push_str("{\"revision\":");
        let mut rbuf = itoa::Buffer::new();
        raw.push_str(rbuf.format(revision));
        raw.push_str(",\"payload\":");
        raw.push_str(payload_str);
        raw.push('}');

        let mut db = self.lock_db().map_err(|_| StoreError)?;
        self.resolve_next_revision(&mut db, name, revision)?;
        let res = db
            .with_txn(&self.fail_next_writes, |db, txn| {
                upsert_kv_raw_txn(db, txn, "domain", name, raw)
            })
            .map_err(|_| StoreError);
        self.record_saved_revision(name, revision, res.is_ok());
        drop(db);
        res?;
        self.notify_r2_dirty();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn save_raw_json_validates_payload_and_load_never_regresses_cached_revision() {
        let storage = RustDbStorage::open_in_memory().expect("open rust db");
        assert!(storage.save_raw_json("test_domain", 1, b"").is_err());
        assert!(storage.save_raw_json("test_domain", 1, b"{bad").is_err());
        assert!(storage
            .save_raw_json("test_domain", 1, b"{\"ok\":true} trailing")
            .is_err());

        storage
            .save_raw_json("test_domain", 1, br#"{"ok":true}"#)
            .expect("valid json saves rev 1");
        storage
            .save(
                "test_domain",
                &Snapshot {
                    revision: 2,
                    payload: json!({"ok": true, "step": 2}),
                },
            )
            .expect("saves rev 2");
        // Stale revision update must never regress cached rev 2 back to rev 1.
        storage.record_loaded_revision("test_domain", 1);
        assert!(storage
            .save(
                "test_domain",
                &Snapshot {
                    revision: 2,
                    payload: json!({"stale": true}),
                },
            )
            .is_err());
        storage
            .save(
                "test_domain",
                &Snapshot {
                    revision: 3,
                    payload: json!({"ok": true, "step": 3}),
                },
            )
            .expect("advances from rev 2 to rev 3");
        let loaded = storage.load("test_domain").unwrap().unwrap();
        assert_eq!(loaded.revision, 3);
        assert_eq!(loaded.payload["step"], 3);
    }
}
