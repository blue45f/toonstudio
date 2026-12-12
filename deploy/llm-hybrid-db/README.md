# ToonStudio 3계층 차세대 LLM 하이브리드 데이터베이스 아키텍처

레거시 단일 관계형 테이블 스키마를 벗어나 LLM 추론·멀티모달 RAG·로컬 퍼스트 에이전트 분기 성능을 극대화하기 위한 정본 데이터베이스 구성입니다.

## 계층별 역할 분담

1. **Tier 1 — Core Authority & Hybrid SQL RAG (`postgres-diskann-bm25-graphrag.sql`)**
   - **엔진:** PostgreSQL 17/18 + `pgvector` / `pgvectorscale`(StreamingDiskANN) + `pg_search` / `tsvector` BM25 + RRF(`studio_query_hybrid_rrf`).
   - **역할:** 테넌트 격리 원장(`studio_llm_fenced_ledger`), 시맨틱 캐시(`studio_llm_semantic_cache`), 서사 GraphRAG 간선(`studio_llm_story_edges`), 단일 SQL 왕복 RRF 하이브리드 검색을 원자 트랜잭션으로 처리합니다.
2. **Tier 2 — Multimodal AI Lakehouse (`lancedb-multimodal-lakehouse.schema.json`)**
   - **엔진:** LanceDB (순수 Rust + Apache Arrow Zero-Copy `.lance` 포맷, IVF-PQ 디스크 인덱스).
   - **역할:** 별도 서버 데몬 없이 로컬 NVMe 및 Cloudflare R2 객체 스토리지 위에서 웹툰 컷 래스터, 대사, TTS 오디오, `BGE-M3`(1024차원 텍스트 벡터), `SigLIP`(1152차원 시각 벡터)을 버전별로 통합 관리합니다.
3. **Tier 3 — Browser WASM & Per-Agent Branching Memory (`turso-limbo-agent-edge-memory.sql` & `crates/studio-llm-hybrid-store`)**
   - **엔진:** Turso / Limbo(순수 Rust 비동기 SQLite + MVCC + `F32_BLOB`) 및 `studio-llm-hybrid-store` (`SQ8` 75% 메모리 압축 + Copy-on-Write 에이전트 분기 메모리).
   - **역할:** 브라우저 OPFS 오프라인 작업실과 멀티에이전트 연출 실험이 O(1) 스냅샷(`fork` / `merge` / `rollback`)으로 독립 상태를 실험하고 온디바이스 RAG를 수행합니다.
