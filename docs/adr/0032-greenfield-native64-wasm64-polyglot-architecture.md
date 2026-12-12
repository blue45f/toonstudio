# ADR-0032: 그린필드 Native64 + WASM64(Memory64) 다중 언어 초고성능 아키텍처

- **상태**: 채택 및 구현 완료 (2026-12-12)
- **선행 문서**: `docs/adr/0031-rust-native-wasm-llm-hybrid-db-architecture.md`

## 1. 아키텍처 전환 원칙 (Greenfield Performance-First Polyglot)

기존 V8/TypeScript 단일 런타임 중심 구조에서 발생하던 **가비지 컬렉션(GC) 꼬리 지연**, **4GiB `wasm32` 브라우저 선형 메모리 한계**, **대용량 Base64/JSON 이중 버퍼링**, **다자간 `yjs` 힙 단편화**를 원천 제거하기 위해, 각 계층에 물리적 한계 성능과 메모리 안전성을 동시에 달성하는 언어를 배치한다.

| 실행 계층 | 채택 언어 및 타깃 ABI | 담당 도메인 및 워크로드 | 선택 근거 (성능·품질 우위) |
| :--- | :--- | :--- | :--- |
| **서버 데이터 플레인 & 스트리밍** | **Rust `Native64`** (`aarch64` / `x86_64`, `#![deny(unsafe_code)]`, Fat LTO) | `studio-ai-stream-gateway` (`:8094`), `studio-realtime-data-plane` (`:8095`), `studio-native-gpu-npu-bridge` | GC 정지 `0ms`, 상수 메모리(`16 KiB` 청크) SSE/TTS 중계, 16-샤드 락 스트라이핑 HLC CRDT, 네이티브 GLB/BVH 검증 |
| **브라우저 연산 & 온디바이스 엔진** | **Rust `WASM64`** (`wasm64-unknown-unknown`, Memory64 `flags=0x04`, 최대 `16 GiB`) + `WASM32` 폴백 | 2D/3D 브러시·래스터·SIMD128 합성, 온디바이스 HNSW+BM25+GraphRAG, 64-bit HLC CRDT + 로컬 전용 Undo/Redo, 대용량 GLB 봉투 검증 | 32비트 `4 GiB` 천장을 돌파해 100컷 고해상도 PSD/3D 배경/벡터 인덱스를 단일 64비트 선형 메모리에서 무복사 처리 |
| **GPU 텐서 & 확산/비전 추론** | **C++ / CUDA / Metal 커널** + 얇은 Python 오케스트레이터 (`services/creator-inference`) | PyTorch `torch.compile` / TensorRT 이미지·포즈·세그멘테이션·Blender 헤드리스 렌더 | GPU 텐서 생태계 성숙도 100% 활용, 입출력 어드미션·스트리밍은 앞단 Rust `Native64` 게이트웨이가 통제 |
| **3계층 LLM·멀티모달 데이터 저장소** | **SQL + Rust 스토리지 엔진** (`pgvectorscale` DiskANN + `pg_textsearch` BM25 + **LanceDB** `.lance` + **Turso/Limbo**) | 정본 트랜잭션 + 하이브리드 RAG(`PostgreSQL 17`), 멀티모달 임베딩 레이크하우스(`LanceDB`), 에이전트 즉시 분기·오프라인 OPFS(`Limbo`) | 별도 외부 벡터 DB 네트워크 홉 제거, 5,000만 벡터 기준 고처리량 DiskANN + 75% RAM 절감 `SQ8(i8)` 캐시 |
| **선언적 UI & 비즈니스 컨트롤 플레인** | **TypeScript (Strict, `0 any`)** (`apps/web`, `apps/admin-web`, `apps/api`) | React 19 스튜디오 UI 크롬, OAuth/결제/웹훅/권한 정책 라우팅, `StudioWasm64*Bridge` 및 사이드카 위임 | 빠른 제품 UI 조합성과 엄격한 도메인 계약(`packages/contracts`) 유지, 무거운 바이트 루프 보유 금지 |

## 2. 고도화된 모노레포 디렉터리 토폴로지

