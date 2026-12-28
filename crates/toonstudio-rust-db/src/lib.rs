#![forbid(unsafe_code)]
//! ToonStudio 순수 Rust 임베디드 고성능 ACID 스토리지 엔진.
//!
//! 4KiB 페이지 버퍼 풀, `TSWAL` CRC32 Write-Ahead Log, 페이지 B+Tree + MVCC 스냅샷 격리(`xmin`/`xmax`),
//! SQLite/libSQL 방언 실행기, Core 13개 테이블 부트스트랩, R2 불변 스냅샷 아카이브,
//! 그리고 `studio_unified_fabric` Outbox + `studio_llm_hybrid_store` HNSW/BM25/BranchMemory 브리지를 통합한다.

mod btree_page_codec;
pub mod btree_table_engine;
pub mod catalog_codec;
pub mod catalog_schema;
pub mod check_predicate;
pub mod checksum_crypto;
pub mod crash_device;
pub mod decimal;
pub mod fast_int_hash;
pub mod fk_constraint;
pub mod foreign_key_enforce;
mod hlc_stroke_codec;
pub mod hlc_stroke_store;
pub mod hybrid_rag_bridge;
pub mod index_planner;
pub mod jsonb_codec;
pub mod jsonb_parse;
pub mod key_codec;
mod mvcc_commit;
pub mod mvcc_row_key;
pub mod mvcc_timeline;
pub mod mvcc_txn;
pub mod mvcc_version;
pub mod object_snapshot_sync;
pub mod pager_buffer;
pub mod pager_page_device;
#[cfg(feature = "pg-migrate")]
pub mod parity_verifier;
#[cfg(feature = "pg-migrate")]
pub mod pg_schema_catalog;
#[cfg(feature = "pg-migrate")]
pub mod pg_table_stream;
#[cfg(feature = "pg-migrate")]
pub mod pg_tls_client;
#[cfg(feature = "r2-tls")]
mod r2_http_parse;
#[cfg(feature = "r2-tls")]
pub mod r2_https_transport;
pub mod record_codec;
pub mod secondary_index;
pub mod sql_ast;
pub mod sql_eval;
pub mod sql_executor;
pub mod sql_expr_parser;
mod sql_join_group;
pub mod sql_parser;
pub mod sql_pk_lookup;
pub mod sql_query_exec;
pub mod sql_runtime_builtins;
pub mod sql_tokenizer;
pub mod storage_traits;
pub mod txn_clock;
mod wal_archive_types;
pub mod wal_codec;
mod wal_frame_codec;
pub mod wal_journal;
pub mod wal_pitr;
pub mod wal_segment;
pub mod wal_shipper;

pub use btree_table_engine::{PageBTreeCursor, PagedBTree, BTREE_PAGE_FORMAT_VERSION};
pub use catalog_codec::{TableColumnSchema, TableIndexSchema, TableSchema};
pub use catalog_schema::{bootstrap_core_schema, CORE_SCHEMA_SQL, CORE_TABLE_NAMES};
pub use checksum_crypto::{
    crc32_ieee, hash_password_pbkdf2, hmac_sha256, pbkdf2_hmac_sha256, sha256, sha256_hex,
    sign_r2_sigv4, verify_password_pbkdf2, SigV4Request, SigV4SignedHeaders,
};
pub use hybrid_rag_bridge::{HybridBridgeConfig, HybridRagBridge};
pub use mvcc_row_key::SmallRowKey;
pub use mvcc_txn::MvccStorageEngine;
pub use mvcc_version::{MvccSnapshot, MvccVersionEntry};
pub use object_snapshot_sync::{
    capture_raw_consistent_snapshot, decode_snapshot_archive, encode_raw_snapshot,
    encode_snapshot_archive, encode_snapshot_archive_raw, export_pager_snapshot,
    restore_pager_snapshot, DecodedSnapshotArchive, InMemorySnapshotTransport,
    RawConsistentSnapshot, SnapshotManifest, SnapshotRestoreStats,
};
pub use pager_buffer::{FilePageDevice, InMemoryPageDevice, PagerBufferPool, PagerStats};
pub use record_codec::{
    cosine_similarity, decode_row, encode_row, encoded_row_len, json_extract_path, json_is_valid,
    vector_distance_cos, ColumnType, DbValue,
};
pub use sql_executor::SqlExecutor;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
pub use storage_traits::{
    BTreeCursor, ExecuteOutput, HybridIndexSink, Lsn, PageDevice, PageId, SnapshotObjectMeta,
    SnapshotTransport, SqlDialectEngine, ToonDbError, TxnId, WalJournalStore, PAGE_SIZE,
};
pub use studio_llm_hybrid_store::{
    AgentMemoryFact, HybridRagQuery, HybridRagResponse, SemanticCacheHit, SemanticCacheWrite,
    StoryEntityKind, StoryGraphEdge, StoryRelationKind,
};
pub use studio_unified_fabric::{LeasedOutboxBatch, OutboxRelayTelemetry, RelayCircuitState};
pub use wal_journal::{RawWalTailSlice, WalJournal, WalReadCursor, WalRecoveryStats, WalStats};

