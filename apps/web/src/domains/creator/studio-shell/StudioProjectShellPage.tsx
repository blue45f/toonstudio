import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  ArrowLeftRight, ArrowRight, BookOpen, CheckCircle2, FolderKanban, Layers, LayoutGrid, Users,
} from "lucide-react";
import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import { Navigate, useLocation, useParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import type { MoreItem } from "@/shared/components/scene/MoreMenu";
import { PictureTile } from "@/shared/components/scene/PictureTile";
import { SceneAction } from "@/shared/components/scene/SceneAction";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { Container } from "@/shared/components/section";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { formatCreatorRelativeTime } from "@/shared/lib/creator-continuity-destinations";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useSession } from "@/domains/auth/public/session/auth-session-store";

import {
  STUDIO_PROJECT_SECTION_VIEWS,
  resolveStudioProjectView,
  studioProjectDefaultView,
  type StudioProjectSection as StudioProjectSectionId,
} from "../studio-project-views";
import { resolveStudioProjectViewDestination } from "../project/project-view-destinations";
import {
  readStudioProjectLibrary,
  STUDIO_PROJECT_LIBRARY_UPDATED_EVENT,
  type StudioProjectLibraryEntry,
} from "../project/project-library-store";
import {
  readStudioProjectDocuments,
  STUDIO_PROJECT_DOCUMENTS_UPDATED_EVENT,
} from "../project/project-document-reader";
import { resolveStudioProjectResumeTarget } from "../project/project-resume-target";
import { preserveStudioLaunchDensity, readStudioLaunchDensity } from "../workspace/launch-mode";
import { readStudioReviewHistory } from "../review/review-history-store";
import { readStudioProjectPlanning } from "../planning/studio-planning-store";
import { StudioBeginnerQuickTipsBar } from "./guided-flow/StudioBeginnerQuickTipsBar";
import { StudioJourneyStepBar, type StudioJourneyStepId } from "./StudioJourneyStepBar";
import { StudioProjectActionLinks } from "./StudioProjectActionLinks";
import { StudioProjectDiagnosticsBridge } from "./StudioProjectDiagnosticsBridge";
import { StudioProjectStoryPlanning } from "../planning/StudioProjectStoryPlanning";
import type { StudioProjectStoryPlanningView } from "../planning/studio-story-planning-views";
import { StudioProjectEpisodeSheet, StudioProjectSwitchSheet } from "./StudioProjectHeadSheets";
import type { ShellEpisodeOption } from "./StudioProjectHeadSheets";
import { StudioProjectReadinessPanel } from "./StudioProjectReadinessPanel";
import { StudioProjectSceneHead } from "./StudioProjectSceneHead";
import { StudioProjectSectionTiles } from "./StudioProjectSectionTiles";
import { StudioProjectTeamKanbanBridge } from "./StudioProjectTeamKanbanBridge";
import { STUDIO_PROJECT_SECTION_SCENES } from "./studio-project-section-scenes";
import {
  PRIMARY_SECTIONS,
  SECONDARY_SECTIONS,
  SECTION_DEFINITIONS,
  localeFromLanguage,
  projectViewHref,
  workHref,
  type ProjectAction,
} from "./studio-project-shell-definitions";
import "./studio-illustrated-project-surfaces.css";
import "./studio-project-workspace.css";

export type StudioProjectSection = StudioProjectSectionId;

interface ProjectHeaderFacts {
  readonly documentCount: number;
  /** 프로젝트·문서 저장 시각 중 가장 최근 값(ms). 없으면 null. */
  readonly lastSavedAt: number | null;
  /** 검토 중 세션에 열려 있는 스레드 수. */
  readonly pendingReviewCount: number;
  readonly resumeHref: string;
  /** 이어서 열 수 있는 활성 문서가 실제로 있는지. */
  readonly hasResumeDocument: boolean;
  readonly resumeSummary: string | null;
}

