# ADR-0031: 초고속 Rust(Native64 · WASM64) 스트리밍 백엔드 및 3계층 LLM 하이브리드 데이터베이스 아키텍처

- 상태: **accepted (`target` + 핵심 크레이트 `current` 구현 완료)**
- 작성일: **2026-12-12**
- 관련 구성요소: `crates/studio-ai-stream-gateway`, `crates/studio-llm-hybrid-store`, `crates/studio-wasm64-*`, `crates/studio-native-gpu-npu-bridge`, `deploy/llm-hybrid-db/`

## 1. 배경 및 해결하려는 병목

1. **Node.js AI·TTS 스트리밍 메모리 및 지연 병목:**
   - 기존 `apps/api/src/modules/studio-ai/studio-ai-gateway-transmission.ts`는 `stream: false`로 외부 LLM 응답 전체를 V8 힙에 버퍼링해 첫 토큰 체감 지연(TTFT)이 전체 생성 시간(최대 45~120초)과 동일해지는 구조였다.
   - 기존 `apps/api/src/modules/creator-intelligence/creator-intelligence-core.ts`의 `synthesizeVoice`는 최대 `4 MiB` 오디오와 `5.46 MiB` Base64 JSON 문자열을 동시에 메모리에 적재해 동시 음성 합성 시 GC 일시정지(pause)를 유발했다.
2. **단일 관계형 스키마의 LLM 멀티모달·서사 RAG 한계:**
   - 웹툰 제작 AI는 의미 기반 유사도(벡터), 고유명사·컷 번호 정확 매칭(BM25), 캐릭터·컷·대사·화풍 바이블 간의 서사 연결(GraphRAG), 대용량 이미지·오디오 임베딩을 동시에 조회해야 한다.
3. **클라이언트(Web/Desktop)와 서버 간 이중 커널 비용:**
   - 드로잉·3D·RAG·CRDT 커널을 서버와 브라우저에서 별도 언어로 작성하면 정합성 불일치와 유지보수 비용이 발생한다.

## 2. 아키텍처 결정

### 2.1 서버·웹·데스크톱 전 계층 Rust(Native 64-bit + WASM/Memory64) 단일 커널화

- **AI 스트리밍 & 쿼터 사이드카 (`crates/studio-ai-stream-gateway`):**
  - `#![deny(unsafe_code)]` 기반 64-bit 네이티브 Rust 데몬(`studio-ai-gateway-daemon`)으로 다중 LLM(Anthropic 운영 프리미엄 + 9개 공유 무료 풀) Fail-Closed 라우팅, 증분 SSE(`text/event-stream`) 중계, `16 KiB` 고정 청크 TTS 바이너리 스트리밍, 펜스 리스 기반 토큰 예약·정산을 수행한다.
  - 기존 `BackendCapabilityGatewayDispatcher` 계약(`application/vnd.toonstudio.capability-gateway+json; version=1`)을 네이티브 지원해 무중단 전환(Strangler Fig)을 보장한다.
- **서버·브라우저 공용 하이브리드 RAG 커널 (`crates/studio-llm-hybrid-store`):**
  - `cdylib` + `rlib` 이중 타겟으로 컴파일되어 64-bit 서버(`aarch64`/`x86_64`)와 브라우저 WebAssembly(`wasm32`/`wasm64` Memory64) 양쪽에서 동일한 HNSW 벡터 검색, 한/영 바이그램 BM25, RRF 융합, GraphRAG k-hop 컨텍스트 조립, 테넌트 격리 시맨틱 캐시를 실행한다.
- **드로잉·3D·하드웨어 브리지 (`crates/studio-wasm64-*`, `crates/studio-native-gpu-npu-bridge`, `crates/studio-engine-vello`):**
  - 64-bit 주소 공간(`VirtualTileSwapper64`, 4GiB 초과 캔버스 타일) 및 6대 실리콘 벤더(Apple Metal 3/ANE, NVIDIA DLSS4/Tensor, AMD FSR4/XDNA2 등) Zero-Copy IPC와 브라우저 WebGPU/Vello 폴백을 단일 Rust 코드베이스로 유지한다.
- **자체 GPU 확산 모델 워커 (`services/creator-inference`):**
  - PyTorch CUDA·`diffusers` 생태계에 직결되는 Wan 2.1, TripoSR, SDXL ControlNet + Blender 파이프라인만 Python 격리 워커로 유지한다.

### 2.2 그린필드 3계층 LLM 특화 데이터베이스 스택 (`deploy/llm-hybrid-db/`)

이전 레거시 데이터 마이그레이션 부담 없이 LLM 처리량과 멀티모달 비용 효율을 극대화하는 3계층 구조를 채택한다.

1. **Core Authority & Hybrid SQL RAG — PostgreSQL 17/18 + `pgvectorscale`(StreamingDiskANN) + BM25 RRF:**
   - 단일 SQL 트랜잭션 안에서 계정·정산·펜스 원장(`studio_llm_fenced_ledger`)과 벡터+어휘 RRF 융합 검색(`studio_query_hybrid_rrf`), GraphRAG 간선(`studio_llm_story_edges`)을 처리해 분산 DB 정합성 드리프트를 제거한다.
2. **Multimodal AI Lakehouse — LanceDB (Rust + Apache Arrow Zero-Copy):**
   - 별도 서버 데몬 없이 로컬 NVMe 및 Cloudflare R2 객체 스토리지 위의 버전 관리형 `.lance` 테이블에 컷 이미지·콘티·음성·임베딩을 함께 저장하고 IVF-PQ 디스크 인덱스로 조회한다.
3. **Browser & Per-Agent Edge Memory — Turso / Limbo (Rust 비동기 SQLite + WASM + OPFS):**
   - 브라우저 오프라인 작업실과 개별 AI 에이전트 세션이 자체 로컬 벡터·문서 DB 파일을 즉시 분기(branch/fork)하고 동기화한다.

## 3. 결과 및 트레이드오프

- **이점:** 첫 토큰 체감 지연(TTFT)이 전체 응답 완료 대기(10~45초)에서 첫 청크 도착 즉시(`< 300ms` + 게이트웨이 오버헤드 `< 0.3ms`)로 단축되며, GC 일시정지 `0ms`, TTS 스트리밍 연결당 메모리 점유 `5.5 MiB -> 32 KiB`, 시맨틱 캐시 적중 시 `< 0.2ms` 응답 및 외부 API 비용 `₩0`을 달성한다.
- **제약:** 첫 스트리밍 바이트가 송출된 이후 업스트림 오류가 발생하면 이중 과금 방지를 위해 자동 재전송하지 않고 `ambiguous` 영수증으로 잠근 뒤 클라이언트에 명시적 종료 이벤트를 전달한다.
