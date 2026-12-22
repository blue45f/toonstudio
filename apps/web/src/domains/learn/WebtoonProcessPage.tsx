import { ArrowRight, CalendarClock, CheckCircle2, ChevronDown, ClipboardCheck, Compass, Download, Layers3, Route, ShieldCheck, Users, Workflow, type LucideIcon } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";

import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import { cn } from "@/shared/lib/utils";
import {
  DEFAULT_WEBTOON_ONBOARDING_SELECTION, WEBTOON_CADENCES, WEBTOON_ONBOARDING_GOALS,
  WEBTOON_STARTING_POINTS, WEBTOON_TEAM_MODELS, buildWebtoonOnboardingPlan, webtoonOnboardingStartHref,
  type WebtoonCadenceId, type WebtoonOnboardingGoalId, type WebtoonOnboardingSelection,
  type WebtoonStartingPointId, type WebtoonTeamModelId,
} from "@/shared/lib/webtoon-production-onboarding";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { LearnSceneHead } from "./LearnSceneHead";
import { LearningReferenceLayout } from "./LearningReferenceLayout";
import { buildWebtoonProcessCsv, downloadWebtoonProcessCsv, parseProcessGuideViewParam, parseProductionModelParam, type ProcessGuideView } from "./webtoon-process-csv";
import { WebtoonProcessToolchain } from "./WebtoonProcessToolchain";
import { WebtoonProductionSupportGuide } from "./WebtoonProductionSupportGuide";
import {
  WEBTOON_APPROVAL_GATES, WEBTOON_EPISODE_PIPELINE, WEBTOON_LIFECYCLE_PHASES,
  WEBTOON_PROCESS_REFERENCES, WEBTOON_PRODUCTION_MODELS, WEBTOON_ROLLING_PIPELINE,
  type WebtoonLifecyclePhase, type WebtoonLifecyclePhaseId, type WebtoonProductionModelId,
} from "./webtoon-production-guide";

const locationHash = () => (typeof window === "undefined" ? "" : window.location.hash);

function guideViewFromLocationHash(): ProcessGuideView {
  const hash = locationHash();
  if (hash === "#episode-pipeline" || hash === "#site-production-support" || hash.startsWith("#episode-stage-")) return "episode";
  if (hash === "#rolling-pipeline") return "rolling";
  if (hash === "#production-onboarding") return "onboarding";
  return "lifecycle";
}

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70";
const pressMotion = "transition-colors enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";
const primaryBtnClass = cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-bold text-on-accent hover:bg-accent-2", pressMotion, focusRing);

const GUIDE_VIEWS: readonly { id: ProcessGuideView; label: string; caption: string; icon: LucideIcon }[] = [
  { id: "lifecycle", label: "작품 생애주기", caption: "권리 확인부터 완결 이후까지", icon: Workflow },
  { id: "episode", label: "회차 제작", caption: "대본·콘티·작화·QA 14단계", icon: Layers3 },
  { id: "rolling", label: "병렬 연재 운영", caption: "롤링 회차·게이트·버퍼 관리", icon: CalendarClock },
  { id: "onboarding", label: "내 제작 트랙", caption: "현재 자료로 프로젝트 생성", icon: Compass },
];

const STAGE_GALLERY: readonly { step: string; title: string; goal: string; chips: readonly string[]; art: string; view: ProcessGuideView }[] = [
  { step: "01", title: "기획 · 스토리 설계", goal: "권리·콘셉트·시리즈 바이블 확정", chips: ["IP·권리", "바이블"], art: "/brand/atelier-editorial/ai-mode-story-process.webp", view: "lifecycle" },
  { step: "02", title: "콘티 · 3단계 작화", goal: "대본·콘티 잠금 뒤 선화·채색 전환", chips: ["대본 잠금", "선화·채색"], art: "/brand/atelier-editorial/pipeline-three-stage-transform.webp", view: "episode" },
  { step: "03", title: "공정 인계 · 협업", goal: "배경·채색·식자 파일 규칙으로 인계", chips: ["파일 규칙", "역할 분담"], art: "/brand/atelier-editorial/flow-team-03-handoff.webp", view: "episode" },
  { step: "04", title: "병렬 회차 · 검수", goal: "승인 게이트로 여러 회차 병목 관리", chips: ["롤링 보드", "승인 게이트"], art: "/brand/atelier-editorial/flow-team-02-review.webp", view: "rolling" },
  { step: "05", title: "QA · 연재 공개", goal: "모바일 QA 후 예약 공개·아카이브", chips: ["모바일 QA", "납품·회고"], art: "/brand/atelier-editorial/flow-team-06-mobile.webp", view: "onboarding" },
];

const PRODUCTION_MODEL_META: Readonly<Record<WebtoonProductionModelId, { art: string; caption: string }>> = {
  solo: { art: "/brand/atelier-editorial/home-daylight-desk.webp", caption: "시간대·체크리스트로 공정 분리" },
  "creator-assistant": { art: "/brand/atelier-editorial/flow-team-01-drawing.webp", caption: "메인 작가 결정, 공정별 분담" },
  studio: { art: "/brand/atelier-editorial/studio-live-collab-desk.webp", caption: "직무 파이프라인과 단계별 잠금" },
  "platform-global": { art: "/brand/atelier-editorial/export-webtoon-platform.webp", caption: "제작·편집·현지화·론칭 동시 운영" },
};

const LIFECYCLE_GROUPS: readonly { stage: WebtoonLifecyclePhase["stage"]; art: string; goal: string }[] = [
  { stage: "개발", art: "/brand/atelier-editorial/start-story-planning.webp", goal: "권리·전략·바이블·시즌 구조 확정" },
  { stage: "제작 준비", art: "/brand/atelier-editorial/pipeline-three-stage-transform.webp", goal: "비주얼 기준·계약·선행 버퍼 확보" },
  { stage: "론칭", art: "/brand/atelier-editorial/export-webtoon-platform.webp", goal: "패키징·예약 회차·공개 직후 QA" },
  { stage: "연재 운영", art: "/brand/atelier-editorial/flow-team-02-review.webp", goal: "병렬 회차·버퍼·휴재·복귀 관리" },
  { stage: "완결 이후", art: "/brand/atelier-editorial/export-archive.webp", goal: "정산·원본 보관·현지화·IP 확장" },
];

const LIFECYCLE_GOALS: Readonly<Record<WebtoonLifecyclePhaseId, string>> = {
  rights: "원작·유통·2차 권리 범위 사전 확정", strategy: "연재 목표·분량·주기·예산 가설 수립",
  concept: "로그라인·갈등·독자 약속 1장 정리", bible: "세계관·캐릭터·복선·비주얼 기준 고정",
  season: "시즌 아크·회차 목표·엔딩 훅 배치", visual: "반복 가능한 캐릭터·배경·채색 기준 확정",
  pilot: "샘플 회차로 제작 시간·플랫폼 적합 검증", contract: "마감·검수·정산·권한·팀 RACI 확정",
  preproduction: "표준 폴더·게이트 구축과 선행 버퍼 확보", launch: "썸네일·예약 회차·공개 직후 QA 준비",
  serialization: "롤링 보드로 버퍼·병목·휴재 함께 운영", archive: "정산·원본 보관과 현지화·IP 확장 정리",
};

