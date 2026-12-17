import { translateCurrentStaticSourceText, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { FileText, FileUp, Lightbulb, PlayCircle, UsersRound } from "lucide-react";


import { StudioIntentLauncher, StudioTaskFlow, type StudioIntentAction, type StudioTaskFlowStep } from "./StudioTaskFlow";

export type StudioProjectStartLocale = "ko" | "en";

function projectStartActions(bt: (ko: string, en: string) => string): readonly StudioIntentAction[] {
  return [
    {
      href: "/studio/new?kind=webtoon&template=webtoon-vertical",
      icon: Lightbulb,
      title: bt("아이디어만 있어요", "I only have an idea"),
      description: bt("작품 이름과 첫 회차를 만들고 기획, 콘티, 작화 순서로 이어가요.", "Start with a title and first episode, then move through planning, storyboard and art."),
      badge: bt("처음 시작 추천", "Recommended first start"),
      visual: "/brand/atelier-editorial/start-webtoon-vertical.webp",
    },
    {
      href: "/story-lab",
      icon: FileText,
      title: bt("대본이나 콘티가 있어요", "I have a script or storyboard"),
      visual: "/brand/atelier-editorial/start-story-planning.webp",
      description: bt("기존 대본, 캐릭터, 장면을 정리하고 회차 제작으로 연결해요.", "Organize existing scripts, characters and scenes, then connect them to production."),
    },
    {
      href: "/studio/import",
      icon: FileUp,
      title: bt("그리던 파일이 있어요", "I have work-in-progress files"),
      visual: "/brand/atelier-editorial/start-blank-atelier.webp",
      description: bt("원본 파일은 그대로 두고 가져와요. 형식에 따라 일부 기능은 바뀔 수 있어요.", "Your original files stay untouched. Some features may change depending on the format."),
    },
    {
      href: "/production",
      icon: UsersRound,
      title: bt("팀 프로젝트를 시작해요", "I am starting a team project"),
      visual: "/brand/atelier-editorial/start-cut-storyboard.webp",
      description: bt("역할, 마감, 인계, 검수 기준을 먼저 정하고 함께 제작해요.", "Set roles, deadlines, handoffs and review rules before producing together."),
    },
    {
      href: "/production/projects/sample-project/overview",
      icon: PlayCircle,
      title: bt("샘플로 먼저 둘러볼게요", "Show me a sample first"),
      description: bt("기획부터 검토·연재 준비까지 연결된 샘플을 안전하게 체험해요.", "Explore a safe sample connected from planning through review and publishing."),
      badge: bt("원본 유지", "Original stays intact"),
      visual: "/brand/atelier-editorial/start-bg3d-stage.webp",
    },
  ];
}

function projectFlow(bt: (ko: string, en: string) => string): readonly StudioTaskFlowStep[] {
  const ko: readonly (readonly [string, string, string])[] = [
    ["plan", "기획", "작품·캐릭터·회차 기준"],
    ["storyboard", "콘티", "대본을 컷과 스크롤로 구성"],
    ["create", "2D·3D 제작", "선화·채색·배경·식자"],
    ["collaborate", "협업", "작업 배정·넘기기·버전"],
    ["review", "검토", "수정 요청·승인본 고정"],
    ["publish", "연재", "규격 검사·예약 공개"],
  ];
  const en: readonly (readonly [string, string, string])[] = [
    ["plan", "Plan", "Series, character and episode foundation"],
    ["storyboard", "Storyboard", "Turn the script into panels and scroll rhythm"],
    ["create", "Create in 2D & 3D", "Line art, color, backgrounds and lettering"],
    ["collaborate", "Collaborate", "Assignments, handoffs and versions"],
    ["review", "Review", "Change requests and approved revisions"],
    ["publish", "Publish", "Preflight checks and scheduled release"],
  ];
  return ko.map(([id, labelKo, descriptionKo], index) => {
    const [, labelEn, descriptionEn] = en[index] ?? [id, labelKo, descriptionKo];
    return {
      id,
      label: bt(labelKo, labelEn),
      description: bt(descriptionKo, descriptionEn),
      state: index === 0 ? "current" : "upcoming",
    };
  });
}

/** Keep the existing project library as the canonical home while making first actions obvious. */
export function StudioProjectStartPanel({ locale: _locale }: { readonly locale: StudioProjectStartLocale }) {
  const bt = useBilingual("StudioProjectStartPanel");
  return (
    <section className="mt-7 min-w-0 rounded-3xl border border-line bg-panel/55 p-4 shadow-sm sm:p-6" aria-labelledby="studio-starting-point-title">
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-accent">{translateCurrentStaticSourceText("domains.creator.studio.shell.StudioProjectStartPanel", "en", "START FROM WHAT YOU HAVE")}</p>
          <h2 id="studio-starting-point-title" className="mt-1 break-words text-2xl font-bold tracking-tight text-fg">
            {bt("지금 무엇을 가지고 있나요?", "What do you have right now?")}
          </h2>
          <p className="mt-1 max-w-3xl break-words text-sm leading-6 text-fg-3">
            {bt("실력 수준이 아니라 현재 재료를 기준으로 가장 짧은 시작 경로를 안내해요. 기존 프로젝트는 아래에서 바로 이어서 작업할 수 있어요.", "The shortest path is based on your current material, not an expertise label. Continue existing projects below.")}
          </p>
        </div>
        <p className="max-w-full text-xs leading-5 text-fg-3 [word-break:keep-all]">{bt("기기 자동 저장을 지원해요. 서버 저장과는 별개예요.", "On-device autosave is supported, separate from server saving.")}</p>
      </div>

      <StudioIntentLauncher
        actions={projectStartActions(bt)}
        ariaLabel={bt("현재 재료별 시작 경로", "Starting paths by current material")}
        actionLabel={bt("시작", "Start")}
        className="mt-5"
      />

      <div className="mt-5 min-w-0">
        <p className="mb-2 break-words text-xs font-bold text-fg-2">
          {bt("한 프로젝트에서 이어지는 전체 제작 흐름", "The complete flow inside one project")}
        </p>
        <StudioTaskFlow
          steps={projectFlow(bt)}
          ariaLabel={bt("웹툰 제작 전체 흐름", "Complete webtoon production flow")}
        />
      </div>
    </section>
  );
}
