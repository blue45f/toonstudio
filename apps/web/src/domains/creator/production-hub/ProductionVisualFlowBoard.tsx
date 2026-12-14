import {
  ArrowRight, BadgeCheck, BriefcaseBusiness, ChevronDown, ClipboardCheck, Columns2,
  GalleryVerticalEnd, Kanban, Layers3, LayoutDashboard, MessageSquareMore, Users, type LucideIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";

import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { ProductionSampleBadge } from "./production-ui";

const SAMPLE_BASE = "/production/projects/sample-project";
type PigmentDomain = "3d" | "draw" | "character" | "collab" | "market";
interface Copy { readonly ko: string; readonly en: string; }

interface FlowStep {
  readonly id: "board" | "room" | "approve";
  readonly domain: "3d" | "draw" | "market";
  readonly iconSrc: string;
  readonly stage: Copy;
  readonly title: Copy;
  readonly copy: Copy;
  readonly href: string;
}

const FLOW_STEPS: readonly FlowStep[] = [
  {
    id: "board", domain: "3d", iconSrc: "/brand/toonstudio-premium-icons/projects.webp",
    stage: { ko: "마감 배정", en: "Assign deadlines" },
    title: { ko: "마감 정하기", en: "Set deadlines" },
    copy: { ko: "담당과 마감, 진행 상태를 한눈에 확인해요.", en: "Track owners, deadlines and progress." },
    href: `${SAMPLE_BASE}/production?boardLayout=process`,
  },
  {
    id: "room", domain: "draw", iconSrc: "/brand/toonstudio-premium-icons/team.webp",
    stage: { ko: "컷 핀 검수", en: "Pin panel review" },
    title: { ko: "수정 요청하기", en: "Request changes" },
    copy: { ko: "원고 컷 위에 수정 위치를 바로 짚어요.", en: "Pin exact edits directly on panels." },
    href: `${SAMPLE_BASE}/episodes/episode-12`,
  },
  {
    id: "approve", domain: "market", iconSrc: "/brand/toonstudio-premium-icons/create.webp",
    stage: { ko: "최종 승인", en: "Final approval" },
    title: { ko: "검수하고 승인하기", en: "Review and approve" },
    copy: { ko: "수정 완료 여부와 역할 승인을 확인해요.", en: "Verify fixes and role approvals." },
    href: `${SAMPLE_BASE}/review`,
  },
];

interface ModuleCard {
  readonly icon: LucideIcon;
  readonly domain: PigmentDomain;
  readonly title: Copy;
  readonly keyword: Copy;
  readonly href: string;
}

const MODULES: readonly ModuleCard[] = [
  { icon: Kanban, domain: "3d", title: { ko: "공정 보드", en: "Process board" }, keyword: { ko: "담당 · 마감", en: "Owners · Due" }, href: `${SAMPLE_BASE}/production` },
  { icon: MessageSquareMore, domain: "draw", title: { ko: "회차 룸", en: "Episode room" }, keyword: { ko: "컷 핀 코멘트", en: "Pinned notes" }, href: `${SAMPLE_BASE}/episodes/episode-12` },
  { icon: Layers3, domain: "character", title: { ko: "원고·버전", en: "Manuscripts" }, keyword: { ko: "최신 · 최종본", en: "Latest · Final" }, href: `${SAMPLE_BASE}/manuscripts` },
  { icon: Columns2, domain: "draw", title: { ko: "버전 비교", en: "Compare versions" }, keyword: { ko: "선화 ↔ 채색", en: "Line ↔ Color" }, href: `${SAMPLE_BASE}/episodes/episode-12?roomView=compare` },
  { icon: ClipboardCheck, domain: "market", title: { ko: "검수·승인", en: "Review" }, keyword: { ko: "역할 승인", en: "Role sign-off" }, href: `${SAMPLE_BASE}/review` },
  { icon: Users, domain: "collab", title: { ko: "사람·권한", en: "People & access" }, keyword: { ko: "역할 · 권한", en: "Team roles" }, href: "/team/people" },
  { icon: BriefcaseBusiness, domain: "character", title: { ko: "구인·의뢰", en: "Hiring" }, keyword: { ko: "모집 · 외주", en: "Recruit · Hire" }, href: "/collaborate" },
  { icon: GalleryVerticalEnd, domain: "market", title: { ko: "검수본 공개 전시", en: "Approved showcase" }, keyword: { ko: "공개 검수본", en: "Public reviews" }, href: "/showcase/reviews" },
  { icon: LayoutDashboard, domain: "3d", title: { ko: "샘플 프로젝트", en: "Sample project" }, keyword: { ko: "로그인 없이 체험", en: "Instant demo" }, href: `${SAMPLE_BASE}/overview` },
];

/** 공정 단계별 커스텀 컬러 SVG 다이어그램(OKLCH 토큰 전용, 원시색 0건). */
function FlowStepBoardSvg({ id }: { readonly id: FlowStep["id"] }) {
  if (id === "board") {
    return (
      <svg viewBox="0 0 80 42" className="h-10 w-20 shrink-0" aria-hidden="true">
        <rect x="2" y="4" width="22" height="34" rx="4" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1" />
        <rect x="6" y="9" width="14" height="6" rx="1.5" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" />
        <rect x="6" y="18" width="14" height="6" rx="1.5" fill="var(--color-raised)" />
        <rect x="29" y="4" width="22" height="34" rx="4" fill="var(--color-panel)" stroke="var(--spectrum-domain-pigment, var(--color-cool))" strokeWidth="1.3" />
        <rect x="33" y="9" width="14" height="7" rx="1.5" fill="var(--spectrum-domain-pigment, var(--color-cool))" opacity="0.82" />
        <rect x="33" y="19" width="14" height="5" rx="1.5" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" />
        <rect x="56" y="4" width="22" height="34" rx="4" fill="var(--color-panel)" stroke="var(--color-line-strong)" strokeWidth="1" />
        <rect x="60" y="9" width="14" height="6" rx="1.5" fill="var(--color-good)" opacity="0.55" />
      </svg>
    );
  }
  if (id === "room") {
    return (
      <svg viewBox="0 0 80 42" className="h-10 w-20 shrink-0" aria-hidden="true">
        <rect x="8" y="4" width="38" height="34" rx="4" fill="var(--color-card)" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="1.3" />
        <rect x="13" y="9" width="28" height="10" rx="2" fill="var(--color-raised)" />
        <rect x="13" y="22" width="28" height="11" rx="2" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" />
        <circle cx="34" cy="27" r="4.5" fill="var(--spectrum-domain-pigment, var(--color-accent))" />
        <line x1="38.5" y1="27" x2="53" y2="20" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="1.3" strokeDasharray="2 2" />
        <rect x="52" y="10" width="24" height="18" rx="4" fill="var(--color-panel)" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="1.2" />
        <line x1="57" y1="16" x2="71" y2="16" stroke="var(--color-fg-2)" strokeWidth="1.6" strokeLinecap="round" />
        <line x1="57" y1="22" x2="67" y2="22" stroke="var(--color-line-strong)" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 80 42" className="h-10 w-20 shrink-0" aria-hidden="true">
      <rect x="6" y="5" width="44" height="32" rx="4" fill="var(--color-card)" stroke="var(--spectrum-domain-pigment, var(--color-good))" strokeWidth="1.3" />
      <line x1="14" y1="14" x2="40" y2="14" stroke="var(--color-line-strong)" strokeWidth="2" strokeLinecap="round" />
      <line x1="14" y1="21" x2="36" y2="21" stroke="var(--color-line-strong)" strokeWidth="2" strokeLinecap="round" />
      <line x1="14" y1="28" x2="30" y2="28" stroke="var(--color-line-strong)" strokeWidth="2" strokeLinecap="round" />
      <circle cx="60" cy="21" r="13" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" stroke="var(--spectrum-domain-pigment, var(--color-good))" strokeWidth="1.5" />
      <path d="M54 21.5l4 4 8-8.5" fill="none" stroke="var(--spectrum-domain-pigment, var(--color-good))" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function FlowStepCard({ step, index }: { readonly step: FlowStep; readonly index: number }) {
  const bt = useBilingual("ProductionLandingPage");
  const tilt = usePointerTilt<HTMLAnchorElement>({ maxTilt: 4, perspectivePx: 900, enableSpecularRim: true });
  return (
    <li>
      <Link ref={tilt.ref} to={step.href} data-spectrum-domain={step.domain} {...tilt.handlers}
        className="atelier-chromatic-card group flex h-full min-h-24 flex-col p-3.5 outline-none focus-visible:ring-2 focus-visible:ring-accent sm:p-4">
        <div className="flex items-center justify-between gap-2">
          <span aria-hidden="true" className="atelier-emblem-stage size-11 p-1.5">
            <img src={step.iconSrc} alt="" width={36} height={36} loading="lazy" decoding="async" className="size-full object-contain" />
          </span>
          <FlowStepBoardSvg id={step.id} />
        </div>
        <div className="mt-3 flex items-center gap-2">
          <span className="atelier-visual-strip__index" aria-hidden="true">0{index + 1}</span>
          <span className="text-xs font-semibold text-fg-2 [word-break:keep-all]">{bt(step.stage.ko, step.stage.en)}</span>
        </div>
        <strong className="mt-1.5 block text-sm font-semibold text-fg [word-break:keep-all]">{bt(step.title.ko, step.title.en)}</strong>
        <span className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">{bt(step.copy.ko, step.copy.en)}</span>
        <span className="production-front-cta mt-auto inline-flex items-center gap-1 pt-2.5 text-xs font-semibold">
          {bt("열어 보기", "Open")}
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
        </span>
      </Link>
    </li>
  );
}

/** 히어로 아래 3단계 인터랙티브 공정 미니 보드(마감 배정 → 컷 핀 검수 → 최종 승인). */
export function ProductionVisualFlowBoard() {
  const bt = useBilingual("ProductionLandingPage");
  return (
    <section aria-labelledby="production-flow-title" className="production-front-flow mt-6 sm:mt-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="production-flow-title" className="text-xl font-semibold tracking-tight text-fg [word-break:keep-all]">
            {bt("어떤 작업을 해 볼까요?", "What would you like to try?")}
          </h2>
          <p className="mt-1 text-sm text-fg-2 [word-break:keep-all]">
            {bt("마감 배정 → 컷 핀 검수 → 최종 승인 흐름을 샘플에서 바로 열어 보세요.", "Try deadline assignment, pinned panel review, and final approval in the sample.")}
          </p>
        </div>
        <ProductionSampleBadge label={bt("예시 데이터", "Example data")} />
      </div>
      <ol className="mt-4 grid gap-3 sm:grid-cols-3">
        {FLOW_STEPS.map((step, index) => <FlowStepCard key={step.id} step={step} index={index} />)}
      </ol>
    </section>
  );
}

/** 9종 제작 관리 도구를 도메인 안료별 컬러 아이콘 타일 + 1줄 키워드로 압축한다. */
export function ProductionModuleVisualGrid() {
  const bt = useBilingual("ProductionLandingPage");
  const detailsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || !details?.open) return;
      event.preventDefault();
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus();
    }
    details.addEventListener("keydown", closeOnEscape);
    return () => details.removeEventListener("keydown", closeOnEscape);
  }, []);

  return (
    <section className="mt-6" aria-label={bt("제작 관리 도구", "Production management tools")}>
      <details ref={detailsRef} aria-labelledby="production-tools-title" className="group/tools rounded-2xl border border-line bg-card p-3 sm:p-4">
        <summary id="production-tools-title" className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-1 text-sm font-semibold text-fg outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent [word-break:keep-all] [&::-webkit-details-marker]:hidden">
          {bt("제작 도구 더 보기", "More production tools")}
          <ChevronDown className="size-4 shrink-0 transition-transform group-open/tools:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <p className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
          {bt("원고·버전, 팀 권한, 구인·의뢰 도구가 모여 있어요. 샘플 화면의 데이터는 예시예요.", "Manuscripts, versions, team access and hiring live here. Sample screens use illustrative data.")}
        </p>
        <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {MODULES.map((module) => {
            const Icon = module.icon;
            return (
              <li key={module.href + module.title.ko}>
                <Link to={module.href} data-spectrum-domain={module.domain}
                  className="atelier-chromatic-card group flex h-full min-h-14 items-center gap-3 p-3 outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl border border-line"
                    style={{ backgroundColor: "var(--spectrum-domain-pigment-soft, var(--color-accent-soft))", borderColor: "var(--spectrum-domain-pigment-border, var(--color-line))", color: "var(--spectrum-domain-pigment, var(--color-accent))" }}>
                    <Icon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate text-sm font-semibold text-fg [word-break:keep-all]">{bt(module.title.ko, module.title.en)}</strong>
                    <span className="mt-0.5 block truncate text-xs text-fg-2 [word-break:keep-all]">{bt(module.keyword.ko, module.keyword.en)}</span>
                  </span>
                  <ArrowRight className="size-3.5 shrink-0 text-fg-3 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      </details>
      <p className="mt-2 px-1 text-xs text-fg-3 [word-break:keep-all]">{bt("원고·버전, 사람·권한, 구인·의뢰는 더 보기에서 찾으세요.", "Find manuscripts, people, access and hiring in More tools.")}</p>
    </section>
  );
}

const SAMPLE_PIPELINE_EPISODES = [
  { epKo: "11화", epEn: "Ep. 11", stageKo: "최종 승인", stageEn: "Approved", ownerKo: "검수 완료", ownerEn: "Ready", domain: "market" as const },
  { epKo: "12화", epEn: "Ep. 12", stageKo: "컷 핀 검수", stageEn: "Pin review", ownerKo: "채색 수정 1건", ownerEn: "1 fix pinned", domain: "draw" as const },
  { epKo: "13화", epEn: "Ep. 13", stageKo: "마감 배정", stageEn: "Scheduled", ownerKo: "콘티 진행", ownerEn: "Storyboarding", domain: "3d" as const },
] as const;

/** 연결된 프로젝트가 없을 때 보여 주는 샘플 3화 파이프라인 비주얼 프리뷰. */
export function ProductionEmptyPipelinePreview() {
  const bt = useBilingual("ProductionLandingPage");
  return (
    <div className="mb-4 space-y-2.5" data-testid="production-empty-pipeline-preview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="atelier-emblem-stage size-8 p-1" data-spectrum-domain="collab">
            <img src="/assets/studio/vibrant-sprites/emblem-production.webp" alt="" width={24} height={24} loading="lazy" decoding="async" className="size-full object-contain" />
          </span>
          <p className="text-xs font-semibold text-fg [word-break:keep-all]">{bt("3화 연재 파이프라인 예시", "Sample 3-episode pipeline")}</p>
        </div>
        <ProductionSampleBadge label={bt("예시 데이터", "Example data")} />
      </div>
      <ol className="atelier-visual-strip" data-spectrum-domain="collab" aria-label={bt("샘플 3화 진행 흐름", "Sample 3-episode pipeline flow")}>
        {SAMPLE_PIPELINE_EPISODES.map((ep, index) => (
          <li key={ep.epKo} className="atelier-visual-strip__step" data-spectrum-domain={ep.domain}>
            <span className="atelier-visual-strip__index" aria-hidden="true">0{index + 1}</span>
            <span className="min-w-0 flex-1">
              <strong className="flex items-center gap-1.5 text-xs font-semibold text-fg [word-break:keep-all]">
                <span className="tabular-nums">{bt(ep.epKo, ep.epEn)}</span><span>· {bt(ep.stageKo, ep.stageEn)}</span>
              </strong>
              <span className="block truncate text-xs text-fg-3 [word-break:keep-all]">{bt(ep.ownerKo, ep.ownerEn)}</span>
            </span>
            {ep.domain === "market" ? <BadgeCheck size={15} className="shrink-0 text-good" aria-hidden="true" /> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
