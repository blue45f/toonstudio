import "../studio-shell/creator-workflow-surfaces.css";
import { ArrowLeft, ArrowRight, FolderKanban, RefreshCw, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { listProductionProjects, type ProductionProjectAccess, type ProductionProjectSummary } from "./production-dashboard-api";
import { productionInitials } from "./production-format";
import { ProductionPill } from "./production-ui";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { httpStatus } from "@/platform/api";
import { ActionableEmptyState } from "@/shared/components/ActionableEmptyState";
import { CampusObjectSource } from "@/shared/components/spatial-campus/CampusObjectSource";
import { buttonClass } from "@/shared/components/ui/button-utils";
import { requestAuthModalOpen } from "@/shared/lib/auth-modal-intent";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const SAMPLE_OVERVIEW = "/production/projects/sample-project/overview";
const ROLE_LABELS: Record<NonNullable<ProductionProjectAccess["role"]>, readonly [string, string]> = {
  owner: ["소유자", "Owner"],
  admin: ["관리자", "Manager"],
  editor: ["편집자", "Editor"],
  commenter: ["댓글 작성자", "Commenter"],
  viewer: ["열람자", "Viewer"],
};

type DirectoryState =
  | { readonly status: "loading" | "error" | "signed-out" }
  | { readonly status: "ready"; readonly projects: readonly ProductionProjectSummary[] };

function overviewHref(projectId: string) {
  return `/production/projects/${encodeURIComponent(projectId)}/overview`;
}

function DirectoryStatus() {
  const bt = useBilingual("ProductionProjectDirectory");
  return <p role="status" className="rounded-2xl border border-line bg-panel p-5 text-sm text-fg-2">{bt("현재 계정으로 프로젝트를 찾고 있어요", "Checking projects for this account…")}</p>;
}

function DirectorySignIn() {
  const bt = useBilingual("ProductionProjectDirectory");
  return (
    <section className="creator-workflow-panel rounded-2xl border border-line bg-panel p-4 sm:p-6" aria-labelledby="directory-sign-in-title">
      <h2 id="directory-sign-in-title" className="text-lg font-semibold text-fg [word-break:keep-all]">{bt("로그인하면 팀 제작 프로젝트를 볼 수 있어요", "Sign in to see team production projects")}</h2>
      <p className="mt-1 text-sm leading-relaxed text-fg-2 [word-break:keep-all]">{bt("이 기기의 개인 작품은 작품 라이브러리에서 계속 열 수 있어요.", "You can keep opening personal works on this device from your library.")}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className={buttonClass({ className: "min-h-11" })}
          onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            requestAuthModalOpen({ mode: "login", source: "production-project-directory" });
          }}
        >
          {bt("로그인", "Sign in")}
        </button>
        <Link className={buttonClass({ variant: "outline", className: "min-h-11" })} to="/studio">{bt("내 작품 라이브러리", "My library")}</Link>
        <Link className={buttonClass({ variant: "ghost", className: "min-h-11" })} to={SAMPLE_OVERVIEW}>{bt("샘플 프로젝트 보기", "View sample project")}</Link>
      </div>
    </section>
  );
}

