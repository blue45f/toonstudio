import { formatI18nTemplate, translateBilingualValueForActiveLocale, useBilingualI18nRevision } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { ArrowRight, ChevronDown, FileUp, MessageSquareText } from "lucide-react";
import { Suspense, useEffect, useLayoutEffect, useRef, useState, type ComponentProps } from "react";

import Link from "@/shared/navigation/router-link";
import { WorkflowIllustration } from "@/shared/components/site-experience/WorkflowIllustration";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";

import type { StudioProjectLibraryEntry } from "../project/project-library-store";
import { STUDIO_START_GATEWAY_HREF } from "../workspace/start-entry";
import { STUDIO_PROJECT_VIEW_LABELS, studioProjectSectionHref } from "../studio-project-views";
import { STUDIO_LIBRARY_LIST_TOOLS_MIN_WORKS, studioLibraryRecentWork } from "./studio-library-recent-work";
import {
  StudioProjectLibraryRecoveryRow, StudioProjectRenameForm, StudioProjectSelectionCheckbox,
} from "./StudioProjectLibraryManagementUi";
import { STUDIO_QUICK_START_UNSAVED_HREF, useStudioQuickStartLink } from "./use-studio-quick-start-link";
import { StudioProjectLibraryCardActions, StudioProjectLibraryCompactCard } from "./StudioProjectLibraryCompactCard";
import { useStudioProjectCardRename } from "./use-studio-project-card-rename";
import { studioCanvasHref } from "../project/workspace-route";
import { StudioProjectLibraryResumeCard } from "./StudioProjectLibraryResumeCard";
import { StudioProjectLibraryWorkflowDrawer } from "./StudioProjectLibraryWorkflowDrawer";
import { StudioProjectLibraryFastStartStrip } from "./StudioProjectLibraryFastStartStrip";
import { StudioEmptyEmblemLauncher, StudioStorageFlowStrip } from "./StudioFormatVisualCards";
import { StudioProjectLibrarySearchRow } from "./StudioProjectLibraryManagementHeader";
import { STUDIO_PROJECT_LIBRARY_MANAGEMENT_DESCRIPTIONS, studioProjectLibraryDateLabel } from "./studio-project-library-management-model";
import { StudioDialogueSampleStart } from "../workspace/StudioDialogueSampleStart";
import { StudioExampleProjectBanner } from "../workspace/StudioExampleProjectBanner";
import { StudioSampleManuscriptCard } from "../workspace/StudioSampleManuscriptCard";
import { StudioTeamTrashPanel } from "../team-trash/StudioTeamTrashPanel";
import { StudioLargeFileUploadDialog } from "../chunked-upload/StudioLargeFileUploadDialog";
import { StudioFirstActionStartSurface } from "./StudioFirstActionStartSurface";
import type { RecentWorkResumeState } from "./studio-first-action-port";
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

/** 첫 작품의 예시와 작가 본인의 저장 원고를 구분한다. */
function SampleStrip() {
  const [unavailable, setUnavailable] = useState(false);
  const tilt = usePointerTilt<HTMLElement>({ maxTilt: 4, perspectivePx: 920, enableSpecularRim: true });
  return (
    <figure ref={tilt.ref} {...tilt.handlers} className="studio-library-first-preview atelier-stage-3d">
      {unavailable ? (
        <WorkflowIllustration kind="comic-preview" decorative priority className="studio-library-first-art" />
      ) : (
        <img
          src="/brand/ink-tide/chase.jpg"
          alt=""
          fetchPriority="high"
          decoding="async"
          onError={() => setUnavailable(true)}
        />
      )}
      <figcaption>{bi("예시 결과", "Example result")}</figcaption>
    </figure>
  );
}

const QUICK_VIEWS = [
  ["story", "script"],
  ["production", "documents"],
  ["review", "inbox"],
  ["export", "preflight"],
] as const;

