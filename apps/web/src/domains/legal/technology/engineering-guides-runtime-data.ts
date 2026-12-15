import type { ExternalAdoptionBlueprint } from "./engineering-guides-data";
import {
  ADOPTION_SNIPPET_RATCHET_GATE,
  ADOPTION_SNIPPET_ROUTE_PRELOAD,
  ADOPTION_SNIPPET_WEBGPU_FALLBACK,
} from "./engineering-guides-snippets";

const bi = (ko: string, en: string) => ({ ko, en }) as const;

export const EXTERNAL_WEBAPP_RUNTIME_ADOPTION_GUIDES: readonly ExternalAdoptionBlueprint[] = [
  {
    id: "webgpu-canvas2d-progressive-fallback",
    badge: bi("04 · GPU+FALLBACK", "04 · GPU+FALLBACK"),
    title: bi("WebGPU 컴퓨트 + Canvas2D 점진 폴백 이중 레인", "WebGPU Compute + Canvas2D Progressive Fallback"),
    targetAudience: bi("WebGL/WebGPU 전환기 그래픽·시각화 웹앱", "Graphics & data-viz apps migrating to WebGPU"),
    problem: bi(
      "브라우저·드라이버마다 WebGPU 지원율과 `device.lost` 빈도가 달라 GPU 전용 파이프라인만 구축하면 Safari/저사양 기기에서 백지 화면이 발생합니다.",
      "Uneven WebGPU availability and GPU device resets cause blank canvases when apps lack deterministic 2D/CPU parity.",
    ),
    verifiedMetric: bi(
      "실측: WGSL 7밴드 KM·스크린톤·Lanczos3 가속 레인 + fail-visible Canvas2D 1차 커밋 권위로 전 브라우저 무결 유지",
      "Measured: WGSL KM spectral/Lanczos3 acceleration paired with fail-visible Canvas2D commit authority for 100% browser continuity",
    ),
    adoptionSteps: [
      {
        stepNumber: 1,
        title: bi("커밋 권위와 컴퓨트 가속 분리", "Separate Authority & Compute"),
        action: bi("최종 화면 커밋 권위는 Canvas2D로 고정하고 무거운 분광·리샘플링만 WebGPU에 위임합니다.", "Keep Canvas2D as primary commit authority while routing heavy filters to WebGPU compute."),
      },
      {
        stepNumber: 2,
        title: bi("비동기 버퍼 풀·프리웜업", "Buffer Pool & Async Warmup"),
        action: bi("첫 획 지연을 막기 위해 셰이더 컴파일과 링 버퍼 할당을 백그라운드 웜업으로 돌립니다.", "Pre-warm WGSL pipelines and pool staging buffers ahead of the first user gesture."),
      },
      {
        stepNumber: 3,
        title: bi("동등 수학 CPU/WASM 폴백", "Equivalent Math Fallback"),
        action: bi("GPU 셰이더와 같은 수식·LUT를 쓰는 CPU/WASM 폴백 함수를 1:1 계약으로 묶습니다.", "Pair every WGSL kernel with a bit-compatible CPU/WASM lane sharing constants."),
      },
      {
        stepNumber: 4,
        title: bi("device.lost 강제 주입 시험", "Device-Lost Chaos Test"),
        action: bi("의도적으로 GPU 컨텍스트를 잃게 만든 뒤 Canvas2D 폴백 전환과 데이터 무손실을 확인합니다.", "Inject device.lost mid-session and assert seamless continuation without canvas loss."),
      },
    ],
    failureDrill: bi(
      "실패 훈련: navigator.gpu === undefined 환경과 context lost 직후 프레임 드롭·입력 유실 0건 검증",
      "Failure drill: Test navigator.gpu undefined and mid-stroke device loss with zero dropped user input.",
    ),
    codeTitle: bi("WebGPU 가속 + 무중단 Canvas2D 폴백 게이트", "WebGPU Lane + Fail-Visible Canvas2D Fallback Gate"),
    snippet: ADOPTION_SNIPPET_WEBGPU_FALLBACK,
    primaryRepoAnchor: "apps/web/src/domains/creator/render/studio-webgpu-km7-spectral-core.ts",
    repoAnchors: [
      "docs/engines/renderer-roles.md",
      "apps/web/src/domains/creator/render/studio-webgpu-km7-spectral-core.ts",
      "apps/web/src/domains/creator/render/gpu-acceleration/gpu-buffer-pool-and-warmup.ts",
    ],
  },
  {
    id: "route-chunk-preloader",
    badge: bi("05 · PRELOADER", "05 · PRELOADER"),
    title: bi("인텐트 기반 라우트 청크 프리로더 & 문맥 인계", "Intent Route Chunk Preloader & Stage Handoff"),
    targetAudience: bi("다중 작업공간·SPA·대형 대시보드 웹앱", "Multi-workspace SPAs & complex studio dashboards"),
    problem: bi(
      "초기 번들을 쪼개면 페이지 이동 시 폭포수 로딩이 생기고, 반대로 뭉치면 랜딩 페이지에 거대한 3D·WASM 런타임이 함께 실립니다.",
      "Aggressive code splitting stalls navigation transitions, while eager imports pull heavy runtimes into landing routes.",
    ),
    verifiedMetric: bi(
      "실측: 18개 라우트 청크 프리로더 중복 방지 등록 + 6단계 원클릭 연재 인계(`StudioStageHandoffBar`) 문맥 보존",
      "Measured: 18 deduplicated route chunk preloaders + 6-stage one-click serialization handoff preserving work context",
    ),
    adoptionSteps: [
      {
        stepNumber: 1,
        title: bi("공유 레지스트리 등록 분리", "Centralize Import Thunks"),
        action: bi("메뉴 컴포넌트가 무거운 페이지를 직접 import하지 않고 지연 로더 맵만 참조합니다.", "Keep route import thunks in a lightweight registry isolated from heavy runtime graphs."),
      },
      {
        stepNumber: 2,
        title: bi("Hover/Focus 인텐트 프리패치", "Hover/Focus Prefetch"),
        action: bi("내비게이션 hover/focus 순간 Set 캐시로 단 1회만 청크 프리페치를 트리거합니다.", "Trigger idempotent Set-guarded chunk prefetch on link pointer-enter and focus."),
      },
      {
        stepNumber: 3,
        title: bi("단계 간 페이로드 문맥 인계", "Structured Stage Handoff"),
        action: bi("다음 화면으로 넘길 때 선택 ID·설정·작업 요약을 query/state 인계 객체로 묶습니다.", "Pass active document, scene, and selection IDs cleanly across workflow stages."),
      },
      {
        stepNumber: 4,
        title: bi("실패 키 롤백 & Eager 게이트", "Retry & Eager Graph Gate"),
        action: bi("네트워크 일시 실패 시 Set에서 키를 제거해 재시도를 허용하고 CI로 번들 그래프를 감시합니다.", "Evict failed keys to allow retry and enforce CI bundle import-graph boundaries."),
      },
    ],
    failureDrill: bi(
      "실패 훈련: 오프라인 전환 중 프리로드 실패 후 온라인 복귀 시 동일 링크 hover 재시도 정상 복구 검증",
      "Failure drill: Fail chunk fetch offline, restore network, and verify subsequent hover retries cleanly.",
    ),
    codeTitle: bi("중복 방지 라우트 청크 프리로더 패턴", "Idempotent Route Chunk Preloader Pattern"),
    snippet: ADOPTION_SNIPPET_ROUTE_PRELOAD,
    primaryRepoAnchor: "apps/web/src/app/routes/register-route-chunk-preloaders.ts",
    repoAnchors: [
      "apps/web/src/app/routes/register-route-chunk-preloaders.ts",
      "apps/web/src/domains/creator/studio-shell/studio-production-handoff.ts",
    ],
  },
  {
    id: "naming-bundle-ratchet-harness",
    badge: bi("06 · HARNESS", "06 · HARNESS"),
    title: bi("네이밍·파일크기·Anti-Slop·고아 서피스 래칫 하네스", "Naming, File-Size, Anti-Slop & Orphan Ratchet Harness"),
    targetAudience: bi("다중 AI 에이전트·대규모 모노레포 팀", "Multi-agent teams & growing monorepos"),
    problem: bi(
      "AI·멀티 에이전트 병렬 작업이 늘면 임시 웨이브명·1,000줄 비대 파일·미연결 고아 컴포넌트·과장 문구가 빠르게 쌓입니다.",
      "Parallel AI workflows quickly accumulate temporary names, oversized files, unmounted orphan UI, and copy slop.",
    ),
    verifiedMetric: bi(
      "실측: 네이밍 52,181건 · 파일크기 18,360건 · Anti-Slop 1,192건 · 신규 고아 UI 0건 자동 래칫 게이트 상시 동작",
      "Measured: Automated ratchets guarding 52,181 naming paths, 18,360 file sizes, 1,192 anti-slop baselines & 0 new orphan surfaces",
    ),
    adoptionSteps: [
      {
        stepNumber: 1,
        title: bi("기존 부채 JSON 기준선 동결", "Freeze Legacy Baselines"),
        action: bi("당장 고치기 어려운 기존 항목은 baseline JSON에 잠그고 신규 위반만 strict 차단합니다.", "Snapshot legacy exceptions into JSON baselines and reject only newly added violations."),
      },
      {
        stepNumber: 2,
        title: bi("역할 중심 네이밍 & 크기 상한", "Role Naming & Size Caps"),
        action: bi("wave/track/phase/버전 접미사와 300~800줄 초과 파일 커밋을 pre-commit에서 막습니다.", "Block phase/version/temp tokens and oversized files cleanly at pre-commit."),
      },
      {
        stepNumber: 3,
        title: bi("AST 고아 UI Reachability 검사", "Orphan UI AST Graph"),
        action: bi("라우터 엔트리에서 도달 불가능한 export 패널·모달을 정적 그래프로 탐지합니다.", "Walk router import graphs to guarantee every built panel reaches a real route."),
      },
      {
        stepNumber: 4,
        title: bi("--tighten 자동 하향 래칫", "Auto-Tighten Ratchet"),
        action: bi("리팩터링으로 기준선보다 위반이 줄면 --tighten으로 허용 한도를 자동 인하합니다.", "Ratchet JSON ceilings downward automatically whenever cleanup shrinks legacy debt."),
      },
    ],
    failureDrill: bi(
      "실패 훈련: 미연결 더미 컴포넌트와 과장 키워드 1건 추가 시 게이트가 즉시 exit 1로 차단하는지 검증",
      "Failure drill: Confirm gate exits non-zero when introducing one unmounted surface or slop phrase.",
    ),
    codeTitle: bi("신규 부채 0건 차단 래칫 검증기", "Zero-New-Debt Ratchet Assertion"),
    snippet: ADOPTION_SNIPPET_RATCHET_GATE,
    primaryRepoAnchor: "scripts/check-naming-hygiene.mjs",
    repoAnchors: [
      "scripts/check-naming-hygiene.mjs",
      "scripts/check-source-file-size.mjs",
      "scripts/check-anti-ai-slop.mjs",
      "scripts/check-orphan-surfaces.mjs",
    ],
  },
];
