/**
 * 6대 축 경쟁사 UI·UX 디자인 비교 및 시각 검수·조명·리듬·Calm UX 7대 구현 데이터 정본.
 *
 * - 현재 구현(Current), 점진 확장(Partial), 향후 목표(Target)를 실제 저장소 파일과 구분해 기록한다.
 * - 영문 로케일에는 한글이 단 1자도 포함되지 않으며, 한국어는 번역투 없이 창작자 관점으로 작성한다.
 */

export type UiUxLocale = "ko" | "en";

export interface UiUxBilingualText {
  readonly ko: string;
  readonly en: string;
}

export type UiUxSpectrumDomain = "draw" | "3d" | "character" | "market" | "collab";

export type UiUxComparisonTabId = "six-axis" | "seven-capabilities";

export type UiUxStatus = "current" | "partial" | "target";

export type UiUxAxisId =
  | "canvas-purity-chrome"
  | "zero-install-unified-pipeline"
  | "episode-lighting-bom"
  | "crdt-collab-sourcing-plaza"
  | "visual-qa-curtain-autofix"
  | "subway-radar-buffer-receipt";

export type UiUxCapabilityId =
  | "pixel-sobel-dual-diff"
  | "four-axis-qa-trial-receipt"
  | "reader-rhythm-heartbeat"
  | "lighting-dna-lookbook"
  | "context-strip-jewel-wheel"
  | "three-d-ink-reprojection"
  | "subway-radar-plaza-warp";

export interface UiUxAxisRow {
  readonly id: UiUxAxisId;
  readonly order: number;
  readonly pigmentDomain: UiUxSpectrumDomain;
  readonly status: UiUxStatus;
  readonly axisLabel: UiUxBilingualText;
  readonly peerTools: UiUxBilingualText;
  readonly toonstudioHeadline: UiUxBilingualText;
  readonly toonstudioDetail: UiUxBilingualText;
  readonly peerPatternHeadline: UiUxBilingualText;
  readonly peerPatternDetail: UiUxBilingualText;
  readonly candidPeerStrength: UiUxBilingualText;
  readonly boundaryNote: UiUxBilingualText;
  readonly verifiedEvidencePaths: readonly string[];
}

export interface UiUxCapabilityCard {
  readonly id: UiUxCapabilityId;
  readonly order: number;
  readonly pigmentDomain: UiUxSpectrumDomain;
  readonly status: UiUxStatus;
  readonly categoryBadge: UiUxBilingualText;
  readonly title: UiUxBilingualText;
  readonly summary: UiUxBilingualText;
  readonly currentScope: UiUxBilingualText;
  readonly targetScope: UiUxBilingualText;
  readonly moduleRef: string;
  readonly routeHref: string;
  readonly ctaLabel: UiUxBilingualText;
  readonly verifiedEvidencePaths: readonly string[];
}

export function pickUiUxText(text: UiUxBilingualText, locale: UiUxLocale): string {
  return locale === "en" ? text.en : text.ko;
}

export const UI_UX_STATUS_LABELS: Readonly<Record<UiUxStatus, UiUxBilingualText>> = {
  current: { ko: "현재 구현", en: "Current" },
  partial: { ko: "구현 · 확장 중", en: "Current + Expanding" },
  target: { ko: "향후 목표", en: "Target" },
};

