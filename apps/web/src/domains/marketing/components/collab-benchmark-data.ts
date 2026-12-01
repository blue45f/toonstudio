/**
 * 실시간 협업·리뷰 서비스 7종 상호 비교 벤치마크 데이터 (`/about/technology/collab-benchmarks`).
 *
 * - 기본 프리셋은 실제 현업 협업·검수 도구 4종(Creco vs Figma vs Frame.io vs ShotGrid / Kitsu)을 직접 대조한다.
 * - ToonStudio는 선택 가능한 자체 포지션 피어로 분리한다.
 */

import type { DomainBenchmarkDataset } from "./domain-peer-benchmark-types";

export const COLLAB_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "collab-benchmarks",
  path: "/about/technology/collab-benchmarks",
  routeSlug: "collab-benchmarks",
  testIdPrefix: "collab-peer",
  eyebrow: {
    ko: "REALTIME COLLABORATION & REVIEW · PEER-TO-PEER",
    en: "REALTIME COLLABORATION & REVIEW · PEER-TO-PEER",
  },
  title: {
    ko: "웹툰·콘텐츠 실시간 협업·리뷰 서비스 7종 상호 비교",
    en: "7 Webtoon & Content Collaboration Services Peer-to-Peer Benchmark",
  },
  subtitle: {
    ko: "Creco(크레코), Figma, Frame.io, Notion / Plotr, ShotGrid / Kitsu, Google Drive를 웹툰 분업·핀 검수·버전 관리 8대 축으로 상호 비교합니다.",
    en: "Compare Creco, Figma, Frame.io, Notion / Plotr, ShotGrid / Kitsu and Google Drive side by side across 8 webtoon production and review axes.",
  },
  honestyBannerTitle: {
    ko: "공개 스펙 편집 지수 · 실무 조합 기준 및 Current/Target 경계",
    en: "Public-Spec Rubric · Real-World Coexistence & Current vs Target Boundary",
  },
  honestyBannerBody: {
    ko: "각 도구의 점수(0~5)는 웹툰 스튜디오 분업·검수 관점의 공개 기능 지수입니다. 영상 특화(Frame.io)나 대형 VFX 공정(ShotGrid)처럼 타 영역 업계 표준 도구의 고유 강점을 그대로 인정합니다.",
    en: "Scores (0–5) evaluate webtoon studio collaboration workflows from public documentation while crediting industry leaders like Frame.io and ShotGrid in their native domains.",
  },
  snapshotNote: {
    ko: "기준일 2026-12-01 · 팀 좌석 과금과 엔터프라이즈 권한 정책은 각 공급사 최신 요금표 기준입니다.",
    en: "Snapshot 2026-12-01 · Seat pricing and enterprise RBAC tiers follow published vendor schedules.",
  },
  categories: [
    { id: "webtoon-review", label: { ko: "웹툰·시각 리뷰", en: "Visual Review" } },
    { id: "realtime-canvas", label: { ko: "실시간 캔버스", en: "Realtime Canvas" } },
    { id: "pipeline-pm", label: { ko: "공정·문서·저장소", en: "Pipeline & Docs" } },
    { id: "self", label: { ko: "자체 포지션", en: "Self Position" } },
  ],
  axes: [
    {
      id: "vertical-pin-review",
      label: { ko: "세로 스크롤 컷·핀 리뷰", en: "Vertical Scroll & Pin Review" },
      shortLabel: { ko: "세로 컷·핀 리뷰", en: "Pin Review" },
      description: { ko: "세로 장편 원고 위 좌표 핀 댓글과 수정 지시 정밀도", en: "Pinned spatial comments on tall vertical webtoon strips" },
    },
    {
      id: "crdt-realtime",
      label: { ko: "동시 편집·CRDT 동기화", en: "Realtime Sync & CRDT" },
      shortLabel: { ko: "동시 편집·동기화", en: "Realtime Sync" },
      description: { ko: "다중 접속자 동시 편집 시 충돌 방지와 상태 반영 속도", en: "Conflict-free concurrent editing across multiple cursors" },
    },
    {
      id: "version-compare",
      label: { ko: "버전 비교·어니언 스킨", en: "Version Diff & Overlay" },
      shortLabel: { ko: "버전 비교·차분", en: "Version Diff" },
      description: { ko: "수정 전·후 컷 나란히 비교, 슬라이더 및 투명도 대조", en: "Side-by-side, swipe and onion-skin revision comparison" },
    },
    {
      id: "rbac-division",
      label: { ko: "역할 권한(RBAC)·분업 배정", en: "RBAC & Division Roles" },
      shortLabel: { ko: "역할 권한·분업", en: "RBAC & Roles" },
      description: { ko: "콘티·선화·밑색·배경·식자 담당자별 접근·레이어 잠금", en: "Role-scoped access for ink, flatting, 3D and lettering" },
    },
    {
      id: "schedule-tracking",
      label: { ko: "회차 일정·공정 트래킹", en: "Episode & Shot Tracking" },
      shortLabel: { ko: "일정·공정 관리", en: "Scheduling" },
      description: { ko: "마감 캘린더, 병목 공정 상태, 다작 동시 진척 파악", en: "Deadline tracking, stage statuses and bottleneck visibility" },
    },
    {
      id: "offline-local-authority",
      label: { ko: "오프라인 복원·로컬 권위", en: "Offline Local Authority" },
      shortLabel: { ko: "오프라인·로컬 원본", en: "Offline Safety" },
      description: { ko: "인터넷 단절 시 로컬 원본 유지와 안전한 재동기화", en: "Local draft safety offline with reliable resynchronization" },
    },
    {
      id: "large-file-handoff",
      label: { ko: "대용량 PSD·에셋 핸드오프", en: "Large PSD & Asset Handoff" },
      shortLabel: { ko: "대용량 파일 전달", en: "File Handoff" },
      description: { ko: "수백 MB 원고·3D 파일의 링크 공유 및 버전 덮어쓰기 방지", en: "Reliable transfer of heavy layered files without overwrites" },
    },
    {
      id: "team-onboarding-cost",
      label: { ko: "소규모 팀 도입·비용 부담", en: "Small-Team Cost & Onboarding" },
      shortLabel: { ko: "도입·비용 부담", en: "Team Cost" },
      description: { ko: "외주 어시스턴트 초대 편의성과 좌석당 과금 장벽", en: "Guest assistant invite friction and per-seat cost" },
    },
  ],
  services: [
    {
      id: "creco",
      name: "Creco(크레코)",
      nameEn: "Creco",
      shortName: "Creco",
      categoryId: "webtoon-review",
      roleBadge: { ko: "웹툰 원고 핀 검수 특화", en: "Webtoon Pin Review" },
      summary: {
        ko: "한국 웹툰 제작 현장과 PD 검수에 맞춰 세로 스크롤 뷰어·좌표 핀·버전 비교를 제공하는 전문 협업 서비스입니다.",
        en: "Korean webtoon review platform built for vertical-scroll proofing, spatial pins and PD sign-off.",
      },
      strengths: {
        ko: "세로 웹툰 미리보기, 수정 전·후 비교, 외부 담당자 링크 검수 흐름이 한국 연재 현장과 잘 맞습니다.",
        en: "Purpose-built vertical strip proofing, revision comparisons and clean PD review links.",
      },
      limits: {
        ko: "직접 드로잉·레이어 편집 엔진은 없어 수정 시 CSP·Photoshop으로 파일을 내려받아 다시 올려야 합니다.",
        en: "Review-only platform without an inline drawing engine; edits require external round-trips.",
      },
      bestPairing: {
        ko: "CSP·Photoshop 원고 제작 후 출판사 PD·어시스턴트와 회차 검수 전용으로 사용",
        en: "Dedicated PD and editor review layer atop CSP or Photoshop production",
      },
      pricing: { ko: "팀 구독 (좌석·용량 기준)", en: "Team subscription" },
      platform: { ko: "웹 브라우저", en: "Web browser" },
      officialUrl: "https://creco.kr",
      scores: {
        "vertical-pin-review": 5, "crdt-realtime": 2, "version-compare": 5, "rbac-division": 4,
        "schedule-tracking": 4, "offline-local-authority": 1, "large-file-handoff": 4, "team-onboarding-cost": 4,
      },
    },
    {
      id: "figma",
      name: "Figma",
      shortName: "Figma",
      categoryId: "realtime-canvas",
      roleBadge: { ko: "멀티플레이어 벡터 협업 표준", en: "Multiplayer Canvas Standard" },
      summary: {
        ko: "실시간 멀티 커서·댓글·컴포넌트 라이브러리로 브라우저 협업 기준을 만든 디자인 플랫폼입니다.",
        en: "Browser multiplayer design standard with live cursors, spatial comments and shared libraries.",
      },
      strengths: {
        ko: "수십 명 동시 접속 성능, 브라우저 즉시 공유, 코멘트 스레드와 UI 레이아웃 일관성이 뛰어납니다.",
        en: "Proven browser multiplayer responsiveness, instant link sharing and threaded spatial comments.",
      },
      limits: {
        ko: "래스터 웹툰 드로잉·PSD 다중 레이어·필압 브러시와 대형 세로 원고 파일 관리는 용도 밖입니다.",
        en: "Not built for pressure-sensitive raster painting, heavy layered PSDs or webtoon strips.",
      },
      bestPairing: {
        ko: "UI·타이포그래피·스토리보드 보드 공유용으로 쓰고 작화는 전문 드로잉 툴에서 처리",
        en: "Typography, thumbnails and planning boards paired with raster drawing software",
      },
      pricing: { ko: "무료 + 좌석당 월 구독", en: "Free + per-seat monthly" },
      platform: { ko: "웹 · 데스크톱 래퍼", en: "Web · Desktop wrapper" },
      officialUrl: "https://www.figma.com",
      scores: {
        "vertical-pin-review": 4, "crdt-realtime": 5, "version-compare": 3, "rbac-division": 4,
        "schedule-tracking": 2, "offline-local-authority": 2, "large-file-handoff": 2, "team-onboarding-cost": 3,
      },
    },
    {
      id: "frame-io",
      name: "Frame.io",
      shortName: "Frame.io",
      categoryId: "webtoon-review",
      roleBadge: { ko: "영상·프레임 정밀 검수 표준", en: "Frame-Accurate Media Review" },
      summary: {
        ko: "영상·애니매틱 프레임 단위 주석, 버전 스택, 대용량 업로드 파이프라인의 업계 표준 플랫폼입니다.",
        en: "Industry-standard frame-accurate video and animatic proofing with version stacks and fast ingest.",
      },
      strengths: {
        ko: "타임코드 주석·그리기 마크업·버전 비교와 고속 대용량 파일 전달 안정성이 매우 높습니다.",
        en: "Unmatched timecode annotations, markup tools, version stacking and high-speed media delivery.",
      },
      limits: {
        ko: "세로 스크롤 웹툰 연속 컷 뷰어와 한국 웹툰 분업 레이어 권한 모델은 기본 지원하지 않습니다.",
        en: "Tailored to video timelines rather than tall vertical webtoon strips or layer RBAC.",
      },
      bestPairing: {
        ko: "모션 웹툰·PV·트레일러 영상 검수에 특화 사용",
        en: "Motion webtoon, trailer and animatic review cycles",
      },
      pricing: { ko: "Creative Cloud 포함 또는 좌석 구독", en: "Adobe CC / per-seat plan" },
      platform: { ko: "웹 · iOS · NLE 플러그인", en: "Web · iOS · NLE plugins" },
      officialUrl: "https://frame.io",
      scores: {
        "vertical-pin-review": 3, "crdt-realtime": 2, "version-compare": 5, "rbac-division": 4,
        "schedule-tracking": 3, "offline-local-authority": 1, "large-file-handoff": 5, "team-onboarding-cost": 3,
      },
    },
    {
      id: "notion-plotr",
      name: "Notion / Plotr",
      shortName: "Notion/Plotr",
      categoryId: "pipeline-pm",
      roleBadge: { ko: "설정집·일정·대본 위키", en: "Lorebook, Script & Schedule" },
      summary: {
        ko: "회차 일정표, 캐릭터 설정 위키, 에피소드 대본을 유연한 데이터베이스로 묶는 문서 협업 조합입니다.",
        en: "Flexible wiki and structured beat databases used for schedules, lorebooks and scripts.",
      },
      strengths: {
        ko: "글 작가·PD·어시스턴트 간 설정 공유와 회차 체크리스트 구성이 빠르고 진입 장벽이 낮습니다.",
        en: "Fast onboarding for writers, producers and assistants managing scripts and episode checklists.",
      },
      limits: {
        ko: "고해상도 원고 좌표 핀 검수, 어니언 스킨 버전 대조, 대용량 바이너리 파일 관리는 취약합니다.",
        en: "Lacks coordinate pin proofing, visual diff overlays and heavy binary asset versioning.",
      },
      bestPairing: {
        ko: "시놉시스·설정집·일정 허브로 쓰고 원고 검수는 Creco 또는 ToonStudio와 병행",
        en: "Series bible and schedule hub paired with visual review tools",
      },
      pricing: { ko: "무료 + 팀 좌석 구독", en: "Free + team seat plans" },
      platform: { ko: "웹 · 데스크톱 · 모바일", en: "Web · Desktop · Mobile" },
      officialUrl: "https://www.notion.so",
      scores: {
        "vertical-pin-review": 1, "crdt-realtime": 4, "version-compare": 1, "rbac-division": 3,
        "schedule-tracking": 5, "offline-local-authority": 2, "large-file-handoff": 2, "team-onboarding-cost": 5,
      },
    },
    {
      id: "shotgrid-kitsu",
      name: "ShotGrid / Kitsu",
      shortName: "ShotGrid/Kitsu",
      categoryId: "pipeline-pm",
      roleBadge: { ko: "대형 스튜디오 공정·샷 트래커", en: "Studio Production Tracker" },
      summary: {
        ko: "애니메이션·VFX 스튜디오에서 수백 개 샷과 부서별 승인 공정을 통제하는 전문 파이프라인 관리 도구입니다.",
        en: "Production tracking systems governing multi-department shot approvals in animation and VFX.",
      },
      strengths: {
        ko: "복잡한 다부서 승인 단계, 일정 의존성, 샷별 자산 링크와 대규모 스튜디오 감사 추적이 정교합니다.",
        en: "Deep multi-department review pipelines, asset dependencies and large-studio audit trails.",
      },
      limits: {
        ko: "초기 셋업과 관리 인력 부담이 커서 2~6인 웹툰 팀에는 과도한 복잡도로 작용하기 쉽습니다.",
        en: "High administration overhead for small 2–6 person webtoon teams.",
      },
      bestPairing: {
        ko: "30인 이상 다작 웹툰·애니 스튜디오의 전사 공정 관제 백본",
        en: "Enterprise pipeline backbone for 30+ seat multi-title studios",
      },
      pricing: { ko: "엔터프라이즈 좌석 구독 / Kitsu 오픈소스", en: "Enterprise seat / Kitsu OSS" },
      platform: { ko: "웹 · DCC 연동 플러그인", en: "Web · DCC integrations" },
      officialUrl: "https://www.autodesk.com/products/flow-production-tracking",
      scores: {
        "vertical-pin-review": 3, "crdt-realtime": 2, "version-compare": 4, "rbac-division": 5,
        "schedule-tracking": 5, "offline-local-authority": 1, "large-file-handoff": 4, "team-onboarding-cost": 2,
      },
    },
    {
      id: "google-drive",
      name: "Google Drive",
      shortName: "Google Drive",
      categoryId: "pipeline-pm",
      roleBadge: { ko: "범용 클라우드 파일 저장소", en: "General Cloud File Drive" },
      summary: {
        ko: "웹툰 팀이 PSD·CLIP·배경 파일을 폴더 단위로 주고받을 때 가장 흔히 쓰는 범용 클라우드 스토리지입니다.",
        en: "Ubiquitous cloud folder storage widely used by teams to swap PSD, CLIP and background archives.",
      },
      strengths: {
        ko: "별도 교육 없이 누구나 즉시 합류할 수 있고 대용량 아카이브 보관 비용이 저렴합니다.",
        en: "Zero onboarding friction and economical cloud storage for archive handoffs.",
      },
      limits: {
        ko: "동시 편집 충돌(사본 파일 난립), 웹툰 세로 컷 핀 리뷰, 레이어 단위 권한 분리가 불가능합니다.",
        en: "No conflict-free canvas merge, no vertical strip pin proofing and no layer-level permissions.",
      },
      bestPairing: {
        ko: "납품 완료 회차의 장기 백업 스토리지로 활용",
        en: "Cold archive and delivery backup alongside specialized studio tools",
      },
      pricing: { ko: "무료 15GB + 용량 구독", en: "Free 15GB + storage tiers" },
      platform: { ko: "웹 · 데스크톱 동기화 · 모바일", en: "Web · Desktop sync · Mobile" },
      officialUrl: "https://drive.google.com",
      scores: {
        "vertical-pin-review": 1, "crdt-realtime": 1, "version-compare": 1, "rbac-division": 2,
        "schedule-tracking": 1, "offline-local-authority": 3, "large-file-handoff": 5, "team-onboarding-cost": 5,
      },
    },
    {
      id: "toonstudio",
      name: "ToonStudio (자체 포지션)",
      nameEn: "ToonStudio (Self-Position)",
      shortName: "ToonStudio",
      categoryId: "self",
      isSelfPosition: true,
      roleBadge: { ko: "Yjs CRDT + OPFS + 분업 OS 통합", en: "Yjs CRDT + OPFS + Division OS" },
      summary: {
        ko: "드로잉 캔버스와 세로 핀 검수, 버전 비교, 레이어 역할 잠금(Division OS), Yjs CRDT + OPFS 로컬 원본 권위를 한 화면에 결합합니다.",
        en: "Combines live canvas editing, vertical pin review, version diff, role-based layer locks and Yjs CRDT + OPFS local authority.",
      },
      strengths: {
        ko: "파일 재업로드 없이 검수 핀에서 곧바로 수정으로 이어지며, 오프라인에서도 로컬 OPFS/SQLite 원본이 보존됩니다.",
        en: "Eliminates export-reupload review loops while preserving offline local drafts via OPFS/SQLite.",
      },
      limits: {
        ko: "수백 명 규모의 VFX 샷 스케줄러(ShotGrid)나 전문 영상 NLE 타임라인 리뷰(Frame.io) 전체를 대체하지는 않습니다.",
        en: "Does not replace enterprise VFX trackers (ShotGrid) or full video NLE pipelines (Frame.io).",
      },
      bestPairing: {
        ko: "1~10인 웹툰 제작팀의 작화·검수·분업 통합 워크벤치",
        en: "Unified drawing, review and division workbench for 1–10 person webtoon teams",
      },
      pricing: { ko: "게스트 즉시 체험 · 팀 협업 플랜", en: "Instant guest entry · team plans" },
      platform: { ko: "웹 브라우저 · PWA · 데스크톱 셸", en: "Web browser · PWA · Desktop shell" },
      officialUrl: "https://www.toonstudio.cloud",
      scores: {
        "vertical-pin-review": 5, "crdt-realtime": 4, "version-compare": 4, "rbac-division": 4,
        "schedule-tracking": 4, "offline-local-authority": 5, "large-file-handoff": 4, "team-onboarding-cost": 5,
      },
    },
  ],
  presets: [
    {
      id: "collab-core-four",
      label: { ko: "협업·검수 핵심 4종", en: "Core Collab & Review 4" },
      description: { ko: "Creco · Figma · Frame.io · ShotGrid/Kitsu", en: "Creco · Figma · Frame.io · ShotGrid/Kitsu" },
      serviceIds: ["creco", "figma", "frame-io", "shotgrid-kitsu"],
    },
    {
      id: "webtoon-team-stack",
      label: { ko: "국내 웹툰 팀 기존 조합", en: "Typical Webtoon Stack" },
      description: { ko: "Creco · Notion/Plotr · Google Drive", en: "Creco · Notion/Plotr · Google Drive" },
      serviceIds: ["creco", "notion-plotr", "google-drive"],
    },
    {
      id: "visual-review-vs-self",
      label: { ko: "실시간 캔버스 + 자체 비교", en: "Realtime + Optional Self" },
      description: { ko: "Figma · Frame.io · ToonStudio", en: "Figma · Frame.io · ToonStudio" },
      serviceIds: ["figma", "frame-io", "toonstudio"],
    },
    {
      id: "division-pipeline-vs-self",
      label: { ko: "공정·분업 관리 + 자체 비교", en: "Pipeline Control + Self" },
      description: { ko: "ShotGrid/Kitsu · Creco · ToonStudio", en: "ShotGrid/Kitsu · Creco · ToonStudio" },
      serviceIds: ["shotgrid-kitsu", "creco", "toonstudio"],
    },
  ],
  defaultPresetId: "collab-core-four",
  selfPositionHeading: {
    ko: "협업·리뷰 영역에서 ToonStudio의 현재 구현(Current)과 향후 목표(Target)",
    en: "ToonStudio Current vs Target Boundary in Collaboration",
  },
  selfPositionIntro: {
    ko: "파일을 내려받고 다시 올리는 분절된 검수 루프를 줄이기 위해 로컬 우선 CRDT와 분업 OS 계약을 먼저 구현했습니다.",
    en: "Built local-first CRDT syncing and division RBAC contracts first to cut repetitive export-and-reupload review loops.",
  },
  selfPositionPoints: [
    {
      id: "collab-current-crdt",
      maturity: "current",
      title: { ko: "Yjs CRDT 바이너리 동기화 & 오프라인 복구 볼트", en: "Yjs CRDT Binary Sync & Offline Recovery Vault" },
      detail: {
        ko: "브라우저 OPFS와 SQLite WASM을 로컬 원본으로 유지하며 재접속 시 Yjs 증분 상태를 안전하게 병합합니다.",
        en: "Preserves local authority in OPFS and SQLite WASM and merges Yjs binary deltas safely upon reconnect.",
      },
    },
    {
      id: "collab-current-review",
      maturity: "current",
      title: { ko: "핀 검수 · 버전 비교 뷰어 · 분업 레이어 RBAC", en: "Pinned Review, Version Diff & Layer Authority RBAC" },
      detail: {
        ko: "좌표 핀 리뷰와 수정 전·후 비교 뷰어, 선화/채색/배경 역할별 레이어 권한 잠금(Division OS)을 제공합니다.",
        en: "Provides spatial pin reviews, revision comparison views and role-scoped layer locks via Division OS.",
      },
    },
    {
      id: "collab-target-scale",
      maturity: "target",
      title: { ko: "10인 이상 대규모 동시 드로잉 실측 지연 검증", en: "Measured Latency Benchmarks for 10+ Concurrent Editors" },
      detail: {
        ko: "고빈도 필압 스트로크가 몰리는 10인+ 동시 접속 구간의 서버 릴레이 p95 지연 실측과 부하 자동 완화를 고도화합니다.",
        en: "Gathering real-world p95 relay latency telemetry and backpressure tuning for 10+ concurrent stylus sessions.",
      },
    },
    {
      id: "collab-target-pd",
      maturity: "target",
      title: { ko: "외부 출판사 PD 다회차 일괄 승인 워크플로 확장", en: "Multi-Episode Publisher PD Sign-Off Workflows" },
      detail: {
        ko: "다작 연재 스튜디오의 회차별 납품 승인·권리 영수증 서명 파이프라인을 외부 링크 흐름으로 확대할 계획입니다.",
        en: "Extending external review links into structured multi-episode publisher sign-off and rights attestation.",
      },
    },
  ],
  insightsHeading: {
    ko: "협업 서비스 비교에서 도출한 내재화 인사이트",
    en: "Internalization Insights From Collaboration Peers",
  },
  insights: [
    {
      id: "insight-pin-diff",
      sourceService: "Creco · Frame.io",
      title: { ko: "세로 컷 핀 리뷰와 버전 비교를 편집기 바로 옆에 통합", en: "Unifying Spatial Pin Review & Revision Diff Next to the Canvas" },
      takeaway: {
        ko: "검수 핀과 수정 전·후 비교 뷰어를 별도 SaaS가 아닌 스튜디오 내부 모듈로 구현해 재업로드 지연을 없앴습니다.",
        en: "Embedded spatial pin reviews and side-by-side revision diff directly in the workspace to remove upload round-trips.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/pin-review-viewer/pin-review-version-compare-engine.ts",
        "apps/web/src/domains/creator/StudioRevisionCompareView.tsx",
      ],
    },
    {
      id: "insight-crdt-vault",
      sourceService: "Figma",
      title: { ko: "멀티플레이어 즉시성에 OPFS 오프라인 복구 볼트 결합", en: "Pairing Multiplayer Sync With an OPFS Recovery Vault" },
      takeaway: {
        ko: "브라우저 실시간 동기화(Yjs)에 로컬 복구 볼트를 얹어 네트워크 단절이나 탭 종료 시에도 작업 유실을 막습니다.",
        en: "Combined Yjs CRDT documents with a local recovery vault so abrupt disconnects never drop unsaved strokes.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/live/studio-crdt-document.ts",
        "apps/web/src/domains/creator/live/studio-crdt-recovery-vault.ts",
      ],
    },
    {
      id: "insight-division-rbac",
      sourceService: "ShotGrid / Kitsu",
      title: { ko: "웹툰 공정에 맞춘 경량 분업 OS와 레이어 권한 잠금", en: "Lightweight Division OS & Layer Authority Locks" },
      takeaway: {
        ko: "무거운 VFX 설정 대신 웹툰 핵심 공정(선화·밑색·배경·식자)에 즉시 매핑되는 역할별 레이어 권한 엔진을 설계했습니다.",
        en: "Distilled studio pipeline controls into webtoon-ready layer RBAC locks without enterprise setup overhead.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/production-hub/division-os/StudioDivisionOsHub.tsx",
        "apps/web/src/domains/creator/production-hub/division-os/layer-authority-rbac.ts",
      ],
    },
  ],
};