function readProjectHeaderFacts(
  entry: StudioProjectLibraryEntry,
  locale: "ko" | "en",
): ProjectHeaderFacts | null {
  if (typeof window === "undefined") return null;
  try {
    const storage = window.localStorage;
    const documents = readStudioProjectDocuments(storage, entry.id).documents
      .filter((document) => document.status !== "trashed");
    const savedCandidates = [entry.updatedAt, ...documents.map((document) => document.updatedAt)]
      .map((value) => Date.parse(value))
      .filter((value) => Number.isFinite(value));
    const reviewHistory = readStudioReviewHistory(storage, entry.id);
    const pendingReviewCount = reviewHistory.sessions
      .filter((session) => session.status === "in-review" || session.status === "changes-requested")
      .reduce(
        (sum, session) => sum + session.threads.filter((thread) => thread.status === "open").length,
        0,
      );
    const resume = resolveStudioProjectResumeTarget(storage, entry, locale);
    const activeDocumentCount = documents.filter((document) => document.status === "active").length;
    return {
      documentCount: activeDocumentCount,
      lastSavedAt: savedCandidates.length > 0 ? Math.max(...savedCandidates) : null,
      pendingReviewCount,
      resumeHref: resume.href,
      hasResumeDocument: activeDocumentCount > 0,
      resumeSummary: resume.summary,
    };
  } catch {
    return null;
  }
}

const PROJECT_SECTION_ORDER = [...PRIMARY_SECTIONS, ...SECONDARY_SECTIONS] as const;

const PLANNING_VIEWS: ReadonlySet<string> = new Set<StudioProjectStoryPlanningView>([
  "episodes", "structure", "planning-detail", "characters", "world", "timeline", "foreshadow", "concordance",
]);

/** 집중 화면에서는 붓을 든 채로 원고를 연다. */
function withDrawTool(href: string): string {
  const [path, search = ""] = href.split("?", 2);
  const params = new URLSearchParams(search);
  params.set("startTool", "draw");
  return `${path}?${params.toString()}`;
}

function readShellEpisodeOptions(projectId: string, hasProject: boolean): readonly ShellEpisodeOption[] {
  const byNumber = new Map<number, ShellEpisodeOption>();
  if (typeof window !== "undefined") {
    try {
      const planning = readStudioProjectPlanning(window.localStorage, projectId);
      for (const plan of planning?.plans ?? []) {
        byNumber.set(plan.episodeNumber, { id: plan.episodeId, episodeNumber: plan.episodeNumber, title: plan.title.trim() || `${plan.episodeNumber}화` });
      }
      if (byNumber.size < 2) {
        const docs = readStudioProjectDocuments(window.localStorage, projectId).documents.filter((doc) => doc.status !== "trashed");
        docs.forEach((doc, index) => {
          const epNum = index + 1;
          if (!byNumber.has(epNum)) byNumber.set(epNum, { id: doc.id, episodeNumber: epNum, title: doc.title.trim() || `${epNum}화` });
        });
      }
    } catch {
      // 읽기 전용 fallback 사용
    }
  }
  // 예시 회차는 빈 미리보기에만 쓴다. 작가의 실제 회차에 예시를 덧붙이지 않는다.
  if (!hasProject && byNumber.size === 0) {
    for (const fallback of [
      { id: `${projectId}-ep-1`, episodeNumber: 1, title: "1화 · 도입" },
      { id: `${projectId}-ep-2`, episodeNumber: 2, title: "2화 · 전개" },
      { id: `${projectId}-ep-3`, episodeNumber: 3, title: "3화 · 절정" },
    ]) {
      if (!byNumber.has(fallback.episodeNumber)) byNumber.set(fallback.episodeNumber, fallback);
    }
  }
  const sorted = [...byNumber.values()].sort((left, right) => left.episodeNumber - right.episodeNumber);
  const lastEpisode = sorted.at(-1)?.episodeNumber;
  return sorted.map((episode) => ({ ...episode, isLatest: episode.episodeNumber === lastEpisode }));
}

function projectSectionHref(projectId: string, section: StudioProjectSection): string {
  return `/studio/p/${encodeURIComponent(projectId)}/${section}`;
}

function journeyStepFromSection(section: StudioProjectSection): StudioJourneyStepId {
  if (section === "overview" || section === "story") return "start";
  if (section === "review" || section === "export") return "export";
  return "edit";
}

