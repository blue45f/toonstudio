import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";

import { useAtelierMotion } from "@/shared/components/site-experience/use-atelier-motion";
import { useBilingualLocalizer } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { IntroPrimaryLink, IntroSecondaryLink, IntroSectionHeading } from "./public/intro-primitives";
import { StudioIntroProof } from "./studio-intro-proof/StudioIntroProof";
import { StudioFlowPanel, type StudioFlowScene } from "./StudioFlowPanel";
import "./studio-episode-strip.css";

const SCOPE = "domains.marketing.StudioIntroNarrative";

interface NarrativeCopy {
  readonly title: string;
  readonly body: string;
  readonly action: string;
}

interface FlowStep {
  readonly id: StudioFlowScene;
  readonly href: string;
  readonly ko: NarrativeCopy;
  readonly en: NarrativeCopy;
}

const FLOW_STEPS: readonly FlowStep[] = [
  {
    id: "plan", href: "/story-lab",
    ko: { title: "기획·대본", body: "마감 직전, 갈매기가 작가의 원고를 물고 달아나요.", action: "이야기 구상하기" },
    en: { title: "Plan and script", body: "Just before the deadline, a gull steals the artist’s page.", action: "Plan a story" },
  },
  {
    id: "storyboard", href: "/create?intent=my-story",
    ko: { title: "콘티", body: "달리는 발, 놀란 눈, 날아가는 원고를 세 컷으로 나눠요.", action: "콘티 시작하기" },
    en: { title: "Storyboard", body: "Three panels. Running feet, startled eyes, a page in flight.", action: "Start a storyboard" },
  },
  {
    id: "create", href: "/studio",
    ko: { title: "작화", body: "항구의 구도를 잡고 하늘을 가로지르는 갈매기를 그려요.", action: "내 작업 열기" },
    en: { title: "Draw", body: "Frame the harbor and draw the gull gliding across the sky.", action: "Open my work" },
  },
  {
    id: "review", href: "/production/projects/sample-project/review",
    ko: { title: "팀 검수", body: "‘원고가 더 잘 보이게.’ 마지막 컷에 표시를 남겨요.", action: "검수 예시 보기" },
    en: { title: "Team review", body: "Mark the last panel with a note. “Make the page easier to see.”", action: "Try sample review" },
  },
  {
    id: "publish", href: "/studio/publish",
    ko: { title: "내보내기", body: "휴대폰 화면에서 원고가 잘 보이면 파일로 저장해요.", action: "검수·내보내기 열기" },
    en: { title: "Export", body: "Check the last panel on a phone, then save the episode as a file.", action: "Review and export" },
  },
  {
    id: "collaborate", href: "/production",
    ko: { title: "다음 화", body: "이번 화 검수를 마쳤어요. 다음 화 마감은 금요일이에요.", action: "연재 관리 열기" },
    en: { title: "Next episode", body: "This episode has passed review. The next one is due Friday.", action: "Manage series" },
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
  const { motionAllowed, saveData } = useAtelierMotion({ honorDefaultCalm: false });
  return (
    <section id="creator-flow" className="cf-shell mt-14 sm:mt-20" aria-labelledby="creator-process-title">
      <IntroSectionHeading
        id="creator-process-title"
        title={bi("갈매기가 훔친 원고", "The Gull and the Missing Page")}
        body={bi("한 줄짜리 이야기가 연재작이 되는 과정을 여섯 컷으로 따라가 보세요.", "Follow one idea through six panels, from a single line to an ongoing series.")}
      />
      <ol className="studio-strip" data-motion-enabled={motionAllowed && !saveData}>
        {FLOW_STEPS.map((step, index) => {
          const copy = bi(step.ko, step.en);
          const id = `creator-step-${step.id}`;
          return (
            <li key={step.id} data-step={step.id}>
              <Link
                href={step.href}
                prefetch={false}
                className="studio-strip__link"
                aria-labelledby={`${id}-title ${id}-action`}
                aria-describedby={`${id}-story`}
              >
                <div className="studio-strip__art">
                  <StudioFlowPanel scene={step.id} />
                </div>
                <div className="studio-strip__words">
                  <h3 id={`${id}-title`}>
                    <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                    {copy.title}
                  </h3>
                  <p id={`${id}-story`}>{copy.body}</p>
                  <span id={`${id}-action`} className="studio-strip__action">
                    {copy.action}<ArrowRight size={16} aria-hidden="true" />
                  </span>
                </div>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** 기능 다섯 갈래: 작업실 화면 한 장(교정지)에 번호 핀을 꽂고, 이름표가 곧 여는 화면 링크다. */
export function StudioIntroBridge() {
  const bi = useBilingualLocalizer(SCOPE);
  return (
    <section id="creator-bridge" className="cf-shell mt-14 sm:mt-20" aria-labelledby="creator-bridge-title">
      <IntroSectionHeading
        id="creator-bridge-title"
        title={bi("원고를 펼치면 무엇이 보일까요?", "What’s on the drawing desk?")}
        body={bi("작업실 그림에서 번호를 고르면 그 도구로 이동해요.", "Choose a number on the studio illustration to open the tool.")}
      />
      <div className="mt-6">
        <StudioIntroProof />
      </div>
    </section>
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
          {bi("당신의 첫 컷은 어떤 장면인가요?", "What happens in your first panel?")}
        </h2>
        <p className="mt-3 max-w-[38rem] break-keep text-base leading-7 text-fg-2">
          {bi("빈 원고에 그림을 그리거나 한 줄짜리 이야기로 콘티를 시작해 보세요.", "Start drawing on a blank page or turn one line of dialogue into a storyboard.")}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <IntroPrimaryLink href="/create">{bi("새 작품 시작하기", "Start a new work")}</IntroPrimaryLink>
          <IntroSecondaryLink href="/production/projects/sample-project/overview">{bi("샘플 제작 흐름 보기", "See a sample workflow")}</IntroSecondaryLink>
        </div>
      </div>
    </section>
  );
}
