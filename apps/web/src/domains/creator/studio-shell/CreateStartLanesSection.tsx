import { useId } from "react";
import { ArrowRight, BookOpen, Clapperboard, LayoutTemplate, Plus, Upload } from "lucide-react";

import Link from "@/shared/navigation/router-link";
import { StaggerReveal } from "@/shared/components/stagger-reveal";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { StudioQuickStartBlockedNotice } from "./StudioQuickStartBlockedNotice";
import { useStudioQuickStartLink } from "./use-studio-quick-start-link";

export const CREATE_START_CHOICE_CARD_CLASS =
  "ink-frame group flex h-full scroll-my-24 flex-col rounded-[14px] border border-line bg-panel p-5 transition-[border-color,background-color] duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none sm:p-5";
export const CREATE_START_CHOICE_ICON_CLASS =
  "flex size-9 items-center justify-center rounded-lg bg-raised/80 text-fg-2";

/**
 * "다른 방법으로 시작"의 빈 원고 카드. 홈·시작 카드의 "바로 그리기"와 같은 일(새 웹툰 원고를 마법사 없이 열기)을 한다.
 * href(`?lane=blank` 마법사)는 새 탭·스크립트 실패 때의 폴백이다.
 */
function QuickDrawLaneCard() {
  const bt = useBilingual("CreateStartPage");
  const quickDraw = useStudioQuickStartLink("webtoon");
  const noticeId = useId();
  return (
    <div className="flex h-full flex-col">
      <Link
        href="/studio/new?lane=blank"
        prefetch={false}
        aria-busy={quickDraw.state === "starting" ? true : undefined}
        aria-describedby={quickDraw.state === "blocked" ? noticeId : undefined}
        onClick={quickDraw.onClick}
        onMouseEnter={quickDraw.warm}
        onFocus={quickDraw.warm}
        onTouchStart={quickDraw.warm}
        className={`${CREATE_START_CHOICE_CARD_CLASS} ink-arrow flex-1`}
      >
        <span className={CREATE_START_CHOICE_ICON_CLASS}>
          <Plus size={17} strokeWidth={1.6} aria-hidden />
        </span>
        <strong className="mt-3 text-base font-semibold text-fg [word-break:keep-all]">
          {bt("바로 그리기", "Start drawing")}
        </strong>
        <span className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">
          {bt("새 세로 웹툰 원고를 바로 열어요. 이름과 크기는 그리면서 바꿔도 돼요", "Opens a new vertical webtoon right away. Rename or resize it later")}
        </span>
        <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent">
          {quickDraw.state === "starting" ? bt("새 웹툰 여는 중…", "Opening a new webtoon…") : bt("새 웹툰 열기", "Open a new webtoon")}
          <ArrowRight size={15} strokeWidth={1.6} aria-hidden />
        </span>
      </Link>
      {quickDraw.state === "blocked" ? <StudioQuickStartBlockedNotice id={noticeId} /> : null}
    </div>
  );
}

/**
 * 작품 시작(/create?section=lanes) 전용 5종 레인 선택 섹션.
 */
export function CreateStartLanesSection() {
  const bt = useBilingual("CreateStartPage");
  return (
    <section
      aria-label={bt("다른 방법으로 시작 · 기획, 콘티, 템플릿, 파일", "Other ways to start: plans, boards, templates and files")}
      className="mt-4"
    >
      <StaggerReveal className="ink-cascade mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-5" aria-label={bt("시작 방법 고르기", "Choose how to start")}>
        <Link href="/studio/new?lane=idea&start=idea" className={`${CREATE_START_CHOICE_CARD_CLASS} ink-arrow`}>
          <span className={CREATE_START_CHOICE_ICON_CLASS}>
            <BookOpen size={17} strokeWidth={1.6} aria-hidden />
          </span>
          <strong className="mt-3 text-base font-semibold text-fg [word-break:keep-all]">
            {bt("이야기부터 시작하기", "Start from the story")}
          </strong>
          <span className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {bt("줄거리와 캐릭터부터 정리해 두면 콘티와 그림이 흔들리지 않아요", "Outline the plot and characters first so the boards and drawings hold together")}
          </span>
          <span className="mt-3 text-xs font-medium text-fg-3">
            {bt("줄거리 한 줄만 있으면 시작할 수 있어요", "All you need is one line of story")}
          </span>
          <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent">
            {bt("이야기로 시작", "Start with the story")}
            <ArrowRight size={15} strokeWidth={1.6} aria-hidden />
          </span>
        </Link>

        <Link href="/studio/new?lane=storyboard&start=storyboard" className={`${CREATE_START_CHOICE_CARD_CLASS} ink-arrow`}>
          <span className={CREATE_START_CHOICE_ICON_CLASS}>
            <Clapperboard size={17} strokeWidth={1.6} aria-hidden />
          </span>
          <strong className="mt-3 text-base font-semibold text-fg [word-break:keep-all]">
            {bt("콘티부터 시작하기", "Start from a storyboard")}
          </strong>
          <span className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {bt("장면과 컷의 흐름부터 짜 두면 그림은 그다음에 채워 나가면 돼요", "Plan the flow of scenes and panels first and let drawings follow")}
          </span>
          <span className="mt-3 text-xs font-medium text-fg-3">
            {bt("컷 흐름만 잡으면 시작할 수 있어요", "All you need is the panel flow")}
          </span>
          <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent">
            {bt("콘티로 시작", "Start with boards")}
            <ArrowRight size={15} strokeWidth={1.6} aria-hidden />
          </span>
        </Link>

        <QuickDrawLaneCard />

        <Link href="/studio/templates" className={`${CREATE_START_CHOICE_CARD_CLASS} ink-arrow`}>
          <span className={CREATE_START_CHOICE_ICON_CLASS}>
            <LayoutTemplate size={17} strokeWidth={1.6} aria-hidden />
          </span>
          <strong className="mt-3 text-base font-semibold text-fg [word-break:keep-all]">
            {bt("템플릿으로 시작하기", "Start from a template")}
          </strong>
          <span className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {bt("잡혀 있는 컷 규격에 이야기만 채워 바로 시작해요", "Pick a ready-made panel format and fill in your story")}
          </span>
          <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent">
            {bt("규격 템플릿 보기", "Browse templates")}
            <ArrowRight size={15} strokeWidth={1.6} aria-hidden />
          </span>
        </Link>

        <Link href="/studio/import" className={`${CREATE_START_CHOICE_CARD_CLASS} ink-arrow`}>
          <span className={CREATE_START_CHOICE_ICON_CLASS}>
            <Upload size={17} strokeWidth={1.6} aria-hidden />
          </span>
          <strong className="mt-3 text-base font-semibold text-fg [word-break:keep-all]">
            {bt("가져와서 시작하기", "Start from an import")}
          </strong>
          <span className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">
            {bt("PSD·ORA·이미지 원고 파일을 불러와 레이어째 이어서 작업해요", "Bring in PSD, ORA, or image manuscripts and keep working")}
          </span>
          <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-accent">
            {bt("원고 파일 열기", "Open manuscript file")}
            <ArrowRight size={15} strokeWidth={1.6} aria-hidden />
          </span>
        </Link>
      </StaggerReveal>
    </section>
  );
}
