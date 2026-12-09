import {
  ArrowRight,
  Brush,
  ChevronDown,
  LayoutPanelTop,
  LayoutTemplate,
  Mountain,
  PencilLine,
  ScrollText,
  UserRound,
  Users,
} from "lucide-react";
import { Suspense, useId, useState, type CSSProperties } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import Link from "@/shared/navigation/router-link";

import { BeginnerInstantComicWizard } from "./beginner-quickstart/BeginnerInstantComicWizard";
import { StudioQuickStartBlockedNotice } from "./StudioQuickStartBlockedNotice";
import type { StudioQuickStartId } from "./studio-quick-start-launch";
import { useStudioQuickStartLink } from "./use-studio-quick-start-link";

const LazyAllInOneCreatorSuite = lazyRetry(
  () =>
    import("../pro-drawing-ppt-suite/StudioPptProDrawingPanel").then((m) => ({
      default: m.StudioPptProDrawingPanel,
    })),
  "StudioPptProDrawingPanel",
);

interface CreateStartGrandAtelierSectionProps {
  readonly storyHref: string;
  readonly compactOnMobile?: boolean;
}

const PRESET_ACTION_CLASS =
  "ink-arrow inline-flex min-h-12 w-full items-center justify-between gap-2 rounded-lg bg-card px-3 py-2 text-xs font-medium text-fg transition-colors duration-150 hover:bg-panel hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * 규격 카드 중 설정 없이 바로 여는 카드(가로 스케치)의 행동. 누른 순간에만 작품을 만들고,
 * 저장하지 못하면 이동하지 않고 이유와 "저장 없이 그려 보기"를 알린다. href는 새 탭·스크립트 실패 때의 폴백이다.
 */
function PresetQuickStartAction({ quickStart, href, label }: {
  readonly quickStart: StudioQuickStartId;
  readonly href: string;
  readonly label: string;
}) {
  const quick = useStudioQuickStartLink(quickStart);
  const noticeId = useId();
  return (
    <>
      <Link
        href={href}
        prefetch={false}
        aria-busy={quick.state === "starting" ? true : undefined}
        aria-describedby={quick.state === "blocked" ? noticeId : undefined}
        onClick={quick.onClick}
        onMouseEnter={quick.warm}
        onFocus={quick.warm}
        onTouchStart={quick.warm}
        className={PRESET_ACTION_CLASS}
      >
        <span>{label}</span>
        <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />
      </Link>
      {quick.state === "blocked" ? <StudioQuickStartBlockedNotice id={noticeId} className="text-xs leading-5" /> : null}
    </>
  );
}

// 전문 도구 바로가기. 설명은 열리는 화면이 하는 일만 적는다(개수·장담 없음).
const PRO_STUDIO_LANES = [
  {
    id: "shaper",
    href: "/studio/assets/characters/new",
    icon: UserRound,
    koTitle: "3D 캐릭터 작업실",
    enTitle: "3D Character Studio",
    koBody: "체형·얼굴·포즈를 맞춘 캐릭터를 캔버스에 넣어요",
    enBody: "Shape a body, face, and pose, then place it on the canvas",
  },
  {
    id: "bg3d",
    href: "/studio/bg3d",
    icon: Mountain,
    koTitle: "3D 배경과 선화",
    enTitle: "3D background & line art",
    koBody: "3D로 배경을 놓고 선화로 뽑아요",
    enBody: "Lay out a 3D background and turn it into line art",
  },
  {
    id: "brush-lab",
    href: "/studio/assets/brushes/new",
    icon: Brush,
    koTitle: "브러시 만들기",
    enTitle: "Brush maker",
    koBody: "새 브러시를 만들고 시험해 봐요",
    enBody: "Make a new brush and try it out",
  },
  {
    id: "collab",
    href: "/production",
    icon: Users,
    koTitle: "팀 제작",
    enTitle: "Team production",
    koBody: "여럿이 함께 만드는 작품을 관리해요",
    enBody: "Manage works you make with a team",
  },
  {
    id: "templates",
    href: "/studio/templates",
    icon: LayoutTemplate,
    koTitle: "템플릿",
    enTitle: "Templates",
    koBody: "컷 배치와 규격이 정해진 틀로 시작해요",
    enBody: "Start from a ready panel layout and size",
  },
] as const;

