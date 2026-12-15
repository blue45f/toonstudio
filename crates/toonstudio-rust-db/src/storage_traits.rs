#![forbid(unsafe_code)]
//! ToonStudio 임베디드 스토리지 엔진 핵심 트레이트 및 오류 모델.

use crate::record_codec::DbValue;
use std::fmt;

pub const PAGE_SIZE: usize = 4096;
pub type PageId = u32;
pub type TxnId = u64;
pub type Lsn = u64;

/// 스토리지 엔진 공용 오류 열거형 (정상 흐름 패닉/unwrap 금지).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ToonDbError {
    Io(String),
    Corrupted { context: String },
    ChecksumMismatch { expected: u32, actual: u32 },
    PageOutOfBounds { page_id: PageId, page_count: u32 },
    PagePoolExhausted,
    Serialization(String),
    ConstraintViolation(String),
    SqlSyntax(String),
    UnknownTable(String),
    UnknownColumn(String),
    TypeMismatch(String),
    TransactionConflict(String),
    NoActiveTransaction,
    TransactionAlreadyActive,
    SnapshotIntegrity(String),
    Bridge(String),
}
impl fmt::Display for ToonDbError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Io(msg) => write!(f, "I/O 오류: {msg}"),
            Self::Corrupted { context } => write!(f, "스토리지 손상: {context}"),
            Self::ChecksumMismatch { expected, actual } => {
                write!(
                    f,
                    "체크섬 불일치: 기대 0x{expected:08x}, 실제 0x{actual:08x}"
                )
            }
            Self::PageOutOfBounds {
                page_id,
                page_count,
            } => {
                write!(
                    f,
                    "페이지 범위 초과: page_id={page_id}, page_count={page_count}"
                )
            }
            Self::PagePoolExhausted => {
                write!(f, "고정 페이지 풀이 모두 고정(pin)되어 교체할 수 없습니다")
            }
            Self::Serialization(msg) => write!(f, "직렬화 오류: {msg}"),
            Self::ConstraintViolation(msg) => write!(f, "제약 조건 위반: {msg}"),
            Self::SqlSyntax(msg) => write!(f, "SQL 구문 오류: {msg}"),
            Self::UnknownTable(name) => write!(f, "존재하지 않는 테이블: {name}"),
            Self::UnknownColumn(name) => write!(f, "존재하지 않는 컬럼: {name}"),
            Self::TypeMismatch(msg) => write!(f, "값 타입 불일치: {msg}"),
            Self::TransactionConflict(msg) => write!(f, "트랜잭션 충돌: {msg}"),
            Self::NoActiveTransaction => write!(f, "활성 트랜잭션이 없습니다"),
            Self::TransactionAlreadyActive => write!(f, "이미 활성 트랜잭션이 진행 중입니다"),
            Self::SnapshotIntegrity(msg) => write!(f, "스냅샷 무결성 검증 실패: {msg}"),
            Self::Bridge(msg) => write!(f, "하이브리드 브리지 오류: {msg}"),
        }
    }
}

impl std::error::Error for ToonDbError {}

impl From<std::io::Error> for ToonDbError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err.to_string())
    }
}
/// SQL 실행 결과 컨테이너.
#[derive(Debug, Clone, PartialEq)]
pub struct ExecuteOutput {
    pub columns: Vec<String>,
    pub rows: Vec<Vec<DbValue>>,
    pub rows_affected: u64,
    pub last_insert_rowid: Option<i64>,
}

impl ExecuteOutput {
    pub fn empty() -> Self {
        Self {
            columns: Vec::new(),
            rows: Vec::new(),
            rows_affected: 0,
            last_insert_rowid: None,
        }
    }

    pub fn mutation(rows_affected: u64, last_insert_rowid: Option<i64>) -> Self {
        Self {
            columns: Vec::new(),
            rows: Vec::new(),
            rows_affected,
            last_insert_rowid,
        }
    }

    pub fn rows(columns: Vec<String>, rows: Vec<Vec<DbValue>>) -> Self {
        Self {
            columns,
            rows,
            rows_affected: 0,
            last_insert_rowid: None,
        }
    }
}
/// WAL 복구 시 재생할 커밋 완료 트랜잭션의 페이지 기록.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WalPageImage {
    pub lsn: Lsn,
    pub page_id: PageId,
    pub data: Vec<u8>,
}

/// 커밋 완료된 WAL 트랜잭션 묶음.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WalCommittedTxn {
    pub txn_id: TxnId,
    pub commit_lsn: Lsn,
    pub pages: Vec<WalPageImage>,
}

/// R2 스냅샷 객체 메타데이터.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SnapshotObjectMeta {
    pub key: String,
    pub byte_len: usize,
    pub sha256_hex: String,
    pub crc32: u32,
    pub created_at_ms: u64,
}