export const UI_UX_SIX_AXIS_ROWS: readonly UiUxAxisRow[] = [
  {
    id: "canvas-purity-chrome",
    order: 1,
    pigmentDomain: "draw",
    status: "current",
    axisLabel: {
      ko: "캔버스 점유율 · 정갈한 크롬",
      en: "Canvas Purity & Calm Chrome",
    },
    peerTools: {
      ko: "Clip Studio Paint · Blender",
      en: "Clip Studio Paint · Blender",
    },
    toonstudioHeadline: {
      ko: "82% 이상 순수 캔버스 · 단일 44px 맥락 바 · 5~9개 핵심 컨트롤",
      en: ">=82% Pure Canvas · Single 44px Context Bar · 5–9 Core Controls",
    },
    toonstudioDetail: {
      ko: "초기 진입 화면에서 44px 단일 맥락 바와 5~9개 핵심 조작만 열어 시선을 그림판에 남깁니다. 보조 팔레트는 필요할 때만 1클릭으로 펼쳐 화면 가림을 막습니다.",
      en: "Keeps >=82% of the viewport pure canvas via one 44px context bar and 5–9 core controls, folding secondary panels into 1-click disclosures.",
    },
    peerPatternHeadline: {
      ko: "좌우 다단 도크 상시 배치 · 화면 30~35% 패널 점유",
      en: "Always-Open Side Docks · 30–35% Panel Clutter",
    },
    peerPatternDetail: {
      ko: "전문 기능을 한꺼번에 띄워 숙련자에겐 빠르지만, 노트북·태블릿에서 패널이 작업 영역의 30~35%를 차지해 첫 화면 피로가 큽니다.",
      en: "Keeps deep expert toolbars pinned around the canvas, consuming 30–35% of screen area and raising visual noise on smaller displays.",
    },
    candidPeerStrength: {
      ko: "CSP와 Blender의 다중 모니터 도크 레이아웃, 수십 년간 다듬은 전문 단축키 커스터마이징은 하이엔드 데스크톱에서 여전히 앞섭니다.",
      en: "CSP and Blender still excel at multi-monitor workspace layouts and decade-deep pro shortcut customization.",
    },
    boundaryNote: {
      ko: "현재 구현: 44px 맥락 독·명료한 그리기 바·44px 터치 타깃 적용 · 향후 목표: 사용자 작업패턴 기반 자동 레이아웃 저장",
      en: "Current: 44px context dock, clarity bar and >=44px hit targets live · Target: cloud-synced custom dock profiles",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/creator/studio-cuttoon-editor/StudioContextMiniDock.tsx",
      "apps/web/src/domains/creator/studio-cuttoon-editor/StudioDrawingClarityBar.tsx",
    ],
  },
  {
    id: "zero-install-unified-pipeline",
    order: 2,
    pigmentDomain: "3d",
    status: "current",
    axisLabel: {
      ko: "무설치 실행 · 로컬 DB · 공정 통합",
      en: "Zero-Install, Local DB & Unified Pipeline",
    },
    peerTools: {
      ko: "Procreate · ibisPaint",
      en: "Procreate · ibisPaint",
    },
    toonstudioHeadline: {
      ko: "무설치 브라우저 · OPFS/SQLite 로컬 정본 · 2D/3D/VRM/CSV 통합",
      en: "Zero-Install Browser · OPFS/SQLite Authority · Unified 2D/3D/VRM/CSV",
    },
    toonstudioDetail: {
      ko: "설치나 결제 등록 없이 브라우저 탭 하나로 바로 시작하고, SQLite WASM + OPFS에 작업 히스토리를 보관하며 2D·3D 배경·VRM 포즈·대사표 CSV를 한곳에서 왕복합니다.",
      en: "Launches instantly in any modern browser, stores history locally in OPFS + SQLite WASM, and unifies 2D ink, 3D sets, VRM rigs, and dialogue CSV in one pipeline.",
    },
    peerPatternHeadline: {
      ko: "OS 네이티브 단독 앱 · 3D/대사/협업 공정 분절",
      en: "Isolated Native Mobile Silos",
    },
    peerPatternDetail: {
      ko: "아이패드·모바일 단일 기기 필기감은 탁월하나, 3D 배경 배치·VRM 캐릭터 포즈·다국어 대사표·PC 팀 검수를 연결하려면 매번 파일을 내보내 앱을 옮겨야 합니다.",
      en: "Offers crisp native mobile pen feel, yet isolates 3D staging, VRM posing, dialogue CSVs, and PC team handoffs across separate apps.",
    },
    candidPeerStrength: {
      ko: "Procreate의 iPadOS PencilKit 120Hz 저지연 손맛과 ibisPaint의 가벼운 스마트폰 실행 속도는 웹 브라우저보다 네이티브가 유리합니다.",
      en: "Procreate's PencilKit 120Hz responsiveness and ibisPaint's lightweight mobile runtime still beat browser pointer latency.",
    },
    boundaryNote: {
      ko: "현재 구현: 브라우저 OPFS WAL 히스토리·CSV 왕복·VRM/GLB 스튜디오 통합 · 향후 목표: ToonBridge를 통한 네이티브 펜 드라이버 직결 확대",
      en: "Current: OPFS WAL history, CSV exchange and 2D/3D/VRM workspace live · Target: wider native stylus bridge via ToonBridge",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/creator/runtime-resilience/sqlite-opfs-wal-scrubber.ts",
      "apps/web/src/domains/creator/toolchain/studio-dialogue-csv-exchange.ts",
    ],
  },
  {
    id: "episode-lighting-bom",
    order: 3,
    pigmentDomain: "character",
    status: "current",
    axisLabel: {
      ko: "60컷 조명 DNA · 대사표 · Rights BOM",
      en: "60-Cut Lighting DNA, CSV & Rights BOM",
    },
    peerTools: {
      ko: "Canva · 미리캔버스 · 망고보드",
      en: "Canva · MiriCanvas · MangoBoard",
    },
    toonstudioHeadline: {
      ko: "60컷 회차 조명 DNA 룩북 · 대사표 CSV 왕복 · Rights BOM 출고 게이트",
      en: "60-Cut Lighting DNA Lookbook · Dialogue CSV Roundtrip · Rights BOM Gate",
    },
    toonstudioDetail: {
      ko: "1화 60컷 전체의 낮/노을/야간 조명 DNA와 MToon 램프를 일관되게 맞춘 뒤, 8개 언어 대사표 CSV를 왕복하고 비상업 소재를 출고 전에 자동 차단합니다.",
      en: "Syncs sun/rim Lighting DNA and MToon shading across 60-cut episodes, roundtrips 8-locale dialogue CSVs, and blocks non-commercial assets pre-export via Rights BOM.",
    },
    peerPatternHeadline: {
      ko: "단일 포스터·카드뉴스 중심 템플릿 조립기",
      en: "Single-Poster & Card-Deck Templates",
    },
    peerPatternDetail: {
      ko: "단발성 배너·발표자료·SNS 카드 제작에는 매우 빠르지만, 세로 60컷 연재 조명 연속성, 다국어 말풍선 CSV 왕복, 3D 씬 라이트 연동은 지원 대상 밖입니다.",
      en: "Built for fast standalone posters and slide decks, leaving 60-cut vertical lighting continuity, dialogue CSV roundtrips, and 3D light rigs unsupported.",
    },
    candidPeerStrength: {
      ko: "Canva·미리캔버스·망고보드의 방대한 한국형 마케팅 템플릿·글꼴·상업 클립아트 생태계는 낱장 홍보물 제작에서 강점이 뚜렷합니다.",
      en: "Canva, MiriCanvas, and MangoBoard lead handily in ready-made marketing templates, Korean typography packs, and one-page promo graphics.",
    },
    boundaryNote: {
      ko: "현재 구현: 조명 DNA 추출기·8언어 간판/대사 검증·Rights BOM 게이트 동작 · 향후 목표: 60컷 일괄 WebGPU LUT 실시간 미리보기",
      en: "Current: Lighting DNA extractor, 8-locale CSV/signage sync and Rights BOM live · Target: full 60-cut batch WebGPU LUT live preview",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/creator/studio-3d-modeling-npr-pipeline/lighting-dna-and-locale-signage-sync.ts",
      "apps/web/src/domains/creator/studio-asset-rights-manifest.ts",
    ],
  },
  {
    id: "crdt-collab-sourcing-plaza",
    order: 4,
    pigmentDomain: "collab",
    status: "partial",
    axisLabel: {
      ko: "CRDT 실시간 협업 · 컷 핀 · 구인 광장",
      en: "Yjs CRDT Collab · Cut Pins · Recruiting Plaza",
    },
    peerTools: {
      ko: "Figma · Miro · FigJam",
      en: "Figma · Miro · FigJam",
    },
    toonstudioHeadline: {
      ko: "Yjs/CRDT 실시간 협업 · 컷 좌표 핀 리뷰 · 6분야 구인 광장",
      en: "Yjs/CRDT Live Collab · Cut Pin Review · 6-Field Recruiting Plaza",
    },
    toonstudioDetail: {
      ko: "오프라인과 실시간 편집을 Yjs CRDT로 충돌 없이 합치고, 원고 컷 좌표에 리뷰 핀을 꽂습니다. 구인 광장은 6개 분야 칸으로 나뉘어 모집을 올리고 내 상태를 알리며, 지원자를 모집 자리에 넣습니다.",
      en: "Merges offline and live edits via Yjs CRDT and pins reviews to exact cut coordinates. The recruiting plaza is split into 6 field areas where you post openings, share your availability, and place people into open spots.",
    },
    peerPatternHeadline: {
      ko: "범용 벡터 캔버스 · 브레인스토밍 화이트보드",
      en: "General Vector Design & Diagram Whiteboards",
    },
    peerPatternDetail: {
      ko: "UI 설계와 아이디어 회의용 무한 보드로는 최강이지만, 웹툰 래스터 작화·컷 단위 어시 배분·분야별 구인·3컷 트라이얼 계약과는 연결되지 않습니다.",
      en: "Great for UI vector design and workshop whiteboarding, without native webtoon raster ink, cut-slice task handoffs, or field-based recruiting.",
    },
    candidPeerStrength: {
      ko: "Figma의 대규모 멀티플레이어 벡터 동시 편집 안정성과 Miro·FigJam의 범용 팀 회의 템플릿·플러그인 수는 업계 표준입니다.",
      en: "Figma's large-team multiplayer smoothness and Miro/FigJam's general workshop templates and plugins remain the cross-industry benchmark.",
    },
    boundaryNote: {
      ko: "현재 구현: Yjs CRDT 원장·구인 광장(서버의 모집·내 상태·대화, 6분야 칸)·지시서 번역 동작. 다른 사람의 걷는 위치는 서버 계약에 없어 분야 칸의 자리로만 보이고 근접 음성·화면 공유는 없음 · 향후 목표: 걷는 위치 공유·LiveKit 근접 음성",
      en: "Current: Yjs CRDT store, recruiting plaza (server openings, availability and chat across 6 field areas) and work-order translation. Other people's walking position isn't in the server contract, so they appear only at their field spot; there is no proximity voice or screen share · Target: shared walking position and LiveKit proximity voice",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/collaboration/hiring/plaza/use-plaza-data.ts",
      "apps/web/src/domains/collaboration/hiring/plaza/plaza-liveness.ts",
      "apps/web/src/domains/collaboration/hiring/plaza-global-sourcing-bridge.ts",
    ],
  },
  {
    id: "visual-qa-curtain-autofix",
    order: 5,
    pigmentDomain: "draw",
    status: "partial",
    axisLabel: {
      ko: "이중 Diff 히트맵 · AI 핀 · 1탭 자동 수정",
      en: "Dual ΔE + Sobel Diff · AI Pins · 1-Tap Fix",
    },
    peerTools: {
      ko: "Frame.io · SyncSketch",
      en: "Frame.io · SyncSketch",
    },
    toonstudioHeadline: {
      ko: "Pixel ΔE + Sobel 구조 히트맵 · 4축 AI 검수 핀 · 1탭 자동 수정 · 4모드 커튼",
      en: "Dual Pixel ΔE + Sobel Heatmap · 4-Axis AI Pins · 1-Tap Fix · 4-Mode Curtain",
    },
    toonstudioDetail: {
      ko: "좌우 스플릿 커튼·양파껍질 겹침·4축 AI 검수 핀·노선도 4모드로 수정 전후를 대조하고, 색차(ΔE)와 3×3 Sobel 윤곽 변화 및 안전선 위반을 1탭 보정으로 잇습니다.",
      en: "Combines 4-mode Split Curtain, Onion Skin, Auto QA Pins, and Journey Map with Pixel ΔE + 3x3 Sobel structural diffs and 1-tap margin/lighting fixes.",
    },
    peerPatternHeadline: {
      ko: "영상 프레임 위 수동 빨간펜 리뷰 · 타임코드 메모",
      en: "Manual Red-Pen Frame Draw-Over Review",
    },
    peerPatternDetail: {
      ko: "영상 타임라인에서 감독이 직접 빨간펜으로 지시하기엔 편리하지만, 색차·윤곽 구조 자동 히트맵이나 말풍선 800px 안전선·권리 게이트 자동 보정은 직접 해야 합니다.",
      en: "Effective for director red-pen draw-overs along video frames, without automated ΔE/Sobel heatmaps, 800px balloon safety checks, or 1-tap auto fix.",
    },
    candidPeerStrength: {
      ko: "Frame.io의 Camera-to-Cloud 영상 리뷰 파이프라인과 SyncSketch의 3D 애니메이션 프레임별 그리스펜슬 리뷰 경험은 영상 분야에서 검증됐습니다.",
      en: "Frame.io's Camera-to-Cloud ingest and SyncSketch's frame-by-frame animation review ergonomics are mature standards for film and VFX teams.",
    },
    boundaryNote: {
      ko: "현재 구현: 4모드 커튼·4축 핀·10대 Verify AI 프리플라이트 게이트 · 확장: 툴체인 시각 검수/조명/리듬 탭 ΔE+Sobel 1탭 수정 연동",
      en: "Current: 4-mode curtain, 4-axis QA pins and Verify AI gates live · Expanding: ΔE+Sobel 1-tap auto-fix in toolchain workbench",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/legal/technology/benchmarks/AtelierBeforeAfterSplitCurtain.tsx",
      "apps/web/src/domains/creator/bg3d/studio-bg3d-shot-continuity-linked-ink.ts",
    ],
  },
  {
    id: "subway-radar-buffer-receipt",
    order: 6,
    pigmentDomain: "market",
    status: "partial",
    axisLabel: {
      ko: "60컷 노선 레이더 · 14일 버퍼 · SHA-256 영수증",
      en: "60-Cut Radar × Plaza · 14-Day Buffer · SHA-256",
    },
    peerTools: {
      ko: "ShotGrid · ZEP · 크몽",
      en: "ShotGrid · ZEP · Kmong",
    },
    toonstudioHeadline: {
      ko: "60컷 6역 지하철 레이더×광장 워프 · 14일 마감 버퍼 · SHA-256 3컷 트라이얼 영수증",
      en: "60-Cut 6-Station Radar × Plaza Warp · 14-Day Buffer · SHA-256 3-Cut Receipts",
    },
    toonstudioDetail: {
      ko: "기획·3D·선화·광장·식자·납품 6역 노선도에서 병목 구간을 누르면 구인 광장의 해당 분야 칸으로 이어지고, 14일 마감 버퍼 계산과 SHA-256 3컷 트라이얼 검수 영수증을 함께 다룹니다.",
      en: "Maps 6 production stations directly to the matching recruiting plaza field areas, tracks 14-day deadline buffers, and seals 3-cut assistant trials with SHA-256 receipts.",
    },
    peerPatternHeadline: {
      ko: "PM(ShotGrid) · 가상공간(ZEP) · 외주마켓(크몽) 3개 서비스 분리",
      en: "Disconnected PM, 2D Metaverse & Freelance Marketplaces",
    },
    peerPatternDetail: {
      ko: "일정표, 팀 공간, 프리랜서 의뢰·정산이 각각 다른 서비스에 흩어져 있어 60컷 중 밀린 공정을 보며 곧바로 어시를 연결하고 컷 단위 해시 검수를 남기기 어렵습니다.",
      en: "Splits shot tracking, virtual lounges, and freelancer hiring across three separate platforms with no unified cut-level bottleneck warp or SHA-256 trial ledger.",
    },
    candidPeerStrength: {
      ko: "ShotGrid의 대형 애니메이션 샷 DB, ZEP의 대규모 동시접속 행사장, 크몽의 국내 결제·세금계산서 에스크로 정산 인프라는 각 영역에서 강력합니다.",
      en: "ShotGrid's enterprise VFX tracking, ZEP's large event concurrency, and Kmong's live domestic payment/tax escrow remain established leaders.",
    },
    boundaryNote: {
      ko: "현재 구현: 이중 지하철 타임라인·분업 버퍼 모델·SHA-256 영수증 생성 · 향후 목표: 실시간 에스크로 PG 정산",
      en: "Current: dual subway timeline, crew buffer model and SHA-256 receipts live · Target: live PG escrow payouts",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/creator/planning/studio-dual-subway-timeline.ts",
      "apps/web/src/domains/collaboration/collaboration-crew-division-planner-model.ts",
      "apps/web/src/domains/creator/creator-commerce/trial-stamp-license-summary.ts",
    ],
  },
];

