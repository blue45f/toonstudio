import { ArrowRight, CalendarClock, CheckCircle2, ChevronDown, ClipboardCheck, Compass, Download, Layers3, Link2, ShieldCheck, Users, Workflow, type LucideIcon } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";

import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";

import { copyText } from "@/shared/lib/copy-text";
import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import { cn } from "@/shared/lib/utils";
import {
  DEFAULT_WEBTOON_ONBOARDING_SELECTION, WEBTOON_CADENCES, WEBTOON_ONBOARDING_GOALS,
  WEBTOON_STARTING_POINTS, WEBTOON_TEAM_MODELS, buildWebtoonOnboardingPlan, webtoonOnboardingStartHref,
  type WebtoonCadenceId, type WebtoonOnboardingGoalId, type WebtoonOnboardingSelection,
  type WebtoonStartingPointId, type WebtoonTeamModelId,
} from "@/shared/lib/webtoon-production-onboarding";
import { useDocumentTitle } from "@/shared/seo/use-document-title";

import { SurfaceTelemetryAudioHud } from "@/shared/components/SurfaceTelemetryAudioHud";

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
const secondaryBtnClass = cn("inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2 text-sm font-bold text-fg hover:bg-raised", pressMotion, focusRing);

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
  const current = WEBTOON_PRODUCTION_MODELS.find((model) => model.id === selected) ?? WEBTOON_PRODUCTION_MODELS[0];
  return (
    <section id="production-models" className="scroll-mt-24 rounded-3xl border border-line bg-panel p-5 sm:p-6" aria-labelledby="production-model-title">
      <SectionHeading eyebrow="PRODUCTION MODEL" title="제작 조직에 맞춰 역할과 잠금 시점을 고르세요." caption="조직 형태별 검수·인계 기준을 한눈에 비교해요." />
      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4" role="group" aria-label="웹툰 제작 방식">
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
              <strong className="text-sm font-bold [word-break:keep-all]">{model.title}</strong>
              <span className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">{meta.caption}</span>
            </button>
          );
        })}
      </div>
      {current ? (
        <div className="mt-4 rounded-2xl border border-accent/25 bg-accent-soft/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-accent">선택한 운영 기준</p>
              <h3 id="production-model-title" className="mt-0.5 text-lg font-bold [word-break:keep-all]">{current.title}</h3>
            </div>
            <div className="flex flex-wrap gap-1.5" aria-label="우선 확인할 항목">
              {current.planningFocus.map((chip) => <span key={chip} className="rounded-full border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-fg">{chip}</span>)}
            </div>
          </div>
          <Disclosure className="mt-3 rounded-xl bg-panel" summary={<span className="text-xs font-bold text-fg-2">책임 구조 · 검수 방식 보기</span>} contentClassName="grid gap-2 text-xs leading-5 text-fg-2 sm:grid-cols-2 [word-break:keep-all]">
            <p><strong className="text-fg">책임 구조:</strong> {current.ownership}</p>
            <p><strong className="text-fg">검수 방식:</strong> {current.reviewStyle}</p>
          </Disclosure>
        </div>
      ) : null}
    </section>
  );
}