function recentProjectLinks(projectId: string) {
  try {
    return QUICK_VIEWS.flatMap(([section, view]) => {
      const label = STUDIO_PROJECT_VIEW_LABELS[section][view];
      return label ? [{ href: studioProjectSectionHref(projectId, section, view), label }] : [];
    });
  } catch {
    // 주소를 만들 수 없는 오래된 항목도 기존 복구·관리 동작은 그대로 제공한다.
    return [];
  }
}

// 서버 원고의 workId는 기기 프로젝트 ID와 다르므로 기기 원고에만 이 메뉴를 붙인다.
function RecentProjectShortcuts({ project }: { readonly project: StudioProjectLibraryEntry }) {
  const targets = recentProjectLinks(project.id);
  if (!targets.length) return null;
  return (
    <nav
      className="studio-library-shortcuts"
      aria-label={`${project.title} · ${bi("작품 단계", "Project stages")}`}
    >
      {targets.map(({ href, label }) => (
        <Link key={href} href={href}>
          <span>{bi(label.ko, label.en)}</span>
          <ArrowRight size={17} strokeWidth={1.65} aria-hidden="true" />
        </Link>
      ))}
    </nav>
  );
}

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
  // 첫 작업은 바로 그리기와 파일 가져오기로 시작한다. 예제와 제작 도구는 원고 목록 뒤에서 안내한다.
  // 시딩된 예제는 개인 활동으로 올리지 않고 실제로 이어 갈 원고가 있을 때만 대표 카드로 보여 준다.
  const listToolsVisible = viewCounts.active >= STUDIO_LIBRARY_LIST_TOOLS_MIN_WORKS;
  const firstWork = !hasPersonalResume && !recentOwnerWork ? (
    <section
      aria-labelledby="studio-library-first-work-title"
      data-studio-first-work="true"
      data-spectrum-domain="draw"
      className="atelier-chromatic-card studio-vivid-first-work studio-library-first-canvas"
    >
      <SampleStrip />
      <div className="studio-library-first-copy">
        <div className="flex items-center gap-2.5">
          <span aria-hidden="true" className="atelier-emblem-stage size-10 p-1.5">
            <img
              src="/brand/toonstudio-premium-icons/create.webp"
              alt=""
              width={32}
              height={32}
              loading="lazy"
              decoding="async"
              className="size-full object-contain"
            />
          </span>
          <h2 id="studio-library-first-work-title" className="[word-break:keep-all]">{bi("첫 원고를 펼쳐요", "Your first manuscript")}</h2>
        </div>
        <p className="[word-break:keep-all]">{bi("이 기기에 저장되는 세로 웹툰", "A vertical webtoon saved on this device")}</p>
        {quickDraw.state === "blocked" ? (
          <p role="alert">
            {bi("이 브라우저에 새 작품을 저장하지 못했어요.", "Couldn't save a new work in this browser.")}{" "}
            <Link href={STUDIO_QUICK_START_UNSAVED_HREF} className="font-semibold text-accent underline underline-offset-4">{bi("저장 없이 그리기", "Draw without saving")}</Link>
          </p>
        ) : null}
        <div className="studio-library-first-actions">
          <Link href="/create" onClick={quickDraw.onClick} onMouseEnter={quickDraw.warm}
            onFocus={quickDraw.warm} onTouchStart={quickDraw.warm}
            aria-busy={quickDraw.state === "starting" ? true : undefined} data-studio-library-quick-draw="true"
            className={buttonClass({ size: "lg", className: "min-h-12 gap-2 rounded-lg font-semibold" })}>
            {bi("바로 그리기", "Start drawing")}<ArrowRight size={16} aria-hidden="true" />
          </Link>
          <Link href="/studio/import" data-studio-library-import="true" className={buttonClass({ variant: "outline", className: "min-h-12 gap-2 rounded-lg" })}>
            <FileUp size={16} aria-hidden="true" />{bi("파일 가져오기", "Import files")}
          </Link>
        </div>
        <details className="studio-library-first-options">
          <summary>{bi("다른 방법으로 시작", "Other ways to start")}</summary>
          <div>
            <Link href={STUDIO_START_GATEWAY_HREF} data-studio-library-other-starts="true">{bi("시작 방법 모두 보기", "See every way to start")}</Link>
            <Link href={STUDIO_PRACTICE_COURSE_HREF} data-studio-library-practice-course="true">{bi("실습 과정으로 배우기", "Learn with practice lessons")}</Link>
          </div>
        </details>
      </div>
    </section>
  ) : null;
  const quickStartOptions = firstWork ? null : (
    <section aria-label={bi("빠른 작업 시작", "Quick start")} data-studio-bento-fast-start="true"
      data-studio-create-state="returning" className="studio-library-more-starts">
      <h2>{bi("새 작업", "New work")}</h2>
      <StudioProjectLibraryFastStartStrip columns={4} />
      <details className="studio-vivid-try-sample" data-studio-dialogue-sample-disclosure="true">
        <summary><MessageSquareText size={16} aria-hidden="true" /><span>{bi("샘플로 가볍게 연습하기", "Try a sample first")}</span><ChevronDown size={16} aria-hidden="true" /></summary>
        <div><StudioDialogueSampleStart /></div>
      </details>
    </section>
  );
  // 도구는 원고 목록 다음의 "도구 모음" 한 곳에 모아 이어 작업할 문서를 먼저 보여 준다(단계별 도구 찾기도 이 안에 있다).
  const specialtyTools = (
    <details className="studio-library-toolbox" data-studio-specialty-tools="true">
      <summary><WorkflowIllustration kind="assets" decorative /><span>{bi("도구 모음", "All tools")}</span><ChevronDown size={18} aria-hidden="true" /></summary>
      <div className="studio-library-toolbox-body">
        {quickStartOptions}
      <nav
        aria-label={bi("전문 작업실 바로 열기", "Direct specialty studios")}
        data-studio-specialty-quick-launch="true"
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel px-4 py-3"
      >
        {[
          { href: "/studio/bg3d", ko: "3D 배경 · 구도", en: "3D Scenes", domain: "3d", icon: "/brand/toonstudio-premium-icons/background.webp" },
          { href: "/studio/poser", ko: "3D 포즈", en: "3D Pose", domain: "character", icon: "/brand/toonstudio-premium-icons/character.webp" },
          { href: "/studio/easy-comic", ko: "쉬운 웹툰 · 4컷", en: "Easy Comic", domain: "draw", icon: "/brand/toonstudio-premium-icons/create.webp" },
          { href: "/studio/motion-webtoon", ko: "모션 웹툰", en: "Motion Webtoon", domain: "market", icon: "/brand/toonstudio-premium-icons/canvas.webp" },
          { href: "/studio/storyworld", ko: "스토리월드", en: "Storyworld", domain: "collab", icon: "/brand/toonstudio-premium-icons/story.webp" },
        ].map((item) => (
          <Link
            key={item.href}
            href={item.href}
            data-spectrum-domain={item.domain}
            className="atelier-kinetic-pill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all]"
          >
            <img src={item.icon} alt="" width={20} height={20} loading="lazy" decoding="async" aria-hidden="true" className="size-5 shrink-0 object-contain" />
            <span>{bi(item.ko, item.en)}</span>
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
            <WorkflowIllustration kind="brushes" decorative className="!h-12 !w-16 shrink-0" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-fg">{bi("나만의 화풍", "My art style")}</span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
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
      <StudioProjectLibraryWorkflowDrawer />
      </div>
    </details>
  );

  const firstActionRecent: RecentWorkResumeState = showServerResume && recentOwnerWork
    ? {
        status: "ready",
        title: String(bi("최근 서버 원고", "Recent server manuscript")),
        href: studioCanvasHref({ workId: recentOwnerWork.workId }),
        updatedLabel: studioProjectLibraryDateLabel(new Date(recentOwnerWork.openedAt).toISOString(), locale),
      }
    : recentProps
      ? {
          status: "ready",
          title: recentProps.project.title,
          href: recentProps.continueHref,
          updatedLabel: studioProjectLibraryDateLabel(recentProps.project.lastOpenedAt, locale),
        }
      : { status: "empty" };

  const homeBento = view === "active" && !query.trim() ? (
    <div
      data-studio-home-bento="true"
      data-studio-has-resume={hasPersonalResume}
      className="studio-vivid-workbench"
    >
      <StudioFirstActionStartSurface locale={locale} recent={firstActionRecent} />
      {firstWork}
      {hasPersonalResume || recentOwnerWork ? <div data-studio-bento-resume="true" className="flex min-w-0 flex-col">
        {showServerResume ? (
          <section
            aria-label={bi("최근 작업 빠른 이어하기", "Quick resume recent work")}
            data-recent-primary="true"
            data-spectrum-domain="draw"
            className="atelier-chromatic-card studio-vivid-server-resume relative"
          >
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="atelier-emblem-stage size-12 p-1.5">
                <img src="/brand/toonstudio-premium-icons/projects.webp" alt="" width={40} height={40} loading="lazy" decoding="async" className="size-full object-contain" />
              </span>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-fg [word-break:keep-all]">{bi("최근 서버 원고", "Recent server manuscript")}</h2>
                <p className="text-sm text-fg-2 tabular-nums">{bi("마지막 열기", "Last opened")} {studioProjectLibraryDateLabel(new Date(recentOwnerWork.openedAt).toISOString(), locale)}</p>
              </div>
            </div>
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
        {recentProps && !selectionVisible ? <RecentProjectShortcuts project={recentProps.project} /> : null}
        {recentOwnerWork && !showServerResume ? (
          <Link href={studioCanvasHref({ workId: recentOwnerWork.workId })} data-studio-recent-owner-work="true" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent underline underline-offset-4">
            {bi("최근 서버 원고 열기", "Open recent server manuscript")}
          </Link>
        ) : null}
      </div> : null}
    </div>
  ) : null;

  // 검색 결과 0건·빈 보관함·빈 휴지통. 지울 길과 시작할 길을 3D 엠블럼 런처로 제공한다.
  const emptyState = (
    <StudioEmptyEmblemLauncher
      state={query ? "search" : view}
      title={query
        ? bi("검색 결과가 없어요", "No matching projects")
        : view === "archived" ? bi("보관함이 비어 있어요", "Archive is empty") : bi("휴지통이 비어 있어요", "Trash is empty")}
      description={query
        ? bi("검색어를 바꾸거나 필터를 초기화해 보세요.", "Try another search or clear the filters.")
        : view === "archived"
          ? bi("보관한 원고를 이곳에서 다시 꺼낼 수 있어요.", "Restore archived work here.")
          : bi("완전 삭제 전까지 원고를 복원할 수 있어요.", "Restore work before it is permanently deleted.")}
      actions={query ? (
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
    />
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
          {!query.trim() ? <div className="space-y-3" data-studio-library-creation-tools="true">
            {specialtyTools}
          </div> : null}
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
              <span>{bi("저장·관리", "Storage & management")}</span>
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
            <p className="mb-2 text-xs leading-5 text-fg-2 sm:hidden">
              {bi((STUDIO_PROJECT_LIBRARY_MANAGEMENT_DESCRIPTIONS[view]).ko, (STUDIO_PROJECT_LIBRARY_MANAGEMENT_DESCRIPTIONS[view]).en)}
            </p>
            <StudioStorageFlowStrip showActiveSummary={view === "active"} />
            <nav className="flex flex-wrap items-center gap-1.5" aria-label={bi("저장과 배포", "Storage and distribution")}>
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
              <Link href="/production" className={buttonClass({ variant: "quiet", className: "min-h-11 whitespace-normal rounded-lg text-xs" })}>
                {bi("제작 관리", "Production management")}
              </Link>
            </nav>
            <Link href="/production" className={buttonClass({ variant: "quiet", className: "min-h-11 whitespace-normal rounded-lg text-xs" })}>
              {bi("연재 관리", "Manage series")}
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
