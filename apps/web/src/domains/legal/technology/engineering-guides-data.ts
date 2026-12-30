import { EXTERNAL_WEBAPP_RUNTIME_ADOPTION_GUIDES } from "./engineering-guides-runtime-data";
import {
  ADOPTION_SNIPPET_OPFS_CRDT,
  ADOPTION_SNIPPET_TILE_BAKER,
  ADOPTION_SNIPPET_WASM64,
} from "./engineering-guides-snippets";

export interface BilingualGuideText {
  readonly ko: string;
  readonly en: string;
}

export interface AdoptionStepItem {
  readonly stepNumber: number;
  readonly title: BilingualGuideText;
  readonly action: BilingualGuideText;
}

export interface ExternalAdoptionBlueprint {
  readonly id:
    | "wasm64-dual-abi-bootstrap"
    | "o1-cumulative-tile-compositor"
    | "sqlite-opfs-yjs-crdt"
    | "webgpu-canvas2d-progressive-fallback"
    | "route-chunk-preloader"
    | "naming-bundle-ratchet-harness";
  readonly badge: BilingualGuideText;
  readonly title: BilingualGuideText;
  readonly targetAudience: BilingualGuideText;
  readonly problem: BilingualGuideText;
  readonly verifiedMetric: BilingualGuideText;
  readonly adoptionSteps: readonly AdoptionStepItem[];
  readonly failureDrill: BilingualGuideText;
  readonly codeTitle: BilingualGuideText;
  readonly snippet: string;
  readonly primaryRepoAnchor: string;
  readonly repoAnchors: readonly string[];
}

const bi = (ko: string, en: string): BilingualGuideText => ({ ko, en });