```text
toonstudio/
├── crates/                                  # 통합 8-Crate Rust Native64 & WASM64 워크스페이스
│   ├── Cargo.toml                           # Fat LTO, codegen-units=1, panic=abort, strip=true 단일 릴리스 프로파일
│   ├── studio-ai-stream-gateway/            # [Native64 Daemon :8094] 10-공급자 워터폴, 제로포즈 SSE, 16KiB 바이너리 TTS, 쿼터 펜스
│   ├── studio-realtime-data-plane/          # [Native64 Daemon :8095] 16-샤드 HLC CRDT 브로커, 3D GLB/BVH 수복, SQ8 벡터, CoW 브랜치
│   ├── studio-native-gpu-npu-bridge/        # [Native64 Daemon] 로컬 GPU/NPU Slice-by-4 CRC32 공유 메모리·IPC 스케줄러
│   ├── studio-llm-hybrid-store/             # [Native64 + WASM64] 8-lane HNSW, 한/영 BM25, RRF, 웹툰 GraphRAG, SQ8, 시맨틱 캐시
│   ├── studio-crdt-sync-kernel/             # [Native64 + WASM64] 64-bit HLC, 직군 비트마스크 가드, LOCAL_USER_ORIGIN 격리 Undo/Redo
│   ├── studio-glb-envelope/                 # [Native64 + WASM64] #![forbid(unsafe_code)] GLB 파서, 다양체 수복, Möller-Trumbore BVH
│   ├── studio-wasm64-fast-kernels/          # [Native64 + WASM64] no_std SIMD128 EDT, SDF 틈새 봉합, BC1, XPBD, Foley Biquad, SSIM
│   └── studio-wasm64-drawing-core/          # [Native64 + WASM64] 64비트 가상 타일 스와퍼, Kubelka-Munk 38밴드 안료, PSD/PSB 코덱
├── deploy/
│   ├── llm-hybrid-db/                       # PostgreSQL 17 DiskANN+BM25, LanceDB 멀티모달, Turso/Limbo 에이전트 분기 스키마
│   └── cloudflare-static/                   # O(1) Map 엣지 레인 라우터 & 이미지 협상기
├── services/
│   └── creator-inference/                   # CUDA/Metal GPU 추론 전용 워커
├── packages/
│   ├── contracts/                           # 전 계층 공유 불변 스키마 계약
│   ├── studio-project-model/                # 작품·세션 도메인 그래프 모델
│   └── studio-format-gateway/               # 포맷 변환 게이트웨이
├── apps/
│   ├── api/                                 # 얇은 인증·과금·웹훅 컨트롤 플레인 (스트리밍·CRDT·GLB는 Native64 데몬 위임)
│   ├── web/                                 # React 19 UI + wasm64-runtime 자동 협상 브리지 + SSE/16KiB 오디오 스트림 소비자
│   └── admin-web/                           # 운영 백오피스 콘솔
└── scripts/
    ├── build-native64-wasm64.mjs            # Native64 3종 + WASM64(Memory64) 5종 + WASM32 폴백 원클릭 빌드·섹션 검증기
    └── verify-native64-wasm64-architecture.mts # 실제 V8 Memory64 64비트 포인터 실행 + 정량 레이턴시·메모리 벤치마크
```

## 3. WASM64 (Memory64) 이중 ABI 협상 규약

1. **바이너리 검증**: 모든 `wasm64-unknown-unknown` 산출물은 Wasm 바이너리 Section 5(Memory Section)의 `limits_flags` 비트 `0x04`(`memory64`)가 켜져 있어야 하며, 익스포트 심볼(`*_pointer_width_bits()`)이 런타임에서 `64`를 반환해야 한다.
2. **포인터 마샬링**: `pointerBits === 64`일 때 JS ↔ WASM 경계의 모든 `usize` 및 포인터 인자·반환값은 `BigInt`(`i64`)로 교환하며, `WebAssembly.Memory.buffer` 뷰 생성 시에만 안전 정수 범위 검증(`Number.isSafeInteger`)을 거쳐 TypedArray 오프셋으로 투영한다.
3. **무중단 하위 호환**: `WebAssembly.validate(MINIMAL_WASM64_PROBE_MODULE)`가 `false`인 구형 브라우저에서는 동일 `StudioWasm64*Bridge` 클래스가 자동으로 `wasm32-unknown-unknown` 바이너리를 로드하고 `number`(`i32`) 포인터 모드로 전환한다.
