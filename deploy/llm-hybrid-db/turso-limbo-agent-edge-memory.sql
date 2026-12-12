-- =============================================================================
-- ToonStudio 로컬 퍼스트(브라우저 WASM/OPFS) & 에이전트별 분기 메모리 스키마
-- 대상 엔진: Turso / Limbo (순수 Rust 비동기 SQLite 호환 + MVCC + 내장 F32_BLOB 벡터 검색)
-- =============================================================================

CREATE TABLE IF NOT EXISTS agent_memory_branches (
    branch_name   TEXT PRIMARY KEY,
    parent_branch TEXT REFERENCES agent_memory_branches(branch_name) ON DELETE CASCADE,
    created_at_ms INTEGER NOT NULL
);

INSERT OR IGNORE INTO agent_memory_branches (branch_name, parent_branch, created_at_ms)
VALUES ('main', NULL, 0);

CREATE TABLE IF NOT EXISTS agent_memory_facts (
    branch_name     TEXT NOT NULL REFERENCES agent_memory_branches(branch_name) ON DELETE CASCADE,
    fact_key        TEXT NOT NULL,
    tombstone       INTEGER NOT NULL DEFAULT 0 CHECK (tombstone IN (0, 1)),
    payload_json    TEXT,
    -- Turso/libSQL 네이티브 384차원 경량 온디바이스 임베딩 (F32_BLOB)
    embedding_f32   F32_BLOB(384),
    updated_at_ms   INTEGER NOT NULL,
    PRIMARY KEY (branch_name, fact_key)
);

CREATE INDEX IF NOT EXISTS idx_agent_facts_branch_updated
    ON agent_memory_facts (branch_name, updated_at_ms DESC);