const EPISODE_TRACKS = [
  { range: "01–04", title: "기획 · 대본 잠금", goal: "스토리 수정 조기 차단", art: "/brand/atelier-editorial/start-cut-storyboard.webp" },
  { range: "05–07", title: "콘티 · 공정 배정", goal: "모바일 연출 승인 뒤 담당 배정", art: "/brand/atelier-editorial/flow-team-03-handoff.webp" },
  { range: "08–11", title: "배경 · 선화 · 채색 · 식자", goal: "완료 컷부터 순차 병행 제작", art: "/brand/atelier-editorial/production-ink-stage.webp" },
  { range: "12–14", title: "통합 QA · 납품 · 회고", goal: "출판 점검 뒤 공개·반응 반영", art: "/brand/atelier-editorial/flow-team-06-mobile.webp" },
] as const;

const EPISODE_GOALS: Readonly<Record<string, string>> = {
  brief: "회차 기능과 엔딩 훅 정의", beats: "사건·정보·감정 순서 배치",
  script: "장면·대사·연출 의도 문서화", "script-lock": "작화 전 스토리·컷 수 잠금",
  storyboard: "컷·카메라·스크롤 리듬 설계", "storyboard-lock": "모바일 연출·작화 비용 승인",
  breakdown: "컷별 공정·담당자·마감 배정", layout: "공간·투시·카메라·조명 기준화",
  line: "포즈·표정 검수 뒤 선화 잠금", color: "팔레트·환경광으로 회차 톤 통일",
  "post-lettering": "조명·효과와 말풍선 가독성 완성", qa: "스토리·스크롤·규격·권리 최종 점검",
  delivery: "플랫폼 패키지 납품·예약 공개", feedback: "즉시 수정과 다음 회차 개선 분리",
};

const ROLLING_HIGHLIGHTS = [
  { art: "/brand/atelier-editorial/flow-team-02-review.webp", title: "롤링 회차 보드", goal: "선행 회차 진행과 지연 구간을 함께 확인해요." },
  { art: "/brand/atelier-editorial/flow-team-03-handoff.webp", title: "승인 게이트 · 잠금 인계", goal: "완료와 다음 공정 시작 가능을 명확히 나눠요." },
] as const;

