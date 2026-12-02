/**
 * 제작자 자동화·원클릭 파이프라인·오토파일럿 7종 상호 비교 벤치마크 데이터 (`/about/technology/automation-benchmarks`).
 */

import { AUTOMATION_BENCHMARK_SERVICES } from "./automation-benchmark-services-data";
import type { DomainBenchmarkDataset } from "./domain-peer-benchmark-types";

export const AUTOMATION_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "automation-benchmarks",
  path: "/about/technology/automation-benchmarks",
  routeSlug: "automation-benchmarks",
  testIdPrefix: "automation-peer",
  eyebrow: {
    ko: "CREATOR AUTOMATION & ZERO-FRICTION PIPELINE · PEER-TO-PEER",
    en: "CREATOR AUTOMATION & ZERO-FRICTION PIPELINE · PEER-TO-PEER",
  },
  title: {
    ko: "제작자 자동화 · 원클릭 파이프라인 · 오토파일럿 7종 비교",
    en: "7 Creator Automation & One-Click Production Pipeline Tools Benchmark",
  },
  subtitle: {
    ko: "Tooning AI, Dashtoon Studio, ComicAI, Lore Machine, StoryboardHero, Clip Studio Auto Action을 콘티·3D 스테이징·자동 밑색·식자·슬라이싱·권리 안전 8대 축으로 대조합니다.",
    en: "Compare Tooning AI, Dashtoon Studio, ComicAI, Lore Machine, StoryboardHero and Clip Studio Auto Action across 8 end-to-end automation and rights-safety axes.",
  },
  honestyBannerTitle: {
    ko: "공식 문서·기능 확인 기준 상대 평가(0~5) · 생성형 원클릭 vs 결정적 매크로 구분",
    en: "Public-Spec Relative Rubric (0–5) · Generative One-Click vs Deterministic Macro Split",
  },
  honestyBannerBody: {
    ko: "점수(0~5)는 공식 기능 확인을 바탕으로 제작 반복 공정의 자동화 폭과 수정 가능성을 정리한 상대 평가이며 미실측 작업시간 단축률(%)을 꾸며내지 않습니다. 전면 AI 컷 생성 속도(Dashtoon·ComicAI), 장편 텍스트 프리비즈(Lore Machine), 성숙한 선형 레이어 매크로 생태계(CSP Auto Action)의 강점을 그대로 반영합니다.",
    en: "Scores (0–5) compare public automation scope and editability without fabricating time-saved percentages, crediting Dashtoon/ComicAI for generative speed, Lore Machine for long-text pre-vis and CSP Auto Action for mature deterministic macros.",
  },
  snapshotNote: {
    ko: "기준일 2026-12-01 · 생성형 크레딧 정책과 연재 플랫폼의 AI 허용 기준은 각 서비스 최신 공지 기준입니다.",
    en: "Snapshot 2026-12-01 · Generative credit models and publisher AI policies follow current vendor guidelines.",
  },
  categories: [
    { id: "webtoon-autopilot", label: { ko: "웹툰 원클릭 생성", en: "Webtoon Autopilot" } },
    { id: "story-visual-auto", label: { ko: "대본→스토리보드", en: "Script to Board" } },
    { id: "deterministic-macro", label: { ko: "결정적 매크로", en: "Deterministic Macro" } },
    { id: "self", label: { ko: "자체 포지션", en: "Self Position" } },
  ],
  axes: [
    {
      id: "script-to-storyboard",
      label: { ko: "대본→콘티·컷 배분 자동화", en: "Script-to-Storyboard Automation" },
      shortLabel: { ko: "대본→콘티", en: "Script->Board" },
      description: { ko: "줄거리·대사에서 회차 컷 구성과 구도 초안을 빠르게 만드는 힘", en: "Turning scripts and beats into structured panel roughs quickly" },
    },
    {
      id: "staging-3d-auto",
      label: { ko: "3D 스테이징·6패스 선화 매크로", en: "3D Staging & 6-Pass Lineart Macros" },
      shortLabel: { ko: "3D 스테이징 자동", en: "3D Macro" },
      description: { ko: "배경 3D 씬 배치, 카메라 프리셋, 선화·음영 패스 일괄 추출 자동화", en: "Batch 3D scene placement, camera shots and multi-pass lineart extraction" },
    },
    {
      id: "flatting-color-auto",
      label: { ko: "자동 밑색·채색 보조", en: "Auto-Flatting & Coloring Assist" },
      shortLabel: { ko: "자동 밑색·채색", en: "Auto Flatting" },
      description: { ko: "닫힌 선화 영역 밑색 분리, 광원 동기화, 반복 채색 단축 수준", en: "Automated closed-region flatting, lighting sync and color pass assist" },
    },
    {
      id: "lettering-slice-auto",
      label: { ko: "자동 식자·다국어·안전 슬라이스", en: "Auto Lettering, L10n & Safe Slice" },
      shortLabel: { ko: "식자·슬라이스 자동", en: "Letter & Slice" },
      description: { ko: "대사 말풍선 배치, 다국어 리플로, 말풍선 회피 출고 분할 연결", en: "Automating dialogue placement, localization reflow and bubble-safe slicing" },
    },
    {
      id: "deterministic-macro",
      label: { ko: "조건부 배치·결정적 매크로", en: "Conditional & Deterministic Macros" },
      shortLabel: { ko: "결정적 배치 매크로", en: "Batch Macros" },
      description: { ko: "확률적 생성 대신 100% 재현 가능한 규칙·조건 기반 에피소드 일괄 처리", en: "100% repeatable rule-based conditional batch pipelines across episodes" },
    },
    {
      id: "human-editability",
      label: { ko: "작가 선화 보존·비파괴 수정성", en: "Author Ink Preservation & Editability" },
      shortLabel: { ko: "비파괴 수정성", en: "Editability" },
      description: { ko: "자동화 결과물이 분리된 레이어·벡터로 남아 작가가 미세 수정 가능한 정도", en: "Keeping outputs as editable layers/vectors rather than flattened pixels" },
    },
    {
      id: "rights-zero-fee-safety",
      label: { ko: "저작권 안전·₩0 로컬 실행", en: "IP Safety & Zero-Fee Local Runs" },
      shortLabel: { ko: "저작권·₩0 로컬", en: "IP & ₩0 Local" },
      description: { ko: "학습 데이터 분쟁이나 크레딧 과금 없이 상업 연재에 안전하게 투입 가능", en: "Commercial safety and repeatable on-device execution without token burn" },
    },
    {
      id: "end-to-end-pipeline",
      label: { ko: "기획→3D→채색→출고 전 공정 연결", en: "End-to-End Multi-Stage Linkage" },
      shortLabel: { ko: "전 공정 파이프라인", en: "Full Pipeline" },
      description: { ko: "개별 단계를 넘어 콘티부터 출고 패키지까지 끊김 없이 이어지는 폭", en: "Connecting story, 3D staging, flatting, lettering and export in one flow" },
    },
  ],
  services: AUTOMATION_BENCHMARK_SERVICES,
  presets: [
    {
      id: "automation-core-four",
      label: { ko: "자동화 대표 4종 (생성 vs 매크로)", en: "Core Automation 4 (AI vs Macro)" },
      description: { ko: "Tooning AI · Dashtoon · Lore Machine · CSP Action", en: "Tooning AI · Dashtoon · Lore Machine · CSP Action" },
      serviceIds: ["tooning-ai-auto", "dashtoon-studio", "lore-machine", "csp-auto-action"],
    },
    {
      id: "storyboard-autopilot-trio",
      label: { ko: "대본→콘티 자동화 3종", en: "Script-to-Board Autopilot 3" },
      description: { ko: "ComicAI · Lore Machine · StoryboardHero", en: "ComicAI · Lore Machine · StoryboardHero" },
      serviceIds: ["comic-ai", "lore-machine", "storyboard-hero"],
    },
    {
      id: "deterministic-vs-self",
      label: { ko: "결정적 매크로·웹툰 자동 + 자체 비교", en: "Deterministic & Webtoon + Self" },
      description: { ko: "CSP Action · Tooning AI · Dashtoon · ToonStudio", en: "CSP Action · Tooning AI · Dashtoon · ToonStudio" },
      serviceIds: ["csp-auto-action", "tooning-ai-auto", "dashtoon-studio", "toonstudio"],
    },
    {
      id: "previs-to-delivery-vs-self",
      label: { ko: "프리비즈→출고 전 공정 + 자체 비교", en: "Pre-Vis to Export + Self" },
      description: { ko: "StoryboardHero · Lore Machine · CSP Action · ToonStudio", en: "StoryboardHero · Lore Machine · CSP Action · ToonStudio" },
      serviceIds: ["storyboard-hero", "lore-machine", "csp-auto-action", "toonstudio"],
    },
  ],
  defaultPresetId: "automation-core-four",
  selfPositionHeading: {
    ko: "제작자 자동화 영역에서 ToonStudio의 현재 구현(Current)과 향후 목표(Target)",
    en: "ToonStudio Current vs Target Boundary in Creator Automation",
  },
  selfPositionIntro: {
    ko: "작가의 화풍을 덮어쓰는 블랙박스 원클릭 생성 대신, 콘티→3D→밑색→식자→출고의 반복 노동을 결정적 파이프라인과 조건부 배치 매크로로 줄입니다.",
    en: "Replaces black-box one-click overrides with inspectable, non-destructive pipelines across storyboards, 3D macros, local flatting, lettering and export.",
  },
  selfPositionPoints: [
    {
      id: "auto-current-pipeline",
      maturity: "current",
      title: { ko: "조건부 에피소드 배치 매크로 · 3D 씬 매크로 · WebGPU 밑색 파이프라인", en: "Conditional Episode Macros, 3D Scene Macros & WebGPU Flatting" },
      detail: {
        ko: "자동화 스펙트럼 파이프라인 엔진, 조건부 배치 매크로, 3D 6패스 선화 레시피와 로컬 WebGPU 밑색 파이프라인이 코드베이스에 구현돼 있습니다.",
        en: "Ships the automation spectrum pipeline engine, conditional episode batch macros, 3D 6-pass recipes and local WebGPU flatting.",
      },
    },
    {
      id: "auto-current-relief",
      maturity: "current",
      title: { ko: "아이디어→웹툰 파이프라인 · 창작자 피로 경감 오토파일럿 패널", en: "Idea-to-Webtoon Pipeline & Creator Relief Autopilot Panel" },
      detail: {
        ko: "대본→콘티 구성, 반복 마감 검수·슬라이싱을 단계별 승인 게이트와 함께 실행하는 자동화 워크스페이스를 제공합니다.",
        en: "Provides step-gated automation workspaces linking script roughs, repetitive layout checks and final packaging.",
      },
    },
    {
      id: "auto-target-recipes",
      maturity: "target",
      title: { ko: "팀 공유 자동화 레시피 마켓 및 CLI 헤드리스 배치 확장", en: "Shareable Team Automation Recipes & Headless CLI Batch" },
      detail: {
        ko: "스튜디오별 마감 매크로를 JSON 레시피로 팀 전체와 공유하고, 다회차 일괄 출고를 로컬 CLI/MCP와 연동해 확장할 계획입니다.",
        en: "Expanding portable JSON automation recipes for studio teams and headless CLI/MCP multi-episode batch runs.",
      },
    },
    {
      id: "auto-target-benchmarks",
      maturity: "target",
      title: { ko: "표준 60컷 샘플 회차 기준 단계별 실측 시간 프로파일 공개", en: "Published Timing Profiles on Standard 60-Panel Reference Episodes" },
      detail: {
        ko: "추정치가 아닌 공개 샘플 회차의 3D 선화 추출·밑색·슬라이싱 단계별 실측 처리 시간을 검증 리포트로 공개하는 것이 목표입니다.",
        en: "Publishing repeatable measured runtimes on a reference 60-panel episode for 3D extraction, flatting and slicing.",
      },
    },
  ],
  insightsHeading: {
    ko: "제작자 자동화 서비스 비교에서 도출한 내재화 인사이트",
    en: "Internalization Insights From Creator Automation Peers",
  },
  insights: [
    {
      id: "insight-conditional-macro",
      sourceService: "Clip Studio Auto Action",
      title: { ko: "선형 녹화를 넘어선 조건부 에피소드 배치 매크로 엔진", en: "Conditional Episode Batch Macro & Spectrum Pipeline Engine" },
      takeaway: {
        ko: "단순 반복 녹화를 조건 분기·드라이런 미리보기·롤백이 가능한 에피소드 배치 파이프라인으로 발전시켰습니다.",
        en: "Extended deterministic macros into conditional episode batch pipelines with dry-run previews and safe rollback.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/hyper-automation-os/automation-spectrum-pipeline-engine.ts",
        "apps/web/src/domains/creator/hyper-automation-os/conditional-episode-batch-macro.ts",
      ],
    },
    {
      id: "insight-3d-flatting-auto",
      sourceService: "Tooning AI · Dashtoon Studio",
      title: { ko: "3D 에피소드 매크로와 로컬 WebGPU 자동 밑색의 비파괴 연결", en: "Non-Destructive 3D Episode Macros Paired With Local WebGPU Flatting" },
      takeaway: {
        ko: "생성형 픽셀 덮어쓰기 대신 3D 6패스 선화 매크로와 ₩0 로컬 WebGPU 밑색 파이프라인을 연결해 작가 선화 통제력을 지킵니다.",
        en: "Connects 3D 6-pass lineart macros with zero-fee local WebGPU flatting so artists keep full control over final ink.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/bg3d/studio-bg3d-episode-macro-scenarios.ts",
        "apps/web/src/domains/creator/fill/webgpu-flatting/webgpu-flatting-gpu-pipeline.ts",
      ],
    },
    {
      id: "insight-idea-relief-autopilot",
      sourceService: "Lore Machine · StoryboardHero",
      title: { ko: "대본→웹툰 파이프라인과 승인 게이트형 오토파일럿 워크스페이스", en: "Script-to-Webtoon Pipeline & Approval-Gated Relief Autopilot" },
      takeaway: {
        ko: "대본 분해부터 반복 마감 작업까지 각 단계를 작가가 검토·승인하며 통과하는 창작자 친화 자동화 패널을 구성했습니다.",
        en: "Combines script-to-storyboard flow with creator-approved relief autopilot panels across production stages.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/idea-to-webtoon-engine/IdeaToWebtoonPipelinePanel.tsx",
        "apps/web/src/domains/creator/creator-relief-autopilot/CreatorReliefAutopilotPanel.tsx",
        "apps/web/src/domains/creator/ai/studio-toon-automation.ts",
      ],
    },
  ],
};
