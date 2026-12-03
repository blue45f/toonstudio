/**
 * 벤치마크 허브 직군별 추천 필터 및 11대 상호 비교 도메인 커버리지 카탈로그.
 *
 * - 모든 수치(11개 상호 비교 도메인, 96건 서비스 비교 프로필, 5종 세부 코드 스위트)는
 *   실제 등록된 벤치마크 페이지와 데이터셋에서 직접 계산된다.
 */

import type { LocalizedText } from "../engineering-story-content";
import type { BenchmarkCategoryId } from "./benchmark-types";

export type CreatorBenchmarkRoleId =
  | "all"
  | "solo"
  | "writer"
  | "line-color"
  | "bg3d-pose"
  | "pd-editor";

export type ProductionLifecycleStageId =
  | "story-script"
  | "draw-3d"
  | "collab-plaza-sourcing"
  | "qa-rights-bom"
  | "lettering-l10n"
  | "delivery-serial-ops"
  | "ops-fandom-auto";

export interface ProductionLifecycleStageEntry {
  readonly id: ProductionLifecycleStageId;
  readonly stepNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly label: LocalizedText;
  readonly scope: LocalizedText;
  readonly primaryHref: string;
  readonly peerDomainIds: readonly string[];
  readonly granularSuiteIds: readonly BenchmarkCategoryId[];
}

export interface BenchmarkPeerDomainEntry {
  readonly id: string;
  readonly path: string;
  readonly label: LocalizedText;
  readonly summary: LocalizedText;
  readonly serviceCount: number;
  readonly axisCount: number;
  readonly spectrumDomain: "draw" | "3d" | "collab" | "character" | "market";
  readonly samplePeers: string;
  readonly roleIds: readonly Exclude<CreatorBenchmarkRoleId, "all">[];
  readonly lifecycleStageIds: readonly ProductionLifecycleStageId[];
}

export interface CreatorBenchmarkRoleFocus {
  readonly id: CreatorBenchmarkRoleId;
  readonly label: LocalizedText;
  readonly shortHint: LocalizedText;
  readonly summary: LocalizedText;
  readonly granularSuiteIds: readonly BenchmarkCategoryId[];
}

export const PRODUCTION_LIFECYCLE_STAGES: readonly ProductionLifecycleStageEntry[] = [
  {
    id: "story-script",
    stepNumber: 1,
    label: { ko: "기획 · 대본 · 콘티", en: "Story · Script · Storyboard" },
    scope: { ko: "세계관 바이블, 복선 대장, 개연성 진단, 컷 콘티", en: "World bible, foreshadow ledger, plausibility QA & boards" },
    primaryHref: "/about/technology/story-benchmarks",
    peerDomainIds: ["story", "ai"],
    granularSuiteIds: ["ai-assist"],
  },
  {
    id: "draw-3d",
    stepNumber: 2,
    label: { ko: "작화 · 3D 에셋/배경/포즈", en: "Drawing · 3D Assets, Sets & Pose" },
    scope: { ko: "브러시·필터, 3D 배경·VRM 포즈, 소재 마켓, 로컬 GPU", en: "Brushes, filters, 3D sets & poses, asset markets & runtime" },
    primaryHref: "/about/technology/3d-benchmarks",
    peerDomainIds: ["3d", "market", "runtime"],
    granularSuiteIds: ["brushes", "filters", "3d-studio"],
  },
  {
    id: "collab-plaza-sourcing",
    stepNumber: 3,
    label: { ko: "협업 · 실시간 가상 광장/글로벌 인력 소싱", en: "Collab · Virtual Plaza & Global Sourcing" },
    scope: { ko: "Yjs CRDT 동시 편집, 분업 RBAC, 가상 광장, 포지션·인재 협업", en: "Yjs CRDT live editing, division RBAC, virtual plaza & global staffing" },
    primaryHref: "/about/technology/collab-benchmarks",
    peerDomainIds: ["collab", "virtual-office"],
    granularSuiteIds: ["collab-office"],
  },
  {
    id: "qa-rights-bom",
    stepNumber: 4,
    label: { ko: "검수 · 저작권/Rights BOM 검증", en: "QA · Copyright & Rights BOM" },
    scope: { ko: "세로 핀 검수, 버전 비교, 상업 권리 BOM 출고 차단, AI 이력 증빙", en: "Pin review, version diff, fail-closed Rights BOM & AI provenance" },
    primaryHref: "/about/technology/publish-benchmarks",
    peerDomainIds: ["publish", "ai", "collab"],
    granularSuiteIds: ["ai-assist", "collab-office"],
  },
  {
    id: "lettering-l10n",
    stepNumber: 5,
    label: { ko: "식자 · 다국어 현지화", en: "Lettering · Multi-Language L10n" },
    scope: { ko: "불리언 말풍선, 한중일 금칙·세로쓰기, SFX 변형, 다국어 리플로 QA", en: "Boolean balloons, CJK Kinsoku/vertical, SFX warp & L10n reflow QA" },
    primaryHref: "/about/technology/lettering-benchmarks",
    peerDomainIds: ["lettering"],
    granularSuiteIds: ["filters"],
  },
  {
    id: "delivery-serial-ops",
    stepNumber: 6,
    label: { ko: "납품 관리 · 연재 관리 · 이슈 관리", en: "Delivery · Serialization & Issue Ops" },
    scope: { ko: "말풍선 회피 안전 슬라이스, 다채널 납품 팩, 연재 캘린더·회차 이슈 추적", en: "Safe auto-slicing, multi-channel packs, release calendar & issue tracking" },
    primaryHref: "/about/technology/publish-benchmarks",
    peerDomainIds: ["publish", "collab"],
    granularSuiteIds: ["collab-office"],
  },
  {
    id: "ops-fandom-auto",
    stepNumber: 7,
    label: { ko: "운영 · 팬덤 데이터 분석 · 수익화 · 크리에이터 자동화", en: "Ops · Fandom Analytics · Monetization & Automation" },
    scope: { ko: "리텐션·팬덤 지표, 수수료·멤버십·IP 딜룸, 원클릭·조건부 배치 자동화", en: "Retention analytics, creator revenue/IP VDR & end-to-end automation" },
    primaryHref: "/about/technology/automation-benchmarks",
    peerDomainIds: ["monetization", "automation", "runtime"],
    granularSuiteIds: ["ai-assist"],
  },
];

