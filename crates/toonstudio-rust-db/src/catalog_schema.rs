#![forbid(unsafe_code)]
//! ToonStudio Core Schema DDL 부트스트랩 (13개 핵심 테이블 및 기본 인덱스).

use crate::storage_traits::{ExecuteOutput, SqlDialectEngine, ToonDbError};

pub const CORE_TABLE_NAMES: [&str; 13] = [
    "user",
    "session",
    "catalog_title",
    "studio_project_library",
    "studio_project_graph",
    "studio_artifact",
    "studio_revision",
    "studio_chunk_upload_session",
    "studio_chunk_upload_part",
    "traffic_analytics_event",
    "studio_llm_knowledge_chunks",
    "agent_memory_branches",
    "agent_memory_facts",
];
pub const CORE_SCHEMA_SQL: &str = r#"
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS "user" (
    id TEXT PRIMARY KEY,
    name TEXT,
    email TEXT UNIQUE,
    emailVerified INTEGER,
    image TEXT,
    role TEXT NOT NULL DEFAULT 'user',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deleted', 'merged')),
    sessionVersion INTEGER NOT NULL DEFAULT 1 CHECK (sessionVersion >= 1),
    passwordHash TEXT,
    creatorRoleProfile TEXT NOT NULL DEFAULT '{}',
    createdAt INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS session (
    sessionToken TEXT PRIMARY KEY,
    userId TEXT NOT NULL,
    expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_user ON session (userId);

CREATE TABLE IF NOT EXISTS catalog_title (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE,
    title TEXT NOT NULL,
    author TEXT NOT NULL DEFAULT '',
    genre TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ongoing' CHECK (status IN ('ongoing', 'completed', 'hiatus')),
    ratingAvg REAL NOT NULL DEFAULT 0.0,
    metadataJson TEXT NOT NULL DEFAULT '{}',
    updatedAt INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_catalog_title_genre ON catalog_title (genre, updatedAt);

CREATE TABLE IF NOT EXISTS studio_project_library (
    userId TEXT NOT NULL,
    projectId TEXT NOT NULL,
    entryJson TEXT NOT NULL,
    entryUpdatedAt INTEGER NOT NULL,
    syncedAt INTEGER NOT NULL,
    PRIMARY KEY (userId, projectId)
);

CREATE TABLE IF NOT EXISTS studio_project_graph (
    id TEXT PRIMARY KEY,
    workId TEXT NOT NULL UNIQUE,
    schemaVersion INTEGER NOT NULL DEFAULT 3 CHECK (schemaVersion >= 1),
    authorityVersion TEXT NOT NULL DEFAULT 'canonical' CHECK (authorityVersion IN ('canonical', 'compat')),
    ownerUserId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_studio_project_graph_owner_updated ON studio_project_graph (ownerUserId, updatedAt);

CREATE TABLE IF NOT EXISTS studio_artifact (
    id TEXT PRIMARY KEY,
    projectId TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('story', 'storyboard', 'canvas-2d', 'scene-3d', 'asset', 'audio', 'localization', 'review-snapshot', 'deliverable', 'release')),
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 240),
    scopeJson TEXT NOT NULL DEFAULT '{}',
    headRevisionId TEXT NOT NULL,
    approvedRevisionId TEXT,
    ownerWorkspaceId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_studio_artifact_project_kind ON studio_artifact (projectId, kind, updatedAt);

CREATE TABLE IF NOT EXISTS studio_revision (
    id TEXT PRIMARY KEY,
    artifactId TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('autosave', 'checkpoint', 'submission', 'review-snapshot', 'approved', 'release')),
    rootGraphHash TEXT NOT NULL CHECK (length(rootGraphHash) = 64),
    operationFirst INTEGER,
    operationLast INTEGER,
    createdBy TEXT,
    deviceId TEXT NOT NULL,
    createdAt INTEGER NOT NULL,
    message TEXT
);
CREATE INDEX IF NOT EXISTS idx_studio_revision_artifact_created ON studio_revision (artifactId, createdAt);

CREATE TABLE IF NOT EXISTS studio_chunk_upload_session (
    id TEXT PRIMARY KEY,
    ownerUserId TEXT NOT NULL,
    fileName TEXT NOT NULL CHECK (length(fileName) BETWEEN 1 AND 255),
    contentType TEXT NOT NULL,
    totalBytes INTEGER NOT NULL CHECK (totalBytes BETWEEN 1 AND 536870912),
    chunkSizeBytes INTEGER NOT NULL,
    totalChunks INTEGER NOT NULL CHECK (totalChunks BETWEEN 1 AND 64),
    expectedSha256 TEXT,
    state TEXT NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading', 'completed', 'aborted', 'expired')),
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL,
    expiresAt INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chunk_upload_owner_state ON studio_chunk_upload_session (ownerUserId, state, updatedAt);

CREATE TABLE IF NOT EXISTS studio_chunk_upload_part (
    sessionId TEXT NOT NULL,
    chunkIndex INTEGER NOT NULL CHECK (chunkIndex BETWEEN 0 AND 63),
    byteLength INTEGER NOT NULL CHECK (byteLength BETWEEN 1 AND 8388608),
    sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
    providerId TEXT NOT NULL CHECK (providerId IN ('supabase', 'cloudflare-r2', 'backblaze-b2')),
    receivedAt INTEGER NOT NULL,
    PRIMARY KEY (sessionId, chunkIndex)
);

CREATE TABLE IF NOT EXISTS traffic_analytics_event (
    id TEXT PRIMARY KEY,
    occurredAt TEXT NOT NULL,
    visitorHash TEXT NOT NULL CHECK (length(visitorHash) = 64),
    sessionHash TEXT NOT NULL CHECK (length(sessionHash) = 64),
    path TEXT NOT NULL CHECK (length(path) BETWEEN 1 AND 320),
    source TEXT NOT NULL,
    medium TEXT NOT NULL,
    countryCode TEXT,
    deviceType TEXT NOT NULL,
    loadTimeMs INTEGER CHECK (loadTimeMs IS NULL OR loadTimeMs BETWEEN 0 AND 120000),
    isBot INTEGER NOT NULL DEFAULT 0 CHECK (isBot IN (0, 1))
);
CREATE INDEX IF NOT EXISTS idx_traffic_analytics_occurred ON traffic_analytics_event (occurredAt);

CREATE TABLE IF NOT EXISTS studio_llm_knowledge_chunks (
    chunk_id INTEGER PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    project_id TEXT NOT NULL,
    entity_kind TEXT NOT NULL CHECK (entity_kind IN ('series', 'episode', 'scene_cut', 'character', 'dialogue', 'style_bible', 'location_prop')),
    title TEXT NOT NULL,
    content_text TEXT NOT NULL,
    estimated_tokens INTEGER NOT NULL CHECK (estimated_tokens >= 0),
    embedding F32_BLOB(1024) NOT NULL,
    lance_table_uri TEXT,
    lance_row_version INTEGER,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    created_at INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_llm_chunks_tenant_project ON studio_llm_knowledge_chunks (tenant_id, project_id, entity_kind);

CREATE TABLE IF NOT EXISTS agent_memory_branches (
    branch_name TEXT PRIMARY KEY,
    parent_branch TEXT,
    created_at_ms INTEGER NOT NULL
);

INSERT OR IGNORE INTO agent_memory_branches (branch_name, parent_branch, created_at_ms)
VALUES ('main', NULL, 0);

CREATE TABLE IF NOT EXISTS agent_memory_facts (
    branch_name TEXT NOT NULL,
    fact_key TEXT NOT NULL,
    tombstone INTEGER NOT NULL DEFAULT 0 CHECK (tombstone IN (0, 1)),
    payload_json TEXT,
    embedding_f32 F32_BLOB(384),
    updated_at_ms INTEGER NOT NULL,
    PRIMARY KEY (branch_name, fact_key)
);
CREATE INDEX IF NOT EXISTS idx_agent_facts_branch_updated ON agent_memory_facts (branch_name, updated_at_ms DESC);
"#;

/// Core 13개 테이블 스키마 및 기본 에이전트 메모리 브랜치를 멱등 부트스트랩한다.
pub fn bootstrap_core_schema<E: SqlDialectEngine>(
    engine: &mut E,
) -> Result<Vec<ExecuteOutput>, ToonDbError> {
    engine.execute_batch(CORE_SCHEMA_SQL)
}