function LifecycleGuide({ defaultOpen }: { readonly defaultOpen: boolean }) {
  return (
    <section id="lifecycle" className="scroll-mt-24" aria-labelledby="lifecycle-title">
      <SectionHeading id="lifecycle-title" title="작품 생애주기 12단계" />
      <Disclosure
        open={defaultOpen || undefined}
        className="mt-4 rounded-3xl bg-panel p-4 sm:p-5"
        summary={<span><strong className="block text-sm font-bold text-fg [word-break:keep-all]">5개 구간 · 12단계 카드 펼치기</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">권리 확인부터 완결 아카이브까지 단계별 산출물을 확인해요.</span></span>}
        contentClassName="pt-4"
      >
        <div className="grid gap-4 lg:grid-cols-2">
          {LIFECYCLE_GROUPS.map((group) => {
            const phases = WEBTOON_LIFECYCLE_PHASES.filter((phase) => phase.stage === group.stage);
            return (
              <article key={group.stage} className="rounded-3xl border border-line bg-canvas p-4 sm:p-5">
                <ArtStrip src={group.art} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-lg font-bold [word-break:keep-all]">{group.stage}</h3>
                  <span className="rounded-full bg-raised px-2.5 py-1 text-xs font-bold text-fg-2 tabular-nums">{phases.length}단계</span>
                </div>
                <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">{group.goal}</p>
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
                                <strong className="text-sm font-bold [word-break:keep-all]">{phase.title}</strong>
                                <span className="rounded-full border border-accent/30 px-2 py-0.5 text-xs font-semibold text-accent">{phase.gate.split(" · ")[0]}</span>
                              </span>
                              <span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">{LIFECYCLE_GOALS[phase.id]}</span>
                            </span>
                          </span>
                        )}
                        contentClassName="space-y-3 text-xs leading-5 text-fg-2 [word-break:keep-all]"
                      >
                        <p>{phase.summary}</p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div className="rounded-xl bg-panel p-3">
                            <p className="font-bold text-fg">실제 작업</p>
                            <ul className="mt-1.5 space-y-1">{phase.tasks.map((task) => <li key={task}>• {task}</li>)}</ul>
                          </div>
                          <div className="rounded-xl bg-panel p-3">
                            <p className="font-bold text-fg">승인 산출물</p>
                            <ul className="mt-1.5 space-y-1">{phase.outputs.map((output) => <li key={output}>• {output}</li>)}</ul>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${phase.title} 참여 역할`}>
                          {phase.roles.map((role) => <span key={role} className="rounded-full border border-line bg-panel px-2.5 py-0.5 font-semibold text-fg">{role}</span>)}
                        </div>
                        <p className="rounded-xl border border-warning/25 bg-warning-soft/10 px-3 py-2"><strong className="text-warning">실무 위험 · </strong>{phase.risk}</p>
                        <Link className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent px-3 py-2 font-bold text-accent hover:bg-accent-soft" to={phase.studioHref}>
                          {phase.studioLabel}<ArrowRight size={14} aria-hidden="true" />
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
  return (
    <section id="episode-pipeline" className="scroll-mt-24" aria-labelledby="episode-pipeline-title">
      <SectionHeading id="episode-pipeline-title" title="한 회차 14단계 반복 공정" />
      <Disclosure
        open={defaultOpen || undefined}
        className="mt-4 rounded-3xl bg-panel p-4 sm:p-5"
        summary={<span><strong className="block text-sm font-bold text-fg [word-break:keep-all]">4개 트랙 · 14단계 상세 보드 펼치기</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">앞단 잠금으로 후반 재작업을 줄이는 회차 공정표를 확인해요.</span></span>}
        contentClassName="space-y-5 pt-4"
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {EPISODE_TRACKS.map((track) => (
            <article key={track.range} className="rounded-2xl border border-line bg-canvas p-3.5">
              <ArtStrip src={track.art} />
              <span className="text-xs font-bold text-accent tabular-nums">{track.range}</span>
              <h3 className="mt-0.5 text-sm font-bold [word-break:keep-all]">{track.title}</h3>
              <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">{track.goal}</p>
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
                    <h3 className="text-sm font-bold [word-break:keep-all]">{stage.title}</h3>
                    <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2">{stage.owner}</span>
                    {stage.lock ? <span className="rounded-full border border-accent/30 px-2 py-0.5 text-xs font-bold text-accent">{stage.lock.split(" · ")[0]}</span> : null}
                  </div>
                  <p className="mt-1 text-xs text-fg-2 [word-break:keep-all]">{EPISODE_GOALS[stage.id] ?? stage.purpose}</p>
                </div>
              </div>
              <Disclosure className="mt-3 rounded-xl px-3 py-1.5" summary={<span className="text-xs font-bold text-fg-2">검수 기준 · 산출물 보기 ({stage.checks.length})</span>} contentClassName="grid gap-2 text-xs leading-5 text-fg-2 sm:grid-cols-2 [word-break:keep-all]">
                <ul className="space-y-1">{stage.checks.map((check) => <li key={check}>• {check}</li>)}</ul>
                <div className="space-y-1.5">
                  <p><strong className="text-fg">산출물:</strong> {stage.output}</p>
                  <p><strong className="text-fg">병행:</strong> {stage.mayRunWith.join(" · ")}</p>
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
  const riskStyle = (risk: string) =>
    risk === "risk" ? ["border-danger/35 bg-danger-soft/15 text-danger", "마감 위험"]
      : risk === "watch" ? ["border-warning/35 bg-warning-soft/15 text-warning", "확인 필요"]
        : risk === "published" ? ["border-success/35 bg-success-soft/15 text-success", "공개됨"]
          : ["border-line bg-canvas text-fg", "정상 흐름"];
  return (
    <section id="rolling-pipeline" className="scroll-mt-24" aria-labelledby="rolling-pipeline-title">
      <SectionHeading id="rolling-pipeline-title" title="실제 연재는 한 회차가 아니라 여러 회차가 동시에 흘러요." />
      <Disclosure
        open={defaultOpen || undefined}
        className="mt-4 rounded-3xl bg-panel p-4 sm:p-5"
        summary={<span><strong className="block text-sm font-bold text-fg [word-break:keep-all]">병렬 회차 보드 · 승인 게이트 {WEBTOON_APPROVAL_GATES.length}종 펼치기</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">회차별 공정·병목·버퍼 감소 속도와 G0–G11 기준을 확인해요.</span></span>}
        contentClassName="space-y-5 pt-4"
      >
        <div className="grid gap-3 md:grid-cols-2">
          {ROLLING_HIGHLIGHTS.map((item) => (
            <div key={item.title} className="rounded-2xl border border-line bg-canvas p-3.5">
              <ArtStrip src={item.art} />
              <strong className="block text-sm font-bold [word-break:keep-all]">{item.title}</strong>
              <p className="mt-0.5 text-xs text-fg-2 [word-break:keep-all]">{item.goal}</p>
            </div>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {WEBTOON_ROLLING_PIPELINE.map((item) => {
            const [tone, status] = riskStyle(item.risk);
            return (
              <article key={item.episode} className={cn("rounded-2xl border p-4", tone)}>
                <div className="flex items-center justify-between gap-3">
                  <strong className="text-base tabular-nums">{item.episode}</strong>
                  <span className="rounded-full border border-current/20 px-2 py-0.5 text-xs font-bold">{item.owner}</span>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold">{item.stage}</span>
                  <span className="opacity-80">{status}</span>
                </div>
              </article>
            );
          })}
        </div>
        <Disclosure
          className="rounded-2xl bg-canvas p-4"
          summary={<span><strong className="block text-base font-bold [word-break:keep-all]">승인 게이트 {WEBTOON_APPROVAL_GATES.length}종 (G0–G11) 기준 보기</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">게이트별 필수 산출물과 잠금 증빙을 펼쳐 확인해요.</span></span>}
          contentClassName="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
        >
          {WEBTOON_APPROVAL_GATES.map((gate) => (
            <div key={gate.id} className="rounded-2xl border border-line bg-panel p-3.5">
              <p className="text-xs font-bold text-accent tabular-nums">{gate.id}</p>
              <strong className="mt-0.5 block text-sm [word-break:keep-all]">{gate.title}</strong>
              <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">{gate.evidence}</p>
            </div>
          ))}
        </Disclosure>
      </Disclosure>
    </section>
  );
}

type ChoiceItem<T extends string> = { readonly id: T; readonly labelKo: string; readonly descriptionKo?: string };

function ChoiceGroup<T extends string>({ id, title, items, value, onChange }: { readonly id: string; readonly title: string; readonly items: readonly ChoiceItem<T>[]; readonly value: T; readonly onChange: (value: T) => void }) {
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
            <span id={`${id}-${item.id}-title`} className="block text-sm font-bold [word-break:keep-all]">{item.labelKo}</span>
            {item.descriptionKo ? <span className="mt-0.5 block line-clamp-1 text-xs text-fg-2 [word-break:keep-all]">{item.descriptionKo}</span> : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function OnboardingGuide({ selection, onChange }: { readonly selection: WebtoonOnboardingSelection; readonly onChange: (next: WebtoonOnboardingSelection) => void }) {
  const plan = useMemo(() => buildWebtoonOnboardingPlan(selection), [selection]);
  const href = useMemo(() => webtoonOnboardingStartHref(selection), [selection]);
  return (
    <section id="production-onboarding" className="scroll-mt-24" aria-labelledby="production-onboarding-title">
      <SectionHeading eyebrow="PRODUCTION ONBOARDING" title="현재 가진 자료에서 첫 산출물까지 바로 연결해요." caption="자료·목표·인원·주기를 고르면 시작 체크리스트를 만들어요." />
      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(20rem,.85fr)]">
        <div className="grid gap-3.5 rounded-3xl border border-line bg-panel p-4 sm:p-5">
          <ChoiceGroup<WebtoonStartingPointId> id="webtoon-start" title="1. 지금 가지고 있는 자료" items={WEBTOON_STARTING_POINTS} value={selection.startingPoint} onChange={(startingPoint) => onChange({ ...selection, startingPoint })} />
          <ChoiceGroup<WebtoonOnboardingGoalId> id="webtoon-goal" title="2. 이번 프로젝트의 목표" items={WEBTOON_ONBOARDING_GOALS} value={selection.goal} onChange={(goal) => onChange({ ...selection, goal })} />
          <ChoiceGroup<WebtoonTeamModelId> id="webtoon-team" title="3. 제작 인원" items={WEBTOON_TEAM_MODELS} value={selection.teamModel} onChange={(teamModel) => onChange({ ...selection, teamModel })} />
          <ChoiceGroup<WebtoonCadenceId> id="webtoon-cadence" title="4. 예상 연재 주기" items={WEBTOON_CADENCES} value={selection.cadence} onChange={(cadence) => onChange({ ...selection, cadence })} />
        </div>
        <aside className="h-fit rounded-3xl border border-accent/30 bg-accent-soft/20 p-5 xl:sticky xl:top-24" aria-live="polite">
          <h3 id="production-onboarding-title" className="text-xl font-bold [word-break:keep-all]">{plan.titleKo}</h3>
          <p className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">{plan.summaryKo}</p>
          <div className="mt-4 rounded-2xl bg-panel p-3.5">
            <p className="text-xs font-bold text-fg-3">첫 번째 승인 마일스톤</p>
            <p className="mt-1 text-sm font-bold [word-break:keep-all]">{plan.milestoneKo}</p>
          </div>
          <ol className="mt-4 space-y-2">
            {plan.tasksKo.map((task, index) => (
              <li key={task} className="flex items-start gap-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-on-accent tabular-nums">{index + 1}</span>
                <span>{task}</span>
              </li>
            ))}
          </ol>
          <Link className={cn(primaryBtnClass, "mt-5 w-full")} to={href}>이 제작 트랙으로 시작<ArrowRight size={16} aria-hidden="true" /></Link>
        </aside>
      </div>
    </section>
  );
}

export function WebtoonProcessPage() {
  const { hash: routerHash } = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeView, setActiveView] = useState<ProcessGuideView>(() => parseProcessGuideViewParam(searchParams.get("view"), guideViewFromLocationHash()));
  const [productionModel, setProductionModel] = useState<WebtoonProductionModelId>(() => parseProductionModelParam(searchParams.get("model")));
  const [selection, setSelection] = useState<WebtoonOnboardingSelection>(DEFAULT_WEBTOON_ONBOARDING_SELECTION);
  const [copiedProcessUrl, setCopiedProcessUrl] = useState(false);

  const initialHash = routerHash || locationHash();
  const industryHashOpen = initialHash === "#industry-flow";
  const lifecycleHashOpen = initialHash === "#lifecycle" || initialHash.startsWith("#lifecycle-");
  const episodeHashOpen = initialHash === "#episode-pipeline" || initialHash.startsWith("#episode-stage-");
  const rollingHashOpen = initialHash === "#rolling-pipeline";
  const supportHashOpen = initialHash === "#site-production-support" || initialHash.startsWith("#episode-stage-");
  const toolchainHashOpen = initialHash === "#process-toolchain";
  const sustainableHashOpen = initialHash === "#sustainable-title" || initialHash === "#sustainable";
  useDocumentTitle("실제 웹툰 제작 과정 · 툰스튜디오");

  const updateParam = (key: string, value: string, defaultValue: string) => {
    setCopiedProcessUrl(false);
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
  const handleCopyProcessUrl = async () => {
    const query = searchParams.toString();
    setCopiedProcessUrl(await copyText(`${window.location.origin}/learn/process${query ? `?${query}` : ""}`));
  };
  const handleExportProcessCsv = () => {
    downloadWebtoonProcessCsv("toonstudio-webtoon-process.csv", buildWebtoonProcessCsv(productionModel, activeView));
  };

  return (
    <LearningReferenceLayout
      eyebrow="WEBTOON PRODUCTION SYSTEM"
      title="기획부터 계약·제작·연재 운영까지"
      intro="생애주기·회차 공정·병렬 운영을 한눈에 보고 시작 트랙을 고르세요."
      actions={(
        <>
          <button type="button" className={primaryBtnClass} onClick={() => jumpToView("onboarding")}>내 제작 트랙 만들기<ArrowRight size={16} aria-hidden="true" /></button>
          <Link className={secondaryBtnClass} to="/learn/careers"><Users size={16} aria-hidden="true" />직무별 역할</Link>
          <button type="button" onClick={() => void handleCopyProcessUrl()} className={secondaryBtnClass}>
            <Link2 size={16} aria-hidden="true" />{copiedProcessUrl ? "제작 과정 주소 복사됨" : "제작 과정 주소 복사"}
          </button>
          <button type="button" onClick={handleExportProcessCsv} className={secondaryBtnClass}>
            <Download size={16} aria-hidden="true" />생애주기·회차 공정 CSV
          </button>
        </>
      )}
    >
      <AtelierPageVisualHero
        imageSrc="/brand/atelier-page-heroes/hero-webtoon-process.webp"
        imageAlt="웹툰 기획부터 선화, 채색, 연재 검수로 이어지는 제작 작업대 일러스트"
        title="12단계 생애주기와 14단계 회차 공정"
        subtitle="권리 확인부터 롤링 연재까지 필요한 구간만 펼쳐 보세요."
        disclosureLabel="제작 과정 안내 보기"
        disclosureCount={2}
        chips={[
          { label: "생애주기", value: `${WEBTOON_LIFECYCLE_PHASES.length}단계` },
          { label: "회차 공정", value: `${WEBTOON_EPISODE_PIPELINE.length}단계` },
          { label: "승인 게이트", value: `${WEBTOON_APPROVAL_GATES.length}종` },
        ]}
      >
        <p className="m-0">제작 모델과 보기 탭을 고르면 주소에 그대로 남아 팀원과 공유할 수 있어요.</p>
        <p className="m-0">상단 CSV 버튼으로 현재 선택한 모델·보기의 공정표를 내려받을 수 있어요.</p>
      </AtelierPageVisualHero>

      <section id="industry-flow" className="scroll-mt-24" aria-labelledby="industry-flow-title">
        <SectionHeading id="industry-flow-title" title="한눈에 보는 웹툰 제작 5단계" />
        <Disclosure
          open={industryHashOpen || undefined}
          className="mt-4 rounded-3xl bg-panel p-4 sm:p-5"
          summary={<span><strong className="block text-sm font-bold text-fg [word-break:keep-all]">5단계 제작 흐름 갤러리 펼치기</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">단계를 누르면 아래 상세 공정 보기로 바로 이동해요.</span></span>}
          contentClassName="pt-4"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {STAGE_GALLERY.map((stage) => (
              <button key={stage.step} type="button" onClick={() => jumpToView(stage.view)} className={cn("flex min-h-11 flex-col rounded-2xl border border-line bg-canvas p-3 text-left hover:border-accent/45 hover:bg-raised", pressMotion, focusRing)}>
                <ArtStrip src={stage.art} />
                <span className="text-xs font-bold text-accent tabular-nums">STEP {stage.step}</span>
                <strong className="mt-0.5 text-sm font-bold text-fg [word-break:keep-all]">{stage.title}</strong>
                <span className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">{stage.goal}</span>
                <span className="mt-2.5 flex flex-wrap gap-1">
                  {stage.chips.map((chip) => <span key={chip} className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2">{chip}</span>)}
                </span>
              </button>
            ))}
          </div>
        </Disclosure>
      </section>

      <SurfaceTelemetryAudioHud
        testId="webtoon-process-telemetry-hud"
        audioButtonTestId="webtoon-process-audio-btn"
        title="웹툰 제작 파이프라인 전체 구성"
        summaryBadge={GUIDE_VIEWS.find((v) => v.id === activeView)?.label ?? "작품 생애주기"}
        segments={[
          { id: "lifecycle", label: "생애주기", value: WEBTOON_LIFECYCLE_PHASES.length, unit: "단계", tone: "accent" },
          { id: "episode", label: "회차 공정", value: WEBTOON_EPISODE_PIPELINE.length, unit: "단계", tone: "good" },
          { id: "gates", label: "승인 게이트", value: WEBTOON_APPROVAL_GATES.length, unit: "종", tone: "cool" },
          { id: "rolling", label: "롤링 보드", value: WEBTOON_ROLLING_PIPELINE.length, unit: "회차", tone: "warn" },
        ]}
      />

      <ProductionModelSelector selected={productionModel} onSelect={selectModel} />

      <section id="guide-workspace" className="scroll-mt-20" aria-label="웹툰 제작 과정 상세 보기">
        <nav className="grid gap-2 rounded-3xl border border-line bg-panel p-2 sm:grid-cols-2 lg:grid-cols-4" aria-label="제작 과정 보기 전환">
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
                  <strong className="block text-sm [word-break:keep-all]">{view.label}</strong>
                  <span className="mt-0.5 block text-xs text-fg-3 [word-break:keep-all]">{view.caption}</span>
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
              <Disclosure open={supportHashOpen || undefined} className="rounded-3xl bg-panel p-4 sm:p-6" summary={<span><strong className="block text-sm font-bold text-fg [word-break:keep-all]">작업공간 연결 기준 14단계 펼치기</strong><span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">단계별 입력·인계·반복 감소 기능을 확인해요.</span></span>} contentClassName="pt-5">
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
              <span className="block text-xs font-bold text-accent">PROCESS TOOLCHAIN</span>
              <strong className="mt-0.5 block text-base font-bold [word-break:keep-all]">공정별 외부 도구 · 내장 기능 13단계 비교</strong>
              <span className="mt-0.5 block text-xs text-fg-2 [word-break:keep-all]">각 단계 도구 목록과 연습 랩을 펼쳐 확인해요.</span>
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
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-accent"><ShieldCheck size={16} aria-hidden="true" />지속 가능한 연재</p>
            <h2 id="sustainable-title" className="mt-1 text-xl font-bold [word-break:keep-all]">마감 관리는 속도가 아니라 지속 가능한 시스템이에요.</h2>
          </div>
          <button type="button" onClick={() => jumpToView("onboarding")} className={cn(primaryBtnClass, "w-full shrink-0 lg:w-auto")}>
            시작 안내 설정하기<ClipboardCheck size={17} aria-hidden="true" />
          </button>
        </div>
        <Disclosure
          open={sustainableHashOpen || undefined}
          className="px-4"
          summary={<span className="text-xs font-bold text-fg-2 [word-break:keep-all]">지속 가능 운영 기준 · 참고 자료 ({WEBTOON_PROCESS_REFERENCES.length})</span>}
          contentClassName="space-y-3"
        >
          <div className="flex flex-wrap gap-2">
            {["공정별 소요시간", "버퍼 감소 속도", "수정 누적·부재 대응", "휴재·복귀 런북"].map((item) => (
              <span key={item} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-panel px-3 py-1 text-xs font-semibold">
                <CheckCircle2 size={13} className="shrink-0 text-success" aria-hidden="true" />{item}
              </span>
            ))}
          </div>
          <div className="grid gap-2.5 md:grid-cols-2">
            {WEBTOON_PROCESS_REFERENCES.map((reference) => (
              <a key={reference.href} href={reference.href} target="_blank" rel="noopener noreferrer" className="min-h-11 rounded-xl border border-line bg-panel p-3 transition-colors hover:border-accent/40 hover:bg-raised">
                <strong className="block text-xs font-bold [word-break:keep-all]">{reference.label}</strong>
                <span className="mt-1 block text-xs text-fg-2 [word-break:keep-all]">{reference.description}</span>
              </a>
            ))}
          </div>
        </Disclosure>
      </section>
    </LearningReferenceLayout>
  );
}