export const BENCHMARK_PEER_DOMAIN_CATALOG: readonly BenchmarkPeerDomainEntry[] = [
  {
    id: "3d",
    path: "/about/technology/3d-benchmarks",
    label: { ko: "3D 보조 · 포즈 · 배경", en: "3D Assist, Posing & Sets" },
    summary: { ko: "웹툰 3D 보조 11종, AI 3D 공장, DCC/CAD 19종 상호 비교", en: "19 webtoon 3D assist, posing, AI factory and DCC peers" },
    serviceCount: 19,
    axisCount: 10,
    spectrumDomain: "3d",
    samplePeers: "Tooning Plus · CSP 3D · VRoid · ABLER · Snaptoon · DesignDoll",
    roleIds: ["solo", "bg3d-pose"],
    lifecycleStageIds: ["draw-3d"],
  },
  {
    id: "ai",
    path: "/about/technology/ai-benchmarks",
    label: { ko: "AI 보조 · 생성 · 권리", en: "AI Assist & Generation" },
    summary: { ko: "웹툰·편집기·노드 AI와 오프라인 3D 공장 9종 대조", en: "9 webtoon, editor, node and 3D factory AI tools compared" },
    serviceCount: 9,
    axisCount: 8,
    spectrumDomain: "character",
    samplePeers: "Tooning AI · Gentoon · Plotr AI · CSP Assist · Firefly · ComfyUI",
    roleIds: ["solo", "writer", "line-color"],
    lifecycleStageIds: ["story-script", "qa-rights-bom"],
  },
  {
    id: "story",
    path: "/about/technology/story-benchmarks",
    label: { ko: "스토리 · 세계관 · 콘티", en: "Story, Lore & Storyboard" },
    summary: { ko: "타임라인·바이블·개연성 점검·시각 콘티 9종 비교", en: "9 plotting, worldbuilding, manuscript and storyboard peers" },
    serviceCount: 9,
    axisCount: 8,
    spectrumDomain: "character",
    samplePeers: "Plottr · Campfire · World Anvil · NovelCrafter · Scrivener · Obsidian · Boords",
    roleIds: ["solo", "writer", "pd-editor"],
    lifecycleStageIds: ["story-script"],
  },
  {
    id: "lettering",
    path: "/about/technology/lettering-benchmarks",
    label: { ko: "식자 · 말풍선 · SFX · 현지화", en: "Lettering, SFX & Localization" },
    summary: { ko: "벡터 말풍선·금칙처리·SFX·다국어 리플로 8종 비교", en: "8 comic lettering, typography, SFX and L10n tools" },
    serviceCount: 8,
    axisCount: 8,
    spectrumDomain: "draw",
    samplePeers: "CSP · Photoshop · InDesign · Canva · Affinity · MediBang · Procreate",
    roleIds: ["solo", "writer", "line-color"],
    lifecycleStageIds: ["lettering-l10n"],
  },
  {
    id: "collab",
    path: "/about/technology/collab-benchmarks",
    label: { ko: "실시간 협업 · 핀 리뷰 · 이슈 관리", en: "Realtime Collab, Review & Issue Ops" },
    summary: { ko: "세로 핀 검수·CRDT 동기화·분업 권한·회차 이슈 7종 비교", en: "7 vertical pin review, CRDT, division RBAC and issue-ops tools" },
    serviceCount: 7,
    axisCount: 8,
    spectrumDomain: "collab",
    samplePeers: "Creco · Figma · Frame.io · Notion/Plotr · ShotGrid · Google Drive",
    roleIds: ["writer", "line-color", "pd-editor"],
    lifecycleStageIds: ["collab-plaza-sourcing", "qa-rights-bom", "delivery-serial-ops"],
  },
  {
    id: "publish",
    path: "/about/technology/publish-benchmarks",
    label: { ko: "출판 납품 · 연재 관리 · Rights BOM", en: "Publishing Delivery, Serial Ops & Rights BOM" },
    summary: { ko: "안전 슬라이싱·플랫폼 규격·연재 캘린더·출처 영수증 7종 비교", en: "7 slicing, multi-channel delivery, release calendar and provenance tools" },
    serviceCount: 7,
    axisCount: 8,
    spectrumDomain: "market",
    samplePeers: "Croppy · CSP Export · Photoshop Slice · Platform Upload · C2PA · Notion QA",
    roleIds: ["solo", "pd-editor"],
    lifecycleStageIds: ["qa-rights-bom", "delivery-serial-ops"],
  },
  {
    id: "runtime",
    path: "/about/technology/runtime-benchmarks",
    label: { ko: "성능 · 오프라인 · 로컬 GPU", en: "Runtime, Offline & Local GPU" },
    summary: { ko: "WASM64·WebGPU·OPFS·멀티기기·Ollama 런타임 8종", en: "8 native and browser runtime, offline and local GPU stacks" },
    serviceCount: 8,
    axisCount: 8,
    spectrumDomain: "draw",
    samplePeers: "CSP Native · Procreate · Photopea · Figma · Blender · Krita · ibisPaint",
    roleIds: ["solo", "line-color", "bg3d-pose"],
    lifecycleStageIds: ["draw-3d", "ops-fandom-auto"],
  },
  {
    id: "market",
    path: "/about/technology/market-benchmarks",
    label: { ko: "소재 마켓플레이스", en: "Asset Marketplaces" },
    summary: { ko: "웹툰·3D 소재 라이선스·CC0·삽입 호환성 8종 비교", en: "8 webtoon and 3D asset marketplaces compared" },
    serviceCount: 8,
    axisCount: 8,
    spectrumDomain: "market",
    samplePeers: "ACON3D · CSP ASSETS · Snaptoon · VRoid Hub · BOOTH · Fab · Poly Haven",
    roleIds: ["solo", "bg3d-pose"],
    lifecycleStageIds: ["draw-3d"],
  },
  {
    id: "monetization",
    path: "/about/technology/monetization-benchmarks",
    label: { ko: "운영 · 팬덤 분석 · 수익화 · IP 딜룸", en: "Ops, Fandom Analytics, Monetization & IP VDR" },
    summary: { ko: "수수료 투명성·팬덤 리텐션 분석·멤버십·IP VDR 8종 비교", en: "8 creator monetization, fandom retention, commerce and IP ecosystems" },
    serviceCount: 8,
    axisCount: 8,
    spectrumDomain: "market",
    samplePeers: "Postype · Patreon · FANBOX · Gumroad · ACON3D · BOOTH · Webtoon Canvas",
    roleIds: ["solo", "writer", "pd-editor"],
    lifecycleStageIds: ["ops-fandom-auto"],
  },
  {
    id: "automation",
    path: "/about/technology/automation-benchmarks",
    label: { ko: "제작자 자동화 · 오토파일럿", en: "Creator Automation & Pipelines" },
    summary: { ko: "대본→콘티·3D 매크로·자동 밑색·배치 자동화 7종", en: "7 storyboard autopilot, macro and end-to-end automation peers" },
    serviceCount: 7,
    axisCount: 8,
    spectrumDomain: "character",
    samplePeers: "Tooning AI · Dashtoon · ComicAI · Lore Machine · StoryboardHero · CSP Action",
    roleIds: ["solo", "writer", "line-color", "bg3d-pose"],
    lifecycleStageIds: ["ops-fandom-auto"],
  },
  {
    id: "virtual-office",
    path: "/about/technology/virtual-office-benchmarks",
    label: { ko: "실시간 가상 광장 · 인력 소싱 오피스", en: "Virtual Plaza & Global Sourcing Office" },
    summary: { ko: "공간 존재감·근접 음성·실시간 원고 연동·팀 합류 6종 비교", en: "6 virtual office, spatial voice, plaza and live team collaboration tools" },
    serviceCount: 6,
    axisCount: 8,
    spectrumDomain: "collab",
    samplePeers: "Gather · ZEP · SoWork · Discord/Huddle · FigJam/Miro",
    roleIds: ["pd-editor"],
    lifecycleStageIds: ["collab-plaza-sourcing"],
  },
];