function resolveProjectActionHref(
  section: StudioProjectSection,
  actionItem: ProjectAction,
  projectId: string,
  headerFacts: ProjectHeaderFacts | null,
): string {
  const defaultHref = actionItem.href(projectId);
  if (
    section === "export" &&
    headerFacts?.hasResumeDocument &&
    defaultHref === workHref(projectId, "publish")
  ) {
    return headerFacts.resumeHref;
  }
  return defaultHref;
}

function InvalidProject() {
  const bt = useBilingual("StudioProjectShellPage.InvalidProject");
  return (
    <Container size="wide" className="py-4 sm:py-6">
      <SceneHead
        scene="lost"
        size="strip"
        title={bt("없는 작품", "Not found")}
        action={{ label: bt("내 작업으로", "Go to My work"), icon: FolderKanban, to: "/studio" }}
      />
      <p role="alert" className="mt-4 text-base text-fg-2">
        {bt("프로젝트를 찾을 수 없어요. 저장된 작업은 그대로예요.", "Project not found. No saved work was changed.")}
      </p>
    </Container>
  );
}

export function StudioProjectShellPage({ section, focusedWorkflow, primaryWorkflow, moreTools }: {
  readonly section: StudioProjectSection;
  readonly focusedWorkflow?: ReactNode;
  readonly primaryWorkflow?: ReactNode;
  /** 이 갈래의 나머지 도구. 접힌 채로 화면 아래에 둔다. */
  readonly moreTools?: ReactNode;
}) {
  const bt = useBilingual("StudioProjectShellPage");
  const { projectId = "" } = useParams<{ projectId: string }>();
  const location = useLocation();
  const language = useI18n((state) => state.lang);
  const locale = localeFromLanguage(language);
  const { data: session } = useSession();
  const authUserId = session?.user?.id ?? null;
  const definition = SECTION_DEFINITIONS[section];
  const displayProjectId = useMemo(() => {
    try {
      return decodeURIComponent(projectId);
    } catch {
      return projectId;
    }
  }, [projectId]);
  const viewResolution = useMemo(() => {
    try {
      return resolveStudioProjectView(displayProjectId, section, location.search);
    } catch {
      return null;
    }
  }, [displayProjectId, location.search, section]);
  const selectedView = viewResolution?.view ?? studioProjectDefaultView(section);
  const destination = useMemo(() => {
    try {
      return resolveStudioProjectViewDestination(displayProjectId, section, selectedView);
    } catch {
      return null;
    }
  }, [displayProjectId, section, selectedView]);

  const [libraryRevision, setLibraryRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setLibraryRevision((value) => value + 1);
    window.addEventListener(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, refresh);
    window.addEventListener(STUDIO_PROJECT_DOCUMENTS_UPDATED_EVENT, refresh);
    return () => {
      window.removeEventListener(STUDIO_PROJECT_LIBRARY_UPDATED_EVENT, refresh);
      window.removeEventListener(STUDIO_PROJECT_DOCUMENTS_UPDATED_EVENT, refresh);
    };
  }, []);

  const projectEntry = useMemo(() => {
    void libraryRevision;
    if (typeof window === "undefined") return null;
    try {
      return readStudioProjectLibrary(window.localStorage).projects.find(
        (candidate) => candidate.id === displayProjectId,
      ) ?? null;
    } catch {
      return null;
    }
  }, [displayProjectId, libraryRevision]);

  const projectTitle = projectEntry && projectEntry.title.trim()
    ? projectEntry.title
    : displayProjectId;

  const headerFacts = useMemo(() => {
    void libraryRevision;
    if (!projectEntry) return null;
    return readProjectHeaderFacts(projectEntry, locale);
  }, [libraryRevision, locale, projectEntry]);

  const recentProjects = useMemo(() => {
    void libraryRevision;
    if (typeof window === "undefined") return [];
    try {
      return readStudioProjectLibrary(window.localStorage).projects
        .filter((project) => project.status === "active" && project.id !== displayProjectId)
        .sort((left, right) => Date.parse(right.lastOpenedAt) - Date.parse(left.lastOpenedAt))
        .slice(0, 5);
    } catch {
      return [];
    }
  }, [displayProjectId, libraryRevision]);

  const episodeOptions = useMemo(() => {
    void libraryRevision;
    return readShellEpisodeOptions(displayProjectId, Boolean(projectEntry));
  }, [displayProjectId, libraryRevision, projectEntry]);
  const urlEpisodeId = new URLSearchParams(location.search).get("episode");
  const [episodeSelection, setEpisodeSelection] = useState<{ readonly projectId: string; readonly episodeId: string } | null>(null);
  const selectedEpisodeId = useMemo(() => {
    if (episodeSelection?.projectId === displayProjectId && episodeOptions.some((ep) => ep.id === episodeSelection.episodeId)) return episodeSelection.episodeId;
    if (urlEpisodeId && episodeOptions.some((ep) => ep.id === urlEpisodeId)) return urlEpisodeId;
    return episodeOptions.at(-1)?.id ?? episodeOptions[0]?.id ?? "ep-1";
  }, [displayProjectId, episodeOptions, episodeSelection, urlEpisodeId]);
  const activeEpisode = episodeOptions.find((ep) => ep.id === selectedEpisodeId) ?? episodeOptions[0];
  const [sheet, setSheet] = useState<"projects" | "episodes" | null>(null);
  const compareKey = `${displayProjectId}:${section}:${selectedView}`;
  const [compareToggleState, setCompareToggleState] = useState<{ readonly key: string; readonly open: boolean } | null>(null);
  const isCompareOpen = compareToggleState?.key === compareKey ? compareToggleState.open : section === "review" && selectedView === "compare";

  useDocumentTitle(`${bt(definition.label.ko, definition.label.en)} · ToonStudio`);

  if (!projectId || !viewResolution || !destination) return <InvalidProject />;
  if (viewResolution.changed) return <Navigate to={viewResolution.canonicalHref} replace />;

  const sectionViews = STUDIO_PROJECT_SECTION_VIEWS[section];
  const launchHref = (href: string) => preserveStudioLaunchDensity(href, location.search);
  const sectionHref = (id: StudioProjectSection) => launchHref(projectSectionHref(displayProjectId, id));
  const viewItem = (view: string): MoreItem => {
    const label = resolveStudioProjectViewDestination(displayProjectId, section, view);
    return {
      id: `view-${view}`,
      label: bt(label.labelKo, label.labelEn),
      to: projectViewHref(displayProjectId, section, view, location.search),
      active: view === selectedView,
    };
  };
  const density = readStudioLaunchDensity(location.search);
  const focusedScript = section === "story" && selectedView === "script" && density === "focus";
  const focusedBoard = section === "story" && selectedView === "references" && density !== "full";
  const focused = focusedScript || focusedBoard;
  // 작품의 집 첫 화면만 갈래를 그림 칸으로 펼친다. 나머지는 그림 왼쪽 위 이름표 하나로 고른다.
  const home = section === "overview" && selectedView === "summary";
  const resumeHref = launchHref(headerFacts?.hasResumeDocument ? headerFacts.resumeHref : workHref(displayProjectId));
  const fullParams = new URLSearchParams(location.search);
  fullParams.set("uiMode", "full");
  const pendingReviewCount = headerFacts?.pendingReviewCount ?? 0;
  const compareOpen = isCompareOpen && activeEpisode !== undefined;
  const toggleCompare = () => setCompareToggleState({ key: compareKey, open: !isCompareOpen });

  const more: MoreItem[] = [
    ...(home ? sectionViews.filter((view) => view !== selectedView).map(viewItem) : []),
    ...(focused ? [
      {
        id: "script-or-board",
        label: focusedBoard ? bt("대본 열기", "Open script") : bt("아이디어 보드", "Idea board"),
        icon: BookOpen,
        to: projectViewHref(displayProjectId, "story", focusedBoard ? "script" : "references", location.search),
      },
      {
        id: "all-planning",
        label: bt("전체 기획 도구 보기", "Show all planning tools"),
        icon: LayoutGrid,
        to: `${projectSectionHref(displayProjectId, "story")}?${fullParams.toString()}`,
      },
    ] : []),
    ...(activeEpisode ? [{ id: "episodes", label: bt("회차 고르기", "Choose episode"), icon: Layers, onSelect: () => setSheet("episodes"), opensPanel: true }] : []),
    ...(recentProjects.length > 0 ? [{ id: "switch", label: bt("작품 바꾸기", "Switch project"), icon: ArrowLeftRight, onSelect: () => setSheet("projects"), opensPanel: true }] : []),
    { id: "team-space", label: bt("팀 공간", "Team space"), icon: Users, to: `/studio/p/${encodeURIComponent(displayProjectId)}/space` },
    { id: "my-work", label: bt("내 작업", "My work"), icon: FolderKanban, to: "/studio" },
  ];

  const task = focusedWorkflow ?? (
    <>
      {home ? <StudioProjectSectionTiles sectionHref={sectionHref} pendingReviewCount={pendingReviewCount} /> : null}
      {section === "overview" && selectedView === "readiness" ? (
        <StudioProjectReadinessPanel projectId={displayProjectId} locale={locale} />
      ) : null}
      {section === "story" && PLANNING_VIEWS.has(selectedView) ? (
        <div data-studio-project-planning={selectedView}>
          <StudioProjectStoryPlanning
            projectId={displayProjectId}
            view={selectedView as StudioProjectStoryPlanningView}
            currentUserId={authUserId ?? undefined}
            projectOwnerId={new URLSearchParams(location.search).get("ownerId") ?? authUserId ?? undefined}
          />
        </div>
      ) : null}
      {section === "story" && selectedView === "references" ? (
        <Suspense fallback={<p role="status">{bt("아이디어 보드를 여는 중…", "Opening the idea board…")}</p>}>
          <ProjectMoodboard key={displayProjectId} projectId={displayProjectId} />
        </Suspense>
      ) : null}
      {primaryWorkflow}
      {!primaryWorkflow && destination.href ? (
        <PictureTile
          label={bt(destination.ctaKo, destination.ctaEn)}
          scene={STUDIO_PROJECT_SECTION_SCENES[section]}
          ratio="wide"
          to={launchHref(destination.href)}
          className="max-w-xl"
        />
      ) : null}
    </>
  );

  return (
    <div data-studio-project-shell={focusedBoard ? "focused-board" : focusedScript ? "focused-script" : "simple"}>
    <Container size="wide" className="py-4 pb-10 sm:py-6 sm:pb-14">
      <CampusObjectSource objects={[
        { id: displayProjectId, title: displayProjectId, href: `/studio/p/${encodeURIComponent(displayProjectId)}/overview`, kind: "project", exposure: "private" },
        { id: `${displayProjectId}.review`, title: `${displayProjectId} · Review`, href: `/studio/p/${encodeURIComponent(displayProjectId)}/review`, kind: "review", exposure: "private" },
      ]} />
      <StudioProjectSceneHead
        section={section}
        title={projectTitle}
        project={projectEntry}
        authUserId={authUserId}
        locale={locale}
        showCover={home}
        continueHref={focused ? withDrawTool(resumeHref) : resumeHref}
        continueLabel={headerFacts?.hasResumeDocument ? bt("이어서 그리기", "Continue drawing") : bt("원고 열기", "Open manuscript")}
        continueHint={headerFacts?.resumeSummary ?? undefined}
        corner={home ? undefined : (
          <SceneSwitch
            label={bt("프로젝트 주요 단계", "Main project stages")}
            items={PROJECT_SECTION_ORDER.map((id) => ({
              id,
              label: bt(SECTION_DEFINITIONS[id].label.ko, SECTION_DEFINITIONS[id].label.en),
              icon: SECTION_DEFINITIONS[id].icon,
              to: sectionHref(id),
              active: id === section,
            }))}
          />
        )}
        more={more}
      />

      {!home && !focused ? (
        <div className="studio-project-view" data-studio-project-view-picker="true">
          <h2 className="sr-only">{bt(destination.labelKo, destination.labelEn)}</h2>
          <SceneSwitch label={bt(`${definition.label.ko} 세부 화면`, `${definition.label.en} views`)} items={sectionViews.map(viewItem)} />
          {primaryWorkflow && destination.href ? (
            <SceneAction tone="line" label={bt(destination.ctaKo, destination.ctaEn)} icon={ArrowRight} to={launchHref(destination.href)} />
          ) : null}
        </div>
      ) : null}

      {compareOpen && !focusedWorkflow && !focused ? (
        <Suspense fallback={<div role="status" className="mt-4 rounded-xl bg-panel p-4 text-sm text-fg-2">{bt("단계를 나란히 놓는 중…", "Lining up the stages…")}</div>}>
          <LazyStudioEpisodeStageComparePanel
            projectId={displayProjectId}
            episodes={episodeOptions}
            selectedEpisodeId={activeEpisode.id}
            onSelectedEpisodeChange={(episodeId) => setEpisodeSelection({ projectId: displayProjectId, episodeId })}
            onClose={() => setCompareToggleState({ key: compareKey, open: false })}
          />
        </Suspense>
      ) : null}

      <div
        className="studio-project-task"
        data-studio-project-view={focused ? undefined : selectedView}
        data-studio-project-task={section}
        data-studio-focused-workflow={focusedWorkflow ? "true" : undefined}
      >
        {task}
      </div>
      <StudioProjectDiagnosticsBridge projectId={displayProjectId} />

      {!focusedWorkflow ? (
        <div className="studio-project-folds">
          <SiteDisclosure title={bt("도구 더 보기", "More tools")} icon={LayoutGrid}>
            <div className="grid gap-4" data-studio-project-more-actions="true">
              <StudioProjectActionLinks
                actions={definition.actions}
                resolveHref={(item) => launchHref(resolveProjectActionHref(section, item, displayProjectId, headerFacts))}
              />
              {moreTools}
            </div>
          </SiteDisclosure>
          <SiteDisclosure
            title={bt("작품 상태", "Project status")}
            icon={CheckCircle2}
            badge={pendingReviewCount > 0 ? bt(`검토 ${pendingReviewCount}`, `${pendingReviewCount} to review`) : undefined}
          >
            <div className="grid gap-4" data-studio-project-health="true">
              {headerFacts ? (
                <ul
                  className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-fg-2 tabular-nums"
                  aria-label={bt("프로젝트 핵심 지표", "Project key metrics")}
                  data-studio-project-header-metrics="true"
                >
                  <li>{bt(`원고 ${headerFacts.documentCount}개`, `${headerFacts.documentCount} manuscripts`)}</li>
                  {headerFacts.lastSavedAt !== null ? (
                    <li>{bt(`최근 저장 ${formatCreatorRelativeTime(headerFacts.lastSavedAt, locale)}`, `Saved ${formatCreatorRelativeTime(headerFacts.lastSavedAt, locale)}`)}</li>
                  ) : null}
                  <li>{bt(`검토 대기 ${pendingReviewCount}건`, `${pendingReviewCount} awaiting review`)}</li>
                </ul>
              ) : null}
              <StudioJourneyStepBar
                currentStep={journeyStepFromSection(section)}
                startHref={sectionHref("story")}
                editHref={resumeHref}
                exportHref={sectionHref("export")}
              />
              {section === "overview" && selectedView === "readiness" ? null : (
                <StudioProjectReadinessPanel projectId={displayProjectId} locale={locale} compact={section !== "overview"} />
              )}
              <StudioProjectTeamKanbanBridge projectId={displayProjectId} />
              <StudioBeginnerQuickTipsBar />
            </div>
          </SiteDisclosure>
        </div>
      ) : null}

      <StudioProjectSwitchSheet
        open={sheet === "projects"}
        onClose={() => setSheet(null)}
        projects={recentProjects}
        projectHref={(id) => projectSectionHref(id, section)}
      />
      {activeEpisode ? (
        <StudioProjectEpisodeSheet
          open={sheet === "episodes"}
          onClose={() => setSheet(null)}
          projectId={displayProjectId}
          episodes={episodeOptions}
          activeEpisode={activeEpisode}
          onSelect={(episodeId) => setEpisodeSelection({ projectId: displayProjectId, episodeId })}
          compareOpen={compareOpen}
          onToggleCompare={focusedWorkflow || focused ? undefined : toggleCompare}
        />
      ) : null}
    </Container>
    </div>
  );
}

const ProjectMoodboard = lazyRetry(
  () => import("../planning/StudioProjectMoodboard").then((module) => ({ default: module.StudioProjectMoodboard })),
  "StudioProjectMoodboard",
);
const LazyStudioEpisodeStageComparePanel = lazyRetry(
  () => import("./StudioEpisodeStageComparePanel").then((module) => ({ default: module.StudioEpisodeStageComparePanel })),
  "StudioEpisodeStageComparePanel",
);
