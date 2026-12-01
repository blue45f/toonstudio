/**
 * AI 보조·생성 서비스 9종 상호 비교 벤치마크 데이터 (`/about/technology/ai-benchmarks`).
 *
 * - 기본 프리셋은 실제 웹툰·이미지 AI 도구 4종(Tooning Plus AI vs Gentoon vs Plotr AI vs Adobe Firefly)을 대조한다.
 * - Tripo / Meshy는 일반 사용자 유료 AI가 아닌 오프라인 내부 3D 에셋 공장 전용 엔진으로 경계를 명시한다.
 * - ToonStudio는 선택 가능한 자체 포지션 피어로 분리한다.
 */

import { AI_BENCHMARK_SERVICES } from "./ai-benchmark-services-data";
import type { DomainBenchmarkDataset } from "./domain-peer-benchmark-types";

export const AI_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "ai-benchmarks",
  path: "/about/technology/ai-benchmarks",
  routeSlug: "ai-benchmarks",
  testIdPrefix: "ai-peer",
  eyebrow: {
    ko: "AI ASSIST & GENERATION · PEER-TO-PEER BENCHMARK",
    en: "AI ASSIST & GENERATION · PEER-TO-PEER BENCHMARK",
  },
  title: {
    ko: "웹툰·창작 AI 보조·생성 서비스 9종 상호 비교",
    en: "9 Webtoon & Creative AI Assist Services Peer-to-Peer Benchmark",
  },
  subtitle: {
    ko: "Tooning Plus AI, Gentoon, Plotr AI, Clip Studio AI Assist, Adobe Firefly, Midjourney / Niji, ComfyUI / ControlNet, Tripo / Meshy를 8개 웹툰 실무 축으로 직접 대조합니다.",
    en: "Contrast Tooning Plus AI, Gentoon, Plotr AI, Clip Studio AI Assist, Adobe Firefly, Midjourney / Niji, ComfyUI / ControlNet and Tripo / Meshy across 8 production axes.",
  },
  honestyBannerTitle: {
    ko: "공개 스펙 편집 지수 · 내부 3D 공장 분리 및 Current/Target 경계",
    en: "Public-Spec Rubric · Internal 3D Factory Scope & Current vs Target Boundary",
  },
  honestyBannerBody: {
    ko: "점수(0~5)는 공개 문서와 실무 지원 범위 기준 편집 지수이며 모델 품질 벤치마크가 아닙니다. Tripo / Meshy는 ToonStudio 내부 오프라인 3D 에셋 공장 전용으로만 쓰며 일반 창작자 유료 과금 런타임에 섞지 않습니다.",
    en: "Scores (0–5) reflect public capabilities rather than generative quality benchmarks. Tripo / Meshy serve strictly as offline internal 3D asset factory engines, never billed as user-facing generation runtimes.",
  },
  snapshotNote: {
    ko: "기준일 2026-12-01 · 상업 저작권·학습 데이터 정책은 각 서비스 약관 개정 시 달라질 수 있습니다.",
    en: "Snapshot 2026-12-01 · Commercial licensing and training-data policies depend on each vendor's current terms.",
  },
  categories: [
    { id: "webtoon-ai", label: { ko: "웹툰 특화 AI", en: "Webtoon AI" } },
    { id: "creative-assist", label: { ko: "편집기 보조 AI", en: "Editor Assist" } },
    { id: "general-gen", label: { ko: "범용 이미지·노드", en: "Image & Nodes" } },
    { id: "factory-3d", label: { ko: "3D 에셋 공장", en: "3D Factory" } },
    { id: "self", label: { ko: "자체 포지션", en: "Self Position" } },
  ],
  axes: [
    {
      id: "webtoon-consistency",
      label: { ko: "웹툰 컷·캐릭터 일관성", en: "Panel & Character Consistency" },
      shortLabel: { ko: "컷·캐릭터 일관성", en: "Consistency" },
      description: { ko: "연속 컷에서 캐릭터 외형·콘티 흐름 유지력", en: "Character identity and continuity across panels" },
    },
    {
      id: "pose-style-control",
      label: { ko: "포즈·구도·스타일 제어", en: "Pose & Style Control" },
      shortLabel: { ko: "포즈·스타일 제어", en: "Pose Control" },
      description: { ko: "깊이·선화·포즈 조건 입력과 세부 수정 정밀도", en: "Depth, lineart and pose conditioning accuracy" },
    },
    {
      id: "rights-provenance",
      label: { ko: "상업 저작권·권리 추적", en: "Rights & Provenance" },
      shortLabel: { ko: "저작권·권리 추적", en: "Rights Safety" },
      description: { ko: "상업 연재 안전성과 AI 사용 이력 영수증 기록", en: "Commercial safety and usage provenance tracking" },
    },
    {
      id: "local-zero-cost",
      label: { ko: "로컬·오프라인 실행(₩0)", en: "Local / Offline (Zero Fee)" },
      shortLabel: { ko: "로컬·오프라인", en: "Local Execution" },
      description: { ko: "클라우드 과금 없이 기기 내부에서 반복 실행 가능 여부", en: "Repeatable on-device runs without per-call fees" },
    },
    {
      id: "layer-interop",
      label: { ko: "레이어·편집기 통합", en: "Layer & Editor Interop" },
      shortLabel: { ko: "레이어·편집 연동", en: "Layer Interop" },
      description: { ko: "밑색·선화·배경 레이어 분리와 캔버스 왕복 속도", en: "Direct layer separation and canvas round-trip" },
    },
    {
      id: "scene3d-link",
      label: { ko: "3D·배경 파이프라인 연계", en: "3D & Background Pipeline" },
      shortLabel: { ko: "3D·배경 연계", en: "3D Pipeline" },
      description: { ko: "3D 장면·조명·메시 자산과의 제작 연결성", en: "Integration with 3D staging, lights and mesh assets" },
    },
    {
      id: "cost-predictability",
      label: { ko: "비용 예측 가능성", en: "Cost Predictability" },
      shortLabel: { ko: "비용 예측성", en: "Cost Control" },
      description: { ko: "크레딧 소진 부담 대비 월간 예산 통제력", en: "Budget control versus metered token burn" },
    },
    {
      id: "korean-webtoon-fit",
      label: { ko: "한국어·세로 웹툰 문법", en: "Korean Webtoon Workflow" },
      shortLabel: { ko: "웹툰 문법 적합", en: "Webtoon Fit" },
      description: { ko: "세로 스크롤 연출·말풍선·한국어 지시 이해도", en: "Vertical-scroll grammar, balloons and Korean prompts" },
    },
  ],
  services: AI_BENCHMARK_SERVICES,
  presets: [
    {
      id: "webtoon-core-four",
      label: { ko: "웹툰·상업 AI 핵심 4종", en: "Webtoon & Commercial 4" },
      description: { ko: "Tooning AI · Gentoon · Plotr AI · Firefly", en: "Tooning AI · Gentoon · Plotr AI · Firefly" },
      serviceIds: ["tooning-plus-ai", "gentoon", "plotr-ai", "adobe-firefly"],
    },
    {
      id: "image-control-trio",
      label: { ko: "이미지 생성·제어 3종", en: "Image & Node Control 3" },
      description: { ko: "Midjourney · ComfyUI · Adobe Firefly", en: "Midjourney · ComfyUI · Adobe Firefly" },
      serviceIds: ["midjourney-niji", "comfyui-controlnet", "adobe-firefly"],
    },
    {
      id: "editor-assist-vs-self",
      label: { ko: "편집기 보조 + 자체 비교", en: "Editor Assist + Optional Self" },
      description: { ko: "CSP Assist · Tooning AI · ToonStudio", en: "CSP Assist · Tooning AI · ToonStudio" },
      serviceIds: ["clip-studio-ai", "tooning-plus-ai", "toonstudio"],
    },
    {
      id: "local-and-3d-factory",
      label: { ko: "로컬 제어 & 3D 공장 경계", en: "Local Control & 3D Factory" },
      description: { ko: "Tripo/Meshy · ComfyUI · ToonStudio", en: "Tripo/Meshy · ComfyUI · ToonStudio" },
      serviceIds: ["tripo-meshy", "comfyui-controlnet", "toonstudio"],
    },
  ],
  defaultPresetId: "webtoon-core-four",
  selfPositionHeading: {
    ko: "AI 영역에서 ToonStudio의 현재 구현(Current)과 향후 목표(Target)",
    en: "ToonStudio Current vs Target Boundary in AI Assist",
  },
  selfPositionIntro: {
    ko: "작가의 선화와 저작권을 대체하는 클라우드 생성 대신, 반복 수작업을 줄이는 로컬 결정적 보조와 권리 영수증을 우선 구현했습니다.",
    en: "Rather than replacing authorship with metered cloud diffusion, ToonStudio ships local deterministic helpers and strict rights receipts first.",
  },
  selfPositionPoints: [
    {
      id: "ai-current-local",
      maturity: "current",
      title: { ko: "₩0 로컬 Watershed 밑색 · PatchMatch · 시선 검사", en: "Zero-Fee Local Watershed Flatting, PatchMatch & Eyeflow" },
      detail: {
        ko: "외부 API 키나 크레딧 없이 브라우저 안에서 선화 영역 분할 밑색, 국소 인페인팅, 세로 컷 시선 흐름 검사를 실행합니다.",
        en: "Runs enclosed-region flatting, local PatchMatch inpainting and vertical-panel eyeflow analysis entirely inside the browser.",
      },
    },
    {
      id: "ai-current-rights",
      maturity: "current",
      title: { ko: "내보내기 전 Rights BOM 차단 및 개인 런타임 분리", en: "Fail-Closed Rights BOM & Isolated Personal Runtime" },
      detail: {
        ko: "출판·납품 패키지 생성 전에 사용 자산과 AI 보조 이력을 영수증으로 검증하며, 외부 모델은 BYO 런타임 설정으로만 분리합니다.",
        en: "Validates asset provenance receipts prior to export and isolates external models strictly behind opt-in personal runtime settings.",
      },
    },
    {
      id: "ai-target-webgpu",
      maturity: "target",
      title: { ko: "WebGPU 온디바이스 세그멘테이션·톤 추천 가속", en: "WebGPU On-Device Segmentation & Tone Assistance" },
      detail: {
        ko: "브라우저 WebGPU 추론 백엔드 안정화 후 대형 원고의 인물·배경 마스크 분리 속도를 높이는 것이 목표입니다.",
        en: "Expanding WebGPU local inference for faster foreground/background mask extraction on long episodes.",
      },
    },
    {
      id: "ai-target-factory",
      maturity: "target",
      title: { ko: "내부 오프라인 3D 에셋 공장 자동 검수 확대", en: "Expanded Offline 3D Asset Factory QA" },
      detail: {
        ko: "Tripo·Meshy 오프라인 배치 산출물을 Blender·glbforge 자동 게이트로 정제해 정적 CC0/상업 안전 소품 라이브러리를 확장합니다.",
        en: "Scaling offline Tripo/Meshy batch generation through automated Blender and glbforge checks into static safe prop catalogs.",
      },
    },
  ],
  insightsHeading: {
    ko: "AI 서비스 비교에서 도출한 내재화 인사이트",
    en: "Internalization Insights From AI Peer Comparison",
  },
  insights: [
    {
      id: "insight-deterministic-flatting",
      sourceService: "Clip Studio AI Assist",
      title: { ko: "생성형 대체보다 선화 존중형 로컬 밑색·보정 우선", en: "Lineart-Respecting Local Assist Over Cloud Generation" },
      takeaway: {
        ko: "작가 선화를 뭉개지 않는 Watershed 닫힌 영역 밑색과 PatchMatch 보정을 로컬 ₩0 경로로 구현해 저작권과 반복 비용을 동시에 해결했습니다.",
        en: "Implemented zero-fee local Watershed flatting and PatchMatch repair so creators keep crisp hand-drawn ink without IP or credit overhead.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/imaging-pro/studio-watershed-lineart-colorizer.ts",
        "apps/web/src/domains/creator/imaging-pro/studio-patchmatch-inpaint-and-freqsep.ts",
      ],
    },
    {
      id: "insight-rights-receipt",
      sourceService: "Adobe Firefly",
      title: { ko: "Content Credentials 철학을 내보내기 게이트(Rights BOM)로 강화", en: "Hardening Provenance Into a Fail-Closed Rights BOM Gate" },
      takeaway: {
        ko: "단순 메타데이터 첨부에 그치지 않고, 출판 전 라이선스·AI 사용 여부를 검증하는 Rights BOM 밸리데이터와 비용 상한 라우터를 결합했습니다.",
        en: "Paired a fail-closed Rights BOM export validator with a creator model router and cost cap to prevent silent licensing gaps.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/delivery-pack/rights-bom-validator.ts",
        "apps/web/src/domains/creator/ai/assist/assist-creator-model-router.ts",
      ],
    },
    {
      id: "insight-webtoon-staging",
      sourceService: "Tooning Plus AI · Plotr AI",
      title: { ko: "세로 웹툰 시선 동선과 3D-2D 광원 동기화 결합", en: "Vertical Eyeflow Geometry & 3D-to-2D Light Sync" },
      takeaway: {
        ko: "컷 흐름 진단(시선 기하)과 3D 배경 조명을 2D 캐릭터 명암으로 옮기는 광원 동기화를 결정적 수학 모델로 내재화했습니다.",
        en: "Built deterministic eyeflow geometry diagnostics and 3D-to-2D character light synchronization directly inside the studio.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/eyeflow/studio-eyeflow-geometry.ts",
        "apps/web/src/domains/creator/bg3d/studio-bg3d-2d-character-light-sync.ts",
      ],
    },
    {
      id: "insight-smart-tagging",
      sourceService: "ComfyUI / ControlNet",
      title: { ko: "로컬 에셋 스마트 태깅과 개인 런타임 격리", en: "Local Asset Smart Auto-Tagging & BYO Runtime Isolation" },
      takeaway: {
        ko: "반복 분류 작업은 로컬 스마트 오토태그로 처리하고, 외부 추론 연결이 필요한 경우에만 격리된 개인 런타임 워크스페이스를 제공합니다.",
        en: "Handles repetitive asset organization locally via smart auto-tagging while keeping external model execution isolated in a personal workspace.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/asset-workspace/studio-asset-smart-autotag.ts",
        "apps/web/src/domains/creator/ai/PersonalRuntimeWorkspace.tsx",
      ],
    },
  ],
};