export const CREATOR_BENCHMARK_ROLES: readonly CreatorBenchmarkRoleFocus[] = [
  {
    id: "all",
    label: { ko: "전체 직군 보기", en: "All Roles" },
    shortHint: { ko: "11대 상호 비교 + 5대 코드 실측", en: "All 11 peer domains + 5 suites" },
    summary: {
      ko: "모든 창작 공정에 걸친 11대 서비스 상호 비교와 5대 코드 실측 벤치마크를 전체 확인합니다.",
      en: "Viewing all 11 peer-to-peer benchmark domains and 5 code-grounded technical suites.",
    },
    granularSuiteIds: ["brushes", "filters", "collab-office", "3d-studio", "ai-assist"],
  },
  {
    id: "solo",
    label: { ko: "1인 작가", en: "Solo Creator" },
    shortHint: { ko: "기획→작화→식자→출고 전 과정", en: "End-to-end solo workflow" },
    summary: {
      ko: "1인 연재 마감 시간을 줄이는 스토리·식자·출판 Rights BOM·로컬 GPU·제작자 자동화·3D 보조를 우선 강조합니다.",
      en: "Highlights story, lettering, preflight Rights BOM, runtime, creator automation, 3D assist and brush suites for solo authors.",
    },
    granularSuiteIds: ["brushes", "3d-studio", "ai-assist"],
  },
  {
    id: "writer",
    label: { ko: "글·스토리 작가", en: "Story Writer" },
    shortHint: { ko: "세계관·대본·식자·수익화", en: "Lore, scripts, lettering & IP" },
    summary: {
      ko: "세계관 바이블·개연성 점검·대사 식자·협업 검수·수익화 IP 딜룸·자동화 콘티 영역을 우선 강조합니다.",
      en: "Highlights worldbuilding, continuity, lettering, collaboration, creator monetization and storyboard automation.",
    },
    granularSuiteIds: ["collab-office", "ai-assist"],
  },
  {
    id: "line-color",
    label: { ko: "선화·채색 어시", en: "Ink & Color Asst." },
    shortHint: { ko: "브러시·필터·밑색·런타임", en: "Brushes, filters, flatting & speed" },
    summary: {
      ko: "브러시·필터 코드 실측, 로컬 ₩0 밑색·자동화 매크로, 멀티기기 런타임, 식자·협업 리뷰를 우선 강조합니다.",
      en: "Highlights brush and filter code suites, local auto-flatting, deterministic macros, runtime performance and review sync.",
    },
    granularSuiteIds: ["brushes", "filters", "ai-assist"],
  },
  {
    id: "bg3d-pose",
    label: { ko: "3D 배경·포즈", en: "3D & Pose Artist" },
    shortHint: { ko: "3D 19종·CAD·소재 마켓", en: "19 3D peers, CAD & markets" },
    summary: {
      ko: "3D 보조 19종 상호 비교, 3D/CAD/조형 15항목 코드 실측, 소재 마켓, WASM64/WebGPU 런타임, 3D 배치 매크로를 강조합니다.",
      en: "Highlights 19-tool 3D peer comparisons, 3D/CAD code audits, asset marketplaces, runtime memory and 3D stage macros.",
    },
    granularSuiteIds: ["3d-studio"],
  },
  {
    id: "pd-editor",
    label: { ko: "PD·편집자", en: "PD & Editor" },
    shortHint: { ko: "검수·출판 권리·정산·오피스", en: "Review, Rights BOM, IP & office" },
    summary: {
      ko: "실시간 핀 검수·분업 OS, 출판 프리플라이트·Rights BOM, 수익화·IP 딜룸, 가상 오피스, 세계관 연속성을 우선 강조합니다.",
      en: "Highlights pin review, publishing preflight Rights BOM, monetization IP VDRs, virtual offices and story continuity.",
    },
    granularSuiteIds: ["collab-office", "ai-assist"],
  },
];

export const BENCHMARK_TOTAL_OVERVIEW_PAGES = 3; // drawing-compare, /about/compare, /compare/studio
export const BENCHMARK_TOTAL_HUB_PAGES = 1; // /about/technology/benchmarks
