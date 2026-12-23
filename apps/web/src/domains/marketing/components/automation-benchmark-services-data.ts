/**
 * 제작자 자동화·원클릭 파이프라인·오토파일럿 서비스 7종(외부 6종 + ToonStudio 자체 포지션) 프로필 데이터.
 *
 * - 공식 문서·기능 확인 기준 상대 평가(0~5)이며, 미실측 시간 단축 배수를 꾸며내지 않는다.
 * - 결정적 매크로(CSP Auto Action)와 생성형 원클릭 스튜디오(Dashtoon, ComicAI 등)의 성격 차이를 분명히 나눈다.
 */

import type { DomainServiceProfile } from "./domain-peer-benchmark-types";

export const AUTOMATION_BENCHMARK_SERVICES: readonly DomainServiceProfile[] = [
  {
    id: "tooning-ai-auto",
    name: "Tooning AI (투닝)",
    nameEn: "Tooning AI",
    shortName: "Tooning AI",
    categoryId: "webtoon-autopilot",
    roleBadge: { ko: "한국 웹툰 콘티·장면 자동 조합", en: "Korean Webtoon Auto-Staging" },
    summary: {
      ko: "대본·프롬프트에서 한국 웹툰 문법에 맞춘 컷 배분, 캐릭터 표정·포즈, 배경 에셋과 말풍선 초안을 브라우저에서 빠르게 조합합니다.",
      en: "Browser webtoon assistant turning scripts into vertical cuts, character poses, backgrounds and draft speech bubbles.",
    },
    strengths: {
      ko: "한국어 대본 이해와 컷별 캐릭터·배경 배치 자동화가 간편해 비전공자·글 작가도 초안 콘티를 빠르게 시각화할 수 있습니다.",
      en: "Smooth Korean script-to-cut assembly with ready-made character poses and vertical framing.",
    },
    limits: {
      ko: "세밀한 수동 선화·밑색 레이어 제어, 3D 매크로 조건 분기, 출고 Rights BOM 검증 같은 후반 프로 공정 자동화는 제한적입니다.",
      en: "Limited fine-grained ink/flatting layer automation, conditional batch macros and Rights BOM export gates.",
    },
    bestPairing: {
      ko: "초기 에피소드 콘티 프로토타이핑 및 교육·기획 시안 빠르게 만들기",
      en: "Rapid Korean webtoon rough prototypes and pitch storyboards",
    },
    pricing: { ko: "무료 + 개인/팀 구독 · 크레딧", en: "Freemium + subscriptions / credits" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://tooning.io",
    scores: {
      "script-to-storyboard": 4, "staging-3d-auto": 3, "flatting-color-auto": 2, "lettering-slice-auto": 3,
      "deterministic-macro": 2, "human-editability": 3, "rights-zero-fee-safety": 2, "end-to-end-pipeline": 3,
    },
  },
  {
    id: "dashtoon-studio",
    name: "Dashtoon Studio",
    shortName: "Dashtoon",
    categoryId: "webtoon-autopilot",
    roleBadge: { ko: "캐릭터 일관성·생성형 웹툰 스튜디오", en: "Character-Consistent AI Comic Studio" },
    summary: {
      ko: "학습된 캐릭터 일관성 라이브러리와 컷 단위 생성·편집 보드를 결합해 스토리보드에서 컬러 웹툰 에피소드까지 빠르게 생성하는 플랫폼입니다.",
      en: "End-to-end AI comic studio pairing persistent character models with panel generation and sequential layout tools.",
    },
    strengths: {
      ko: "고정 캐릭터 외형을 유지하면서 다수 컷을 컬러로 생성하고 컷 배치·말풍선까지 한 화면에서 빠르게 조립합니다.",
      en: "Fast end-to-end panel generation with character consistency models and integrated episode assembly.",
    },
    limits: {
      ko: "전면 생성형 기반이라 작가 수작업 선화·레이어 분리 유지가 어렵고, 크레딧 과금 및 플랫폼 AI 저작권 정책 제약이 따릅니다.",
      en: "Generative-first workflow lacks clean hand-drawn ink/flatting layer separation and incurs credit costs plus AI policy limits.",
    },
    bestPairing: {
      ko: "AI 허용 채널용 초고속 파일럿 에피소드 제작 및 시각 피치 덱",
      en: "Rapid full-color pilot episodes for AI-permissive publishing channels",
    },
    pricing: { ko: "무료 체험 + 크레딧 구독", en: "Free trial + credit-based plans" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://dashtoon.com",
    scores: {
      "script-to-storyboard": 5, "staging-3d-auto": 1, "flatting-color-auto": 4, "lettering-slice-auto": 3,
      "deterministic-macro": 1, "human-editability": 2, "rights-zero-fee-safety": 1, "end-to-end-pipeline": 4,
    },
  },
  {
    id: "comic-ai",
    name: "ComicAI",
    shortName: "ComicAI",
    categoryId: "webtoon-autopilot",
    roleBadge: { ko: "텍스트→캐릭터·패널·말풍선 자동 생성", en: "Text-to-Panel Comic Generator" },
    summary: {
      ko: "짧은 줄거리나 대본을 입력하면 캐릭터 설정, 컷 구성, 패널 이미지, 말풍선을 단계별 마법사로 자동 생성하는 웹 도구입니다.",
      en: "Guided web wizard turning story prompts into characters, multi-panel artwork and placed speech bubbles.",
    },
    strengths: {
      ko: "그림 경험이 없는 사용자도 몇 번의 클릭으로 캐릭터와 연속 컷 만화 초안을 빠르게 얻을 수 있습니다.",
      en: "Very low learning curve for turning short stories into multi-panel visual drafts in minutes.",
    },
    limits: {
      ko: "세로 웹툰 정밀 연출, 3D 배경 카메라 통제, 비파괴 레이어 수정, 다채널 안전 슬라이싱 및 상업 권리 BOM은 미지원입니다.",
      en: "Lacks vertical webtoon pacing precision, 3D camera staging, layered editing, safe slicing and Rights BOM.",
    },
    bestPairing: {
      ko: "가벼운 아이디어를 짧은 코믹 시안으로 빠르게 시각화할 때 사용",
      en: "Quick concept comics and lightweight visual story sketches",
    },
    pricing: { ko: "무료 마나(크레딧) + 월 구독", en: "Free starter credits + monthly tiers" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://comicai.ai",
    scores: {
      "script-to-storyboard": 4, "staging-3d-auto": 0, "flatting-color-auto": 3, "lettering-slice-auto": 2,
      "deterministic-macro": 1, "human-editability": 2, "rights-zero-fee-safety": 1, "end-to-end-pipeline": 3,
    },
  },
  {
    id: "lore-machine",
    name: "Lore Machine",
    shortName: "Lore Machine",
    categoryId: "story-visual-auto",
    roleBadge: { ko: "장편 대본→세계관·스토리보드 시각화", en: "Long-Text to Storyboard & Lore Visuals" },
    summary: {
      ko: "긴 소설·시나리오 텍스트를 분석해 인물·장소·장면 스토리보드 카드를 자동 추출하고 일관된 비주얼 바이블로 묶는 자동화 서비스입니다.",
      en: "Transforms long-form prose and scripts into illustrated character sheets, world cards and visual storyboards.",
    },
    strengths: {
      ko: "긴 원고에서 핵심 장면과 등장인물을 자동 분해해 초기 프리비즈(Pre-vis)와 피치 바이블을 만드는 속도가 빠릅니다.",
      en: "Excels at parsing long manuscripts into coherent pre-visualization boards and pitch bibles.",
    },
    limits: {
      ko: "웹툰 본편 작화(선화·밑색·말풍선 식자·세로 슬라이싱)와 결정적 로컬 배치 매크로 영역은 다루지 않습니다.",
      en: "Pre-vis focused; does not execute 2D flatting, comic lettering, vertical slicing or deterministic layer macros.",
    },
    bestPairing: {
      ko: "웹소설→웹툰 각색 초기 단계의 장면 분해 및 비주얼 피치 자료 제작",
      en: "Early-stage web-novel adaptation pre-visualization and IP pitch decks",
    },
    pricing: { ko: "크레딧 기반 월 구독", en: "Credit-based monthly subscription" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://www.loremachine.world",
    scores: {
      "script-to-storyboard": 5, "staging-3d-auto": 1, "flatting-color-auto": 1, "lettering-slice-auto": 0,
      "deterministic-macro": 1, "human-editability": 2, "rights-zero-fee-safety": 2, "end-to-end-pipeline": 2,
    },
  },
  {
    id: "storyboard-hero",
    name: "StoryboardHero",
    shortName: "StoryboardHero",
    categoryId: "story-visual-auto",
    roleBadge: { ko: "대본→샷 리스트·애니매틱 자동화", en: "Script-to-Shotlist & Animatic Auto" },
    summary: {
      ko: "영상·광고 브리프와 대본을 입력하면 샷 리스트, 카메라 구도 설명, 컷 이미지와 애니매틱 PDF/영상을 자동 구성하는 도구입니다.",
      en: "Automates video shot lists, camera angle notes, storyboard frames and client-ready animatic exports from briefs.",
    },
    strengths: {
      ko: "대본에서 샷 리스트·카메라 앵글·장면 전환 타이밍까지 구조화된 스토리보드 문서를 빠르게 산출합니다.",
      en: "Strong structured script-to-shotlist automation and clean PDF/animatic presentation exports.",
    },
    limits: {
      ko: "가로 영상 광고·프리프로덕션 중심이라 세로 웹툰 3D 스테이징, 밑색 자동화, 말풍선 식자·슬라이싱과는 거리가 있습니다.",
      en: "Horizontal video production focus with no 3D webtoon staging, ink flatting, comic lettering or vertical slicing.",
    },
    bestPairing: {
      ko: "웹툰 PV·예고편·모션 컷츠 기획 단계의 샷 리스트 및 애니매틱 초안",
      en: "Webtoon trailer, PV and motion-clip shot lists and animatic drafts",
    },
    pricing: { ko: "무료 체험 + 월 구독", en: "Free trial + monthly plans" },
    platform: { ko: "웹 브라우저", en: "Web browser" },
    officialUrl: "https://storyboardhero.ai",
    scores: {
      "script-to-storyboard": 5, "staging-3d-auto": 1, "flatting-color-auto": 0, "lettering-slice-auto": 0,
      "deterministic-macro": 2, "human-editability": 3, "rights-zero-fee-safety": 2, "end-to-end-pipeline": 2,
    },
  },
  {
    id: "csp-auto-action",
    name: "Clip Studio Auto Action",
    shortName: "CSP Auto Action",
    categoryId: "deterministic-macro",
    roleBadge: { ko: "결정적 레이어·필터·출고 매크로 표준", en: "Deterministic Layer & Export Macro Standard" },
    summary: {
      ko: "작가가 기록한 레이어 생성, 선화 보정, 채색 준비, 톤·필터 적용, 일괄 내보내기 절차를 100% 결정적으로 반복 실행하는 매크로 엔진입니다.",
      en: "Battle-tested deterministic macro recorder automating layer setup, ink prep, tonal effects and batch export steps.",
    },
    strengths: {
      ko: "AI 저작권 우려나 추가 크레딧 없이 작가의 정확한 작업 순서를 100% 재현하며 CSP Assets의 수천 개 커뮤니티 액션 생태계가 방대합니다.",
      en: "Zero AI copyright risk, zero credit fees, 100% repeatable layer steps and a vast community auto-action library.",
    },
    limits: {
      ko: "선형 녹화 매크로 중심이라 대본→3D 스테이징→다국어 리플로→Rights BOM 차단까지 잇는 공정 간 조건 분기 오케스트레이션은 수동 연결이 필요합니다.",
      en: "Linear command recorder without cross-stage conditional orchestration spanning scripts, 3D staging, localization and Rights BOM.",
    },
    bestPairing: {
      ko: "본편 작화 중 반복되는 레이어 세팅·마감 필터·톤 정리를 원클릭으로 단축",
      en: "One-click deterministic layer setup, ink cleanup and finishing steps inside CSP",
    },
    pricing: { ko: "CSP 라이선스 포함 (₩0 추가 비용)", en: "Included in CSP (zero extra fee)" },
    platform: { ko: "Windows · macOS · iPad · Android", en: "Windows · macOS · iPad · Android" },
    officialUrl: "https://www.clipstudio.net",
    scores: {
      "script-to-storyboard": 0, "staging-3d-auto": 2, "flatting-color-auto": 3, "lettering-slice-auto": 3,
      "deterministic-macro": 5, "human-editability": 5, "rights-zero-fee-safety": 5, "end-to-end-pipeline": 2,
    },
  },
  {
    id: "toonstudio",
    name: "ToonStudio (자체 포지션)",
    nameEn: "ToonStudio (Self-Position)",
    shortName: "ToonStudio",
    categoryId: "self",
    isSelfPosition: true,
    roleBadge: { ko: "비파괴 공정 자동화 + 결정적 배치 + Rights BOM", en: "Non-Destructive Stage Automation + Rights BOM" },
    summary: {
      ko: "대본→콘티 파이프라인, 3D 씬 매크로·6패스 선화 추출, ₩0 로컬 WebGPU/Watershed 밑색, 다국어 말풍선 리플로, 안전 슬라이싱·Rights BOM을 갖추고, 반복 조작은 오토 액션으로 여러 페이지에 한 번에 적용합니다.",
      en: "Covers storyboard pipelines, 3D episode macros, 6-pass lineart, zero-fee local WebGPU/Watershed flatting, multilingual reflow and safe slicing + Rights BOM, with Auto Actions replaying repeated edits across pages.",
    },
    strengths: {
      ko: "작가의 선화와 편집 권리를 덮어쓰지 않는 결정적·비파괴 자동화(₩0 로컬)를 우선해 저작권 안전성과 전 공정 연결성을 동시에 확보합니다.",
      en: "Prioritizes zero-fee deterministic non-destructive automation that preserves hand-drawn layers while linking every production stage.",
    },
    limits: {
      ko: "프롬프트 한 줄로 전체 컬러 컷을 자동 생성하는 생성형 원클릭 앱(Dashtoon·ComicAI)과 달리 작가의 구도·선화 개입을 기본 전제로 삼습니다.",
      en: "By design requires creator art direction rather than one-prompt fully generated comics like Dashtoon or ComicAI.",
    },
    bestPairing: {
      ko: "작화 품질과 저작권 통제를 지키면서 반복 공정(3D 추출·밑색·식자·슬라이싱) 시간을 줄이려는 연재 팀",
      en: "Serial teams cutting repetitive staging, flatting, lettering and slicing toil without giving up authorship or IP safety",
    },
    pricing: { ko: "로컬 결정적 자동화 ₩0 · 외부 AI 선택 BYOK", en: "₩0 local deterministic macros · optional BYOK AI" },
    platform: { ko: "웹 브라우저 · PWA · 데스크톱 셸", en: "Web browser · PWA · Desktop shell" },
    officialUrl: "https://www.toonstudio.cloud",
    scores: {
      "script-to-storyboard": 4, "staging-3d-auto": 5, "flatting-color-auto": 5, "lettering-slice-auto": 5,
      "deterministic-macro": 3, "human-editability": 5, "rights-zero-fee-safety": 5, "end-to-end-pipeline": 5,
    },
  },
];
