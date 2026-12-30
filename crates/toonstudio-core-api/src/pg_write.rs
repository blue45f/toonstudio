//! Standalone, opt-in snapshot writer. Never promote the PostgreSQL read pool.
use crate::pg_read::{
    build_connection_config, build_deadpool, build_shared_pg_runtime, PgReadSettings,
};
use crate::pg_tls::{build_tls_client_config, parse_pg_dsn};
use crate::routes::domain_store::{DomainStore, Snapshot, StoreError};
use std::{future::Future, sync::Arc, time::Duration};
use tokio::runtime::Runtime;

pub(crate) struct PgWritePool {
    runtime: Arc<Runtime>,
    pool: deadpool_postgres::Pool,
}
impl PgWritePool {
    pub fn open(settings: &PgReadSettings) -> Result<Self, StoreError> {
        let runtime = build_shared_pg_runtime().map_err(|_| StoreError)?;
        Self::open_with_runtime(settings, runtime)
    }
    pub(crate) fn open_with_runtime(
        settings: &PgReadSettings,
        runtime: Arc<Runtime>,
    ) -> Result<Self, StoreError> {
        let parsed =
            parse_pg_dsn(&settings.dsn, settings.connection_mode).map_err(|_| StoreError)?;
        let roots: Vec<_> = settings.extra_ca_paths.iter().map(String::as_str).collect();
        let tls = build_tls_client_config(parsed.tls_mode, &roots, settings.cert_sha256_pin)
            .map_err(|_| StoreError)?;
        let cfg = build_connection_config(
            &parsed,
            "toonstudio-core-api-domain-write",
            parsed.extra_options.clone(),
        );
        let pool = build_deadpool(cfg, tls, settings.max_size.clamp(1, 10), &settings.dsn)
            .map_err(|_| StoreError)?;
        let writer = Self { runtime, pool };
        writer.run(|client| async move {
            client.batch_execute(
                "CREATE TABLE IF NOT EXISTS public.toonstudio_core_domains (
                    name text PRIMARY KEY, revision bigint NOT NULL CHECK(revision > 0), payload jsonb NOT NULL
                )",
            ).await
        })?;
        Ok(writer)
    }
    fn run<T, F: Future<Output = Result<T, tokio_postgres::Error>>>(
        &self,
        op: impl FnOnce(deadpool_postgres::Client) -> F,
    ) -> Result<T, StoreError> {
        self.runtime.block_on(async {
            tokio::time::timeout(Duration::from_secs(6), async {
                let wait = crate::http_metrics::stage("pg_write_wait");
                let c = self.pool.get().await.map_err(|_| StoreError)?;
                drop(wait);
                let _operation = crate::http_metrics::stage("pg_write_op");
                op(c).await.map_err(|_| StoreError)
            })
            .await
            .map_err(|_| StoreError)?
        })
    }
}
impl DomainStore for PgWritePool {
    fn load(&self, name: &str) -> Result<Option<Snapshot>, StoreError> {
        self.run(|c| async move {
            c.query_opt(
                "SELECT revision,payload FROM public.toonstudio_core_domains WHERE name=$1",
                &[&name],
            )
            .await?
            .map(|row| {
                Ok(Snapshot {
                    revision: row.try_get(0)?,
                    payload: row.try_get(1)?,
                })
            })
            .transpose()
        })
    }
    fn save(&self, name: &str, next: &Snapshot) -> Result<(), StoreError> {
        let sql = if next.revision == 1 {
            "INSERT INTO public.toonstudio_core_domains(name,revision,payload)
             VALUES ($1,$2,$3) ON CONFLICT DO NOTHING"
        } else {
            "UPDATE public.toonstudio_core_domains SET revision=$2,payload=$3
             WHERE name=$1 AND revision=$2::bigint-1"
        };
        let affected = self.run(|c| async move {
            c.execute(sql, &[&name, &next.revision, &next.payload])
                .await
        })?;
        if affected == 1 {
            Ok(())
        } else {
            Err(StoreError)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{config::ServerConfig, crypto::random_uuid_v4};
    use serde_json::json;

    #[test]
    #[ignore = "requires a disposable TEST_DOMAIN_PG17_DSN database"]
    fn pg17_reconnect_and_reject_stale_revisions() {
        let dsn = std::env::var("TEST_DOMAIN_PG17_DSN").unwrap();
        let config =
            ServerConfig::from_env_map(|name| (name == "RUST_PG_WRITE_DSN").then(|| dsn.clone()))
                .unwrap();
        let settings = config.pg_write_settings.unwrap();
        let name = random_uuid_v4();
        let writer = PgWritePool::open(&settings).unwrap();
        let initial = Snapshot {
            revision: 1,
            payload: json!({"a":[1,2]}),
        };
        assert!(writer.load(&name).unwrap().is_none());
        writer.save(&name, &initial).unwrap();
        assert!(writer.save(&name, &initial).is_err());
        let next = Snapshot {
            revision: 2,
            payload: json!({"a":[3]}),
        };
        writer.save(&name, &next).unwrap();
        drop(writer);
        let new = PgWritePool::open(&settings).unwrap();
        assert!(new.save(&name, &next).is_err());
        let saved = new.load(&name).unwrap().unwrap();
        assert_eq!(saved.revision, 2);
        assert_eq!(saved.payload, next.payload);
    }
}
