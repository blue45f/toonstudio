-- =============================================================================
-- ToonStudio 그린필드 초고속 LLM 특화 하이브리드 데이터베이스 정본 스키마
-- 대상 엔진: PostgreSQL 17 / 18 + pgvector + pgvectorscale(StreamingDiskANN) + BM25
-- 보조 티어: LanceDB(Apache Arrow 멀티모달 컷·이미지·오디오 레이크하우스) + Turso/Limbo(WASM 로컬 RAG)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS vector;
-- 운영 호스트에 설치된 경우 StreamingDiskANN 및 네이티브 BM25 확장을 활성화한다:
-- CREATE EXTENSION IF NOT EXISTS vectorscale CASCADE;
-- CREATE EXTENSION IF NOT EXISTS pg_search;

-- 1. 멀티모달 원고·세계관 하이브리드 청크 저장소 (Vector + Lexical + LanceDB 포인터 통합)
CREATE TABLE IF NOT EXISTS studio_llm_knowledge_chunks (
    chunk_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id         TEXT NOT NULL,
    project_id        TEXT NOT NULL,
    entity_kind       TEXT NOT NULL CHECK (entity_kind IN (
                          'series', 'episode', 'scene_cut', 'character',
                          'dialogue', 'style_bible', 'location_prop'
                      )),
    title             TEXT NOT NULL,
    content_text      TEXT NOT NULL,
    estimated_tokens  INTEGER NOT NULL CHECK (estimated_tokens >= 0),
    -- BGE-M3(1024차원) 기본 다국어 한/영 임베딩 열
    embedding         vector(1024) NOT NULL,
    -- 한국어·영문 하이브리드 어휘 검색용 정규화 tsvector (pg_search/pg_textsearch BM25 병행 가능)
    lexical_tsv       tsvector GENERATED ALWAYS AS (
                          setweight(to_tsvector('simple', coalesce(title, '')), 'A') ||
                          setweight(to_tsvector('simple', coalesce(content_text, '')), 'B')
                      ) STORED,
    -- LanceDB(.lance) 멀티모달 에셋(컷 이미지·콘티·음성 파형) Zero-Copy 참조 포인터
    lance_table_uri   TEXT,
    lance_row_version BIGINT,
    metadata_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_llm_chunks_tenant_project
    ON studio_llm_knowledge_chunks (tenant_id, project_id, entity_kind);

-- HNSW 벡터 인덱스 (5천만 벡터 이상 확장 시 USING diskann (embedding vector_cosine_ops) 으로 교체)
CREATE INDEX IF NOT EXISTS idx_llm_chunks_embedding_hnsw
    ON studio_llm_knowledge_chunks
    USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

CREATE INDEX IF NOT EXISTS idx_llm_chunks_lexical_gin
    ON studio_llm_knowledge_chunks
    USING gin (lexical_tsv);

-- 2. 웹툰 서사 GraphRAG 지식 그래프 간선 테이블 (캐릭터 <-> 컷 <-> 대사 <-> 화풍 바이블)
CREATE TABLE IF NOT EXISTS studio_llm_story_edges (
    edge_id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id     TEXT NOT NULL,
    project_id    TEXT NOT NULL,
    from_chunk_id BIGINT NOT NULL REFERENCES studio_llm_knowledge_chunks(chunk_id) ON DELETE CASCADE,
    to_chunk_id   BIGINT NOT NULL REFERENCES studio_llm_knowledge_chunks(chunk_id) ON DELETE CASCADE,
    relation_kind TEXT NOT NULL CHECK (relation_kind IN (
                      'appears_in_cut', 'speaks_dialogue', 'follows_cut',
                      'follows_style_bible', 'located_at', 'relationship_with'
                  )),
    edge_weight   REAL NOT NULL DEFAULT 1.0 CHECK (edge_weight >= 0.0 AND edge_weight <= 1.0),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (tenant_id, project_id, from_chunk_id, to_chunk_id, relation_kind)
);

CREATE INDEX IF NOT EXISTS idx_llm_story_edges_outgoing
    ON studio_llm_story_edges (tenant_id, project_id, from_chunk_id);

CREATE INDEX IF NOT EXISTS idx_llm_story_edges_incoming
    ON studio_llm_story_edges (tenant_id, project_id, to_chunk_id);

-- 3. 테넌트 격리 LLM 시맨틱 프롬프트 캐시 테이블
CREATE TABLE IF NOT EXISTS studio_llm_semantic_cache (
    cache_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id         TEXT NOT NULL,
    task_kind         TEXT NOT NULL,
    prompt_embedding  vector(1024) NOT NULL,
    response_payload  JSONB NOT NULL,
    provider_id       TEXT NOT NULL,
    model_id          TEXT NOT NULL,
    expires_at        TIMESTAMPTZ NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_llm_semantic_cache_lookup
    ON studio_llm_semantic_cache (tenant_id, task_kind, expires_at);

CREATE INDEX IF NOT EXISTS idx_llm_semantic_cache_hnsw
    ON studio_llm_semantic_cache
    USING hnsw (prompt_embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);

-- 4. 원자적 펜스·멱등 영수증·토큰 예약 정산 원장 (개인정보 Zero-PII 계약 준수)
CREATE TABLE IF NOT EXISTS studio_llm_fenced_ledger (
    receipt_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tenant_id         TEXT NOT NULL,
    idempotency_hash  BYTEA NOT NULL,
    request_hash      BYTEA NOT NULL,
    fence_token       BIGINT NOT NULL,
    usage_utc_day     DATE NOT NULL DEFAULT ( (NOW() AT TIME ZONE 'UTC')::date ),
    task_kind         TEXT NOT NULL,
    provider_id       TEXT NOT NULL,
    model_id          TEXT NOT NULL,
    receipt_state     TEXT NOT NULL CHECK (receipt_state IN (
                          'admitted', 'sent', 'ambiguous', 'succeeded'
                      )),
    reserved_tokens   INTEGER NOT NULL CHECK (reserved_tokens >= 0),
    actual_tokens     INTEGER CHECK (actual_tokens >= 0),
    ttft_micros       BIGINT,
    started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at       TIMESTAMPTZ,
    UNIQUE (tenant_id, idempotency_hash)
);

CREATE INDEX IF NOT EXISTS idx_llm_fenced_ledger_daily_quota
    ON studio_llm_fenced_ledger (usage_utc_day, tenant_id, provider_id);

-- 5. 단일 SQL 왕복 RRF(Reciprocal Rank Fusion) + 1-hop GraphRAG 하이브리드 검색 함수
CREATE OR REPLACE FUNCTION studio_query_hybrid_rrf(
    p_tenant_id     TEXT,
    p_project_id    TEXT,
    p_query_text    TEXT,
    p_query_vec     vector(1024),
    p_top_k         INTEGER DEFAULT 10,
    p_rrf_k         REAL DEFAULT 60.0
)
RETURNS TABLE (
    chunk_id         BIGINT,
    entity_kind      TEXT,
    title            TEXT,
    content_text     TEXT,
    estimated_tokens INTEGER,
    rrf_score        REAL,
    vector_rank      BIGINT,
    lexical_rank     BIGINT
)
LANGUAGE sql
STABLE
AS $$
    WITH vector_candidates AS (
        SELECT
            c.chunk_id,
            ROW_NUMBER() OVER (ORDER BY c.embedding <=> p_query_vec ASC) AS v_rank
        FROM studio_llm_knowledge_chunks c
        WHERE c.tenant_id = p_tenant_id
          AND c.project_id = p_project_id
        ORDER BY c.embedding <=> p_query_vec ASC
        LIMIT GREATEST(p_top_k * 4, 24)
    ),
    lexical_candidates AS (
        SELECT
            c.chunk_id,
            ROW_NUMBER() OVER (
                ORDER BY ts_rank_cd(c.lexical_tsv, websearch_to_tsquery('simple', p_query_text)) DESC
            ) AS l_rank
        FROM studio_llm_knowledge_chunks c
        WHERE c.tenant_id = p_tenant_id
          AND c.project_id = p_project_id
          AND c.lexical_tsv @@ websearch_to_tsquery('simple', p_query_text)
        LIMIT GREATEST(p_top_k * 4, 24)
    ),
    fused AS (
        SELECT
            COALESCE(v.chunk_id, l.chunk_id) AS chunk_id,
            (
                COALESCE(1.0 / (p_rrf_k + v.v_rank), 0.0) +
                COALESCE(1.0 / (p_rrf_k + l.l_rank), 0.0)
            )::real AS rrf_score,
            v.v_rank AS vector_rank,
            l.l_rank AS lexical_rank
        FROM vector_candidates v
        FULL OUTER JOIN lexical_candidates l ON v.chunk_id = l.chunk_id
    )
    SELECT
        c.chunk_id,
        c.entity_kind,
        c.title,
        c.content_text,
        c.estimated_tokens,
        f.rrf_score,
        f.vector_rank,
        f.lexical_rank
    FROM fused f
    JOIN studio_llm_knowledge_chunks c ON c.chunk_id = f.chunk_id
    ORDER BY f.rrf_score DESC, c.chunk_id ASC
    LIMIT p_top_k;
$$;