const EXTERNAL_WEBAPP_CORE_ADOPTION_GUIDES: readonly ExternalAdoptionBlueprint[] = [
  {
    id: "wasm64-dual-abi-bootstrap",
    badge: bi("01 · WASM64", "01 · WASM64"),
    title: bi("WASM64 Dual-ABI 단일 부트스트랩 & 스크래치 슬롯 풀", "WASM64 Dual-ABI Single Bootstrap & Scratch Pool"),
    targetAudience: bi("브라우저 이미지·PDF·CAD·음성 DSP 웹앱", "Browser image, PDF, CAD & DSP web apps"),
    problem: bi(
      "필터·커널마다 .wasm 인스턴스를 따로 올리면 선형 메모리가 수십 MiB씩 복제되고, i32(wasm32)/i64(memory64) 포인터 분기가 전 코드에 퍼집니다.",
      "Instantiating separate .wasm binaries per feature duplicates linear memory by tens of MiB and leaks i32/i64 pointer branches everywhere.",
    ),
    verifiedMetric: bi(
      "실측: 110 exports 단일 부트 · 코어 4.46 / 확장 32.96 MiB 아레나 · 1024px NoLum ColorBalance 4.36ms / Clarity 18.43ms (maxDiff=0)",
      "Measured: 110-export single boot, 4.46 MiB core / 32.96 MiB extended linear mem, 1024px NoLum ColorBalance 4.36ms / Clarity 18.43ms (maxDiff=0)",
    ),
    adoptionSteps: [
      {
        stepNumber: 1,
        title: bi("경계 어댑터 격리", "Isolate ABI Adapter"),
        action: bi("wasm32(number)와 wasm64(bigint) 포인터 변환을 단 하나의 어댑터 모듈에 봉인합니다.", "Pin wasm32 (number) and wasm64 (bigint) pointer coercions in one boundary adapter."),
      },
      {
        stepNumber: 2,
        title: bi("단일 부트스트랩 레지스트리", "Single Bootstrap Registry"),
        action: bi("공유 인스턴스 1회 마운트 후 필터·브러시·색공간 브리지가 export 핸들을 나눠 씁니다.", "Mount one shared module instance and inject export handles into domain bridges."),
      },
      {
        stepNumber: 3,
        title: bi("고정 스크래치 아레나 + Row-Major", "Fixed Scratch Arena + Row-Major"),
        action: bi("요청마다 힙을 새로 잡지 않고 사전 할당된 스크래치 슬롯과 row-major 순회를 강제합니다.", "Reuse pre-allocated scratch buffers with row-major scanlines to avoid cache thrashing."),
      },
      {
        stepNumber: 4,
        title: bi("maxDiff=0 골든 비교", "Golden maxDiff=0 Parity"),
        action: bi("JS 기준선과 WASM 출력의 픽셀 최대 오차 0 검증을 CI 테스트로 잠급니다.", "Gate CI on byte-exact maxDiff=0 readback checks against the JS reference math."),
      },
    ],
    failureDrill: bi(
      "실패 훈련: i64 포인터 환경에서 Number() 강제 축약 테스트와 memory.grow 실패 시 4단계 메모리 거버너 폴백 확인",
      "Failure drill: Test 4GB+ pointer non-truncation and verify 4-tier OOM backoff on memory.grow rejection.",
    ),
    codeTitle: bi("Dual-ABI 단일 부트스트랩 최소 경계", "Minimal Dual-ABI Single Bootstrap Boundary"),
    snippet: ADOPTION_SNIPPET_WASM64,
    primaryRepoAnchor: "apps/web/src/domains/creator/wasm64/runtime-bridge/studio-wasm64-studio-bootstrap.ts",
    repoAnchors: [
      "apps/web/src/domains/creator/wasm64/runtime-bridge/wasm64-memory64-abi-adapter.ts",
      "apps/web/src/domains/creator/wasm64/runtime-bridge/studio-wasm64-studio-bootstrap.ts",
      "apps/web/src/domains/creator/wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge.ts",
    ],
  },
  {
    id: "o1-cumulative-tile-compositor",
    badge: bi("02 · O(1) TILES", "02 · O(1) TILES"),
    title: bi("O(1) 누적 256×256 타일 베이킹 & 더티 사각 컴포지터", "O(1) Cumulative 256×256 Tile Baker & Dirty Compositor"),
    targetAudience: bi("화이트보드·지도 주석·필기·드로잉 웹앱", "Whiteboard, map annotation, note-taking & drawing apps"),
    problem: bi(
      "획 수가 수천 개를 넘을 때 매 프레임 전체 벡터 목록을 재드로잉하면 지연이 O(N)으로 폭발하거나 캔버스를 주기적으로 강제 초기화해야 합니다.",
      "Replaying thousands of accumulated vector strokes each frame scales at O(N) or forces destructive canvas resets.",
    ),
    verifiedMetric: bi(
      "실측: 1,000획 누적 무리셋 Vitest 벤치 p50=0.181ms / p95=0.595ms · 인스레드 베이크 7.81 MiB (8 MiB 스트레스 상한)",
      "Measured: 1,000 cumulative no-reset strokes p50=0.181ms / p95=0.595ms with 7.81 MiB tracked in-thread baker (8 MiB stress cap)",
    ),
    adoptionSteps: [
      {
        stepNumber: 1,
        title: bi("활성 슬라이딩 테일 제한", "Bound Active Tail"),
        action: bi("최근 N개 획만 live 벡터로 두고 기준치를 넘긴 오래된 획부터 순차 승격합니다.", "Keep only the newest N strokes in live vector state and promote older settled strokes."),
      },
      {
        stepNumber: 2,
        title: bi("256×256 타일 비트맵 베이킹", "256×256 Tile Bitmap Baking"),
        action: bi("교차하는 256×256 타일에만 증분 래스터화해 전체 캔버스 복사를 없앱니다.", "Rasterize settled strokes strictly into intersecting 256×256 bitmap tiles."),
      },
      {
        stepNumber: 3,
        title: bi("더티 사각 영역 재합성", "Dirty-Rect Recomposition"),
        action: bi("포인터 이동 중에는 변경 바운딩 박스와 겹친 타일만 GPU/Canvas2D에 커밋합니다.", "Blit only dirty-tile bounding intersections back onto the interactive commit plane."),
      },
      {
        stepNumber: 4,
        title: bi("N=50→1000 무리셋 벤치 고정", "No-Reset Scaling Benchmark"),
        action: bi("N=50·250·500·1000 단계별 p50/p95와 힙 증가량을 자동 테스트로 감시합니다.", "Enforce p50/p95 stability assertions across N=50, 250, 500, and 1,000 strokes."),
      },
    ],
    failureDrill: bi(
      "실패 훈련: 베이크 브리지 타일 플러시 지연·예산 초과 시 live 벡터 슬라이스 드롭 없이 동기 Canvas2D 안전 커밋으로 자동 회귀",
      "Failure drill: Fall back to synchronous chunked Canvas2D commit if tile baking budget exceeds limit, never dropping strokes.",
    ),
    codeTitle: bi("256×256 점진 타일 승격 루프", "256×256 Progressive Tile Promotion Loop"),
    snippet: ADOPTION_SNIPPET_TILE_BAKER,
    primaryRepoAnchor: "apps/web/src/domains/creator/render/studio-cumulative-layer-bake-bridge.ts",
    repoAnchors: [
      "apps/web/src/domains/creator/render/studio-cumulative-layer-bake-bridge.ts",
      "apps/web/src/domains/creator/brush/baked-tile-cache/layer-stroke-bitmap-baker.ts",
      "apps/web/src/domains/creator/brush/paper-wet-physics/dirty-tile-compositor.ts",
    ],
  },
  {
    id: "sqlite-opfs-yjs-crdt",
    badge: bi("03 · LOCAL+CRDT", "03 · LOCAL+CRDT"),
    title: bi("SQLite/OPFS 로컬 권위 + Yjs CRDT 하이브리드 동기화", "SQLite/OPFS Local Authority + Yjs CRDT Sync"),
    targetAudience: bi("오프라인 우선 에디터·문서·협업 워크스페이스", "Offline-first editors, docs & multiplayer workspaces"),
    problem: bi(
      "대용량 바이너리 타일을 CRDT 히스토리에 직접 넣으면 상태 벡터가 급팽창하고, IndexedDB 단독 저장은 동시 쓰기 지연과 파일 크기에 취약합니다.",
      "Embedding large binary blobs in CRDT updates bloats sync logs, while IndexedDB alone stalls on high-frequency writes.",
    ),
    verifiedMetric: bi(
      "실측: WAL 스크러버+OPFS 로컬 우선 저장으로 로그인 없는 게스트 진입 즉시 내구 저장 및 CRDT 포인터 분리",
      "Measured: OPFS binary persistence + SQLite WAL scrubber paired with slim Yjs structural envelopes for guest/offline parity",
    ),
    adoptionSteps: [
      {
        stepNumber: 1,
        title: bi("구조 데이터 vs 바이너리 분리", "Split Graph vs Blobs"),
        action: bi("레이어·노드·메타데이터만 Yjs CRDT에 두고, 대용량 타일/에셋 바이트는 해시 키로 분리합니다.", "Keep layer trees and leases in Yjs CRDT while addressing heavy tile/asset blobs by key."),
      },
      {
        stepNumber: 2,
        title: bi("OPFS + SQLite WAL 체크포인트", "OPFS + SQLite WAL"),
        action: bi("브라우저 OPFS 파일 핸들에 원고 타일을 기록하고 WAL 스크러버로 손상·여유 공간을 정리합니다.", "Write blobs to OPFS handles with WAL checkpointing and orphan-segment scrubbing."),
      },
      {
        stepNumber: 3,
        title: bi("컷/레이어 소유권 리스", "Lease Ownership Protocol"),
        action: bi("동시 편집 시 레이어·작업 단위 리스 상태를 CRDT 맵에 명시해 덮어쓰기 충돌을 차단합니다.", "Encode explicit edit leases inside CRDT maps to prevent destructive simultaneous overwrites."),
      },
      {
        stepNumber: 4,
        title: bi("오프라인 재연결 병합", "Offline Reconnect Merge"),
        action: bi("네트워크 단절 후 재접속 시 누락된 바이너리 키만 지연 동기화해 체감 멈춤을 없앱니다.", "Sync only missing blob digests after Yjs state-vector convergence on reconnect."),
      },
    ],
    failureDrill: bi(
      "실패 훈련: Browser Storage QuotaExceededError 및 비정상 탭 종료 후 미완결 WAL 세그먼트 자동 복구 테스트",
      "Failure drill: Simulate QuotaExceededError and abrupt tab termination to verify WAL scrubber recovery.",
    ),
    codeTitle: bi("OPFS 바이너리 커밋 & Yjs 리비전 경계", "OPFS Binary Commit & Yjs Revision Boundary"),
    snippet: ADOPTION_SNIPPET_OPFS_CRDT,
    primaryRepoAnchor: "apps/web/src/domains/creator/wasm64/core-runtime/studio-opfs-filesystem.ts",
    repoAnchors: [
      "apps/web/src/domains/creator/wasm64/core-runtime/studio-opfs-filesystem.ts",
      "apps/web/src/domains/creator/runtime-resilience/sqlite-opfs-wal-scrubber.ts",
      "apps/web/src/domains/creator/live/studio-crdt-document.ts",
    ],
  },
];

export const EXTERNAL_WEBAPP_ADOPTION_GUIDES: readonly ExternalAdoptionBlueprint[] = [
  ...EXTERNAL_WEBAPP_CORE_ADOPTION_GUIDES,
  ...EXTERNAL_WEBAPP_RUNTIME_ADOPTION_GUIDES,
];