/** 공정표 이름과 한 줄 설명의 영어. 한국어 원문은 이 파일과 webtoon-production-guide의 표가 갖고, 표에 없는 글은 원문 그대로 나온다. */
const TERMS_EN: Readonly<Record<string, string>> = {
  "작품 생애주기": "Series lifecycle", "권리 확인부터 완결 이후까지": "From rights check to after the finale", "회차 제작": "Episode production", "대본·콘티·작화·QA 14단계": "14 steps: script, storyboard, art, QA",
  "병렬 연재 운영": "Parallel episodes", "롤링 회차·게이트·버퍼 관리": "Rolling episodes, gates and buffer", "내 제작 트랙": "My track", "현재 자료로 프로젝트 생성": "Start a project from what you have",
  "기획 · 스토리 설계": "Planning & story", "권리·콘셉트·시리즈 바이블 확정": "Settle rights, concept and series bible", "IP·권리": "IP & rights", "바이블": "Bible", "콘티 · 3단계 작화": "Storyboard & art",
  "대본·콘티 잠금 뒤 선화·채색 전환": "Lock script and storyboard, then line art and color", "대본 잠금": "Script lock", "선화·채색": "Line art & color", "공정 인계 · 협업": "Handoff",
  "배경·채색·식자 파일 규칙으로 인계": "Hand off backgrounds, color and lettering by file rules", "파일 규칙": "File rules", "역할 분담": "Shared roles", "병렬 회차 · 검수": "Review",
  "승인 게이트로 여러 회차 병목 관리": "Manage bottlenecks across episodes with approval gates", "롤링 보드": "Rolling board", "승인 게이트": "Approval gates", "QA · 연재 공개": "QA & release",
  "모바일 QA 후 예약 공개·아카이브": "Mobile QA, then scheduled release and archive", "모바일 QA": "Mobile QA", "납품·회고": "Delivery & review", "시간대·체크리스트로 공정 분리": "Split work by time slots and checklists",
  "메인 작가 결정, 공정별 분담": "Lead creator decides, steps are shared", "직무 파이프라인과 단계별 잠금": "Role pipeline with a lock at each step",
  "제작·편집·현지화·론칭 동시 운영": "Production, editing, localization and launch together", "권리·전략·바이블·시즌 구조 확정": "Settle rights, strategy, bible and season structure",
  "비주얼 기준·계약·선행 버퍼 확보": "Secure visual standards, contract and buffer", "패키징·예약 회차·공개 직후 QA": "Packaging, scheduled episodes, QA right after release",
  "병렬 회차·버퍼·휴재·복귀 관리": "Manage parallel episodes, buffer, breaks and returns", "정산·원본 보관·현지화·IP 확장": "Settlement, archiving, localization and IP expansion",
  "원작·유통·2차 권리 범위 사전 확정": "Agree original, distribution and derivative rights first", "연재 목표·분량·주기·예산 가설 수립": "Set assumptions for goal, length, schedule and budget",
  "로그라인·갈등·독자 약속 1장 정리": "Logline, conflict and reader promise on one page", "세계관·캐릭터·복선·비주얼 기준 고정": "Fix world, characters, foreshadowing and visual standards",
  "시즌 아크·회차 목표·엔딩 훅 배치": "Place season arcs, episode goals and ending hooks", "반복 가능한 캐릭터·배경·채색 기준 확정": "Settle repeatable character, background and color standards",
  "샘플 회차로 제작 시간·플랫폼 적합 검증": "Test production time and platform fit with a sample episode", "마감·검수·정산·권한·팀 RACI 확정": "Settle deadlines, review, payment, access and team RACI",
  "표준 폴더·게이트 구축과 선행 버퍼 확보": "Set up folders and gates, and build a buffer", "썸네일·예약 회차·공개 직후 QA 준비": "Prepare thumbnails, scheduled episodes and release QA",
  "롤링 보드로 버퍼·병목·휴재 함께 운영": "Run buffer, bottlenecks and breaks on one rolling board", "정산·원본 보관과 현지화·IP 확장 정리": "Wrap up payment, archiving, localization and IP expansion",
  "기획 · 대본 잠금": "Planning & script lock", "스토리 수정 조기 차단": "Stop late story changes", "콘티 · 공정 배정": "Storyboard & assignment", "모바일 연출 승인 뒤 담당 배정": "Approve mobile direction, then assign",
  "배경 · 선화 · 채색 · 식자": "Background, line, color, lettering", "완료 컷부터 순차 병행 제작": "Work in parallel from finished panels", "통합 QA · 납품 · 회고": "Full QA, delivery, review",
  "출판 점검 뒤 공개·반응 반영": "Check, release, then respond to feedback", "회차 기능과 엔딩 훅 정의": "Define the episode's purpose and ending hook", "사건·정보·감정 순서 배치": "Order events, information and emotion",
  "장면·대사·연출 의도 문서화": "Write down scenes, dialogue and direction", "작화 전 스토리·컷 수 잠금": "Lock story and panel count before art", "컷·카메라·스크롤 리듬 설계": "Design panels, camera and scroll rhythm",
  "모바일 연출·작화 비용 승인": "Approve mobile direction and art cost", "컷별 공정·담당자·마감 배정": "Assign steps, people and deadlines per panel", "공간·투시·카메라·조명 기준화": "Set space, perspective, camera and lighting",
  "포즈·표정 검수 뒤 선화 잠금": "Lock line art after pose and expression review", "팔레트·환경광으로 회차 톤 통일": "Unify the episode with palette and ambient light",
  "조명·효과와 말풍선 가독성 완성": "Finish lighting, effects and readable balloons", "스토리·스크롤·규격·권리 최종 점검": "Final check of story, scroll, specs and rights",
  "플랫폼 패키지 납품·예약 공개": "Deliver the platform package and schedule release", "즉시 수정과 다음 회차 개선 분리": "Separate urgent fixes from next-episode changes", "롤링 회차 보드": "Rolling episode board",
  "선행 회차 진행과 지연 구간을 함께 확인해요.": "See upcoming episodes and delays together.", "승인 게이트 · 잠금 인계": "Approval gates & locked handoff",
  "완료와 다음 공정 시작 가능을 명확히 나눠요.": "Separate \"done\" from \"ready for the next step\".", "마감 위험": "Deadline at risk", "확인 필요": "Needs a check", "공개됨": "Released", "정상 흐름": "On track",
  "개인 독립 연재": "Solo independent series", "작화량 제한": "Art volume limit", "휴식 포함 마감": "Deadlines with rest", "원본·업로드본 분리": "Separate originals and uploads", "최소 버퍼": "Minimum buffer",
  "역할을 사람 대신 시간대와 체크리스트로 분리": "Roles are split by time slot and checklist instead of by person", "자가 검수 + 신뢰할 수 있는 외부 독자 검수": "Self-review plus a trusted outside reader",
  "작가·어시스턴트형": "Creator with assistants", "전달 파일 규칙": "Handoff file rules", "공정별 마감": "Deadline per step", "수정 요청 우선순위": "Revision priorities", "크레딧·비용": "Credits & cost",
  "메인 작가가 최종 결정, 어시스턴트는 공정별 명시 책임": "The lead creator decides, and each assistant owns a named step", "콘티·스케치에서 조기 검수하고 최종 작가 승인": "Early review at storyboard and sketch, then final creator approval",
  "CP·스튜디오 분업형": "Studio with split roles", "의존 관계": "Dependencies", "병렬 회차": "Parallel episodes", "담당자 처리량": "Capacity per person", "변경 영향도": "Impact of changes", "납품 SLA": "Delivery SLA",
  "PD·AD·공정 리드가 승인 게이트와 처리량을 관리": "Producer, art director and step leads manage gates and capacity", "대본·콘티·작화·최종 원고를 단계별 잠금": "Script, storyboard, art and final pages are locked step by step",
  "플랫폼 오리지널·글로벌형": "Platform original & global", "계약·권리": "Contract & rights", "론칭 패키지": "Launch package", "휴재·복귀": "Breaks & returns", "데이터 회고": "Data review", "언어별 납품": "Delivery per language",
  "작가·스튜디오·편집·운영 조직이 계약된 책임 범위를 분담": "Creator, studio, editors and operations share duties set by contract",
  "창작 검수와 플랫폼 정책·현지화·론칭 검수를 분리": "Creative review is kept apart from policy, localization and launch review", "원천 IP와 권리 확인": "Source IP & rights check", "개발": "Development", "원작자": "Original author",
  "작가": "Creator", "PD": "Producer", "사업·법무": "Business & legal", "프로젝트 정보 준비": "Prepare project info", "연재·사업 전략": "Series & business strategy", "편집자": "Editor", "제작 트랙 진단": "Check my track",
  "작품 콘셉트 개발": "Concept development", "스토리 작가": "Story writer", "콘셉트부터 시작": "Start from a concept", "시리즈 바이블": "Series bible", "메인 작가": "Lead creator", "AD": "Art director",
  "스토리 작업공간": "Story workspace", "시즌·회차 아키텍처": "Season & episode structure", "콘티 작가": "Storyboard artist", "에피소드 설계 시작": "Plan episodes", "비주얼 개발": "Visual development", "제작 준비": "Preparation",
  "선화": "Line art", "배경": "Background", "채색": "Color", "Series Kit 준비": "Prepare a Series Kit", "파일럿·피치 패키지": "Pilot & pitch package", "사업·마케팅": "Business & marketing",
  "피치 프로젝트 만들기": "Create a pitch project", "계약·예산·팀 확정": "Contract, budget & team", "플랫폼": "Platform", "팀 제작 설정": "Set up team production", "프리프로덕션·버퍼": "Pre-production & buffer",
  "공정 리드": "Step lead", "운영": "Operations", "제작 파이프라인 시작": "Start the pipeline", "론칭 준비": "Launch preparation", "론칭": "Launch", "마케팅": "Marketing", "출판 사전검사": "Publishing preflight",
  "연재 운영": "Running the series", "연재 운영 이전": "Migrate a live series", "시즌 종료·정산·IP 확장": "Season end, settlement & IP", "완결 이후": "After the finale", "사업": "Business", "현지화": "Localization",
  "아카이브 담당": "Archivist", "프로젝트 보관 구조 보기": "See the archive structure", "회차 브리프": "Episode brief", "스토리·PD": "Story, producer", "비트 시트": "Beat sheet", "스토리": "Story", "대본·글콘티": "Script",
  "각색·스토리": "Adaptation, story", "대본 검수·잠금": "Script review & lock", "작가·PD·편집": "Creator, producer, editor", "그림콘티": "Storyboard", "콘티 검수·잠금": "Storyboard review & lock",
  "메인 작가·PD": "Lead creator, producer", "공정 분해·배정": "Breakdown & assignment", "PD·공정 리드": "Producer, step lead", "배경·3D·카메라": "Background, 3D & camera", "배경·3D": "Background, 3D",
  "스케치·선화": "Sketch & line art", "메인 작가·선화": "Lead creator, line art", "채색·명암·광원": "Color, shading & light", "후보정·이펙트·식자": "Finishing, effects & lettering", "후보정·식자": "Finishing, lettering",
  "통합 QA·수정": "Full QA & fixes", "작가·PD·QA": "Creator, producer, QA", "납품·예약·공개": "Delivery, schedule & release", "PD·운영": "Producer, operations", "반응 분석·다음 회차 반영": "Feedback for the next episode",
  "작가·편집·운영": "Creator, editor, operations", "플롯": "Plot", "대본": "Script", "각색": "Adaptation", "콘티": "Storyboard", "배경·스케치": "Background & sketch", "배경·메인": "Background, lead", "최종 QA": "Final QA",
  "PD·QA": "Producer, QA", "업로드 예약": "Upload scheduled", "연재 중": "Live", "권리 확인": "Rights check", "원작·공동 저작·유통·2차 사업 범위": "Original, co-authorship, distribution and derivative scope",
  "연재 경로": "Publishing route", "목표·독자·분량·주기·예산": "Goal, readers, length, schedule, budget", "콘셉트": "Concept", "로그라인·갈등·독자 약속·차별점": "Logline, conflict, reader promise, difference",
  "세계관·캐릭터·복선·비주얼 기준": "World, characters, foreshadowing, visual standards", "시즌 맵": "Season map", "아크·회차·정보 공개·엔딩 훅": "Arcs, episodes, reveals, ending hooks", "비주얼 기준": "Visual standards",
  "캐릭터·배경·채색·파일 규칙": "Character, background, color and file rules", "파일럿·대본": "Pilot & script", "제작 가능성·대본 잠금·피치 패키지": "Feasibility, script lock, pitch package",
  "콘티·제작 승인": "Storyboard & production approval", "모바일 연출·공정·예산·팀": "Mobile direction, steps, budget, team", "작화 잠금": "Art lock", "선화·배경·연속성": "Line art, backgrounds, continuity",
  "최종 출판 승인": "Final publishing approval", "스토리·비주얼·스크롤·기술·권리 QA": "Story, visual, scroll, technical and rights QA", "납품 수락": "Delivery accepted",
  "플랫폼 패키지·편성·공개 확인": "Platform package, slot and release check", "시즌 종료": "Season end", "정산·크레딧·아카이브·회고": "Settlement, credits, archive, review",
  "독립 연재의 공개 준비·예약·분석·댓글 운영 자료": "Release prep, scheduling, analytics and comments for independent series", "에듀코카": "EduKOCCA",
  "콘티·기획·시나리오·콘텐츠 제작 교육 자료": "Courses on storyboards, planning, scripts and production", "문화체육관광부 만화 분야 표준계약서": "Korean government standard contracts for comics",
  "웹툰 연재·공동 저작·2차적저작물 계약 유형 확인": "Contract types for serials, co-authorship and derivative works", "Studio LICO 채용 직무": "Studio LICO job roles",
  "글·그림 콘티, 선화, 배경, 채색, 후보정, 현지화 분업 사례": "Example split of script, storyboard, line art, backgrounds, color, finishing and localization", "공정별 소요시간": "Time per step", "버퍼 감소 속도": "Buffer burn rate",
  "수정 누적·부재 대응": "Revision backlog & absences", "휴재·복귀 런북": "Break & return runbook",
};