/// `ToonDb` 인스턴스 구성 옵션.
#[derive(Debug, Clone, Copy)]
pub struct ToonDbConfig {
    pub buffer_frames: usize,
    pub bootstrap_core_schema: bool,
    pub rag_config: HybridBridgeConfig,
}

impl Default for ToonDbConfig {
    fn default() -> Self {
        Self {
            buffer_frames: 256,
            bootstrap_core_schema: true,
            rag_config: HybridBridgeConfig::default(),
        }
    }
}

/// 체크포인트 실행 결과 통계.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CheckpointStats {
    pub checkpoint_seq: u64,
    pub flushed_pages: usize,
}

/// 순수 Rust 임베디드 고성능 ACID 스토리지 엔진 파사드.
pub struct ToonDb<D: PageDevice, W: WalJournalStore> {
    executor: SqlExecutor<D, W>,
    bridge: HybridRagBridge,
    recovery_stats: WalRecoveryStats,
}

impl ToonDb<InMemoryPageDevice, WalJournal> {
    pub fn open_in_memory() -> Result<Self, ToonDbError> {
        Self::open_in_memory_with_config(ToonDbConfig::default())
    }

    pub fn open_in_memory_with_config(config: ToonDbConfig) -> Result<Self, ToonDbError> {
        let device = InMemoryPageDevice::new();
        let pager = PagerBufferPool::new(device, config.buffer_frames)?;
        let wal = WalJournal::open_in_memory()?;
        Self::from_parts(pager, wal, WalRecoveryStats::default(), config)
    }
}

impl ToonDb<FilePageDevice, WalJournal> {
    pub fn open(path: impl AsRef<Path>) -> Result<Self, ToonDbError> {
        Self::open_with_config(path, ToonDbConfig::default())
    }

    pub fn open_with_config(
        path: impl AsRef<Path>,
        config: ToonDbConfig,
    ) -> Result<Self, ToonDbError> {
        let path_ref = path.as_ref();
        let device = FilePageDevice::open(path_ref)?;
        let mut pager = PagerBufferPool::new(device, config.buffer_frames)?;
        let mut wal_os: OsString = path_ref.as_os_str().to_os_string();
        wal_os.push("-wal");
        let wal_path = PathBuf::from(wal_os);
        let floor_lsn = pager.header().checkpoint_lsn;
        let mut wal = WalJournal::open_file_with_lsn_floor(&wal_path, floor_lsn)?;
        let recovery_stats = wal.recover_into_pager(&mut pager)?;
        Self::from_parts(pager, wal, recovery_stats, config)
    }
}
impl<D: PageDevice, W: WalJournalStore> ToonDb<D, W> {
    pub fn from_parts(
        pager: PagerBufferPool<D>,
        wal: W,
        recovery_stats: WalRecoveryStats,
        config: ToonDbConfig,
    ) -> Result<Self, ToonDbError> {
        let storage = MvccStorageEngine::open(pager, wal)?;
        let executor = SqlExecutor::new(storage);
        let bridge = HybridRagBridge::new(config.rag_config)?;
        let mut db = Self {
            executor,
            bridge,
            recovery_stats,
        };
        if config.bootstrap_core_schema {
            let _ = db.execute_batch(CORE_SCHEMA_SQL)?;
        }
        Ok(db)
    }

    pub fn execute(&mut self, sql: &str, params: &[DbValue]) -> Result<ExecuteOutput, ToonDbError> {
        self.executor
            .execute_with_sink(sql, params, Some(&mut self.bridge))
    }