export function CreateStartGrandAtelierSection({
  storyHref,
}: CreateStartGrandAtelierSectionProps) {
  const bt = useBilingual("CreateStartPage");
  const [customWidth, setCustomWidth] = useState(800);
  const [customHeight, setCustomHeight] = useState(12800);
  const [customDpi, setCustomDpi] = useState<300 | 350>(300);
  const [teamCollab, setTeamCollab] = useState(true);
  const [proToolsOpen, setProToolsOpen] = useState(false);
  const [allInOneSuiteOpen, setAllInOneSuiteOpen] = useState(false);
  const [allInOneSuiteActivated, setAllInOneSuiteActivated] = useState(false);
  const allInOneSuiteId = useId();

  const safeWidth = Math.min(8000, Math.max(320, Number.isFinite(customWidth) ? customWidth : 800));
  const safeHeight = Math.min(40000, Math.max(320, Number.isFinite(customHeight) ? customHeight : 12800));
  const customStudioHref = `/studio/new?lane=blank&width=${safeWidth}&height=${safeHeight}&dpi=${customDpi}${teamCollab ? "&collab=team" : ""}`;

  const presetCards = [
    {
      id: "webtoon-standard",
      href: "/studio/new?lane=blank&preset=webtoon-standard&width=800&height=12800&dpi=300",
      icon: ScrollText,
      specBadge: bt("800 × 12,800 px · 300 DPI", "800 × 12,800 px · 300 DPI"),
      rankBadge: bt("세로 스크롤", "Vertical scroll"),
      // 실제로 만들어지는 크기를 그대로 쓴다(플랫폼 이름을 붙이지 않는다 — 플랫폼별 폭은 프리셋마다 다르다).
      title: bt("세로 웹툰 800×12,800", "Vertical webtoon 800×12,800"),
      body: bt(
        "세로로 긴 웹툰 원고예요. 다음 화면에서 이름을 정하고 열어요",
        "A tall scrolling webtoon page. Name it on the next screen, then open it",
      ),
      // 이 규격(800×12,800)은 마법사에서 이름과 함께 정한다. "바로 그리기"(원탭 웹툰)와 다른 일이라 이름도 다르다.
      cta: bt("이 규격으로 만들기", "Use this format"),
      quickStart: null,
    },
    {
      id: "instatoon-square",
      href: "/studio/new?lane=blank&preset=instatoon-square&width=1080&height=1080&dpi=300",
      icon: LayoutPanelTop,
      specBadge: bt("1,080 × 1,080 px · 300 DPI", "1,080 × 1,080 px · 300 DPI"),
      rankBadge: bt("정사각형", "Square"),
      title: bt("4컷 만화", "4-panel comic"),
      body: bt(
        "정사각형 컷으로 나눠 그리는 짧은 만화예요. 다음 화면에서 이름을 정하고 열어요",
        "A short comic drawn in square panels. Name it on the next screen, then open it",
      ),
      cta: bt("4컷 규격으로 만들기", "Use the 4-panel format"),
      quickStart: null,
    },
    {
      id: "story-script",
      href: storyHref,
      icon: LayoutTemplate,
      specBadge: bt("인물 · 줄거리 · 첫 장면", "Characters · plot · first scene"),
      rankBadge: bt("이야기부터", "Story first"),
      title: bt("이야기로 시작", "Start from a story"),
      body: bt(
        "질문에 답하며 인물과 줄거리를 적고, 첫 장면으로 넘어가요",
        "Answer a few questions about your characters and plot, then move to the first scene",
      ),
      cta: bt("이야기 정리하기", "Outline my story"),
      quickStart: null,
    },
    {
      // 가로 스케치는 "바로 그리기"(세로 웹툰)의 보조 선택. 설정 없이 바로 열고, 이름은 하는 일대로 짓는다.
      id: "quick-sketch",
      href: "/studio/new?kind=illustration&template=quick-sketch",
      icon: PencilLine,
      specBadge: bt("1,600 × 1,200 px", "1,600 × 1,200 px"),
      rankBadge: bt("가로", "Landscape"),
      title: bt("빠른 스케치", "Quick sketch"),
      body: bt(
        "웹툰 원고 말고 낙서·아이디어 스케치용 가로 캔버스를 바로 열어요",
        "Opens a landscape canvas for doodles and idea sketches, not a webtoon",
      ),
      cta: bt("가로 스케치 열기", "Open landscape sketch"),
      quickStart: "draw",
    },
  ] as const;

  return (
    <div className="space-y-6" data-testid="create-grand-atelier">
      <section
        aria-label={bt("규격 고르기", "Choose a format")}
        data-testid="create-grand-atelier-presets"
        className="pt-2"
      >
        <div className="border-b border-line pb-3">
          <h2 className="text-base font-semibold text-fg [word-break:keep-all] sm:text-lg">
            {bt("규격을 골라 시작", "Start from a format")}
          </h2>
        </div>

        <div className="ink-cascade mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {presetCards.map((card, index) => {
            const PresetIcon = card.icon;
            return (
              <article
                key={card.id}
                style={{ "--ink-i": index } as CSSProperties}
                className="create-start-preset-card group flex min-w-0 w-full flex-col justify-between rounded-[14px] bg-raised/65 p-4 transition-colors duration-150 hover:bg-raised"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-3">
                      <PresetIcon size={16} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-fg-3" />
                      <span>{card.rankBadge}</span>
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-sm font-semibold text-fg [word-break:keep-all] sm:text-[0.9375rem]">
                    {card.title}
                  </h3>
                  <p className="mt-1 font-mono text-xs tabular-nums text-fg-3">
                    {card.specBadge}
                  </p>
                  <p className="mt-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                    {card.body}
                  </p>
                </div>
                <div className="mt-4 pt-3 border-t border-line/70">
                  {card.quickStart ? (
                    <PresetQuickStartAction quickStart={card.quickStart} href={card.href} label={card.cta} />
                  ) : (
                    <Link href={card.href} className={PRESET_ACTION_CLASS}>
                      <span>{card.cta}</span>
                      <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <BeginnerInstantComicWizard />

      <details
        open={proToolsOpen}
        onToggle={(event) => {
          if (event.target === event.currentTarget) {
            setProToolsOpen(event.currentTarget.open);
          }
        }}
        data-testid="create-pro-tools-disclosure"
        className="group/pro border-t border-line pt-4"
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-1 py-2 text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 [word-break:keep-all]">
            {bt("규격 직접 정하기 · 전문 도구", "Custom size · pro tools")}
          </span>
          <span className="inline-flex shrink-0 items-center text-fg-3">
            <ChevronDown size={16} strokeWidth={1.6} aria-hidden="true" className="transition-transform duration-150 group-open/pro:rotate-180 motion-reduce:transition-none" />
          </span>
        </summary>
        <section
          aria-label={bt("전문 도구와 규격 직접 정하기", "Pro tools and custom size")}
          className="mt-3 grid gap-5 pt-2 lg:grid-cols-[minmax(0,1.65fr)_minmax(19rem,1fr)]"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-fg [word-break:keep-all] sm:text-base">
                  {bt("3D 캐릭터, 3D 배경, 브러시, 팀 제작 화면으로 가요", "Go to 3D characters, 3D backgrounds, brushes, or team production")}
                </h2>
              </div>
              <Link
                href="/studio"
                className="ink-arrow inline-flex min-h-12 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium text-fg transition-colors hover:border-accent/50 hover:text-accent"
              >
                <span>{bt("내 작업 보기", "View my work")}</span>
                <ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />
              </Link>
            </div>

            <div className="ink-cascade mt-3.5 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {PRO_STUDIO_LANES.map((lane) => {
                const LaneIcon = lane.icon;
                return (
                  <Link
                    key={lane.id}
                    href={lane.href}
                    className="flex min-h-12 items-start gap-3 rounded-lg bg-raised/65 p-3 transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >
                    <LaneIcon size={20} strokeWidth={1.6} aria-hidden="true" className="mt-0.5 shrink-0 text-fg-3" />
                    <span className="min-w-0 flex-1">
                      <strong className="block text-xs font-semibold text-fg [word-break:keep-all]">{bt(lane.koTitle, lane.enTitle)}</strong>
                      <span className="mt-0.5 block text-xs leading-5 text-fg-2 [word-break:keep-all]">{bt(lane.koBody, lane.enBody)}</span>
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>

          <div
            data-testid="create-inline-spec-builder"
            className="flex flex-col justify-between border-t border-line pt-4 lg:border-t-0 lg:border-l lg:pl-5 lg:pt-0"
          >
            <div>
              <h2 className="text-sm font-semibold text-fg sm:text-base">
                {bt("규격 직접 정하기", "Set a custom size")}
              </h2>
              <p className="mt-1 text-xs leading-5 text-fg-2 [word-break:keep-all]">
                {bt("폭·높이, 인쇄 해상도, 팀 작업 여부를 정해요", "Choose width, height, print resolution, and whether you work as a team")}
              </p>

              <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                <label className="block text-xs font-medium text-fg-2">
                  <span>{bt("폭 (px)", "Width (px)")}</span>
                  <input
                    type="number"
                    min={320}
                    max={8000}
                    step={10}
                    value={customWidth}
                    onChange={(event) => setCustomWidth(Number(event.target.value))}
                    aria-label={bt("캔버스 가로 폭 픽셀", "Canvas width in pixels")}
                    className="mt-1 min-h-12 w-full rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium tabular-nums text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  />
                </label>
                <label className="block text-xs font-medium text-fg-2">
                  <span>{bt("세로 높이 (px)", "Height (px)")}</span>
                  <input
                    type="number"
                    min={320}
                    max={40000}
                    step={100}
                    value={customHeight}
                    onChange={(event) => setCustomHeight(Number(event.target.value))}
                    aria-label={bt("캔버스 세로 높이 픽셀", "Canvas height in pixels")}
                    className="mt-1 min-h-12 w-full rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium tabular-nums text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  />
                </label>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  aria-pressed={customDpi === 350}
                  onClick={() => setCustomDpi((prev) => (prev === 300 ? 350 : 300))}
                  className="inline-flex min-h-12 items-center justify-between rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium text-fg transition-colors hover:border-line-strong"
                >
                  <span>{bt("해상도", "Resolution")}</span>
                  <span className="font-semibold tabular-nums text-fg">{`${customDpi} DPI`}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={teamCollab}
                  onClick={() => setTeamCollab((prev) => !prev)}
                  className="inline-flex min-h-12 items-center justify-between rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium text-fg transition-colors hover:border-line-strong"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Users size={14} strokeWidth={1.6} aria-hidden="true" className="text-fg-3" />
                    {bt("팀 공동작업", "Team collaboration")}
                  </span>
                  <span className={teamCollab ? "font-semibold text-fg" : "text-fg-3"}>
                    {teamCollab ? bt("켜짐", "On") : bt("꺼짐", "Off")}
                  </span>
                </button>
              </div>
            </div>

            <Link
              href={customStudioHref}
              data-testid="create-inline-spec-submit"
              className="ink-arrow mt-4 inline-flex min-h-12 w-full items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-card px-4 py-2.5 text-xs font-medium text-fg transition-colors hover:border-accent/60 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <span>{bt("이 규격으로 새 작품 만들기", "Create a work at this size")}</span>
              <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />
            </Link>
          </div>
        </section>
      </details>

      <section
        data-testid="create-allinone-pro-suite-disclosure"
        aria-label={bt("고급 도구 더 보기", "More advanced tools")}
        className="mt-2 border-t border-line pt-4"
      >
        <button
          type="button"
          aria-expanded={allInOneSuiteOpen}
          aria-controls={allInOneSuiteId}
          onClick={() => { setAllInOneSuiteActivated(true); setAllInOneSuiteOpen((prev) => !prev); }}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-lg px-1 py-2 text-left transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <span className="text-sm font-semibold text-fg [word-break:keep-all]">
            {bt("고급 도구 더 보기", "More advanced tools")}
          </span>
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`shrink-0 text-fg-3 transition-transform duration-150 motion-reduce:transition-none ${allInOneSuiteOpen ? "rotate-180" : ""}`}
          />
        </button>
        <div id={allInOneSuiteId} hidden={!allInOneSuiteOpen} className="mt-3">
          {allInOneSuiteActivated ? (
            <Suspense
              fallback={
                <p className="py-4 text-center text-xs text-fg-3">
                  {bt("고급 도구를 불러오는 중이에요…", "Loading advanced tools…")}
                </p>
              }
            >
              <LazyAllInOneCreatorSuite initialTab="design" />
            </Suspense>
          ) : null}
        </div>
      </section>
    </div>
  );
}
