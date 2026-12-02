/**
 * ToonStudio 기술 아키텍처 10슬라이드 PPT 발표 덱 단일 데이터 소스.
 *
 * - 모든 수치와 기능 설명은 저장소 실측 구현(`current`)과 향후 로드맵(`target`)을 엄격히 구분한다.
 * - 웹 16:9 PPT 발표 모드(`TechPresentationDeckPage`)와 시각 다이어그램(`TechSlideVisualDiagram`)이
 *   동일한 10장 구조를 공유한다.
 */

export interface DeckLocalizedText {
  readonly ko: string;
  readonly en: string;
}

export type TechDeckVisualKind =
  | "architecture-layers"
  | "workflow-8-stage"
  | "canvas-xray-stack"
  | "five-pass-npr"
  | "local-first-storage"
  | "spatial-plaza-rings"
  | "buffer-curve-14d"
  | "hybrid-ai-routing"
  | "compliance-shield-matrix"
  | "five-device-ecosystem";

export type TechDeckStatusTag = "current" | "target";

export interface TechDeckMetric {
  readonly value: string;
  readonly label: DeckLocalizedText;
  readonly status: TechDeckStatusTag;
}

export interface TechDeckSlide {
  readonly id: string;
  readonly slideNumber: number;
  readonly kicker: DeckLocalizedText;
  readonly title: DeckLocalizedText;
  readonly subtitle: DeckLocalizedText;
  readonly visualKind: TechDeckVisualKind;
  readonly implementationScope: {
    readonly current: DeckLocalizedText;
    readonly target: DeckLocalizedText;
  };
  readonly keyMetrics: readonly [TechDeckMetric, TechDeckMetric, TechDeckMetric];
  readonly takeaways: readonly [DeckLocalizedText, DeckLocalizedText, DeckLocalizedText];
  readonly speakerNotes: DeckLocalizedText;
  readonly deepLink: {
    readonly href: string;
    readonly label: DeckLocalizedText;
  };
}

const t = (ko: string, en: string): DeckLocalizedText => ({ ko, en });

