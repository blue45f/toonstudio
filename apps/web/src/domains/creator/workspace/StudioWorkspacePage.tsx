import { useEffect, useMemo, useRef, type CSSProperties, type MouseEvent } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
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
import { StudioVirtualCharacterPortrait } from "../virtual-space/StudioVirtualCharacterPreview";
import { STUDIO_CHARACTER_SKINS, studioCharacterSkinForArtStyle } from "../virtual-space/studio-virtual-space-character-skins";
import { readStudioVirtualSpaceEntryPreference } from "../virtual-space/studio-virtual-space-entry-preference";
import { useStudioWorkspaceResume } from "./useStudioWorkspaceResume";
import { WorkspaceResumeNotice } from "./WorkspaceResumeNotice";
import { StudioWorkspaceHero } from "./StudioWorkspaceHero";
import { WorkspaceWorkLinks } from "./WorkspaceWorkLinks";
import { StudioWorkspaceSpotlightTour } from "./StudioWorkspaceSpotlightTour";
import { selectWorkspaceProject, workspacePanel, workspaceProjectLinks, type WorkspaceSurface } from "./studio-workspace-model";
import { WorkspaceTeamContent, WorkspaceExploreContent } from "./StudioWorkspaceSections";
import { WorkInviteArrivalBanner } from "../production-hub/WorkInviteArrivalBanner";
import { STUDIO_START_GATEWAY_HREF } from "./start-entry";
import { StudioWorkspaceProjectPicker } from "./StudioWorkspaceProjectPicker";
import { StudioWorkspaceActivityRail } from "./StudioWorkspaceActivityRail";
import { StudioWorkspaceRecentWorks } from "./StudioWorkspaceRecentWorks";
import "@/shared/components/workspace/workspace.css";
import "@/shared/components/workspace/workspace-redesign.css";
import "@/shared/components/workspace/workspace-appearance.css";
import "./studio-workspace-illustrated.css";
import "./studio-workspace-home-first.css";
import "./studio-workspace-polish.css";
import "./studio-workspace-folio.css";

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
        : bt("작업 홈", "Work home"),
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
  const homeHref = workspaceNavigationHref("/home", navigationContext);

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
  const choosingScript = surface === "home" && params.get("scope") === "personal"
    && !params.has("project") && params.get("panel") === "episode-script";
  const panel = choosingScript ? "projects" : workspacePanel(params.get("panel"));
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
  // /home = "작업 홈"(내 작업으로 돌아오는 곳), /hub = "둘러보기"(내 작업실 밖의 발견).
  const label = surface === "team"
    ? bt("팀", "Team")
    : surface === "hub"
      ? bt("둘러보기", "Explore")
      : bt("작업 홈", "Work home");
  const activeId = surface === "home" ? "workspace-home" : surface === "team" ? "production" : "explore";
  const userName = session.data?.user.name;
  const canResume = Boolean(project && !library.error && !context.missing);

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
              : bt("작품 선택 안 함", "No work selected")}</option>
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
    panel !== null ? (
        // 패널은 top layer의 <dialog>라 감싼 상자의 변형이 닿지 않는다. 진입은 공통 dialog 규칙
        // (atelier-motion.css: 200ms·넘침 없음·키보드면 0ms)이 맡고, 여기서는 머리 오른쪽 단추 쪽을
        // 기준점으로만 넘긴다. 닫으면 바로 사라진다(감싼 상자 퇴장 애니메이션이 창을 붙잡지 않게).
        <div
          className="workspace-panel-motion"
          style={{ "--dialog-origin": "top right" } as CSSProperties}
        >
          <WorkspaceContextPanel
            open
            returnFocusRef={panelReturnFocusRef}
            initialFocusRef={panel === "projects" ? projectSearchRef : undefined}
            title={choosingScript ? bt("대본을 쓸 작품 선택", "Choose a work to write for") : panel === "projects"
              ? bt("작품 찾아 전환", "Find and switch work")
              : panel === "work"
                ? bt("작업 바로가기", "Work shortcuts")
                : panel === "tools"
                  ? bt("도구와 공간", "Tools and space")
                  : bt("도움말", "Help")}
            onClose={() => setPanel(null)}
          >
            {panel === "projects" ? <StudioWorkspaceProjectPicker
              openScript={choosingScript}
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
        </div>
      ) : null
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
        <div className="workspace-heading">
          <div>
            {surface === "hub"
              ? <p className="workspace-eyebrow">{bt("내 작업실 밖의 발견", "Discover beyond my studio")}</p>
              : userName ? <p className="workspace-eyebrow">{userName}</p> : null}
            <h1 id="workspace-title">{label}</h1>
            <p className="workspace-heading-description">{surface === "home"
              ? project
                ? bt("원고를 이어 그리거나 검수할 회차를 확인하세요.", "Continue drawing or check which episode needs review.")
                : bt("새 원고를 열거나 작업하던 파일을 가져오세요.", "Open a new page or import a work in progress.")
              : surface === "team"
                ? bt("초대 코드로 팀에 합류하거나 함께할 동료를 찾아보세요.", "Join a team with an invite code or find a collaborator.")
                : bt("다른 작가의 작품을 보고, 다음 컷에 쓸 소재를 찾아보세요.", "Explore other creators’ work and find materials for your next panel.")}</p>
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
              : bt("작품 목록에서 다시 고르거나 작품 선택을 해제하세요.", "Choose the work again from your library or clear the selection.")}</p>
          {!loading ? <div>
            <Link className="workspace-primary" href={library.error ? "/studio?view=storage" : "/studio"}>{library.error
              ? bt("저장 공간 확인", "Check storage")
              : bt("작품 목록 열기", "Open work library")}</Link>
            {!library.error ? <button type="button" className="workspace-icon-button" onClick={() => chooseProject("")}>{bt("작품 선택 해제", "Clear work selection")}</button> : null}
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
            </div>
          </div>
          {loading || context.projects.length > 0 ? (
            <StudioWorkspaceRecentWorks projects={context.projects} selectedId={project?.id} locale={locale} onSelect={chooseProject} />
          ) : null}
          <div className="workspace-home-disclosures">
            <details className="workspace-disclosure group" data-workspace-shortcuts-disclosure="true">
              <summary className="workspace-disclosure-summary min-h-11 [word-break:keep-all]">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <span>{bt("작품 단계 · 빠른 바로가기", "Project stages & quick links")}</span>
                  <span className="text-xs font-semibold tabular-nums text-fg-2">
                    {project ? bt("5개", "5") : bt("4개", "4")}
                  </span>
                </span>
                <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="workspace-disclosure-body">
                <WorkspaceWorkLinks projectId={project?.id} links={links} />
              </div>
            </details>
            <details className="workspace-disclosure group" data-workspace-virtual-studio-disclosure="true">
              <summary className="workspace-disclosure-summary min-h-11 [word-break:keep-all]">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <Compass size={15} aria-hidden="true" className="shrink-0 text-accent" />
                  <span>{bt("내 가상 스튜디오 · 캐릭터 공간", "My virtual studio & character space")}</span>
                  <span className="text-xs font-semibold text-fg-2">
                    {selectedCharacter ? bt("입장 준비됨", "Ready") : bt("선택 사항", "Optional")}
                  </span>
                </span>
                <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-fg-2 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              <div className="workspace-disclosure-body">
                <section className="workspace-personal-studio-card" aria-labelledby="workspace-personal-studio-title" data-character-ready={selectedCharacter ? "true" : "false"}>
                  <div className="workspace-personal-studio-visual" aria-hidden="true">
                    <img
                      className="workspace-personal-studio-scene"
                      loading="lazy"
                      src="/brand/atelier-editorial/hero-sunlit-atelier.webp"
                      alt=""
                      width={1280}
                      height={715}
                      decoding="async"
                      onError={(event) => { event.currentTarget.style.display = "none"; }}
                    />
                    <span className="workspace-personal-studio-glow" />
                    {selectedCharacter
                      ? <StudioVirtualCharacterPortrait className="workspace-personal-studio-character" skin={selectedCharacter} />
                      : <span className="workspace-personal-studio-placeholder"><UserRound size={48} /></span>}
                    <span className="workspace-personal-studio-state">{selectedCharacter
                      ? bt("입장 준비됨", "Ready to enter")
                      : bt("선택 사항", "Optional")}</span>
                  </div>
                  <div className="workspace-personal-studio-copy">
                    <p className="workspace-eyebrow"><Compass size={14} aria-hidden="true" /> {bt("내 가상 스튜디오", "My virtual studio")}</p>
                    <h2 id="workspace-personal-studio-title">{selectedCharacter
                      ? bt(`${joinKoreanWithAnd(selectedCharacter.labelKo)} 내 공간`, `My space with ${selectedCharacter.labelEn}`)
                      : bt("캐릭터로 작업실 둘러보기", "Explore the studio as a character")}</h2>
                    <p className="line-clamp-2 [word-break:keep-all]">{selectedCharacter
                      ? bt("작업실에서 내 책상과 자료를 찾아보세요.", "Visit your desk and materials in the virtual studio.")
                      : bt("가상 작업실에서 쓸 모습과 이름을 고를 수 있어요.", "Pick a look and name to use in your virtual studio.")}</p>
                    <div className="workspace-personal-studio-actions">
                      <Link className="workspace-secondary-action min-h-11 gap-1.5 [word-break:keep-all]" href={personalStudioHref}>{selectedCharacter
                        ? bt("내 스튜디오 입장", "Enter my studio")
                        : bt("캐릭터 선택", "Choose character")}<ArrowRight size={18} aria-hidden="true" /></Link>
                      {project ? <Link className="min-h-11" href={links.space}><MapPin size={17} aria-hidden="true" />{bt("작품 협업 공간", "Work collaboration space")}</Link> : null}
                      {selectedCharacter ? <Link className="min-h-11" href="/onboarding/character?next=%2Fhome">{bt("캐릭터 변경", "Change character")}</Link> : null}
                    </div>
                  </div>
                </section>
              </div>
            </details>
          </div>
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
                : project?.title ?? bt("작업 홈", "Work home")}</strong>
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
      <StudioWorkspaceSpotlightTour ready={surface === "home" && !blocked} hasProject={Boolean(project)} />
      {workspaceDialog}
    </div>
  );
}
