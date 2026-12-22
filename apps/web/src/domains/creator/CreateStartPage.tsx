// 작품 시작 시트(/create) — 작품을 시작하는 유일한 정문(S2-6).
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Film, Headphones } from "lucide-react";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";

import type { StudioProjectLibraryEntry } from "./project/project-library-store";
import { studioLibraryRecentWork } from "./studio-shell/studio-library-recent-work";
import { readWorkspaceResume } from "./workspace/studio-workspace-resume";
import { useStudioWorkspaceResume } from "./workspace/useStudioWorkspaceResume";
import "./studio-shell/create-start-mobile-first.css";
import "./studio-shell/create-start-visual.css";
import { studioProjectLibraryLocale } from "./studio-shell/studio-project-library-management-model";
import { useStudioProjectLibrary } from "./studio-shell/useStudioProjectLibrary";
import { useResolvedStudioProjectThumbnailUrl } from "./studio-shell/useStudioProjectThumbnailUrl";
import {
  isMyStoryTemplateId,
  MY_STORY_TEMPLATE_IDS,
  MY_STORY_TOPIC_TITLES,
} from "./my-story/my-story-model";

import {
  ATELIER_ECOSYSTEM_PAGE_HEROES_24,
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4,
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5,
} from "@/shared/audio/atelier-ecosystem-media-packs";
import { AtelierPageVisualHero } from "@/shared/components/AtelierPageVisualHero";
import { LoadingState } from "@/shared/components/LoadingState";
import { Container } from "@/shared/components/section";
import { setCreateNoticeSlot } from "@/shared/components/site-header-beta-notice-store";
import { CreateChoiceArt } from "./studio-shell/CreateChoiceArt";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useApp } from "@/shared/lib/store";
import Link from "@/shared/navigation/router-link";
import { GuidedGenreStarterCards } from "./studio-shell/guided-flow/GuidedGenreStarterCards";
import { CreateStartToolbox } from "./studio-shell/CreateStartToolbox";
import { CreateStartLanesSection } from "./studio-shell/CreateStartLanesSection";
import { CreateStartContinueSection } from "./studio-shell/guided-flow/CreateStartContinueSection";
import { StudioQuickStart } from "./studio-shell/StudioQuickStart";
import { CreateStartLearningTools } from "./studio-shell/CreateStartLearningTools";
import { CreateStartPipeline } from "./studio-shell/CreateStartPipeline";

/** 질문형 인터뷰는 "내 이야기"를 고른 사람만 쓰므로 시작 시트 본문과 분리해 늦게 불러온다. */
const MyStoryStartFlow = lazyRetry(
  () => import("./my-story/MyStoryStartFlow").then((module) => ({ default: module.MyStoryStartFlow })),
  "MyStoryStartFlow",
);

/** 갤러리 보기 조건 키 — 하나라도 있으면 갤러리 주소로 본다. */
const GALLERY_VIEW_PARAM_KEYS = ["tab", "sort", "content", "provenance", "tag", "portfolio"] as const;
const RECENT_PROJECT_LIMIT = 4;
/** `?intent=` 값 — 질문형 인터뷰 입구. */
const MY_STORY_INTENT = "my-story";
const CREATE_START_HERO = ATELIER_ECOSYSTEM_PAGE_HEROES_24["create-start"];
const CREATE_START_AUDIO_GUIDE =
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4.find((item) => item.id === "guide-production-serialization") ??
  NOTEBOOKLM_ECOSYSTEM_AUDIO_GUIDES_4[0];
const CREATE_START_VIDEO_OVERVIEW =
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5.find((item) => item.id === "nbvid-brush-spatial") ??
  NOTEBOOKLM_ECOSYSTEM_VIDEO_OVERVIEWS_5[1];
const CREATE_START_VIDEO_CAPTIONS_SRC = "/audio/notebooklm-guides/guide-brush-spatial.vtt";
const HERO_MEDIA_BTN_CLASS =
  "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]";

