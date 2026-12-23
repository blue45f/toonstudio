use super::*;
use crate::routes::domain_store::{DomainStore, Snapshot, StoreError};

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
impl DomainStore for RustDbStorage {
    fn load(&self, name: &str) -> Result<Option<Snapshot>, StoreError> {
        let mut db = self.lock_db().map_err(|_| StoreError)?;
        load(&mut db, name)
    }
    fn save(&self, name: &str, next: &Snapshot) -> Result<(), StoreError> {
        let mut db = self.lock_db().map_err(|_| StoreError)?;
        let revision = load(&mut db, name)?.map_or(0, |s| s.revision);
        if revision.checked_add(1) != Some(next.revision) {
            return Err(StoreError);
        }
        db.with_txn(&self.fail_next_writes, |db, txn| {
            upsert_kv_txn(db, txn, "domain", name, next)
        })
        .map_err(|_| StoreError)?;
        drop(db);
        self.notify_r2_dirty();
        Ok(())
    }
}
