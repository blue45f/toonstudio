import { ArrowRight, BookOpen, Bot, Boxes, Brush, ClipboardCheck, FileOutput, Map as MapIcon, PanelsTopLeft, Users, Workflow, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { IntroPrimaryLink, IntroSecondaryLink, IntroSectionHeading } from "./public/intro-primitives";
import { INTRO_CARD } from "./public/intro-tokens";

const SCOPE = "domains.marketing.StudioIntroNarrative";

interface NarrativeCopy {
  readonly title: string;
  readonly body: string;
  readonly action: string;
}

interface FlowStep {
  readonly id: string;
  readonly icon: LucideIcon;
  readonly href: string;
  readonly ko: NarrativeCopy;
  readonly en: NarrativeCopy;
}

interface BridgeItem {
  readonly icon: LucideIcon;
  readonly href: string;
  readonly ko: NarrativeCopy;
  readonly en: NarrativeCopy;
}

const FLOW_STEPS: readonly FlowStep[] = [
  {
    id: "plan", icon: BookOpen, href: "/story-lab",
    ko: { title: "기획·대본", body: "세계관과 인물, 회차별 대본을 한 프로젝트에 모아 둬요.", action: "기획 시작" },
    en: { title: "Plan and script", body: "Keep your world, characters, seasons, and episode scripts in one project.", action: "Start planning" },
  },
  {
    id: "storyboard", icon: PanelsTopLeft, href: "/studio/new",
    ko: { title: "콘티·컷 구성", body: "대본을 컷으로 나누고 세로 스크롤 호흡에 맞춰 배치해요.", action: "콘티 만들기" },
    en: { title: "Storyboard and panels", body: "Break the script into panels and pace them for vertical scroll.", action: "Create a storyboard" },
  },
  {
    id: "create", icon: Brush, href: "/studio",
    ko: { title: "2D·3D 제작", body: "선화와 채색, 식자부터 3D 포즈와 카메라 구도까지 한 작업대에서 그려요.", action: "작업실 열기" },
    en: { title: "Create in 2D and 3D", body: "Draw line art, color, and lettering alongside 3D poses and camera framing.", action: "Open the studio" },
  },
  {
    id: "collaborate", icon: Workflow, href: "/production",
    ko: { title: "일정·협업", body: "담당자와 마감, 수정 인계를 실제 원고 파일에 바로 묶어 둬요.", action: "제작 흐름 보기" },
    en: { title: "Schedule and collaborate", body: "Tie owners, deadlines, and handoffs directly to the live manuscript files.", action: "Open production" },
  },
  {
    id: "review", icon: ClipboardCheck, href: "/production/projects/sample-project/review",
    ko: { title: "검토·승인", body: "검수본 위에 바로 피드백을 남기고 수정본과 최종 승인본을 구분해요.", action: "샘플 검토 체험" },
    en: { title: "Review and approve", body: "Leave pinned notes on a review build and keep revisions separate from approved cuts.", action: "Try sample review" },
  },
  {
    id: "publish", icon: FileOutput, href: "/studio/publish",
    ko: { title: "연재·배포", body: "플랫폼 규격과 소재 권리를 점검한 뒤 모바일 화면으로 마지막 확인을 해요.", action: "연재 준비" },
    en: { title: "Publish and deliver", body: "Verify platform specs and asset rights, then check mobile legibility before release.", action: "Prepare to publish" },
  },
];

const BRIDGE_ITEMS: readonly BridgeItem[] = [
  {
    icon: Brush, href: "/studio/canvas",
    ko: { title: "전문 2D 드로잉", body: "브러시와 레이어, 선택, 보정, 컷, 말풍선, 식자를 한 작업실에서.", action: "캔버스 열기" },
    en: { title: "Professional 2D drawing", body: "Brushes, layers, selection, adjustments, panels, balloons and lettering in one workspace.", action: "Open the canvas" },
  },
  {
    icon: Boxes, href: "/studio/assets/characters/new",
    ko: { title: "3D 캐릭터·배경", body: "프리셋 캐릭터의 포즈와 3D 배경·카메라 구도를 현재 컷에 연결.", action: "3D 캐릭터 만들기" },
    en: { title: "3D characters and backgrounds", body: "Pose preset characters and connect 3D sets and camera framing to the current panel.", action: "Create a 3D character" },
  },
  {
    icon: Users, href: "/production",
    ko: { title: "협업·제작 관리", body: "담당자와 마감, 수정 요청, 승인을 실제 작업물에 연결.", action: "제작 관리 열기" },
    en: { title: "Collaboration and production", body: "Connect owners, deadlines, revision requests and approvals to the actual work.", action: "Open production" },
  },
  {
    icon: MapIcon, href: "/studio/space",
    ko: { title: "가상 스튜디오", body: "내 캐릭터로 걷고 만나며 팀과 같은 공간에서 작업.", action: "가상 스튜디오 입장" },
    en: { title: "Virtual studio", body: "Walk, meet and work with your team in one shared space as your character.", action: "Enter the virtual studio" },
  },
  {
    icon: Bot, href: "/studio/ai-lab",
    ko: { title: "AI 보조", body: "반복 작업과 아이디어 탐색을 돕고, 적용 여부는 창작자가 결정.", action: "AI 도구 보기" },
    en: { title: "AI assistance", body: "Help with repetition and exploration while the creator decides what is applied.", action: "See AI tools" },
  },
];

/**
 * 소개 첫 화면 — 평평한 면 위에 제목·한 줄 설명·행동만 둔다. 배경 그림·영상·스크림은 없다.
 */
export function StudioIntroHeroStage({
  eyebrow,
  titleId,
  title,
  lede,
  actions,
}: {
  /** 실제 분류 이름일 때만 넘긴다. */
  readonly eyebrow?: string;
  readonly titleId: string;
  readonly title: string;
  readonly lede: string;
  readonly actions: ReactNode;
}) {
  return (
    <header className="rounded-2xl border border-line bg-panel px-6 py-10 sm:px-10 sm:py-14">
      <div className="max-w-3xl">
        {eyebrow ? <p className="text-sm font-semibold text-fg-2">{eyebrow}</p> : null}
        <h1 id={titleId} className="mt-2 font-display text-4xl font-bold leading-[1.15] tracking-[-0.03em] text-fg break-keep text-balance sm:text-5xl">
          {title}
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-fg-2 break-keep text-pretty sm:text-lg">
          {lede}
        </p>
        <div className="mt-7 flex flex-wrap gap-3">{actions}</div>
      </div>
    </header>
  );
}

/** 제작 흐름 6단계. 단계마다 할 일 한 줄과 여는 화면 하나. 순서는 목록(ol)이 말한다. */
export function StudioIntroFlow() {
  const bi = useBilingualLocalizer(SCOPE);
  return (
    <section id="creator-flow" className="cf-shell mt-14 sm:mt-20" aria-labelledby="creator-process-title">
      <IntroSectionHeading
        id="creator-process-title"
        title={bi("앞 단계의 작업이 다음 단계로 바로 넘어가요.", "Each stage hands off directly to the next.")}
        body={bi("프로젝트 하나에 지금 할 일과 다음 단계가 이어져 있어요.", "One project keeps your current task and the next stage lined up.")}
      />
      <ol className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {FLOW_STEPS.map((step) => {
          const Icon = step.icon;
          const copy = bi(step.ko, step.en);
          return (
            <li key={step.id} className="grid min-w-0 gap-3 rounded-xl border border-line bg-card p-4">
              <div className="flex items-center gap-2">
                <Icon size={17} className="text-fg-2" aria-hidden="true" />
                <h3 className="min-w-0 break-keep text-base font-bold text-fg">{copy.title}</h3>
              </div>
              <p className="break-keep text-sm leading-6 text-fg-2">{copy.body}</p>
              <Link href={step.href} className="mt-auto inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-fg-2 hover:text-fg hover:underline">
                {copy.action}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** 기능 목록: 기능마다 선 아이콘 하나와 설명, 여는 화면. 그림 썸네일은 두지 않는다. */
export function StudioIntroBridge() {
  const bi = useBilingualLocalizer(SCOPE);
  return (
    <section id="creator-bridge" className="cf-shell mt-14 sm:mt-20" aria-labelledby="creator-bridge-title">
      <IntroSectionHeading
        id="creator-bridge-title"
        title={bi("2D 원고와 3D 장면, 팀 검수까지 한 작품 안에서.", "2D pages, 3D sets, and review under one work.")}
        body={bi("프로그램마다 파일을 내보내고 다시 열지 않아도 돼요. 같은 회차와 컷 위에서 작업을 이어 가요.", "No exporting and re-importing across apps. Keep working on the same episode and panels.")}
      />
      <ul className="mt-6 grid gap-3 lg:grid-cols-2">
        {BRIDGE_ITEMS.map((item) => (
          <li key={item.href} className="min-w-0">
            <BridgeRow item={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function BridgeRow({ item }: { readonly item: BridgeItem }) {
  const bi = useBilingualLocalizer(SCOPE);
  const Icon = item.icon;
  const copy = bi(item.ko, item.en);
  return (
    <Link href={item.href} className={`${INTRO_CARD} group grid h-full grid-cols-[2.75rem_minmax(0,1fr)] items-start gap-3 p-4`}>
      <span className="grid size-11 place-items-center rounded-lg border border-line text-fg-2" aria-hidden="true">
        <Icon size={20} />
      </span>
      <span className="min-w-0">
        <span className="block font-bold leading-snug text-fg">{copy.title}</span>
        <span className="mt-1 block break-keep text-sm leading-6 text-fg-2">{copy.body}</span>
        <span className="mt-1.5 inline-flex items-center gap-1 text-sm font-semibold text-fg-2 group-hover:text-fg">{copy.action}<ArrowRight size={14} aria-hidden="true" /></span>
      </span>
    </Link>
  );
}

/**
 * 마감: 소개 서사의 끝 문장과 시작 행동. 배경 영상·배지 없이 평평한 면 하나.
 * 소개 여정 페이저는 호출부가 아래에 붙인다.
 */
export function StudioIntroClosing() {
  const bi = useBilingualLocalizer(SCOPE);
  return (
    <section className="cf-shell mt-14 sm:mt-20" aria-labelledby="creator-closing-title">
      <div className="rounded-2xl border border-line bg-panel px-6 py-10 sm:px-10 sm:py-12">
        <h2 id="creator-closing-title" tabIndex={-1} className="max-w-3xl text-balance break-keep text-2xl font-bold tracking-tight text-fg sm:text-3xl">
          {bi("작품을 시작할 때부터 독자에게 공개할 때까지.", "From the moment a work begins to the moment readers see it.")}
        </h2>
        <p className="mt-3 max-w-[38rem] break-keep text-base leading-7 text-fg-2">
          {bi("대본, 2D 작화, 3D 배경, 팀 검수, 연재 내보내기까지 프로젝트 하나에서 마무리해요.", "Finish scripts, 2D art, 3D sets, team review and episode export inside one project.")}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <IntroPrimaryLink href="/studio/new">{bi("새 작품 시작하기", "Start a new work")}</IntroPrimaryLink>
          <IntroSecondaryLink href="/production/projects/sample-project/overview">{bi("샘플 제작 흐름 보기", "See a sample workflow")}</IntroSecondaryLink>
        </div>
      </div>
    </section>
  );
}
