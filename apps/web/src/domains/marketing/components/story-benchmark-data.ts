/**
 * 스토리 기획·세계관 바이블·콘티 9종 상호 비교 벤치마크 데이터 (`/about/technology/story-benchmarks`).
 */

import type { DomainBenchmarkDataset } from "./domain-peer-benchmark-types";
import { STORY_BENCHMARK_SERVICES } from "./story-benchmark-services-data";

export const STORY_BENCHMARK_DATASET: DomainBenchmarkDataset = {
  id: "story-benchmarks",
  path: "/about/technology/story-benchmarks",
  routeSlug: "story-benchmarks",
  testIdPrefix: "story-peer",
  eyebrow: {
    ko: "STORY PLANNING, WORLD BIBLE & STORYBOARD · PEER-TO-PEER",
    en: "STORY PLANNING, WORLD BIBLE & STORYBOARD · PEER-TO-PEER",
  },
  title: {
    ko: "스토리 기획 · 세계관 바이블 · 콘티 서비스 9종 상호 비교",
    en: "9 Story Planning, World Bible & Storyboard Tools Peer Benchmark",
  },
  subtitle: {
    ko: "Plottr, Campfire Writing, World Anvil, NovelCrafter, Scrivener, Obsidian, Boords, Tooning을 타임라인·세계관·개연성·웹툰 콘티 8대 축으로 대조합니다.",
    en: "Compare Plottr, Campfire Writing, World Anvil, NovelCrafter, Scrivener, Obsidian, Boords and Tooning across 8 story, lore and webtoon pacing axes.",
  },
  honestyBannerTitle: {
    ko: "공식 문서·기능 확인 기준 상대 평가(0~5) · 전문 집필/위키 도구 우위 인정",
    en: "Public-Spec Relative Rubric (0–5) · Candid Credit to Specialist Writing & Wiki Tools",
  },
  honestyBannerBody: {
    ko: "모든 0~5 지수는 공식 기능 문서 확인을 바탕으로 웹툰 기획→콘티→작화 연결 관점에서 정리한 상대 평가입니다. 장편 산문 컴파일(Scrivener), 순수 로컬 마크다운 생태계(Obsidian), 대형 팬 공개 위키·지도(World Anvil), 영상 애니매틱(Boords) 등 각 전문 도구가 앞서는 영역을 그대로 반영했습니다.",
    en: "Scores (0–5) are an editorial relative index derived from verified public product capabilities for webtoon story-to-canvas production, explicitly crediting Scrivener, Obsidian, World Anvil and Boords where each native specialist leads.",
  },
  snapshotNote: {
    ko: "기준일 2026-12-01 · 구독 요금과 AI 키 연동 정책은 각 서비스 공식 안내 기준이며 미실측 창작 만족도 수치는 사용하지 않습니다.",
    en: "Snapshot 2026-12-01 · Pricing and BYOK policies reflect published vendor docs; zero fabricated satisfaction metrics.",
  },
  categories: [
    { id: "outline-bible", label: { ko: "타임라인·바이블", en: "Timeline & Bible" } },
    { id: "world-wiki", label: { ko: "세계관 위키·지식", en: "World Wiki & Graph" } },
    { id: "writing-codex", label: { ko: "장편 원고·코덱스", en: "Manuscript & Codex" } },
    { id: "storyboard", label: { ko: "시각 콘티·스토리보드", en: "Visual Storyboard" } },
    { id: "self", label: { ko: "자체 포지션", en: "Self Position" } },
  ],
  axes: [
    {
      id: "beat-timeline",
      label: { ko: "비트시트·플롯 타임라인", en: "Beat Sheet & Plot Timeline" },
      shortLabel: { ko: "비트·타임라인", en: "Beat Timeline" },
      description: { ko: "시즌·회차별 다중 서사선과 사건 순서 시각화 깊이", en: "Multi-arc season and episode beat timeline clarity" },
    },
    {
      id: "world-bible",
      label: { ko: "세계관·인물 바이블", en: "World & Character Bible" },
      shortLabel: { ko: "세계관 바이블", en: "World Bible" },
      description: { ko: "캐릭터, 장소, 세력, 관계도 등 장기 설정 구조화 범위", en: "Structured profiles for characters, factions, locations and links" },
    },
    {
      id: "continuity-check",
      label: { ko: "설정 충돌·개연성 점검", en: "Continuity & Plausibility QA" },
      shortLabel: { ko: "개연성·복선 점검", en: "Continuity QA" },
      description: { ko: "회차 간 설정 모순, 미회수 복선, 인물 등장 이력 추적", en: "Detecting canon conflicts, open foreshadowing and appearance gaps" },
    },
    {
      id: "visual-storyboard",
      label: { ko: "시각 콘티·컷 배분", en: "Visual Storyboard & Cuts" },
      shortLabel: { ko: "시각 콘티", en: "Storyboard" },
      description: { ko: "대본을 실제 컷·구도·연출 썸네일로 옮기는 작업성", en: "Translating scripts into visual frames, thumbnails and notes" },
    },
    {
      id: "korean-webtoon-flow",
      label: { ko: "세로 웹툰·회차 호흡", en: "Vertical Webtoon Pacing" },
      shortLabel: { ko: "웹툰 회차 호흡", en: "Webtoon Pacing" },
      description: { ko: "한국 세로 스크롤 컷 리듬, 클리프행어, 화수 관리 적합도", en: "Fit for vertical-scroll rhythm, cliffhangers and weekly cadence" },
    },
    {
      id: "canvas-handoff",
      label: { ko: "작화 캔버스 직접 연결", en: "Direct Canvas Handoff" },
      shortLabel: { ko: "캔버스 직결", en: "Canvas Handoff" },
      description: { ko: "대본·콘티·캐릭터 시트가 작화·말풍선 캔버스로 이어지는 속도", en: "Zero-retype handoff from beat/script into live art panels" },
    },
    {
      id: "local-ownership",
      label: { ko: "로컬 저장·오프라인 안전", en: "Local & Offline Ownership" },
      shortLabel: { ko: "로컬·오프라인", en: "Local Offline" },
      description: { ko: "인터넷 없이 집필하고 원본 데이터를 내 기기에 보관하는 힘", en: "Offline drafting durability and creator-held local files" },
    },
    {
      id: "team-writer-pd",
      label: { ko: "글·그림·PD 협업 흐름", en: "Writer, Artist & PD Sync" },
      shortLabel: { ko: "글·그림·PD 협업", en: "Team Sync" },
      description: { ko: "글 작가, 작화가, 편집자 간 설정 변경 영향 공유 편의성", en: "Sharing canon updates and episode reviews across story roles" },
    },
  ],
  services: STORY_BENCHMARK_SERVICES,
  presets: [
    {
      id: "story-core-four",
      label: { ko: "기획·집필·콘티 핵심 4종", en: "Core Story & Board 4" },
      description: { ko: "Plottr · Campfire · Scrivener · Boords", en: "Plottr · Campfire · Scrivener · Boords" },
      serviceIds: ["plottr", "campfire-writing", "scrivener", "boords"],
    },
    {
      id: "worldbuilding-trio",
      label: { ko: "세계관 바이블·그래프 3종", en: "Worldbuilding & Graph 3" },
      description: { ko: "World Anvil · Campfire · Obsidian", en: "World Anvil · Campfire · Obsidian" },
      serviceIds: ["world-anvil", "campfire-writing", "obsidian"],
    },
    {
      id: "storyboard-webtoon-vs-self",
      label: { ko: "웹툰 콘티·기획 + 자체 비교", en: "Webtoon Board + Optional Self" },
      description: { ko: "Boords · Tooning · Plottr · ToonStudio", en: "Boords · Tooning · Plottr · ToonStudio" },
      serviceIds: ["boords", "tooning-story", "plottr", "toonstudio"],
    },
    {
      id: "local-codex-vs-self",
      label: { ko: "로컬 집필·코덱스 + 자체 비교", en: "Local Codex + Optional Self" },
      description: { ko: "Obsidian · NovelCrafter · Scrivener · ToonStudio", en: "Obsidian · NovelCrafter · Scrivener · ToonStudio" },
      serviceIds: ["obsidian", "novelcrafter", "scrivener", "toonstudio"],
    },
  ],
  defaultPresetId: "story-core-four",
  selfPositionHeading: {
    ko: "스토리·세계관 영역에서 ToonStudio의 현재 구현(Current)과 향후 목표(Target)",
    en: "ToonStudio Current vs Target Boundary in Story & Worldbuilding",
  },
  selfPositionIntro: {
    ko: "글 작가의 설정집과 작화가의 캔버스가 서로 다른 문서에 흩어져 설정 오류가 생기는 문제를 줄이는 데 초점을 맞췄습니다.",
    en: "Focused on closing the canon gap between separate lore spreadsheets and the live drawing canvas where continuity slips happen.",
  },
  selfPositionPoints: [
    {
      id: "story-current-bible",
      maturity: "current",
      title: { ko: "시즌 비트보드 · 복선 대장 · 인물 등장 추적", en: "Season Beat Board, Foreshadow Ledger & Character Coverage" },
      detail: {
        ko: "플롯라인 타임라인, 복선 회수 상태 대장, 세계관 변경 영향 분석과 인물 등장 커버리지 패널이 코드베이스에 구현돼 있습니다.",
        en: "Ships live plotline timelines, foreshadowing ledgers, canon change-impact inspection and character appearance coverage.",
      },
    },
    {
      id: "story-current-plausibility",
      maturity: "current",
      title: { ko: "개연성 점검 허브 · 에피소드 문서→캔버스 핸드오프", en: "Story Plausibility Hub & Episode Document Handoff" },
      detail: {
        ko: "원고와 설정 간 모순 후보를 찾는 개연성 허브와 대본·장면을 작화 에피소드로 바로 넘기는 핸드오프 흐름을 제공합니다.",
        en: "Provides a dedicated plausibility audit hub for continuity checks plus direct script-to-episode canvas handoff.",
      },
    },
    {
      id: "story-target-compile",
      maturity: "target",
      title: { ko: "웹소설·시나리오 출판 포맷(.docx/.epub) 양방향 컴파일 강화", en: "Richer Bidirectional Novel & Screenplay Compile (.docx/.epub)" },
      detail: {
        ko: "Scrivener 수준의 장편 산문 원고 일괄 조판과 외부 웹소설 연재 포맷 왕복 내보내기를 단계적으로 넓힐 계획입니다.",
        en: "Expanding long-form prose compile templates and round-trip manuscript export for web-novel serialization.",
      },
    },
    {
      id: "story-target-portal",
      maturity: "target",
      title: { ko: "독자 공개용 스포일러 제어 세계관 위키 뷰 확장", en: "Spoiler-Gated Public Reader Lore Portal" },
      detail: {
        ko: "World Anvil처럼 독자 열람 회차에 맞춰 스포일러를 자동 가리는 공개 세계관 백과 보기를 고도화합니다.",
        en: "Extending canon bibles into episode-progress-aware public lore views inspired by World Anvil.",
      },
    },
  ],
  insightsHeading: {
    ko: "스토리·콘티 서비스 비교에서 도출한 내재화 인사이트",
    en: "Internalization Insights From Story & Worldbuilding Peers",
  },
  insights: [
    {
      id: "insight-beat-timeline",
      sourceService: "Plottr · Campfire Writing",
      title: { ko: "시즌 비트보드와 플롯라인 타임라인의 제작실 통합", en: "Embedding Season Beat Boards & Plotlines Inside Production" },
      takeaway: {
        ko: "다중 플롯선과 복선 회수 대장을 외부 기획 앱에 두지 않고 작품 프로젝트 안에 통합해 회차 수정 시 즉시 확인합니다.",
        en: "Embedded multi-arc beat boards and foreshadowing ledgers directly inside the project so episode edits stay aligned.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/planning/StudioSeasonBeatBoard.tsx",
        "apps/web/src/domains/creator/planning/StudioPlotlineTimeline.tsx",
        "apps/web/src/domains/creator/planning/StudioForeshadowLedgerPanel.tsx",
      ],
    },
    {
      id: "insight-plausibility-continuity",
      sourceService: "NovelCrafter · World Anvil",
      title: { ko: "세계관 연속성 엔진과 개연성(Plausibility) 진단 허브", en: "Canon Continuity Engine & Story Plausibility Hub" },
      takeaway: {
        ko: "인물·장소·사건 인과관계를 구조화하고 설정 변경 시 영향받는 회차와 모순 가능 지점을 추적합니다.",
        en: "Models entity causality and flags continuity conflicts across episodes whenever core canon entries change.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/storyworld/studio-storyworld-continuity.ts",
        "apps/web/src/domains/creator/storyworld/plausibility/StudioStoryPlausibilityHub.tsx",
      ],
    },
    {
      id: "insight-episode-handoff",
      sourceService: "Boords · Tooning",
      title: { ko: "기획 대본에서 작화 에피소드 문서로 이어지는 무왕복 핸드오프", en: "Direct Script-to-Episode Document Handoff" },
      takeaway: {
        ko: "장면 개요와 대사를 다시 타이핑하지 않고 에피소드 컷 문서와 세계관 허브에 연결해 콘티→선화 전환 마찰을 줄였습니다.",
        en: "Links scene outlines and world lore directly into episode documents to cut retyping between roughs and final art.",
      },
      evidencePaths: [
        "apps/web/src/domains/creator/planning/StudioEpisodeDocumentHandoff.tsx",
        "apps/web/src/domains/creator/planning/StudioWorldLoreHub.tsx",
      ],
    },
  ],
};
