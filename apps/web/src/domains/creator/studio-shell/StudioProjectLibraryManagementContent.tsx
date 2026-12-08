import { formatI18nTemplate, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { ArrowRight, ChevronDown, FolderOpen, MessageSquareText, SwatchBook } from "lucide-react";
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";

import Link from "@/shared/navigation/router-link";
import { buttonClass } from "@/shared/components/ui/button-utils";

import type { StudioProjectLibraryEntry } from "../studio-project-library-store";
import { STUDIO_START_GATEWAY_HREF } from "../studio-start-entry";
import { STUDIO_LIBRARY_LIST_TOOLS_MIN_WORKS, studioLibraryRecentWork } from "./studio-library-recent-work";
import {
  StudioProjectLibraryRecoveryRow, StudioProjectRenameForm, StudioProjectSelectionCheckbox,
} from "./StudioProjectLibraryManagementUi";
import { STUDIO_QUICK_START_UNSAVED_HREF, useStudioQuickStartLink } from "./use-studio-quick-start-link";
import { StudioProjectLibraryCardActions, StudioProjectLibraryCompactCard } from "./StudioProjectLibraryCompactCard";
import { useStudioProjectCardRename } from "./use-studio-project-card-rename";
import { studioCanvasHref } from "../studio-workspace-route";
import { StudioProjectLibraryResumeCard } from "./StudioProjectLibraryResumeCard";
import { StudioIntuitiveWorkflowBar } from "./StudioIntuitiveWorkflowBar";
import { StudioProjectLibraryFastStartStrip } from "./StudioProjectLibraryFastStartStrip";
import { StudioProjectLibrarySearchRow } from "./StudioProjectLibraryManagementHeader";
import { STUDIO_PROJECT_LIBRARY_MANAGEMENT_DESCRIPTIONS, STUDIO_PROJECT_LIBRARY_MANAGEMENT_LABELS, studioProjectLibraryDateLabel, studioProjectLibraryManagementViewHref } from "./studio-project-library-management-model";
import { StudioDialogueSampleStart } from "../workspace/StudioDialogueSampleStart";
import { StudioExampleProjectBanner } from "../workspace/StudioExampleProjectBanner";
import { StudioSampleManuscriptCard } from "../workspace/StudioSampleManuscriptCard";
import { StudioTeamTrashPanel } from "../studio-team-trash/StudioTeamTrashPanel";
import { StudioLargeFileUploadDialog } from "../studio-chunked-upload/StudioLargeFileUploadDialog";
import type { StudioProjectLibraryManagementController } from "./useStudioProjectLibraryManagementController";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioProjectLibraryManagementContent", ko, en);

const INITIAL_SECTION_PROJECT_COUNT = 24;
/** 시작 안내: 배우기의 Studio 실습 과정(세 컷 초안부터 연재 예약까지, 과정마다 약 20분). */
const STUDIO_PRACTICE_COURSE_HREF = "/learn/studio";
const SECTION_PROJECT_STEP = 24;

const LazyStudioPersonalStyleQuickHub = lazyRetry(
  () => import("../ai/StudioPersonalStyleQuickHub").then((module) => ({ default: module.StudioPersonalStyleQuickHub })),
  "StudioPersonalStyleQuickHub",
);

export function StudioProjectLibraryManagementContent({
  controller,
}: {
  readonly controller: StudioProjectLibraryManagementController;
}) {
  useBilingualI18nRevision();
  const {
    locale, authUserId, view, library, profiles, query, setQuery, selectedIds, setSelectedIds, setSelection, viewCounts,
    busyProjectId, setSaveTarget, setDeleteRequest,
    visibleProjects, temporaryProjects, archiveProjects,
    trashProjects, restoreProjects, duplicateProject, savePackage,
    projectOverviewHref, projectResumeTarget, recentOwnerWork, notice,
  } = controller;
  const [visibleActiveCount, setVisibleActiveCount] = useState(INITIAL_SECTION_PROJECT_COUNT);
  const [visibleRecoveryCount, setVisibleRecoveryCount] = useState(INITIAL_SECTION_PROJECT_COUNT);
  const [selectionMode, setSelectionMode] = useState(false);
  const [largeFileUploadOpen, setLargeFileUploadOpen] = useState(false);
  const [personalStyleActivated, setPersonalStyleActivated] = useState(false);
  const quickDraw = useStudioQuickStartLink("webtoon");
  const recentRename = useStudioProjectCardRename();
  const selectionVisible = selectionMode || selectedIds.size > 0;

  const mutationTrigger = useRef<Element | null>(null);
  const activeGridRef = useRef<HTMLDivElement>(null);
  const recoveryListRef = useRef<HTMLElement>(null);
  const pendingFocus = useRef<{ list: HTMLElement | null; index: number; trigger: HTMLButtonElement } | null>(null);

  useLayoutEffect(() => {
    const pending = pendingFocus.current;
    if (!pending) return;
    pendingFocus.current = null;
    // 마지막 확장에서 버튼이 제거돼도, 중간 확장에서 새 카드가 앞에 생겨도 읽던 위치를 잃지 않는다.
    if (pending.trigger.isConnected && document.activeElement !== pending.trigger) return;
    pending.list?.querySelectorAll<HTMLElement>(selectionVisible || view !== "active"
      ? '[data-studio-selection-checkbox="true"]' : '[data-studio-card-continue="true"]')[pending.index]?.focus();
  }, [selectionVisible, view, visibleActiveCount, visibleRecoveryCount]);

  useLayoutEffect(() => {
    const trigger = mutationTrigger.current;
    mutationTrigger.current = null;
    if (trigger && !trigger.isConnected && document.activeElement === document.body) {
      document.querySelector<HTMLElement>('[data-studio-library-notice="true"]')?.focus();
    }
  }, [visibleProjects]);

  // 복제는 비동기다. 복사본이 맨 위 카드가 되며 카드가 다시 놓이면 ⋯ 메뉴의 복제 단추는 DOM에 남은 채
  // 초점을 잃는다(BODY). 알림이 뜨면 '복사본 열기'가 있는 그 알림으로 초점을 보낸다.
  const duplicateTrigger = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const trigger = duplicateTrigger.current;
    if (!trigger || !notice) return;
    duplicateTrigger.current = null;
    const active = document.activeElement;
    // 사용자가 그사이 다른 곳으로 옮겨 간 초점은 빼앗지 않는다.
    if (!trigger.isConnected || active === null || active === document.body || active === trigger) {
      document.querySelector<HTMLElement>('[data-studio-library-notice="true"]')?.focus();
    }
  }, [notice]);

  const mutateProject = (action: () => void) => {
    mutationTrigger.current = document.activeElement;
    action();
  };

  useEffect(() => {
    setVisibleActiveCount(INITIAL_SECTION_PROJECT_COUNT);
    setVisibleRecoveryCount(INITIAL_SECTION_PROJECT_COUNT);
  }, [view, query]);

  const recentLocalProject = view === "active" && !query.trim()
    ? studioLibraryRecentWork(visibleProjects, projectResumeTarget)[0] ?? null
    : null;
  const showServerResume = recentOwnerWork && (!recentLocalProject || recentOwnerWork.openedAt > Date.parse(recentLocalProject.lastOpenedAt));
  const recentProject = showServerResume ? null : recentLocalProject;
  const otherProjects = visibleProjects.filter((project) => project.id !== recentProject?.id);
  const shownProjects = otherProjects.slice(0, visibleActiveCount - (recentProject ? 1 : 0));
  const shownRecoveryProjects = visibleProjects.slice(0, visibleRecoveryCount);
  const temporaryIds = new Set(temporaryProjects.map((project) => project.id));

  const projectCardProps = (project: StudioProjectLibraryEntry): ComponentProps<typeof StudioProjectLibraryCompactCard> => {
    const profile = profiles.profileFor(project.id);
    const resumeTarget = projectResumeTarget(project);
    const checked = selectedIds.has(project.id);
    return {
      project, profile, locale, authUserId, checked, temporary: temporaryIds.has(project.id),
      isMostRecent: recentProject?.id === project.id, selectionVisible,
      localFileSaved: profile.bindings.some((binding) => binding.provider === "local-file" && binding.syncState === "synced"),
      busy: busyProjectId !== null, continueHref: resumeTarget.href,
      resumeSummary: resumeTarget.summary, resumeExact: resumeTarget.exact,
      overviewHref: projectOverviewHref(project),
      storageHref: `/studio?view=storage&project=${encodeURIComponent(project.id)}`,
      onToggle: () => setSelection(project.id, !checked),
      onTouch: () => { library.touch(project.id, resumeTarget.documentId); },
      onOpenSave: () => setSaveTarget(project),
      onSavePackage: () => { void savePackage(project); },
      onDuplicate: () => {
        duplicateTrigger.current = document.activeElement;
        mutateProject(() => duplicateProject(project));
      },
      onArchive: () => mutateProject(() => archiveProjects([project.id])),
      onTrash: () => mutateProject(() => trashProjects([project.id])),
      onRename: (nextTitle) => library.rename(project.id, nextTitle) !== null,
    };
  };
  const recentProps = recentProject ? projectCardProps(recentProject) : null;

  const renderRecoveryRow = (project: StudioProjectLibraryEntry) => {
    const checked = selectedIds.has(project.id);
    return (
      <StudioProjectLibraryRecoveryRow
        key={project.id}
        project={project}
        locale={locale}
        view={view}
        checked={checked}
        onToggle={() => setSelection(project.id, !checked)}
        onRestore={() => restoreProjects([project.id])}
        onTrash={() => trashProjects([project.id])}
        onDelete={() => setDeleteRequest({ ids: [project.id], source: "single" })}
      />
    );
  };

  const hasPersonalResume = Boolean(showServerResume || recentProps);
  // 아직 이어 갈 작품이 없으면 맨 위는 '바로 그리기' 한 단추와 글자 링크(다른 방법·실습 과정)뿐이다. 예제는 아래 예제 카드가 연다.
  // 형식 카드 넷과 샘플 접이, 예제 안내 패널은 이 상태에서 그리지 않는다. 같은 목적지가 /create·예제 카드에 있다.
  const listToolsVisible = viewCounts.active >= STUDIO_LIBRARY_LIST_TOOLS_MIN_WORKS;
  const firstWork = !hasPersonalResume && !recentOwnerWork ? (
    <section aria-labelledby="studio-library-first-work-title" data-studio-first-work="true" className="studio-vivid-first-work flex flex-col gap-4 rounded-2xl border border-line bg-panel p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:p-6">
      <div className="flex min-w-0 items-center gap-4">
        <div className="studio-vivid-first-emblem hidden shrink-0 sm:grid" aria-hidden="true">
          <img
            src="/assets/studio/vibrant-sprites/emblem-studio.webp"
            alt=""
            width={56}
            height={56}
            loading="eager"
            decoding="async"
            onError={(event) => {
              event.currentTarget.style.display = "none";
            }}
          />
        </div>
        <div className="min-w-0 space-y-1">
          <h2 id="studio-library-first-work-title" className="text-base font-semibold text-fg [word-break:keep-all]">{bi("세로 웹툰 캔버스를 바로 열어요", "Open a vertical webtoon canvas")}</h2>
          <p className="text-sm text-fg-2 [word-break:keep-all]">{bi("이 브라우저에 저장된 새 작품으로 열려요.", "It opens as a new work saved in this browser.")}</p>
          {quickDraw.state === "blocked" ? (
            <p role="alert" className="text-xs text-fg-2">
              {bi("이 브라우저에 새 작품을 저장하지 못했어요.", "Couldn't save a new work in this browser.")}{" "}
              <Link href={STUDIO_QUICK_START_UNSAVED_HREF} className="font-semibold text-accent underline underline-offset-4">{bi("저장 없이 그리기", "Draw without saving")}</Link>
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        <Link
          href="/create"
          onClick={quickDraw.onClick}
          onMouseEnter={quickDraw.warm}
          onFocus={quickDraw.warm}
          onTouchStart={quickDraw.warm}
          aria-busy={quickDraw.state === "starting" ? true : undefined}
          data-studio-library-quick-draw="true"
          className={buttonClass({ size: "lg", className: "fx-sheen min-h-12 rounded-lg font-semibold" })}
        >
          {bi("바로 그리기", "Start drawing")}
          <ArrowRight size={16} aria-hidden="true" />
        </Link>
        {/* 예제 원고는 바로 아래 예제 카드가 연다. 같은 곳으로 가는 글자 링크를 여기에 또 두지 않는다. */}
        {/* 폰에서는 하단 탭 '만들기'가 같은 /create로, '더보기'의 배우기가 실습 과정으로 간다. */}
        <Link href={STUDIO_START_GATEWAY_HREF} data-studio-library-other-starts="true" className="hidden min-h-11 items-center text-sm font-semibold text-fg-2 underline underline-offset-4 hover:text-fg md:inline-flex">
          {bi("다른 방법으로 시작", "Other ways to start")}
        </Link>
        <Link href={STUDIO_PRACTICE_COURSE_HREF} data-studio-library-practice-course="true" className="hidden min-h-11 items-center text-sm font-semibold text-fg-2 underline underline-offset-4 hover:text-fg md:inline-flex">
          {bi("실습 과정으로 배우기", "Learn with practice lessons")}
        </Link>
      </div>
    </section>
  ) : null;
  const homeBento = view === "active" && !query.trim() ? (
    <div
      data-studio-home-bento="true"
      data-studio-has-resume={hasPersonalResume}
      className="studio-vivid-workbench"
    >
      {firstWork}
      {hasPersonalResume || recentOwnerWork ? <div data-studio-bento-resume="true" className="flex min-w-0 flex-col">
        {showServerResume ? (
          <section aria-label={bi("최근 작업 빠른 이어하기", "Quick resume recent work")} data-recent-primary="true" className="studio-vivid-server-resume">
            <h2 className="text-base font-semibold text-fg">{bi("최근 서버 원고", "Recent server manuscript")}</h2>
            <p className="text-sm text-fg-2">{bi("마지막 열기", "Last opened")} {studioProjectLibraryDateLabel(new Date(recentOwnerWork.openedAt).toISOString(), locale)}</p>
            <Link href={studioCanvasHref({ workId: recentOwnerWork.workId })} data-studio-recent-owner-work="true" data-studio-library-primary-action="resume" className="studio-library-resume-open">
              {bi("이어서 작업", "Continue")}
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </section>
        ) : recentProps ? (
          <StudioProjectLibraryResumeCard
            key={recentProps.project.id}
            project={recentProps.project}
            profile={recentProps.profile}
            authUserId={authUserId}
            locale={locale}
            resumeHref={recentProps.continueHref}
            resumeSummary={recentProps.resumeSummary}
            overviewHref={recentProps.overviewHref}
            onResume={recentProps.onTouch}
            checked={recentProps.checked}
            renameForm={recentRename.renaming && recentProps.onRename ? (
              <StudioProjectRenameForm title={recentProps.project.title} onRename={recentProps.onRename} onClose={recentRename.close} />
            ) : undefined}
            selection={selectionVisible ? <StudioProjectSelectionCheckbox checked={recentProps.checked}
              label={formatI18nTemplate(String(bi("{value0} 선택", "Select {value0}")), { value0: recentProps.project.title })}
              onChange={recentProps.onToggle} /> : null}
            management={<StudioProjectLibraryCardActions
              {...recentProps}
              onStartRename={recentProps.onRename ? recentRename.start : undefined}
              menuTrigger={recentRename.menuTrigger}
            />}
          />
        ) : null}
        {recentOwnerWork && !showServerResume ? (
          <Link href={studioCanvasHref({ workId: recentOwnerWork.workId })} data-studio-recent-owner-work="true" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent underline underline-offset-4">
            {bi("최근 서버 원고 열기", "Open recent server manuscript")}
          </Link>
        ) : null}
      </div> : null}
      <nav
        aria-label={bi("전문 작업실 바로 열기", "Direct specialty studios")}
        data-studio-specialty-quick-launch="true"
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel px-4 py-3"
      >
        <span className="mr-1 text-xs font-semibold text-fg-2 [word-break:keep-all]">
          {bi("바로 열기", "Direct launch")}
        </span>
        {[
          { href: "/studio/bg3d", ko: "3D 배경 · 구도", en: "3D Scenes" },
          { href: "/studio/poser", ko: "3D 포즈", en: "3D Pose" },
          { href: "/studio/easy-comic", ko: "쉬운 웹툰 · 4컷", en: "Easy Comic" },
          { href: "/studio/motion-webtoon", ko: "모션 웹툰", en: "Motion Webtoon" },
          { href: "/studio/storyworld", ko: "스토리월드", en: "Storyworld" },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-sm font-medium text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]"
          >
            {bi(item.ko, item.en)}
            <ArrowRight size={14} aria-hidden="true" className="text-fg-2" />
          </Link>
        ))}
      </nav>
      <details
        data-studio-personal-style-drawer="true"
        onToggle={(event) => { if (event.currentTarget.open) setPersonalStyleActivated(true); }}
        className="group rounded-2xl border border-line bg-panel"
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 items-center gap-2.5 [word-break:keep-all]">
            <SwatchBook size={17} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-accent" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-fg">{bi("내 그림체 학습 (화풍 고정)", "Personalized Art Style")}</span>
              <span className="mt-0.5 block text-xs font-normal text-fg-2">{bi("나만의 화풍 고정 · 스타일 분석 (LoRA · 5종 엔진) · 기기 내 점검", "My Art Style · Style DNA (LoRA · 5 Engines) · On-device diagnostics")}</span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-fg-2">{bi("5종 엔진", "5 Engines")}</span>
            <ChevronDown size={16} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          </span>
        </summary>
        {personalStyleActivated ? (
          <div className="border-t border-line p-3 sm:p-4">
            <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bi("개인화 화풍 엔진을 불러오는 중이에요…", "Loading personalized art style engines…")}</p>}>
              <LazyStudioPersonalStyleQuickHub locale={locale.startsWith("ko") ? "ko" : "en"} workTitle={recentProps?.project.title} />
            </Suspense>
          </div>
        ) : null}
      </details>
      {firstWork ? null : (
        <section
          aria-label={bi("빠른 작업 시작", "Quick start")}
          data-studio-bento-fast-start="true"
          data-studio-create-state={hasPersonalResume ? "returning" : "first-work"}
          className="studio-vivid-create"
        >
          <div className="studio-vivid-create-heading">
            <h2>{bi("새로운 장면을 시작해요", "Start a new scene")}</h2>
          </div>
          <StudioProjectLibraryFastStartStrip className="flex-1" columns={hasPersonalResume ? 2 : 4} />
          <details className="studio-vivid-try-sample" data-studio-dialogue-sample-disclosure="true">
            <summary>
              <MessageSquareText size={16} aria-hidden="true" />
              <span>{bi("샘플로 가볍게 연습하기", "Try a sample first")}</span>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <div><StudioDialogueSampleStart /></div>
          </details>
        </section>
      )}
    </div>
  ) : null;

  // 검색 결과 0건·빈 보관함·빈 휴지통. 지울 길과 시작할 길을 같이 둔다.
  const emptyState = (
    <section
      data-studio-empty-state={query ? "search" : view}
      className="rounded-2xl border border-dashed border-line bg-card/60 px-5 py-12 text-center sm:py-14"
    >
      <FolderOpen size={24} className="mx-auto text-fg-3" aria-hidden="true" />
      <h2 className="mt-3 text-xl font-semibold text-fg">
        {query
          ? bi("검색 결과가 없어요", "No matching projects")
          : bi("표시할 작업이 없어요", "No work to show")}
      </h2>
      <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-fg-3">
        {query
          ? bi("검색어를 바꾸거나 필터를 초기화해 보세요.", "Try another search or clear the filters.")
          : view === "archived"
            ? bi("보관한 프로젝트가 없어요. 진행 중인 작업을 정리할 때 보관함으로 옮겨 두면 이곳에서 언제든 복원할 수 있어요.", "There are no archived projects. Move active work here whenever you want to tidy up and restore it later.")
            : bi("휴지통이 비어 있어요. 삭제한 작업은 완전 삭제 전까지 이곳에서 복원할 수 있어요.", "Trash is empty. Deleted work stays here until you permanently remove it.")}
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        {query ? (
          <>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                document.querySelector<HTMLInputElement>('[data-studio-library-search-input="true"]')?.focus();
              }}
              className={buttonClass({ size: "sm", className: "min-h-12" })}
            >
              {bi("검색어 지우기", "Clear search")}
            </button>
            <Link href={STUDIO_START_GATEWAY_HREF} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-12" })}>
              {bi("새 작업 시작", "Start new work")}
            </Link>
            <Link href="/studio/import" className={buttonClass({ variant: "quiet", size: "sm", className: "min-h-12" })}>
              {bi(".toonstudio 파일 열기", "Open .toonstudio file")}
            </Link>
          </>
        ) : view === "archived" ? (
          <>
            <Link href="/studio" className={buttonClass({ size: "sm", className: "min-h-12" })}>
              {bi("내 작업으로 돌아가기", "Back to My work")}
            </Link>
            <Link href={STUDIO_START_GATEWAY_HREF} className={buttonClass({ variant: "outline", size: "sm", className: "min-h-12" })}>
              {bi("새 작업 시작", "Start new work")}
            </Link>
          </>
        ) : (
          <>
            <Link href="/studio" className={buttonClass({ size: "sm", className: "min-h-12" })}>
              {bi("내 작업으로 돌아가기", "Back to My work")}
            </Link>
            <Link href="/studio/import" className={buttonClass({ variant: "outline", size: "sm", className: "min-h-12" })}>
              {bi("백업 파일 열기", "Open backup file")}
            </Link>
          </>
        )}
      </div>
    </section>
  );

  return (
    <>
      {view === "trash" ? (
        <div className="mt-5">
          <StudioTeamTrashPanel />
        </div>
      ) : null}
      {/* 같은 자리(가장 최근 작품 다음)에 찾기 줄을 둔다. 검색어가 생겨 위 카드가 사라져도 입력은 다시 그려지지 않는다. */}
      {view === "active" ? (
        <div className="studio-library-workspace" data-studio-project-sections="true" data-has-recent-work={Boolean(recentProps || showServerResume)}>
          {homeBento}
          {!query.trim() ? <StudioIntuitiveWorkflowBar /> : null}
          <StudioProjectLibrarySearchRow controller={controller} />
          {visibleProjects.length > 0 ? (
            <section className="studio-library-other-work" aria-labelledby="studio-library-work-list-title">
              <div className="studio-library-work-list-heading">
                <h2 id="studio-library-work-list-title">{recentProps || showServerResume ? bi("다른 작업", "Other work") : bi("모든 작업", "All work")}</h2>
                {/* 작품이 적을 때는 일괄 선택을 두지 않는다. 카드마다 ⋯ 메뉴가 같은 보관·삭제를 한다. */}
                {!listToolsVisible && !selectionVisible ? null : <button type="button" aria-pressed={selectionVisible} onClick={() => {
                  if (selectionVisible) { setSelectionMode(false); setSelectedIds(new Set()); }
                  else setSelectionMode(true);
                }}>{selectionVisible ? bi("선택 마치기", "Finish selecting") : bi("작품 선택", "Select work")}</button>}
              </div>
              <div ref={activeGridRef} key={`${view}:${controller.sort}`} data-studio-project-grid="active" className="studio-library-compact-grid">
                {shownProjects.map((project) => <StudioProjectLibraryCompactCard key={project.id} {...projectCardProps(project)} />)}
              </div>
              {otherProjects.length === 0 ? <p className="studio-library-list-empty">{bi("다른 작업을 시작하면 이곳에 모여요.", "Your other work will appear here.")}</p> : null}
              {otherProjects.length > shownProjects.length ? (
                <button type="button" data-studio-load-more="active" className="studio-library-load-more"
                  onClick={(event) => {
                    if (event.detail === 0) pendingFocus.current = { list: activeGridRef.current, index: shownProjects.length, trigger: event.currentTarget };
                    setVisibleActiveCount((count) => count + SECTION_PROJECT_STEP);
                  }}>
                  {formatI18nTemplate(String(bi("작업 더 보기 ({value0}개 남음)", "Show more work ({value0} left)")), { value0: otherProjects.length - shownProjects.length })}
                </button>
              ) : null}
            </section>
          ) : query ? emptyState : null}
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          <StudioProjectLibrarySearchRow controller={controller} />
          {visibleProjects.length > 0 ? (
            <section ref={recoveryListRef} className="space-y-3" data-studio-recovery-list={view}>
              {shownRecoveryProjects.map(renderRecoveryRow)}
              {visibleProjects.length > shownRecoveryProjects.length ? (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    data-studio-load-more="recovery"
                    onClick={(event) => {
                      if (event.detail === 0) pendingFocus.current = { list: recoveryListRef.current, index: shownRecoveryProjects.length, trigger: event.currentTarget };
                      setVisibleRecoveryCount((count) => count + SECTION_PROJECT_STEP);
                    }}
                    className={buttonClass({ variant: "outline", size: "sm", className: "min-h-12" })}
                  >
                    {formatI18nTemplate(
                      String(bi("목록 더 보기 ({value0}개 남음)", "Show more items ({value0} left)")),
                      { value0: visibleProjects.length - shownRecoveryProjects.length },
                    )}
                  </button>
                </div>
              ) : null}
            </section>
          ) : emptyState}
        </div>
      )}

      {/* 보관함·저장·제작 관리는 작품이 모였거나 보관함·휴지통에 무언가 있을 때만 목록 뒤에 둔다. */}
      {listToolsVisible || viewCounts.archived > 0 || viewCounts.trash > 0 || view !== "active" ? <div className="studio-library-secondary-tools">
        <details
          className="studio-library-auxiliary-management group"
          data-studio-library-secondary-drawer="true"
        >
          <summary className="studio-library-disclosure-summary">
            <span className="flex min-w-0 items-center gap-2">
              <span>{bi("보관함·저장·제작 관리", "Archive, storage & production")}</span>
              <span className="studio-library-disclosure-count tabular-nums">
                {formatI18nTemplate(String(bi("보관 {value0} · 휴지통 {value1}", "Archive {value0} · Trash {value1}")), {
                  value0: viewCounts.archived,
                  value1: viewCounts.trash,
                })}
              </span>
            </span>
            <ChevronDown size={15} strokeWidth={1.6} aria-hidden="true" className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <div className="border-t border-line px-1 py-3.5">
            {view === "active" ? (
              <nav className="studio-library-management-links mb-3 border-b border-line pb-3" aria-label={bi("내 작업 보기", "My work views")}>
                {(["active", "archived", "trash"] as const).map((candidate) => (
                  <Link
                    key={candidate}
                    href={studioProjectLibraryManagementViewHref(candidate)}
                    aria-current={candidate === view ? "page" : undefined}
                  >
                    {bi(STUDIO_PROJECT_LIBRARY_MANAGEMENT_LABELS[candidate].ko, STUDIO_PROJECT_LIBRARY_MANAGEMENT_LABELS[candidate].en)}
                    <span className="tabular-nums">{viewCounts[candidate]}</span>
                  </Link>
                ))}
                <Link href="/studio/import">{bi("파일에서 작업 열기", "Open work from file")}</Link>
              </nav>
            ) : null}
            <p className="mb-2 text-xs leading-5 text-fg-2 sm:hidden">
              {bi((STUDIO_PROJECT_LIBRARY_MANAGEMENT_DESCRIPTIONS[view]).ko, (STUDIO_PROJECT_LIBRARY_MANAGEMENT_DESCRIPTIONS[view]).en)}
            </p>
            {view === "active" ? <div className="mb-3 space-y-1 text-xs leading-5 text-fg-2">
              <p><strong>{bi("임시 작업", "Temporary work")}</strong> — <span>{bi("저장 위치를 아직 지정하지 않은 작업이에요. 원고를 열어 실제 저장 상태를 확인하세요.", "These projects have no chosen save destination. Open a manuscript to check its current save status.")}</span></p>
              <p><strong>{bi("프로젝트", "Projects")}</strong> — <span>{bi("저장 설정이 있는 프로젝트예요. 실제 저장 위치와 완료 시각은 원고에서 확인하세요.", "These projects have save settings. Check the manuscript for the actual destination and completed save time.")}</span></p>
            </div> : null}
            <nav className="flex flex-wrap items-center gap-1" aria-label={bi("저장과 배포", "Storage and distribution")}>
              <button
                type="button"
                onClick={() => setLargeFileUploadOpen(true)}
                className="inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg"
              >
                {bi("대용량 파일 올리기", "Upload large file")}
              </button>
              <Link href="/studio/recovery" className="inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg">
                {bi("작업 복구", "Recover work")}
              </Link>
              <Link href="/studio/import" className="inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg">
                {bi(".toonstudio 파일 열기", "Open .toonstudio file")}
              </Link>
              <Link href="/studio?view=storage" className="inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg">
                {bi("저장·백업", "Save & backup")}
              </Link>
              <Link href="/studio?view=exports" className="inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg">
                {bi("내보내기", "Export")}
              </Link>
              <Link href="/studio?view=publications" className="inline-flex min-h-11 items-center rounded-lg px-3 text-xs font-medium text-fg-2 hover:bg-raised hover:text-fg">
                {bi("게시", "Publishing")}
              </Link>
            </nav>
            <Link href="/production" className={buttonClass({ variant: "quiet", className: "min-h-11 whitespace-normal rounded-lg text-xs" })}>
              {bi("제작 관리", "Production management")}
            </Link>
            <p className="mt-2 text-xs leading-5 text-fg-3">
              {bi("임시 자동저장, 정식 저장, 백업, 내보내기와 게시를 분리해 관리해요. 휴지통의 완전 삭제만 되돌릴 수 없어요.", "Temporary autosave, explicit save, backup, export and publishing are managed separately. Only permanent deletion from Trash cannot be undone.")}
            </p>
          </div>
        </details>
      </div> : null}

      {/* 접힌 안내도 마운트를 유지해 시딩과 진행 상태를 보존한다. 오류·복구 안내는 접지 않는다.
          첫 방문에는 예제를 예제 카드로만 말한다: 안내 패널은 시딩만 하고 그리지 않는다. */}
      {view === "active" && !query ? (
        <div className="studio-library-onboarding-pair" data-studio-onboarding-presentation={firstWork ? "seed-only" : "compact"}>
          <StudioExampleProjectBanner compact presentation={firstWork ? "seed-only" : "panel"} />
          <StudioSampleManuscriptCard compact presentation={firstWork ? "seed-only" : "panel"} />
        </div>
      ) : null}

      {largeFileUploadOpen ? (
        <StudioLargeFileUploadDialog onClose={() => setLargeFileUploadOpen(false)} />
      ) : null}
    </>
  );
}