function useRecentStudioProjects(locale: string) {
  const library = useStudioProjectLibrary(locale, "active");
  const projects = useMemo(
    () => studioLibraryRecentWork(library.projects, (project) => ({
      exact: readWorkspaceResume(() => window.localStorage, project, locale.startsWith("ko") ? "ko" : "en").target?.exact === true,
    }), RECENT_PROJECT_LIMIT),
    [library.projects, locale],
  );
  return { projects, error: library.error, reload: library.reload };
}

/** 저장된 썸네일 로케이터를 해석하고, 실패 시 개인 작품의 제목으로 돌아간다. */
function RecentWorkThumbnail({ project }: { readonly project: StudioProjectLibraryEntry }) {
  const thumbnailUrl = useResolvedStudioProjectThumbnailUrl(project.thumbnailUrl);
  const [failed, setFailed] = useState(false);
  return thumbnailUrl && !failed
    ? <img src={thumbnailUrl} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
    : <span className="create-start-recent-placeholder" aria-hidden="true">{project.title.trim().charAt(0) || "•"}</span>;
}

export function CreateStartPage() {
  const bt = useBilingual("CreateStartPage");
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
  const guideRef = useRef<HTMLElement>(null);
  const previousSection = useRef(activeSection);
  const initialIdea = searchParams.get("idea") ?? "";
  const [activeHeroMedia, setActiveHeroMedia] = useState<"audio" | "video" | null>(null);
  const storyTilt = usePointerTilt<HTMLElement>({ maxTilt: 4.2, perspectivePx: 960, enableSpecularRim: true });

  useEffect(() => {
    if (previousSection.current === activeSection) return;
    previousSection.current = activeSection;
    headingRef.current?.focus();
  }, [activeSection]);

  useEffect(() => {
    if (activeSection !== "all" || typeof window === "undefined") return;
    const el = guideRef.current?.querySelector<HTMLElement>(":scope > article.create-start-choice-drawing") ?? null;
    if (!el) return;
    const blocked = () =>
      document.documentElement.getAttribute("data-design-theme") === "contrast"
      || Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      || Boolean(window.matchMedia?.("(forced-colors: active)").matches);
    const fineHover = () => Boolean(window.matchMedia?.("(hover: hover) and (pointer: fine)").matches);
    let rafId: number | null = null;
    const reset = () => {
      if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
      el.dataset.tiltActive = "false";
      el.style.setProperty("--tilt-rx", "0deg");
      el.style.setProperty("--tilt-ry", "0deg");
      el.style.setProperty("--stage-px", "0");
      el.style.setProperty("--stage-py", "0");
      el.style.setProperty("--sheen-x", "50%");
      el.style.setProperty("--sheen-y", "50%");
    };
    const apply = (clientX: number, clientY: number, scale: number) => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const xr = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const yr = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
      const nx = (xr - 0.5) * 2;
      const ny = (yr - 0.5) * 2;
      el.dataset.tiltActive = "true";
      el.dataset.specularRim = "true";
      el.style.setProperty("--stage-perspective", "960px");
      el.style.setProperty("--tilt-rx", `${(-ny * 4.2 * scale).toFixed(2)}deg`);
      el.style.setProperty("--tilt-ry", `${(nx * 4.2 * scale).toFixed(2)}deg`);
      el.style.setProperty("--sheen-x", `${(xr * 100).toFixed(1)}%`);
      el.style.setProperty("--sheen-y", `${(yr * 100).toFixed(1)}%`);
      el.style.setProperty("--stage-px", nx.toFixed(3));
      el.style.setProperty("--stage-py", ny.toFixed(3));
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "touch" || blocked() || !fineHover()) return;
      const { clientX, clientY } = event;
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => { rafId = null; apply(clientX, clientY, 1); });
    };
    const onDown = (event: PointerEvent) => {
      if (event.pointerType === "touch" && !blocked()) apply(event.clientX, event.clientY, 0.45);
    };
    const onUp = (event: PointerEvent) => { if (event.pointerType === "touch") reset(); };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointerleave", reset);
    el.addEventListener("pointercancel", reset);
    return () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointerleave", reset);
      el.removeEventListener("pointercancel", reset);
      reset();
    };
  }, [activeSection]);
  // 서버 동기화가 순서를 바꿔도 사용자가 직접 넘겨 본 작품을 유지한다.
  const [selection, setSelection] = useState<{ owner: typeof userId; id: string } | null>(null);
  const recentIndex = selection && selection.owner === userId
    ? Math.max(0, recentProjects.findIndex((project) => project.id === selection.id))
    : 0;
  const recentProject = recentProjects[recentIndex];
  const turnRecent = (offset: number) => {
    const count = recentProjects.length;
    if (count < 2) return;
    const project = recentProjects[(recentIndex + offset + count) % count];
    if (project) setSelection({ owner: userId, id: project.id });
  };
  const { target: recentTarget, status: recentStatus, verify } = useStudioWorkspaceResume(
    activeSection === "all" && !recentError ? recentProject ?? null : null, locale.startsWith("ko") ? "ko" : "en",
  );
  const recovery = recentStatus === "unavailable" ? bt("원고 목록 확인", "Check manuscripts")
    : recentStatus === "storage-error" ? bt("저장 공간 확인", "Check storage") : null;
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
          className="mb-5 inline-flex min-h-11 scroll-my-24 items-center gap-1.5 text-sm font-semibold text-fg-2 underline-offset-4 hover:text-fg hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <ArrowLeft size={15} aria-hidden />
          {bt("다른 방법으로 시작", "Other ways to start")}
        </Link>
        <div ref={setCreateNoticeSlot} className="create-notice-slot" />
        <Suspense fallback={<LoadingState variant="skeleton" label={bt("내 이야기 질문을 불러오는 중이에요", "Loading your story questions")} />}>
          <MyStoryStartFlow initialTemplateId={isMyStoryTemplateId(requestedTopic) ? requestedTopic : null} initialIdea={searchParams.get("idea") ?? ""} />
        </Suspense>
      </Container>
    );
  }

  return (
    <Container size="wide" className="create-start-page py-6 sm:py-10">
      <header className="create-start-heading" data-ink-enter="rise" data-view={activeSection}>
        {activeSection !== "all" ? (
          <Link href={sectionHref("all")} className="create-start-back">
            <ArrowLeft size={16} strokeWidth={1.6} aria-hidden />{bt("작품 시작으로 돌아가기", "Back to start")}
          </Link>
        ) : null}
        <h1 ref={headingRef} tabIndex={-1}>{activeSection === "lanes" ? bt("다른 방법으로 시작", "Other ways to start")
          : activeSection === "pipeline" || activeSection === "tools" ? bt("도구 모음", "All tools")
          : activeSection === "topics" ? bt("이야기 주제 고르기", "Choose a story topic")
          : activeSection === "presets" ? bt("장르 프리셋 고르기", "Choose a genre preset")
          : activeSection === "continue" ? bt("이어서 작업", "Continue your work")
          : bt("무엇을 만들까요?", "What will you create?")}</h1>
        {activeSection !== "all" ? <p>{bt("필요한 방법을 고르고 하던 작업으로 이어가세요", "Choose the next step for your work")}</p> : null}
      </header>

      <div ref={setCreateNoticeSlot} className="create-notice-slot" />
      {activeSection === "all" ? (
        <>
          <section ref={guideRef} className="create-start-choice-grid" data-testid="create-start-persona-guide"
            aria-label={bt("작품을 시작하는 두 가지 방법", "Two ways to start a work")}>
            <StudioQuickStart locale={locale} presentation="drawing-card" />
            <article
              ref={storyTilt.ref}
              {...storyTilt.handlers}
              className="create-start-choice create-start-choice-story"
              data-spectrum-domain="character"
            >
              <Link href={storyHref} data-create-start-selection="story"
                className="create-start-choice-select ink-arrow min-h-11 min-w-11 [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                <CreateChoiceArt kind="story" />
                <span className="create-start-choice-label">
                  {bt("이야기부터 쓰기", "Start from a story")}<ArrowRight size={18} strokeWidth={1.7} aria-hidden="true" />
                </span>
              </Link>
            </article>
          </section>

          {recentWorkError || (recentProject && recentTarget) ? (
          <section className="create-start-recent create-start-recent-priority" aria-label={bt("최근 작업", "Recent work")}>
            {recentWorkError ?? (recentProject && recentTarget ? (
              <Link href={recentTarget.href} className="create-start-recent-link ink-arrow"
                onClickCapture={verify} onAuxClickCapture={verify}
                aria-label={recovery ? `${recentProject.title} · ${recovery}` : bt(`${recentProject.title} 이어서 작업`, `Continue ${recentProject.title}`)}>
                <RecentWorkThumbnail key={`${recentProject.id}:${recentProject.thumbnailUrl ?? ""}`} project={recentProject} />
                <span className="create-start-recent-copy">
                  <small>{bt("최근 작업", "Recent work")}</small>
                  <strong>{recentProject.title}</strong>
                  {recentTarget.summary && <span>{recentTarget.summary}</span>}
                </span>
                <span className="create-start-recent-action inline-flex min-h-11 min-w-11 items-center gap-1 whitespace-nowrap">{recovery ?? bt("이어서", "Continue")}<ArrowRight size={15} strokeWidth={1.6} aria-hidden /></span>
              </Link>
            ) : null)}
            {!recentWorkError && recentProject && recentProjects.length > 1 ? (
              <div className="create-start-recent-controls" role="group" aria-label={bt("최근 작품 넘기기", "Browse recent works")}>
                <button type="button" aria-label={bt("이전 작품", "Previous work")} onClick={() => turnRecent(-1)}>
                  <ChevronLeft size={19} aria-hidden="true" />
                </button>
                <span aria-live="polite" aria-atomic="true">
                  <span className="sr-only">{recentProject.title} </span>
                  {recentIndex + 1} / {recentProjects.length}
                </span>
                <button type="button" aria-label={bt("다음 작품", "Next work")} onClick={() => turnRecent(1)}>
                  <ChevronRight size={19} aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </section>
          ) : null}

          <CreateStartToolbox storyHref={storyHref} initialIdea={initialIdea}
            requestComposer={initialIdea.trim().length > 0 || hash === "#ai-composer"}
            composerAnchorRequested={hash === "#ai-composer"}
            locale={locale.startsWith("ko") ? "ko" : "en"}>{(toolsOpen) => <>
            <CreateStartLearningTools locale={locale.startsWith("ko") ? "ko" : "en"} active={toolsOpen}>
              <CreateStartPipeline />
              <nav className="create-start-workflow-options" aria-label={bt("다른 기획 방법", "Other planning options")}>
                <Link href={sectionHref("presets")} className="ink-arrow min-h-11">{bt("장르로 시작", "Start with a genre")}<ArrowRight size={15} aria-hidden="true" /></Link>
                <Link href={sectionHref("topics")} className="ink-arrow min-h-11">{bt("이야기 주제", "Story topics")}<ArrowRight size={15} aria-hidden="true" /></Link>
              </nav>
            </CreateStartLearningTools>
            <nav aria-label={bt("다른 시작 화면", "More start pages")}
              data-testid="create-start-section-group" className="create-start-section-nav">
              {([
                ["lanes", "다른 방법으로 시작", "Other ways to start"],
                ["pipeline", "도구 모음", "All tools"],
                ["continue", "최근 작업 전체 보기", "View all recent work"],
              ] as const).map(([id, ko, en]) => (
                <Link key={id} href={sectionHref(id)} data-testid={`create-start-section-${id}`}
                  style={{ minHeight: "48px", minWidth: "48px" }}
                  className="ink-arrow min-h-11 min-w-11 scroll-my-24 break-words [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                  <span>{bt(ko, en)}</span><ArrowRight size={15} strokeWidth={1.6} aria-hidden />
                </Link>
              ))}
            </nav>
          </>}</CreateStartToolbox>

          <div className="mt-6">
            <AtelierPageVisualHero
              testId="create-start-visual-hero"
              imageSrc={CREATE_START_HERO.src}
              imageAlt={bt(CREATE_START_HERO.altKo, CREATE_START_HERO.altEn)}
              eyebrow={bt(CREATE_START_HERO.eyebrowKo, CREATE_START_HERO.eyebrowEn)}
              title={bt(CREATE_START_HERO.titleKo, CREATE_START_HERO.titleEn)}
              subtitle={bt(CREATE_START_HERO.subtitleKo, CREATE_START_HERO.subtitleEn)}
              chips={CREATE_START_HERO.chips.map((chip) => ({
                label: bt(chip.labelKo, chip.labelEn),
                value: bt(chip.valueKo, chip.valueEn),
              }))}
              disclosureLabel={bt("창작 시작 오디오 · 브러시·공간 동영상 브리핑", "Starter audio & brush-space video briefing")}
              disclosureCount={2}
            >
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={activeHeroMedia === "audio"}
                  onClick={() => setActiveHeroMedia((prev) => (prev === "audio" ? null : "audio"))}
                  className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "audio" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
                >
                  <Headphones size={14} aria-hidden="true" />
                  <span>{bt(CREATE_START_AUDIO_GUIDE.titleKo, CREATE_START_AUDIO_GUIDE.titleEn)}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={activeHeroMedia === "video"}
                  onClick={() => setActiveHeroMedia((prev) => (prev === "video" ? null : "video"))}
                  className={`${HERO_MEDIA_BTN_CLASS} ${activeHeroMedia === "video" ? "border-accent bg-accent text-on-accent" : "border-line bg-card text-fg hover:border-accent"}`}
                >
                  <Film size={14} aria-hidden="true" />
                  <span>{bt(`${CREATE_START_VIDEO_OVERVIEW.titleKo} (${CREATE_START_VIDEO_OVERVIEW.durationLabel})`, `${CREATE_START_VIDEO_OVERVIEW.titleEn} (${CREATE_START_VIDEO_OVERVIEW.durationLabel})`)}</span>
                </button>
              </div>
              {activeHeroMedia === "audio" ? (
                <div className="rounded-xl border border-line bg-card p-2.5">
                  <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                    {bt(CREATE_START_AUDIO_GUIDE.titleKo, CREATE_START_AUDIO_GUIDE.titleEn)} · {bt(CREATE_START_AUDIO_GUIDE.badgeKo, CREATE_START_AUDIO_GUIDE.badgeEn)}
                  </p>
                  <audio controls preload="none" src={CREATE_START_AUDIO_GUIDE.src} aria-label={bt(CREATE_START_AUDIO_GUIDE.titleKo, CREATE_START_AUDIO_GUIDE.titleEn)} className="w-full">
                    <track kind="captions" src={CREATE_START_AUDIO_GUIDE.captionsSrc} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default />
                  </audio>
                </div>
              ) : null}
              {activeHeroMedia === "video" ? (
                <div className="rounded-xl border border-line bg-card p-2.5">
                  <p className="m-0 mb-1.5 text-xs font-semibold text-fg">
                    {bt(CREATE_START_VIDEO_OVERVIEW.titleKo, CREATE_START_VIDEO_OVERVIEW.titleEn)} · {bt(CREATE_START_VIDEO_OVERVIEW.badgeKo, CREATE_START_VIDEO_OVERVIEW.badgeEn)}
                  </p>
                  <video controls playsInline preload="none" poster={CREATE_START_VIDEO_OVERVIEW.posterSrc} src={CREATE_START_VIDEO_OVERVIEW.videoSrc} aria-label={bt(CREATE_START_VIDEO_OVERVIEW.titleKo, CREATE_START_VIDEO_OVERVIEW.titleEn)} className="aspect-video w-full rounded-lg bg-panel object-cover">
                    <track kind="captions" src={CREATE_START_VIDEO_CAPTIONS_SRC} srcLang="ko" label={bt("한국어 자막", "Korean captions")} default />
                  </video>
                </div>
              ) : null}
            </AtelierPageVisualHero>
          </div>
        </>
      ) : null}

      {activeSection === "pipeline" || activeSection === "tools" ? <CreateStartPipeline className="mt-6" /> : null}

      {activeSection === "presets" ? <GuidedGenreStarterCards /> : null}

      {activeSection === "topics" ? (
      <section
        aria-labelledby="create-start-my-story-title"
        data-spectrum-domain="character"
        className="atelier-chromatic-card mt-6 p-5 sm:p-6"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 max-w-2xl">
            <span aria-hidden="true" className="atelier-emblem-stage size-12 p-1.5">
              <img src="/brand/toonstudio-premium-icons/story.webp" alt="" width={40} height={40} loading="lazy" decoding="async" className="size-full object-contain" />
            </span>
            <h2 id="create-start-my-story-title" className="mt-3 text-lg font-semibold text-fg [word-break:keep-all]">
              {bt("내 이야기로 시작하기", "Start from my story")}
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-fg-2 [word-break:keep-all]">
              {bt(
                "질문 6~8개에 답하면 4컷·8컷 대본 초안이 만들어져요.",
                "Answer 6 to 8 questions to get a 4- or 8-panel script draft.",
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
        <div
          data-testid="create-start-story-flow-visual"
          aria-label={bt("내 이야기 4단계 흐름 시각화", "4-step story-to-panel flow visual")}
          className="mt-4 rounded-xl border border-line bg-card/70 px-3 py-2.5"
        >
          <svg viewBox="0 0 360 44" aria-hidden="true" className="h-auto w-full max-w-xl">
            <line x1="45" y1="16" x2="315" y2="16" stroke="var(--color-line)" strokeWidth="2" strokeLinecap="round" />
            {([
              [45, bt("1. 주제", "1. Topic")],
              [135, bt("2. 질문 6~8", "2. 6-8 Qs")],
              [225, bt("3. 4·8컷 대본", "3. 4/8-cut")],
              [315, bt("4. 캔버스", "4. Canvas")],
            ] as const).map(([cx, label], idx) => (
              <g key={cx} transform={`translate(${cx}, 0)`}>
                <circle
                  cx={0}
                  cy={16}
                  r={9}
                  fill={idx === 0 ? "var(--color-accent)" : "var(--color-panel)"}
                  fillOpacity={idx === 0 ? 0.2 : 1}
                  stroke={idx === 0 ? "var(--color-accent)" : "var(--color-fg-3)"}
                  strokeWidth="1.8"
                />
                <circle cx={0} cy={16} r={3} fill={idx === 0 ? "var(--color-accent)" : "var(--color-fg-3)"} />
                <text x={0} y={37} textAnchor="middle" fill="var(--color-fg-2)" fontSize="9.5" fontWeight="700">
                  {label}
                </text>
              </g>
            ))}
          </svg>
        </div>
        <ul aria-label={bt("이야기 주제 바로 고르기", "Pick a story topic directly")} className="ink-cascade mt-4 flex flex-wrap gap-2">
          {MY_STORY_TEMPLATE_IDS.map((topicId) => (
            <li key={topicId}>
              <Link
                href={storyTopicHref(topicId)}
                style={{ minHeight: "48px" }}
                className="atelier-kinetic-pill scroll-my-24 break-words [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {bt(MY_STORY_TOPIC_TITLES[topicId].ko, MY_STORY_TOPIC_TITLES[topicId].en)}
              </Link>
            </li>
          ))}
        </ul>
      </section>
      ) : null}

      {activeSection === "lanes" ? <CreateStartLanesSection /> : null}

      {activeSection !== "all" && activeSection !== "continue" ? (
        <nav className="create-start-section-nav" aria-label={bt("관련 시작 화면", "Related start pages")}>
          {([
            ["topics", "이야기 주제 고르기", "Choose a story topic"],
            ["presets", "장르 프리셋 고르기", "Choose a genre preset"],
            ["tools", "도구 모음", "All tools"],
            ["lanes", "다른 방법으로 시작", "Other ways to start"],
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