    pub fn execute_batch(&mut self, sql_script: &str) -> Result<Vec<ExecuteOutput>, ToonDbError> {
        self.executor
            .execute_batch_with_sink(sql_script, Some(&mut self.bridge))
    }

    pub fn begin(&mut self) -> Result<TxnId, ToonDbError> {
        self.executor.storage_mut().begin_txn()
    }

    pub fn execute_in_txn(
        &mut self,
        txn_id: TxnId,
        sql: &str,
        params: &[DbValue],
    ) -> Result<ExecuteOutput, ToonDbError> {
        self.executor
            .execute_in_txn(txn_id, sql, params, Some(&mut self.bridge))
    }

    pub fn commit(&mut self, txn_id: TxnId) -> Result<u64, ToonDbError> {
        match self.executor.storage_mut().commit_txn(txn_id) {
            Ok(commit_ts) => {
                self.bridge.on_transaction_committed(txn_id)?;
                Ok(commit_ts)
            }
            Err(err) => {
                let _ = self.bridge.on_transaction_rolled_back(txn_id);
                Err(err)
            }
        }
    }

    pub fn rollback(&mut self, txn_id: TxnId) -> Result<(), ToonDbError> {
        self.executor.storage_mut().rollback_txn(txn_id)?;
        self.bridge.on_transaction_rolled_back(txn_id)
    }

    pub fn checkpoint(&mut self) -> Result<CheckpointStats, ToonDbError> {
        let (checkpoint_seq, flushed_pages) = self.executor.storage_mut().checkpoint()?;
        Ok(CheckpointStats {
            checkpoint_seq,
            flushed_pages,
        })
    }

    /// DB 뮤텍스 밖에서 아카이브 인코딩·해싱을 수행할 수 있도록 일관 원시 스냅샷만 캡처한다.
    pub fn capture_r2_snapshot(
        &mut self,
        created_at_ms: u64,
    ) -> Result<RawConsistentSnapshot, ToonDbError> {
        let _ = self.checkpoint()?;
        let lsn = self.executor.storage().wal().current_lsn();
        capture_raw_consistent_snapshot(
            self.executor.storage_mut().pager_mut(),
            lsn,
            created_at_ms,
            r#"{"engine":"toonstudio-rust-db"}"#,
        )
    }

    pub fn export_r2_snapshot<T: SnapshotTransport>(
        &mut self,
        transport: &mut T,
        key_prefix: &str,
        created_at_ms: u64,
    ) -> Result<SnapshotManifest, ToonDbError> {
        let _ = self.checkpoint()?;
        let lsn = self.executor.storage().wal().current_lsn();
        export_pager_snapshot(
            self.executor.storage_mut().pager_mut(),
            transport,
            key_prefix,
            lsn,
            created_at_ms,
            r#"{"engine":"toonstudio-rust-db"}"#,
        )
    }

    pub fn restore_r2_snapshot<T: SnapshotTransport>(
        &mut self,
        transport: &T,
        key: &str,
    ) -> Result<SnapshotRestoreStats, ToonDbError> {
        let stats =
            restore_pager_snapshot(self.executor.storage_mut().pager_mut(), transport, key)?;
        self.executor
            .storage_mut()
            .wal_mut()
            .truncate_checkpoint(1)?;
        self.executor.storage_mut().reset_after_snapshot_restore()?;
        Ok(stats)
    }

    pub fn query_hybrid_rag(&self, req: &HybridRagQuery) -> Result<HybridRagResponse, ToonDbError> {
        self.bridge.query_hybrid(req)
    }

    pub fn hybrid_bridge(&self) -> &HybridRagBridge {
        &self.bridge
    }

    pub fn hybrid_bridge_mut(&mut self) -> &mut HybridRagBridge {
        &mut self.bridge
    }

    pub fn table_names(&self) -> Vec<String> {
        self.executor.storage().list_table_names(None)
    }

    pub fn pager_stats(&self) -> PagerStats {
        self.executor.storage().pager().stats()
    }

    pub fn wal_stats(&self) -> Lsn {
        self.executor.storage().wal().current_lsn()
    }

    pub fn storage_mut(&mut self) -> &mut MvccStorageEngine<D, W> {
        self.executor.storage_mut()
    }

    pub fn recovery_stats(&self) -> WalRecoveryStats {
        self.recovery_stats
    }
}
