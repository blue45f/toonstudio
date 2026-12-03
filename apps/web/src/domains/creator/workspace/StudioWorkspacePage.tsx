import { useEffect, useMemo, useRef, type MouseEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  BookOpen,
  ClipboardList,
  Compass,
  FolderOpen,
  HelpCircle,
  MapPin,
  Plus,
  Search,
  Settings,
  UserRound,
} from "lucide-react";

import Link from "@/shared/navigation/router-link";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { useI18n } from "@/shared/lib/i18n";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { OpenSearchButton } from "@/shared/components/open-search-button";
import { TeamAreaNavigation } from "@/shared/components/TeamAreaNavigation";
import { workspaceNavigationHref } from "@/shared/components/workspace/workspace-navigation-model";
import { WorkspaceAccountAction, WorkspaceBrand, WorkspaceSidebar } from "@/shared/components/workspace/WorkspaceChrome";
import { WorkspaceContextPanel } from "@/shared/components/workspace/WorkspaceContextPanel";
import { useStudioProjectLibrary } from "../studio-shell/useStudioProjectLibrary";
import { readStudioVirtualArtStyle } from "../virtual-space/studio-virtual-space-art-style";
import { StudioVirtualCharacterPreview } from "../virtual-space/StudioVirtualCharacterPreview";
import { STUDIO_CHARACTER_SKINS, studioCharacterSkinForArtStyle } from "../virtual-space/studio-virtual-space-character-skins";
import { readStudioVirtualSpaceEntryPreference } from "../virtual-space/studio-virtual-space-entry-preference";
import { useStudioWorkspaceResume } from "./useStudioWorkspaceResume";
import { WorkspaceResumeNotice } from "./WorkspaceResumeNotice";
import { StudioWorkspaceHero } from "./StudioWorkspaceHero";
import { StudioWorkspaceSpotlightTour } from "./StudioWorkspaceSpotlightTour";
import { selectWorkspaceProject, workspacePanel, workspaceProjectLinks, type WorkspaceSurface } from "./studio-workspace-model";
import { WorkspaceTeamContent, WorkspaceExploreContent } from "./StudioWorkspaceSections";
import { WorkInviteArrivalBanner } from "../production-hub/WorkInviteArrivalBanner";
import { STUDIO_START_GATEWAY_HREF } from "../studio-start-entry";
import { StudioWorkspaceProjectPicker } from "./StudioWorkspaceProjectPicker";
import { StudioWorkspaceActivityRail } from "./StudioWorkspaceActivityRail";
import { StudioWorkspaceRecentWorks } from "./StudioWorkspaceRecentWorks";
import "@/shared/components/workspace/workspace.css";
import "@/shared/components/workspace/workspace-redesign.css";
import "@/shared/components/workspace/workspace-visual-v3.css";
import "./studio-workspace-illustrated.css";
import "./studio-workspace-home-first.css";
import "./studio-workspace-polish.css";

function joinKoreanWithAnd(word: string): string {
  const trimmed = word.trim();
  if (!trimmed) return "";
  const code = trimmed.charCodeAt(trimmed.length - 1);
  const hasBatchim = code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 !== 0;
  return `${trimmed}${hasBatchim ? "과" : "와"}`;
}