function useTerm(): (ko: string) => string {
  const bt = useBilingual("WebtoonProcessPage");
  return (ko) => bt(ko, TERMS_EN[ko] ?? ko);
}

function ArtStrip({ src, className }: { readonly src: string; readonly className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("mb-3 block h-32 w-full rounded-xl border border-line bg-raised bg-cover bg-center", className)}
      style={{ backgroundImage: `url("${src}")` }}
    />
  );
}

function SectionHeading({ id, eyebrow, title, caption }: { readonly id?: string; readonly eyebrow?: string; readonly title: string; readonly caption?: string }) {
  return (
    <div className="max-w-3xl">
      {eyebrow ? <p className="text-xs font-bold tracking-normal text-accent [word-break:keep-all]">{eyebrow}</p> : null}
      <h2 id={id} className={cn("text-2xl font-bold [text-wrap:balance] [word-break:keep-all] sm:text-3xl", eyebrow && "mt-1.5")}>{title}</h2>
      {caption ? <p className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">{caption}</p> : null}
    </div>
  );
}

function Disclosure({ summary, children, open, className, contentClassName }: {
  readonly summary: ReactNode; readonly children: ReactNode; readonly open?: boolean; readonly className?: string; readonly contentClassName?: string;
}) {
  return (
    <details className={cn("group rounded-2xl border border-line bg-canvas px-3.5 py-2", className)} open={open}>
      <summary className={cn("flex min-h-11 cursor-pointer list-none items-center justify-between gap-3", focusRing)}>
        <span className="min-w-0 flex-1">{summary}</span>
        <ChevronDown size={16} className="shrink-0 text-fg-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className={cn("mt-2 border-t border-line pt-3 pb-1.5", contentClassName)}>{children}</div>
    </details>
  );
}

function ProductionModelSelector({ selected, onSelect }: { readonly selected: WebtoonProductionModelId; readonly onSelect: (id: WebtoonProductionModelId) => void }) {
  const bt = useBilingual("WebtoonProcessPage");
  const term = useTerm();
  const current = WEBTOON_PRODUCTION_MODELS.find((model) => model.id === selected) ?? WEBTOON_PRODUCTION_MODELS[0];
  return (
    <section id="production-models" className="scroll-mt-24 rounded-3xl border border-line bg-panel p-5 sm:p-6" aria-labelledby="production-model-title">
      <SectionHeading title={bt("누구와 만드나요?", "Who do you work with?")} caption={bt("조직 형태별 검수·인계 기준을 한눈에 비교해요.", "Compare review and handoff rules by team type.")} />
      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" role="group" aria-label={bt("웹툰 제작 방식", "Production setup")}>
        {WEBTOON_PRODUCTION_MODELS.map((model) => {
          const active = model.id === selected;
          const meta = PRODUCTION_MODEL_META[model.id];
          return (
            <button
              key={model.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(model.id)}
              className={cn("flex min-h-11 flex-col rounded-2xl border p-3 text-left", pressMotion, focusRing, active ? "border-accent bg-accent-soft/35" : "border-line bg-canvas hover:border-accent/40 hover:bg-raised")}
            >
              <ArtStrip src={meta.art} className="aspect-video h-auto" />
              <strong className="text-sm font-bold [word-break:keep-all]">{term(model.title)}</strong>
              <span className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">{term(meta.caption)}</span>
            </button>
          );
        })}
      </div>
      {current ? (
        <div className="mt-4 rounded-2xl border border-accent/25 bg-accent-soft/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-accent">{bt("선택한 운영 기준", "Selected setup")}</p>
              <h3 id="production-model-title" className="mt-0.5 text-lg font-bold [word-break:keep-all]">{term(current.title)}</h3>
            </div>
            <div className="flex flex-wrap gap-1.5" aria-label={bt("우선 확인할 항목", "Check first")}>
              {current.planningFocus.map((chip) => <span key={chip} className="rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-fg">{term(chip)}</span>)}
            </div>
          </div>
          <Disclosure className="mt-3 rounded-xl bg-panel" summary={<span className="text-xs font-bold text-fg-2">{bt("책임 구조 · 검수 방식 보기", "See ownership and review")}</span>} contentClassName="grid gap-2 text-xs leading-5 text-fg-2 sm:grid-cols-2 [word-break:keep-all]">
            <p><strong className="text-fg">{bt("책임 구조:", "Ownership:")}</strong> {term(current.ownership)}</p>
            <p><strong className="text-fg">{bt("검수 방식:", "Review:")}</strong> {term(current.reviewStyle)}</p>
          </Disclosure>
        </div>
      ) : null}
    </section>
  );
}

function LifecycleGuide({ defaultOpen }: { readonly defaultOpen: boolean }) {
  const bt = useBilingual("WebtoonProcessPage");
  const term = useTerm();
  return (
    <section id="lifecycle" className="scroll-mt-24" aria-labelledby="lifecycle-title">
      <SectionHeading id="lifecycle-title" title={bt("작품 생애주기 12단계", "Series lifecycle in 12 steps")} />
      <Disclosure
        open={defaultOpen || undefined}
        className="mt-4 rounded-3xl bg-panel p-4 sm:p-5"
        summary={<span><strong className="block text-sm font-bold text-fg [word-break:keep-all]">{bt("5개 구간 · 12단계 카드 펼치기", "Open 5 phases · 12 steps")}</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">{bt("권리 확인부터 완결 아카이브까지 단계별 산출물을 확인해요.", "See the output of each step, from rights check to archive.")}</span></span>}
        contentClassName="pt-4"
      >
        <div className="grid gap-4 lg:grid-cols-2">
          {LIFECYCLE_GROUPS.map((group) => {
            const phases = WEBTOON_LIFECYCLE_PHASES.filter((phase) => phase.stage === group.stage);
            return (
              <article key={group.stage} className="rounded-3xl border border-line bg-canvas p-4 sm:p-5">
                <ArtStrip src={group.art} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-lg font-bold [word-break:keep-all]">{term(group.stage)}</h3>
                  <span className="rounded-full bg-raised px-2.5 py-1 text-xs font-bold text-fg-2 tabular-nums">{bt(`${phases.length}단계`, `${phases.length} steps`)}</span>
                </div>
                <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">{term(group.goal)}</p>
                <ol className="mt-4 space-y-2">
                  {phases.map((phase) => (
                    <li key={phase.id} id={`lifecycle-${phase.id}`} className="scroll-mt-24">
                      <Disclosure
                        className="open:border-accent/35"
                        summary={(
                          <span className="flex items-center gap-3">
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-xs font-bold text-on-accent tabular-nums">{String(phase.order).padStart(2, "0")}</span>
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-1.5">
                                <strong className="text-sm font-bold [word-break:keep-all]">{term(phase.title)}</strong>
                                <span className="rounded-full border border-accent/30 px-2 py-0.5 text-xs font-semibold text-accent">{term(phase.gate.split(" · ")[0] ?? "")}</span>
                              </span>
                              <span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">{term(LIFECYCLE_GOALS[phase.id])}</span>
                            </span>
                          </span>
                        )}
                        contentClassName="space-y-3 text-xs leading-5 text-fg-2 [word-break:keep-all]"
                      >
                        <p>{phase.summary}</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="rounded-xl bg-panel p-3">
                            <p className="font-bold text-fg">{bt("실제 작업", "Tasks")}</p>
                            <ul className="mt-1.5 space-y-1">{phase.tasks.map((task) => <li key={task}>• {task}</li>)}</ul>
                          </div>
                          <div className="rounded-xl bg-panel p-3">
                            <p className="font-bold text-fg">{bt("승인 산출물", "Approved output")}</p>
                            <ul className="mt-1.5 space-y-1">{phase.outputs.map((output) => <li key={output}>• {output}</li>)}</ul>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label={bt(`${phase.title} 참여 역할`, `${term(phase.title)} roles`)}>
                          {phase.roles.map((role) => <span key={role} className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-semibold text-fg">{term(role)}</span>)}
                        </div>
                        <p className="rounded-xl border border-warning/25 bg-warning-soft/10 px-3 py-2"><strong className="text-warning">{bt("실무 위험 · ", "Risk · ")}</strong>{phase.risk}</p>
                        <Link className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent px-3 py-2 font-bold text-accent hover:bg-accent-soft" to={phase.studioHref}>
                          {term(phase.studioLabel)}<ArrowRight size={14} aria-hidden="true" />
                        </Link>
                      </Disclosure>
                    </li>
                  ))}
                </ol>
              </article>
            );
          })}
        </div>
      </Disclosure>
    </section>
  );
}

function EpisodePipelineGuide({ defaultOpen }: { readonly defaultOpen: boolean }) {
  const bt = useBilingual("WebtoonProcessPage");
  const term = useTerm();
  return (
    <section id="episode-pipeline" className="scroll-mt-24" aria-labelledby="episode-pipeline-title">
      <SectionHeading id="episode-pipeline-title" title={bt("한 회차 14단계 반복 공정", "One episode in 14 steps")} />
      <Disclosure
        open={defaultOpen || undefined}
        className="mt-4 rounded-3xl bg-panel p-4 sm:p-5"
        summary={<span><strong className="block text-sm font-bold text-fg [word-break:keep-all]">{bt("4개 트랙 · 14단계 상세 보드 펼치기", "Open 4 tracks · 14 steps")}</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">{bt("앞단 잠금으로 후반 재작업을 줄이는 회차 공정표를 확인해요.", "See how early locks cut rework later.")}</span></span>}
        contentClassName="space-y-5 pt-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {EPISODE_TRACKS.map((track) => (
            <article key={track.range} className="rounded-2xl border border-line bg-canvas p-3.5">
              <ArtStrip src={track.art} />
              <span className="text-xs font-bold text-accent tabular-nums">{track.range}</span>
              <h3 className="mt-0.5 text-sm font-bold [word-break:keep-all]">{term(track.title)}</h3>
              <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">{term(track.goal)}</p>
            </article>
          ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {WEBTOON_EPISODE_PIPELINE.map((stage) => (
            <article key={stage.id} className="rounded-2xl border border-line bg-canvas p-4">
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-xs font-bold text-accent tabular-nums">{String(stage.order).padStart(2, "0")}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-bold [word-break:keep-all]">{term(stage.title)}</h3>
                    <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2">{term(stage.owner)}</span>
                    {stage.lock ? <span className="rounded-full border border-accent/30 px-2 py-0.5 text-xs font-bold text-accent">{term(stage.lock.split(" · ")[0] ?? "")}</span> : null}
                  </div>
                  <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">{term(EPISODE_GOALS[stage.id] ?? stage.purpose)}</p>
                </div>
              </div>
              <Disclosure className="mt-3 rounded-xl px-3 py-1.5" summary={<span className="text-xs font-bold text-fg-2">{bt(`검수 기준 · 산출물 보기 (${stage.checks.length})`, `See checks and output (${stage.checks.length})`)}</span>} contentClassName="grid gap-2 text-xs leading-5 text-fg-2 sm:grid-cols-2 [word-break:keep-all]">
                <ul className="space-y-1">{stage.checks.map((check) => <li key={check}>• {check}</li>)}</ul>
                <div className="space-y-1.5">
                  <p><strong className="text-fg">{bt("산출물:", "Output:")}</strong> {stage.output}</p>
                  <p><strong className="text-fg">{bt("병행:", "In parallel:")}</strong> {stage.mayRunWith.join(" · ")}</p>
                </div>
              </Disclosure>
            </article>
          ))}
        </div>
      </Disclosure>
    </section>
  );
}

function RollingPipelineGuide({ defaultOpen }: { readonly defaultOpen: boolean }) {
  const bt = useBilingual("WebtoonProcessPage");
  const term = useTerm();
  const riskStyle = (risk: string) =>
    risk === "risk" ? ["border-danger/35 bg-danger-soft/15 text-danger", "마감 위험"]
      : risk === "watch" ? ["border-warning/35 bg-warning-soft/15 text-warning", "확인 필요"]
        : risk === "published" ? ["border-success/35 bg-success-soft/15 text-success", "공개됨"]
          : ["border-line bg-canvas text-fg", "정상 흐름"];
  return (
    <section id="rolling-pipeline" className="scroll-mt-24" aria-labelledby="rolling-pipeline-title">
      <SectionHeading id="rolling-pipeline-title" title={bt("여러 회차 함께 굴리기", "Run several episodes together")} />
      <Disclosure
        open={defaultOpen || undefined}
        className="mt-4 rounded-3xl bg-panel p-4 sm:p-5"
        summary={<span><strong className="block text-sm font-bold text-fg [word-break:keep-all]">{bt(`병렬 회차 보드 · 승인 게이트 ${WEBTOON_APPROVAL_GATES.length}종 펼치기`, `Open episode board · ${WEBTOON_APPROVAL_GATES.length} approval gates`)}</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">{bt("회차별 공정·병목·버퍼 감소 속도와 G0–G11 기준을 확인해요.", "Check steps, bottlenecks, buffer burn and the G0–G11 criteria.")}</span></span>}
        contentClassName="space-y-5 pt-4"
      >
        <div className="grid gap-3 md:grid-cols-2">
          {ROLLING_HIGHLIGHTS.map((item) => (
            <div key={item.title} className="rounded-2xl border border-line bg-canvas p-3.5">
              <ArtStrip src={item.art} />
              <strong className="block text-sm font-bold [word-break:keep-all]">{term(item.title)}</strong>
              <p className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">{term(item.goal)}</p>
            </div>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {WEBTOON_ROLLING_PIPELINE.map((item) => {
            const [tone, status] = riskStyle(item.risk);
            return (
              <article key={item.episode} className={cn("rounded-2xl border p-4", tone)}>
                <div className="flex items-center justify-between gap-3">
                  <strong className="text-base tabular-nums">{bt(item.episode, `Ep. ${item.episode.replace("화", "")}`)}</strong>
                  <span className="rounded-full border border-current/20 px-2 py-0.5 text-xs font-bold">{term(item.owner)}</span>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold">{term(item.stage)}</span>
                  <span className="opacity-80">{term(status)}</span>
                </div>
              </article>
            );
          })}
        </div>
        <Disclosure
          className="rounded-2xl bg-canvas p-4"
          summary={<span><strong className="block text-base font-bold [word-break:keep-all]">{bt(`승인 게이트 ${WEBTOON_APPROVAL_GATES.length}종 (G0–G11) 기준 보기`, `See ${WEBTOON_APPROVAL_GATES.length} approval gates (G0–G11)`)}</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">{bt("게이트별 필수 산출물과 잠금 증빙을 펼쳐 확인해요.", "See the required output and lock evidence for each gate.")}</span></span>}
          contentClassName="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {WEBTOON_APPROVAL_GATES.map((gate) => (
            <div key={gate.id} className="rounded-2xl border border-line bg-panel p-3.5">
              <p className="text-xs font-bold text-accent tabular-nums">{gate.id}</p>
              <strong className="mt-0.5 block text-sm [word-break:keep-all]">{term(gate.title)}</strong>
              <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">{term(gate.evidence)}</p>
            </div>
          ))}
        </Disclosure>
      </Disclosure>
    </section>
  );
}

type ChoiceItem<T extends string> = { readonly id: T; readonly labelKo: string; readonly labelEn: string; readonly descriptionKo?: string; readonly descriptionEn?: string };

function ChoiceGroup<T extends string>({ id, title, items, value, onChange }: { readonly id: string; readonly title: string; readonly items: readonly ChoiceItem<T>[]; readonly value: T; readonly onChange: (value: T) => void }) {
  const bt = useBilingual("WebtoonProcessPage");
  return (
    <fieldset className="rounded-2xl border border-line bg-canvas p-3.5">
      <legend id={`${id}-label`} className="px-1 text-sm font-bold [word-break:keep-all]">{title}</legend>
      <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={item.id === value}
            aria-labelledby={`${id}-${item.id}-title`}
            onClick={() => onChange(item.id)}
            className={cn("min-h-11 rounded-xl border p-3 text-left transition-colors", focusRing, item.id === value ? "border-accent bg-accent-soft/35" : "border-line bg-panel hover:border-accent/40")}
          >
            <span id={`${id}-${item.id}-title`} className="block text-sm font-bold [word-break:keep-all]">{bt(item.labelKo, item.labelEn)}</span>
            {item.descriptionKo ? <span className="mt-0.5 block line-clamp-1 text-xs text-fg-2 [word-break:keep-all]">{bt(item.descriptionKo, item.descriptionEn ?? item.descriptionKo)}</span> : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function OnboardingGuide({ selection, onChange }: { readonly selection: WebtoonOnboardingSelection; readonly onChange: (next: WebtoonOnboardingSelection) => void }) {
  const bt = useBilingual("WebtoonProcessPage");
  const plan = useMemo(() => buildWebtoonOnboardingPlan(selection), [selection]);
  const href = useMemo(() => webtoonOnboardingStartHref(selection), [selection]);
  return (
    <section id="production-onboarding" className="scroll-mt-24" aria-labelledby="production-onboarding-title">
      <SectionHeading title={bt("내 제작 트랙", "My track")} caption={bt("자료·목표·인원·주기를 고르면 시작 체크리스트를 만들어요.", "Choose material, goal, team and schedule to get a starter checklist.")} />
      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(20rem,.85fr)]">
        <div className="grid gap-3.5 rounded-3xl border border-line bg-panel p-4 sm:p-5">
          <ChoiceGroup<WebtoonStartingPointId> id="webtoon-start" title={bt("1. 지금 가지고 있는 자료", "1. What you have now")} items={WEBTOON_STARTING_POINTS} value={selection.startingPoint} onChange={(startingPoint) => onChange({ ...selection, startingPoint })} />
          <ChoiceGroup<WebtoonOnboardingGoalId> id="webtoon-goal" title={bt("2. 이번 프로젝트의 목표", "2. Goal of this project")} items={WEBTOON_ONBOARDING_GOALS} value={selection.goal} onChange={(goal) => onChange({ ...selection, goal })} />
          <ChoiceGroup<WebtoonTeamModelId> id="webtoon-team" title={bt("3. 제작 인원", "3. Team")} items={WEBTOON_TEAM_MODELS} value={selection.teamModel} onChange={(teamModel) => onChange({ ...selection, teamModel })} />
          <ChoiceGroup<WebtoonCadenceId> id="webtoon-cadence" title={bt("4. 예상 연재 주기", "4. Release schedule")} items={WEBTOON_CADENCES} value={selection.cadence} onChange={(cadence) => onChange({ ...selection, cadence })} />
        </div>
        <aside className="h-fit rounded-3xl border border-accent/30 bg-accent-soft/20 p-5 xl:sticky xl:top-24" aria-live="polite">
          <h3 id="production-onboarding-title" className="text-xl font-bold [word-break:keep-all]">{bt(plan.titleKo, plan.titleEn)}</h3>
          <p className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">{bt(plan.summaryKo, plan.summaryEn)}</p>
          <div className="mt-4 rounded-2xl bg-panel p-3.5">
            <p className="text-xs font-bold text-fg-3">{bt("첫 번째 승인 마일스톤", "First approval milestone")}</p>
            <p className="mt-1 text-sm font-bold [word-break:keep-all]">{bt(plan.milestoneKo, plan.milestoneEn)}</p>
          </div>
          <ol className="mt-4 space-y-2">
            {plan.tasksKo.map((task, index) => (
              <li key={task} className="flex items-start gap-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-on-accent tabular-nums">{index + 1}</span>
                <span>{bt(task, plan.tasksEn[index] ?? task)}</span>
              </li>
            ))}
          </ol>
          <Link className={cn(primaryBtnClass, "mt-5 w-full")} to={href}>{bt("이 제작 트랙으로 시작", "Start with this track")}<ArrowRight size={16} aria-hidden="true" /></Link>
        </aside>
      </div>
    </section>
  );
}

export function WebtoonProcessPage() {
  const bt = useBilingual("WebtoonProcessPage");
  const term = useTerm();
  const isKo = useI18n((state) => state.lang).startsWith("ko");
  const { hash: routerHash } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeView, setActiveView] = useState<ProcessGuideView>(() => parseProcessGuideViewParam(searchParams.get("view"), guideViewFromLocationHash()));
  const [productionModel, setProductionModel] = useState<WebtoonProductionModelId>(() => parseProductionModelParam(searchParams.get("model")));
  const [selection, setSelection] = useState<WebtoonOnboardingSelection>(DEFAULT_WEBTOON_ONBOARDING_SELECTION);

  const initialHash = routerHash || locationHash();
  const lifecycleHashOpen = initialHash === "#lifecycle" || initialHash.startsWith("#lifecycle-");
  const episodeHashOpen = initialHash === "#episode-pipeline" || initialHash.startsWith("#episode-stage-");
  const rollingHashOpen = initialHash === "#rolling-pipeline";
  const supportHashOpen = initialHash === "#site-production-support" || initialHash.startsWith("#episode-stage-");
  const toolchainHashOpen = initialHash === "#process-toolchain";
  const sustainableHashOpen = initialHash === "#sustainable-title" || initialHash === "#sustainable";
  useDocumentTitle("실제 웹툰 제작 과정 · 툰스튜디오");

  const updateParam = (key: string, value: string, defaultValue: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value === defaultValue) next.delete(key);
      else next.set(key, value);
      return next;
    }, { replace: true });
  };
  const selectGuideView = (nextView: ProcessGuideView) => { setActiveView(nextView); updateParam("view", nextView, "lifecycle"); };
  const selectModel = (nextModel: WebtoonProductionModelId) => { setProductionModel(nextModel); updateParam("model", nextModel, "solo"); };
  const jumpToView = (view: ProcessGuideView) => {
    selectGuideView(view);
    window.requestAnimationFrame(() => document.getElementById("guide-workspace")?.scrollIntoView({ behavior: preferredScrollBehavior(), block: "start" }));
  };
  const handleExportProcessCsv = () => {
    downloadWebtoonProcessCsv("toonstudio-webtoon-process.csv", buildWebtoonProcessCsv(productionModel, activeView));
  };

  return (
    <LearningReferenceLayout
      title={bt("제작 과정", "Production process")}
      head={(
        <LearnSceneHead
          scene="map"
          title={bt("제작 과정", "Production process")}
          action={{ label: bt("내 트랙 만들기", "Build my track"), icon: Route, onSelect: () => jumpToView("onboarding") }}
          showProgress
          more={[
            { id: "process-careers", label: bt("직무별 역할", "Roles"), icon: Users, to: "/learn/careers" },
            { id: "process-csv", label: bt("생애주기·회차 공정 CSV", "Lifecycle & episode CSV"), icon: Download, onSelect: handleExportProcessCsv },
          ]}
        />
      )}
      intro={bt("생애주기·회차 공정·병렬 운영을 한눈에 보고 시작 트랙을 고르세요.", "See the lifecycle, episode steps and parallel episodes, then choose a starting track.")}
    >
      <AtelierPageVisualHero
        imageSrc="/brand/atelier-page-heroes/hero-webtoon-process.webp"
        imageAlt={bt("웹툰 기획부터 선화, 채색, 연재 검수로 이어지는 제작 작업대 일러스트", "Illustration of a production desk from planning to line art, color and review")}
        title={bt("12단계 생애주기와 14단계 회차 공정", "12 lifecycle steps, 14 episode steps")}
        subtitle={bt("권리 확인부터 롤링 연재까지 필요한 구간만 펼쳐 보세요.", "Open only the part you need, from rights check to rolling release.")}
        disclosureLabel={bt("제작 과정 안내 보기", "About this guide")}
        disclosureCount={2}
        chips={[
          { label: bt("생애주기", "Lifecycle"), value: bt(`${WEBTOON_LIFECYCLE_PHASES.length}단계`, `${WEBTOON_LIFECYCLE_PHASES.length} steps`) },
          { label: bt("회차 공정", "Episode steps"), value: bt(`${WEBTOON_EPISODE_PIPELINE.length}단계`, `${WEBTOON_EPISODE_PIPELINE.length} steps`) },
          { label: bt("승인 게이트", "Approval gates"), value: bt(`${WEBTOON_APPROVAL_GATES.length}종`, `${WEBTOON_APPROVAL_GATES.length}`) },
        ]}
      >
        <p className="m-0">{bt("제작 모델과 보기 탭을 고르면 주소에 그대로 남아 팀원과 공유할 수 있어요.", "Your setup and view stay in the address, so you can share it with your team.")}</p>
        <p className="m-0">{bt("상단 CSV 버튼으로 현재 선택한 모델·보기의 공정표를 내려받을 수 있어요.", "Download the current setup and view as CSV from the menu above.")}</p>
      </AtelierPageVisualHero>

      <section id="industry-flow" className="scroll-mt-24" aria-labelledby="industry-flow-title">
        <h2 id="industry-flow-title" className="sr-only">{bt("한눈에 보는 웹툰 제작 5단계", "Webtoon production in 5 stages")}</h2>
        <ol className="grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 lg:grid-cols-5">
          {STAGE_GALLERY.map((stage) => (
            <li key={stage.step}>
              <button type="button" onClick={() => jumpToView(stage.view)} aria-label={`${term(stage.title)}. ${term(stage.goal)}`} className={cn("group block w-full text-left", pressMotion, focusRing)}>
                <span aria-hidden="true" className="block aspect-[4/3] w-full rounded-2xl border border-line bg-raised bg-cover bg-center" style={{ backgroundImage: `url("${stage.art}")` }} />
                <span className="mt-2 flex items-center gap-2 text-sm font-bold [word-break:keep-all]">
                  <span className="text-accent tabular-nums">{stage.step}</span>{term(stage.title)}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <PageExtra headOnly>
          <ul className="grid gap-1.5 text-sm text-fg-2">
            {STAGE_GALLERY.map((stage) => <li key={stage.step}><strong className="text-fg">{term(stage.title)}</strong> {term(stage.goal)} ({stage.chips.map(term).join(" · ")})</li>)}
          </ul>
        </PageExtra>
      </section>

      <SurfaceTelemetryAudioHud
        testId="webtoon-process-telemetry-hud"
        audioButtonTestId="webtoon-process-audio-btn"
        title={bt("웹툰 제작 파이프라인 전체 구성", "Production pipeline overview")}
        summaryBadge={term(GUIDE_VIEWS.find((v) => v.id === activeView)?.label ?? "작품 생애주기")}
        locale={isKo ? "ko" : "en"}
        segments={[
          { id: "lifecycle", label: bt("생애주기", "Lifecycle"), value: WEBTOON_LIFECYCLE_PHASES.length, unit: isKo ? "단계" : undefined, tone: "accent" },
          { id: "episode", label: bt("회차 공정", "Episode steps"), value: WEBTOON_EPISODE_PIPELINE.length, unit: isKo ? "단계" : undefined, tone: "good" },
          { id: "gates", label: bt("승인 게이트", "Approval gates"), value: WEBTOON_APPROVAL_GATES.length, unit: isKo ? "종" : undefined, tone: "cool" },
          { id: "rolling", label: bt("롤링 보드", "Rolling board"), value: WEBTOON_ROLLING_PIPELINE.length, unit: isKo ? "회차" : undefined, tone: "warn" },
        ]}
      />

      <ProductionModelSelector selected={productionModel} onSelect={selectModel} />

      <section id="guide-workspace" className="scroll-mt-20" aria-label={bt("웹툰 제작 과정 상세 보기", "Production process in detail")}>
        <nav className="grid gap-2 rounded-3xl border border-line bg-panel p-2 sm:grid-cols-2 lg:grid-cols-4" aria-label={bt("제작 과정 보기 전환", "Switch process view")}>
          {GUIDE_VIEWS.map((view) => {
            const Icon = view.icon;
            const active = activeView === view.id;
            return (
              <button
                key={view.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectGuideView(view.id)}
                className={cn("flex min-h-16 items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-colors", focusRing, active ? "border-accent bg-accent-soft/35" : "border-transparent hover:border-line hover:bg-raised")}
              >
                <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", active ? "bg-accent text-on-accent" : "bg-canvas text-fg-2")}><Icon size={17} aria-hidden="true" /></span>
                <span className="min-w-0">
                  <strong className="block text-sm [word-break:keep-all]">{term(view.label)}</strong>
                  <span className="mt-0.5 block text-xs text-fg-3 [word-break:keep-all]">{term(view.caption)}</span>
                </span>
              </button>
            );
          })}
        </nav>
        <div className="mt-6">
          {activeView === "lifecycle" ? <LifecycleGuide defaultOpen={lifecycleHashOpen} /> : null}
          {activeView === "episode" ? (
            <div className="space-y-6">
              <EpisodePipelineGuide defaultOpen={episodeHashOpen} />
              <Disclosure open={supportHashOpen || undefined} className="rounded-3xl bg-panel p-4 sm:p-6" summary={<span><strong className="block text-sm font-bold text-fg [word-break:keep-all]">{bt("작업공간 연결 기준 14단계 펼치기", "Open 14 workspace steps")}</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">{bt("단계별 입력·인계·반복 감소 기능을 확인해요.", "See inputs, handoffs and time-savers for each step.")}</span></span>} contentClassName="pt-5">
                <WebtoonProductionSupportGuide onStartProject={() => jumpToView("onboarding")} />
              </Disclosure>
            </div>
          ) : null}
          {activeView === "rolling" ? <RollingPipelineGuide defaultOpen={rollingHashOpen} /> : null}
          {activeView === "onboarding" ? <OnboardingGuide selection={selection} onChange={setSelection} /> : null}
        </div>
      </section>

      <Disclosure
        open={toolchainHashOpen || undefined}
        className="rounded-3xl bg-panel p-4 sm:p-6"
        summary={(
          <span className="flex items-center gap-3.5">
            <span aria-hidden="true" className="hidden h-14 w-24 shrink-0 rounded-xl border border-line bg-raised bg-cover bg-center sm:block" style={{ backgroundImage: 'url("/brand/atelier-editorial/guide-integrations-mcp.webp")' }} />
            <span>
              <strong className="mt-0.5 block text-base font-bold [word-break:keep-all]">{bt("공정별 외부 도구 · 내장 기능 13단계 비교", "Outside tools vs built-in features, 13 steps")}</strong>
              <span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">{bt("각 단계 도구 목록과 연습 랩을 펼쳐 확인해요.", "Open the tools and practice labs for each step.")}</span>
            </span>
          </span>
        )}
        contentClassName="pt-5"
      >
        <WebtoonProcessToolchain />
      </Disclosure>

      <section className="space-y-4 rounded-3xl border border-line bg-panel p-5 sm:p-6" aria-labelledby="sustainable-title">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-accent"><ShieldCheck size={16} aria-hidden="true" />{bt("지속 가능한 연재", "Sustainable series")}</p>
            <h2 id="sustainable-title" className="mt-1 text-xl font-bold [word-break:keep-all]">{bt("오래 가는 연재", "A series that lasts")}</h2>
          </div>
          <button type="button" onClick={() => jumpToView("onboarding")} className={cn(primaryBtnClass, "w-full shrink-0 lg:w-auto")}>
            {bt("시작 안내 설정하기", "Set up my start")}<ClipboardCheck size={17} aria-hidden="true" />
          </button>
        </div>
        <Disclosure
          open={sustainableHashOpen || undefined}
          className="px-4"
          summary={<span className="text-xs font-bold text-fg-2 [word-break:keep-all]">{bt(`지속 가능 운영 기준 · 참고 자료 (${WEBTOON_PROCESS_REFERENCES.length})`, `Sustainable practice · references (${WEBTOON_PROCESS_REFERENCES.length})`)}</span>}
          contentClassName="space-y-3"
        >
          <div className="flex flex-wrap gap-2">
            {["공정별 소요시간", "버퍼 감소 속도", "수정 누적·부재 대응", "휴재·복귀 런북"].map((item) => (
              <span key={item} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1 text-xs font-semibold">
                <CheckCircle2 size={13} className="shrink-0 text-success" aria-hidden="true" />{term(item)}
              </span>
            ))}
          </div>
          <div className="grid gap-2.5 md:grid-cols-2">
            {WEBTOON_PROCESS_REFERENCES.map((reference) => (
              <a key={reference.href} href={reference.href} target="_blank" rel="noopener noreferrer" className="min-h-11 rounded-xl border border-line bg-panel p-3 transition-colors hover:border-accent/40 hover:bg-raised">
                <strong className="block text-xs font-bold [word-break:keep-all]">{term(reference.label)}</strong>
                <span className="mt-1 block text-xs text-fg-2 [word-break:keep-all]">{term(reference.description)}</span>
              </a>
            ))}
          </div>
        </Disclosure>
      </section>
    </LearningReferenceLayout>
  );
}