function DirectoryProjects({ projects }: { readonly projects: readonly ProductionProjectSummary[] }) {
  const bt = useBilingual("ProductionProjectDirectory");
  const [query, setQuery] = useState("");
  const searchInput = useRef<HTMLInputElement>(null);
  const normalizedQuery = query.trim().normalize("NFKC").toLocaleLowerCase();
  const matches = normalizedQuery ? projects.filter((project) => project.title.normalize("NFKC").toLocaleLowerCase().includes(normalizedQuery)) : projects;

  if (projects.length === 0) {
    return (
      <ActionableEmptyState
        icon={FolderKanban}
        art="none"
        title={bt("이 계정에서 열 수 있는 제작 프로젝트가 없어요", "There are no accessible production projects on this account")}
        description={bt("초대를 받았다면 참여 중인 팀을 확인하세요. 이 기기에 저장된 작품은 작품 라이브러리에서 열 수 있어요.", "Check your teams if you have an invitation. The library has the works saved on this device.")}
        primary={{ href: "/team/people", label: bt("참여 중인 팀 찾기", "Find my teams") }}
        secondary={{ href: "/studio", label: bt("내 작품 라이브러리", "My library") }}
        sample={{ href: SAMPLE_OVERVIEW, label: bt("샘플 프로젝트 보기", "View sample project") }}
      />
    );
  }

  return (
    <section aria-label={bt("현재 계정의 제작 프로젝트", "Production projects for this account")}>
      <CampusObjectSource objects={projects.slice(0, 8).map((project) => ({
        id: project.projectId, title: project.title, href: overviewHref(project.projectId), kind: "project", exposure: "private",
      }))} />
      <div className="flex flex-wrap items-end justify-between gap-2">
        <label className="relative block w-full min-w-0 max-w-md">
          <span className="sr-only">{bt("프로젝트 이름 검색", "Search project names")}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-3" aria-hidden="true" />
          <input ref={searchInput} type="search" value={query} onChange={(event) => setQuery(event.currentTarget.value)} placeholder={bt("프로젝트 이름 검색", "Search project names")} className="min-h-11 w-full rounded-xl border border-line bg-card pr-3 pl-9 text-sm text-fg placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-accent" />
        </label>
        <p role="status" aria-atomic="true" className="py-1 text-sm tabular-nums text-fg-2">
          {normalizedQuery ? bt(`${projects.length}개 중 ${matches.length}개`, `${matches.length} of ${projects.length} projects`) : bt(`${projects.length}개 프로젝트`, `${projects.length} projects`)}
        </p>
      </div>

      {matches.length === 0 ? (
        <div className="mt-3 rounded-2xl border border-line bg-panel p-4">
          <p className="text-sm text-fg-2">{bt("입력한 이름과 일치하는 프로젝트가 없어요.", "No project matches the name you entered.")}</p>
          <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11" })} onClick={() => {
            setQuery("");
            searchInput.current?.focus();
          }}>{bt("검색 지우기", "Clear search")}</button>
        </div>
      ) : (
        <ul className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {matches.map((project) => (
            <li key={project.projectId} className="min-w-0">
              <Link to={overviewHref(project.projectId)} data-route-return-focus={`production-directory:${project.projectId}`} className="group flex h-full min-h-20 items-center gap-3 rounded-2xl border border-line bg-card p-3 transition-colors hover:border-accent/50 hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent motion-reduce:transition-none sm:p-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-base font-semibold text-accent" aria-hidden="true">{productionInitials(project.title)}</span>
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold leading-snug text-fg [overflow-wrap:anywhere]">{project.title}</h2>
                  <ProductionPill className="mt-1" tone={project.access.edit ? "accent" : "neutral"}>
                    {project.access.role ? bt(...ROLE_LABELS[project.access.role]) : bt("접근 가능", "Access granted")}
                  </ProductionPill>
                  <span className="ml-2 inline-block text-xs leading-5 text-fg-2">{project.access.edit ? bt("편집 가능", "Can edit") : project.access.comment ? bt("댓글 가능", "Can comment") : bt("보기 전용", "View only")}</span>
                </div>
                <ArrowRight className="size-4 shrink-0 text-accent transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none" aria-hidden="true" />
                <span className="sr-only">{bt("개요 열기", "Open overview")}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AccountDirectory() {
  const bt = useBilingual("ProductionProjectDirectory");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<DirectoryState>({ status: "loading" });

  useEffect(() => {
    let current = true;
    void listProductionProjects().then(
      ({ projects }) => {
        if (current) setState({ status: "ready", projects: projects.filter((project) => project.access.view) });
      },
      (cause: unknown) => {
        if (current) setState({ status: httpStatus(cause) === 401 ? "signed-out" : "error" });
      },
    );
    return () => { current = false; };
  }, [attempt]);

  if (state.status === "ready") return <DirectoryProjects projects={state.projects} />;
  if (state.status === "signed-out") return <DirectorySignIn />;
  if (state.status === "loading") return <DirectoryStatus />;

  return (
    <div className="rounded-2xl border border-bad/35 bg-bad/10 p-4 sm:p-5">
      <p role="alert" className="text-sm font-semibold text-fg">{bt("프로젝트 목록을 불러오지 못했어요", "We couldn't load the project list")}</p>
      <button type="button" className={buttonClass({ variant: "outline", size: "sm", className: "mt-3 min-h-11 gap-2" })} onClick={() => { setState({ status: "loading" }); setAttempt((value) => value + 1); }}>
        <RefreshCw className="size-4" aria-hidden="true" />{bt("다시 불러오기", "Retry")}
      </button>
    </div>
  );
}

export function ProductionProjectDirectory() {
  const bt = useBilingual("ProductionProjectDirectory");
  const { data, ready } = useSession();
  const actorId = data?.user.id;

  return (
    <div data-creator-workflow="production-home" data-route-ready="production-project-directory" className="min-h-dvh bg-canvas text-fg">
      <div className="mx-auto max-w-[76rem] px-4 py-5 pb-24 sm:px-6 lg:px-8">
        <header className="creator-workflow-intro mb-4 rounded-2xl border border-line bg-panel p-4 sm:mb-6 sm:p-6">
          <Link className={buttonClass({ variant: "ghost", size: "sm", className: "-ml-2 min-h-11 gap-2" })} to="/production"><ArrowLeft className="size-4" aria-hidden="true" />{bt("제작 관리 홈", "Production home")}</Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{bt("제작 프로젝트", "Production projects")}</h1>
          <p className="mt-1 max-w-xl text-sm leading-relaxed text-fg-2 [word-break:keep-all]">{bt("현재 계정으로 열 수 있는 프로젝트를 찾고 개요로 이동하세요.", "Find a project this account can access and open its overview.")}</p>
        </header>
        {!ready ? <DirectoryStatus /> : actorId ? <AccountDirectory key={actorId} /> : <DirectorySignIn />}
      </div>
    </div>
  );
}