export const TECH_PRESENTATION_DECK_SLIDES: readonly TechDeckSlide[] = [
  {
    id: "unified-architecture",
    slideNumber: 1,
    kicker: t("01 · UNIFIED ARCHITECTURE", "01 · UNIFIED ARCHITECTURE"),
    title: t(
      "ToonStudio v2 통합 스튜디오 아키텍처",
      "ToonStudio v2 Unified Studio Architecture",
    ),
    subtitle: t(
      "원본은 로컬 기기에, 협업은 엣지에, 원장은 서울 API에 두는 4계층 단일 권위 구조",
      "A four-layer single-authority design: local device truth, edge realtime, and Seoul API ledger",
    ),
    visualKind: "architecture-layers",
    implementationScope: {
      current: t(
        "4계층 분리(OPFS 로컬 엔진 · 로컬 3D/AI 브리지 · Cloudflare 엣지 · 서울 onpod API)와 게스트 즉시 진입 운영 중",
        "Four-layer split (local OPFS engine, 3D/AI bridge, Cloudflare edge, Seoul onpod API) and non-blocking guest entry live",
      ),
      target: t(
        "대형 팀용 멀티 리전 읽기 복제본과 워크스페이스 감사 스트림 확장",
        "Multi-region read replicas and expanded workspace audit streaming for large studios",
      ),
    },
    keyMetrics: [
      { value: "4계층", label: t("단일 권위 계층 분리", "Single-authority layers"), status: "current" },
      { value: "≥ 82%", label: t("작업 캔버스 뷰포트 비중", "Canvas viewport share"), status: "current" },
      { value: "0초 대기", label: t("로그인 없이 게스트 시작", "Non-blocking guest entry"), status: "current" },
    ],
    takeaways: [
      t(
        "작업 종류마다 권위 저장소를 하나만 두어 서버 장애·휴면 시에도 원고 원본이 기기에 안전하게 남습니다.",
        "Each workload owns a single source of truth so manuscripts survive server sleep or outages safely on device.",
      ),
      t(
        "상단 44px 단일 컨텍스트 바와 7개 메뉴 예산으로 도구 피로를 줄이고 그림 영역을 82% 이상 유지합니다.",
        "A single 44px context bar and 7-menu budget preserve over 82% of viewport space for drawing.",
      ),
      t(
        "무거운 3D·AI·발표 모듈은 지연 로딩(lazy boundary)으로 격리해 첫 진입 번들 성장을 0으로 묶습니다.",
        "Heavy 3D, AI, and deck modules stay behind lazy boundaries to keep eager startup bundle growth at zero.",
      ),
    ],
    speakerNotes: t(
      "첫 장에서는 '왜 브라우저 안에서 웹툰 스튜디오 전체를 4계층으로 나눴는지'를 설명합니다. 핵심은 단일 권위 원칙입니다. 그림 원본은 기기 OPFS에, 실시간 커서와 채팅은 Cloudflare 엣지에, 권한과 정산 원장은 서울 onpod API에 분리해 어느 한 구간이 흔들려도 창작이 멈추지 않게 했습니다.",
      "Open by explaining why the browser studio is split into four single-authority layers: drawings remain authoritative in device OPFS, live presence runs at the Cloudflare edge, and permissions/ledgers stay on the Seoul onpod API.",
    ),
    deepLink: {
      href: "/about/technology/architecture",
      label: t("아키텍처 해설 열기", "Open architecture guide"),
    },
  },
  {
    id: "role-workflow-pipeline",
    slideNumber: 2,
    kicker: t("02 · PRODUCTION PIPELINE", "02 · PRODUCTION PIPELINE"),
    title: t(
      "직군별 8단계 웹툰 제작 파이프라인",
      "Eight-Stage Role-Based Webtoon Pipeline",
    ),
    subtitle: t(
      "기획부터 대본·콘티·작화·3D·협업·권리 검수·식자·납품까지 끊김 없는 직군 간 인수인계",
      "Unbroken role handoffs from planning, script, and storyboard through art, 3D, review, lettering, and delivery",
    ),
    visualKind: "workflow-8-stage",
    implementationScope: {
      current: t(
        "스토리 연구실·2D/3D 스튜디오·고정 검수·Rights BOM·발행 데스크 8단계 라우트와 상태 추적 구현 완료",
        "8-stage routes and state tracking across Story Lab, 2D/3D Studio, pinned review, Rights BOM, and publishing desk live",
      ),
      target: t(
        "외주 어시스턴트 마일스톤 자동 분할과 다국어 식자 일괄 내보내기 워크플로 고도화",
        "Automated milestone splitting for external assistants and batch multi-locale lettering export",
      ),
    },
    keyMetrics: [
      { value: "8단계", label: t("기획→납품 연속 공정", "Plan-to-delivery stages"), status: "current" },
      { value: "6직군", label: t("1인 작가~PD 역할 맞춤", "Tailored across 6 roles"), status: "current" },
      { value: "단일 원고", label: t("파일 재전송 없는 핸드오프", "Zero re-upload handoffs"), status: "current" },
    ],
    takeaways: [
      t(
        "기획·대본·콘티에서 정한 장면 목표와 대사 구조가 작화·3D·식자 단계까지 같은 프로젝트 맥락으로 이어집니다.",
        "Scene goals and dialogue from planning and script stay attached through drawing, 3D staging, and lettering.",
      ),
      t(
        "1인 작가는 전체 흐름을 압축해 보고, 분업 팀은 담당 단계와 인수인계 산출물만 집중해 확인합니다.",
        "Solo creators view the compressed full flow while split teams focus strictly on their owned stages and handoffs.",
      ),
      t(
        "납품 직전 단계에 Rights BOM 권리 검수와 식자·현지화를 배치해 마감 직전 재작업을 줄입니다.",
        "Placing Rights BOM checks and lettering before delivery prevents last-minute rework right before deadline.",
      ),
    ],
    speakerNotes: t(
      "웹툰 현장에서 가장 많은 시간이 새는 지점은 그림 그 자체보다 단계 사이 파일 전달입니다. ToonStudio는 8단계를 하나의 작품 트리로 묶어, 스토리 작가가 고친 대사가 콘티와 식자 레이어에 바로 이어지고 PD가 병목 구간을 즉시 확인할 수 있게 설계했습니다.",
      "Emphasize that handoff friction wastes more time than drawing itself. Unifying all eight stages inside one project keeps script edits, 3D scenes, review pins, and lettering synchronized.",
    ),
    deepLink: {
      href: "/about/workflow",
      label: t("제작 과정 자세히 보기", "Explore production workflow"),
    },
  },
  {
    id: "canvas-wasm-webgpu",
    slideNumber: 3,
    kicker: t("03 · 2D DRAWING ENGINE", "03 · 2D DRAWING ENGINE"),
    title: t(
      "2D 브러시 · WASM64 SIMD · WebGPU/Skia 캔버스",
      "2D Brush, WASM64 SIMD & WebGPU/Skia Canvas",
    ),
    subtitle: t(
      "포인터 입력 예측부터 Rust/WASM 타일 합성·GPU 컴포지팅까지 4계층 고속 드로잉 스택",
      "A four-tier high-speed drawing stack from pointer prediction to Rust/WASM tile synthesis and GPU compositing",
    ),
    visualKind: "canvas-xray-stack",
    implementationScope: {
      current: t(
        "브라우저 WebGPU/Canvas2D 타일 렌더러, Rust/WASM 브러시 커널, 스트로크 보정·필압·기울기 처리 구현 완료",
        "Browser WebGPU/Canvas2D tile renderer, Rust/WASM brush kernels, stabilization, and tilt/pressure handling live",
      ),
      target: t(
        "대규모 세로 스크롤 멀티레이어 16-bit HDR 파이프라인과 WASM64 SIMD 확장 연산 확대",
        "Expanded 16-bit HDR vertical-scroll compositing and broader WASM64 SIMD kernel coverage",
      ),
    },
    keyMetrics: [
      { value: "4-Tier", label: t("입력→커널→타일→GPU", "Input→Kernel→Tile→GPU"), status: "current" },
      { value: "WASM64", label: t("Rust SIMD 타일 가속 경로", "Rust SIMD tile acceleration"), status: "target" },
      { value: "WebGPU", label: t("Canvas2D 자동 폴백 포함", "With Canvas2D fallback"), status: "current" },
    ],
    takeaways: [
      t(
        "필압·기울기·속도 원시 샘플을 스무딩 버퍼로 정제한 뒤 변경된 타일 영역만 선택 합성해 지연을 줄입니다.",
        "Raw pressure, tilt, and velocity samples pass through a stabilizer before dirty-tile compositing minimizes latency.",
      ),
      t(
        "WebGPU 미지원 기기에서도 Canvas2D·WASM 경로로 자동 전환해 구형 태블릿과 보급형 노트북을 놓치지 않습니다.",
        "Automatic fallback to Canvas2D and WASM keeps older tablets and entry-level laptops productive.",
      ),
      t(
        "브러시 엔진과 필터 비교 근거는 15종 브러시·15종 필터 1:1 벤치마크에서 코드 경로와 함께 공개합니다.",
        "Every brush and filter claim is backed by 15-brush and 15-filter 1:1 benchmarks linked to repository code.",
      ),
    ],
    speakerNotes: t(
      "이 슬라이드는 캔버스를 X-Ray 단면으로 열어 보여줍니다. 1층 포인터 입력 예측, 2층 Rust/WASM 브러시 커널, 3층 타일 캐시·레이어 트리, 4층 WebGPU/Canvas2D 출력으로 역할을 분리했습니다. 현재 운영 중인 WebGPU/Canvas2D 경로와 확장 중인 WASM64 SIMD 대용량 가속을 구분해 안내합니다.",
      "Walk through the four X-Ray layers from stylus input to GPU output, clearly distinguishing today's live WebGPU/Canvas2D + Rust WASM kernels from ongoing WASM64 SIMD expansion.",
    ),
    deepLink: {
      href: "/about/technology/benchmarks/brushes",
      label: t("브러시 벤치마크 확인", "Inspect brush benchmark"),
    },
  },
  {
    id: "threed-npr-shader",
    slideNumber: 4,
    kicker: t("04 · 3D & TOON SHADING", "04 · 3D & TOON SHADING"),
    title: t(
      "3D 배경 · VRM 포즈 · 수밀(Manifold 0) & 5패스 툰 셰이더",
      "3D Sets, VRM Posing, Manifold-0 Assets & 5-Pass Toon Shader",
    ),
    subtitle: t(
      "수밀 검증된 한국 웹툰 3D 히어로 에셋과 5패스 NPR 선화 추출로 컷 작화 시간을 단축",
      "Watertight Korean webtoon 3D hero sets and 5-pass NPR line extraction that slot straight into 2D panels",
    ),
    visualKind: "five-pass-npr",
    implementationScope: {
      current: t(
        "수밀 검증(비다양체 0) 히어로 에셋 7종·연출 카메라 프리셋 14종·VRM 포저·5패스 툰 셰이더·.skp 256 MiB 가드 구현",
        "7 watertight manifold-0 hero assets, 14 camera presets, VRM poser, 5-pass toon shader, and 256 MiB .skp guard live",
      ),
      target: t(
        "한국형 실내·거리 히어로 에셋 팩 지속 확충 및 자동 그림자 톤 레이어 분리 정밀도 개선",
        "Expanding Korean interior/street hero packs and finer automated shadow-tone layer separation",
      ),
    },
    keyMetrics: [
      { value: "Manifold 0", label: t("비다양체·열린 모서리 0 검증", "Zero non-manifold defects"), status: "current" },
      { value: "5-Pass NPR", label: t("베이스·셀·림·하이라이트·선화", "Base·Cel·Rim·Spec·Ink"), status: "current" },
      { value: "14 프리셋", label: t("웹툰 연출 카메라 7종 에셋", "14 cameras · 7 hero sets"), status: "current" },
    ],
    takeaways: [
      t(
        "Blender 5.3과 glbforge 게이트로 비다양체·뒤집힌 면·허공 띄움을 0으로 검증한 3D 히어로 에셋만 싣습니다.",
        "Every shipped hero asset clears Blender 5.3 and glbforge manifold-0, metric-scale, and floor-grounding checks.",
      ),
      t(
        "5패스 툰 셰이더(Base → Cel Shadow → Rim → Specular → Contour Ink)로 3D 장면을 바로 2D 선화·음영 레이어로 뽑습니다.",
        "The 5-pass toon shader turns 3D scenes directly into clean lineart and cel-shaded layers ready for 2D overpainting.",
      ),
      t(
        "브라우저 메모리 보호를 위해 외부 `.skp` 파일은 256 MiB 가드를 두어 탭 강제 종료를 미리 막습니다.",
        "A 256 MiB browser guard on external .skp imports prevents out-of-memory tab crashes transparently.",
      ),
    ],
    speakerNotes: t(
      "3D 배경을 웹툰에 넣을 때 가장 어색한 이유는 모델 구멍과 뭉개진 외곽선입니다. 저희는 배포 전 모든 히어로 에셋을 수밀(Manifold 0)과 미터 단위·바닥 접지(Y=0)로 자동 검증하고, 5패스 툰 셰이더로 컷 연출에 바로 쓸 수 있는 선화와 셀 음영을 분리해 드립니다.",
      "Explain why manifold-0 validation matters for clean contour ink extraction, and walk across the 5 NPR passes while candidly noting the 256 MiB browser guard for .skp files.",
    ),
    deepLink: {
      href: "/studio/bg3d",
      label: t("3D 배경 도구 열기", "Open 3D background studio"),
    },
  },
  {
    id: "local-first-opfs",
    slideNumber: 5,
    kicker: t("05 · LOCAL-FIRST AUTHORITY", "05 · LOCAL-FIRST AUTHORITY"),
    title: t(
      "로컬 우선 저장(SQLite WASM + OPFS) & 오프라인 1,065+ 도구",
      "Local-First SQLite WASM + OPFS & 1,065+ Offline-Ready Tools",
    ),
    subtitle: t(
      "네트워크가 끊겨도 기기 저장소가 1차 원본을 지키고, 복구 시점에만 증분 스냅샷을 동기화",
      "Device storage guards the primary manuscript offline and syncs incremental snapshots only when reconnected",
    ),
    visualKind: "local-first-storage",
    implementationScope: {
      current: t(
        "SQLite WASM + OPFS 로컬 원본 저장·자동 스냅샷 복구·PWA 오프라인 셸과 1,065+ 창작/소재/리서치 도구군 운영 중",
        "SQLite WASM + OPFS local authority, recovery snapshots, PWA offline shell, and 1,065+ studio/asset/research tools live",
      ),
      target: t(
        "대용량 멀티화차 원고의 백그라운드 청크 압축 동기화와 기기 간 암호화 로컬 백업 강화",
        "Background chunk-compressed multi-episode sync and encrypted peer backup between user devices",
      ),
    },
    keyMetrics: [
      { value: "OPFS + SQLite", label: t("브라우저 로컬 원본 권위", "Browser local authority"), status: "current" },
      { value: "1,065+ 도구", label: t("오프라인·창작 기능 카탈로그", "Studio & resource toolkit"), status: "current" },
      { value: "0 유실 설계", label: t("로컬 스냅샷·휴지통 복구", "Snapshot & trash recovery"), status: "current" },
    ],
    takeaways: [
      t(
        "원고 메타데이터는 SQLite WASM에, 고해상도 레이어 타일은 OPFS에 분리 기록해 저장 속도와 안정성을 함께 잡습니다.",
        "Manuscript metadata lives in SQLite WASM while high-res layer tiles stream into OPFS for fast, durable saves.",
      ),
      t(
        "클라우드 API가 점검 중이거나 비행기 모드여도 캔버스 작화, 콘티 편집, 로컬 내보내기가 중단되지 않습니다.",
        "Drawing, storyboarding, and local exports keep running uninterrupted during API maintenance or flight mode.",
      ),
      t(
        "원고 손상 사고에 대비해 자동 복구 지점과 로컬 복구 진단 도구를 스튜디오 기본 경로에 묶었습니다.",
        "Automatic recovery checkpoints and local repair diagnostics are built directly into the default studio path.",
      ),
    ],
    speakerNotes: t(
      "작가님들이 웹 기반 도구를 망설이는 가장 큰 이유는 '인터넷이 끊기면 원고가 날아가지 않을까'입니다. ToonStudio는 저장 버튼을 누르면 서버가 아니라 내 기기의 SQLite WASM과 OPFS에 먼저 확정 기록하고, 클라우드는 선택적 동기화 계층으로 동작합니다.",
      "Address creators' biggest worry about web apps: losing work offline. Emphasize that OPFS + SQLite WASM commits locally first, with cloud sync layered cleanly on top.",
    ),
    deepLink: {
      href: "/about/technology/infrastructure",
      label: t("분산·로컬 저장 구조 보기", "Inspect storage architecture"),
    },
  },
  {
    id: "global-sourcing-plaza",
    slideNumber: 6,
    kicker: t("06 · GLOBAL COLLABORATION", "06 · GLOBAL COLLABORATION"),
    title: t(
      "글로벌 MMORPG 인력 소싱 광장 & 원격 어시스턴트 브리지",
      "Global Spatial Sourcing Plaza & Remote Assistant Bridge",
    ),
    subtitle: t(
      "아바타로 걷는 가상 작업실 광장에서 구인·포트폴리오 탐색·실시간 원고 검수를 한 번에 연결",
      "Connecting spatial studio presence, talent recruiting, portfolio discovery, and live manuscript reviews",
    ),
    visualKind: "spatial-plaza-rings",
    implementationScope: {
      current: t(
        "가상 스튜디오 공간 무대(`/studio/space`), 구인·의뢰 보드(`/collaborate`), 팀 인재·권한 관리(`/team/recruiting`) 구현 완료",
        "Virtual studio space (/studio/space), recruiting board (/collaborate), and team role management (/team/recruiting) live",
      ),
      target: t(
        "동남아·글로벌 원격 어시스턴트 전용 다국어 컷 검수 브리지·마일스톤 에스크로 정산 연계 확장",
        "Dedicated multilingual cut-review bridge and milestone escrow settlement for SEA and global remote assistants",
      ),
    },
    keyMetrics: [
      { value: "공간 광장", label: t("아바타 기반 실시간 작업실", "Avatar-based live studio"), status: "current" },
      { value: "역할 권한", label: t("선화·채색·식자 최소권한 분리", "Least-privilege role split"), status: "current" },
      { value: "글로벌 브리지", label: t("동남아·해외 어시스턴트 연계", "SEA & global remote bridge"), status: "target" },
    ],
    takeaways: [
      t(
        "정적인 구인 게시판에 머무르지 않고 가상 스튜디오 광장에서 작업 중인 팀·포트폴리오·모집 포지션을 함께 탐색합니다.",
        "Beyond static job boards, creators discover active studios, portfolios, and open roles inside the live spatial plaza.",
      ),
      t(
        "외부 어시스턴트를 초대할 때 작품 전체가 아닌 담당 회차·레이어 범위만 열어 원고 유출 위험을 줄입니다.",
        "Inviting external assistants scopes access to assigned episodes and layers rather than exposing the full title.",
      ),
      t(
        "현재 운영 중인 구인·가상 작업실과 향후 확장할 동남아·글로벌 에스크로 정산 브리지를 명확히 구분해 공개합니다.",
        "Live recruiting and virtual studio rooms are clearly distinguished from upcoming cross-border escrow settlement features.",
      ),
    ],
    speakerNotes: t(
      "6번 슬라이드에서는 협업과 인력 수급 구조를 다룹니다. 현재 구현된 가상 스튜디오 공간과 구인·권한 관리 보드가 중심 링에 있고, 바깥 링은 동남아·글로벌 원격 어시스턴트와 다국어 검수·정산을 잇는 확장 트랙입니다. 현재 기능과 확장 계획을 투명하게 나눠 설명하세요.",
      "Show the concentric rings: live virtual studio rooms, role-scoped permissions, and recruiting board at the core, expanding outward to cross-border assistant onboarding and settlement.",
    ),
    deepLink: {
      href: "/collaborate",
      label: t("구인·의뢰 광장 열기", "Open collaboration board"),
    },
  },
  {
    id: "bottleneck-sha256-ops",
    slideNumber: 7,
    kicker: t("07 · SERIALIZATION OPS", "07 · SERIALIZATION OPS"),
    title: t(
      "연재 병목 예측(14일 버퍼) · 마일스톤 · SHA-256 납품 검증",
      "14-Day Buffer Bottleneck Radar, Milestones & SHA-256 Delivery",
    ),
    subtitle: t(
      "주간 연재 마감 14일 전 위험 신호를 잡아내고, 최종 납품 파일 무결성을 SHA-256으로 증명",
      "Spotting weekly serialization bottlenecks 14 days early and verifying final delivery packages with SHA-256",
    ),
    visualKind: "buffer-curve-14d",
    implementationScope: {
      current: t(
        "제작 프로젝트 일정·리스크 보드·고정 핀 검수(`/production/projects`)와 배포·산출물 SHA-256 검증 체계 구현",
        "Production schedule, risk boards, pinned reviews (/production/projects), and SHA-256 artifact integrity verification live",
      ),
      target: t(
        "팀별 최근 회차 완료 속도를 학습해 14일 버퍼 소진 시점을 자동 경보하는 예측 모델 고도화",
        "Adaptive 14-day buffer depletion forecasting calibrated from each studio's historical episode velocity",
      ),
    },
    keyMetrics: [
      { value: "14일 버퍼", label: t("마감 전 병목 조기 경보 기준", "Pre-deadline buffer window"), status: "current" },
      { value: "SHA-256", label: t("납품 파일 해시 무결성 증명", "Delivery hash integrity"), status: "current" },
      { value: "속도 예측", label: t("회차 누적 데이터 기반 자동 경보", "Velocity-based forecasting"), status: "target" },
    ],
    takeaways: [
      t(
        "회차별 8단계 진척률을 한눈에 집계해 선화·채색·3D 중 어디서 지체가 생겼는지 마감 2주 전에 포착합니다.",
        "Aggregating all eight stage milestones surfaces lineart, coloring, or 3D stalls two weeks before publication.",
      ),
      t(
        "검수 피드백은 메신저 캡처 대신 원고 좌표에 고정(Pinned Review)해 수정 누락과 버전 혼선을 차단합니다.",
        "Review notes pin directly onto manuscript coordinates instead of scattered chat screenshots.",
      ),
      t(
        "최종 내보내기 패키지에 SHA-256 지문을 부여해 플랫폼 납품 후 파일 변조·누락 분쟁을 객관적으로 검증합니다.",
        "Attaching a SHA-256 digest to every export bundle objectively verifies file integrity upon platform delivery.",
      ),
    ],
    speakerNotes: t(
      "주간 연재에서 휴재가 나는 패턴은 대부분 마감 3일 전에야 채색이나 배경 지연을 발견하기 때문입니다. 14일 버퍼 곡선과 단계별 마일스톤을 시각화해 선제적으로 인력을 재배치하고, 납품 시점에는 SHA-256 해시로 최종본 무결성을 남깁니다.",
      "Walk through the 14-day buffer curve: catching stalls at D-14 instead of D-3 allows workload rebalancing, and SHA-256 digests close the loop on final manuscript delivery.",
    ),
    deepLink: {
      href: "/production/projects",
      label: t("제작·일정 보드 보기", "Open production projects"),
    },
  },
  {
    id: "hybrid-ai-ollama-gpu",
    slideNumber: 8,
    kicker: t("08 · ZERO-COST AI ROUTING", "08 · ZERO-COST AI ROUTING"),
    title: t(
      "하이브리드 AI 라우팅 · 집 PC 유휴 GPU · 로컬 Ollama 0원 오프로드",
      "Hybrid AI Routing, Idle Home GPU & Zero-Cost Local Ollama",
    ),
    subtitle: t(
      "브라우저 WebGPU와 내 PC 로컬 Ollama를 우선 사용해 원고 유출 0바이트·추론 비용 ₩0 달성",
      "Prioritizing browser WebGPU and local PC Ollama for zero manuscript egress and zero inference bills",
    ),
    visualKind: "hybrid-ai-routing",
    implementationScope: {
      current: t(
        "로컬 Ollama·유휴 PC GPU 브리지 데몬, `/studio/ai-runtime` 연결, 월 기본 크레딧·1인 5% GPU 독점 방지 백엔드 원장 구현",
        "Local Ollama & idle PC GPU bridge daemon, /studio/ai-runtime binding, credit ledger, and 5% single-user GPU cap live",
      ),
      target: t(
        "팀 내부 공용 워크스테이션 GPU 풀 예약 스케줄링 및 모델 양자화 프로파일 원클릭 추천",
        "Team workstation GPU pool scheduling and one-click quantization profile recommendations",
      ),
    },
    keyMetrics: [
      { value: "₩0 로컬", label: t("WebGPU · 집 PC Ollama 우선", "WebGPU & local Ollama first"), status: "current" },
      { value: "0 Byte", label: t("로컬 실행 시 원고 외부 전송", "External manuscript egress"), status: "current" },
      { value: "5% 가드", label: t("공용 GPU 1인 독점 방지 상한", "Per-user GPU monopoly cap"), status: "current" },
    ],
    takeaways: [
      t(
        "1순위 브라우저 WebGPU, 2순위 집 데스크톱 유휴 GPU·Ollama(LLaMA) 로컬 데몬으로 비용 없이 대사·보조 작업을 처리합니다.",
        "Tier 1 browser WebGPU and Tier 2 home PC Ollama daemons run script and assist tasks at zero API cost.",
      ),
      t(
        "미공개 시놉시스와 콘티는 로컬 런타임 안에서만 연산되어 외부 AI 학습·전송 우려를 구조적으로 차단합니다.",
        "Unpublished scripts and storyboards compute locally so sensitive IP never leaves the creator's machine.",
      ),
      t(
        "클라우드 GPU가 필요한 구간은 백엔드 원장에서 월 기본 크레딧과 1인 5% 독점 방지 가드로 공정하게 배분합니다.",
        "When cloud GPU is needed, the backend ledger enforces monthly credit budgets and a 5% anti-monopoly cap.",
      ),
    ],
    speakerNotes: t(
      "AI 기능을 넣으면서도 무료·저비용 운영이 가능한 비밀은 4단 하이브리드 라우팅입니다. 가벼운 보조는 브라우저 WebGPU에서, 대사·기획 초안은 집 PC의 Ollama 로컬 데몬에서 0원으로 돌리고, 공용 클라우드 GPU는 1인 5% 상한 가드로 남용을 막습니다.",
      "Detail the tiered routing tree: browser WebGPU first, home PC idle GPU via Ollama daemon second (zero egress, zero cost), and fairness-capped cloud credits as an explicit last tier.",
    ),
    deepLink: {
      href: "/integrations",
      label: t("Ollama·GPU 연결 가이드", "Open Ollama & GPU guide"),
    },
  },
  {
    id: "rights-bom-compliance",
    slideNumber: 9,
    kicker: t("09 · TRUST & COMPLIANCE", "09 · TRUST & COMPLIANCE"),
    title: t(
      "Rights BOM 저작권 사전 검수 · PIPA · AI 기본법 안전망",
      "Rights BOM Preflight, PIPA Privacy & AI Act Compliance Net",
    ),
    subtitle: t(
      "출하 전 폰트·3D 소재·브러시·AI 생성물 권리를 자동 대조해 연재 중 법적 분쟁을 사전 차단",
      "Pre-export license verification across fonts, 3D assets, brushes, and AI outputs to prevent legal disputes",
    ),
    visualKind: "compliance-shield-matrix",
    implementationScope: {
      current: t(
        "Rights BOM 출하 전 라이선스·출처 명세 생성, PIPA 최소 수집·로컬 저장 우선 원칙, AI 결과물 사람 검수·표기 체계 구현",
        "Pre-export Rights BOM manifests, PIPA data-minimization local-first defaults, and human-review AI disclosure live",
      ),
      target: t(
        "외부 플랫폼·출판사 제출용 Rights BOM 서명 PDF 리포트 자동 발급 및 다국가 약관 템플릿 확대",
        "Signed Rights BOM PDF dossiers for publisher submissions and expanded regional compliance templates",
      ),
    },
    keyMetrics: [
      { value: "Rights BOM", label: t("출하 전 소재·폰트 권리 명세", "Pre-export rights manifest"), status: "current" },
      { value: "PIPA 준수", label: t("최소 수집·기기 원본 우선", "Data-minimized local first"), status: "current" },
      { value: "AI 기본법", label: t("생성 구간 투명 표기·사람 승인", "Disclosure & human sign-off"), status: "current" },
    ],
    takeaways: [
      t(
        "원고에 들어간 폰트, 3D 모델, 텍스처, 브러시, AI 보조 결과물을 Rights BOM 목록으로 자동 집계해 상업 이용 가능 여부를 검수합니다.",
        "Fonts, 3D sets, textures, brushes, and AI-assisted layers compile into a Rights BOM checked for commercial clearance.",
      ),
      t(
        "개인정보보호법(PIPA) 원칙에 맞춰 원고·참조 자료는 로컬에 두고, 공유 링크와 검토 토큰은 민감 경로 보호 규칙으로 격리합니다.",
        "Aligned with PIPA minimization, creative files default to local storage while invite and review tokens stay isolated.",
      ),
      t(
        "AI 기본법 투명성 요건에 맞춰 생성형 보조 구간과 창작자 직접 작화 이력을 구분 기록하고 최종 발행 승인은 사람이 내립니다.",
        "AI-assisted layers are logged separately from manual brushwork, keeping transparent provenance and human sign-off.",
      ),
    ],
    speakerNotes: t(
      "상업 연재에서 저작권 분쟁은 작품 전체 중단으로 이어집니다. ToonStudio는 내보내기 버튼 직전에 Rights BOM을 실행해 상업 라이선스가 빠진 폰트나 3D 에셋을 먼저 잡아내고, PIPA와 AI 기본법 기준에 맞는 투명한 출처 증적을 남깁니다.",
      "Highlight how Rights BOM turns legal clearance from a painful manual audit into an automatic pre-export gate covering commercial fonts, 3D models, PIPA privacy, and AI transparency.",
    ),
    deepLink: {
      href: "/about/technology/licenses",
      label: t("라이선스·권리 기준 보기", "Review licenses & rights"),
    },
  },
  {
    id: "multidevice-open-ecosystem",
    slideNumber: 10,
    kicker: t("10 · CONTINUITY & OPEN ECOSYSTEM", "10 · CONTINUITY & OPEN ECOSYSTEM"),
    title: t(
      "멀티디바이스 연속성 & 개방형 생태계(MCP · CLI · 스킬)",
      "Five-Device Continuity & Open Ecosystem (MCP, CLI & Skills)",
    ),
    subtitle: t(
      "데스크톱·태블릿·폰·워치·E-Ink를 잇는 작업 흐름과 AI 에이전트·CLI·표준 파일 왕복 개방",
      "Seamless handoffs across desktop, tablet, phone, watch, and E-Ink paired with open MCP, CLI, and file standards",
    ),
    visualKind: "five-device-ecosystem",
    implementationScope: {
      current: t(
        "데스크톱·태블릿·모바일·스마트워치 컴패니언(`/devices` · `/watch`), 로컬 STDIO MCP · CLI · `toonstudio-creator` 스킬·PSD/GLB/VRM 입출력 구현",
        "Desktop/tablet/mobile/watch companions (/devices, /watch), local STDIO MCP, CLI, toonstudio-creator skill, and PSD/GLB/VRM I/O live",
      ),
      target: t(
        "E-Ink 전용 고대비 저전력 콘티·대본 검토 모드 최적화 및 원격 OAuth MCP 커넥터 정식 제공",
        "Dedicated high-contrast E-Ink storyboard review optimization and hosted OAuth MCP connector rollout",
      ),
    },
    keyMetrics: [
      { value: "5 디바이스", label: t("PC·태블릿·폰·워치·E-Ink 스펙트럼", "5-device continuity spectrum"), status: "current" },
      { value: "MCP · CLI", label: t("에이전트 스킬·STDIO 연동", "Agent skills & STDIO MCP"), status: "current" },
      { value: "표준 왕복", label: t("PSD · CLIP · GLB · VRM 호환", "PSD · CLIP · GLB · VRM I/O"), status: "current" },
    ],
    takeaways: [
      t(
        "데스크톱에서 3D·선화를 잡고, 태블릿에서 채색하며, 폰·워치로 마감 알림과 단축 리모컨을, E-Ink로 대본·콘티를 검토합니다.",
        "Stage 3D and ink on desktop, color on tablet, trigger shortcuts on phone/watch, and review scripts cleanly on E-Ink.",
      ),
      t(
        "Claude Desktop·Cursor·Antigravity와 로컬 STDIO MCP·공식 스킬로 연결해 자동화 스크립트와 Rights BOM 검수를 위임합니다.",
        "Bind Claude Desktop, Cursor, or Antigravity over local STDIO MCP and official skills to automate checks safely.",
      ),
      t(
        "폐쇄형 포맷에 가두지 않고 PSD·CLIP·GLB·VRM 표준 입출력을 열어 기존 스튜디오 자산과 자연스럽게 공존합니다.",
        "Open PSD, CLIP, GLB, and VRM roundtrips avoid lock-in and coexist cleanly with established studio pipelines.",
      ),
    ],
    speakerNotes: t(
      "마지막 장은 확장성입니다. 창작은 책상 앞에서만 일어나지 않으므로 5종 기기 연속성을 설계했고, 외부 AI 에이전트와 기존 툴 자산을 존중하기 위해 MCP·CLI·공식 스킬·표준 파일 왕복을 모두 열었습니다. 지금 바로 /integrations와 기술 허브에서 직접 체험해 보실 수 있습니다.",
      "Close with openness and continuity: five form factors for every moment of production, plus open MCP, CLI, agent skills, and standard PSD/CLIP/GLB/VRM interoperability.",
    ),
    deepLink: {
      href: "/integrations",
      label: t("MCP · CLI · 기기 연동 보기", "Open integrations & devices"),
    },
  },
] as const;

export function pickDeckText(text: DeckLocalizedText, locale: "ko" | "en"): string {
  return locale === "en" ? text.en : text.ko;
}