/** Thin presentation adapter over the existing project, resume and document authorities. */
export function StudioWorkspacePage({ surface = "home" }: { readonly surface?: WorkspaceSurface }) {
  const bt = useBilingual("StudioWorkspacePage");
  useDocumentTitle(
    surface === "hub"
      ? bt("둘러보기", "Explore")
      : surface === "team"
        ? bt("팀 작업", "Team workspace")
        : bt("내 작업 홈", "My workspace home"),
  );
  const language = useI18n((state) => state.lang);
  const locale = language.startsWith("ko") ? "ko" : "en";
  const session = useSession();
  const library = useStudioProjectLibrary(locale, "active");
  const [params, setParams] = useSearchParams();
  const context = useMemo(
    () => selectWorkspaceProject(library.projects, params.get("project"), params.get("scope") === "personal"),
    [library.projects, params],
  );
  const loading = library.state === null && !library.error;
  const blocked = loading || Boolean(library.error) || context.missing;
  const project = blocked ? null : context.selected;
  const navigationContext = {
    projectId: params.get("project") || project?.id,
    personal: params.get("scope") === "personal",
  };
  const homeHref = workspaceNavigationHref("/", navigationContext);

  // Freeze the resolved default in this history entry, without marking artwork as opened.
  useEffect(() => {
    if (!project || params.get("project") || params.get("scope") === "personal") return;
    setParams((current) => {
      if (current.get("project") || current.get("scope") === "personal") return current;
      const next = new URLSearchParams(current);
      next.set("project", project.id);
      return next;
    }, { replace: true });
  }, [project, params, setParams]);

  const resumeState = useStudioWorkspaceResume(project, locale);
  const resume = resumeState.target;
  const resumeActionLabel = resumeState.status === "unavailable"
    ? bt("원고 목록 확인", "Check manuscripts")
    : resumeState.status === "storage-error"
      ? bt("저장 공간 확인", "Check storage")
      : null;
  const verifyResumeClick = (event: MouseEvent) => {
    const link = event.target instanceof Element ? event.target.closest("a[data-workspace-resume]") : null;
    if (!link || event.defaultPrevented) return;
    const latest = resumeState.refresh();
    if (!latest.target || latest.target.href !== link.getAttribute("href")) event.preventDefault();
  };

  const links = workspaceProjectLinks(project, resume);
  const panel = workspacePanel(params.get("panel"));
  const reducedMotion = useReducedMotion();
  const projectSearchRef = useRef<HTMLInputElement>(null);
  const panelReturnFocusRef = useRef<HTMLElement | null>(null);
  const characterPreference = useMemo(() => readStudioVirtualSpaceEntryPreference(), []);
  const characterArtStyle = useMemo(() => readStudioVirtualArtStyle(), []);
  const characterSource = characterPreference.confirmed
    ? STUDIO_CHARACTER_SKINS[characterPreference.avatarIndex]
    : undefined;
  const selectedCharacter = characterSource
    ? studioCharacterSkinForArtStyle(characterSource, characterArtStyle)
    : null;
  const personalStudioHref = selectedCharacter
    ? "/studio/space"
    : "/onboarding/character?next=%2Fstudio%2Fspace";

  const setPanel = (next: typeof panel, invoker?: HTMLElement) => {
    if (invoker) panelReturnFocusRef.current = invoker;
    setParams((current) => {
      const value = new URLSearchParams(current);
      if (next) value.set("panel", next);
      else value.delete("panel");
      return value;
    }, { replace: Boolean(panel) });
  };
  const chooseProject = (id: string) => {
    if (loading || library.error || (id && !context.projects.some((item) => item.id === id))) return;
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("panel");
      if (id) {
        next.set("project", id);
        next.delete("scope");
      } else {
        next.delete("project");
        next.set("scope", "personal");
      }
      return next;
    }, { replace: Boolean(panel) });
  };

  // 홈 3형제(/, /home, /hub)가 이름만으로 구분되도록, 이 셸의 제목은 공개 홈과 겹치지 않게 쓴다.
  // /home = "내 홈"(내 작업으로 돌아오는 곳), /hub = "둘러보기"(내 작업실 밖의 발견).
  const label = surface === "team"
    ? bt("팀", "Team")
    : surface === "hub"
      ? bt("둘러보기", "Explore")
      : bt("내 홈", "My home");
  const activeId = surface === "home" ? "workspace-home" : surface === "team" ? "community" : "explore";
  const userName = session.data?.user.name;
  const canResume = Boolean(project && !library.error && !context.missing);
  const homeMilestones = [
    { id: "work", done: context.projects.length > 0, label: bt("작품 등록", "Work registered") },
    { id: "character", done: Boolean(selectedCharacter), label: bt("캐릭터 연결", "Character linked") },
    { id: "resume", done: canResume && Boolean(resume), label: bt("작업 재개 준비", "Resume ready") },
  ] as const;
  const completedMilestoneCount = homeMilestones.filter((item) => item.done).length;
  const milestoneCircumference = 2 * Math.PI * 20;
  const milestoneDashOffset = milestoneCircumference * (1 - completedMilestoneCount / homeMilestones.length);

  const workspaceHeader = (
    <header className="workspace-topbar">
      <WorkspaceBrand href={homeHref} />
      <div className="workspace-project-select">
        <label htmlFor="workspace-current-project">{bt("현재 작품", "Current work")}</label>
        <select
          id="workspace-current-project"
          aria-label={bt("현재 작품 선택", "Select current work")}
          value={project?.id ?? ""}
          disabled={loading || Boolean(library.error)}
          onChange={(event) => chooseProject(event.target.value)}
        >
          <option value="">{loading
            ? bt("불러오는 중…", "Loading…")
            : context.missing
              ? bt("작품을 다시 선택하세요", "Select a work again")
              : bt("개인 홈", "Personal home")}</option>
          {context.projects.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select>
        <button
          type="button"
          className="workspace-icon-button workspace-project-find"
          onClick={(event) => setPanel("projects", event.currentTarget)}
          aria-haspopup="dialog"
          aria-expanded={panel === "projects"}
          aria-label={bt("작품 찾아 전환", "Find and switch work")}
        ><FolderOpen size={19} aria-hidden="true" /></button>
      </div>
      <div className="workspace-utilities">
        <OpenSearchButton className="workspace-search-trigger" aria-label={`${bt("작품·도구·메뉴 검색", "Search works, tools, menus")} ⌘ K`}>
          <Search size={17} aria-hidden="true" />
          <span>{bt("작품·도구·메뉴 검색", "Search works, tools, menus")}</span>
          <kbd aria-hidden="true">⌘ K</kbd>
        </OpenSearchButton>
        <button
          type="button"
          className="workspace-work-shortcut"
          onClick={(event) => setPanel("work", event.currentTarget)}
          aria-haspopup="dialog"
          aria-expanded={panel === "work"}
          aria-label={bt("작업 바로가기 열기", "Open work shortcuts")}
        ><ClipboardList size={20} aria-hidden="true" /></button>
        <WorkspaceAccountAction />
      </div>
    </header>
  );

  const workspaceDialog = (
    <AnimatePresence>
      {panel !== null ? (
        <motion.div
          key="workspace-context-panel"
          className="workspace-panel-motion"
          initial={reducedMotion ? false : { opacity: 0, y: 28, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? undefined : { opacity: 0, y: 18, scale: 0.97 }}
          transition={reducedMotion ? { duration: 0 } : { type: "spring", stiffness: 300, damping: 30 }}
        >
          <WorkspaceContextPanel
            open
            returnFocusRef={panelReturnFocusRef}
            initialFocusRef={panel === "projects" ? projectSearchRef : undefined}
            title={panel === "projects"
              ? bt("작품 찾아 전환", "Find and switch work")
              : panel === "work"
                ? bt("작업 바로가기", "Work shortcuts")
                : panel === "tools"
                  ? bt("도구와 공간", "Tools and space")
                  : bt("도움말", "Help")}
            onClose={() => setPanel(null)}
          >
            {panel === "projects" ? <StudioWorkspaceProjectPicker
              projects={context.projects}
              selectedId={project?.id ?? null}
              personal={!blocked && !project}
              loading={loading}
              error={library.error}
              locale={locale}
              searchRef={projectSearchRef}
              onSelect={chooseProject}
              onRetry={library.reload}
            /> : <div className="workspace-link-list">
              {panel === "work" ? blocked ? <>
                <p>{bt("작품 목록을 확인한 후 작업을 열 수 있어요.", "Work actions will be available after the library has been verified.")}</p>
                <Link href="/studio">{bt("작품 목록 열기", "Open work library")}</Link>
              </> : project ? <>
                <WorkspaceResumeNotice snapshot={resumeState} onRetry={resumeState.refresh} />
                <StudioWorkspaceActivityRail project={project} links={links} resume={resume} resumeLabel={resumeActionLabel} />
              </> : <>
                <p>{bt("작품을 만들거나 가져오면 이곳에서 이어갈 수 있어요.", "Create or import a work to continue here.")}</p>
                <Link href={STUDIO_START_GATEWAY_HREF}><Plus size={20} aria-hidden="true" />{bt("새 작품", "New work")}</Link>
                <Link href="/studio/import">{bt("파일 가져오기", "Import files")}</Link>
              </> : panel === "tools" ? <>
                <Link href={links.assets}>{project ? bt("현재 작품 소재", "Work materials") : bt("소재 라이브러리", "Materials library")}</Link>
                <Link href="/market">{bt("새 소재 찾기", "Discover materials")}</Link>
                <Link href="/studio/space">{bt("내 가상스튜디오 입장", "Enter my virtual studio")}</Link>
                <Link href="/onboarding/character?next=%2Fstudio%2Fspace">{selectedCharacter ? bt("가상 스튜디오 캐릭터 변경", "Change virtual studio character") : bt("캐릭터 선택 후 입장", "Choose character and enter")}</Link>
                {project ? <Link href={links.space}>{bt("작품 협업 공간 입장", "Enter work collaboration space")}</Link> : null}
                <Link href="/settings">{bt("테마·언어·환경 설정", "Theme, language and preferences")}</Link>
                <button type="button" onClick={() => setPanel("help")}><HelpCircle size={20} aria-hidden="true" />{bt("도움말", "Help")}</button>
              </> : <>
                <Link href="/help"><BookOpen size={20} aria-hidden="true" />{bt("사용 도움말", "User help")}</Link>
                <Link href="/about/studio">{bt("서비스 소개", "Studio introduction")}</Link>
                <Link href="/product-tour"><Compass size={20} aria-hidden="true" />{bt("서비스 둘러보기", "Product tour")}</Link>
              </>}
            </div>}
          </WorkspaceContextPanel>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );

  return (
    <div
      className="workspace-shell"
      data-studio-illustrated-workspace="true"
      onClickCapture={verifyResumeClick}
      onAuxClickCapture={verifyResumeClick}
      data-workspace-resume-state={resumeState.status}
      data-route-ready="studio-workspace"
      data-workspace-surface={surface}
      data-workspace-view="home-first"
    >
      {workspaceHeader}
      <WorkspaceSidebar activeId={activeId} context={navigationContext} />
      <section className="workspace-main" aria-labelledby="workspace-title">
        <p className="workspace-section-marker" aria-hidden="true">{surface === "home"
          ? "YOUR CREATIVE HOME"
          : surface === "team"
            ? "BETTER TOGETHER"
            : "BEYOND YOUR STUDIO"}</p>
        <div className="workspace-heading">
          <div>
            <p className="workspace-eyebrow">{surface === "hub"
              ? bt("내 작업실 밖의 발견", "Discover beyond my studio")
              : userName
                ? bt(`${userName} 님의 창작 홈`, `${userName}'s creative home`)
                : bt("나의 창작 홈", "My creative home")}</p>
            <h1 id="workspace-title">{label}</h1>
            <p className="workspace-heading-description">{surface === "home"
              ? bt("최근 작업, 초대와 내 공간 중 지금 필요한 다음 행동을 선택하세요.", "Choose the next action you need from recent work, invitations and your space.")
              : surface === "team"
                ? bt("같은 이야기를 만드는 사람들과, 한곳에서.", "One place for the people creating the same story.")
                : bt("새로운 영감을 만나, 내 작업으로 가져오세요.", "Find fresh inspiration. Bring it back to your work.")}</p>
          </div>
        </div>

        {surface === "team" ? <TeamAreaNavigation /> : null}
        {surface === "team" ? <WorkInviteArrivalBanner enabled={Boolean(session.data)} /> : null}
        {surface === "home" && panel !== "work" ? <WorkspaceResumeNotice snapshot={resumeState} onRetry={resumeState.refresh} /> : null}
        {library.error ? <div className="workspace-notice" role="alert">
          <p>{library.error}</p>
          <button type="button" onClick={library.reload}>{bt("다시 확인", "Retry")}</button>
          <Link href="/studio?view=storage">{bt("저장 공간 확인", "Check storage")}</Link>
        </div> : null}
        {context.missing && !loading ? <p className="workspace-notice" role="status">{bt(
          "이 기기에서 선택한 작품을 찾지 못했어요. 다른 작품을 대신 열지는 않았어요.",
          "This work is not available on this device. Another work has not been opened in its place.",
        )}</p> : null}

        {blocked && surface !== "hub" ? <>
        <section
          className="workspace-unavailable"
          data-workspace-state={loading ? "loading" : library.error ? "error" : "missing"}
          aria-busy={loading}
        >
          <h2>{loading
            ? bt("작품 목록을 확인하고 있어요", "Checking your work library")
            : bt("작품을 확인한 뒤 이어가요", "Verify your work before continuing")}</h2>
          <p role={loading ? "status" : undefined}>{loading
            ? bt("작품을 확인하는 동안 다른 원고를 열지 않아요.", "No other artwork will open while your library is being checked.")
            : library.error
              ? bt("브라우저 저장 공간을 확인한 뒤 다시 시도해 주세요. 원고는 변경하지 않았어요.", "Check browser storage and try again. Your artwork has not been changed.")
              : bt("원고를 다른 작품으로 대체하지 않았어요. 작품 목록에서 다시 선택하거나 개인 홈으로 돌아가세요.", "No other artwork has been substituted. Choose a work from the library or return to your personal home.")}</p>
          {!loading ? <div>
            <Link className="workspace-primary" href={library.error ? "/studio?view=storage" : "/studio"}>{library.error
              ? bt("저장 공간 확인", "Check storage")
              : bt("작품 목록 열기", "Open work library")}</Link>
            {!library.error ? <button type="button" className="workspace-icon-button" onClick={() => chooseProject("")}>{bt("개인 홈으로 돌아가기", "Return to personal home")}</button> : null}
          </div> : null}
        </section>
        {loading && surface === "home" ? <StudioWorkspaceRecentWorks projects={[]} locale={locale} onSelect={chooseProject} loading /> : null}
        </> : surface === "home" ? <>
          <div className="workspace-home-layout">
            <div className="workspace-list-view">
              <StudioWorkspaceHero
                project={project}
                resume={resume}
                resumeActionLabel={resumeActionLabel}
                canResume={canResume}
                resumeHref={links.resume}
                allWorksHref="/studio"
                t={bt}
              />

              <section className="workspace-personal-studio-card" aria-labelledby="workspace-personal-studio-title" data-character-ready={selectedCharacter ? "true" : "false"}>
                <div className="workspace-personal-studio-visual" aria-hidden="true">
                  <img className="workspace-personal-studio-scene" src="/brand/illustrated-20260928/background-city.webp" alt="" decoding="async" />
                  <span className="workspace-personal-studio-glow" />
                  {selectedCharacter
                    ? <StudioVirtualCharacterPreview className="workspace-personal-studio-character" skin={selectedCharacter} />
                    : <span className="workspace-personal-studio-placeholder"><UserRound size={48} /></span>}
                  <span className="workspace-personal-studio-state">{selectedCharacter
                    ? bt("입장 준비됨", "Ready to enter")
                    : bt("캐릭터 선택 필요", "Choose a character")}</span>
                </div>
                <div className="workspace-personal-studio-copy">
                  <p className="workspace-eyebrow"><Compass size={14} aria-hidden="true" /> MY VIRTUAL STUDIO</p>
                  <h2 id="workspace-personal-studio-title">{selectedCharacter
                    ? bt(`${joinKoreanWithAnd(selectedCharacter.labelKo)} 내 공간`, `My space with ${selectedCharacter.labelEn}`)
                    : bt("내 캐릭터부터 선택해 보세요", "Choose your character first")}</h2>
                  <p>{selectedCharacter
                    ? bt("내 캐릭터와 작품의 흔적이 이어지는 공간이에요. 준비되면 직접 들어가세요.", "Your character and creative work meet in this space. Enter when you are ready.")
                    : bt("캐릭터를 무작위로 정하지 않아요. 직접 고른 캐릭터로 홈과 가상스튜디오를 이어요.", "Connect home and the virtual studio with a character you choose, never a random assignment.")}</p>
                  <div className="workspace-milestone-meter" data-testid="workspace-home-milestones">
                    <svg
                      className="workspace-milestone-ring"
                      viewBox="0 0 52 52"
                      width={48}
                      height={48}
                      aria-hidden="true"
                      focusable="false"
                    >
                      <circle cx="26" cy="26" r="20" fill="none" stroke="var(--color-line)" strokeWidth="4" />
                      <circle
                        cx="26"
                        cy="26"
                        r="20"
                        fill="none"
                        stroke="var(--color-accent)"
                        strokeWidth="4"
                        strokeLinecap="round"
                        strokeDasharray={milestoneCircumference}
                        strokeDashoffset={milestoneDashOffset}
                        transform="rotate(-90 26 26)"
                      />
                      <text
                        x="26"
                        y="30"
                        textAnchor="middle"
                        fill="var(--color-fg)"
                        fontSize="12"
                        fontWeight="700"
                      >
                        {completedMilestoneCount}/{homeMilestones.length}
                      </text>
                    </svg>
                    <div className="workspace-milestone-detail">
                      <span className="workspace-milestone-heading">
                        {bt("작업실 준비 마일스톤", "Studio readiness milestones")}
                      </span>
                      <ul className="workspace-milestone-bars">
                        {homeMilestones.map((item) => (
                          <li key={item.id} data-done={item.done ? "true" : "false"}>
                            <span className="workspace-milestone-bar" aria-hidden="true" />
                            <span>{item.label}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                  <div className="workspace-personal-studio-actions">
                    <Link className="workspace-primary" href={personalStudioHref}>{selectedCharacter
                      ? bt("내 스튜디오 입장", "Enter my studio")
                      : bt("캐릭터 선택", "Choose character")}<ArrowRight size={18} aria-hidden="true" /></Link>
                    {selectedCharacter ? <Link href="/onboarding/character?next=%2F">{bt("캐릭터 변경", "Change character")}</Link> : null}
                  </div>
                </div>
              </section>

              <div className="workspace-link-list" aria-label={bt("빠른 작업", "Quick actions")} data-tour-target="quick-actions">
                {project ? <>
                  <Link href={links.review}><ClipboardList size={20} aria-hidden="true" /><span><strong>{bt("원고 검수", "Review artwork")}</strong><small>{bt("선택 작품의 받은 요청 확인", "Open requests for the selected work")}</small></span><ArrowRight size={18} aria-hidden="true" /></Link>
                  <Link href={links.production}><FolderOpen size={20} aria-hidden="true" /><span><strong>{bt("진행과 담당 작업", "Production and assignments")}</strong><small>{bt("실제 제작 보드에서 상태 확인", "Check the actual production board")}</small></span><ArrowRight size={18} aria-hidden="true" /></Link>
                  <Link href={links.space}><MapPin size={20} aria-hidden="true" /><span><strong>{bt("작품 협업 공간", "Work collaboration space")}</strong><small>{bt("이 작품의 팀 공간에 직접 입장", "Enter this work's team space explicitly")}</small></span><ArrowRight size={18} aria-hidden="true" /></Link>
                </> : <>
                  <Link href={STUDIO_START_GATEWAY_HREF}><Plus size={20} aria-hidden="true" /><span><strong>{bt("새 작품 만들기", "Create a new work")}</strong><small>{bt("형식과 제작 흐름을 선택해 시작", "Choose a format and production flow")}</small></span><ArrowRight size={18} aria-hidden="true" /></Link>
                  <Link href="/studio/import"><FolderOpen size={20} aria-hidden="true" /><span><strong>{bt("기존 파일 가져오기", "Import existing work")}</strong><small>{bt("원본은 그대로 두고 작업으로 연결", "Preserve the source while bringing it into the workflow")}</small></span><ArrowRight size={18} aria-hidden="true" /></Link>
                  <Link href="/hub"><Compass size={20} aria-hidden="true" /><span><strong>{bt("영감 둘러보기", "Explore inspiration")}</strong><small>{bt("작품·소재·사람을 발견", "Discover work, materials and people")}</small></span><ArrowRight size={18} aria-hidden="true" /></Link>
                </>}
              </div>
            </div>
          </div>
          <StudioWorkspaceRecentWorks projects={context.projects} selectedId={project?.id} locale={locale} onSelect={chooseProject} />
        </> : surface === "team" ? <WorkspaceTeamContent links={links} project={project} /> : <WorkspaceExploreContent />}
      </section>

      <footer className="workspace-statusbar">
        <div>
          <strong>{loading
            ? bt("작품 확인 중", "Checking works")
            : library.error
              ? bt("저장 공간 확인 필요", "Storage needs attention")
              : context.missing
                ? bt("선택 작품 확인 필요", "Selected work unavailable")
                : project?.title ?? bt("개인 홈", "Personal home")}</strong>
          <small>{surface === "home" && resumeState.status === "ready" && resume?.summary
            ? resume.summary
            : bt("이 기기의 작품 목록이에요. 공유 권한은 작업마다 확인해요", "Device work library · sharing access is checked in each workspace")}</small>
        </div>
        {surface === "home" ? <div className="workspace-footer-actions">
          <button
            type="button"
            className="workspace-icon-button"
            onClick={(event) => setPanel("tools", event.currentTarget)}
            aria-haspopup="dialog"
            aria-expanded={panel === "tools"}
            aria-label={bt("도구와 공간 메뉴", "Tools and space menu")}
            data-tour-target="tools"
          ><Settings size={19} aria-hidden="true" /></button>
          {!loading && !library.error && !context.missing ? <Link
            className="workspace-primary"
            data-workspace-resume={project ? "true" : undefined}
            href={canResume ? links.resume : STUDIO_START_GATEWAY_HREF}
          >{canResume
            ? resumeActionLabel ?? (resume?.summary ? bt("이어서 작업", "Resume work") : bt("작품 열기", "Open work"))
            : bt("작품 시작", "Start creating")}<ArrowRight size={18} aria-hidden="true" /></Link> : null}
        </div> : <Link href={homeHref}>{bt("홈으로 돌아가기", "Back to home")}</Link>}
      </footer>
      <StudioWorkspaceSpotlightTour ready={surface === "home" && !blocked} />
      {workspaceDialog}
    </div>
  );
}