export const UI_UX_SEVEN_CAPABILITIES: readonly UiUxCapabilityCard[] = [
  {
    id: "pixel-sobel-dual-diff",
    order: 1,
    pigmentDomain: "draw",
    status: "partial",
    categoryBadge: {
      ko: "시각 검수 · 이중 Diff",
      en: "Visual QA · Dual Diff",
    },
    title: {
      ko: "Pixel ΔE + 3×3 Sobel 이중 구조 히트맵 및 1탭 자동 수정",
      en: "Pixel ΔE + 3x3 Sobel Edge Dual Diff Heatmap & 1-Tap Auto Fix",
    },
    summary: {
      ko: "색상 차이(ΔE)와 3×3 Sobel 윤곽선 구조 변화를 겹쳐 보고, 컷 경계 이탈이나 명암 어긋남을 1탭 보정으로 연결합니다.",
      en: "Overlays perceptual color ΔE and 3x3 Sobel structural edge diffs side by side, linking detected regressions to 1-tap remediation.",
    },
    currentScope: {
      ko: "현재: 4모드 스플릿 커튼·Verify AI 10대 게이트 및 툴체인 시각 검수/조명/리듬 탭 연동 구조",
      en: "Current: 4-mode Split Curtain, 10 Verify AI preflight gates & toolchain QA/Lighting/Rhythm tab wiring",
    },
    targetScope: {
      ko: "목표: 전 회차 GPU 배치 ΔE/Sobel 히트맵(studio-visual-qa-diff-engine.ts) 일괄 자동 보정",
      en: "Target: Full-episode GPU batch ΔE/Sobel heatmap (studio-visual-qa-diff-engine.ts) auto-fix",
    },
    moduleRef: "studio-visual-qa-diff-engine.ts",
    routeHref: "/studio/toolchain?tab=visual-qa-lighting-rhythm",
    ctaLabel: {
      ko: "시각 검수 · 조명 · 리듬 탭 열기",
      en: "Open QA, Lighting & Rhythm Tab",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/legal/technology/benchmarks/AtelierBeforeAfterSplitCurtain.tsx",
      "apps/web/src/domains/creator/bg3d/studio-bg3d-shot-continuity-linked-ink.ts",
    ],
  },
  {
    id: "four-axis-qa-trial-receipt",
    order: 2,
    pigmentDomain: "collab",
    status: "current",
    categoryBadge: {
      ko: "AI 검수 핀 · 해시 영수증",
      en: "AI QA Pins · SHA-256 Receipt",
    },
    title: {
      ko: "4축 AI 컷 검수 핀 & SHA-256 3컷 트라이얼 영수증 대조",
      en: "4-Axis AI Cut QA Pins & SHA-256 Trial Receipt Diff",
    },
    summary: {
      ko: "3D→선화 정합, 조명·색감, 800px 식자 안전선, Rights BOM 4개 축에 검수 핀을 찍고 3컷 트라이얼 검수 이력을 SHA-256 영수증으로 남깁니다.",
      en: "Pins 3D-to-ink alignment, lighting tone, 800px lettering margins, and Rights BOM checks onto each cut while sealing 3-cut trial handoffs with SHA-256 receipts.",
    },
    currentScope: {
      ko: "현재: 4축 자동 검수 핀 인스펙터, SHA-256 트라이얼 체크리스트·무손실 치환 영수증 동작",
      en: "Current: 4-axis QA pin inspector, SHA-256 3-cut trial checklist and lossless swap receipts live",
    },
    targetScope: {
      ko: "목표: 외부 PG 에스크로 마일스톤 자동 정산 트리거 연결",
      en: "Target: Live domestic/global PG escrow milestone payout triggers",
    },
    moduleRef: "AtelierBeforeAfterSplitCurtain.tsx · trial-stamp-license-summary.ts",
    routeHref: "/about/technology/benchmarks",
    ctaLabel: {
      ko: "기술 벤치마크 인스펙터 보기",
      en: "Inspect Benchmark QA Pins",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/legal/technology/benchmarks/AtelierBeforeAfterSplitCurtain.tsx",
      "apps/web/src/domains/creator/creator-commerce/trial-stamp-license-summary.ts",
    ],
  },
  {
    id: "reader-rhythm-heartbeat",
    order: 3,
    pigmentDomain: "character",
    status: "current",
    categoryBadge: {
      ko: "390×844 독자 리듬",
      en: "390x844 Reader Pacing",
    },
    title: {
      ko: "독자 리듬 390×844 하트비트 & 모바일 프리뷰 런처",
      en: "Reader Rhythm 390x844 Heartbeat & Preview Launcher",
    },
    summary: {
      ko: "모바일 390×844px 화면을 기준으로 컷 간 여백 과소·늘어지는 빈 공간·1화면 동시 노출 컷 수를 점수화해 호흡을 점검합니다.",
      en: "Scores vertical scroll pacing on a 390x844px mobile viewport across tight gutters, dragging voids, and single-screen cut density.",
    },
    currentScope: {
      ko: "현재: 390×844 세로 스크롤 컷 리듬 엔진 및 모바일 프리뷰 시뮬레이터(Galaxy S25 프로파일) 구현",
      en: "Current: 390x844 scroll rhythm analyzer and mobile reader preview simulator live",
    },
    targetScope: {
      ko: "목표: 캔버스 상단 1클릭 상시 하트비트 오버레이 런처 통합",
      en: "Target: Always-on 1-click canvas heartbeat overlay launcher",
    },
    moduleRef: "studio-mobile-scroll-cut-rhythm.ts · mobile-reader-sim-engine.ts",
    routeHref: "/studio",
    ctaLabel: {
      ko: "스튜디오 프리뷰로 이동",
      en: "Open Studio Workspace",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/creator/reader-preview/studio-mobile-scroll-cut-rhythm.ts",
      "apps/web/src/domains/creator/mobile-reader-preview-sim/mobile-reader-sim-engine.ts",
    ],
  },
  {
    id: "lighting-dna-lookbook",
    order: 4,
    pigmentDomain: "3d",
    status: "partial",
    categoryBadge: {
      ko: "비파괴 60컷 조명 DNA",
      en: "Non-Destructive Lighting DNA",
    },
    title: {
      ko: "비파괴 60컷 WebGPU 조명 DNA 룩북 & 5계절 스킨 동기화",
      en: "Non-Destructive 60-Cut WebGPU Lighting DNA Lookbook",
    },
    summary: {
      ko: "2D 컷의 명부·암부 RGB에서 주광 방위각·색온도·MToon 셀 램프·5계절 스킨을 추출해 여러 컷에 비파괴로 맞춥니다.",
      en: "Extracts sun azimuth, Kelvin tone, MToon cel ramps, and 5-season skins from 2D light/shadow samples without overwriting raw artwork.",
    },
    currentScope: {
      ko: "현재: 조명 DNA 추출 엔진, MToon 램프 보정 및 8개 언어 간판 UV 검증 구현",
      en: "Current: Lighting DNA extractor, MToon ramp sync and 8-locale signage UV validation live",
    },
    targetScope: {
      ko: "목표: 60컷 전체를 한눈에 비교·전파하는 WebGPU 실시간 룩북",
      en: "Target: Full 60-cut batch WebGPU live lighting lookbook",
    },
    moduleRef: "lighting-dna-and-locale-signage-sync.ts",
    routeHref: "/studio/toolchain?tab=visual-qa-lighting-rhythm",
    ctaLabel: {
      ko: "조명 DNA · 룩북 탭 열기",
      en: "Open Lighting DNA Tab",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/creator/studio-3d-modeling-npr-pipeline/lighting-dna-and-locale-signage-sync.ts",
      "apps/web/src/domains/creator/studio-3d-modeling-npr-pipeline/smart-lod-physics-and-lighting-sync.ts",
    ],
  },
  {
    id: "context-strip-jewel-wheel",
    order: 5,
    pigmentDomain: "draw",
    status: "current",
    categoryBadge: {
      ko: "44px 맥락 바 · 8슬롯 퀵휠",
      en: "44px Strip · 8-Slot Wheel",
    },
    title: {
      ko: "의도 인식 맥락 스트립 & 8슬롯 주얼 퀵 휠 + 컬러 일러스트 아이콘",
      en: "Intent-Aware Context Strip & 8-Slot Jewel Quick Wheel + Colorful Illustrated Icons",
    },
    summary: {
      ko: "작업 단계에 맞는 도구만 44px 맥락 바에 띄우고, Q키·우클릭 8슬롯 주얼 방사형 휠과 44종 컬러 일러스트 스프라이트를 제공합니다.",
      en: "Surfaces phase-relevant tools on a 44px context dock, paired with an 8-slot radial Jewel Quick Wheel and 44 illustrated WebP tool sprites.",
    },
    currentScope: {
      ko: "현재: 44px 플로팅 맥락 독, 8슬롯 방사형 주얼 퀵 휠, 44종 투명 WebP 컬러 스프라이트 카탈로그 가동",
      en: "Current: 44px floating context dock, 8-slot radial Jewel wheel and 44 WebP illustrated icons live",
    },
    targetScope: {
      ko: "목표: 단축키·휠 슬롯 프리셋의 계정 간 클라우드 동기화",
      en: "Target: Cross-device cloud sync for custom wheel presets",
    },
    moduleRef: "StudioContextMiniDock.tsx · StudioRadialQuickWheel.tsx",
    routeHref: "/studio",
    ctaLabel: {
      ko: "스튜디오 캔버스에서 열기",
      en: "Launch Studio Canvas",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/creator/studio-cuttoon-editor/StudioContextMiniDock.tsx",
      "apps/web/src/domains/creator/studio-cuttoon-editor/StudioRadialQuickWheel.tsx",
      "apps/web/src/domains/creator/canvas-chrome/studio-vibrant-sprite-catalog.ts",
    ],
  },
  {
    id: "three-d-ink-reprojection",
    order: 6,
    pigmentDomain: "3d",
    status: "current",
    categoryBadge: {
      ko: "3D → 선화 실시간 재투영",
      en: "3D->Ink Reprojection",
    },
    title: {
      ko: "3D→선화 라이브 앵커 재투영(Linked Ink) & 가필 레이어 보호",
      en: "3D->Ink Live Anchor Reprojection",
    },
    summary: {
      ko: "카메라 각도를 고쳐도 3D 정점과 2D 잉크 제어점 오차(E_reproj)와 은선 누출을 계산하고 작가의 수동 가필 레이어를 분리 보존합니다.",
      en: "Tracks 3D-to-2D ink reprojection error and hidden-line occlusion when cameras move while keeping manual author over-paint layers separate.",
    },
    currentScope: {
      ko: "현재: Linked Ink 브리지 신뢰도 진단, 샷 연속성 점수화 및 6패스 번들 계약 동작",
      en: "Current: Linked Ink bridge diagnostics, shot continuity scoring and 6-pass bundle contract live",
    },
    targetScope: {
      ko: "목표: 초대형 상용 .skp 파일의 실시간 스트리밍 재투영",
      en: "Target: Realtime streaming reprojection for massive commercial .skp scenes",
    },
    moduleRef: "studio-bg3d-shot-continuity-linked-ink.ts",
    routeHref: "/studio/bg3d",
    ctaLabel: {
      ko: "3D 배경 스테이지 열기",
      en: "Open 3D Stage",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/creator/bg3d/studio-bg3d-shot-continuity-linked-ink.ts",
      "apps/web/src/domains/creator/contracts/studio-scene3d-linked-layer-source.ts",
    ],
  },
  {
    id: "subway-radar-plaza-warp",
    order: 7,
    pigmentDomain: "market",
    status: "partial",
    categoryBadge: {
      ko: "60컷 노선도 × 광장 워프",
      en: "60-Cut Radar x Plaza Warp",
    },
    title: {
      ko: "60컷 6역 지하철 레이더 × 구인 광장 분야 칸 바로 이동",
      en: "60-Cut 6-Station Subway Radar x Recruiting Plaza Fields",
    },
    summary: {
      ko: "연대기×서사 이중 지하철 노선도와 6공정 병목 시뮬레이터를 구인 광장의 6개 분야 칸(글·콘티, 선화·인물, 채색·효과, 배경·3D, 식자·번역, 제작·IP)으로 잇습니다.",
      en: "Connects dual-axis episode subway timelines and 6-track bottleneck modeling to the 6 field areas of the recruiting plaza (story, line art, color, backgrounds & 3D, lettering, production).",
    },
    currentScope: {
      ko: "현재: 이중 지하철 타임라인 엔진, 6공정 버퍼 플래너, 구인 광장 분야 칸 링크·다국어 지시서 변환 가동",
      en: "Current: Dual subway engine, 6-track buffer planner, recruiting plaza field links and work-order translation live",
    },
    targetScope: {
      ko: "목표: 광장에서 다른 사람의 걷는 위치 공유·근접 음성",
      en: "Target: shared walking positions and proximity voice in the plaza",
    },
    moduleRef: "studio-dual-subway-timeline.ts · plaza-global-sourcing-catalog.ts",
    routeHref: "/collaborate?view=plaza",
    ctaLabel: {
      ko: "구인 광장 열기",
      en: "Open recruiting plaza",
    },
    verifiedEvidencePaths: [
      "apps/web/src/domains/creator/planning/studio-dual-subway-timeline.ts",
      "apps/web/src/domains/collaboration/hiring/plaza-global-sourcing-catalog.ts",
    ],
  },
];
