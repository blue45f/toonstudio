// 작품 시작 시트(/create) — 작품을 시작하는 유일한 정문(S2-6).
import { ArrowLeft, ArrowRight, BookHeart, BookOpen, ChevronDown, Clapperboard, FileUp, LayoutTemplate, MessageSquareText, Plus, Ruler, Upload, Wand2 } from "lucide-react";
import { Suspense, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";

import type { StudioProjectLibraryEntry } from "./studio-project-library-store";
import { studioLibraryRecentWork } from "./studio-shell/studio-library-recent-work";
import { resolveStudioProjectResumeTarget } from "./studio-project-resume-target";
import "./studio-shell/create-start-mobile-first.css";
import { studioProjectLibraryLocale } from "./studio-shell/studio-project-library-management-model";
import { useStudioProjectLibrary } from "./studio-shell/useStudioProjectLibrary";
import { useResolvedStudioProjectThumbnailUrl } from "./studio-shell/useStudioProjectThumbnailUrl";
import {
  isMyStoryTemplateId,
  MY_STORY_TEMPLATE_IDS,
  MY_STORY_TOPIC_TITLES,
} from "./my-story/my-story-model";

import { LoadingState } from "@/shared/components/LoadingState";
import { Container } from "@/shared/components/section";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { StaggerReveal } from "@/shared/components/stagger-reveal";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";
import Link from "@/shared/navigation/router-link";
import { STORY_TO_WEBTOON_PIPELINE_MODES } from "@/shared/navigation/webtoon-platform-router-ux-model";
import { GuidedGenreStarterCards } from "./studio-shell/guided-flow/GuidedGenreStarterCards";
import { CreateStartGrandAtelierSection } from "./studio-shell/CreateStartGrandAtelierSection";
import { CreateStartContinueSection } from "./studio-shell/guided-flow/CreateStartContinueSection";
import { StudioQuickStart } from "./studio-shell/StudioQuickStart";
import { StudioQuickStartBlockedNotice } from "./studio-shell/StudioQuickStartBlockedNotice";
import { StudioStageHandoffBar } from "./studio-shell/StudioStageHandoffBar";
import { useStudioQuickStartLink } from "./studio-shell/use-studio-quick-start-link";

/** 질문형 인터뷰는 "내 이야기"를 고른 사람만 쓰므로 시작 시트 본문과 분리해 늦게 불러온다. */
const MyStoryStartFlow = lazyRetry(
  () => import("./my-story/MyStoryStartFlow").then((module) => ({ default: module.MyStoryStartFlow })),
  "MyStoryStartFlow",
);

/** AI 자동 콘티·대사 메이커도 지연 청크로 분리해 스튜디오 프리캐시 예산을 보호한다. */
const AiQuickBlueprintComposer = lazyRetry(
  () => import("./ai-quick-blueprint/AiQuickBlueprintComposer").then((module) => ({ default: module.AiQuickBlueprintComposer })),
  "AiQuickBlueprintComposer",
);

/** 3D 디오라마 + Remotion 실시간 공정 모션 스테이지는 지연 청크로 분리한다. */
const LazyStudioInteractiveMotionStage = lazyRetry(
  () => import("./studio-shell/StudioInteractiveMotionStage").then((module) => ({ default: module.StudioInteractiveMotionStage })),
  "StudioInteractiveMotionStage",
);

/** 콘티 구도·감정 곡선·스크롤 호흡 시각화는 펼칠 때만 지연 청크로 로드한다. */
const LazyCreateStartContiRhythmPreview = lazyRetry(
  () =>
    Promise.all([
      import("./ai-quick-blueprint/ProContiRhythmVisualizer"),
      import("./ai-quick-blueprint/ai-quick-blueprint-engine"),
      import("./ai-quick-blueprint/ai-quick-blueprint-diagnostics"),
    ]).then(([vizMod, engineMod, diagMod]) => ({
      default: function CreateStartContiRhythmPreview({ locale }: { readonly locale: "ko" | "en" }) {
        const sample = engineMod.buildAiQuickBlueprint({
          idea: locale === "ko" ? "비 오는 옥상에서 만난 내일의 예고장" : "A courier finds tomorrow's message on a rainy rooftop",
          formatId: "webtoon-6",
          toneId: "mystery",
          locale,
        });
        const audit = diagMod.analyzeBlueprintScrollConti(sample);
        return <vizMod.ProContiRhythmVisualizer cuts={sample.cuts} audit={audit} locale={locale} compact />;
      },
    })),
  "CreateStartContiRhythmPreview",
);

/** 갤러리 보기 조건 키 — 하나라도 있으면 갤러리 주소로 본다. */
const GALLERY_VIEW_PARAM_KEYS = ["tab", "sort", "content", "provenance", "tag", "portfolio"] as const;
const RECENT_PROJECT_LIMIT = 4;
/** `?intent=` 값 — 질문형 인터뷰 입구. */
const MY_STORY_INTENT = "my-story";

function useRecentStudioProjects(locale: string) {
  const library = useStudioProjectLibrary(locale, "active");
  const projects = useMemo(
    () => studioLibraryRecentWork(library.projects, (project) => resolveRecentTarget(project, locale), RECENT_PROJECT_LIMIT),
    [library.projects, locale],
  );
  return { projects, error: library.error, reload: library.reload };
}

/** 개인 원고가 없거나 저장소가 막혔을 때는 기존 작품 홈으로 돌아간다. */
function resolveRecentTarget(project: StudioProjectLibraryEntry, locale: string) {
  const fallback = { href: `/studio/p/${encodeURIComponent(project.id)}/overview`, exact: false };
  try {
    if (typeof window !== "undefined") {
      return resolveStudioProjectResumeTarget(window.localStorage, project, locale.startsWith("ko") ? "ko" : "en");
    }
  } catch {
    // 저장소 접근이 막혀도 기존 작품의 홈 링크는 유지한다.
    return fallback;
  }
  return fallback;
}

/** 저장된 썸네일 로케이터를 해석하고, 실패 시 개인 작품의 제목으로 돌아간다. */
function RecentWorkThumbnail({ project }: { readonly project: StudioProjectLibraryEntry }) {
  const thumbnailUrl = useResolvedStudioProjectThumbnailUrl(project.thumbnailUrl);
  const [failed, setFailed] = useState(false);
  return thumbnailUrl && !failed
    ? <img src={thumbnailUrl} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
    : <span className="create-start-recent-placeholder" aria-hidden="true">{project.title.trim().charAt(0) || "•"}</span>;
}

const CHOICE_CARD_CLASS =
  "ink-frame group flex h-full scroll-my-24 flex-col rounded-[14px] border border-line bg-panel p-5 transition-[border-color,background-color] duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none sm:p-5";
const CHOICE_ICON_CLASS =
  "flex size-9 items-center justify-center rounded-lg bg-raised/80 text-fg-2";

/**
 * "다른 시작 방법"의 빈 원고 카드. 홈·시작 카드의 "바로 그리기"와 같은 일(새 웹툰 원고를 마법사 없이 열기)을 한다.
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
        className={`${CHOICE_CARD_CLASS} ink-arrow flex-1`}
      >
        <span className={CHOICE_ICON_CLASS}>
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

const PIPELINE_MODE_EN_COPY: Readonly<Record<string, { readonly step: string; readonly label: string; readonly description: string; readonly ctaLabel: string }>> = {
  "worldbuilding-synopsis": { step: "1 · Plan", label: "Plan your story", description: "Write down the world, characters, and story direction in a planning worksheet and keep your draft.", ctaLabel: "Open planning worksheet" },
  "novel-to-script": { step: "2 · New work", label: "Choose a format and title", description: "Set the format and title for a new work. In the editor, arrange your writing into dialogue and panels.", ctaLabel: "Open new work settings" },
  "storyboard-3d-blocking": { step: "3 · Edit", label: "Arrange panels, balloons, and artwork", description: "Place panels, speech balloons, and artwork in the webtoon editor. Choose resources and 3D tools when you need them.", ctaLabel: "Open webtoon editor" },
  "ink-render-publish": { step: "4 · Finish", label: "Prepare episode publication", description: "Review the episode and publication settings. Preparing files does not publish them externally; upload and schedule in the destination channel.", ctaLabel: "Open episode publishing settings" },
};

export function CreateStartPage() {
  const bt = useBilingual("CreateStartPage");
  const storyCardTilt = usePointerTilt<HTMLElement>({ maxTilt: 4.5, perspectivePx: 1050, enableSpecularRim: true });
  const userId = useApp((state) => state.userId);
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const language = useI18n((state) => state.lang);
  const locale = studioProjectLibraryLocale(language);
  const { projects: recentProjects, error: recentError, reload: reloadRecentProjects } = useRecentStudioProjects(locale);
  const requestedSection = searchParams.get("section");
  const activeSection = requestedSection === "lanes" || requestedSection === "pipeline" || requestedSection === "continue"
    || requestedSection === "topics" || requestedSection === "presets" || requestedSection === "tools"
    ? requestedSection : "all";
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousSection = useRef(activeSection);
  const initialIdea = searchParams.get("idea") ?? "";
  const [atelierActivated, setAtelierActivated] = useState(false);
  const [aiComposerOpen, setAiComposerOpen] = useState(() => initialIdea.trim().length > 0 || hash === "#ai-composer");
  const [aiComposerActivated, setAiComposerActivated] = useState(() => initialIdea.trim().length > 0 || hash === "#ai-composer");
  useEffect(() => {
    if (hash !== "#ai-composer") return;
    setAiComposerOpen(true);
    setAiComposerActivated(true);
  }, [hash]);
  useEffect(() => {
    if (previousSection.current === activeSection) return;
    previousSection.current = activeSection;
    headingRef.current?.focus();
  }, [activeSection]);
  const recentProject = recentProjects[0];
  const recentTarget = recentProject ? resolveRecentTarget(recentProject, locale) : null;
  const storyParams = new URLSearchParams(searchParams);
  storyParams.delete("section");
  storyParams.set("intent", MY_STORY_INTENT);
  const storyHref = `/create?${storyParams.toString()}${hash}`;
  const storyTopicHref = (topicId: string) => {
    const next = new URLSearchParams(storyParams);
    next.set("topic", topicId);
    return `/create?${next.toString()}${hash}`;
  };
  const recentWorkError = recentError ? (
    <div className="rounded-xl bg-raised/65 p-4">
      <p role="alert" className="text-sm font-semibold text-fg">{bt("최근 작업을 확인하지 못했어요.", "We couldn't check your recent work.")}</p>
      <p className="mt-2 text-sm leading-6 text-fg-2">{bt("브라우저의 저장소 접근을 확인한 뒤 다시 시도해 주세요. 저장된 작품은 변경하지 않았어요.", "Check this browser's storage access, then retry. Your saved work has not been changed.")}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={reloadRecentProjects} className={buttonClass({ variant: "outline", size: "lg", className: "min-h-12" })}>{bt("다시 불러오기", "Reload recent work")}</button>
        <Link href="/studio" className="inline-flex min-h-12 items-center gap-2 text-sm font-semibold text-accent">{bt("내 작업 보기", "View my work")}<ArrowRight size={17} aria-hidden /></Link>
      </div>
    </div>
  ) : null;

  const renderStoryPipelineSection = (spacingClass: string, nested = false) => (
    <section
      aria-label={bt("제작 순서", "Production steps")}
      data-testid="create-rea-story-pipeline"
      className={`${spacingClass}`}
    >
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2 border-b border-line pb-3">
        <div>
          <h2 className="text-base font-semibold text-fg [word-break:keep-all]">
            {bt("기획부터 회차 게시 준비까지 순서대로 열어요", "Open each step in order, from planning to episode publishing")}
          </h2>
        </div>
        <Link
          href="/studio/ai-lab"
          style={{ minHeight: "48px" }}
          className={
            nested
              ? "ink-arrow inline-flex min-h-11 scroll-my-24 items-center gap-1.5 rounded-lg bg-raised/75 px-3.5 py-2 text-xs font-medium text-fg transition-colors hover:bg-raised hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              : "ink-arrow inline-flex min-h-11 scroll-my-24 items-center gap-1.5 rounded-lg border border-line bg-card px-3.5 py-2 text-xs font-medium text-fg transition-colors hover:border-accent/55 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          }
        >
          <span>{bt("AI 창작 도우미 열기", "Open AI Creative Helper")}</span>
          <ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />
        </Link>
      </div>
      <div className="ink-cascade grid gap-3 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-4">
        {STORY_TO_WEBTOON_PIPELINE_MODES.map((mode) => {
          const enMode = PIPELINE_MODE_EN_COPY[mode.id];
          const descriptionKo = mode.id === "ink-render-publish"
            ? "회차와 게시 설정을 확인해요. 게시용 파일 준비는 외부 게시 완료와 달라요. 외부 채널에는 직접 업로드·예약해 주세요."
            : mode.description;
          return (
            <Link
              key={mode.id}
              href={mode.targetHref}
              className={
                nested
                  ? "ink-arrow flex min-h-11 flex-col justify-between overflow-hidden rounded-[14px] bg-raised/65 text-left transition-colors hover:bg-raised"
                  : "ink-frame ink-arrow flex min-h-11 flex-col justify-between overflow-hidden rounded-[14px] border border-line bg-panel text-left transition-colors hover:border-line-strong hover:bg-raised"
              }
            >
              <div>
                <div className="p-4 pb-0">
                  <span className="inline-block font-mono text-xs font-medium tabular-nums text-fg-3">
                    {bt(mode.step, enMode?.step ?? mode.step)}
                  </span>
                  <p className="mt-1.5 text-sm font-semibold text-fg [word-break:keep-all]">{bt(mode.label, enMode?.label ?? mode.label)}</p>
                  <p className="mt-1.5 text-xs leading-5 text-fg-2 [word-break:keep-all]">{bt(descriptionKo, enMode?.description ?? descriptionKo)}</p>
                </div>
              </div>
              <span className="mt-3 inline-flex items-center gap-1 p-4 pt-0 text-xs font-medium text-accent">
                <span>{bt(mode.ctaLabel, enMode?.ctaLabel ?? mode.ctaLabel)}</span>
                <ArrowRight size={14} strokeWidth={1.6} aria-hidden="true" />
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );

  const sectionHref = (section: "all" | "lanes" | "pipeline" | "continue" | "topics" | "presets" | "tools") => {
    const next = new URLSearchParams(searchParams);
    if (section === "all") next.delete("section");
    else next.set("section", section);
    return `/create${next.size ? `?${next.toString()}` : ""}${hash}`;
  };

  if (GALLERY_VIEW_PARAM_KEYS.some((key) => searchParams.has(key))) {
    return <Navigate to={`/showcase?${searchParams.toString()}`} replace />;
  }

  if (searchParams.get("intent") === MY_STORY_INTENT) {
    const requestedTopic = searchParams.get("topic");
    const returnParams = new URLSearchParams(searchParams);
    returnParams.delete("intent");
    const returnHref = `/create${returnParams.size ? `?${returnParams.toString()}` : ""}${hash}`;
    return (
      <Container size="wide" className="py-6 sm:py-10">
        <Link
          href={returnHref}
          style={{ minHeight: "48px" }}
          className="mb-5 inline-flex min-h-11 scroll-my-24 items-center gap-1.5 text-sm font-semibold text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <ArrowLeft size={15} aria-hidden />
          {bt("다른 시작 방법 보기", "See other ways to start")}
        </Link>
        <Suspense fallback={<LoadingState variant="skeleton" label={bt("내 이야기 질문을 불러오는 중이에요", "Loading your story questions")} />}>
          <MyStoryStartFlow initialTemplateId={isMyStoryTemplateId(requestedTopic) ? requestedTopic : null} initialIdea={searchParams.get("idea") ?? ""} />
        </Suspense>
      </Container>
    );
  }

  return (
    <Container size="wide" className="create-start-page py-6 sm:py-10">
      <header className="create-start-heading" data-ink-enter="rise">
        {activeSection !== "all" ? (
          <Link href={sectionHref("all")} className="create-start-back">
            <ArrowLeft size={16} strokeWidth={1.6} aria-hidden />{bt("작품 시작으로 돌아가기", "Back to start")}
          </Link>
        ) : null}
        <h1 ref={headingRef} tabIndex={-1}>{activeSection === "lanes" ? bt("다른 시작 방법", "More ways to start")
          : activeSection === "pipeline" || activeSection === "tools" ? bt("제작 단계와 도구", "Creation steps & tools")
          : activeSection === "topics" ? bt("이야기 주제 고르기", "Choose a story topic")
          : activeSection === "presets" ? bt("장르 프리셋 고르기", "Choose a genre preset")
          : activeSection === "continue" ? bt("이어서 작업", "Continue your work")
          : bt("새 웹툰·원고 시작", "Start a new webtoon or manuscript")}</h1>
        <p>{activeSection === "all"
          ? bt("지금 하고 싶은 것부터 선택하세요", "Choose what you would like to do now")
          : bt("필요한 방법을 고르고 하던 작업으로 이어가세요", "Choose the next step for your work")}</p>
      </header>

      {activeSection === "all" ? (
        <>
          <section className="create-start-choice-grid" data-testid="create-start-persona-guide"
            aria-label={bt("작품을 시작하는 두 가지 방법", "Two ways to start a work")}>
            {/* 주 행동은 "바로 그리기" 하나: 그림 카드가 먼저(폰에서 위) 오고 채운 강조를 갖는다. 이야기는 외곽선 보조. */}
            <StudioQuickStart locale={locale} presentation="drawing-card" />
            <article
              ref={storyCardTilt.ref}
              {...storyCardTilt.handlers}
              className="create-start-choice create-start-choice-story atelier-tilt-surface ink-frame"
              data-spectrum-domain="character"
              data-ink-enter="panel"
              style={{ "--ink-i": 2, "--ink-radius": "18px" } as CSSProperties}
            >
              <span className="atelier-tilt-sheen" aria-hidden="true" />
              <div className="create-start-choice-copy">
                <div className="create-start-choice-text">
                  <span className="create-start-choice-pill" aria-hidden="true">
                    {bt("02 · 스토리 · 콘티", "02 · Story & Boards")}
                  </span>
                  <h2>{bt("이야기부터 시작", "Start with a story")}</h2>
                  <p className="create-start-choice-description">
                    {bt("인물과 이야기를 정리해 첫 장면으로 풀어내요", "Bring your characters and story into a first scene")}
                  </p>
                </div>
                <Link href={storyHref} className="create-start-choice-action ink-arrow">
                  {bt("이야기 시작하기", "Start my story")}
                  <ArrowRight size={16} strokeWidth={1.7} aria-hidden />
                </Link>
              </div>
              <div className="create-start-choice-media ink-cover" aria-hidden="true">
                <img
                  className="create-start-choice-art"
                  src="/brand/atelier-editorial/story-world-gallery.webp"
                  alt=""
                  width={640}
                  height={420}
                  loading="eager"
                  decoding="async"
                />
              </div>
            </article>
          </section>

          {/* 작품이 없을 때는 '최근 작업' 칸을 그리지 않는다(빈 서재로 보내는 행 대신 위의 두 시작 카드가 첫 행동). */}
          <div className="create-start-quick-grid" data-has-recent={recentWorkError || (recentProject && recentTarget) ? "true" : "false"}>
            {recentWorkError || (recentProject && recentTarget) ? (
            <section className="create-start-recent ink-frame" aria-label={bt("최근 작업", "Recent work")}>
              {recentWorkError ?? (recentProject && recentTarget ? (
                <Link href={recentTarget.href} className="create-start-recent-link ink-arrow"
                  aria-label={bt(`${recentProject.title} 이어서 작업`, `Continue ${recentProject.title}`)}>
                  <RecentWorkThumbnail key={`${recentProject.id}:${recentProject.thumbnailUrl ?? ""}`} project={recentProject} />
                  <span className="create-start-recent-copy"><small>{bt("작업하던 작품", "Recent manuscript")}</small><strong>{recentProject.title}</strong></span>
                  <span className="create-start-recent-action">{bt("이어서 작업", "Continue")}<ArrowRight size={15} strokeWidth={1.6} aria-hidden /></span>
                </Link>
              ) : null)}
            </section>
            ) : null}

            <nav className="create-start-secondary" aria-label={bt("다른 자료로 시작하기", "Start with existing materials")}>
              <Link href="/studio/templates" className="ink-frame ink-arrow">
                <span className="create-start-secondary-label">
                  <LayoutTemplate size={18} strokeWidth={1.6} aria-hidden="true" className="create-start-line-icon" />
                  <span>{bt("템플릿 고르기", "Choose a template")}</span>
                </span>
                <ArrowRight size={15} strokeWidth={1.6} aria-hidden />
              </Link>
              <Link href="/studio/import" className="ink-frame ink-arrow">
                <span className="create-start-secondary-label">
                  <FileUp size={18} strokeWidth={1.6} aria-hidden="true" className="create-start-line-icon" />
                  <span>{bt("파일 가져오기", "Import a file")}</span>
                </span>
                <ArrowRight size={15} strokeWidth={1.6} aria-hidden />
              </Link>
            </nav>
          </div>

          <Link
            href="/studio/easy-comic"
            data-testid="create-start-easy-comic-cta"
            className="ink-frame ink-arrow mt-4 flex min-h-14 flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3 text-left transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
          >
            <span className="flex min-w-0 items-center gap-3 [word-break:keep-all]">
              <span className="create-start-disclosure-icon" aria-hidden="true">
                <Wand2 size={18} strokeWidth={1.6} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-fg">
                  {bt("그림 없이 3분 웹툰 · 쉬운 웹툰 제작실", "3-Minute Webtoon Without Drawing · Easy Comic Studio")}
                </span>
                <span className="mt-0.5 block text-xs text-fg-2">
                  {bt("캐릭터 표정·배경·자석 말풍선을 클릭으로 골라 바로 4컷·세로 웹툰을 완성해요", "Assemble 4-cut or vertical webtoons by picking characters, scenes, and smart speech bubbles")}
                </span>
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-accent">
              {bt("쉬운 제작실 열기", "Open Easy Studio")}
              <ArrowRight size={15} strokeWidth={1.6} aria-hidden="true" />
            </span>
          </Link>

          <details
            onToggle={(event) => {
              if (event.target === event.currentTarget && event.currentTarget.open) {
                setAtelierActivated(true);
              }
            }}
            data-testid="create-atelier-disclosure"
            data-spectrum-domain="draw"
            className="create-start-disclosure group/atelier-more mt-5 rounded-xl border border-line bg-panel"
          >
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 items-center gap-3 [word-break:keep-all]">
                <span className="create-start-disclosure-icon" aria-hidden="true">
                  <Ruler size={18} strokeWidth={1.6} aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-fg">{bt("다른 규격과 도구 보기", "More formats & tools")}</span>
                  <span className="mt-0.5 block text-xs text-fg-3">{bt("세로 스크롤·정방형 4컷 프리셋, 3D·브러시 도구 모음", "Scroll, square 4-panel presets, 3D and brush tools")}</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="create-start-disclosure-badge">{bt("4 규격 · 5 도구", "4 formats · 5 tools")}</span>
                <ChevronDown size={16} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-open/atelier-more:rotate-180 motion-reduce:transition-none" />
              </span>
            </summary>
            {atelierActivated ? (
              <div className="border-t border-line p-3 sm:p-5">
                <CreateStartGrandAtelierSection storyHref={storyHref} />
              </div>
            ) : null}
          </details>

          <details
            open={aiComposerOpen}
            onToggle={(event) => {
              if (event.target === event.currentTarget) {
                setAiComposerOpen(event.currentTarget.open);
                if (event.currentTarget.open) setAiComposerActivated(true);
              }
            }}
            data-testid="create-ai-blueprint-disclosure"
            data-spectrum-domain="character"
            className="create-start-disclosure group/ai-composer mt-3 rounded-xl border border-line bg-panel"
          >
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 items-center gap-3 [word-break:keep-all]">
                <span className="create-start-disclosure-icon" aria-hidden="true">
                  <MessageSquareText size={18} strokeWidth={1.6} aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-fg">{bt("글 한 줄로 콘티 초안 만들기", "Draft a storyboard from one line")}</span>
                  <span className="mt-0.5 block text-xs text-fg-3">{bt("줄거리 한 줄을 적으면 컷 구성과 대사 초안이 나와요", "Write a one-line plot to get a draft of panels and dialogue")}</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="create-start-disclosure-badge">{bt("1줄 → 콘티", "1 line → board")}</span>
                <ChevronDown size={16} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-open/ai-composer:rotate-180 motion-reduce:transition-none" />
              </span>
            </summary>
            {aiComposerActivated ? (
              <div className="border-t border-line p-4 sm:p-5">
                <Suspense fallback={<LoadingState variant="skeleton" label={bt("콘티 도구를 불러오는 중이에요", "Loading storyboard tools")} />}>
                  <AiQuickBlueprintComposer
                    initialIdea={initialIdea}
                    className="mt-0 border-0 bg-transparent p-0 shadow-none sm:p-0"
                  />
                </Suspense>
              </div>
            ) : null}
          </details>
        </>
      ) : null}

      {activeSection === "all" ? (
        <>
          <details
            data-testid="create-workflow-disclosure"
            data-spectrum-domain="collab"
            className="create-start-disclosure group/workflow-more mt-3 rounded-xl border border-line bg-panel"
          >
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 items-center gap-3 [word-break:keep-all]">
                <span className="create-start-disclosure-icon" aria-hidden="true">
                  <BookOpen size={18} strokeWidth={1.6} aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block font-semibold text-fg">{bt("장르 프리셋과 제작 순서 보기", "Genre presets and production steps")}</span>
                  <span className="mt-0.5 block text-xs text-fg-3">{bt("로맨스·판타지·학원물 설정과 한 화를 끝내는 순서", "Romance, fantasy and school settings, and the steps to finish an episode")}</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="create-start-disclosure-badge">{bt("4단계 흐름", "4-step flow")}</span>
                <ChevronDown size={16} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-open/workflow-more:rotate-180 motion-reduce:transition-none" />
              </span>
            </summary>
            <div className="space-y-6 border-t border-line p-4 sm:p-5">
              <GuidedGenreStarterCards className="mt-0" />
              {renderStoryPipelineSection("mt-0", true)}
            </div>
          </details>

          <Suspense fallback={null}>
            <LazyStudioInteractiveMotionStage
              locale={locale.startsWith("ko") ? "ko" : "en"}
              className="mt-6"
            />
          </Suspense>

          <details
            data-testid="create-conti-rhythm-disclosure"
            data-spectrum-domain="character"
            className="create-start-disclosure mt-3 rounded-xl border border-line bg-panel"
          >
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-medium text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 [word-break:keep-all]">
                <span className="block font-semibold text-fg">
                  {bt("콘티 구도 실루엣 · 감정 곡선 · 스크롤 호흡 미리보기", "Preview panel framing, emotion curve & scroll breathing")}
                </span>
                <span className="mt-0.5 block text-xs text-fg-3">
                  {bt("컷별 앵글, 긴장도 곡선, 말풍선 밀도를 시각화합니다", "Inspect camera silhouettes, tension curve, and dialogue spacing")}
                </span>
              </span>
              <ChevronDown size={18} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-fg-3" />
            </summary>
            <div className="border-t border-line p-4 sm:p-5">
              <Suspense fallback={<LoadingState variant="skeleton" label={bt("콘티 시각화를 불러오는 중이에요", "Loading conti visualizer")} />}>
                <LazyCreateStartContiRhythmPreview locale={locale.startsWith("ko") ? "ko" : "en"} />
              </Suspense>
            </div>
          </details>

          <StudioStageHandoffBar currentStageId="plan-conti" compact className="mt-4" />
        </>
      ) : null}

      {activeSection === "all" ? <nav aria-label={bt("다른 시작 화면", "More start pages")}
        data-testid="create-start-section-group" className="create-start-section-nav">
        {([
          ["lanes", "다른 시작 방법", "More ways to start"],
          ["pipeline", "제작 도구", "Creation tools"],
          ["continue", "최근 작업 전체 보기", "View all recent work"],
        ] as const).map(([id, ko, en]) => (
          <Link key={id} href={sectionHref(id)} data-testid={`create-start-section-${id}`}
            style={{ minHeight: "48px", minWidth: "48px" }}
            className="ink-arrow min-h-11 min-w-11 scroll-my-24 break-words [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            <span>{bt(ko, en)}</span><ArrowRight size={15} strokeWidth={1.6} aria-hidden />
          </Link>
        ))}
      </nav> : null}

      {activeSection === "pipeline" || activeSection === "tools" ? renderStoryPipelineSection("mt-6") : null}

      {activeSection === "presets" ? <GuidedGenreStarterCards /> : null}

      {activeSection === "topics" ? (
      <section
        aria-labelledby="create-start-my-story-title"
        className="mt-6 rounded-2xl border border-line bg-panel p-5 sm:p-6"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 max-w-2xl">
            <span className={CHOICE_ICON_CLASS}>
              <BookHeart size={18} strokeWidth={1.6} aria-hidden />
            </span>
            <h2 id="create-start-my-story-title" className="mt-3 text-lg font-semibold text-fg [word-break:keep-all]">
              {bt("내 이야기로 시작하기", "Start from my story")}
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">
              {bt(
                "상상한 이야기나 내 경험을 적어 보세요. 질문 6~8개에 답하면 4컷·8컷 대본 초안이 만들어져요. 답하기 어려운 건 건너뛰어도 돼요.",
                "Start from an imagined story or a real experience. Answer 6 to 8 questions for a 4- or 8-panel script draft. You can skip any question.",
              )}
            </p>
            <p className="mt-2 text-xs font-medium text-fg-3">
              {bt("쓰는 답변은 이 기기에만 임시 저장돼요", "Your answers are kept only on this device while you write")}
            </p>
          </div>
          <Link
            href={storyHref}
            style={{ minHeight: "48px" }}
            className={buttonClass({ variant: "solid", size: "lg", className: "ink-arrow min-h-11 scroll-my-24 shrink-0 gap-2 rounded-lg font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" })}
          >
            {bt("내 이야기 풀어내기", "Tell my story")}
            <ArrowRight size={16} strokeWidth={1.6} aria-hidden />
          </Link>
        </div>
        <ul aria-label={bt("이야기 주제 바로 고르기", "Pick a story topic directly")} className="ink-cascade mt-4 flex flex-wrap gap-2">
          {MY_STORY_TEMPLATE_IDS.map((topicId) => (
            <li key={topicId}>
              <Link
                href={storyTopicHref(topicId)}
                style={{ minHeight: "48px" }}
                className="inline-flex min-h-11 scroll-my-24 items-center rounded-lg bg-raised/70 px-3.5 py-2 text-sm font-medium text-fg break-words [overflow-wrap:anywhere] transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {bt(MY_STORY_TOPIC_TITLES[topicId].ko, MY_STORY_TOPIC_TITLES[topicId].en)}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      ) : null}

      {activeSection === "lanes" ? (
      <section aria-label={bt("다른 시작 방법 · 기획, 콘티, 템플릿, 파일", "More ways to start: plans, boards, templates and files")} className="mt-4">
      <StaggerReveal className="ink-cascade mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-5" aria-label={bt("시작 방법 고르기", "Choose how to start")}>
        <Link href="/studio/new?lane=idea&start=idea" className={`${CHOICE_CARD_CLASS} ink-arrow`}>
          <span className={CHOICE_ICON_CLASS}>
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

        <Link href="/studio/new?lane=storyboard&start=storyboard" className={`${CHOICE_CARD_CLASS} ink-arrow`}>
          <span className={CHOICE_ICON_CLASS}>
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

        <Link href="/studio/templates" className={`${CHOICE_CARD_CLASS} ink-arrow`}>
          <span className={CHOICE_ICON_CLASS}>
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

        <Link href="/studio/import" className={`${CHOICE_CARD_CLASS} ink-arrow`}>
          <span className={CHOICE_ICON_CLASS}>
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
      ) : null}

      {activeSection !== "all" && activeSection !== "continue" ? (
        <nav className="create-start-section-nav" aria-label={bt("관련 시작 화면", "Related start pages")}>
          {([
            ["topics", "이야기 주제 고르기", "Choose a story topic"],
            ["presets", "장르 프리셋 고르기", "Choose a genre preset"],
            ["tools", "제작 단계와 도구", "Creation steps & tools"],
            ["lanes", "다른 시작 방법", "More ways to start"],
          ] as const).filter(([id]) => id !== activeSection && !(activeSection === "pipeline" && id === "tools"))
            .map(([id, ko, en]) => (
              <Link key={id} href={sectionHref(id)} className="ink-arrow">
                <span>{bt(ko, en)}</span><ArrowRight size={15} strokeWidth={1.6} aria-hidden />
              </Link>
            ))}
        </nav>
      ) : null}

      {activeSection === "continue" ? (
        recentWorkError ?? <CreateStartContinueSection recentProjects={recentProjects} locale={locale} userId={userId} showContinue />
      ) : null}
    </Container>
  );
}