/// 커밋 시 하이브리드 RAG 색인으로 전파되는 지식 청크 이벤트.
#[derive(Debug, Clone, PartialEq)]
pub struct KnowledgeChunkEvent {
    pub chunk_id: u64,
    pub tenant_id: String,
    pub project_id: String,
    pub entity_kind: String,
    pub title: String,
    pub content_text: String,
    pub estimated_tokens: u32,
    pub embedding: Vec<f32>,
    pub deleted: bool,
}

/// 커밋 시 지식 그래프에 추가되는 서사 간선 이벤트.
#[derive(Debug, Clone, PartialEq)]
pub struct StoryEdgeEvent {
    pub from_id: u64,
    pub to_id: u64,
    pub relation_kind: String,
    pub weight: f32,
}

/// 커밋 시 에이전트 분기 메모리 저장소로 전파되는 변경 이벤트.
#[derive(Debug, Clone, PartialEq)]
pub struct MemoryFactEvent {
    pub branch_name: String,
    pub parent_branch: Option<String>,
    pub fact_key: Option<String>,
    pub payload_json: Option<String>,
    pub tombstone: bool,
}
/// 4KiB 고정 크기 블록 디바이스 추상화.
pub trait PageDevice {
    fn page_size(&self) -> usize {
        PAGE_SIZE
    }

    fn page_count(&self) -> Result<u32, ToonDbError>;

    fn read_page(&self, page_id: PageId, buf: &mut [u8; PAGE_SIZE]) -> Result<(), ToonDbError>;

    fn write_page(&mut self, page_id: PageId, buf: &[u8; PAGE_SIZE]) -> Result<(), ToonDbError>;

    fn allocate_page(&mut self) -> Result<PageId, ToonDbError>;

    fn truncate_pages(&mut self, new_page_count: u32) -> Result<(), ToonDbError>;

    fn sync(&mut self) -> Result<(), ToonDbError>;
}

/// Write-Ahead Log 저널 저장소 추상화.
pub trait WalJournalStore {
    fn append_frame(
        &mut self,
        txn_id: TxnId,
        page_id: PageId,
        page_data: &[u8; PAGE_SIZE],
    ) -> Result<Lsn, ToonDbError>;

    fn append_commit(&mut self, txn_id: TxnId) -> Result<Lsn, ToonDbError>;

    fn append_rollback(&mut self, txn_id: TxnId) -> Result<Lsn, ToonDbError>;

    fn group_commit_sync(&mut self) -> Result<Lsn, ToonDbError>;

    fn read_committed_txns(&self) -> Result<Vec<WalCommittedTxn>, ToonDbError>;

    fn truncate_checkpoint(&mut self, checkpoint_seq: u64) -> Result<(), ToonDbError>;

    fn discard_pending(&mut self) {}

    fn current_lsn(&self) -> Lsn;
}

/// 정렬 키/프리픽스 기반 B-Tree 순회 커서.
pub trait BTreeCursor {
    fn seek_first(&mut self) -> Result<bool, ToonDbError>;

    fn seek(&mut self, key: &[u8]) -> Result<bool, ToonDbError>;

    fn next(&mut self) -> Result<bool, ToonDbError>;

    fn current(&self) -> Option<(&[u8], &[u8])>;
}

/// SQLite/libSQL 방언 실행기 트레이트.
pub trait SqlDialectEngine {
    fn execute_sql(&mut self, sql: &str, params: &[DbValue]) -> Result<ExecuteOutput, ToonDbError>;

    fn execute_batch(&mut self, sql_script: &str) -> Result<Vec<ExecuteOutput>, ToonDbError>;
}

/// R2 객체 스토리지 스냅샷 전송 추상화.
pub trait SnapshotTransport {
    fn put_snapshot(
        &mut self,
        key: &str,
        data: &[u8],
        sha256_hex: &str,
        crc32: u32,
        created_at_ms: u64,
    ) -> Result<SnapshotObjectMeta, ToonDbError>;

    fn get_snapshot(&self, key: &str) -> Result<Option<Vec<u8>>, ToonDbError>;

    fn head_snapshot(&self, key: &str) -> Result<Option<SnapshotObjectMeta>, ToonDbError>;

    fn list_snapshots(&self, prefix: &str) -> Result<Vec<SnapshotObjectMeta>, ToonDbError>;
}

/// ACID 트랜잭션 커밋 시 하이브리드 RAG / Outbox로 변경을 전달하는 싱크.
pub trait HybridIndexSink {
    fn stage_knowledge_chunk(
        &mut self,
        txn_id: TxnId,
        event: KnowledgeChunkEvent,
    ) -> Result<(), ToonDbError>;

    fn stage_story_edge(&mut self, txn_id: TxnId, event: StoryEdgeEvent)
        -> Result<(), ToonDbError>;

    fn stage_memory_fact(
        &mut self,
        txn_id: TxnId,
        event: MemoryFactEvent,
    ) -> Result<(), ToonDbError>;

    fn on_transaction_committed(&mut self, txn_id: TxnId) -> Result<(), ToonDbError>;

    fn on_transaction_rolled_back(&mut self, txn_id: TxnId) -> Result<(), ToonDbError>;
}
